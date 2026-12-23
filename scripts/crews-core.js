/**
 * RAVEN//OS — Interface Core · crew registry, pure logic (no Foundry). Tested with `node --test`.
 *
 * Store shape (this module's `crews` world setting, the one authority):
 *   { [crewId]: { name, userIds: [userId], actors: { [userId]: actorId } } }
 * `actors` holds the explicit character pairings. The HQ Extension keeps its own copy of name + userIds under
 * the same ids (its code is unchanged); that copy is a mirror of this store, kept in step by mergeStores().
 */

export const cleanCrew = (c) => {
  const userIds = [...new Set((c?.userIds ?? []).filter((u) => typeof u === 'string' && u))];
  const actors = Object.fromEntries(Object.entries(c?.actors ?? {}).filter(([u, a]) => userIds.includes(u) && typeof a === 'string' && a));
  return { name: String(c?.name ?? '').trim(), userIds, actors };
};
/** What the registry and HQ's mirror must agree on: the name and who is in the crew. */
const key = (c) => (c ? JSON.stringify([String(c.name ?? '').trim(), [...new Set(c.userIds ?? [])].sort()]) : '∅');
export const sameCrew = (a, b) => key(a) === key(b);
export const sameStores = (a = {}, b = {}) => {
  const ids = new Set([...Object.keys(a), ...Object.keys(b)]);
  return [...ids].every((id) => sameCrew(a[id], b[id]));
};
const canon = (store = {}) => JSON.stringify(Object.keys(store).sort().map((id) => { const c = cleanCrew(store[id]); return [id, c.name, c.userIds, Object.entries(c.actors).sort()]; }));
/** The part of a store HQ keeps: { id: { name, userIds } }. */
export const mirrorOf = (core = {}) => Object.fromEntries(Object.entries(core).map(([id, c]) => [id, { name: c.name, userIds: [...(c.userIds ?? [])] }]));

/**
 * Three-way merge of the registry (`core`) and HQ's mirror (`hq`) against the state both last agreed on (`base`,
 * null if they never have). Per crew id:
 *   - only one side changed since `base`  -> that side's change is taken, deletions included;
 *   - both changed in the same way        -> nothing to do;
 *   - both changed differently            -> the registry wins; a crew that one side edited and the other deleted
 *                                            is kept (an edit beats a delete). Each is reported in `conflicts`.
 * Crew ids are never changed. Returns { core, hq, coreChanged, hqChanged, conflicts, notes } and mutates nothing.
 */
export function mergeStores(core = {}, hq = {}, base = null) {
  const b = base ?? {};
  const outCore = {}, outHq = {}, conflicts = [], notes = [];
  for (const id of new Set([...Object.keys(core), ...Object.keys(hq), ...Object.keys(b)])) {
    const c = core[id] ? cleanCrew(core[id]) : null, h = hq[id] ?? null, was = b[id] ?? null;
    const fromHq = () => cleanCrew({ name: h.name, userIds: h.userIds, actors: c?.actors }); // pairings of members who stay are kept
    let keep;
    if (sameCrew(c, h)) keep = c;
    else if (sameCrew(h, was)) { keep = c; notes.push(c ? `${c.name}: registry change sent to HQ.` : `${was?.name ?? id}: deleted in the registry, removed from HQ.`); }
    else if (sameCrew(c, was)) { keep = h ? fromHq() : null; notes.push(h ? `${h.name}: change made in HQ taken into the registry.` : `${was?.name ?? id}: deleted in HQ, removed from the registry.`); }
    else if (!c) { keep = fromHq(); conflicts.push(`${h.name}: deleted in the registry but changed in HQ. Kept, with HQ's version.`); }
    else if (!h) { keep = c; conflicts.push(`${c.name}: deleted in HQ but changed in the registry. Kept, with the registry's version.`); }
    else { keep = c; conflicts.push(`${c.name}: changed in both places. The registry's version was kept; HQ's was "${String(h.name ?? '').trim()}" with ${(h.userIds ?? []).length} player(s).`); }
    if (!keep) continue;
    outCore[id] = keep;
    outHq[id] = { ...(h ?? {}), name: keep.name, userIds: [...keep.userIds] }; // any other field HQ stores on a crew stays
  }
  const coreChanged = canon(outCore) !== canon(core);
  return { core: outCore, hq: outHq, coreChanged, hqChanged: !sameStores(outHq, hq), conflicts, notes };
}

export const PROBLEM = Object.freeze({
  deleted: 'The paired character was deleted.',
  'not-owner': 'This player no longer owns the paired character.',
  'several-crews': 'This player is in more than one crew: choose the character for each.',
  'several-characters': 'This player has several characters and none is assigned: choose one.',
  'no-character': 'This player has no character.',
  retired: 'This player retired their character in this crew.',
  choose: 'This player still has to choose which character is in this crew.',
});
/**
 * Which character does a membership mean? Exactly one, or none: a membership never means "any character".
 *   1. the explicit pairing, if that character still exists and is still the player's;
 *      a broken pairing means nobody (it does not fall back to another character);
 *   2. no pairing, and the player is in one crew only: their assigned character;
 *   3. else, if they own exactly one player character: that one;
 *   4. otherwise nobody, with the reason, until a GM chooses.
 * ctx: { exists(actorId), owns(userId, actorId), assigned(userId), owned(userId) -> [actorId], crewCount(userId) }
 */
export function resolveMember(crew, userId, ctx) {
  const none = (problem) => ({ actorId: null, how: null, problem });
  if (!(crew?.userIds ?? []).includes(userId)) return none(null);
  const pair = crew.actors?.[userId] ?? null;
  if (pair) {
    if (!ctx.exists(pair)) return none('deleted');
    if (!ctx.owns(userId, pair)) return none('not-owner');
    return { actorId: pair, how: 'paired', problem: null };
  }
  if (ctx.crewCount(userId) > 1) return none('several-crews');
  const assigned = ctx.assigned(userId);
  if (assigned) return { actorId: assigned, how: 'assigned', problem: null };
  const own = ctx.owned(userId);
  if (own.length === 1) return { actorId: own[0], how: 'only', problem: null };
  return none(own.length ? 'several-characters' : 'no-character');
}
