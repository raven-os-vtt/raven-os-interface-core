/**
 * RAVEN//OS — Interface Core · character identity service (0.10.0)
 *
 *   game.modules.get('raven-os-interface-core').api.crews.identity   (also api.identity)
 *
 * Whose character is it, in which crew may they trade with it, and who else did a GM allow? Rules: identity-core.js.
 * No wallets, orders or other module data belong here.
 *
 * Store: one GM-only journal ("RAVEN//OS identity"). Every accepted change is one page, numbered 1, 2, 3…, with a fixed
 * id per number. The server refuses a second page with the same id, so of two GM clients (or two tabs of one GM) that
 * decide at the same moment exactly one wins; the other reads the result and decides again. State is the replay of the
 * pages, which is also the audit trail. Players never write here.
 *
 * Asking: a player writes one request into their OWN user record. The server lets nobody but that user (or a GM) write
 * it, so the record it sits in says who is asking; a user id inside the message is ignored. It works with no GM
 * connected: the request waits there, gives nothing, and is judged when a GM client connects.
 *
 * Failing safe: no journal yet = 'setup'; a journal that is missing, has a gap or is shorter than the last known number
 * = 'unavailable'. Neither ever reads as "nobody has claimed anything". The last good state is kept in a setting, so a GM
 * can repair a damaged journal.
 */
import { CAPABILITY, emptyState, fold, resolve, decide, authorized, scopesOf, selfChange, gmChange, seed, upkeep, candidates, WHY, EXCEPTION } from './identity-core.js';
import { rawCrews, crewsSettled, bumpCrews } from './crews.js';

const ID = 'raven-os-interface-core';
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
function stableId(...parts) {
  const text = parts.join('\u001f'); let out = '';
  for (let round = 0; out.length < 16; round++) {
    let h = (0x811c9dc5 ^ Math.imul(round + 1, 0x9e3779b1)) >>> 0;
    for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
    for (let i = 0; i < 4 && out.length < 16; i++) { out += ALPHABET[h % 62]; h = Math.floor(h / 62); }
  }
  return out;
}
export const JOURNAL = stableId('raven-os', 'identity'), FOLDER = stableId('raven-os', 'identity-folder');
const pageId = (gen, seq) => stableId('raven-os', 'identity', String(gen), String(seq));
const isDup = (e) => /already exists/i.test(e?.message ?? '');
const clone = (x) => foundry.utils.deepClone(x);
/** Test hooks (GM console on a test world): a stand-in campaign date for this client only. */
export const testing = { date: undefined };

export function registerIdentity() {
  const hidden = (key, def) => game.settings.register(ID, key, { scope: 'world', config: false, type: Object, default: def });
  hidden('identityMeta', {});     // { seeded, gen, seq } — how far the journal is known to go
  hidden('identitySnapshot', {}); // { gen, seq, state } — the last good state, for a repair
  const ours = (page) => page?.parent?.id === JOURNAL;
  for (const h of ['createJournalEntryPage', 'updateJournalEntryPage', 'deleteJournalEntryPage']) Hooks.on(h, (p) => { if (ours(p)) changed(); });
  Hooks.on('deleteJournalEntry', (j) => { if (j?.id === JOURNAL) changed(); });
  // Anything that may end a loan, move a membership or bring a request: the authority looks again.
  Hooks.on('raven-os.crewsChanged', (why) => { if (why !== 'identity') scheduleTick('crews'); });
  Hooks.on('updateUser', (u, c) => {
    const f = c?.flags?.[ID];
    if (f && ('identityRequest' in f || '-=identityRequest' in f || 'identityResult' in f || 'activeCharacter' in f)) Hooks.callAll('raven-os.identityUi');
    if (f?.identityRequest) scheduleTick('request'); else if (c?.character !== undefined || c?.role !== undefined) scheduleTick('user');
  });
  Hooks.on('deleteUser', () => scheduleTick('user'));
  Hooks.on('updateWorldTime', () => scheduleTick('date'));
  Hooks.on('userConnected', () => scheduleTick('connected', 1500));
}
let cache = null;
function changed() { cache = null; Hooks.callAll('raven-os.identityChanged'); bumpCrews(); }

/* ---------------- reading ---------------- */

const meta = () => { const m = game.settings.get(ID, 'identityMeta') ?? {}; return { seeded: m.seeded === true, gen: m.gen ?? 1, seq: m.seq ?? 0 }; };
const journal = () => game.journal.get(JOURNAL);
const pagesOf = () => [...(journal()?.pages ?? [])].map((p) => ({ e: p.flags?.[ID]?.identity, at: p._stats?.createdTime ?? null })).filter((x) => x.e).map(({ e, at }) => ({ ...e, gen: e.gen ?? 1, at }));
function read() {
  const m = meta(), j = journal(), key = `${m.gen}/${m.seq}/${m.seeded}/${j ? j.pages.size : -1}`;
  if (cache?.key === key) return cache;
  const events = pagesOf().filter((e) => e.gen === m.gen);
  let status, state = null;
  if (!events.length) status = m.seeded ? 'unavailable' : 'setup';
  else { state = fold(events); status = !state || state.rev < m.seq ? 'unavailable' : 'ready'; }
  return (cache = { key, status, state: status === 'ready' ? state : null, events, gen: m.gen });
}
const STATUS = {
  ready: null,
  setup: 'Character identities are set up the first time a GM connects with this version. Until then nothing can be ordered.',
  unavailable: 'The record of whose character is whose can\'t be read completely. Nothing new can be ordered until a GM repairs it (RAVEN//OS crews → Characters).',
};
/** { state: 'ready' | 'setup' | 'unavailable', capability, configured, text }. `configured`: there is at least one crew. */
export const status = () => { const s = read().status; return { state: s, capability: CAPABILITY, configured: Object.keys(rawCrews()).length > 0, text: STATUS[s] }; };
export const revision = () => read().state?.rev ?? 0;

const providers = new Map(); // key -> () => [{ id, name, members: [{ userId, actorId?, only? }] }]
/** Another module's commerce groups, as extra scopes. Ids are prefixed with the key. Members and pairs come from GM-only settings of that module. */
export function registerScopes(key, fn) { providers.set(key, fn); changed(); scheduleTick('scopes'); }
export const scopeId = (key, id) => `${key}:${id}`;

const isPlayer = (id) => { const u = game.users.get(id); return !!u && !u.isGM; };
/** The campaign date, with where it comes from. Read from the calendar module every time; never moved by us. */
export function campaignDate() {
  if (testing.date !== undefined) return testing.date;
  try { const m = game.modules.get('pneuma-crewtools'), d = m?.active ? m.api?.calendar?.getDate?.() : null; if (/^\d{4}-\d{2}-\d{2}$/.test(d ?? '')) return { iso: d, source: 'crew-tools' }; } catch { /* next */ }
  try { const d = globalThis.SimpleCalendar?.api?.currentDateTime?.(); if (Number.isInteger(d?.year)) return { iso: `${String(d.year).padStart(4, '0')}-${String(d.month + 1).padStart(2, '0')}-${String(d.day + 1).padStart(2, '0')}`, source: 'simple-calendar' }; } catch { /* none */ }
  return null;
}
/** What is true in the world right now. `crews` lets the editor look ahead with a crew that is not saved yet. */
export function context(crews = rawCrews()) {
  const players = game.users.filter((u) => !u.isGM), OWNER = CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER;
  const scopes = Object.entries(crews).map(([id, c]) => ({ id, name: c.name, source: 'crew', members: (c.userIds ?? []).filter(isPlayer).map((userId) => ({ userId })) }));
  for (const [key, fn] of providers) { try { for (const g of fn() ?? []) scopes.push({ id: scopeId(key, g.id), name: g.name, source: 'group', members: (g.members ?? []).filter((m) => isPlayer(m.userId)) }); } catch (e) { console.warn(`${ID} | identity: groups of ${key}`, e); } }
  const owns = (u, a) => { const user = game.users.get(u), actor = game.actors.get(a); return !!(user && actor?.testUserPermission(user, 'OWNER')); };
  return {
    user: (id) => { const u = game.users.get(id); return u ? { isGM: !!u.isGM, disabled: u.role === 0 } : null; },
    actor: (id) => { const a = game.actors.get(id); return a ? { character: a.type === 'character' } : null; },
    owns, owners: (a) => players.filter((u) => owns(u.id, a)).map((u) => u.id),
    assigned: (u) => game.users.get(u)?.character?.id ?? null, assignees: (a) => players.filter((u) => u.character?.id === a).map((u) => u.id),
    users: players.map((u) => u.id), scopes, date: campaignDate(),
  };
}
const refuse = (code, text = null) => Object.freeze({ ok: false, code, text: text ?? WHY[code] ?? 'Not possible right now.', basis: null, how: null, role: null, scopeId: null, grantId: null, revision: revision() });
/** Players may ask about themselves, and about people in a crew they are in themselves. */
const mayAsk = (userId, scope, ctx) => game.user.isGM || userId === game.user.id || !!ctx.scopes.find((s) => s.id === scope)?.members.some((m) => m.userId === game.user.id);

/**
 * May this player do this with this character, here and now? { userId, actorId, action: 'retail' | 'request' | 'fulfil', scopeId }
 * -> { ok, code, text, basis, how, role, scopeId, grantId, revision }. Ask again right before anything that cannot be undone.
 * code 'service': the identities themselves cannot be read (see status()). That is not an answer about this player.
 */
export function decideNow(q) {
  const r = read();
  if (r.status !== 'ready') return refuse('service', STATUS[r.status]);
  const ctx = context();
  if (!mayAsk(q.userId, q.scopeId, ctx)) return refuse('not-in-crew');
  const d = decide(q, r.state, ctx);
  return Object.freeze({ ...d, text: d.ok ? null : WHY[d.code] ?? 'Not possible right now.' });
}
/**
 * The characters a player may trade with: [{ actorId, basis, how, role, scopes: [{ id, name, role, actions }] , until }], primary first.
 * Players only get their own.
 */
export function charactersOf(userId = game.user.id) {
  const r = read(); if (r.status !== 'ready' || !(game.user.isGM || userId === game.user.id)) return [];
  const ctx = context(), by = new Map();
  const loans = Object.values(r.state.delegations).filter((d) => d.userId === userId && !d.ended);
  for (const s of scopesOf(userId, ctx)) {
    const ids = new Set([...resolve(s, userId, r.state, ctx).active.map((a) => a.actorId), ...loans.filter((d) => d.scope === s.id).map((d) => d.actorId)]);
    for (const actorId of ids) {
      const got = ['retail', 'request', 'fulfil'].map((action) => [action, decide({ userId, actorId, action, scopeId: s.id }, r.state, ctx)]).filter(([, d]) => d.ok);
      if (!got.length) continue;
      const d = got[0][1], row = by.get(actorId) ?? { actorId, basis: d.basis, how: d.how, role: d.role, scopes: [], until: d.basis === 'loan' ? r.state.delegations[d.grantId].until : null };
      if (d.role === 'primary') row.role = 'primary';
      row.scopes.push({ id: s.id, name: s.name, source: s.source, role: d.role, actions: got.map(([a]) => a) }); by.set(actorId, row);
    }
  }
  const p = r.state.personal[userId];
  if (p && !by.size) { const d = decide({ userId, actorId: p, action: 'retail' }, r.state, ctx); if (d.ok) by.set(p, { actorId: p, basis: 'home', how: 'personal', role: 'primary', scopes: [], until: null }); }
  const rank = { primary: 0, alternate: 1, loan: 2 };
  return [...by.values()].sort((a, b) => rank[a.role] - rank[b.role]);
}
/** Everyone who may do `action` in this crew or group: [{ userId, actorId, basis, how, role }]. For its members and GMs only. */
export function membersFor(scope, action) {
  const r = read(); if (r.status !== 'ready') return [];
  const ctx = context(); return mayAsk(null, scope, ctx) ? authorized(scope, action, r.state, ctx) : [];
}
/** The crews and groups this player is in: [{ id, name, source }]. */
export const myScopes = (userId = game.user.id) => (game.user.isGM || userId === game.user.id ? scopesOf(userId, context()).map(({ id, name, source }) => ({ id, name, source })) : []);
/** For crews.js: the one character a crew membership stands for, or undefined when the identities can't be read (the caller then falls back). */
export function primaryIn(crewId, userId, ctx) {
  const r = read(); if (r.status !== 'ready') return undefined;
  const scope = ctx.scopes.find((s) => s.id === crewId); if (!scope) return undefined;
  const x = resolve(scope, userId, r.state, ctx), rec = r.state.grants[crewId]?.[userId];
  return { actorId: x.primary, explicit: rec?.primary && rec.primary === x.primary ? rec.primary : null, how: x.active.find((a) => a.actorId === x.primary)?.how ?? null, record: !!rec, choose: x.choose };
}

/** Everything the player's own window shows. */
export function mine(userId = game.user.id) {
  const r = read(), st = status(); if (!(game.user.isGM || userId === game.user.id)) return null;
  if (r.status !== 'ready') return { status: st, scopes: [], personal: null, loans: [], rev: 0 };
  const ctx = context(), sheets = game.actors.filter((a) => a.type === 'character' && ctx.owns(userId, a.id)).map((a) => a.id);
  const scopes = scopesOf(userId, ctx).map((s) => { const x = resolve(s, userId, r.state, ctx);
    return { id: s.id, name: s.name, source: s.source, choose: x.choose, active: x.active.map((a) => ({ ...a, ok: decide({ userId, actorId: a.actorId, action: 'retail', scopeId: s.id }, r.state, ctx) })), others: candidates(s, userId, sheets, r.state, ctx) }; });
  const loans = Object.entries(r.state.delegations).filter(([, d]) => d.userId === userId && !d.ended).map(([id, d]) => ({ id, actorId: d.actorId, scopeId: d.scope, scopeName: ctx.scopes.find((s) => s.id === d.scope)?.name ?? '', actions: [...d.actions], until: d.until, ok: decide({ userId, actorId: d.actorId, action: 'retail', scopeId: d.scope }, r.state, ctx) }));
  const p = r.state.personal[userId];
  return { status: st, scopes, personal: scopes.length ? null : { actorId: p ?? null, ok: p ? decide({ userId, actorId: p, action: 'retail' }, r.state, ctx) : null }, loans, rev: r.state.users[userId] ?? 0 };
}

/* ---------------- asking (players) ---------------- */

const flag = (user, key) => user?.flags?.[ID]?.[key] ?? null;
export const pendingRequest = (user = game.user) => flag(user, 'identityRequest');
export const lastResult = (user = game.user) => flag(user, 'identityResult');
/**
 * Ask for a change to your own characters: { op: 'add' | 'primary' | 'retire', actorId, scopeId, as, confirm }.
 * Nothing changes until a GM client has checked it; with no GM connected it waits. One request at a time.
 */
export async function request({ op, actorId, scopeId: scope, as = 'alternate', confirm = false, retryId = foundry.utils.randomID() }) {
  if (game.user.isGM) throw new Error('A GM changes characters in the crew editor.');
  if (read().status !== 'ready') throw new Error(STATUS[read().status]);
  const req = { id: retryId, op, actorId, scopeId: scope, as, confirm: confirm === true, rev: read().state.users[game.user.id] ?? 0, at: Date.now() };
  await game.user.update({ [`flags.${ID}.identityRequest`]: req });
  return req.id;
}
export async function cancelRequest() { if (pendingRequest()) await game.user.update({ [`flags.${ID}.-=identityRequest`]: null }); }
/** Which of the allowed characters this player is using now. A preference of the window, never a permission. */
export const activeCharacter = (user = game.user) => flag(user, 'activeCharacter');
export async function setActive(actorId) { if (activeCharacter() !== actorId) await game.user.update({ [`flags.${ID}.activeCharacter`]: actorId }); }

/* ---------------- deciding (GM clients) ---------------- */

let queue = Promise.resolve();
const inLine = (fn) => { const p = queue.then(fn); queue = p.catch(() => {}); return p; };
const gmOnly = () => { if (!game.user.isGM) throw new Error('Only a GM can do that.'); };
async function ensureJournal() {
  const make = async (cls, data) => { try { await cls.create(data, { keepId: true }); } catch (e) { if (!isDup(e)) throw e; } };
  if (!game.folders.get(FOLDER)) await make(Folder, { _id: FOLDER, name: 'RAVEN//OS identity', type: 'JournalEntry', color: '#3f141b' });
  if (!journal()) { await make(JournalEntry, { _id: JOURNAL, name: 'RAVEN//OS identity (do not edit)', folder: FOLDER, ownership: { default: 0 } }); cache = null; }
}
/** Ask the server something small: when it answers, everything it did before has arrived here. */
let beat = 0;
async function catchUp() { await journal()?.update({ [`flags.${ID}.beat`]: `${game.user.id}-${++beat}` }); cache = null; }
/**
 * Decide on the state as it is now and write the result as the next numbered page. If another client got there first,
 * read its result and decide again. `build(state, ctx)` -> { ok, code, changes }.
 */
async function commit(build, { kind, userId = null, retryId = null, note = '', extra = null }) {
  for (let attempt = 0; attempt < 12; attempt++) {
    const r = read();
    if (r.status === 'unavailable') return refuse('service', STATUS.unavailable);
    const out = build(r.state ?? emptyState(), context());
    if (!out.ok || (!out.changes.length && kind !== 'setup')) return out;
    const seq = (r.state?.rev ?? 0) + 1, id = pageId(r.gen, seq);
    try {
      if (journal().pages.get(id)) throw new Error(`${id} already exists`);
      const evt = { v: 1, gen: r.gen, seq, kind, by: game.user.id, userId, retryId, note, changes: out.changes, ...(extra ?? {}) };
      await JournalEntryPage.create({ _id: id, name: `${seq} · ${kind}`, type: 'text', text: { content: `<p>${foundry.utils.escapeHTML(describe(evt))}</p>` }, flags: { [ID]: { identity: evt } } }, { parent: journal(), keepId: true });
    } catch (e) { if (!isDup(e)) throw e; await catchUp(); continue; }
    cache = null; const after = read();
    if (after.status === 'ready' && meta().seq < after.state.rev) {
      await game.settings.set(ID, 'identitySnapshot', { gen: r.gen, seq: after.state.rev, state: clone(after.state) }); // first: a repair must never find an older copy than the journal is known to reach
      await game.settings.set(ID, 'identityMeta', { seeded: true, gen: r.gen, seq: after.state.rev });
    }
    changed();
    return { ...out, rev: seq };
  }
  return refuse('busy', 'Other GM clients were changing characters at the same moment. Nothing was changed. Try again.');
}
const nameOf = (id) => game.actors.get(id)?.name ?? 'a deleted character', userName = (id) => game.users.get(id)?.name ?? 'a deleted user';
const scopeName = (id) => context().scopes.find((s) => s.id === id)?.name ?? 'a crew that is gone';
function line(c) {
  switch (c.t) {
    case 'claim': return `${nameOf(c.actorId)} is ${userName(c.userId)}'s character`;
    case 'release': return `${nameOf(c.actorId)} is nobody's character any more`;
    case 'grant': return `${nameOf(c.actorId)} ${c.state === 'active' ? 'is active in' : 'is retired from'} ${scopeName(c.scope)} for ${userName(c.userId)}`;
    case 'primary': return c.actorId ? `${nameOf(c.actorId)} is ${userName(c.userId)}'s primary in ${scopeName(c.scope)}` : null;
    case 'clear': return `${userName(c.userId)}'s choices in ${scopeName(c.scope)} cleared`;
    case 'leave': return `${userName(c.userId)} left ${scopeName(c.scope)}`;
    case 'personal': return `${userName(c.userId)} buys retail as ${nameOf(c.actorId)}`;
    case 'mark': return `${nameOf(c.actorId)} marked as ${c.kind === 'borrowed' ? 'on loan' : c.kind}${c.note ? ` (${c.note})` : ''}`;
    case 'unmark': return `${nameOf(c.actorId)} is no longer marked`;
    case 'delegate': return `${userName(c.userId)} may trade with ${nameOf(c.actorId)} in ${scopeName(c.scope)} until ${c.until} (${c.actions.join(', ')})`;
    case 'undelegate': { const d = read().state?.delegations[c.id]; return `Loan${d ? ` of ${nameOf(d.actorId)} to ${userName(d.userId)}` : ''} ended (${c.why})`; }
    case 'conflict': case 'exception': return c.t === 'exception' ? `Needs a look: ${exceptionText(c.x)}` : null;
    case 'dismiss': return 'A note was dismissed'; case 'state': return 'Restored from the last good copy';
    default: return null;
  }
}
const describe = (e) => `${{ setup: 'First start. ', auto: 'Automatic. ', self: `Asked by ${userName(e.userId)}. `, gm: `By ${userName(e.by)}. `, repair: `Repaired by ${userName(e.by)}. ` }[e.kind] ?? ''}${e.changes.map(line).filter(Boolean).join('. ') || 'Nothing to carry over'}.`.replace(/\.\.$/, '.').replace(/\.\. /g, '. ');
export const exceptionText = (x) => (EXCEPTION[x.code] ?? x.code).replace('{actor}', nameOf(x.actorId)).replace('{users}', x.users.map(userName).join(', '));

/** Which sources of crews and groups are complete right now. */
const known = () => ['crew', ...providers.keys()];
let timer = null;
export function scheduleTick(why, delay = 200) {
  if (!game.user?.isGM || !game.ready) return;
  // The first active GM does it at once; others only step in if it has not happened after a while.
  clearTimeout(timer); timer = setTimeout(() => tick(why).catch((e) => console.error(`${ID} | identity (${why})`, e)), game.user.isActiveGM ? delay : delay + 4000);
}
/** GM: first start, then ends and removals, then what players asked for. Safe to run from any number of GM clients, any number of times. */
export function tick(why = '') {
  if (!game.user.isGM) return Promise.resolve(null);
  return inLine(async () => {
    await crewsSettled();
    await ensureJournal();
    const st = read().status;
    if (st === 'unavailable') { warnDamaged(); return null; }
    if (st === 'setup') {
      const before = clone(rawCrews()); // the records it was made from are kept with it
      await commit((s, ctx) => (s.rev ? { ok: false, code: 'nothing', changes: [] } : { ok: true, code: 'ok', changes: seed(rawCrews(), ctx) }), { kind: 'setup', extra: { before } });
      if (read().status !== 'ready') return null;
    }
    if (upkeep(read().state, context(), known()).length) await commit((s, ctx) => ({ ok: true, code: 'ok', changes: upkeep(s, ctx, known()) }), { kind: 'auto' });
    const asked = game.users.filter((u) => !u.isGM && pendingRequest(u)).sort((a, b) => (pendingRequest(a).at ?? 0) - (pendingRequest(b).at ?? 0) || (a.id < b.id ? -1 : 1));
    if (asked.length) await catchUp(); // judge on what the server knows now, not on what this client last heard
    for (const u of asked) await answer(u.id);
    return read().state?.rev ?? null;
  });
}
let warned = false;
function warnDamaged() { if (!warned) { warned = true; ui.notifications.error('RAVEN//OS: the record of whose character is whose is damaged or was deleted. Nothing new can be ordered. Open RAVEN//OS crews → Characters to repair it.', { permanent: true }); } }

async function answer(userId) {
  const user = game.users.get(userId), req = pendingRequest(user);
  if (!req?.id) return;
  const done = lastResult(user);
  let res;
  const last = user._stats?.lastModifiedBy; // only this user or a GM can write here; anyone else means we do not know who asked
  if (last && last !== userId && !game.users.get(last)?.isGM) res = refuse('sender');
  else if (done?.id === req.id && !read().state.done[req.id]) res = done; // asked again: the first answer stands
  else res = await commit((s, ctx) => selfChange({ op: req.op, actorId: req.actorId, scopeId: req.scopeId, as: req.as, confirm: req.confirm, rev: req.rev, retryId: req.id, userId }, s, ctx), { kind: 'self', userId, retryId: req.id });
  if (res.code === 'busy' || res.code === 'service') return; // stays pending
  if (pendingRequest(game.users.get(userId))?.id !== req.id) return; // another client has answered, or it was taken back
  const { ok, code } = res;
  await user.update({ [`flags.${ID}.identityResult`]: { id: req.id, op: req.op, actorId: req.actorId, scopeId: req.scopeId, ok, code, rev: res.rev ?? revision() }, [`flags.${ID}.-=identityRequest`]: null });
}

/** GM: change something directly (ops: identity-core.js, gmChange). -> { ok, code, text, home? }. */
export async function gmDo(req) {
  gmOnly();
  return inLine(async () => {
    if (read().status !== 'ready') return refuse('service', STATUS[read().status]);
    const op = req.op === 'delegate' ? { ...req, id: req.id ?? foundry.utils.randomID() } : req;
    const res = await commit((s, ctx) => gmChange(op, s, ctx), { kind: 'gm', note: String(req.why ?? '').slice(0, 200) });
    return { ...res, text: res.ok ? null : gmWhy(res) };
  });
}
/** Would it work? Same answer, nothing written. `crews`: with a crew that is about to be saved. */
export function gmTry(req, crews) { gmOnly(); const r = read(); if (r.status !== 'ready') return { ok: true, code: 'nothing', changes: [] }; const res = gmChange(req, r.state, context(crews)); return { ...res, text: res.ok ? null : gmWhy(res) }; }
const GM_WHY = { claimed: (r) => `That is ${userName(r.home)}'s character.`, own: () => 'That is already their own character.', unclaimed: () => 'Say whose character this is first (Whose character).', 'loan-crew': () => 'That character isn\'t active in this crew.', 'loan-no-date': () => 'A loan ends on a campaign date, and no campaign calendar can be read (Crew Tools or Simple Calendar).',
  date: () => 'Enter the last day of the loan as YYYY-MM-DD.', 'date-past': () => 'That day is already over in the campaign.', 'not-owner': () => 'That player doesn\'t own the sheet. Give them owner access first.', 'not-in-crew': () => 'That player isn\'t in this crew.', user: () => 'Choose a player account.', borrowed: () => 'That sheet is marked as on loan. Remove the mark first.', blocked: () => 'That sheet is blocked. Remove the mark first.', storage: () => 'That sheet is marked as storage. Remove the mark first.', 'primary-first': () => 'Choose another primary for this player first.', nothing: () => 'Nothing to change.' };
const gmWhy = (r) => GM_WHY[r.code]?.(r) ?? r.text ?? WHY[r.code] ?? 'Not possible.';

/** GM: everything the crew editor's Characters page shows. */
export function overview() {
  gmOnly(); const r = read(), ctx = context();
  if (!r.state) return { status: status(), log: [], canRepair: !!game.settings.get(ID, 'identitySnapshot')?.state };
  return { status: status(), rev: r.state.rev, date: ctx.date, claims: clone(r.state.claims), marks: clone(r.state.marks), exceptions: clone(r.state.exceptions), delegations: Object.entries(r.state.delegations).filter(([, d]) => !d.ended).map(([id, d]) => ({ id, ...clone(d) })),
    scopes: ctx.scopes.map((s) => ({ id: s.id, name: s.name, source: s.source, members: s.members.map((m) => ({ userId: m.userId, ...resolve(s, m.userId, r.state, ctx) })) })),
    log: pagesOf().sort((a, b) => b.gen - a.gen || b.seq - a.seq) /* earlier records too, from before a repair */.map((e) => ({ seq: e.seq, kind: e.kind, at: e.at, text: describe(e) })) };
}
/** GM: carry on from the last good copy after the journal was damaged or deleted. Old pages are left where they are. */
export async function repair() {
  gmOnly();
  return inLine(async () => {
    if (read().status !== 'unavailable') return false;
    const snap = game.settings.get(ID, 'identitySnapshot'); if (!snap?.state) throw new Error('There is no good copy to repair from.');
    await ensureJournal();
    // The numbering goes on where it was: later changes must never look older than the ones that were restored.
    const m = meta(), gen = m.gen + 1, seq = Math.max(m.seq, snap.seq ?? 0, snap.state.rev ?? 0) + 1, evt = { v: 1, gen, seq, kind: 'repair', by: game.user.id, changes: [{ t: 'state', state: clone(snap.state) }], note: '' };
    try { await JournalEntryPage.create({ _id: pageId(gen, 0), name: `${seq} · repair`, type: 'text', text: { content: `<p>${foundry.utils.escapeHTML(describe(evt))}</p>` }, flags: { [ID]: { identity: evt } } }, { parent: journal(), keepId: true }); } catch (e) { if (!isDup(e)) throw e; await catchUp(); }
    if (meta().gen < gen) await game.settings.set(ID, 'identityMeta', { seeded: true, gen, seq: journal().pages.get(pageId(gen, 0))?.flags?.[ID]?.identity?.seq ?? seq });
    warned = false; changed();
    return true;
  });
}
/** GM, once at ready, after the crews have settled. */
export const startIdentity = () => (game.user.isActiveGM ? tick('ready') : (scheduleTick('ready'), Promise.resolve(null)));

let openWindow = null;
export const setManager = (fn) => { openWindow = fn; };
export const identityApi = Object.freeze({ capability: CAPABILITY, status, revision, decide: decideNow, charactersOf, membersFor, myScopes, mine, registerScopes, scopeId, campaignDate,
  request, pendingRequest: () => clone(pendingRequest()), cancelRequest, lastResult: () => clone(lastResult()), activeCharacter: () => activeCharacter(), setActive, openManager: () => openWindow?.(),
  gm: Object.freeze({ change: gmDo, overview, repair, tick }), testing });
