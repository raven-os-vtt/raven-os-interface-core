/**
 * RAVEN//OS — Interface Core · crew editor (GM). Crews, their players and which character each player plays in
 * each crew, without console commands. It shows the registry as it is; edits are a draft until "Save crew".
 */
import { cleanCrew, resolveMember, PROBLEM } from './crews-core.js';
import { list, save, remove, mirror, backups, restore } from './crews.js';
import { context, primaryIn, status as identityStatus, overview } from './identity.js';
import { charactersPage, charactersAction, waitingCount } from './crew-characters.js';

const ID = 'raven-os-interface-core';
const { ApplicationV2, DialogV2 } = foundry.applications.api;
const esc = (t) => foundry.utils.escapeHTML(String(t ?? ''));
const HOW = { paired: 'chosen', home: 'their own character', assigned: 'their assigned character', only: 'their only character' };
let open = null;

export function openCrewEditor(page = null) {
  if (!game.user.isGM) { ui.notifications.warn('Only a GM can edit crews.'); return null; }
  open ??= new CrewEditor();
  if (page === 'characters') open.sel = 'characters';
  open.render({ force: true });
  return open;
}

export class CrewEditor extends ApplicationV2 {
  static DEFAULT_OPTIONS = {
    id: 'raven-os-crews', classes: ['ros', 'ros-crews'], tag: 'div',
    window: { title: 'RAVEN//OS crews', icon: 'fa-solid fa-people-group', resizable: true },
    position: { width: 780, height: 580 },
    actions: { pick: CrewEditor.#pick, add: CrewEditor.#add, saveCrew: CrewEditor.#save, deleteCrew: CrewEditor.#delete, revert: CrewEditor.#revert, points: CrewEditor.#points, restore: CrewEditor.#restore,
      characters: CrewEditor.#characters, idFold: CrewEditor.#idFold, ...Object.fromEntries(['idRepair', 'idClaim', 'idHome', 'idRelease', 'idMark', 'idLoan', 'idDo'].map((a) => [a, CrewEditor.#identity])) },
  };

  sel = null; draft = null; dirty = false; status = ''; busy = false; showPoints = false;
  #hook = null;
  /** The Characters page: what is typed there, and which lists are open. */
  idForm = {}; idFolds = new Set();

  constructor(...a) { super(...a); if (open && open !== this) open.close({ animate: false }); open = this; }
  _onFirstRender() { this.#hook = Hooks.on('raven-os.crewsChanged', () => { if (!this.dirty) this.draft = null; if (this.rendered) this.render(); }); }
  _onClose() { if (this.#hook !== null) Hooks.off('raven-os.crewsChanged', this.#hook); this.#hook = null; if (open === this) open = null; }

  #players() { return game.users.filter((u) => !u.isGM).sort((a, b) => a.name.localeCompare(b.name)); }
  #charactersOf(user) {
    return game.actors.filter((a) => a.type === 'character' && a.testUserPermission(user, 'OWNER'))
      .sort((a, b) => (b.id === user.character?.id) - (a.id === user.character?.id) || a.name.localeCompare(b.name));
  }
  #load(crews) {
    if (this.sel === 'characters') return;
    if (this.sel !== 'new' && !crews.some((c) => c.id === this.sel)) this.sel = crews[0]?.id ?? 'new';
    if (this.draft) return;
    const c = crews.find((x) => x.id === this.sel);
    this.draft = { name: c?.name ?? '', rows: Object.fromEntries((c?.members ?? []).map((m) => [m.userId, { on: true, actorId: m.actorId ?? '', was: m.actorId ?? '' }])) };
    this.dirty = false;
  }
  /** What the draft would mean for one player, by the same rules every module uses. */
  #preview(userId, crews) {
    // Nothing chosen for this player, here or before: the identity service says what "Automatic" comes to.
    if (!this.draft.rows[userId]?.actorId && identityStatus().state === 'ready') {
      const all = Object.fromEntries(crews.map((c) => [c.id, { name: c.name, userIds: c.userIds }])), id = this.sel === 'new' ? 'draft' : this.sel;
      all[id] = { name: this.draft.name, userIds: Object.keys(this.draft.rows).filter((u) => this.draft.rows[u].on) };
      const p = primaryIn(id, userId, context(all));
      if (p?.actorId && p.how === 'default') return { actorId: p.actorId, how: 'home', problem: null };
      if (p?.choose) return { actorId: null, how: null, problem: 'choose' };
      if (p?.record && !p.actorId) return { actorId: null, how: null, problem: 'retired' };
    }
    const rows = this.draft.rows, on = Object.keys(rows).filter((u) => rows[u].on);
    const mine = cleanCrew({ name: this.draft.name, userIds: on, actors: Object.fromEntries(on.filter((u) => rows[u].actorId).map((u) => [u, rows[u].actorId])) });
    const others = crews.filter((c) => c.id !== this.sel && c.userIds.includes(userId)).length;
    return resolveMember(mine, userId, {
      exists: (id) => !!game.actors.get(id),
      owns: (u, id) => !!game.actors.get(id)?.testUserPermission(game.users.get(u), 'OWNER'),
      assigned: (u) => game.users.get(u)?.character?.id ?? null,
      owned: (u) => game.actors.filter((a) => a.type === 'character' && a.ownership?.[u] === CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER).map((a) => a.id),
      crewCount: () => others + 1,
    });
  }

  /** The left column: the crews, the Characters page, restore points. */
  #side(crews) {
    const left = crews.map((c) => {
      const bad = c.members.filter((m) => m.problem).length;
      return `<button type="button" class="ros-row${c.id === this.sel ? ' sel' : ''}" data-action="pick" data-id="${c.id}" aria-pressed="${c.id === this.sel}">
        <span class="top"><span class="nm">${esc(c.name)}</span><span class="where${bad ? '' : ' on'}">${c.members.length} player${c.members.length === 1 ? '' : 's'}</span></span>
        ${bad ? `<span class="over">${bad} need${bad === 1 ? 's' : ''} a character</span>` : ''}</button>`;
    }).join('') || '<p class="ros-empty">No crews yet.</p>';

    const pts = backups();
    const points = this.showPoints ? (pts.map((b) => `<div class="ros-row"><div class="top"><span class="nm">${esc(new Date(b.at).toLocaleString())}</span>
        <button type="button" class="ros-mini cyan" data-action="restore" data-index="${b.index}" ${this.busy ? 'disabled' : ''}>Restore</button></div>
        <small>${esc(b.why)} · ${b.crews} crew${b.crews === 1 ? '' : 's'}${b.names.length ? `: ${esc(b.names.join(', '))}` : ''}</small></div>`).join('') || '<p class="ros-note">None yet. One is saved whenever crews are changed from outside this window.</p>') : '';
    const look = waitingCount();
    return `<div class="rcw-left ros-scroll">
          <h3 class="ros-hd">Crews</h3>
          ${left}
          <button type="button" class="ros-btn dashed small" data-action="add" ${this.busy ? 'disabled' : ''}>+ New crew</button>
          <h3 class="ros-hd cyan">Characters</h3>
          <button type="button" class="ros-row${this.sel === 'characters' ? ' sel' : ''}" data-action="characters" aria-pressed="${this.sel === 'characters'}"><span class="top"><span class="nm">Loans, marks and owners</span></span>${look ? `<span class="over">${look} need${look === 1 ? 's' : ''} a look</span>` : ''}</button>
          <p class="ros-note">${mirror() ? 'The HQ Extension is on: its crew lists show the same crews and stay in step.' : 'Every RAVEN//OS module reads these crews.'}</p>
          <button type="button" class="ros-fold" data-action="points" aria-expanded="${this.showPoints}"><span>${this.showPoints ? '▾' : '▸'}</span> Restore points <small>${pts.length}</small></button>
          ${points}
        </div>`;
  }
  /** The Characters page. Everything on it acts at once. */
  #page(crews) {
    return `<div class="ros-root rcw-root"><div class="rcw-cols">${this.#side(crews)}
      <div class="rcw-right rcm-page ros-scroll">${charactersPage(this.idForm, { busy: this.busy, folds: this.idFolds })}</div></div>
      <footer class="ros-bottom"><span class="ros-status" role="status">${esc(this.status)}</span></footer></div>`;
  }

  async _renderHTML() {
    const crews = list();
    this.#load(crews);
    if (this.sel === 'characters') return this.#page(crews);
    const isNew = this.sel === 'new';
    const also = new Map(isNew || identityStatus().state !== 'ready' ? [] : (overview().scopes.find((x) => x.id === this.sel)?.members ?? []).map((m) => [m.userId, m.active.filter((a) => a.role === 'alternate').map((a) => game.actors.get(a.actorId)?.name ?? 'a deleted character')]));

    const rows = this.#players().map((u) => {
      const r = this.draft.rows[u.id] ?? { on: false, actorId: '' };
      const chars = this.#charactersOf(u);
      let options = `<option value="">Automatic</option>` + chars.map((a) => `<option value="${a.id}"${a.id === r.actorId ? ' selected' : ''}>${esc(a.name)}${a.id === u.character?.id ? ' · assigned' : ''}</option>`).join('');
      if (r.actorId && !chars.some((a) => a.id === r.actorId)) options += `<option value="${esc(r.actorId)}" selected>${game.actors.get(r.actorId) ? `${esc(game.actors.get(r.actorId).name)} (not theirs)` : 'Deleted character'}</option>`;
      let note = '';
      if (r.on) {
        const p = this.#preview(u.id, crews);
        note = p.actorId ? `<span class="over note ok">Plays ${esc(game.actors.get(p.actorId)?.name)} in this crew (${HOW[p.how]}).</span>`
          : `<span class="over">${esc(PROBLEM[p.problem] ?? 'No character.')} Until that is settled, none of this player's characters counts as in this crew.</span>`;
        if (also.get(u.id)?.length) note += `<span class="over note">Also plays ${esc(also.get(u.id).join(', '))} here.</span>`;
      }
      return `<div class="ros-row rcw-player${r.on ? ' on' : ''}"><div class="top">
          <label class="nm"><input type="checkbox" data-user="${u.id}" ${r.on ? 'checked' : ''} ${this.busy ? 'disabled' : ''}> ${esc(u.name)}</label>
          <select data-user="${u.id}" aria-label="Character ${esc(u.name)} plays in this crew" ${r.on && !this.busy ? '' : 'disabled'}>${options}</select>
        </div>${note}</div>`;
    }).join('') || '<p class="ros-empty">This world has no players yet.</p>';

    const count = Object.values(this.draft.rows).filter((r) => r.on).length;
    const status = this.status || (this.dirty ? 'Unsaved changes.' : '');

    return `<div class="ros-root rcw-root">
      <div class="rcw-cols">
        ${this.#side(crews)}
        <div class="rcw-right ros-scroll">
          <h3 class="ros-hd cyan">${isNew ? 'New crew' : 'Crew'}</h3>
          <label class="rcw-name">Name <input type="text" name="crewName" maxlength="60" value="${esc(this.draft.name)}" placeholder="e.g. Unlucky 1's" ${this.busy ? 'disabled' : ''}></label>
          <h3 class="ros-hd cyan">Players and their characters · ${count}</h3>
          <p class="ros-note">Tick who is in the crew. "Automatic" is fine for a player with one crew and an assigned character. Choose the character when a player is in more than one crew. Players can change their own primary and add alternates themselves.</p>
          ${rows}
        </div>
      </div>
      <footer class="ros-bottom">
        <button type="button" class="ros-btn gear small" data-action="saveCrew" ${this.busy || !this.dirty ? 'disabled' : ''}>${isNew ? 'Create crew' : 'Save crew'}</button>
        ${this.dirty ? `<button type="button" class="ros-btn small" data-action="revert" ${this.busy ? 'disabled' : ''}>Undo changes</button>` : ''}
        ${isNew ? '' : `<button type="button" class="ros-btn danger small" data-action="deleteCrew" ${this.busy ? 'disabled' : ''}>Delete crew</button>`}
        <span class="ros-status" role="status">${esc(status)}</span>
      </footer>
    </div>`;
  }

  _replaceHTML(result, content) {
    const keep = content.querySelector('.rcw-right')?.scrollTop ?? 0;
    content.innerHTML = result;
    const right = content.querySelector('.rcw-right'); if (right) right.scrollTop = keep;
    for (const el of content.querySelectorAll('.rcm-page [data-f]')) el.addEventListener(el.type === 'text' ? 'input' : 'change', () => {
      this.idForm[el.dataset.f] = el.type === 'checkbox' ? el.checked : el.value;
      if (['loanScope', 'loanActor'].includes(el.dataset.f)) { if (el.dataset.f === 'loanScope') this.idForm.loanActor = ''; this.idForm.loanUser = ''; this.render(); }
    });
    const name = content.querySelector('input[name="crewName"]');
    name?.addEventListener('input', () => { this.draft.name = name.value; if (!this.dirty) { this.dirty = true; this.status = ''; this.render(); } });
    for (const box of content.querySelectorAll('.rcw-player input[type="checkbox"]')) box.addEventListener('change', () => {
      const r = (this.draft.rows[box.dataset.user] ??= { on: false, actorId: '' }); r.on = box.checked; this.#touch();
    });
    for (const pick of content.querySelectorAll('.rcw-player select')) pick.addEventListener('change', () => {
      const r = (this.draft.rows[pick.dataset.user] ??= { on: true, actorId: '' }); r.actorId = pick.value; this.#touch();
    });
    if (this._refocus) { const n = content.querySelector('input[name="crewName"]'); if (n) { n.focus(); n.setSelectionRange(n.value.length, n.value.length); } this._refocus = false; }
  }
  render(...a) { this._refocus = this.element?.querySelector('input[name="crewName"]') === document.activeElement; return super.render(...a); }
  #touch() { this.dirty = true; this.status = ''; this.render(); }

  async #leave() {
    if (!this.dirty) return true;
    return !!(await DialogV2.confirm({ window: { title: 'Discard changes?' }, classes: ['ros'], rejectClose: false, content: `<div class="ros-root ros-pad"><p>Your changes to ${esc(this.draft?.name || 'this crew')} have not been saved.</p></div>` }));
  }
  static async #pick(_ev, el) { if (el.dataset.id === this.sel || !(await this.#leave())) return; this.sel = el.dataset.id; this.draft = null; this.status = ''; this.render(); }
  static async #add() { if (this.sel === 'new' || !(await this.#leave())) return; this.sel = 'new'; this.draft = null; this.status = ''; this.render(); }
  static #revert() { this.draft = null; this.status = 'Changes undone.'; this.render(); }
  static #points() { this.showPoints = !this.showPoints; this.render(); }

  static async #characters() { if (this.sel === 'characters' || !(await this.#leave())) return; this.sel = 'characters'; this.draft = null; this.dirty = false; this.status = ''; this.render(); }
  static #idFold(_ev, el) { const k = el.dataset.key; if (!this.idFolds.delete(k)) this.idFolds.add(k); this.render(); }
  static async #identity(_ev, el) {
    if (this.busy) return;
    // What the page shows as chosen is what is meant, also where nothing was touched (a list with one entry).
    for (const x of this.element.querySelectorAll('.rcm-page [data-f]')) this.idForm[x.dataset.f] = x.type === 'checkbox' ? x.checked : x.value;
    const form = this.idForm; if (!form.loanScope) form.loanScope = overview().scopes?.[0]?.id;
    this.busy = true;
    try { this.status = (await charactersAction(el.dataset.action, { ...el.dataset }, form)) ?? ''; } catch (e) { this.status = e.message; } finally { this.busy = false; this.render(); }
  }

  static async #save() {
    if (this.busy) return;
    // A character the GM did not touch is saved as it is now: the player may have switched it while this window was open.
    const current = new Map((list().find((c) => c.id === this.sel)?.members ?? []).map((m) => [m.userId, m.actorId]));
    const members = Object.entries(this.draft.rows).filter(([, r]) => r.on).map(([userId, r]) => ({ userId, actorId: (r.was === r.actorId && current.has(userId) ? current.get(userId) : r.actorId) || null }));
    this.busy = true;
    try {
      const displace = []; let id;
      for (;;) {
        try { id = await save({ id: this.sel === 'new' ? null : this.sel, name: this.draft.name, members, displace }); break; } catch (e) {
          if (e.code !== 'claimed') throw e;
          const ok = await DialogV2.confirm({ window: { title: 'Take this character over?' }, classes: ['ros'], rejectClose: false,
            content: `<div class="ros-root ros-pad"><p>${esc(game.actors.get(e.actorId)?.name)} is ${esc(game.users.get(e.home)?.name)}'s character. If you go on, it becomes ${esc(game.users.get(e.userId)?.name)}'s: ${esc(game.users.get(e.home)?.name)} can no longer trade with it in any crew, and open orders placed with it are held.</p></div>` });
          if (!ok) { this.status = 'Not saved. Nothing was changed.'; return; }
          displace.push(e.actorId);
        }
      }
      const name = this.draft.name.trim();
      this.sel = id; this.draft = null; this.dirty = false;
      const left = list().find((c) => c.id === id)?.members.filter((m) => m.problem).length ?? 0;
      this.status = `${name} saved${left ? `. ${left} player${left === 1 ? '' : 's'} still need${left === 1 ? 's' : ''} a character.` : '.'}`;
    } catch (e) { this.status = e.message; } finally { this.busy = false; this.render(); }
  }
  static async #delete() {
    const c = list().find((x) => x.id === this.sel);
    if (!c || this.busy) return;
    const ok = await DialogV2.confirm({ window: { title: `Delete ${c.name}?` }, classes: ['ros'], rejectClose: false,
      content: `<div class="ros-root ros-pad"><p>${esc(c.name)} and its character choices are removed for every RAVEN//OS module${mirror() ? ', and from the HQ Extension' : ''}. Characters and players are not touched.</p></div>` });
    if (!ok) return;
    this.busy = true;
    try { await remove(c.id); this.sel = null; this.draft = null; this.dirty = false; this.status = `${c.name} deleted.`; }
    catch (e) { this.status = e.message; } finally { this.busy = false; this.render(); }
  }
  static async #restore(_ev, el) {
    const b = backups().find((x) => x.index === Number(el.dataset.index));
    if (!b || this.busy) return;
    const ok = await DialogV2.confirm({ window: { title: 'Restore crews?' }, classes: ['ros'], rejectClose: false,
      content: `<div class="ros-root ros-pad"><p>All crews go back to how they were on ${esc(new Date(b.at).toLocaleString())} (${b.crews} crew${b.crews === 1 ? '' : 's'}). Today's crews are saved as a new restore point first. Whose character is whose, loans and blocks stay as they are now.</p></div>` });
    if (!ok) return;
    this.busy = true;
    try { await restore(b.index); this.draft = null; this.dirty = false; this.sel = null; this.status = 'Crews restored.'; }
    catch (e) { this.status = e.message; } finally { this.busy = false; this.render(); }
  }
}
