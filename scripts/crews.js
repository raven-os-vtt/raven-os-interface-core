/**
 * RAVEN//OS — Interface Core · shared Crew Registry (0.10.0)
 *
 * A GM defines crews once; every RAVEN//OS module reads them here:
 *   game.modules.get('raven-os-interface-core').api.crews
 *
 * A crew is { id, name, userIds, members: [{ userId, actorId, character, how, problem }] }. Membership is a
 * player + character pair, because one player may play different characters in different campaigns of one world.
 * `actorId` is the explicit pairing (or null); `character` is the one character that membership means right now
 * (or null, with `problem` saying why). A membership never means "any character of theirs". Rules: crews-core.js.
 * No money, orders or other module data belong in a crew.
 *
 * Since 0.10.0 the characters themselves are kept by the identity service (identity.js, api.crews.identity): whose
 * character it is, a player's primary and alternates per crew, loans and blocks. A crew record here says who is in the
 * crew; `actorId` / `character` of a member are that player's primary there. Alternates are not listed as members, so a
 * vote stays one per player. (`actors` in the stored crew is what older versions read; a GM's edit still updates it.)
 *
 * One authority: this module's `crews` world setting. The HQ Extension (unchanged) keeps name + players for the
 * same crew ids in its own setting; while HQ is active that copy is a mirror, kept in step both ways by a
 * three-way merge against the last state both agreed on (`crewsSynced`), so a change made on either side while
 * the other module was switched off is carried over, never thrown away and never resurrected. Before a merge at
 * start-up changes anything, both stores are saved as a restore point (`crewsBackups`, last 10).
 */
import { cleanCrew, mergeStores, sameCrew, resolveMember, PROBLEM } from './crews-core.js';
import { context as identityContext, primaryIn, gmDo, gmTry, status as identityStatus, identityApi } from './identity.js';

const ID = 'raven-os-interface-core', HQ = 'raven-crew-hq';
const clone = (x) => foundry.utils.deepClone(x ?? {});
const asObject = (v) => { if (typeof v === 'string') { try { v = JSON.parse(v); } catch { v = null; } } return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; };
const hqActive = () => !!game.modules.get(HQ)?.active && game.settings.settings.has(`${HQ}.crews`);
const rawHq = () => { try { return asObject(game.settings.storage.get('world').getSetting(`${HQ}.crews`)?.value); } catch { return {}; } };
const store = () => asObject(game.settings.get(ID, 'crews'));
const hqStore = () => (hqActive() ? asObject(game.settings.get(HQ, 'crews')) : rawHq());
const synced = () => { const v = game.settings.get(ID, 'crewsSynced'); return v && typeof v === 'object' && v.at ? asObject(v.crews) : null; };

let syncTimer = null, syncing = Promise.resolve();
export function registerCrews() {
  const changed = () => { Hooks.callAll('raven-os.crewsChanged'); scheduleSync(); };
  const hidden = (key, def, onChange) => game.settings.register(ID, key, { scope: 'world', config: false, type: Object, default: def, onChange });
  hidden('crews', {}, changed);
  hidden('crewsSynced', {});   // { at, crews } — the mirror state both sides last agreed on
  hidden('crewsBackups', []);  // [{ at, why, core, hq }] — restore points, newest first
  hidden('crewActors', {});    // 0.9.0 kept pairings here; folded into `crews` once, then left empty
  for (const h of ['updateSetting', 'createSetting', 'deleteSetting']) Hooks.on(h, (s) => { if (s?.key === `${HQ}.crews`) changed(); });
  // What a membership means can change without the crew changing: a character is deleted or changes hands, a player's assigned character changes.
  const means = () => bumpCrews('characters');
  Hooks.on('deleteActor', (a) => { if (a?.type === 'character') means(); });
  Hooks.on('createActor', (a) => { if (a?.type === 'character') means(); });
  Hooks.on('updateActor', (a, c) => { if (a?.type === 'character' && c?.ownership !== undefined) means(); });
  Hooks.on('updateUser', (u, c) => { if (c?.character !== undefined) means(); });
}

/** Tell everyone that crews, or what a membership means, changed. */
export function bumpCrews(why = 'identity') { Hooks.callAll('raven-os.crewsChanged', why); }

/* ---------------- reading ---------------- */

const players = (userId) => { const u = game.users.get(userId); return !!u && !u.isGM; };
const ownsExplicit = (userId, actor) => actor.ownership?.[userId] === CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER;
function context(all) {
  const count = {};
  for (const c of Object.values(all)) for (const u of new Set(c.userIds ?? [])) count[u] = (count[u] ?? 0) + 1;
  return {
    exists: (actorId) => !!game.actors.get(actorId),
    owns: (userId, actorId) => { const u = game.users.get(userId), a = game.actors.get(actorId); return !!(u && a?.testUserPermission(u, 'OWNER')); },
    assigned: (userId) => game.users.get(userId)?.character?.id ?? null,
    owned: (userId) => game.actors.filter((a) => a.type === 'character' && ownsExplicit(userId, a)).map((a) => a.id),
    crewCount: (userId) => count[userId] ?? 0,
  };
}
/**
 * One member, in the shape every caller knows. The identity service decides which character; only where it has nothing on a
 * player (or has not been set up yet) do the older rules work it out, as before. That older guess never allows trading.
 */
function member(id, c, userId, ctx, ictx) {
  const p = primaryIn(id, userId, ictx);
  if (p === undefined) { const r = resolveMember(c, userId, ctx); return { userId, actorId: c.actors[userId] ?? null, character: r.actorId, how: r.how, problem: r.problem }; }
  if (p.actorId) {
    const problem = !ctx.exists(p.actorId) ? 'deleted' : !ctx.owns(userId, p.actorId) ? 'not-owner' : null;
    return { userId, actorId: p.explicit, character: problem ? null : p.actorId, how: problem ? null : p.how === 'default' ? 'home' : 'paired', problem };
  }
  if (p.record || p.choose) return { userId, actorId: null, character: null, how: null, problem: p.choose ? 'choose' : 'retired' };
  const r = resolveMember({ ...c, actors: {} }, userId, ctx);
  return { userId, actorId: null, character: r.actorId, how: r.how, problem: r.problem };
}
function view(id, raw, ctx, ictx) {
  const c = cleanCrew(raw);
  const userIds = c.userIds.filter(players);
  return { id, name: c.name, userIds, members: userIds.map((userId) => member(id, c, userId, ctx, ictx)) };
}
/** What readers see. Before a GM has started the world once on this version, HQ's stored crews are shown as they are. */
function effective() {
  const s = store();
  if (Object.keys(s).length || synced() !== null) return s;
  return Object.fromEntries(Object.entries(hqStore()).map(([id, c]) => [id, cleanCrew(c)]));
}
export const rawCrews = effective;
export function list() {
  const all = effective(), ctx = context(all), ictx = identityContext(all);
  return Object.entries(all).map(([id, c]) => view(id, c, ctx, ictx)).sort((x, y) => x.name.localeCompare(y.name));
}
export const get = (id) => list().find((c) => c.id === id) ?? null;
/** The one character this player's membership of this crew means, or null. */
export const characterOf = (crewId, userId) => get(crewId)?.members.find((m) => m.userId === userId)?.character ?? null;
/** Kept from 0.9.0: the character a member record means. */
export const actorOf = (member) => member?.character ?? null;
/**
 * Is this player, playing this character, in this crew? With an actorId the answer is about that character
 * exactly. Without one it only says the player is listed (for things that are about people, like a vote).
 */
export function has(crewId, userId, actorId) {
  const m = get(crewId)?.members.find((x) => x.userId === userId);
  if (!m) return false;
  return actorId === undefined ? true : !!actorId && m.character === actorId;
}
export const ofUser = (userId) => list().filter((c) => c.userIds.includes(userId));
export const ofActor = (actorId) => (actorId ? list().filter((c) => c.members.some((m) => m.character === actorId)) : []);
/** Members a GM still has to sort out: [{ crewId, crewName, userId, problem, text }]. */
export const problems = () => list().flatMap((c) => c.members.filter((m) => m.problem).map((m) => ({ crewId: c.id, crewName: c.name, userId: m.userId, problem: m.problem, text: PROBLEM[m.problem] })));
/** 'core' since 0.9.1: this module's setting is always the store. `mirror()` says whether HQ's copy is being kept in step. */
export const source = () => 'core';
export const mirror = () => hqActive();

/* ---------------- writing (GM) ---------------- */

const gm = () => { if (!game.user.isGM) throw new Error('Only a GM can change crews.'); };
/**
 * Create or change a crew. `members` ([{ userId, actorId? }]) is the whole membership, with each player's primary
 * (null: automatic); plain `userIds` leaves the characters of players who stay alone. A character that belongs to another
 * player is refused unless `displace` lists it: then it is taken from them everywhere. Returns the crew id; an existing id is kept.
 */
export async function save({ id = null, name, members = null, userIds = null, displace = [] }) {
  gm();
  const clean = String(name ?? '').trim();
  if (!clean) throw new Error('Give the crew a name.');
  const all = clone(store()), was = new Map((id && all[id] ? list().find((c) => c.id === id)?.members ?? [] : []).map((m) => [m.userId, m.actorId]));
  const pairs = (members ?? (userIds ?? []).map((userId) => ({ userId, actorId: was.get(userId) ?? null }))).filter((m) => players(m.userId));
  if (!pairs.length) throw new Error('A crew needs at least one player.');
  const actors = {};
  for (const m of pairs) {
    if (!m.actorId || was.get(m.userId) === m.actorId) { if (m.actorId) actors[m.userId] = m.actorId; continue; } // unchanged: a broken pairing must not block other edits
    const user = game.users.get(m.userId), actor = game.actors.get(m.actorId);
    if (!actor) throw new Error(`${user.name}: the paired character no longer exists. Choose another.`);
    if (!actor.testUserPermission(user, 'OWNER')) throw new Error(`${user.name} does not own ${actor.name}.`);
    actors[m.userId] = m.actorId;
  }
  const key = id ?? foundry.utils.randomID();
  const next = { ...all, [key]: { name: clean, userIds: [...new Set(pairs.map((m) => m.userId))], actors } };
  // Characters first in thought, then in deed: nothing is saved if one of them cannot be given.
  const picks = pairs.filter((m) => (m.actorId ?? null) !== (was.get(m.userId) ?? null)).map((m) => ({ op: 'set', scopeId: key, userId: m.userId, actorId: m.actorId ?? null, displace: displace.includes(m.actorId) }));
  for (const p of picks) { const t = gmTry(p, next); if (!t.ok) throw Object.assign(new Error(`${game.users.get(p.userId).name}: ${t.text}`), { code: t.code, home: t.home, actorId: p.actorId, userId: p.userId }); }
  await game.settings.set(ID, 'crews', next);
  await sync('save');
  if (identityStatus().state === 'ready') for (const p of picks) { const t = await gmDo(p); if (!t.ok && t.code !== 'nothing') throw new Error(`${clean} was saved, but not ${game.users.get(p.userId).name}'s character: ${t.text}`); }
  return key;
}
export async function remove(id) {
  gm();
  const all = clone(store());
  if (!all[id]) return;
  delete all[id];
  await game.settings.set(ID, 'crews', all);
  await sync('remove');
}

/* ---------------- keeping HQ's copy in step ---------------- */

async function backup(why, core, hq) {
  const all = [{ at: Date.now(), why, core: clone(core), hq: clone(hq) }, ...(game.settings.get(ID, 'crewsBackups') ?? [])].slice(0, 10);
  await game.settings.set(ID, 'crewsBackups', all);
}
/** Restore points, newest first: [{ index, at, why, crews, hqCrews }]. */
export const backups = () => (game.settings.get(ID, 'crewsBackups') ?? []).map((b, index) => ({ index, at: b.at, why: b.why, crews: Object.keys(b.core ?? {}).length, hqCrews: Object.keys(b.hq ?? {}).length, names: Object.values(b.core ?? {}).map((c) => c.name) }));
/**
 * Put the registry back to a restore point (the present state is saved as a new restore point first). This brings back crews
 * and who is in them. Whose character is whose is not turned back: a restore must not hand out access that was withdrawn.
 */
export async function restore(index) {
  gm();
  const b = (game.settings.get(ID, 'crewsBackups') ?? [])[index];
  if (!b) throw new Error('That restore point no longer exists.');
  await backup('Before a restore', store(), hqStore());
  await game.settings.set(ID, 'crews', clone(b.core));
  await sync('restore');
}

function scheduleSync() {
  if (!game.user?.isActiveGM) return;
  clearTimeout(syncTimer); syncTimer = setTimeout(() => sync('change').catch((e) => console.error(`${ID} | crews`, e)), 150);
}
/**
 * GM: bring the registry and HQ's copy into agreement. Runs at start-up and after any change to either.
 * `startup` saves a restore point before changing anything and tells the GM about real conflicts.
 */
export function sync(reason = '') {
  syncing = syncing.then(() => doSync(reason)).catch((e) => console.error(`${ID} | crews sync (${reason})`, e));
  return syncing;
}
async function doSync(reason) {
  if (!game.user.isGM) return null;
  let core = store();
  // 0.9.0 kept pairings in their own setting: fold them in once.
  const old = asObject(game.settings.get(ID, 'crewActors'));
  if (Object.keys(old).length) {
    const next = clone(core);
    for (const [id, map] of Object.entries(old)) if (next[id]) next[id].actors = { ...map, ...(next[id].actors ?? {}) };
    await game.settings.set(ID, 'crews', next); await game.settings.set(ID, 'crewActors', {});
    core = store();
  }
  const base = synced(), active = hqActive();
  const hq = hqStore();
  // HQ switched off: its stored crews can still be read (and taken over, ids kept) but not written.
  const m = mergeStores(core, hq, base);
  const own = ['save', 'remove', 'restore'].includes(reason);
  const willWrite = m.coreChanged || (active && m.hqChanged);
  if (willWrite && (reason === 'startup' || (m.coreChanged && !own) || (active && m.conflicts.length))) {
    const why = m.conflicts.length && active ? 'Before settling conflicting crew changes' : !active ? 'Before taking over crews stored by the HQ Extension' : m.coreChanged ? 'Before taking a change made in HQ into the registry' : 'Before bringing HQ back in step with the registry';
    await backup(why, core, hq);
  }
  if (m.coreChanged) await game.settings.set(ID, 'crews', m.core);
  if (active && m.hqChanged) await game.settings.set(HQ, 'crews', m.hq);
  if (willWrite) for (const n of [...(active ? m.conflicts : []), ...m.notes]) console.info(`${ID} | crews: ${n}`);
  if (active && m.conflicts.length) ui.notifications.warn(`RAVEN//OS crews: ${m.conflicts.length} conflicting change(s) between the crew registry and HQ were settled, and a restore point was saved. Open the crew editor to check. ${m.conflicts[0]}`, { permanent: true });
  // Remember, crew by crew, the last state both sides agree on. What HQ could not be given yet (it is off) stays as it was.
  const now = active ? m.hq : hq, next = {};
  for (const id of new Set([...Object.keys(m.core), ...Object.keys(now), ...Object.keys(base ?? {})])) {
    if (sameCrew(m.core[id], now[id])) { if (m.core[id]) next[id] = { name: m.core[id].name, userIds: [...m.core[id].userIds] }; }
    else if (base?.[id]) next[id] = base[id];
  }
  if (base === null || JSON.stringify(next) !== JSON.stringify(base)) await game.settings.set(ID, 'crewsSynced', { at: Date.now(), crews: next });
  return m;
}
/** Resolves when no crew change is being carried over any more. */
export const crewsSettled = () => syncing;
/** GM, once at ready. */
export const reconcileStores = () => (game.user.isActiveGM ? sync('startup') : Promise.resolve(null));

export const crewsApi = Object.freeze({ version: 2, list, get, has, ofUser, ofActor, actorOf, characterOf, problems, save, remove, source, mirror, backups, restore, sync: () => { gm(); return sync('api'); }, capabilities: Object.freeze({ identity: identityApi.capability }), identity: identityApi });
