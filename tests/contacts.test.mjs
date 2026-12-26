import test from 'node:test';
import assert from 'node:assert/strict';
import { WORDS, TYPES, cleanPerson, cleanPeople, cleanLabels, cleanLinks, cleanOwn, resolve, cardFor, seenLabels, labelsUsed, summary, introduce, settle, setWord, reveal, block, relabel, withoutPerson, byStanding, keep, cleanTexts, addText } from '../scripts/contacts-core.js';
import { setOf } from '../scripts/picker.js';

// Ids as Foundry makes them: letters and digits only.
const P = 'personBar00000001', IV = 'actorIvars0000001', SE = 'actorSess00000001', TQ = 'actorTorque000001', JR = 'actorJackrabbit01';
const bar = () => cleanPeople({ [P]: { name: 'Marta Vale', about: 'Pours at the Afterlife.', hello: 'What are you having?', where: 'The Afterlife', labels: ['Bartender', { t: 'Fixer', quiet: true }] } });
let n = 0; const token = () => `tok${String(++n).padStart(6, '0')}`;
const own = (o) => Object.fromEntries(Object.entries(o).map(([a, v]) => [a, cleanOwn(v)]));
const state = (people, links, o = {}) => resolve({ people, links: cleanLinks(links), own: own(o) });

test('a person needs a name and nothing else', () => {
  assert.equal(cleanPerson({}), null); assert.equal(cleanPerson({ name: '   ' }), null); assert.equal(cleanPerson(null), null);
  assert.deepEqual(cleanPerson({ name: '  Old   Reyes ' }), { name: 'Old Reyes', img: '', actorId: '', about: '', hello: '', where: '', labels: [], askFirst: false, auto: '', tell: '', retired: false });
  assert.deepEqual(Object.keys(cleanPeople({ ok1: { name: 'A' }, 'bad id': { name: 'B' }, ok2: {} })), ['ok1']);
});
test('labels: any word, several or none, the same word once, open unless kept quiet', () => {
  assert.deepEqual(cleanLabels(['Bartender', { t: 'Fixer', quiet: true }, 'bartender', '', '  Tyger   Claws ']), [{ t: 'Bartender', quiet: false }, { t: 'Fixer', quiet: true }, { t: 'Tyger Claws', quiet: false }]);
  assert.equal(cleanLabels(Array.from({ length: 30 }, (_, i) => `L${i}`)).length, 12); assert.deepEqual(cleanLabels(null), []);
  assert.equal(TYPES.length, 22); assert.equal(new Set(TYPES).size, 22);
  const people = cleanPeople({ a: { name: 'A', labels: ['Fixer', 'Tyger Claws', 'Aldecaldos'] }, b: { name: 'B', labels: ['tyger claws', 'Zebra'] } });
  assert.deepEqual(labelsUsed(people).slice(22), ['Aldecaldos', 'Tyger Claws', 'Zebra']); assert.deepEqual(labelsUsed({}), [...TYPES]);
});

test('added quietly: they know them, with the word and the date the GM gave', () => {
  const people = bar(), r = introduce({}, {}, { personId: P, to: [SE], how: 'quiet', word: 'Good', since: 2385833512, now: 5, token });
  assert.deepEqual(r.added, [SE]);
  const s = state(people, r.links);
  assert.deepEqual(s.knows[P], { [SE]: { word: 'Good', sees: [], since: 2385833512, via: '' } }); assert.deepEqual(s.pending, []);
});
test('an invitation waits until that character goes; the answer does not depend on anyone\'s clock', () => {
  const people = bar(), { links } = introduce({}, {}, { personId: P, to: [SE, TQ], how: 'invite', via: IV, line: 'Ivars sent me.', now: 9_999_999_999, token });
  const k = links[P][SE].k; let s = state(people, links);
  assert.deepEqual(s.knows[P], {}); assert.deepEqual(s.pending.map((p) => [p.to, p.by, p.mode, p.line, p.needsOk]), [[SE, 'gm', 'invite', 'Ivars sent me.', false], [TQ, 'gm', 'invite', 'Ivars sent me.', false]]);
  s = state(people, links, { [SE]: { met: { [P]: { k, since: 100 } } } }); // her computer may say any time at all
  assert.deepEqual(s.knows[P], { [SE]: { word: 'New', sees: [], since: 100, via: IV } }); assert.deepEqual(s.pending.map((p) => p.to), [TQ]);
  // an answer to some other invitation is no answer to this one
  assert.deepEqual(state(people, links, { [TQ]: { met: { [P]: { k: 'someOtherToken', since: 1 } } } }).knows[P], {});
  // no line of their own: the person's first words are used
  assert.equal(state(people, introduce({}, {}, { personId: P, to: [SE], token }).links).pending[0].line, 'What are you having?');
});
test('a meeting the GM plays: the player goes, the GM says when they have met', () => {
  const people = bar(); let { links } = introduce({}, {}, { personId: P, to: [SE], how: 'play', token });
  assert.deepEqual(state(people, links).pending.map((p) => [p.mode, p.asked]), [['play', false]]);
  const went = { [SE]: { asked: { [P]: links[P][SE].k } } };
  assert.deepEqual(state(people, links, went).pending.map((p) => [p.mode, p.asked]), [['play', true]]); assert.deepEqual(state(people, links, went).knows[P], {});
  links = settle(links, P, SE, 777, 1);
  assert.deepEqual(state(people, links, went), { knows: { [P]: { [SE]: { word: 'New', sees: [], since: 777, via: '' } } }, pending: [] });
});

test('a crewmate gives their name: no GM needed, and only someone who knows them can', () => {
  const people = bar(), base = introduce({}, {}, { personId: P, to: [IV], how: 'quiet', since: 1, token }).links;
  const gave = { [IV]: { intro: { [P]: { [JR]: { k: 'introOne', at: 50 } } } } };
  let s = state(people, base, gave);
  assert.deepEqual(s.pending.map((p) => [p.to, p.by, p.via, p.needsOk, p.k]), [[JR, IV, IV, false, 'introOne']]);
  s = state(people, base, { ...gave, [JR]: { met: { [P]: { k: 'introOne', since: 60 } } } });
  assert.deepEqual(s.knows[P][JR], { word: 'New', sees: [], since: 60, via: IV }); assert.deepEqual(s.pending, []);
  // Jackrabbit passes it on to Torque: a chain works
  s = state(people, base, { ...gave, [JR]: { met: { [P]: { k: 'introOne', since: 60 } }, intro: { [P]: { [TQ]: { k: 'introTwo', at: 70 } } } }, [TQ]: { met: { [P]: { k: 'introTwo', since: 80 } } } });
  assert.deepEqual(Object.keys(s.knows[P]).sort(), [IV, JR, TQ].sort());
  // two strangers can't vouch each other into knowing someone
  s = state(people, {}, { [SE]: { intro: { [P]: { [TQ]: { k: 'x1', at: 1 } } }, met: { [P]: { k: 'x2', since: 1 } } }, [TQ]: { intro: { [P]: { [SE]: { k: 'x2', at: 1 } } }, met: { [P]: { k: 'x1', since: 1 } } } });
  assert.deepEqual(s, { knows: { [P]: {} }, pending: [] });
  // introducing yourself to yourself is nothing
  assert.deepEqual(state(people, base, { [IV]: { intro: { [P]: { [IV]: { k: 'self', at: 1 } } } } }).pending, []);
});
test('an introduction never resets what is already there, and passes on nothing but the open labels', () => {
  const people = bar(); let links = introduce({}, {}, { personId: P, to: [IV], how: 'quiet', word: 'Trusted', sees: ['Fixer'], since: 1, token }).links;
  const before = structuredClone(links);
  const again = introduce(links, state(people, links).knows[P], { personId: P, to: [IV], how: 'invite', word: 'New', token });
  assert.deepEqual(again.added, []); assert.deepEqual(again.links, before);
  // a crewmate's introduction to someone who already knows them does nothing either
  assert.deepEqual(state(people, links, { [SE]: { intro: { [P]: { [IV]: { k: 'late', at: 5 } } } } }).pending, []);
  // Ivars sees both labels; whoever he introduces sees the open one only, and starts at New
  const s = state(people, links, { [IV]: { intro: { [P]: { [SE]: { k: 'i1', at: 5 } } } }, [SE]: { met: { [P]: { k: 'i1', since: 9 } } } });
  assert.deepEqual(cardFor(P, people[P], s.knows[P][IV]).labels, ['Bartender', 'Fixer']); assert.equal(cardFor(P, people[P], s.knows[P][IV]).word, 'Trusted');
  assert.deepEqual(cardFor(P, people[P], s.knows[P][SE]).labels, ['Bartender']); assert.equal(cardFor(P, people[P], s.knows[P][SE]).word, 'New');
  // the GM lights the quiet label for Sess, then puts it out again
  links = reveal(links, P, SE, 'fixer', true);
  assert.deepEqual(seenLabels(people[P], cleanLinks(links)[P][SE].sees), ['Bartender', 'Fixer']);
  assert.deepEqual(seenLabels(people[P], cleanLinks(reveal(links, P, SE, 'Fixer', false))[P][SE].sees), ['Bartender']);
  // and what she already had is kept when the GM invites her properly later
  links = setWord(links, P, SE, 'Good');
  const later = introduce(links, {}, { personId: P, to: [SE], how: 'quiet', word: 'New', since: 3, token }).links;
  assert.equal(later[P][SE].word, 'Good'); assert.deepEqual(later[P][SE].sees, ['fixer']); // stored as typed, matched without regard to case
});
test('"ask me first": a player\'s introduction of them waits for the GM, who lets it through, plays it or says no', () => {
  const people = cleanPeople({ [P]: { name: 'Static', askFirst: true } }), base = introduce({}, {}, { personId: P, to: [IV], how: 'quiet', token }).links;
  const o = { [IV]: { intro: { [P]: { [JR]: { k: 'ask1', at: 5 } } } }, [JR]: { met: { [P]: { k: 'ask1', since: 9 } } } };
  let s = state(people, base, o);
  assert.deepEqual(s.pending.map((p) => [p.to, p.by, p.needsOk]), [[JR, IV, true]]); assert.equal(s.knows[P][JR], undefined); // going early changes nothing
  // let it through: it becomes the GM's own invitation
  const through = introduce(base, s.knows[P], { personId: P, to: [JR], how: 'invite', via: IV, token }).links;
  assert.deepEqual(state(people, through, o).pending.map((p) => [p.to, p.by, p.needsOk, p.via]), [[JR, 'gm', false, IV]]);
  assert.deepEqual(state(people, through, { ...o, [JR]: { met: { [P]: { k: through[P][JR].k, since: 9 } } } }).knows[P][JR], { word: 'New', sees: [], since: 9, via: IV });
  // no: gone, and the same introduction can't come back; a new one is asked about again
  const no = block(base, P, JR, ['ask1'], 6);
  assert.deepEqual(state(people, no, o).pending, []);
  assert.deepEqual(state(people, no, { [IV]: { intro: { [P]: { [JR]: { k: 'ask2', at: 7 } } } } }).pending.map((p) => p.k), ['ask2']);
});
test('taking it back and forgetting', () => {
  const people = bar(); let links = introduce({}, {}, { personId: P, to: [IV, SE], how: 'quiet', word: 'Good', since: 1, token }).links;
  links = block(links, P, SE, [], 2);
  assert.deepEqual(Object.keys(state(people, links).knows[P]), [IV]);
  // someone who came to know them through a crewmate: that introduction stops counting
  const o = { [IV]: { intro: { [P]: { [TQ]: { k: 'viaIvars', at: 3 } } } }, [TQ]: { met: { [P]: { k: 'viaIvars', since: 4 } } } };
  assert.ok(state(people, links, o).knows[P][TQ]);
  assert.equal(state(people, block(links, P, TQ, ['viaIvars'], 5), o).knows[P][TQ], undefined);
  // a retired person keeps who they know, and meets nobody new
  const retired = cleanPeople({ [P]: { ...people[P], retired: true } });
  assert.deepEqual(Object.keys(state(retired, links, { [IV]: { intro: { [P]: { [JR]: { k: 'r1', at: 9 } } } } }).knows[P]), [IV]);
  assert.deepEqual(state(retired, links, { [IV]: { intro: { [P]: { [JR]: { k: 'r1', at: 9 } } } } }).pending, []);
  assert.deepEqual(withoutPerson(links, P), {});
});

test('what reaches a player: their own view of the person and nothing else', () => {
  const people = cleanPeople({ [P]: { name: 'Marta Vale', actorId: 'actorMarta0000001', img: 'm.webp', about: 'Pours.', hello: 'Hi.', where: 'Afterlife', labels: ['Bartender', { t: 'Fixer', quiet: true }], askFirst: true } });
  const card = cardFor(P, people[P], { word: 'Good', sees: [], since: 5, via: IV });
  assert.deepEqual(card, { id: P, name: 'Marta Vale', img: 'm.webp', about: 'Pours.', hello: 'Hi.', where: 'Afterlife', labels: ['Bartender'], word: 'Good', since: 5, via: IV, retired: false });
  assert.ok(!JSON.stringify(card).includes('Fixer')); assert.ok(!('actorId' in card)); assert.ok(!('askFirst' in card));
  assert.deepEqual(cardFor(P, people[P], undefined).word, 'New');
});
test('renaming or removing a label follows through to what characters were shown', () => {
  let links = reveal({}, P, SE, 'Fixer', true);
  assert.deepEqual(relabel(links, P, 'fixer', 'Broker')[P][SE].sees, ['Broker']); assert.deepEqual(relabel(links, P, 'Fixer')[P][SE].sees, []);
  assert.deepEqual(relabel(links, 'nobodyHere', 'Fixer'), links);
});
test('the cast list says who knows them in words', () => {
  const name = (id) => ({ [IV]: 'Ivars', [SE]: 'Sess', [TQ]: 'Torque', [JR]: 'Jackrabbit' })[id];
  assert.equal(summary({}, [], name), "Nobody's contact yet");
  assert.equal(summary({ [IV]: {} }, [{ to: SE }], name), 'Contact of Ivars · sent to Sess');
  assert.equal(summary({}, [{ to: SE }], name), 'Sent to Sess');
  assert.equal(summary({ [IV]: {}, [SE]: {}, [TQ]: {}, [JR]: {} }, [], name), 'Contact of Ivars, Jackrabbit and 2 more');
});
test('order: friends first, trouble last', () => {
  const list = WORDS.map((word, i) => ({ word, name: `N${i}` })).concat([{ word: 'Good', name: 'Aaa' }]).sort(byStanding);
  assert.deepEqual(list.map((x) => `${x.word}:${x.name}`), ['Trusted:N2', 'Good:Aaa', 'Good:N1', 'New:N0', 'Burned:N3', 'Hostile:N4']);
});
test('what is stored is cleaned: odd words, odd ids and broken records fall away', () => {
  assert.deepEqual(cleanLinks({ [P]: { [SE]: { state: 'weird', word: 'Friendly', sees: ['A', 'a'], no: ['ok1', 'not ok'], since: 'x' }, 'bad id': {} }, 'bad id': {} }),
    { [P]: { [SE]: { state: '', k: '', word: '', since: null, via: '', line: '', sees: ['A'], no: ['ok1'], at: 0 } } });
  assert.deepEqual(cleanOwn({ met: { [P]: { k: 'ok1', since: 'x' }, bad: {} }, asked: { [P]: 'ok2', other: 5 }, intro: { [P]: { [SE]: { k: 'ok3', at: 4 }, [TQ]: {} } } }),
    { met: { [P]: { k: 'ok1', since: null } }, asked: { [P]: 'ok2' }, intro: { [P]: { [SE]: { k: 'ok3', at: 4 } } } });
  assert.deepEqual(cleanOwn(null), { met: {}, asked: {}, intro: {} });
});

test('a pair of quote marks typed around a line is dropped, quotes inside it stay', () => {
  assert.equal(cleanPerson({ name: 'Joe', hello: '"Lets get SHREDDED"' }).hello, 'Lets get SHREDDED'); assert.equal(cleanPerson({ name: 'Joe', hello: '“Hey.”' }).hello, 'Hey.');
  assert.equal(cleanPerson({ name: 'Joe', hello: '"Yes" and "no"' }).hello, '"Yes" and "no"'); assert.equal(cleanPerson({ name: 'Joe', hello: 'They call me "Joe"' }).hello, 'They call me "Joe"');
  assert.equal(introduce({}, {}, { personId: P, to: [SE], line: '"Hi there"', token }).links[P][SE].line, 'Hi there');
});
test('messages are kept per person and character, the last 20, cleaned', () => {
  let t = addText({}, P, [SE, TQ], '"Call me."', 5); t = addText(t, P, [SE], 'Now.', 6);
  assert.deepEqual(t[P][SE], [{ t: 'Call me.', at: 5 }, { t: 'Now.', at: 6 }]); assert.equal(t[P][TQ].length, 1);
  for (let i = 0; i < 30; i++) t = addText(t, P, [SE], `m${i}`); assert.equal(t[P][SE].length, 20); assert.equal(t[P][SE].at(-1).t, 'm29');
  assert.deepEqual(cleanTexts({ 'bad id': { a: [{ t: 'x' }] }, ok: { b: [{ t: '' }, null, { t: 'y' }] } }), { ok: { b: [{ t: 'y', at: null }] } });
});
test('the picker says what is ticked: a crew, everyone, some, nobody', () => {
  const crews = [{ id: 'c1', values: ['a', 'b', 'gone'] }, { id: 'c2', values: ['c'] }], can = ['a', 'b', 'c', 'd'];
  assert.equal(setOf([], can, crews), ''); assert.equal(setOf(['b', 'a'], can, crews), 'crew:c1'); assert.equal(setOf(can, can, crews), 'all'); assert.equal(setOf(['a', 'c'], can, crews), 'some');
  assert.equal(setOf(['b'], ['b', 'c'], crews), 'crew:c1', 'whoever has it already does not count'); assert.equal(setOf(['a'], ['a'], []), 'all');
});

test('once met, they are yours: retiring them, "ask me first" or the crewmate becoming a stranger takes nothing away', () => {
  const people = bar(); let links = introduce({}, {}, { personId: P, to: [IV], how: 'quiet', token }).links;
  links = introduce(links, { [IV]: {} }, { personId: P, to: [TQ], how: 'invite', token, now: 9 }).links;
  const kT = links[P][TQ].k, o = { [IV]: { intro: { [P]: { [SE]: { k: 'introIvSe0000001', at: 10 } } } }, [SE]: { met: { [P]: { k: 'introIvSe0000001', since: 77 } } }, [TQ]: { met: { [P]: { k: kT, since: 78 } } } };
  const before = state(people, links, o);
  assert.deepEqual(Object.keys(before.knows[P]).sort(), [IV, SE, TQ].sort()); assert.equal(before.knows[P][SE].via, IV);
  // Not written down yet, each of these would have taken Sess's contact away.
  assert.equal(state({ [P]: { ...people[P], retired: true } }, links, o).knows[P][SE], undefined);
  const r = keep(cleanLinks(links), before.knows);
  assert.equal(r.kept, 2); assert.equal(r.links[P][SE].state, 'knows'); assert.equal(r.links[P][SE].via, IV); assert.equal(r.links[P][SE].since, 77); assert.equal(r.links[P][TQ].since, 78);
  assert.equal(keep(r.links, state(people, r.links, o).knows).kept, 0, 'nothing left to write the second time');
  for (const change of [{ retired: true }, { askFirst: true }]) { const s = state({ [P]: { ...people[P], ...change } }, r.links, o); assert.deepEqual(Object.keys(s.knows[P]).sort(), [IV, SE, TQ].sort()); assert.deepEqual(s.pending, []); }
  const gone = state(people, block(r.links, P, IV, [], 20), o);
  assert.equal(gone.knows[P][IV], undefined); assert.equal(gone.knows[P][SE].via, IV); assert.equal(gone.knows[P][TQ].since, 78);
  const noOwn = state(people, r.links, {}); assert.deepEqual(Object.keys(noOwn.knows[P]).sort(), [IV, SE, TQ].sort(), 'no longer hangs on anybody\'s own record');
  // The GM can still take it away from that one character, and what they had been shown is kept through all of it.
  const shown = reveal(r.links, P, SE, 'Fixer', true); assert.deepEqual(state(people, shown, o).knows[P][SE].sees, ['Fixer']);
  assert.equal(state(people, block(r.links, P, SE, ['introIvSe0000001'], 30), o).knows[P][SE], undefined);
});

test('conversations: both sides in order, what is new, what nobody answered', async () => {
  const { talkOf, nextStamp, unanswered, unread, cleanSays, addText, cleanStamps } = await import('../scripts/contacts-core.js');
  const P = 'person1', A = 'actor1';
  let texts = addText({}, P, [A], 'You around?', 5, 100), says = [];
  let t = talkOf(texts[P][A], says); assert.equal(unread(t, 0), 1); assert.equal(unread(t, 100), 0); assert.deepEqual(unanswered(t), []);
  says = [{ t: 'Always.', at: 5, w: nextStamp(t, 40) }]; // this computer's clock is behind
  t = talkOf(texts[P][A], says); assert.deepEqual(t.map((m) => [m.t, m.me]), [['You around?', false], ['Always.', true]]); assert.equal(t[1].w, 101);
  says.push({ t: 'Why?', at: 5, w: nextStamp(t, 40) }); t = talkOf(texts[P][A], says);
  assert.deepEqual(unanswered(t).map((m) => m.t), ['Always.', 'Why?']); assert.deepEqual(unanswered(t, 102), []); assert.deepEqual(unanswered(t, 101).map((m) => m.t), ['Why?']);
  texts = addText(texts, P, [A], 'Job.', 5, nextStamp(t, 60)); t = talkOf(texts[P][A], says); assert.equal(t.at(-1).t, 'Job.'); assert.deepEqual(unanswered(t), []);
  // Lines from before 0.19 have no stamp: they come first and are never "new".
  assert.deepEqual(talkOf([{ t: 'old', at: 1 }, { t: 'older style', at: 1 }], [{ t: 'hi', at: 1, w: nextStamp(talkOf([{ t: 'old', at: 1 }]), 9) }]).map((m) => m.t), ['old', 'older style', 'hi']); assert.equal(unread([{ t: 'old', me: false }], 0), 0);
  assert.deepEqual(cleanSays({ [P]: [{ t: ' ' }, { t: '"Yes."', at: 3, w: 7 }], 'bad id': [{ t: 'x' }], empty: [] }), { [P]: [{ t: 'Yes.', at: 3, w: 7 }] });
  assert.equal(cleanSays({ [P]: Array.from({ length: 30 }, (_, i) => ({ t: `m${i}`, w: i })) })[P].length, 20); assert.deepEqual(cleanStamps({ a: 1, b: 'x' }), { a: 1 });
});

test('a call: it rings, says who it is only when it runs by itself, and nothing else about an invitation changes', () => {
  const people = bar(), call = introduce({}, {}, { personId: P, to: [IV], how: 'call', line: 'Pick up.', token }).links;
  assert.equal(cleanLinks(call)[P][IV].call, true); assert.equal(cleanLinks(call)[P][IV].state, 'invited');
  const w = state(people, call, {}).pending[0]; assert.equal(w.mode, 'invite'); assert.equal(w.call, true); assert.equal(w.line, 'Pick up.');
  assert.ok(state(people, call, { [IV]: { met: { [P]: { k: w.k, since: 5 } } } }).knows[P][IV], 'adding the caller works like adding any number');
  assert.equal(state(people, introduce({}, {}, { personId: P, to: [IV], how: 'play', token }).links, {}).pending[0].call, true, 'a call the GM plays rings too');
  const card = introduce(call, {}, { personId: P, to: [IV], how: 'invite', token }).links; assert.equal(state(people, card, {}).pending[0].call, false, 'sent again as a card: it no longer rings');
});

test('auto-reply: once per silence, theirs, and never an answer; who a GM hears about', async () => {
  const { talkOf, unanswered, unread, cleanSays, autoNow, tells, cleanPerson, cardFor: card } = await import('../scripts/contacts-core.js');
  assert.equal(autoNow([]), true);
  const says = cleanSays({ p1: [{ t: 'You there?', w: 1 }, { t: 'Busy. Leave a message.', w: 2, auto: true }, { t: 'Call me.', w: 3 }] }).p1;
  let t = talkOf([], says); assert.deepEqual(t.map((m) => m.me), [true, false, true]); assert.equal(autoNow(t), false, 'not a second time');
  assert.deepEqual(unanswered(t).map((m) => m.t), ['You there?', 'Call me.'], 'the GM still has both lines'); assert.deepEqual(unanswered(t, 1).map((m) => m.t), ['Call me.']); assert.equal(unread(t, 1), 1);
  t = talkOf([{ t: 'Here now.', w: 4 }], says); assert.equal(autoNow(t, 4 + 3600001), true, 'the GM wrote and left: next time it answers again'); assert.equal(autoNow(t, 60000), false, 'the GM is there: it does not talk over them'); assert.deepEqual(unanswered(t), []);
  const p = cleanPerson({ name: 'Mox', auto: '"Not now."', tell: 'off' }); assert.equal(p.auto, 'Not now.'); assert.equal(tells(p, true), false); assert.equal(tells({ ...p, tell: 'on' }, false), true); assert.equal(tells({ tell: '' }, false), false); assert.equal(tells({ tell: '' }), true);
  assert.equal(cleanPerson({ name: 'Mox', tell: 'loud' }).tell, '');
  const seen = card('p1', p, {}); assert.ok(!('auto' in seen) && !('tell' in seen), 'neither is on a player\'s card');
});
