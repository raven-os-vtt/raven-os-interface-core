/**
 * RAVEN//OS — Interface Core · the "Characters" page of the crew editor (GM): what needs a look, alternates, loans, marks,
 * whose character is whose, and what changed. Every button here acts at once; nothing is a draft. Routine choices are the
 * players' own (character-manager.js) and only show up in the list of changes.
 */
import { overview, gmDo, repair, exceptionText } from './identity.js';

const { DialogV2 } = foundry.applications.api;
const esc = (t) => foundry.utils.escapeHTML(String(t ?? ''));
const nameOf = (id) => game.actors.get(id)?.name ?? 'Deleted character', userName = (id) => game.users.get(id)?.name ?? 'Deleted user';
const KIND = { borrowed: 'On loan', blocked: 'Blocked', storage: 'Storage' };
const players = () => game.users.filter((u) => !u.isGM).sort((a, b) => a.name.localeCompare(b.name));
const sheets = () => game.actors.filter((a) => a.type === 'character' && players().some((u) => a.testUserPermission(u, 'OWNER'))).sort((a, b) => a.name.localeCompare(b.name));
const opt = (v, t, sel) => `<option value="${esc(v)}"${v === sel ? ' selected' : ''}>${esc(t)}</option>`;
export const waitingCount = () => { try { const o = overview(); return o.status.state === 'unavailable' ? 1 : (o.exceptions?.length ?? 0); } catch { return 0; } };

/** f: what the GM has typed or chosen so far (kept by the editor across redraws). */
export function charactersPage(f, { busy = false, folds = new Set() } = {}) {
  const o = overview(), off = busy ? 'disabled' : '';
  if (o.status.state !== 'ready') return `<h3 class="ros-hd yellow">Characters</h3><div class="ros-banner"><span>${esc(o.status.text)}</span></div>${o.status.state === 'unavailable' ? `<button type="button" class="ros-btn gear small" data-action="idRepair" ${off || (o.canRepair ? '' : 'disabled')}>Repair from the last good copy</button><p class="ros-note">${o.canRepair ? 'Puts everyone\'s characters, loans and blocks back as they were last known. Orders are not touched.' : 'No good copy was found.'}</p>` : ''}`;
  const all = sheets(), who = players();
  const fold = (key, title, n, body, cls = '') => { const openNow = folds.has(key); return `<button type="button" class="ros-fold ${cls}" data-action="idFold" data-key="${key}" aria-expanded="${openNow}"><span>${openNow ? '▾' : '▸'}</span> ${title} <small>${n}</small></button>${openNow ? body() : ''}`; };

  const look = o.exceptions.map((x) => { const act = game.actors.get(x.actorId);
    return `<div class="ros-row"><span class="over">${esc(exceptionText(x))}</span><div class="rcm-acts">${act ? x.users.filter((u) => game.users.get(u) && act.testUserPermission(game.users.get(u), 'OWNER')).map((u) => `<button type="button" class="ros-mini cyan" data-action="idClaim" data-actor="${x.actorId}" data-user="${u}" ${off}>It's ${esc(userName(u))}'s</button>`).join('') : ''}<button type="button" class="ros-mini" data-action="idDo" data-op="dismiss" data-id="${esc(x.id)}" ${off}>Dismiss</button></div></div>`; }).join('');

  const alternates = o.scopes.flatMap((s) => s.members.flatMap((m) => m.active.filter((a) => a.role === 'alternate').map((a) => `<div class="ros-row"><div class="top"><span class="nm">${esc(nameOf(a.actorId))}</span><span class="where">${esc(userName(m.userId))} · ${esc(s.name)}</span><button type="button" class="ros-mini bad" data-action="idDo" data-op="retire" data-actor="${a.actorId}" data-user="${m.userId}" data-scope="${esc(s.id)}" ${off}>Retire</button></div></div>`)));

  const scope = o.scopes.find((s) => s.id === f.loanScope) ?? o.scopes[0], inCrew = scope ? scope.members.flatMap((m) => m.active.map((a) => ({ actorId: a.actorId, home: m.userId }))).filter((c) => o.claims[c.actorId]?.userId === c.home) : [];
  const loanActor = inCrew.some((c) => c.actorId === f.loanActor) ? f.loanActor : '', takers = loanActor ? scope.members.map((m) => m.userId).filter((u) => u !== o.claims[loanActor].userId && game.actors.get(loanActor)?.testUserPermission(game.users.get(u), 'OWNER')) : [];
  const loans = `${o.delegations.map((d) => `<div class="ros-row stash"><div class="top"><span class="nm">${esc(nameOf(d.actorId))} → ${esc(userName(d.userId))}</span><span class="where stash">until ${esc(d.until)}</span><button type="button" class="ros-mini bad" data-action="idDo" data-op="revoke" data-id="${d.id}" ${off}>End</button></div><span class="over note">${esc(o.scopes.find((s) => s.id === d.scope)?.name ?? 'A crew that is gone')} · retail${d.actions.includes('request') ? ', asking a Fixer' : ''}${d.actions.includes('fulfil') ? ', working as a Fixer' : ''}${d.note ? ` · ${esc(d.note)}` : ''}</span></div>`).join('')}
    <div class="rcm-form">${o.scopes.length > 1 ? `<label>Crew<select data-f="loanScope">${o.scopes.map((s) => opt(s.id, s.name, scope?.id)).join('')}</select></label>` : ''}
      <label>Character<select data-f="loanActor"><option value="">Choose…</option>${inCrew.map((c) => opt(c.actorId, `${nameOf(c.actorId)} (${userName(c.home)})`, loanActor)).join('')}</select></label>
      <label>To<select data-f="loanUser" ${takers.length ? '' : 'disabled'}>${takers.length ? takers.map((u) => opt(u, userName(u), f.loanUser)).join('') : `<option value="">${loanActor ? 'Nobody else in the crew owns the sheet' : '—'}</option>`}</select></label>
      <label>Last day<input type="text" data-f="loanUntil" maxlength="10" placeholder="${esc(o.date?.iso ?? 'YYYY-MM-DD')}" value="${esc(f.loanUntil ?? '')}"></label>
      <label class="tick"><input type="checkbox" data-f="loanRequest" ${f.loanRequest ? 'checked' : ''}> May ask a Fixer</label><label class="tick"><input type="checkbox" data-f="loanFulfil" ${f.loanFulfil ? 'checked' : ''}> May work as the Fixer</label>
      <label class="wide">Reason (optional)<input type="text" data-f="loanNote" maxlength="200" value="${esc(f.loanNote ?? '')}"></label>
      <button type="button" class="ros-btn small stash" data-action="idLoan" ${off || (takers.length ? '' : 'disabled')}>Allow trading</button></div>
    <p class="ros-note">${o.date ? `Campaign date: ${esc(o.date.iso)}. The loan ends by itself after its last day, when you end it, or when the player loses owner access.` : 'No campaign calendar can be read (Crew Tools or Simple Calendar), so loans are on hold and none can be made.'} Owner access alone never lets anyone trade; retail is always included. The character's own player keeps trading as before.</p>`;

  const marks = `${Object.entries(o.marks).map(([id, m]) => `<div class="ros-row"><div class="top"><span class="nm">${esc(nameOf(id))}</span><span class="where">${KIND[m.kind]}</span><button type="button" class="ros-mini" data-action="idDo" data-op="unmark" data-actor="${id}" ${off}>Remove</button></div>${m.note ? `<span class="over note">${esc(m.note)}</span>` : ''}</div>`).join('')}
    <div class="rcm-form"><label>Sheet<select data-f="markActor"><option value="">Choose…</option>${all.map((a) => opt(a.id, a.name, f.markActor)).join('')}</select></label>
      <label>As<select data-f="markKind">${Object.entries({ borrowed: 'On loan: nobody can claim it', blocked: 'Blocked: nobody trades with it for now', storage: 'Storage: never a trading character' }).map(([k, t]) => opt(k, t, f.markKind)).join('')}</select></label>
      <label class="wide">Reason (optional)<input type="text" data-f="markNote" maxlength="200" value="${esc(f.markNote ?? '')}"></label>
      <button type="button" class="ros-btn small set" data-action="idMark" ${off}>Mark</button></div>
    <p class="ros-note">Mark a sheet that belongs to nobody yet <b>before</b> you lend it to one player. Foundry can't tell such a loan from that player's own unused character.</p>`;

  const homes = () => `${Object.entries(o.claims).sort(([a], [b]) => nameOf(a).localeCompare(nameOf(b))).map(([id, c]) => `<div class="ros-row"><div class="top"><span class="nm">${esc(nameOf(id))}</span><span class="where on">${esc(userName(c.userId))}</span><button type="button" class="ros-mini bad" data-action="idRelease" data-actor="${id}" ${off}>Release</button></div></div>`).join('') || '<p class="ros-empty">None yet.</p>'}
    <div class="rcm-form"><label>Sheet<select data-f="homeActor"><option value="">Choose…</option>${all.map((a) => opt(a.id, a.name, f.homeActor)).join('')}</select></label>
      <label>Is the character of<select data-f="homeUser"><option value="">Choose…</option>${who.map((u) => opt(u.id, u.name, f.homeUser)).join('')}</select></label>
      <button type="button" class="ros-btn small set" data-action="idHome" ${off}>Set</button></div>`;

  return `${o.exceptions.length ? `<h3 class="ros-hd yellow">Needs a look · ${o.exceptions.length}</h3>${look}` : ''}
    <h3 class="ros-hd amber">Loans · ${o.delegations.length}</h3>${loans}
    <h3 class="ros-hd cyan">Marks · ${Object.keys(o.marks).length}</h3>${marks}
    ${fold('alts', 'Alternates', alternates.length, () => alternates.join('') || '<p class="ros-empty">None. Players add their own under Manage characters.</p>')}
    ${fold('homes', 'Whose character', Object.keys(o.claims).length, homes)}
    ${fold('log', 'Recent changes', o.log.length, () => o.log.slice(0, 40).map((e) => `<div class="ros-row"><small>${esc(e.at ? new Date(e.at).toLocaleString() : '')}</small><span class="over note">${esc(e.text)}</span></div>`).join(''))}`;
}

const sure = (title, text) => DialogV2.confirm({ window: { title }, classes: ['ros'], rejectClose: false, content: `<div class="ros-root ros-pad"><p>${text}</p></div>` });
/** Do it; when the character belongs to someone else, ask first and take it from them only on a yes. Returns the line to show. */
async function withDisplace(req, done) {
  let r = await gmDo(req);
  if (r.code === 'claimed') {
    if (!(await sure('Take this character over?', `${esc(nameOf(req.actorId))} is ${esc(userName(r.home))}'s character. If you go on, ${esc(userName(r.home))} can no longer trade with it in any crew, and open orders placed with it are held.`))) return 'Nothing was changed.';
    r = await gmDo({ ...req, displace: true });
  }
  return r.ok ? done : `Not changed. ${r.text}`;
}
/** Run one button of the page. Returns the status line, or null when only a fold was opened. */
export async function charactersAction(action, d, f) {
  if (action === 'idRepair') { await repair(); return 'Repaired from the last good copy.'; }
  if (action === 'idClaim') return withDisplace({ op: 'claim', actorId: d.actor, userId: d.user }, `${nameOf(d.actor)} is ${userName(d.user)}'s character.`);
  if (action === 'idHome') { if (!f.homeActor || !f.homeUser) return 'Choose a sheet and a player.'; return withDisplace({ op: 'claim', actorId: f.homeActor, userId: f.homeUser }, `${nameOf(f.homeActor)} is ${userName(f.homeUser)}'s character.`); }
  if (action === 'idRelease') { if (!(await sure('Release this character?', `${esc(nameOf(d.actor))} stops being anyone's character: it leaves every crew, loans of it end, and another player who owns the sheet alone could take it. The sheet itself is untouched.`))) return 'Nothing was changed.'; const r = await gmDo({ op: 'release', actorId: d.actor }); return r.ok ? `${nameOf(d.actor)} released.` : `Not changed. ${r.text}`; }
  if (action === 'idMark') { if (!f.markActor) return 'Choose a sheet.'; const r = await gmDo({ op: 'mark', actorId: f.markActor, kind: f.markKind || 'borrowed', note: f.markNote }); if (r.ok) { f.markActor = ''; f.markNote = ''; } return r.ok ? 'Marked.' : `Not changed. ${r.text}`; }
  if (action === 'idLoan') { const r = await gmDo({ op: 'delegate', actorId: f.loanActor, scopeId: f.loanScope, userId: f.loanUser, until: f.loanUntil, note: f.loanNote, actions: [f.loanRequest && 'request', f.loanFulfil && 'fulfil'].filter(Boolean) }); if (r.ok) Object.assign(f, { loanActor: '', loanUser: '', loanUntil: '', loanNote: '', loanRequest: false, loanFulfil: false }); return r.ok ? 'Allowed.' : `Not changed. ${r.text}`; }
  if (action === 'idDo') { const r = await gmDo({ op: d.op, id: d.id, actorId: d.actor, userId: d.user, scopeId: d.scope }); return r.ok ? { dismiss: 'Dismissed.', revoke: 'Loan ended.', unmark: 'Mark removed.', retire: 'Retired.' }[d.op] : `Not changed. ${r.text}`; }
  return null;
}
