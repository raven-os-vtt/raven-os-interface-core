/**
 * console.js — the RAVEN//OS console: one window that shows what needs you and opens everything else.
 *
 * It keeps no records of its own. Every redraw asks the registered apps what is going on, so a missed message can
 * never hide unfinished work, and reading one never clears it. Each app decides what its own user may see. Acting on
 * something happens in the app that owns it: a row opens that app at the right place.
 */
import { clockOf, phaseOf, PHASE_LABEL, weatherNow, skySVG, cleanRow, arrange, countNeeds, plural } from './console-core.js';
import { builtIns, people, first, characterOf } from './console-apps.js';
import { ofUser, ofActor } from './crews.js';

const ID = 'raven-os-interface-core', KEEP = 20, SMALL = 10;
const { ApplicationV2, DialogV2 } = foundry.applications.api;
const esc = (t) => foundry.utils.escapeHTML(String(t ?? ''));
const apps = new Map();
const messages = [];
let app = null, hudBtn = null, warned = new Set();

/* ---------------- What the apps say ---------------- */
const context = () => ({ user: game.user, isGM: game.user.isGM, actor: game.user.isGM ? null : characterOf(game.user) });
/** Ask an app something. An app that fails is left out of that part; the rest of the console carries on. */
function ask(a, part, ctx, or) {
  if (typeof a[part] !== 'function') return or;
  try { return a[part](ctx) ?? or; } catch (e) {
    const key = `${a.id}.${part}`;
    if (!warned.has(key)) { warned.add(key); console.warn(`${ID} | console: ${key}`, e); }
    return or;
  }
}
const active = (ctx) => [...apps.values()].filter((a) => ask(a, 'when', ctx, typeof a.when !== 'function')).sort((a, b) => (a.order ?? 500) - (b.order ?? 500));
const rowsOf = (list, ctx) => list.flatMap((a) => ask(a, 'tasks', ctx, []).map((r) => cleanRow(a.id, r)).filter(Boolean));

function register(def) {
  if (!def?.id || !def.label) throw new Error('A console app needs an id and a label.');
  apps.set(String(def.id), { ...def, id: String(def.id) });
  refresh();
  return () => { apps.delete(String(def.id)); refresh(); };
}

/* ---------------- Keeping up ---------------- */
let soon = null;
/** Something changed: look again once the burst is over. The count on the RAVEN button is kept even while the window is shut. */
export function refresh() {
  if (!game.ready) return;
  clearTimeout(soon); soon = setTimeout(() => { paintButton(); if (app?.rendered) app.render(); }, 200);
}
const refreshOpen = () => { if (app?.rendered) refresh(); };

export function openConsole() {
  app ??= new RavenConsole();
  app.fresh = !app.rendered;
  const width = Math.min(980, window.innerWidth - 40), height = Math.min(720, window.innerHeight - 40);
  app.render({ force: true, ...(app.fresh && !app.placed ? { position: { width, height } } : {}) }).then(() => { app.placed = true; app.bringToFront(); });
  return app;
}

/* ---------------- The window ---------------- */
class RavenConsole extends ApplicationV2 {
  static DEFAULT_OPTIONS = {
    id: 'raven-os-console', classes: ['ros', 'ros-console'], tag: 'div',
    window: { title: 'RAVEN//OS — Console', icon: 'fa-solid fa-crow', resizable: true },
    position: { width: 980, height: 720 },
    actions: { run: RavenConsole.#run, fold: RavenConsole.#fold, forget: RavenConsole.#forget },
  };
  fresh = true; placed = false; status = '';
  /** Buttons whose work is still going on: a second click does nothing. The rest stays usable. */
  busy = new Set();
  /** What each button on screen does, by key. Rebuilt on every redraw. */
  runs = new Map();
  /** The HTML each part shows now: a part is only replaced when it really changed, so nothing flickers or loses its scroll. */
  shown = {};

  #button(key, run, cls, inner, attrs = '') { this.runs.set(key, run); return `<button type="button" class="${cls}" data-action="run" data-run="${esc(key)}" ${attrs}>${inner}</button>`; }

  async _renderHTML() {
    this.runs.clear();
    const ctx = context(), list = active(ctx), rows = rowsOf(list, ctx), counts = countNeeds(rows), sorted = arrange(rows, ctx.actor?.id);
    return { head: this.#head(ctx, sorted), rail: this.#rail(ctx, list, counts), main: ctx.isGM ? this.#gmMain(ctx, list, sorted) : this.#playerMain(ctx, list, sorted), side: this.#side(ctx, list), foot: esc(this.status) };
  }

  _replaceHTML(parts, content) {
    let root = content.querySelector('.rcn-root');
    if (!root) {
      this.shown = {};
      content.innerHTML = `<div class="ros-root rcn-root"><header class="rcn-head" data-part="head"></header><div class="rcn-body"><nav class="rcn-rail" data-part="rail" aria-label="Apps"></nav>
        <main class="rcn-main ros-scroll" data-part="main"></main><aside class="rcn-side ros-scroll" data-part="side"></aside></div><footer class="rcn-foot" data-part="foot" role="status"></footer></div>`;
      root = content.querySelector('.rcn-root');
    }
    const focus = root.contains(document.activeElement) ? document.activeElement?.dataset?.run : null;
    for (const [part, html] of Object.entries(parts)) {
      if (this.shown[part] === html) continue;
      root.querySelector(`[data-part="${part}"]`).innerHTML = html; this.shown[part] = html;
    }
    if (focus && !root.contains(document.activeElement)) root.querySelector(`[data-run="${CSS.escape(focus)}"]`)?.focus({ preventScroll: true });
    root.classList.toggle('folded', folded());
    if (this.fresh) { this.fresh = false; root.classList.remove('boot'); void root.offsetWidth; root.classList.add('boot'); }
  }

  /** The city as it is in the campaign right now, and who you are in it. */
  #head(ctx, { needs, deals }) {
    const clock = clockOf(game.time?.worldTime), phase = phaseOf(clock?.hour), get = (m, k) => { try { return game.settings.get(m, k); } catch { return null; } };
    const weather = weatherNow({ nc: game.modules.get('simple-weather-night-city')?.active ? get('simple-weather-night-city', 'nightCityRecords') : null, crew: game.modules.get('pneuma-crewtools')?.active ? get('pneuma-crewtools', 'calendarForecast') : null }, clock);
    const box = clock ? `<div class="rcn-clock"><b>${esc(clock.date)}, ${clock.time}</b><span>${PHASE_LABEL[phase]}${weather ? `, ${esc(weather.name.toLowerCase())}` : ''}</span></div>` : '';
    const need = needs.length ? `${plural(needs.length, 'thing')} ${needs.length === 1 ? 'needs' : 'need'} you` : 'Nothing needs you right now';
    let who, sub, mark, face = '';
    if (ctx.isGM) {
      const players = people().flatMap((s) => s.members), on = players.filter((m) => m.user.active).length;
      mark = 'Game master'; who = 'Night City is yours'; sub = `${on} of ${plural(players.length, 'player')} online${deals.length ? `. ${plural(deals.length, 'open deal')}` : ''}`;
    } else {
      const a = ctx.actor, role = a?.system?.roleInfo?.activeRole, crew = a ? ofActor(a.id)[0] : ofUser(game.user.id)[0];
      mark = crew?.name ?? 'No crew'; who = a?.name ?? game.user.name; sub = a ? role || 'No role set' : 'You have no character yet. Ask your GM to assign one.';
      if (a) face = `<img class="rcn-face" src="${esc(a.img)}" alt="">`;
    }
    return `<div class="rcn-sky">${skySVG({ phase, kind: weather?.kind })}</div><div class="rcn-shade"></div><div class="rcn-id">${face}<div class="rcn-who"><div class="rcn-mark">${esc(mark)}</div><h1>${esc(who)}</h1><p>${esc(sub)}</p>
      <p class="rcn-need${needs.length ? ' on' : ''}">${need}${ctx.isGM && !needs.length ? '. The rest runs by itself.' : ''}</p></div>${box}</div>`;
  }

  #rail(ctx, list, counts) {
    const item = (a) => { const n = counts.get(a.id); return this.#button(`app:${a.id}`, this.#opener(a, () => a.open(ctx)), 'rcn-nav', `<i class="${esc(a.icon ?? 'fa-solid fa-square')}" aria-hidden="true"></i><span>${esc(a.label)}</span>${n ? `<em>${n}</em>` : ''}`, `aria-label="${esc(a.label)}${n ? `, ${n} waiting for you` : ''}" title="${esc(a.label)}"`); };
    const rail = list.filter((a) => a.rail !== false && typeof a.open === 'function');
    return `<div class="rcn-nav here" aria-current="page"><i class="fa-solid fa-house" aria-hidden="true"></i><span>Home</span></div>${rail.filter((a) => !a.bottom).map(item).join('')}<div class="rcn-gap"></div>${rail.filter((a) => a.bottom).map(item).join('')}
      <button type="button" class="rcn-nav quiet" data-action="fold" aria-label="${folded() ? 'Show names' : 'Icons only'}" title="${folded() ? 'Show names' : 'Icons only'}"><i class="fa-solid ${folded() ? 'fa-angles-right' : 'fa-angles-left'}" aria-hidden="true"></i><span>Icons only</span></button>`;
  }

  #row(r, primary, ctx) {
    const other = !ctx.isGM && r.actorId && r.actorId !== ctx.actor?.id ? game.actors.get(r.actorId)?.name : null, key = `${r.appId}:${r.id}`, icon = apps.get(r.appId)?.icon ?? 'fa-solid fa-circle';
    return `<div class="rcn-row ${r.state}${primary ? ' first' : ''}"><i class="rcn-ico ${esc(icon)}" aria-hidden="true"></i><div class="tx"><b>${esc(r.title)}</b>${r.detail ? `<span>${esc(r.detail)}</span>` : ''}${other ? `<span class="as">As ${esc(other)}</span>` : ''}</div>
      ${r.extra.map((x, i) => this.#button(`${key}:x${i}`, x.run, 'ros-btn small', esc(x.label))).join('')}${this.#button(key, r.open, `ros-btn small${primary ? ' rcn-go' : ''}`, esc(r.action))}</div>`;
  }
  #list(title, cls, rows, ctx, { primary = false, empty = '' } = {}) {
    if (!rows.length && !empty) return '';
    return `<section><h2 class="ros-hd ${cls}">${title}</h2>${rows.map((r, i) => this.#row(r, primary && i === 0, ctx)).join('') || `<p class="ros-empty">${empty}</p>`}</section>`;
  }

  #playerMain(ctx, list, { needs, waiting }) {
    const sort = (l) => l.sort((a, b) => (a.order ?? 500) - (b.order ?? 500));
    const tiles = sort(list.flatMap((a) => ask(a, 'tiles', ctx, []).map((t) => ({ ...t, key: `tile:${a.id}:${t.id}` }))));
    const spend = sort(list.flatMap((a) => ask(a, 'spend', ctx, []).map((t) => ({ ...t, key: `spend:${a.id}:${t.id}` }))));
    const tile = (t) => { const inner = `<small>${esc(t.label)}</small><b class="${esc(t.tone ?? '')}${String(t.value).length > 11 ? ' long' : ''}" title="${esc(t.value)}">${esc(t.value)}</b>${t.note ? `<small>${esc(t.note)}</small>` : ''}`; return t.run ? this.#button(t.key, t.run, 'rcn-tile', inner) : `<div class="rcn-tile">${inner}</div>`; };
    return `${tiles.length ? `<div class="rcn-tiles">${tiles.map(tile).join('')}</div>` : ''}
      ${this.#list('Needs you', 'yellow', needs, ctx, { primary: true, empty: 'Nothing right now. New orders, Hand Offs and votes show up here.' })}
      ${this.#list('Waiting on someone else', 'quiet', waiting, ctx)}
      ${spend.length ? `<section><h2 class="ros-hd cyan">Spend your hours</h2><div class="rcn-spend">${spend.map((s) => this.#button(s.key, s.run, 'rcn-pick', `<b>${esc(s.label)}</b><span>${esc(s.hint ?? '')}</span>`)).join('')}</div></section>` : ''}`;
  }

  #gmMain(ctx, list, { needs, deals }) {
    const sets = people(), about = (m) => list.flatMap((a) => ask(a, 'about', { ...ctx, user: m.user, actor: m.actor }, []));
    const person = ({ user, actor, facts }) => `<div class="rcn-person${user.active ? '' : ' away'}"><span class="dot${user.active ? ' on' : ''}" title="${user.active ? 'Online' : 'Offline'}"></span>${this.#button(`who:${actor.id}:${user.id}`, () => { actor.sheet.render(true); }, 'rcn-name', esc(first(actor.name)), `title="${esc(`${actor.name}, played by ${user.name}`)}"`)}
      <span class="facts">${facts.length ? facts.map((f) => `<span class="${f.pressing ? 'hot' : ''}">${esc(f.text)}</span>`).join('') : `<span>${user.active ? 'Nothing open' : 'Offline'}</span>`}</span></div>`;
    const crew = sets.map((s) => {
      const all = s.members.map((m) => ({ ...m, facts: about(m) })), show = all.filter((m) => all.length <= SMALL || m.user.active || m.facts.some((f) => f.pressing)).sort((a, b) => b.user.active - a.user.active), rest = all.length - show.length;
      return `<section><h2 class="ros-hd cyan">${sets.length > 1 || s.name ? esc(s.name) : 'The players'} right now</h2>${show.map(person).join('')}${rest ? `<p class="ros-note">${show.length ? `${rest} more offline.` : 'Nobody is online.'}</p>` : ''}</section>`;
    }).join('');
    return `${this.#list('Needs you', 'yellow', needs, ctx, { primary: true, empty: 'Nothing. Everything runs by itself until you want in.' })}
      ${this.#list('Deals you can step into', '', deals, ctx)}${crew}`;
  }

  #side(ctx, list) {
    const sort = (l) => l.sort((a, b) => (a.order ?? 500) - (b.order ?? 500));
    const stir = ctx.isGM ? sort(list.flatMap((a) => ask(a, 'actions', ctx, []).map((x) => ({ ...x, key: `do:${a.id}:${x.id}` })))) : [];
    const cards = list.map((a) => [a, ask(a, 'card', ctx, null)]).filter(([, c]) => c);
    const mail = messages.length ? messages.map((m) => `<div class="rcn-msg">${this.#button(`msg:${m.key}`, () => m.open?.(), 'go', `<b>${esc(m.from)}</b><span>${esc(m.text)}</span><small>${esc(m.at)}</small>`)}</div>`).join('') : '<p class="ros-empty">No messages since you came in.</p>';
    return `${stir.length ? `<section><h2 class="ros-hd">Stir things up</h2>${stir.map((x) => this.#button(x.key, x.run, `rcn-stir${x.on ? ' on' : ''}`, `<i class="${esc(x.icon ?? 'fa-solid fa-bolt')}" aria-hidden="true"></i><span>${esc(x.label)}</span>`)).join('')}</section>` : ''}
      <section class="mail"><h2 class="ros-hd cyan"><span>Messages</span>${messages.length ? '<button type="button" class="ros-mini" data-action="forget">Clear</button>' : ''}</h2>${mail}</section>
      ${cards.map(([a, c]) => `<div class="ros-card rcn-card"><b>${esc(c.title)}</b><p>${esc(c.text)}</p>${c.alert ? `<p class="bad">${esc(c.alert)}</p>` : ''}${c.button ? this.#button(`card:${a.id}`, this.#opener(c.button, c.button.run), 'ros-btn small set', esc(c.button.label)) : ''}</div>`).join('')}`;
  }

  /** `full`: what opens fills the screen (a map), so the console gets out of its way. */
  #opener(what, run) { return what.full ? async () => { const said = await run(); await this.close(); return said; } : run; }

  /** A button's own work may answer with a line of text: that becomes the status line. */
  static async #run(_ev, el) {
    const key = el.dataset.run, run = this.runs.get(key);
    if (!run || this.busy.has(key)) return;
    this.busy.add(key);
    try { const said = await run(); if (typeof said === 'string') this.status = said; else this.status = ''; } catch (e) { console.error(`${ID} | console`, e); this.status = e?.message ?? 'That did not work.'; } finally { this.busy.delete(key); refresh(); }
  }
  static async #fold() { await game.settings.set(ID, 'console-folded', !folded()); this.render(); }
  static #forget() { messages.length = 0; this.render(); }
}
const folded = () => { try { return game.settings.get(ID, 'console-folded') === true; } catch { return false; } };

/* ---------------- Ways in ---------------- */
const strip = () => (game.modules.get('pneuma-crewtools')?.active ? game.modules.get('pneuma-crewtools').api?.hudShortcuts : null);
function paintButton() {
  if (!hudBtn) return;
  const ctx = context(), n = [...countNeeds(rowsOf(active(ctx), ctx)).values()].reduce((a, b) => a + b, 0);
  hudBtn.innerHTML = `RAVEN${n ? `<em>${n}</em>` : ''}`;
  hudBtn.title = n ? `RAVEN//OS console: ${plural(n, 'thing')} ${n === 1 ? 'needs' : 'need'} you` : 'RAVEN//OS console';
  hudBtn.classList.toggle('calls', n > 0);
}
function addButton() {
  const s = strip();
  if (!s?.register || hudBtn) return;
  hudBtn = document.createElement('button'); hudBtn.type = 'button'; hudBtn.className = 'rcn-hudbtn';
  hudBtn.addEventListener('click', (ev) => { ev.preventDefault(); if (app?.rendered) app.close(); else openConsole(); });
  try { s.register(ID, hudBtn); s.subscribe?.(() => ui.controls?.render({ reset: true })); } catch (e) { console.warn(`${ID} | console button`, e); hudBtn = null; }
  paintButton();
}

export function registerConsole(core) {
  game.settings.register(ID, 'console-folded', { scope: 'client', config: false, type: Boolean, default: false });
  game.settings.register(ID, 'console-at-login', { name: 'RAVEN_OS_CORE.console.login.name', hint: 'RAVEN_OS_CORE.console.login.hint', scope: 'client', config: true, type: Boolean, default: false });
  game.keybindings.register(ID, 'console', { name: 'RAVEN_OS_CORE.console.key', editable: [{ key: 'KeyO', modifiers: ['Shift'] }], onDown: () => { if (app?.rendered) app.close(); else openConsole(); return true; } });
  for (const a of builtIns(core)) apps.set(a.id, a);
}
export function startConsole() {
  addButton();
  if (game.settings.get(ID, 'console-at-login')) openConsole();
}
export const consoleApi = Object.freeze({ version: 1, open: openConsole, close: () => app?.close(), register, unregister: (id) => { apps.delete(String(id)); refresh(); }, refresh, ids: () => [...apps.keys()] });

/* Without Crew Tools' strip (module off, or its HUD hidden) the way in is a button with the token controls. */
Hooks.on('getSceneControlButtons', (controls) => {
  const tools = controls.tokens?.tools;
  if (!tools || strip()?.isAvailable?.() || !game.ready) return;
  tools[`${ID}-console`] = { name: `${ID}-console`, title: 'RAVEN//OS console', icon: 'fa-solid fa-crow', order: Object.keys(tools).length, button: true, visible: true, onChange: () => openConsole() };
});

/** A module may send a line for the drawer: { from, text, open }. The Fixer's own messages arrive through its hook. */
function take({ from, text, open }) {
  if (!text) return;
  const now = new Date();
  messages.unshift({ key: foundry.utils.randomID(), from: from ?? 'RAVEN//OS', text, open, at: now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) });
  messages.length = Math.min(messages.length, KEEP); refresh();
}
Hooks.on('raven-os.message', take);
Hooks.on('raven-os-fixer.ping', (p) => { if (p?.kind !== 'waiting') take({ from: 'Fixer', text: p?.text, open: p?.open }); });

/* What can change a row, a figure or the sky. Everything is read again; nothing is carried over. */
Hooks.on('raven-os.crewsChanged', refresh);
Hooks.on('updateSetting', (s) => { if (/^(raven-crew-hq\.(vote|crews)|pneuma-crewtools\.calendarForecast|simple-weather-night-city\.)/.test(s?.key ?? '')) refresh(); });
Hooks.on('updateUser', (u, c) => { if ('character' in (c ?? {})) refresh(); });
Hooks.on('userConnected', refreshOpen);
Hooks.on('updateWorldTime', refreshOpen);
Hooks.on('updateScene', (_s, c) => { if (c?.flags) refreshOpen(); });
for (const h of ['createToken', 'deleteToken', 'canvasReady', 'createActor', 'deleteActor']) Hooks.on(h, refreshOpen);
const mine = (a) => !!a && !game.user.isGM && a === characterOf(game.user);
Hooks.on('updateActor', (a) => { if (mine(a)) refreshOpen(); });
for (const h of ['createItem', 'updateItem', 'deleteItem']) Hooks.on(h, (i) => { if (mine(i?.parent)) refreshOpen(); });
for (const h of ['createJournalEntryPage', 'updateJournalEntryPage']) Hooks.on(h, (p) => { if (p?.flags?.['pneuma-crewtools']) refreshOpen(); });

/** "RAVEN" in the title bar of our other windows: one click back to the console. */
Hooks.on('renderApplicationV2', (a, el) => {
  const root = el instanceof HTMLElement ? el : a?.element;
  if (!root || a instanceof RavenConsole || a instanceof DialogV2 || !(root.classList.contains('ros') || root.classList.contains('cprlm3'))) return;
  const bar = root.querySelector(':scope > .window-header');
  if (!bar || bar.querySelector('.rcn-back')) return;
  const b = document.createElement('button');
  b.type = 'button'; b.className = 'rcn-back'; b.textContent = 'RAVEN'; b.title = 'Back to the RAVEN//OS console';
  // Inline on purpose: the Loadout Manager's window is shielded from every outside style.
  b.style.cssText = "flex:none;width:auto;height:20px;margin:0 6px 0 0;padding:0 8px;border:1px solid #145a63;border-radius:0;background:#061a1f;color:#5ef6ff;font:700 11px/1 Rajdhani,'Arial Narrow',sans-serif;letter-spacing:.14em;cursor:pointer";
  b.addEventListener('pointerdown', (ev) => ev.stopPropagation());
  b.addEventListener('click', (ev) => { ev.preventDefault(); ev.stopPropagation(); openConsole(); });
  const title = bar.querySelector('.window-title'); if (title) title.after(b); else bar.prepend(b);
});
