/**
 * RAVEN//OS — Interface Core · character identity, pure logic (no Foundry). Tested with `node --test`.
 * Spec: RAVEN_Q01_Identity.md rev 1.0.
 *
 * Five things are kept apart:
 *   claim       whose character is it? One home player per character, for good (until a GM releases it). Never follows
 *               a changed Foundry assignment, a log-out or lost ownership.
 *   grant       where may they trade with it? Per crew and player: active characters (one primary, others alternates) or retired.
 *   delegation  a GM lets a named crew member trade with someone else's character: one crew, chosen actions, an end date.
 *   mark        a GM says a sheet is storage, blocked, or on loan (nobody may claim it).
 *   selection   which of the allowed characters a player is using now. That is UI only and not in here.
 * Having OWNER on a sheet is always needed and never enough.
 *
 * State is the replay of numbered events (fold). ctx says what is true in the world right now:
 *   { user(id) -> { isGM, disabled } | null, actor(id) -> { character } | null, owns(u, a), owners(a) -> [player ids],
 *     assigned(u) -> actorId | null, assignees(a) -> [player ids], date: { iso, source } | null,
 *     users: [player ids], scopes: [{ id, name, source: 'crew' | 'group', members: [{ userId, actorId?, only? }] }] }
 * A scope is a crew, or a commerce group another module registered. In a group, a member's actorId was set by a GM and counts as chosen.
 */
export const CAPABILITY = 1;
export const ACTIONS = Object.freeze(['retail', 'request', 'fulfil']);
export const MARKS = Object.freeze(['borrowed', 'blocked', 'storage']);
const uniq = (l) => [...new Set(l)];
const clone = (x) => structuredClone(x);

/* ---------------- state ---------------- */

export const emptyState = () => ({ rev: 0, claims: {}, grants: {}, marks: {}, delegations: {}, personal: {}, conflicts: {}, exceptions: [], dismissed: {}, users: {}, done: {} });

function apply(s, c, rev) {
  const touch = (u) => { if (u) s.users[u] = rev; };
  const rec = (scope, userId) => ((s.grants[scope] ??= {})[userId] ??= { primary: null, chars: {} });
  switch (c.t) {
    case 'state': { const { rev: _r, ...rest } = c.state; Object.assign(s, clone(rest)); break; }
    case 'claim': { const was = s.claims[c.actorId]?.userId; s.claims[c.actorId] = { userId: c.userId, how: c.how, rev }; delete s.conflicts[c.actorId]; s.exceptions = s.exceptions.filter((x) => x.actorId !== c.actorId); touch(was); touch(c.userId); break; }
    case 'release': { // nothing of it stays behind for the player it belonged to
      const was = s.claims[c.actorId]?.userId; delete s.claims[c.actorId];
      for (const m of Object.values(s.grants)) for (const r of Object.values(m)) { delete r.chars[c.actorId]; if (r.primary === c.actorId) r.primary = null; }
      for (const u of Object.keys(s.personal)) if (s.personal[u] === c.actorId) { if (c.gone) delete s.personal[u]; else s.personal[u] = null; } // remembered as "had one": never bound again by itself, unless the character was deleted
      touch(was); break; }
    case 'grant': { const r = rec(c.scope, c.userId); r.chars[c.actorId] = c.state; if (c.state !== 'active' && r.primary === c.actorId) r.primary = null; touch(c.userId); break; }
    case 'primary': rec(c.scope, c.userId).primary = c.actorId; touch(c.userId); break;
    case 'clear': if (s.grants[c.scope]) delete s.grants[c.scope][c.userId]; touch(c.userId); break;
    case 'leave': { // out of the crew: what was active is over; what was retired stays retired
      const r = s.grants[c.scope]?.[c.userId]; if (!r) break;
      for (const [a, st] of Object.entries(r.chars)) if (st === 'active') delete r.chars[a];
      r.primary = null; if (!Object.keys(r.chars).length) delete s.grants[c.scope][c.userId]; touch(c.userId); break; }
    case 'personal': s.personal[c.userId] = c.actorId; touch(c.userId); break;
    case 'mark': s.marks[c.actorId] = { kind: c.kind, note: c.note ?? '', rev }; break;
    case 'unmark': delete s.marks[c.actorId]; break;
    case 'delegate': s.delegations[c.id] = { actorId: c.actorId, scope: c.scope, userId: c.userId, actions: [...c.actions], from: c.from, until: c.until, source: c.source, note: c.note ?? '', rev, ended: null }; touch(c.userId); break;
    case 'undelegate': if (s.delegations[c.id] && !s.delegations[c.id].ended) { s.delegations[c.id].ended = { why: c.why, rev }; touch(s.delegations[c.id].userId); } break;
    case 'conflict': s.conflicts[c.actorId] = [...c.users]; break;
    case 'exception': if (!s.dismissed[c.x.id] && !s.exceptions.some((x) => x.id === c.x.id)) s.exceptions.push({ ...c.x, rev }); break;
    case 'dismiss': s.dismissed[c.id] = true; s.exceptions = s.exceptions.filter((x) => x.id !== c.id); break;
    default: throw new Error(`Unknown identity record "${c.t}".`);
  }
}
/** Events must be numbered without a gap, from 1 or from a repair (which carries on the numbering, so "earlier" and "changed since" stay true). Anything else is not trusted at all (returns null), never read as "nothing set up". */
export function fold(events) {
  const list = [...events].sort((a, b) => a.seq - b.seq), s = emptyState();
  try {
    const from = list[0]?.kind === 'repair' ? list[0].seq : 1; if (!(from >= 1)) return null;
    for (const [i, e] of list.entries()) {
      if (e.seq !== from + i || !Array.isArray(e.changes)) return null;
      s.rev = e.seq;
      for (const c of e.changes) apply(s, c, e.seq);
      if (e.retryId) s.done[e.retryId] = { rev: e.seq, userId: e.userId ?? null };
    }
  } catch { return null; }
  return s;
}
/** What a list of changes would lead to (used to check several steps at once). */
export function preview(state, changes) { const s = clone(state); for (const c of changes) apply(s, c, s.rev + 1); return s; }

/* ---------------- who may use what ---------------- */

const memberOf = (scope, userId) => scope?.members.find((m) => m.userId === userId) ?? null;
export const scopesOf = (userId, ctx) => ctx.scopes.filter((s) => memberOf(s, userId));
const claimsOf = (state, userId) => Object.keys(state.claims).filter((a) => state.claims[a].userId === userId);

/**
 * The characters a player has active in one crew or group: { primary, active: [{ actorId, role, how }], choose, retired: [] }.
 *   how: 'chosen' (by them or a GM), 'configured' (set by a GM on a commerce group), 'default' (the home character they started with, nothing chosen yet).
 * `choose`: they have to pick first (several characters, or several crews). Lost ownership does not change the answer: that is judged separately.
 */
export function resolve(scope, userId, state, ctx) {
  const none = { primary: null, active: [], choose: false, retired: [] };
  const m = memberOf(scope, userId);
  if (!m) return none;
  const r = state.grants[scope.id]?.[userId], retired = Object.keys(r?.chars ?? {}).filter((a) => r.chars[a] === 'retired');
  const active = Object.keys(r?.chars ?? {}).filter((a) => r.chars[a] === 'active').map((actorId) => ({ actorId, how: 'chosen' }));
  if (m.actorId && !retired.includes(m.actorId) && !active.some((a) => a.actorId === m.actorId)) active.push({ actorId: m.actorId, how: 'configured' });
  let choose = false;
  if (!active.length && !r) {
    // The character they started with. A second one, claimed later or given by a GM, does not push it out.
    const all = claimsOf(state, userId).filter((a) => ctx.actor(a)), first = Math.min(...all.map((a) => state.claims[a].rev)), mine = all.filter((a) => state.claims[a].rev === first), several = scopesOf(userId, ctx).filter((s) => s.source === scope.source && !memberOf(s, userId).only).length > 1;
    if (mine.length === 1 && !several) active.push({ actorId: mine[0], how: 'default' }); else choose = mine.length > 0;
  }
  const primary = r?.primary && active.some((a) => a.actorId === r.primary) ? r.primary
    : (active.find((a) => a.how !== 'chosen') ?? (active.length === 1 ? active[0] : null))?.actorId ?? null;
  return { primary, active: active.map((a) => ({ ...a, role: a.actorId === primary ? 'primary' : 'alternate' })), choose, retired };
}

/** Is this loan usable for this action right now? null when it is, else why not. */
export function delegationProblem(d, action, state, ctx) {
  if (d.ended) return 'loan-ended';
  if (!d.actions.includes(action)) return 'loan-scope';
  const scope = ctx.scopes.find((s) => s.id === d.scope);
  if (!memberOf(scope, d.userId)) return 'loan-crew';
  const home = state.claims[d.actorId]?.userId;
  if (!home || !resolve(scope, home, state, ctx).active.some((a) => a.actorId === d.actorId)) return 'loan-crew';
  if (!ctx.date || ctx.date.source !== d.source) return 'loan-no-date'; // no evidence, or evidence from another calendar: suspended, not ended
  if (ctx.date.iso > d.until) return 'loan-expired';
  if (ctx.date.iso < d.from) return 'loan-not-started';
  return null;
}

/**
 * May this player do this with this character?
 * q: { userId, actorId, action: 'retail' | 'request' | 'fulfil', scopeId }. request and fulfil need the crew or group; retail does not.
 * -> { ok, code, basis: 'home' | 'loan' | null, how, role, scopeId, grantId, revision }
 */
export function decide(q, state, ctx) {
  const { userId, actorId, action, scopeId = null } = q;
  const no = (code) => ({ ok: false, code, basis: null, how: null, role: null, scopeId, grantId: null, revision: state.rev });
  const yes = (x) => ({ ok: true, code: 'ok', basis: 'home', how: null, role: null, scopeId, grantId: null, revision: state.rev, ...x });
  if (!ACTIONS.includes(action)) return no('action');
  const u = ctx.user(userId), a = ctx.actor(actorId);
  if (!u || u.isGM || u.disabled) return no('user');
  if (!a) return no('deleted');
  if (!a.character) return no('not-a-character');
  const mark = state.marks[actorId]?.kind;
  if (mark === 'storage' || mark === 'blocked') return no(mark);
  if (state.conflicts[actorId]) return no('conflict');
  if (!ctx.owns(userId, actorId)) return no('not-owner');
  if (action !== 'retail' && !scopeId) return no('not-in-crew');
  const home = state.claims[actorId]?.userId ?? null;

  if (home !== userId) {
    const loans = Object.entries(state.delegations).filter(([, d]) => d.userId === userId && d.actorId === actorId && (!scopeId || d.scope === scopeId)).sort(([, x], [, y]) => y.rev - x.rev);
    let why = null;
    for (const [id, d] of loans) { const p = delegationProblem(d, action, state, ctx); if (!p) return yes({ basis: 'loan', how: 'loan', role: 'loan', scopeId: d.scope, grantId: id }); why ??= p; }
    return no(why ?? (home ? 'not-yours' : mark === 'borrowed' ? 'borrowed' : 'unclaimed'));
  }

  const mine = scopesOf(userId, ctx);
  const look = scopeId ? ctx.scopes.filter((s) => s.id === scopeId) : mine;
  if (scopeId && !memberOf(look[0], userId)) return no('not-in-crew');
  let choose = false, retired = false;
  for (const s of look) {
    const m = memberOf(s, userId), r = resolve(s, userId, state, ctx), hit = r.active.find((x) => x.actorId === actorId);
    if (hit && (!m.only || m.only.includes(action))) return yes({ how: hit.how, role: hit.role, scopeId: action === 'retail' && !scopeId ? null : s.id, grantId: `${s.id}/${userId}` });
    choose ||= r.choose; retired ||= r.retired.includes(actorId);
  }
  if (!mine.length && action === 'retail') return state.personal[userId] === actorId ? yes({ how: 'personal', role: 'primary', grantId: `personal/${userId}` }) : no(!(userId in state.personal) && ctx.assigned(userId) === actorId ? 'pending' : 'retail-other'); // pending: the authority is about to bind it (upkeep)
  return no(retired ? 'retired' : choose ? 'choose' : 'not-enrolled');
}

/** Everyone who may do `action` in this scope: [{ userId, actorId, basis, how, role, grantId }]. */
export function authorized(scopeId, action, state, ctx) {
  const scope = ctx.scopes.find((s) => s.id === scopeId); if (!scope) return [];
  const out = [];
  for (const m of scope.members) {
    const actors = uniq([...resolve(scope, m.userId, state, ctx).active.map((a) => a.actorId), ...Object.values(state.delegations).filter((d) => !d.ended && d.userId === m.userId && d.scope === scopeId).map((d) => d.actorId)]);
    for (const actorId of actors) { const d = decide({ userId: m.userId, actorId, action, scopeId }, state, ctx); if (d.ok) out.push({ userId: m.userId, actorId, basis: d.basis, how: d.how, role: d.role, grantId: d.grantId }); }
  }
  return out;
}

/* ---------------- changes a player makes ---------------- */

/** Could this player take this unclaimed sheet as their own? null, or why not. */
function claimProblem(userId, actorId, state, ctx) {
  const home = state.claims[actorId]?.userId;
  if (home === userId) return null;
  if (home) return 'not-yours';
  if (state.marks[actorId]) return state.marks[actorId].kind;
  if (state.conflicts[actorId]) return 'conflict';
  if (ctx.assignees(actorId).some((u) => u !== userId)) return 'assigned-elsewhere';
  const owners = ctx.owners(actorId);
  return owners.length === 1 && owners[0] === userId ? null : 'shared';
}
/** Write down what was only a default until now, so that changing one character does not silently drop the other. */
function settle(scope, userId, r) {
  return r.active.filter((a) => a.how === 'default').flatMap((a) => [{ t: 'grant', scope: scope.id, userId, actorId: a.actorId, state: 'active' }, { t: 'primary', scope: scope.id, userId, actorId: a.actorId }]);
}
/**
 * req: { op: 'add' | 'primary' | 'retire', userId (from the transport, never from the message), actorId, scopeId, as, confirm, rev, retryId }
 * rev: the revision of this player's own identity the request was made on; a different one means somebody changed it in between.
 * -> { ok, code, changes }
 */
export function selfChange(req, state, ctx) {
  const no = (code) => ({ ok: false, code, changes: [] }), { userId, actorId, scopeId } = req;
  if (req.retryId && state.done[req.retryId]) return state.done[req.retryId].userId === userId ? { ok: true, code: 'ok', changes: [], repeat: true, rev: state.done[req.retryId].rev } : no('sender');
  const u = ctx.user(userId);
  if (!u || u.isGM || u.disabled) return no('user');
  const scope = ctx.scopes.find((s) => s.id === scopeId);
  if (!memberOf(scope, userId)) return no('not-in-crew');
  if ((req.rev ?? 0) !== (state.users[userId] ?? 0)) return no('stale');
  const r = resolve(scope, userId, state, ctx), on = r.active.find((x) => x.actorId === actorId), base = { scope: scopeId, userId };
  if (req.op === 'retire') { // always possible for something of yours: it only takes access away
    if (!on) return no('not-enrolled');
    const rest = r.active.filter((x) => x.actorId !== actorId);
    if (on.role === 'primary' && rest.length > 1) return no('primary-first');
    return { ok: true, code: 'ok', changes: [...settle(scope, userId, r), { t: 'grant', ...base, actorId, state: 'retired' }, ...(on.role === 'primary' && rest.length ? [{ t: 'primary', ...base, actorId: rest[0].actorId }] : [])] };
  }
  const a = ctx.actor(actorId);
  if (!a) return no('deleted');
  if (!a.character) return no('not-a-character');
  if (!ctx.owns(userId, actorId)) return no('not-owner');
  const bad = claimProblem(userId, actorId, state, ctx); if (bad) return no(bad);
  const mark = state.marks[actorId]?.kind; if (mark === 'storage' || mark === 'blocked') return no(mark);
  if (req.op === 'primary') {
    if (!on) return no('not-enrolled');
    if (on.role === 'primary') return no('nothing');
    return { ok: true, code: 'ok', changes: [...settle(scope, userId, r), { t: 'grant', ...base, actorId, state: 'active' }, { t: 'primary', ...base, actorId }] };
  }
  if (req.op === 'add') {
    if (on) return no('nothing');
    const claimed = state.claims[actorId]?.userId === userId;
    if (!claimed && req.confirm !== true) return no('confirm');
    return { ok: true, code: 'ok', changes: [...settle(scope, userId, r), ...(claimed ? [] : [{ t: 'claim', actorId, userId, how: 'self' }]), { t: 'grant', ...base, actorId, state: 'active' },
      ...(req.as === 'primary' || !r.primary ? [{ t: 'primary', ...base, actorId }] : [])] };
  }
  return no('op');
}
/** For the player's window: every sheet they own that is not active in this crew, and whether it can be added. No names of other players. */
export function candidates(scope, userId, actorIds, state, ctx) {
  const r = resolve(scope, userId, state, ctx);
  return actorIds.filter((id) => ctx.actor(id)?.character && ctx.owns(userId, id) && !r.active.some((a) => a.actorId === id))
    .map((actorId) => { const code = claimProblem(userId, actorId, state, ctx) ?? (['storage', 'blocked'].includes(state.marks[actorId]?.kind) ? state.marks[actorId].kind : null);
      return { actorId, code, confirm: !code && state.claims[actorId]?.userId !== userId, retired: r.retired.includes(actorId) }; });
}

/* ---------------- changes a GM makes ---------------- */

const isDate = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d ?? '');
/** Take a character away from its home player completely: claim, every crew, every loan of it. */
const displace = (actorId, state, gone = false) => [{ t: 'release', actorId, ...(gone ? { gone } : {}) }, ...Object.entries(state.delegations).filter(([, d]) => d.actorId === actorId && !d.ended).map(([id]) => ({ t: 'undelegate', id, why: 'released' }))];
/** Clear out an unclaimed or claimed character for `userId`, or say why a GM has to confirm first. */
function bind(actorId, userId, req, state, ctx) {
  const a = ctx.actor(actorId), u = ctx.user(userId), no = (code) => ({ code, changes: [] });
  if (!u || u.isGM) return no('user');
  if (!a) return no('deleted');
  if (!a.character) return no('not-a-character');
  if (!ctx.owns(userId, actorId)) return no('not-owner');
  const kind = state.marks[actorId]?.kind; if (kind && state.claims[actorId]?.userId !== userId) return no(kind);
  const home = state.claims[actorId]?.userId;
  if (home === userId) return { code: null, changes: [] };
  if (home && !req.displace) return { ...no('claimed'), home };
  return { code: null, changes: [...(home ? displace(actorId, state) : []), { t: 'claim', actorId, userId, how: 'gm' }] };
}
/**
 * ops: claim { actorId, userId, displace } · release { actorId } · mark { actorId, kind, note } · unmark { actorId } · dismiss { id }
 *      set { scopeId, userId, actorId | null, displace }  the primary (null: back to automatic) · add / retire { scopeId, userId, actorId, displace }
 *      delegate { id, actorId, scopeId, userId, actions, until, note } · revoke { id }
 */
export function gmChange(req, state, ctx) {
  const no = (code, more = {}) => ({ ok: false, code, changes: [], ...more }), yes = (changes) => ({ ok: true, code: changes.length ? 'ok' : 'nothing', changes });
  const scope = ctx.scopes.find((s) => s.id === req.scopeId), base = { scope: req.scopeId, userId: req.userId };
  switch (req.op) {
    case 'claim': { const b = bind(req.actorId, req.userId, req, state, ctx); if (b.code) return no(b.code, { home: b.home });
      return yes([...b.changes, ...(!scopesOf(req.userId, ctx).length && state.personal[req.userId] !== req.actorId ? [{ t: 'personal', userId: req.userId, actorId: req.actorId }] : [])]); }
    case 'release': return state.claims[req.actorId] ? yes(displace(req.actorId, state, !ctx.actor(req.actorId))) : no('nothing');
    case 'mark': if (!MARKS.includes(req.kind)) return no('op'); if (!ctx.actor(req.actorId)) return no('deleted'); return yes([{ t: 'mark', actorId: req.actorId, kind: req.kind, note: String(req.note ?? '').slice(0, 200) }]);
    case 'unmark': return state.marks[req.actorId] ? yes([{ t: 'unmark', actorId: req.actorId }]) : no('nothing');
    case 'dismiss': return state.exceptions.some((x) => x.id === req.id) ? yes([{ t: 'dismiss', id: req.id }]) : no('nothing');
    case 'revoke': return state.delegations[req.id] && !state.delegations[req.id].ended ? yes([{ t: 'undelegate', id: req.id, why: 'revoked' }]) : no('nothing');
    case 'set': case 'add': {
      if (!memberOf(scope, req.userId)) return no('not-in-crew');
      const r = resolve(scope, req.userId, state, ctx);
      if (req.op === 'set' && !req.actorId) return state.grants[req.scopeId]?.[req.userId] ? yes([{ t: 'clear', ...base }]) : yes([]);
      const b = bind(req.actorId, req.userId, req, state, ctx); if (b.code) return no(b.code, { home: b.home });
      const on = r.active.find((x) => x.actorId === req.actorId);
      if (on?.how === 'chosen' && !b.changes.length && (req.op === 'add' || on.role === 'primary')) return yes([]);
      return yes([...settle(scope, req.userId, r), ...b.changes, { t: 'grant', ...base, actorId: req.actorId, state: 'active' }, ...(req.op === 'set' || !r.primary ? [{ t: 'primary', ...base, actorId: req.actorId }] : [])]);
    }
    case 'retire': {
      if (!memberOf(scope, req.userId)) return no('not-in-crew');
      const r = resolve(scope, req.userId, state, ctx), on = r.active.find((x) => x.actorId === req.actorId); if (!on) return no('not-enrolled');
      const rest = r.active.filter((x) => x.actorId !== req.actorId);
      if (on.role === 'primary' && rest.length > 1) return no('primary-first');
      return yes([...settle(scope, req.userId, r), { t: 'grant', ...base, actorId: req.actorId, state: 'retired' }, ...(on.role === 'primary' && rest.length ? [{ t: 'primary', ...base, actorId: rest[0].actorId }] : [])]);
    }
    case 'delegate': {
      const a = ctx.actor(req.actorId), u = ctx.user(req.userId), kind = state.marks[req.actorId]?.kind;
      if (!u || u.isGM || u.disabled) return no('user');
      if (!a) return no('deleted');
      if (!a.character) return no('not-a-character');
      if (kind === 'storage' || kind === 'blocked') return no(kind);
      if (state.conflicts[req.actorId]) return no('conflict');
      if (!memberOf(scope, req.userId)) return no('not-in-crew');
      const home = state.claims[req.actorId]?.userId;
      if (!home) return no('unclaimed');
      if (home === req.userId) return no('own');
      if (!resolve(scope, home, state, ctx).active.some((x) => x.actorId === req.actorId)) return no('loan-crew');
      if (!ctx.owns(req.userId, req.actorId)) return no('not-owner');
      if (!ctx.date) return no('loan-no-date');
      if (!isDate(req.until)) return no('date');
      if (req.until < ctx.date.iso) return no('date-past');
      const actions = uniq(['retail', ...(req.actions ?? []).filter((x) => ACTIONS.includes(x))]);
      const old = Object.entries(state.delegations).filter(([, d]) => !d.ended && d.actorId === req.actorId && d.userId === req.userId && d.scope === req.scopeId).map(([id]) => ({ t: 'undelegate', id, why: 'replaced' }));
      return yes([...old, { t: 'delegate', id: req.id, actorId: req.actorId, scope: req.scopeId, userId: req.userId, actions, from: ctx.date.iso, until: req.until, source: ctx.date.source, note: String(req.note ?? '').slice(0, 200) }]);
    }
    default: return no('op');
  }
}

/* ---------------- what the authority does by itself ---------------- */

/** Explicit pairs a GM set, by character: Map(actorId -> [{ userId, scopeId, source }]). */
function pairsIn(ctx, registry) {
  const by = new Map(), put = (actorId, p) => { if (!by.has(actorId)) by.set(actorId, []); by.get(actorId).push(p); };
  for (const [scopeId, crew] of Object.entries(registry)) for (const [userId, actorId] of Object.entries(crew.actors ?? {})) if ((crew.userIds ?? []).includes(userId)) put(actorId, { userId, scopeId, source: 'crew' });
  for (const s of ctx.scopes) if (s.source === 'group') for (const m of s.members) if (m.actorId && !m.only) put(m.actorId, { userId: m.userId, scopeId: s.id, source: 'group' });
  return by;
}
const exception = (code, actorId, users) => ({ t: 'exception', x: { id: `${code}:${actorId}`, code, actorId, users: uniq(users) } });

/**
 * First start with this version: work out whose characters they are. `registry` is the crew store as it was
 * ({ id: { userIds, actors } }). Explicit pairs come first; then each player's assigned character, if it is theirs beyond
 * doubt. Everything doubtful goes on the exception list and stays unusable until a GM decides. Nothing inferred becomes a pair.
 */
export function seed(registry, ctx) {
  const out = [], claimed = new Map(), disputed = new Set();
  for (const [actorId, pairs] of pairsIn(ctx, registry)) {
    const users = uniq(pairs.map((p) => p.userId));
    if (users.length > 1) { disputed.add(actorId); out.push({ t: 'conflict', actorId, users }, exception('pair-conflict', actorId, users)); continue; }
    if (!ctx.user(users[0]) || ctx.user(users[0]).isGM) continue;
    if (!ctx.actor(actorId)?.character) { out.push(exception('pair-deleted', actorId, users)); continue; }
    if (!ctx.owns(users[0], actorId)) { disputed.add(actorId); out.push(exception('pair-not-owner', actorId, users)); continue; }
    claimed.set(actorId, users[0]); out.push({ t: 'claim', actorId, userId: users[0], how: 'paired' });
    for (const p of pairs) if (p.source === 'crew') out.push({ t: 'grant', scope: p.scopeId, userId: p.userId, actorId, state: 'active' }, { t: 'primary', scope: p.scopeId, userId: p.userId, actorId });
  }
  for (const userId of ctx.users) {
    const actorId = ctx.assigned(userId);
    if (!actorId || !ctx.actor(actorId)?.character) continue;
    if (claimed.has(actorId)) { if (claimed.get(actorId) !== userId) out.push(exception('assigned-elsewhere', actorId, [claimed.get(actorId), userId])); continue; }
    if (disputed.has(actorId)) continue;
    const who = ctx.assignees(actorId), owners = ctx.owners(actorId);
    if (who.length > 1) { if (who[0] === userId) out.push(exception('assigned-twice', actorId, who)); }
    else if (!ctx.owns(userId, actorId)) out.push(exception('assigned-not-owner', actorId, [userId]));
    else if (owners.length !== 1) out.push(exception('shared', actorId, owners));
    else { claimed.set(actorId, userId); out.push({ t: 'claim', actorId, userId, how: 'assigned' }); }
  }
  return out;
}

/**
 * Things the authority notices and writes down, removals first: loans that are over, players who left a crew; then the
 * one-time binding of a player who is in no crew to their own assigned character, and pairs a GM set on a commerce group.
 * Returns the changes, [] when there is nothing to do. `known`: sources whose scopes are complete right now, so that a
 * module that is switched off is never mistaken for "everybody left".
 */
export function upkeep(state, ctx, known = ['crew']) {
  const out = [];
  for (const [id, d] of Object.entries(state.delegations)) {
    if (d.ended) continue;
    const u = ctx.user(d.userId), scope = ctx.scopes.find((s) => s.id === d.scope), complete = scope || known.some((k) => (k === 'crew' ? !d.scope.includes(':') : d.scope.startsWith(`${k}:`)));
    const why = !u || u.isGM || u.disabled ? 'user' : !ctx.actor(d.actorId) ? 'deleted' : !ctx.owns(d.userId, d.actorId) ? 'not-owner' : complete && !memberOf(scope, d.userId) ? 'left-crew'
      : !state.claims[d.actorId] ? 'released' : ctx.date && ctx.date.source === d.source && ctx.date.iso > d.until ? 'expired' : null;
    if (why) out.push({ t: 'undelegate', id, why });
  }
  for (const [scopeId, users] of Object.entries(state.grants)) {
    const scope = ctx.scopes.find((s) => s.id === scopeId);
    if (!scope && !known.some((k) => (k === 'crew' ? !scopeId.includes(':') : scopeId.startsWith(`${k}:`)))) continue;
    for (const [userId, r] of Object.entries(users)) if (!memberOf(scope, userId) && Object.values(r.chars).includes('active')) out.push({ t: 'leave', scope: scopeId, userId });
  }
  const taken = new Map(Object.entries(state.claims).map(([a, c]) => [a, c.userId])), free = (a) => !taken.has(a) && !state.marks[a] && !state.conflicts[a];
  for (const [actorId, pairs] of pairsIn(ctx, {})) { // commerce groups configured (or changed) after the first start
    const users = uniq(pairs.map((p) => p.userId)), id = (code) => `${code}:${actorId}`, listed = (code) => state.exceptions.some((x) => x.id === id(code));
    if (users.length > 1) { if (!state.conflicts[actorId] && !taken.has(actorId) && !listed('pair-conflict')) out.push({ t: 'conflict', actorId, users }, exception('pair-conflict', actorId, users)); continue; }
    if (taken.has(actorId) && taken.get(actorId) !== users[0] && !state.dismissed[id('assigned-elsewhere')] && !listed('assigned-elsewhere')) out.push(exception('assigned-elsewhere', actorId, [taken.get(actorId), users[0]]));
    if (free(actorId) && ctx.actor(actorId)?.character && ctx.user(users[0]) && !ctx.user(users[0]).isGM && ctx.owns(users[0], actorId)) { taken.set(actorId, users[0]); out.push({ t: 'claim', actorId, userId: users[0], how: 'paired' }); }
  }
  for (const userId of ctx.users) {
    const had = state.personal[userId]; // bound once; only a deleted character makes room for another. null: a GM took it away
    if (had === null || (had && ctx.actor(had)) || scopesOf(userId, ctx).length || ctx.user(userId)?.disabled) continue;
    const actorId = ctx.assigned(userId);
    if (!actorId || !ctx.actor(actorId)?.character || !ctx.owns(userId, actorId)) continue;
    if (taken.get(actorId) !== userId) {
      if (!free(actorId) || ctx.assignees(actorId).length !== 1 || ctx.owners(actorId).length !== 1) continue;
      if (claimsOf(state, userId).some((a) => ctx.actor(a))) continue; // their home is another character already: a changed assignment does not add one
      taken.set(actorId, userId); out.push({ t: 'claim', actorId, userId, how: 'assigned' });
    }
    out.push({ t: 'personal', userId, actorId });
  }
  return out;
}

/* ---------------- words ---------------- */

/** For the player. Says what to do; never names another player or crew. */
export const WHY = Object.freeze({
  user: 'This account can\'t trade as a character.', deleted: 'That character no longer exists.', 'not-a-character': 'Only a player character can trade.',
  storage: 'This sheet is storage, not a character that trades.', blocked: 'Your GM has blocked trading with this character for now.', conflict: 'It isn\'t settled whose character this is. Your GM has to decide.',
  'not-owner': 'You don\'t have owner access to this character right now.', 'not-in-crew': 'You\'re not in that crew.', 'not-yours': 'This sheet is another player\'s character. Having it on loan doesn\'t let you trade with it.',
  borrowed: 'This sheet is marked as on loan, so nobody can take it as their own.', unclaimed: 'This isn\'t set up as your character yet. Add it under Manage characters.', retired: 'You retired this character here. Add it again under Manage characters to use it.',
  choose: 'Choose which of your characters is in this crew first, under Manage characters.', 'not-enrolled': 'This character isn\'t added to that crew. Add it under Manage characters.', pending: 'Your character is being set up for buying without a crew. That takes a GM to be connected for a moment.', 'retail-other': 'Without a crew you can only buy retail with the character you started with.',
  shared: 'Several players have this sheet, so a GM has to say whose it is.', 'assigned-elsewhere': 'Another player has this as their assigned character.', confirm: 'Confirm that this is your character first.', stale: 'Your characters were changed in the meantime. This shows the new state: try again.',
  nothing: 'That\'s already the case.', 'primary-first': 'Choose another primary first, then retire this one.', op: 'That isn\'t something you can change here.', sender: 'That request could not be matched to your account.', action: 'Unknown action.',
  'loan-ended': 'The loan of this character has ended.', 'loan-scope': 'The loan of this character doesn\'t cover this.', 'loan-crew': 'The loan of this character is for a crew that no longer fits.', 'loan-no-date': 'The campaign date can\'t be read, so the loan of this character is on hold.',
  'loan-expired': 'The loan of this character has run out.', 'loan-not-started': 'The loan of this character hasn\'t started yet.',
});
/** For the GM editor. {actor}, {users} are filled in. */
export const EXCEPTION = Object.freeze({
  'pair-conflict': '{actor} is paired with more than one player ({users}). Nobody can trade with it until you say whose it is.',
  'pair-deleted': 'A crew paired {users} with a character that no longer exists. The pairing was not carried over.',
  'pair-not-owner': 'A crew paired {users} with {actor}, but they don\'t own that sheet. The pairing was not carried over.',
  'assigned-elsewhere': '{actor} is set up for two players at once ({users}). It counts as the first one\'s character; the other can\'t trade with it.',
  'assigned-twice': '{actor} is the assigned character of several players ({users}). Say whose it is.',
  'assigned-not-owner': '{users} has {actor} assigned but doesn\'t own the sheet.',
  shared: '{actor} is assigned to one player but owned by several ({users}). Say whose it is.',
});
