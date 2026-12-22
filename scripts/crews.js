/**
 * RAVEN//OS — Interface Core · shared Crew Registry (0.9.0)
 *
 * A GM defines crews once; every RAVEN//OS module reads them here:
 *   game.modules.get('raven-os-interface-core').api.crews
 *
 * A crew is { id, name, members: [{ userId, actorId | null }] }. Membership is a user + character pair, because one
 * user may play different characters in different campaigns of the same world. actorId null = that user's
 * assigned character. No money, orders or other module data belong in a crew.
 *
 * One authoritative store at a time, never two:
 *   - while the HQ Extension is active, its existing setting `raven-crew-hq.crews` ({ id: { name, userIds } }) stays
 *     the store for names and users, with the same ids, so HQ's own crew editor, votes and HQ links keep working
 *     unchanged and nothing has to be re-entered;
 *   - without HQ, this module's `crews` setting is the store (HQ's crews are taken over once, ids kept).
 * Character pairings live in this module's `crewActors` setting ({ crewId: { userId: actorId } }): HQ never held them.
 */
const ID = 'raven-os-interface-core', HQ = 'raven-crew-hq';
const clone = (x) => foundry.utils.deepClone(x ?? {});
const hqActive = () => game.modules.get(HQ)?.active && game.settings.settings.has(`${HQ}.crews`);
const rawHq = () => { try { return game.settings.storage.get('world').getSetting(`${HQ}.crews`)?.value ?? null; } catch { return null; } };
const asObject = (v) => { if (typeof v === 'string') { try { v = JSON.parse(v); } catch { v = null; } } return v && typeof v === 'object' && !Array.isArray(v) && !v.status ? v : {}; };

export function registerCrews() {
  const changed = () => Hooks.callAll('raven-os.crewsChanged');
  game.settings.register(ID, 'crews', { scope: 'world', config: false, type: Object, default: {}, onChange: changed });
  game.settings.register(ID, 'crewActors', { scope: 'world', config: false, type: Object, default: {}, onChange: changed });
  Hooks.on('updateSetting', (s) => { if (s?.key === `${HQ}.crews`) changed(); });
  Hooks.on('createSetting', (s) => { if (s?.key === `${HQ}.crews`) changed(); });
}

/** Where names and users are stored right now: 'hq' or 'core'. */
export const source = () => (hqActive() ? 'hq' : 'core');
function base() {
  if (hqActive()) return asObject(game.settings.get(HQ, 'crews'));
  const own = asObject(game.settings.get(ID, 'crews'));
  return Object.keys(own).length ? own : asObject(rawHq()); // HQ switched off: read its crews until a GM saves here
}
const actors = () => asObject(game.settings.get(ID, 'crewActors'));

function view(id, c, map) {
  const userIds = [...new Set(c.userIds ?? [])].filter((u) => game.users.get(u));
  const members = userIds.map((userId) => ({ userId, actorId: game.actors.get(map?.[userId]) ? map[userId] : null }));
  return { id, name: c.name ?? '', userIds, members };
}
export function list() {
  const b = base(), a = actors();
  return Object.entries(b).map(([id, c]) => view(id, c, a[id])).sort((x, y) => x.name.localeCompare(y.name));
}
export const get = (id) => list().find((c) => c.id === id) ?? null;
/** The character a membership means: the paired one, else the user's assigned character, else null (any). */
export const actorOf = (member) => member.actorId ?? game.users.get(member.userId)?.character?.id ?? null;
/** Is this user, playing this character, in this crew? */
export function has(crewId, userId, actorId) {
  const m = get(crewId)?.members.find((x) => x.userId === userId);
  if (!m) return false;
  const pinned = actorOf(m);
  return pinned === null || actorId === undefined || pinned === actorId;
}
export const ofUser = (userId) => list().filter((c) => c.userIds.includes(userId));
export const ofActor = (actorId) => list().filter((c) => c.members.some((m) => actorOf(m) === actorId));

async function writeBase(next) {
  if (hqActive()) return game.settings.set(HQ, 'crews', next);
  return game.settings.set(ID, 'crews', next);
}
/** Create or change a crew (GM). `members` ([{ userId, actorId? }]) or plain `userIds`. Returns its id; an existing id is kept. */
export async function save({ id = null, name, members = null, userIds = null }) {
  if (!game.user.isGM) throw new Error('Only a GM can change crews.');
  const clean = String(name ?? '').trim();
  if (!clean) throw new Error('Give the crew a name.');
  const pairs = (members ?? (userIds ?? []).map((userId) => ({ userId }))).filter((m) => game.users.get(m.userId) && !game.users.get(m.userId).isGM);
  if (!pairs.length) throw new Error('A crew needs at least one player.');
  const map = {};
  for (const m of pairs) {
    if (!m.actorId) continue;
    const actor = game.actors.get(m.actorId);
    if (!actor) throw new Error('A paired character does not exist.');
    if (!actor.testUserPermission(game.users.get(m.userId), 'OWNER')) throw new Error(`${game.users.get(m.userId).name} does not own ${actor.name}.`);
    map[m.userId] = m.actorId;
  }
  const key = id ?? foundry.utils.randomID();
  const next = clone(base());
  next[key] = { ...(next[key] ?? {}), name: clean, userIds: [...new Set(pairs.map((m) => m.userId))] }; // keeps any extra fields HQ stores on a crew
  await writeBase(next);
  const a = clone(actors());
  if (Object.keys(map).length) a[key] = map; else delete a[key];
  await game.settings.set(ID, 'crewActors', a);
  return key;
}
export async function remove(id) {
  if (!game.user.isGM) throw new Error('Only a GM can change crews.');
  const next = clone(base()); delete next[id];
  await writeBase(next);
  const a = clone(actors()); if (a[id]) { delete a[id]; await game.settings.set(ID, 'crewActors', a); }
}

/**
 * GM, once at ready: keep exactly one store holding the crews.
 *   HQ active:   crews made here while HQ was off move into HQ's setting if HQ has none; our copy is then emptied.
 *   HQ inactive: HQ's crews are taken over into our setting (same ids) if we have none.
 * Pairings for crews that no longer exist are dropped.
 */
export async function reconcileStores() {
  if (!game.user.isActiveGM) return;
  const own = asObject(game.settings.get(ID, 'crews'));
  if (hqActive()) {
    const hq = asObject(game.settings.get(HQ, 'crews'));
    if (Object.keys(own).length) {
      if (!Object.keys(hq).length) await game.settings.set(HQ, 'crews', own);
      await game.settings.set(ID, 'crews', {});
    }
  } else if (!Object.keys(own).length) {
    const old = asObject(rawHq());
    if (Object.keys(old).length) await game.settings.set(ID, 'crews', Object.fromEntries(Object.entries(old).map(([k, c]) => [k, { name: c.name, userIds: c.userIds ?? [] }])));
  }
  const ids = new Set(Object.keys(base())), a = clone(actors());
  const stale = Object.keys(a).filter((k) => !ids.has(k));
  if (stale.length) { for (const k of stale) delete a[k]; await game.settings.set(ID, 'crewActors', a); }
}

export const crewsApi = Object.freeze({ version: 1, list, get, has, ofUser, ofActor, actorOf, save, remove, source });
