/** Character identity: the pure rules (identity-core.js) and the real service on a simulated Foundry (tests/sim/). */
import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyState, fold, preview, decide, resolve, seed, gmChange, selfChange, upkeep } from '../scripts/identity-core.js';
import { people, CORE } from './sim/people.mjs';
const told = async (p) => { try { await p; return 'ok'; } catch (e) { return e.message; } };
const crewsOf = (c, id = 'c1') => c.crews.list().find((x) => x.id === id);
const chars = (c, user) => c.identity.charactersOf(user).map((x) => `${x.actorId}:${x.role}`);

/* ================ first start (migration) ================ */
test('first start: each player\'s own assigned character becomes theirs, absent players included; nothing else does', async () => {
  const w = await people();
  assert.deepEqual(Object.fromEntries(Object.entries(w.id().gm.overview().claims).map(([a, c]) => [a, `${c.userId}/${c.how}`])), { IVARS: 'kieran/assigned', RONIN: 'dylan/assigned', SESS: 'scott/assigned', NEWBOKE: 'alex/assigned' });
  assert.equal(w.may('kieran', 'IVARS'), 'default'); assert.equal(w.may('kieran', 'REDLINE'), 'unclaimed'); // dormant until its player adds it
  assert.equal(w.may('kieran', 'PARTY'), 'unclaimed'); assert.equal(w.may('kieran', 'MOOK'), 'not-a-character');
  assert.deepEqual(w.s.world.settings[`${CORE}.crews`].c1.actors, {}); // a guess never becomes a pair
  assert.deepEqual(w.id().gm.overview().scopes[0].members.map((m) => m.active.map((a) => a.how)), [['default'], ['default'], ['default']]); w.close();
});
test('first start twice, from two GMs at once, and after a reload: one record, same result, the old crews kept with it', async () => {
  const w = await people({ start: false }); const gm2 = await w.join('gm2'), tab = await w.join('gm');
  await Promise.all([w.gm.coreReady(), gm2.coreReady(), tab.coreReady()]); await w.settle();
  const log = JSON.stringify(w.log()); assert.equal(w.log().filter((e) => e.kind === 'setup').length, 1); assert.deepEqual(w.log()[0].before.c1.userIds, ['kieran', 'dylan', 'scott']);
  for (const c of [w.gm, gm2, await w.join('gm')]) await c.coreReady(); await w.settle();
  assert.equal(JSON.stringify(w.log()), log); assert.equal(Object.keys(w.gm.identity.identityApi.gm.overview().claims).length, 4); w.close();
});
test('explicit pairs come first and keep their crew ids; a pair beats a different assignment; two crews keep two characters', async () => {
  const w = await people({ crews: { c1: { name: 'Lucky', userIds: ['kieran', 'dylan'], actors: { kieran: 'REDLINE' } }, c2: { name: 'Rats', userIds: ['kieran', 'scott'], actors: { kieran: 'IVARS' } } } });
  assert.equal(w.may('kieran', 'REDLINE', 'request', 'c1'), 'chosen'); assert.equal(w.may('kieran', 'IVARS', 'request', 'c1'), 'not-enrolled');
  assert.equal(w.may('kieran', 'IVARS', 'fulfil', 'c2'), 'chosen'); assert.equal(w.may('kieran', 'REDLINE', 'fulfil', 'c2'), 'not-enrolled');
  assert.deepEqual(w.gm.crews.list().map((c) => c.id).sort(), ['c1', 'c2']); w.close();
});
test('doubtful cases go on the exception list, are unusable, and a GM settles them; running it again adds nothing', async () => {
  const w = await people({ crews: { c1: { name: 'Lucky', userIds: ['kieran', 'dylan', 'scott'], actors: { kieran: 'PARTY' } }, c2: { name: 'Rats', userIds: ['dylan', 'alex'], actors: { dylan: 'PARTY', alex: 'GONE' } } },
    change: (x) => { x.actors.SESS.ownership.dylan = 3; x.actors.NEWBOKE.ownership.alex = 0; } });
  const o = w.id().gm.overview(); assert.deepEqual(o.exceptions.map((x) => x.id).sort(), ['assigned-not-owner:NEWBOKE', 'pair-conflict:PARTY', 'pair-deleted:GONE', 'shared:SESS']);
  assert.equal(w.may('kieran', 'PARTY'), 'conflict'); assert.equal(w.may('dylan', 'PARTY'), 'conflict'); assert.equal(w.may('scott', 'SESS'), 'unclaimed');
  assert.equal((await w.id().gm.change({ op: 'claim', actorId: 'SESS', userId: 'scott' })).ok, true); await w.settle(); assert.equal(w.may('scott', 'SESS'), 'default');
  assert.equal((await w.id().gm.change({ op: 'claim', actorId: 'PARTY', userId: 'dylan' })).ok, true); await w.settle(); assert.equal(w.may('kieran', 'PARTY'), 'not-yours');
  await w.id().gm.change({ op: 'dismiss', id: 'pair-deleted:GONE' }); const n = w.log().length; await w.tick(); await w.gm.coreReady(); assert.equal(w.log().length, n);
  assert.deepEqual(w.id().gm.overview().exceptions.map((x) => x.id), ['assigned-not-owner:NEWBOKE']); w.close();
});
test('two players with one assigned character: neither gets it', async () => {
  const w = await people({ change: (x) => { x.users.dylan.character = 'IVARS'; x.actors.IVARS.ownership.dylan = 3; } });
  assert.equal(w.may('kieran', 'IVARS'), 'unclaimed'); assert.equal(w.may('dylan', 'IVARS'), 'unclaimed'); assert.deepEqual(w.id().gm.overview().exceptions.map((x) => x.code), ['assigned-twice']); w.close();
});

/* ================ players manage their own ================ */
test('add an alternate, make it primary, retire it: no GM decision, one vote per player, HQ never sees it', async () => {
  const w = await people({ change: (x) => { x.modules['raven-crew-hq'] = true; } }); const k = await w.join('kieran');
  const members = () => JSON.stringify(w.s.world.settings['raven-crew-hq.crews']); const before = members();
  assert.equal((await w.ask(k, { op: 'add', actorId: 'REDLINE', scopeId: 'c1' })).code, 'confirm'); assert.equal(w.may('kieran', 'REDLINE'), 'unclaimed'); // never by accident
  assert.equal((await w.ask(k, { op: 'add', actorId: 'REDLINE', scopeId: 'c1', confirm: true })).ok, true);
  assert.deepEqual(chars(k), ['IVARS:primary', 'REDLINE:alternate']); assert.equal(crewsOf(w.gm).members.length, 3); assert.equal(crewsOf(w.gm).members[0].character, 'IVARS');
  assert.equal(w.gm.crews.has('c1', 'kieran', 'REDLINE'), false); assert.equal(w.gm.crews.ofActor('REDLINE').length, 0); // older callers know primaries only
  assert.equal((await w.ask(k, { op: 'primary', actorId: 'REDLINE', scopeId: 'c1' })).ok, true); assert.deepEqual(chars(k), ['REDLINE:primary', 'IVARS:alternate']); assert.equal(w.may('kieran', 'IVARS', 'fulfil'), 'chosen');
  assert.equal(crewsOf(w.gm).members[0].character, 'REDLINE');
  assert.equal((await w.ask(k, { op: 'retire', actorId: 'REDLINE', scopeId: 'c1' })).ok, true); assert.deepEqual(chars(k), ['IVARS:primary']);
  assert.equal(w.may('kieran', 'REDLINE'), 'retired'); assert.ok(w.s.world.actors.REDLINE); assert.equal(w.id().gm.overview().claims.REDLINE.userId, 'kieran'); // still theirs, still protected
  assert.equal((await w.ask(k, { op: 'add', actorId: 'REDLINE', scopeId: 'c1' })).ok, true); assert.equal(members(), before); assert.equal(w.s.refused, 0); w.close();
});
test('it survives a reload, a log-out and a changed Foundry assignment', async () => {
  const w = await people(); let k = await w.join('kieran'); await w.ask(k, { op: 'add', actorId: 'REDLINE', scopeId: 'c1', confirm: true, as: 'primary' }); k.close();
  await w.assign('kieran', 'PARTY'); await w.tick(); k = await w.join('kieran'); assert.deepEqual(chars(k), ['REDLINE:primary', 'IVARS:alternate']); assert.equal(w.may('kieran', 'PARTY'), 'unclaimed');
  await w.assign('dylan', null); await w.tick(); assert.equal(w.may('dylan', 'RONIN'), 'default'); w.close();
});
test('retiring the only character leaves none, not another one by default; the primary of three has to be replaced first', async () => {
  const w = await people({ change: (x) => { x.actors.THIRD = structuredClone(x.actors.REDLINE); } }); const k = await w.join('kieran');
  await w.ask(k, { op: 'retire', actorId: 'IVARS', scopeId: 'c1' }); assert.deepEqual(chars(k), []); assert.equal(w.may('kieran', 'IVARS'), 'retired'); await w.tick(); assert.deepEqual(chars(k), []);
  assert.equal(crewsOf(k).members[0].problem, 'retired');
  for (const a of ['IVARS', 'REDLINE', 'THIRD']) await w.ask(k, { op: 'add', actorId: a, scopeId: 'c1', confirm: true });
  assert.equal((await w.ask(k, { op: 'retire', actorId: 'IVARS', scopeId: 'c1' })).code, 'primary-first'); w.close();
});
test('what a player cannot take: a lent sheet, a party sheet, one assigned to someone else, a marked one, another crew', async () => {
  const w = await people({ crews: { c1: { name: 'Lucky', userIds: ['kieran', 'dylan'], actors: {} }, c2: { name: 'Rats', userIds: ['scott'], actors: {} } }, change: (x) => { x.actors.SPARE = structuredClone(x.actors.REDLINE); x.actors.SOLO = structuredClone(x.actors.REDLINE); } });
  const k = await w.join('kieran'), ask = async (actorId, scopeId = 'c1') => (await w.ask(k, { op: 'add', actorId, scopeId, confirm: true })).code;
  await w.own('RONIN', { kieran: 3 }); assert.equal(await ask('RONIN'), 'not-yours'); assert.equal(await ask('PARTY'), 'shared'); assert.equal(await ask('REDLINE', 'c2'), 'not-in-crew'); assert.equal(await ask('MOOK'), 'not-a-character');
  await w.gm.send({ op: 'user', id: 'alex', changes: { character: 'SPARE' } }); assert.equal(await ask('SPARE'), 'assigned-elsewhere');
  await w.id().gm.change({ op: 'mark', actorId: 'SOLO', kind: 'borrowed' }); await w.settle(); assert.equal(await ask('SOLO'), 'borrowed'); await w.id().gm.change({ op: 'unmark', actorId: 'SOLO' });
  assert.equal(await ask('SOLO'), 'ok'); // an unmarked loan of a sheet nobody has claimed looks exactly like an own character: known limit
  assert.equal(k.identity.mine().scopes.length, 1); assert.equal(JSON.stringify(k.identity.mine()).includes('Rats'), false); w.close();
});

/* ================ lending ================ */
test('Dylan lends Ronin to Kieran and logs out: owner access and self-assignment unlock nothing; Dylan keeps his character', async () => {
  const w = await people(); const k = await w.join('kieran'); await w.own('RONIN', { kieran: 3 });
  await k.send({ op: 'user', id: 'kieran', changes: { character: 'RONIN' } }); await w.settle(); await w.tick(); // he picks it as his own Foundry character
  assert.equal(w.may('kieran', 'RONIN'), 'not-yours'); assert.equal(w.may('kieran', 'RONIN', 'fulfil'), 'not-yours'); assert.deepEqual(chars(k), ['IVARS:primary']);
  assert.equal(crewsOf(w.gm).members[0].character, 'IVARS'); assert.equal(w.may('dylan', 'RONIN'), 'default'); w.close();
});
test('a loan covers one character, one crew, chosen actions and an end date; it gives no crew, no alternate, no onward loan', async () => {
  const w = await people({ crews: { c1: { name: 'Lucky', userIds: ['kieran', 'dylan'], actors: {} }, c2: { name: 'Rats', userIds: ['kieran', 'scott'], actors: { kieran: 'IVARS' } } } }); const k = await w.join('kieran');
  const lend = (more) => w.id().gm.change({ op: 'delegate', actorId: 'RONIN', userId: 'kieran', scopeId: 'c1', until: '2045-08-10', ...more });
  assert.equal((await lend()).code, 'not-owner'); await w.own('RONIN', { kieran: 3 });
  assert.equal((await lend({ scopeId: 'c2' })).code, 'loan-crew'); assert.equal((await lend({ userId: 'scott' })).code, 'not-in-crew'); assert.equal((await lend({ until: '2045-08-01' })).code, 'date-past'); assert.equal((await lend({ until: 'soon' })).code, 'date'); assert.equal((await lend({ actorId: 'REDLINE' })).code, 'unclaimed');
  assert.equal((await lend()).ok, true); await w.settle();
  assert.equal(w.may('kieran', 'RONIN'), 'loan'); assert.equal(w.may('kieran', 'RONIN', 'request'), 'loan-scope'); assert.equal(w.may('kieran', 'RONIN', 'fulfil'), 'loan-scope'); assert.equal(w.may('kieran', 'RONIN', 'request', 'c2'), 'not-yours');
  assert.deepEqual(k.identity.charactersOf().find((c) => c.actorId === 'RONIN').scopes.map((s) => [s.id, s.actions]), [['c1', ['retail']]]);
  assert.equal((await w.ask(k, { op: 'add', actorId: 'RONIN', scopeId: 'c1', confirm: true })).code, 'not-yours'); assert.match(await told(k.identity.gmDo({ op: 'delegate' })), /Only a GM/);
  assert.equal((await lend({ actions: ['request'] })).ok, true); await w.settle(); assert.equal(w.may('kieran', 'RONIN', 'request'), 'loan'); assert.equal(w.id().gm.overview().delegations.length, 1); // replaced, not doubled
  assert.equal(w.may('dylan', 'RONIN', 'request'), 'default'); assert.equal(crewsOf(w.gm).members.length, 2); w.close();
});
for (const [how, end, back] of [
  ['the day after its last day', (w) => w.date('2045-08-11'), (w) => w.date('2045-08-09')], ['when the GM ends it', (w) => w.id().gm.change({ op: 'revoke', id: w.id().gm.overview().delegations[0].id }), null],
  ['when owner access is taken back', (w) => w.own('RONIN', { kieran: 0 }), (w) => w.own('RONIN', { kieran: 3 })], ['when the player leaves the crew', (w) => w.gm.crews.save({ id: 'c1', name: 'Lucky', userIds: ['dylan', 'scott'] }), (w) => w.gm.crews.save({ id: 'c1', name: 'Lucky', userIds: ['dylan', 'scott', 'kieran'] })]])
  test(`a loan ends ${how}, and does not come back by itself`, async () => {
    const w = await people(); await w.own('RONIN', { kieran: 3 }); await w.id().gm.change({ op: 'delegate', actorId: 'RONIN', userId: 'kieran', scopeId: 'c1', until: '2045-08-10' }); await w.settle();
    await w.date('2045-08-10'); await w.tick(); assert.equal(w.may('kieran', 'RONIN'), 'loan'); // the last day itself still counts
    await end(w); await w.settle(); assert.notEqual(w.may('kieran', 'RONIN'), 'loan'); await w.tick(); assert.equal(w.id().gm.overview().delegations.length, 0);
    if (back) { await back(w); await w.settle(); await w.tick(); assert.notEqual(w.may('kieran', 'RONIN'), 'loan'); } w.close();
  });
test('no campaign date, or a date from another calendar: the loan is on hold, not over; none can be made', async () => {
  const w = await people(); await w.own('RONIN', { kieran: 3 }); await w.id().gm.change({ op: 'delegate', actorId: 'RONIN', userId: 'kieran', scopeId: 'c1', until: '2045-08-10' }); await w.settle();
  await w.date(null); await w.tick(); assert.equal(w.may('kieran', 'RONIN'), 'loan-no-date'); assert.equal((await w.id().gm.change({ op: 'delegate', actorId: 'RONIN', userId: 'kieran', scopeId: 'c1', until: '2045-08-10' })).code, 'loan-no-date');
  w.gm.identity.testing.date = { iso: '0075-01-01', source: 'other' }; await w.tick(); assert.equal(w.may('kieran', 'RONIN'), 'loan-no-date'); w.gm.identity.testing.date = undefined;
  await w.date('2045-08-09'); await w.tick(); assert.equal(w.may('kieran', 'RONIN'), 'loan'); w.close();
});

/* ================ two crews, groups, HQ ================ */
test('a player in two crews chooses per crew; nothing spreads from one to the other', async () => {
  const w = await people({ crews: { c1: { name: 'Lucky', userIds: ['kieran', 'dylan'], actors: {} }, c2: { name: 'Rats', userIds: ['kieran', 'scott'], actors: {} } } }); const k = await w.join('kieran');
  assert.equal(w.may('kieran', 'IVARS'), 'choose'); assert.equal(crewsOf(k, 'c1').members[0].problem, 'choose');
  await w.ask(k, { op: 'add', actorId: 'IVARS', scopeId: 'c1' }); await w.ask(k, { op: 'add', actorId: 'REDLINE', scopeId: 'c2', confirm: true });
  assert.equal(w.may('kieran', 'IVARS', 'request', 'c1'), 'chosen'); assert.equal(w.may('kieran', 'IVARS', 'request', 'c2'), 'not-enrolled'); assert.equal(w.may('kieran', 'REDLINE', 'request', 'c1'), 'not-enrolled');
  const d = await w.join('dylan'); assert.deepEqual(d.identity.membersFor('c2', 'request'), []); assert.equal(d.identity.decideNow({ userId: 'scott', actorId: 'SESS', action: 'request', scopeId: 'c2' }).code, 'not-in-crew'); assert.deepEqual(d.identity.charactersOf('kieran'), []);
  assert.deepEqual(d.identity.membersFor('c1', 'fulfil').map((m) => m.actorId), ['IVARS', 'RONIN']); w.close();
});
test('commerce groups of another module: pairs a GM set count there and only there; players can add alternates; a missing module empties nothing', async () => {
  const w = await people(); let list = [{ id: 'g', name: 'Deal', members: [{ userId: 'kieran', actorId: 'REDLINE' }, { userId: 'alex', actorId: null }] }]; const k = await w.join('kieran');
  for (const c of [w.gm, k]) c.identity.registerScopes('shop', () => list); await w.tick();
  assert.equal(w.may('kieran', 'REDLINE', 'fulfil', 'shop:g'), 'configured'); assert.equal(w.may('kieran', 'REDLINE', 'fulfil', 'c1'), 'not-enrolled'); assert.equal(w.may('kieran', 'IVARS', 'fulfil', 'shop:g'), 'not-enrolled'); assert.equal(w.may('alex', 'NEWBOKE', 'request', 'shop:g'), 'default');
  await w.ask(k, { op: 'add', actorId: 'IVARS', scopeId: 'shop:g' }); assert.equal(w.may('kieran', 'IVARS', 'fulfil', 'shop:g'), 'chosen'); assert.equal(w.may('kieran', 'REDLINE', 'fulfil', 'shop:g'), 'configured');
  const again = await w.join('gm2'); await again.coreReady(); await w.settle(); assert.equal(w.may('kieran', 'IVARS', 'fulfil', 'shop:g'), 'chosen'); // that client has no such module: nobody "left"
  list = []; await w.tick(); list = [{ id: 'g', name: 'Deal', members: [{ userId: 'kieran', actorId: 'REDLINE' }] }]; await w.tick(); assert.equal(w.may('kieran', 'IVARS', 'fulfil', 'shop:g'), 'not-enrolled'); // really removed: over
  list = [{ id: 'g', name: 'Deal', members: [{ userId: 'dylan', actorId: 'REDLINE' }] }]; await w.own('REDLINE', { dylan: 3 }); await w.tick(); assert.equal(w.may('dylan', 'REDLINE', 'retail', 'shop:g'), 'not-yours'); assert.deepEqual(w.id().gm.overview().exceptions.map((x) => x.id), ['assigned-elsewhere:REDLINE']); w.close();
});
test('HQ off, crew changed, HQ on again: the old membership and its characters do not come back', async () => {
  const w = await people({ change: (x) => { x.modules['raven-crew-hq'] = true; } }); const k = await w.join('kieran'); await w.ask(k, { op: 'add', actorId: 'REDLINE', scopeId: 'c1', confirm: true });
  const hq = () => w.s.world.settings['raven-crew-hq.crews'].c1.userIds; assert.deepEqual(hq(), ['kieran', 'dylan', 'scott']);
  await w.gm.send({ op: 'world', key: 'modules', value: { 'raven-crew-hq': false } }); await w.gm.crews.save({ id: 'c1', name: 'Lucky', userIds: ['dylan', 'scott'] }); await w.tick(); assert.deepEqual(hq(), ['kieran', 'dylan', 'scott']);
  assert.equal(w.may('kieran', 'REDLINE', 'request'), 'not-in-crew');
  await w.gm.send({ op: 'world', key: 'modules', value: { 'raven-crew-hq': true } }); await w.gm.coreReady(); await w.settle(); assert.deepEqual(hq(), ['dylan', 'scott']); assert.equal(w.may('kieran', 'IVARS', 'request'), 'not-in-crew');
  await w.gm.crews.save({ id: 'c1', name: 'Lucky', userIds: ['dylan', 'scott', 'kieran'] }); await w.tick(); assert.equal(w.may('kieran', 'IVARS', 'request'), 'default'); assert.equal(w.may('kieran', 'REDLINE', 'request'), 'not-enrolled'); w.close(); // a new membership starts from his own first character; the alternate is not revived
});
test('GM crew editor and API: a primary, back to automatic, taking a character over only on purpose, a stale draft', async () => {
  const w = await people(); await w.own('RONIN', { kieran: 3 }); const m = (u, a = null) => ({ userId: u, actorId: a });
  await w.gm.crews.save({ id: 'c1', name: 'Lucky', members: [m('kieran', 'REDLINE'), m('dylan'), m('scott')] }); assert.equal(crewsOf(w.gm).members[0].character, 'REDLINE'); assert.equal(w.may('kieran', 'IVARS'), 'chosen'); // the previous one stays as an alternate
  await w.gm.crews.save({ id: 'c1', name: 'Lucky too', userIds: ['kieran', 'dylan', 'scott'] }); assert.equal(crewsOf(w.gm).members[0].character, 'REDLINE');
  const n = w.log().length; const no = await w.gm.crews.save({ id: 'c1', name: 'X', members: [m('kieran', 'RONIN'), m('dylan'), m('scott')] }).catch((e) => e); assert.equal(no.code, 'claimed'); assert.match(no.message, /Dylan's character/); assert.equal(w.log().length, n); assert.equal(crewsOf(w.gm).name, 'Lucky too');
  await w.gm.crews.save({ id: 'c1', name: 'X', members: [m('kieran', 'RONIN'), m('dylan'), m('scott')], displace: ['RONIN'] }); assert.equal(w.may('kieran', 'RONIN'), 'chosen'); assert.equal(w.may('dylan', 'RONIN'), 'not-yours');
  await w.gm.crews.save({ id: 'c1', name: 'X', members: [m('kieran'), m('dylan'), m('scott')] }); assert.equal(crewsOf(w.gm).members[0].actorId, null);
  assert.match(await told(w.gm.crews.save({ id: 'c1', name: 'X', members: [m('dylan', 'IVARS')] })), /does not own/); w.close();
});

/* ================ offline, competing clients, forged and stale requests ================ */
test('no GM connected: what was allowed stays allowed, a request waits and gives nothing, then is judged by itself, removals first', async () => {
  const w = await people(); const k = await w.join('kieran'); await w.own('RONIN', { kieran: 3 }); w.gm.close();
  await k.identity.request({ op: 'add', actorId: 'REDLINE', scopeId: 'c1', confirm: true }); await w.settle();
  assert.deepEqual(chars(k), ['IVARS:primary']); assert.equal(k.identity.pendingRequest().actorId, 'REDLINE'); assert.equal(k.identity.decideNow({ userId: 'kieran', actorId: 'REDLINE', action: 'retail' }).ok, false);
  const gm = await w.join('gm2'); await gm.coreReady(); await w.settle(); assert.deepEqual(chars(k), ['IVARS:primary', 'REDLINE:alternate']); assert.equal(k.identity.pendingRequest(), null); assert.equal(k.identity.lastResult().ok, true); w.close();
});
test('taken back before a GM saw it: nothing happens', async () => {
  const w = await people(); const k = await w.join('kieran'); await k.identity.request({ op: 'add', actorId: 'REDLINE', scopeId: 'c1', confirm: true }); await k.identity.cancelRequest(); await w.settle(); await w.tick(); assert.deepEqual(chars(k), ['IVARS:primary']); w.close();
});
test('a retry returns the first answer; a request made on an old state is refused; both windows then show the new state', async () => {
  const w = await people(); const k = await w.join('kieran'), other = await w.join('kieran'); const req = { op: 'add', actorId: 'REDLINE', scopeId: 'c1', confirm: true, retryId: 'same' };
  assert.equal((await w.ask(k, req)).ok, true); const n = w.log().length, rev = k.identity.lastResult().rev;
  const again = await w.ask(k, req); assert.deepEqual([again.ok, again.rev, w.log().length], [true, rev, n]);
  const stale = k.identity.revision(); await k.game.user.update({ [`flags.${CORE}.identityRequest`]: { id: 'old', op: 'retire', actorId: 'IVARS', scopeId: 'c1', rev: 1, at: 1 } }); await w.settle(); await w.tick();
  assert.equal(k.identity.lastResult().code, 'stale'); assert.equal(k.identity.revision(), stale); assert.deepEqual(chars(other), ['IVARS:primary', 'REDLINE:alternate']);
  await k.game.user.update({ [`flags.${CORE}.identityRequest`]: { id: 'old', op: 'retire', actorId: 'IVARS', scopeId: 'c1', rev: stale, at: 1 } }); await w.settle(); await w.tick(); assert.equal(k.identity.lastResult().code, 'stale'); // the same request again: the same answer
  w.close();
});
test('forged senders: a player cannot write another player\'s record, the journal or the settings, and a name in the message counts for nothing', async () => {
  const w = await people(); const k = await w.join('kieran'); const req = { id: 'f', op: 'retire', actorId: 'RONIN', scopeId: 'c1', rev: 1, userId: 'dylan', at: 1 };
  assert.match(await told(k.send({ op: 'user', id: 'dylan', changes: { [`flags.${CORE}.identityRequest`]: req } })), /permission/);
  assert.match(await told(k.send({ op: 'setting', key: `${CORE}.identityMeta`, value: {} })), /permission/); const j = Object.keys(w.s.world.journals)[0];
  assert.match(await told(k.send({ op: 'createPage', parent: j, data: { flags: { [CORE]: { identity: { seq: 99, changes: [] } } } } })), /permission/); assert.match(await told(k.send({ op: 'updateJournal', id: j, changes: {} })), /permission/);
  await k.game.user.update({ [`flags.${CORE}.identityRequest`]: req }); await w.settle(); await w.tick(); assert.equal(k.identity.lastResult().ok, false); assert.equal(w.may('dylan', 'RONIN'), 'default');
  const u = w.s.world.users.kieran; u._stats.lastModifiedBy = 'dylan'; for (const c of w.s.clients) c.world.users.kieran = structuredClone({ ...u, flags: { [CORE]: { identityRequest: { ...req, id: 'g', actorId: 'IVARS' } } } });
  await w.tick(); assert.equal(w.may('kieran', 'IVARS'), 'default'); assert.equal(w.log().some((e) => e.userId === 'dylan'), false); w.close();
});
test('two players want the same unclaimed sheet and two GM clients decide at the same moment: one winner', async () => {
  for (const first of ['kieran', 'dylan']) {
    const w = await people({ change: (x) => { x.actors.PRIZE = structuredClone(x.actors.PARTY); x.actors.PRIZE.ownership = { default: 0, kieran: 3, dylan: 3 }; } }); const gm2 = await w.join('gm2');
    // A GM may bind a shared sheet; both GMs do it at once, each to another player. The one whose page reaches the server first wins.
    const page = (op) => op.op === 'createPage' && op.data.flags?.[CORE]?.identity, a = w.gm.hold(page), b = gm2.hold(page);
    const x = w.gm.identity.gmDo({ op: 'claim', actorId: 'PRIZE', userId: 'kieran' }), y = gm2.identity.gmDo({ op: 'claim', actorId: 'PRIZE', userId: 'dylan' }); await Promise.all([a.arrived, b.arrived]);
    const [one, two] = first === 'kieran' ? [a, b] : [b, a]; one.release(); await w.settle(); two.release(); const [rx, ry] = await Promise.all([x, y]); await w.settle();
    assert.equal(w.id().gm.overview().claims.PRIZE.userId, first); assert.deepEqual([rx.ok, ry.ok], [first === 'kieran', first === 'dylan']); assert.equal((first === 'kieran' ? ry : rx).code, 'claimed'); assert.equal(w.s.refused, 1); w.close();
  }
});
const FIRST = process.env.ROS_SEED === 'random' ? Math.floor(Math.random() * 1e6) : Number(process.env.ROS_SEED ?? 7), BATCHES = Number(process.env.ROS_BATCHES ?? 3);
for (let b = 0; b < BATCHES; b++) test(`40 rounds, three GM clients, players and GMs changing things at random moments (seed ${FIRST + b}): numbered without a gap, every sheet has one home, every answer is true`, async () => {
  let seed = FIRST + b; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648; let clashes = 0, refusals = 0;
  for (let i = 0; i < 40; i++) {
    const at = `seed ${FIRST + b}, round ${i}`, w = await people({ latency: () => rnd() * 4, change: (x) => { x.actors.PRIZE = structuredClone(x.actors.PARTY); } }); const gms = [w.gm, await w.join('gm2'), await w.join('gm')], k = await w.join('kieran'), d = await w.join('dylan');
    const later = (ms, fn) => w.s.clock.sleep(rnd() * ms).then(fn);
    const said = await Promise.all([later(8, () => gms[0].identity.gmDo({ op: 'claim', actorId: 'PRIZE', userId: 'kieran' })), later(8, () => gms[1].identity.gmDo({ op: 'claim', actorId: 'PRIZE', userId: 'dylan' })), later(8, () => gms[2].identity.gmDo({ op: 'claim', actorId: 'PRIZE', userId: 'scott' })),
      later(8, () => k.identity.request({ op: 'add', actorId: 'REDLINE', scopeId: 'c1', confirm: true })), later(8, () => d.identity.request({ op: 'retire', actorId: 'RONIN', scopeId: 'c1' })), ...gms.map((g) => later(20, () => g.identity.tick('x')))]);
    await w.settle(); await Promise.all(gms.map((g) => g.identity.tick('x'))); await w.settle();
    const log = w.log(), o = w.id().gm.overview(), won = said.slice(0, 3).filter((r) => r.ok);
    assert.deepEqual(log.map((e) => e.seq), log.map((_, n) => n + 1), at); assert.equal(won.length, 1, at); assert.equal(o.claims.PRIZE.userId, won[0].changes.find((c) => c.t === 'claim').userId, at);
    assert.equal(log.filter((e) => e.kind === 'self').length, [k, d].filter((c) => c.identity.lastResult().ok).length, at); assert.equal(k.identity.pendingRequest(), null, at); assert.equal(d.identity.pendingRequest(), null, at);
    for (const c of [k, d]) { const r = c.identity.lastResult(); if (!r.ok) { refusals++; assert.equal(r.code, 'stale', at); } } assert.equal(k.identity.revision(), w.gm.identity.revision(), at); clashes += w.s.refused; w.close();
  }
  console.log(`identity rounds, seed ${FIRST + b}: ${JSON.stringify({ clashes, refusals })}`); assert.ok(clashes > 10); // the races really happened
});

/* ================ failing safe ================ */
test('before the first start, and with a damaged or deleted record, nobody may trade; it is never read as an empty world; a GM repairs it', async () => {
  const w = await people({ start: false }); const k = await w.join('kieran'); assert.equal(k.identity.status().state, 'setup'); assert.equal(w.may('kieran', 'IVARS', 'retail', null, k), 'service'); assert.match(await told(k.identity.request({ op: 'add', actorId: 'REDLINE', scopeId: 'c1' })), /first time a GM connects/);
  assert.equal(crewsOf(k).members[0].character, 'IVARS'); // older callers still see who is in the crew
  await w.gm.coreReady(); await w.settle(); await w.ask(k, { op: 'add', actorId: 'REDLINE', scopeId: 'c1', confirm: true });
  const j = Object.keys(w.s.world.journals)[0], pages = Object.values(w.s.world.journals[j].pages).sort((a, b) => a.flags[CORE].identity.seq - b.flags[CORE].identity.seq);
  for (const break_ of [{ op: 'deletePage', parent: j, id: pages.at(-1)._id }, { op: 'deletePage', parent: j, id: pages[0]._id }, { op: 'deleteJournal', id: j }]) {
    await w.gm.send(break_); await w.settle(); assert.equal(w.id().status().state, 'unavailable'); assert.equal(w.may('kieran', 'IVARS'), 'service'); assert.equal(w.may('alex', 'NEWBOKE'), 'service');
    await w.tick(); assert.equal(w.id().status().state, 'unavailable'); assert.ok(w.gm.notices.some((n) => /damaged or was deleted/.test(n))); }
  assert.equal(await w.id().gm.repair(), true); await w.settle(); assert.equal(w.id().status().state, 'ready'); assert.deepEqual(chars(k), ['IVARS:primary', 'REDLINE:alternate']); assert.equal(w.may('alex', 'NEWBOKE'), 'personal');
  assert.equal((await w.ask(k, { op: 'retire', actorId: 'REDLINE', scopeId: 'c1' })).ok, true); await w.gm.coreReady(); assert.equal(w.id().status().state, 'ready'); w.close();
});
test('a repair carries the numbering on: nothing done later looks older, a request from before it is stale, two GMs repairing at once make one repair', async () => {
  const w = await people(); const k = await w.join('kieran'), gm2 = await w.join('gm2');
  await w.ask(k, { op: 'add', actorId: 'REDLINE', scopeId: 'c1', confirm: true });
  const rev = w.id().revision(), j = Object.keys(w.s.world.journals)[0], pages = Object.values(w.s.world.journals[j].pages);
  await w.gm.send({ op: 'deletePage', parent: j, id: pages[0]._id }); await w.settle(); assert.equal(w.id().status().state, 'unavailable');
  await Promise.all([w.id().gm.repair(), w.id(gm2).gm.repair()]); await w.settle();
  assert.equal(w.id().status().state, 'ready'); assert.equal(w.id().revision(), rev + 1);
  assert.equal(Object.values(w.s.world.journals[j].pages).filter((p) => p.flags[CORE].identity.kind === 'repair').length, 1);
  assert.ok(w.id().gm.overview().log.length >= 2, 'earlier history stays visible');
  assert.equal((await w.ask(k, { op: 'retire', actorId: 'REDLINE', scopeId: 'c1' })).rev, rev + 2);
  assert.equal(w.id(gm2).revision(), rev + 2); await w.gm.coreReady(); assert.equal(w.id().status().state, 'ready'); w.close();
});
test('no crews at all: each player buys retail as their own assigned character, bound once; a newly assigned sheet does not change it', async () => {
  const w = await people({ crews: {} }); assert.equal(w.id().status().configured, false); assert.equal(w.may('kieran', 'IVARS'), 'personal'); assert.equal(w.may('kieran', 'IVARS', 'request'), 'not-in-crew');
  await w.assign('kieran', 'REDLINE'); await w.tick(); assert.equal(w.may('kieran', 'REDLINE'), 'unclaimed'); assert.equal(w.may('kieran', 'IVARS'), 'personal');
  await w.gm.send({ op: 'user', id: 'new', changes: {} }).catch(() => {}); w.close();
});
test('a new player without a crew is set up by itself once they have a character of their own; a shared or lent one is not taken', async () => {
  const w = await people({ change: (x) => { x.users.nina = { name: 'Nina', isGM: false }; x.actors.NINA = structuredClone(x.actors.REDLINE); x.actors.NINA.ownership = { default: 0, nina: 3 }; } });
  assert.equal(w.may('nina', 'NINA'), 'unclaimed'); await w.assign('nina', 'PARTY'); await w.own('PARTY', { nina: 3 }); await w.tick(); assert.equal(w.may('nina', 'PARTY'), 'unclaimed');
  await w.own('RONIN', { nina: 3 }); await w.assign('nina', 'RONIN'); await w.tick(); assert.equal(w.may('nina', 'RONIN'), 'not-yours');
  await w.assign('nina', 'NINA'); await w.tick(); assert.equal(w.may('nina', 'NINA'), 'personal');
  await w.id().gm.change({ op: 'release', actorId: 'NINA' }); await w.tick(); assert.equal(w.may('nina', 'NINA'), 'unclaimed'); // a GM took it away: not taken again by itself
  await w.id().gm.change({ op: 'claim', actorId: 'NINA', userId: 'nina' }); await w.settle(); assert.equal(w.may('nina', 'NINA'), 'personal'); w.close();
});
test('disabled accounts, GMs, blocked and storage sheets, deleted characters, lost owner access', async () => {
  const w = await people(); const mark = (kind) => w.id().gm.change({ op: 'mark', actorId: 'IVARS', kind }).then(w.settle);
  await mark('blocked'); assert.equal(w.may('kieran', 'IVARS'), 'blocked'); await mark('storage'); assert.equal(w.may('kieran', 'IVARS'), 'storage'); await mark('borrowed'); assert.equal(w.may('kieran', 'IVARS'), 'default'); // its own player is not affected by "on loan"
  await w.own('IVARS', { kieran: 0 }); assert.equal(w.may('kieran', 'IVARS'), 'not-owner'); assert.equal(w.id().gm.overview().claims.IVARS.userId, 'kieran'); await w.own('IVARS', { kieran: 3 }); assert.equal(w.may('kieran', 'IVARS'), 'default');
  await w.gm.send({ op: 'user', id: 'kieran', changes: { role: 0 } }); await w.settle(); assert.equal(w.may('kieran', 'IVARS'), 'user'); assert.equal(w.may('gm', 'IVARS'), 'user');
  await w.gm.send({ op: 'deleteActor', id: 'RONIN' }); await w.settle(); assert.equal(w.may('dylan', 'RONIN'), 'deleted'); w.close();
});

/* ================ the windows ================ */
test('the player\'s window: own crew only, plain reasons without names, waiting and taking back; the GM page lists what needs a look', async () => {
  const w = await people({ crews: { c1: { name: 'Lucky', userIds: ['kieran', 'dylan'], actors: {} }, c2: { name: 'Rats', userIds: ['scott'], actors: {} } } }); await w.own('RONIN', { kieran: 3 }); const k = await w.join('kieran'); const win = k.manager.openCharacterManager();
  win.folds.add('add:c1'); let html = await win._renderHTML(); assert.match(html, /Lucky/); assert.equal(/Rats|Dylan|Scott/.test(html), false); assert.match(html, /another player&#x27;s character|another player's character/); assert.match(html, /Several players have this sheet/);
  await k.identity.request({ op: 'add', actorId: 'REDLINE', scopeId: 'c1', confirm: true }); await w.settle(); w.gm.close(); assert.match(await win._renderHTML(), /Waiting for a GM to connect: add Redline\. Nothing has changed yet/);
  const gm = await w.join('gm'); await gm.coreReady(); await w.settle(); assert.match(await win._renderHTML(), /Use now/); assert.match(await win._renderHTML(), /Alternate/);
  const ed = gm.editor.openCrewEditor('characters'); html = await ed._renderHTML(); assert.match(html, /Campaign date: 2045-08-08/); ed.idFolds.add('homes'); ed.idFolds.add('log'); html = await ed._renderHTML(); assert.match(html, /Asked by Kieran\. Ivars is active in Lucky for Kieran/);
  ed.sel = 'c1'; html = await ed._renderHTML(); assert.match(html, /Also plays Redline here/); assert.match(html, /Plays Ronin in this crew \(their own character\)/); w.close();
});

/* ================ pure rules ================ */
const ctx = (o = {}) => ({ user: (u) => (u in (o.users ?? { a: 1, b: 1 }) ? { isGM: false, disabled: false } : null), actor: (x) => ({ character: true }), owns: () => true, owners: () => ['a'], assigned: () => null, assignees: () => [], users: ['a', 'b'], date: { iso: '2045-08-08', source: 'x' }, scopes: [{ id: 'c', name: 'C', source: 'crew', members: [{ userId: 'a' }, { userId: 'b' }] }], ...o });
test('a record with a gap, a double or something unknown is not trusted at all', () => {
  const e = (seq, changes = []) => ({ seq, changes }); assert.equal(fold([e(1), e(2)]).rev, 2); assert.equal(fold([e(1), e(3)]), null); assert.equal(fold([e(1), e(1)]), null); assert.equal(fold([e(2)]), null); assert.equal(fold([e(1, [{ t: 'grant-everything' }])]), null); assert.equal(fold([{ seq: 1 }]), null);
});
test('what a change leads to can be looked at without making it; seeding an existing state adds nothing twice', () => {
  const c = ctx({ assigned: (u) => (u === 'a' ? 'A' : null), assignees: () => ['a'] }), s1 = preview(emptyState(), seed({}, c)); assert.equal(s1.claims.A.userId, 'a'); assert.deepEqual(upkeep(s1, c), []);
  const g = gmChange({ op: 'mark', actorId: 'A', kind: 'blocked' }, s1, c); assert.equal(decide({ userId: 'a', actorId: 'A', action: 'retail' }, s1, c).ok, true); assert.equal(decide({ userId: 'a', actorId: 'A', action: 'retail' }, preview(s1, g.changes), c).code, 'blocked');
});
test('home protection holds in both directions: a second player cannot add it, and neither unknown actions nor unknown operations pass', () => {
  const s = preview(emptyState(), [{ t: 'claim', actorId: 'A', userId: 'a', how: 'self' }]), c = ctx(); assert.equal(selfChange({ op: 'add', userId: 'b', actorId: 'A', scopeId: 'c', confirm: true, rev: 0 }, s, c).code, 'not-yours');
  assert.equal(decide({ userId: 'a', actorId: 'A', action: 'steal', scopeId: 'c' }, s, c).code, 'action'); assert.equal(selfChange({ op: 'grant', userId: 'a', actorId: 'A', scopeId: 'c', rev: s.users.a }, s, c).code, 'op'); assert.equal(resolve(null, 'a', s, c).primary, null);
});
