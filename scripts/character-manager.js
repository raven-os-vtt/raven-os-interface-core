/**
 * RAVEN//OS — Interface Core · Manage characters (players). Their own characters only: which one is primary in each crew,
 * which others they also play, and which one they are using now. Requests go to the identity service; no GM approval.
 */
import { mine, request, cancelRequest, pendingRequest, lastResult, activeCharacter, setActive, charactersOf, setManager } from './identity.js';
import { WHY } from './identity-core.js';
import { openCrewEditor } from './crew-editor.js';

const { ApplicationV2 } = foundry.applications.api;
const esc = (t) => foundry.utils.escapeHTML(String(t ?? ''));
const nameOf = (id) => game.actors.get(id)?.name ?? 'Deleted character';
const ACTION = { retail: 'buying retail', request: 'asking a Fixer', fulfil: 'working as a Fixer' };
let open = null;

export function openCharacterManager() { open ??= new CharacterManager(); open.render({ force: true }); return open; }
setManager(openCharacterManager);

export class CharacterManager extends ApplicationV2 {
  static DEFAULT_OPTIONS = {
    id: 'raven-os-characters', classes: ['ros', 'ros-characters'], tag: 'div',
    window: { title: 'RAVEN//OS characters', icon: 'fa-solid fa-id-badge', resizable: true },
    position: { width: 520, height: 520 },
    actions: { add: CharacterManager.#add, sure: CharacterManager.#sure, never: CharacterManager.#never, primary: CharacterManager.#primary, retire: CharacterManager.#retire, use: CharacterManager.#use, fold: CharacterManager.#fold, back: CharacterManager.#back, crews: CharacterManager.#crews },
  };
  status = ''; busy = false; asking = null; folds = new Set(); #sent = null; #hooks = [];

  constructor(...a) { super(...a); if (open && open !== this) open.close({ animate: false }); open = this; }
  _onFirstRender() { const again = () => this.rendered && this.render(); for (const h of ['raven-os.identityChanged', 'raven-os.crewsChanged', 'raven-os.identityUi', 'userConnected']) this.#hooks.push([h, Hooks.on(h, again)]); }
  _onClose() { for (const [h, id] of this.#hooks) Hooks.off(h, id); this.#hooks = []; if (open === this) open = null; }

  /** What came of the last request from this window. */
  #outcome() {
    const r = lastResult(); if (!this.#sent || r?.id !== this.#sent.id) return;
    const n = nameOf(r.actorId), s = this.#sent.scopeName; this.#sent = null;
    this.status = r.ok ? { add: `${n} added to ${s}.`, primary: `${n} is now your primary in ${s}.`, retire: `${n} retired from ${s}. The character itself is untouched.` }[r.op] ?? 'Done.' : `Not changed. ${WHY[r.code] ?? ''}`;
  }

  async _renderHTML() {
    this.#outcome();
    if (game.user.isGM) return `<div class="ros-root rcw-root"><div class="ros-pad"><p class="ros-note">This window is for players. A GM sets primaries, loans and blocks in the crew editor.</p><button type="button" class="ros-btn set" data-action="crews">Open the crew editor</button></div></div>`;
    const m = mine(), online = game.users.some((u) => u.active && u.isGM), wait = pendingRequest(), now = activeCharacter(), usable = charactersOf();
    const off = this.busy || wait ? 'disabled' : '', inUse = usable.some((c) => c.actorId === now) ? now : usable[0]?.actorId;
    const use = (id) => (usable.length < 2 || !usable.some((c) => c.actorId === id) ? '' : id === inUse ? '<span class="where on">In use</span>' : `<button type="button" class="ros-mini cyan" data-action="use" data-id="${id}">Use now</button>`);
    let html = '';
    if (m.status.state !== 'ready') html += `<div class="ros-banner"><span>${esc(m.status.text)}</span></div>`;
    if (wait) html += `<div class="ros-banner"><span>${online ? 'Being checked' : 'Waiting for a GM to connect'}: ${esc({ add: 'add', primary: 'make primary', retire: 'retire' }[wait.op])} ${esc(nameOf(wait.actorId))}. Nothing has changed yet.</span> <button type="button" class="ros-mini" data-action="back">Take back</button></div>`;
    for (const s of m.scopes) {
      const rows = s.active.map((a) => `<div class="ros-row rcm-row"><div class="top"><span class="nm">${esc(nameOf(a.actorId))}</span><span class="ros-chip${a.role === 'primary' ? ' on' : ''}">${a.role === 'primary' ? 'Primary' : 'Alternate'}</span></div>
          ${a.ok.ok ? '' : `<span class="over">${esc(WHY[a.ok.code] ?? '')} Until then nothing can be ordered with it.</span>`}
          <div class="rcm-acts">${a.ok.ok ? use(a.actorId) : ''}${a.role === 'primary' || !a.ok.ok ? '' : `<button type="button" class="ros-mini" data-action="primary" data-id="${a.actorId}" data-scope="${esc(s.id)}" ${off}>Make primary</button>`}<button type="button" class="ros-mini bad" data-action="retire" data-id="${a.actorId}" data-scope="${esc(s.id)}" ${off}>Retire</button></div></div>`).join('');
      const can = s.others.filter((o) => !o.code), cannot = s.others.filter((o) => o.code), key = `add:${s.id}`, unfolded = this.folds.has(key) || !s.active.length;
      const other = can.map((o) => { const ask = this.asking?.id === o.actorId && this.asking.scope === s.id;
        return `<div class="ros-row rcm-row"><div class="top"><span class="nm">${esc(nameOf(o.actorId))}</span>${ask ? '' : `<button type="button" class="ros-mini cyan" data-action="add" data-id="${o.actorId}" data-scope="${esc(s.id)}" data-confirm="${o.confirm}" ${off}>${o.retired ? 'Add again' : 'Add'}</button>`}</div>
          ${ask ? `<span class="over note">Is this your own character, not a sheet somebody lent you? From then on it counts as yours, in every crew, until a GM changes that.</span><div class="rcm-acts"><button type="button" class="ros-btn small rcm-yes" data-action="sure" ${off}>This is my character</button><button type="button" class="ros-mini" data-action="never">No</button></div>` : ''}</div>`; }).join('')
        + cannot.map((o) => `<div class="ros-row ghost rcm-row"><div class="top"><span class="nm">${esc(nameOf(o.actorId))}</span></div><span class="over note">${esc(WHY[o.code] ?? '')}</span></div>`).join('');
      html += `<h3 class="ros-hd cyan">${esc(s.name)}</h3>${s.choose ? '<p class="ros-note">Choose which character you play in this crew.</p>' : ''}${rows || (s.choose ? '' : '<p class="ros-empty">No character of yours is in this crew yet.</p>')}`
        + (s.others.length ? `<button type="button" class="ros-fold" data-action="fold" data-key="${esc(key)}" aria-expanded="${unfolded}"><span>${unfolded ? '▾' : '▸'}</span> ${s.active.length ? 'Other sheets you have' : 'Your sheets'} <small>${s.others.length}</small></button>${unfolded ? other : ''}` : '');
    }
    if (m.status.state === 'ready' && !m.scopes.length) {
      const p = m.personal;
      html += `<h3 class="ros-hd cyan">No crew</h3><p class="ros-note">${p?.actorId ? (p.ok.ok ? `You're not in a crew, so you buy retail as <b>${esc(nameOf(p.actorId))}</b>. Your GM can add you to a crew.` : `You're set up as ${esc(nameOf(p.actorId))}. ${esc(WHY[p.ok.code] ?? '')}`)
        : 'You\'re not in a crew and no character is set up as yours yet. That happens by itself once your GM has assigned you a character that is only yours.'}</p>`;
    }
    if (m.loans.length) html += `<h3 class="ros-hd amber">On loan to you</h3>${m.loans.map((l) => `<div class="ros-row stash rcm-row"><div class="top"><span class="nm">${esc(nameOf(l.actorId))}</span><span class="where stash">until ${esc(l.until)}</span></div><span class="over note">${esc(l.scopeName)} · ${esc(l.actions.map((a) => ACTION[a]).join(', '))}${l.ok.ok ? '' : `. ${esc(WHY[l.ok.code] ?? '')}`}</span><div class="rcm-acts">${l.ok.ok ? use(l.actorId) : ''}</div></div>`).join('')}`;
    return `<div class="ros-root rcw-root"><div class="rcm-body ros-scroll ros-pad">${html}
      <p class="ros-note">Retiring takes a character out of a crew. It never deletes or changes the character. Your primary is used first; alternates stay available.</p></div>
      <footer class="ros-bottom"><span class="ros-status" role="status">${esc(this.status)}</span></footer></div>`;
  }
  _replaceHTML(result, content) { const top = content.querySelector('.rcm-body')?.scrollTop ?? 0; content.innerHTML = result; const b = content.querySelector('.rcm-body'); if (b) b.scrollTop = top; }

  async #send(req) {
    if (this.busy) return; this.busy = true; this.asking = null; this.status = '';
    const scopeName = mine().scopes.find((s) => s.id === req.scopeId)?.name ?? 'the crew', id = foundry.utils.randomID();
    this.#sent = { id, scopeName };
    try { await request({ ...req, retryId: id }); } catch (e) { this.#sent = null; this.status = e.message; } finally { this.busy = false; this.render(); }
  }
  static #add(_ev, el) { const { id, scope } = el.dataset; if (el.dataset.confirm === 'true') { this.asking = { id, scope }; return this.render(); } return this.#send({ op: 'add', actorId: id, scopeId: scope }); }
  static #sure() { const a = this.asking; if (a) return this.#send({ op: 'add', actorId: a.id, scopeId: a.scope, confirm: true }); }
  static #never() { this.asking = null; this.status = 'Nothing was changed.'; this.render(); }
  static #primary(_ev, el) { return this.#send({ op: 'primary', actorId: el.dataset.id, scopeId: el.dataset.scope }); }
  static #retire(_ev, el) { return this.#send({ op: 'retire', actorId: el.dataset.id, scopeId: el.dataset.scope }); }
  static async #use(_ev, el) { await setActive(el.dataset.id); this.status = `Using ${nameOf(el.dataset.id)} from now on. Orders you already placed stay with the character that placed them.`; this.render(); }
  static #fold(_ev, el) { const k = el.dataset.key; if (!this.folds.delete(k)) this.folds.add(k); this.render(); }
  static async #back() { await cancelRequest(); this.#sent = null; this.status = 'Taken back. Nothing was changed.'; this.render(); }
  static #crews() { openCrewEditor(); this.close(); }
}
