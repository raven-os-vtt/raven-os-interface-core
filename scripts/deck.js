/**
 * deck.js — the Deck interface: the same console, drawn as a desktop.
 *
 * Loaded only while this player's "Interface" setting is Deck (main.js imports it inside a try). It changes no rule, no
 * record and no line of the Classic console: it puts `ros-deck` on <html>, adds styles/ros-deck.css, and after every
 * redraw of the console it dresses what the console drew (widgets on Home, the dock, the window sizes). If anything
 * here throws, Deck takes itself off for this session and Classic is back.
 *
 * What it keeps (client settings, this browser and world only): `deck-layout` (the order, width, folded and hidden
 * widgets on Home, for a GM and for a player) and `deck-size` (full, window or compact). No game data.
 */
import { clockOf, phaseOf, weatherNow } from './console-core.js';

const ID = 'raven-os-interface-core';
const CONSOLE = 'raven-os-console';
/** Bumped with every change to ros-deck.css, so no browser keeps an old copy. */
export const DECK_BUILD = '1';

let on = false;
let editing = false;
/** The layout being edited. Saved only by Save. */
let work = null;
/** 'widgets' | 'layouts' | null: the list open under the toolbar while editing. */
let panel = null;
let dragId = null;

const docs = new Set([document]);
const role = () => (game.user.isGM ? 'gm' : 'player');
const esc = (s) => foundry.utils.escapeHTML(String(s ?? ''));
const get = (m, k) => { try { return game.settings.get(m, k); } catch { return null; } };

/* ---------------- The layout ---------------- */
const EMPTY = () => ({ order: [], wide: [], fold: [], off: [] });
const PRESETS = Object.freeze([
  { id: 'essentials', name: 'Essentials', hint: 'Decisions, progress and messages first', order: ['needs', 'progress', 'stepin', 'mail', 'news', 'crews', 'soon', 'city', 'spend', 'links'], wide: [] },
  { id: 'tracking', name: 'Tracking', hint: 'Wide progress, then what is coming', order: ['progress', 'stepin', 'needs', 'soon', 'crews', 'news', 'mail', 'city', 'spend', 'links'], wide: ['progress', 'stepin'] },
  { id: 'comms', name: 'Comms', hint: 'Messages and the city first', order: ['mail', 'city', 'needs', 'progress', 'stepin', 'news', 'crews', 'soon', 'spend', 'links'], wide: ['mail'] },
]);
const clean = (l) => { const out = EMPTY(); for (const k of Object.keys(out)) out[k] = Array.isArray(l?.[k]) ? [...new Set(l[k].filter((x) => typeof x === 'string' && x.length < 60))].slice(0, 60) : []; return out; };
const stored = () => clean(get(ID, 'deck-layout')?.[role()] ?? PRESETS[0]);
const layout = () => (editing && work ? work : stored());
const save = (l) => game.settings.set(ID, 'deck-layout', { ...(get(ID, 'deck-layout') ?? {}), [role()]: clean(l) });

/** A widget's id, from what the console drew. Strips that always sit on top get none. */
const NAMES = Object.freeze({ 'needs you': 'needs', 'in progress': 'progress', 'step in': 'stepin', 'spend your hours': 'spend', 'your containers': 'links', 'the crews': 'crews', 'coming up': 'soon' });
function idOf(el) {
  if (el.matches('.rcn-tiles, .rcn-acts, .deck-tools')) return null;
  if (el.classList.contains('city')) return 'city';
  if (el.classList.contains('mail')) return 'mail';
  if (el.classList.contains('rcn-newsbox')) return 'news';
  if (el.classList.contains('rcn-card')) return `card-${(el.querySelector('b')?.textContent ?? '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 30) || 'x'}`;
  const t = titleOf(el).toLowerCase();
  return NAMES[t] ?? (t.replace(/[^a-z0-9]+/g, '-').slice(0, 40) || null);
}
function titleOf(el) {
  if (el.classList.contains('rcn-card')) return (el.querySelector('b')?.textContent ?? 'Card').trim();
  const h = el.querySelector(':scope > h2'); if (!h) return '';
  return (h.querySelector('.rcn-foldbtn > span, :scope > span')?.textContent ?? [...h.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join('') ?? '').trim() || h.textContent.trim();
}
const widgetsIn = (root) => [...root.querySelectorAll(':scope > .rcn-body > .rcn-main > *, :scope > .rcn-body > .rcn-side > *')].map((el) => ({ el, id: idOf(el) })).filter((w) => w.id);
/** The widgets on screen in the order the layout gives them; ones the layout does not know come last, as drawn. */
function ordered(root, l = layout()) {
  const all = widgetsIn(root), at = (id) => { const i = l.order.indexOf(id); return i < 0 ? 1000 : i; };
  return all.map((w, i) => ({ ...w, i })).sort((a, b) => at(a.id) - at(b.id) || a.i - b.i);
}

/* ---------------- Dressing the console ---------------- */
function dress(app) {
  const root = app.element?.querySelector('.rcn-root'); if (!root) return;
  const doc = root.ownerDocument;
  root.classList.add('deck'); root.classList.toggle('editing', editing);
  sky(root, doc);
  sizeButtons(app, doc);
  wire(root, app);
  const home = !root.classList.contains('paged');
  if (!home && editing) { editing = false; work = null; panel = null; root.classList.remove('editing'); }
  tools(root, doc, home);
  if (!home) return;
  const l = layout(), list = ordered(root, l);
  list.forEach(({ el, id }, n) => {
    el.dataset.deck = id; el.style.order = String(n);
    el.toggleAttribute('data-deck-wide', l.wide.includes(id));
    el.toggleAttribute('data-deck-off', l.off.includes(id));
    const h = el.querySelector(':scope > h2'), ownFold = !!h?.querySelector('.rcn-foldbtn');
    el.toggleAttribute('data-deck-fold', !ownFold && l.fold.includes(id) && !editing);
    if (h && !ownFold) {
      let b = h.querySelector(':scope > .deck-fold');
      if (!b) { b = doc.createElement('button'); b.type = 'button'; b.className = 'deck-fold'; b.dataset.deckDo = 'fold'; h.append(b); }
      const shut = l.fold.includes(id), name = titleOf(el);
      b.innerHTML = `<i class="fa-solid ${shut ? 'fa-chevron-down' : 'fa-chevron-up'}" aria-hidden="true"></i>`;
      b.setAttribute('aria-expanded', String(!shut)); b.setAttribute('aria-label', `${shut ? 'Expand' : 'Collapse'} ${name}`); b.title = `${shut ? 'Expand' : 'Collapse'} ${name}`;
      b.hidden = editing;
    }
    el.draggable = editing;
    let bar = el.querySelector(':scope > .deck-ebar');
    if (!editing) { bar?.remove(); return; }
    if (!bar) { bar = doc.createElement('div'); bar.className = 'deck-ebar'; if (h) h.after(bar); else el.prepend(bar); }
    const name = esc(titleOf(el)), off = l.off.includes(id), wide = l.wide.includes(id);
    bar.innerHTML = `<span><button type="button" class="deck-ebtn" data-deck-do="prev" ${n === 0 ? 'disabled' : ''} aria-label="Move ${name} earlier" title="Earlier"><i class="fa-solid fa-arrow-left" aria-hidden="true"></i></button><button type="button" class="deck-ebtn" data-deck-do="next" ${n === list.length - 1 ? 'disabled' : ''} aria-label="Move ${name} later" title="Later"><i class="fa-solid fa-arrow-right" aria-hidden="true"></i></button></span>
      <button type="button" class="deck-ebtn" data-deck-do="wide"><i class="fa-solid fa-arrows-left-right" aria-hidden="true"></i>${wide ? 'Narrow' : 'Widen'}</button>
      <button type="button" class="deck-ebtn" data-deck-do="off" aria-label="${off ? 'Show' : 'Hide'} ${name}">${off ? '<i class="fa-solid fa-eye" aria-hidden="true"></i>Show' : '<i class="fa-solid fa-xmark" aria-hidden="true"></i>Hide'}</button>`;
  });
}

/** The picture behind everything, with the time of day and the weather the header already knows. */
function sky(root, doc) {
  if (!root.querySelector(':scope > .deck-fx')) { const fx = doc.createElement('div'); fx.className = 'deck-fx'; fx.setAttribute('aria-hidden', 'true'); root.prepend(fx); }
  const clock = clockOf(game.time?.worldTime), active = (m) => game.modules.get(m)?.active;
  const weather = weatherNow({ nc: active('simple-weather-night-city') ? get('simple-weather-night-city', 'nightCityRecords') : null, crew: active('pneuma-crewtools') ? get('pneuma-crewtools', 'calendarForecast') : null }, clock);
  root.dataset.phase = phaseOf(clock?.hour); root.dataset.wx = weather?.kind ?? '';
}

/** Edit desktop, and while editing: Widgets, Layouts, Reset, Cancel, Save. */
function tools(root, doc, home) {
  const body = root.querySelector(':scope > .rcn-body'); if (!body) return;
  let bar = body.querySelector(':scope > .deck-tools');
  if (!bar) { bar = doc.createElement('div'); bar.className = 'deck-tools'; body.prepend(bar); }
  if (!home) { bar.innerHTML = ''; return; }
  const btn = (act, label, icon, cls = '') => `<button type="button" class="deck-btn ${cls}" data-deck-do="${act}">${icon ? `<i class="fa-solid ${icon}" aria-hidden="true"></i>` : ''}${label}</button>`;
  let html;
  if (!editing) html = btn('edit', 'Edit desktop', 'fa-table-columns');
  else {
    const l = layout();
    const list = panel === 'widgets' ? ordered(root, l).map(({ el, id }) => { const shown = !l.off.includes(id); return `<button type="button" class="deck-btn ${shown ? 'on' : ''}" data-deck-do="toggle" data-id="${esc(id)}" aria-pressed="${shown}"><span>${esc(titleOf(el))}</span><small>${shown ? 'On' : 'Hidden'}</small></button>`; }).join('')
      : panel === 'layouts' ? PRESETS.map((p) => `<button type="button" class="deck-btn" data-deck-do="preset" data-id="${p.id}"><span>${p.name}</span><small>${p.hint}</small></button>`).join('') : '';
    html = `<span class="deck-hint"><i class="fa-solid fa-grip-vertical" aria-hidden="true"></i> Drag a widget by its title, or use the arrows. A hidden widget's alerts stay on the dock and in the header.</span>
      ${btn('widgets', 'Widgets', 'fa-plus')}${btn('layouts', 'Layouts', 'fa-table-cells-large')}${btn('reset', 'Reset', 'fa-rotate-left')}${btn('cancel', 'Cancel', '')}${btn('save', 'Save', 'fa-check', 'save')}
      ${list ? `<div class="deck-panel" role="group" aria-label="${panel === 'widgets' ? 'Widgets' : 'Layouts'}">${list}</div>` : ''}`;
  }
  if (bar.dataset.html !== html) { bar.innerHTML = html; bar.dataset.html = html; }
}

/** One set of listeners on the console's root, put there once. */
function wire(root, app) {
  if (root.dataset.deckWired) return; root.dataset.deckWired = '1';
  const again = () => guard(() => dress(app));
  root.addEventListener('click', (ev) => {
    const b = ev.target.closest?.('[data-deck-do]'); if (!b || !root.contains(b)) return;
    ev.preventDefault(); ev.stopPropagation();
    guard(() => act(b.dataset.deckDo, b.dataset.id ?? b.closest('[data-deck]')?.dataset.deck ?? null, root, again));
  });
  root.addEventListener('dragstart', (ev) => { const w = editing ? ev.target.closest?.('[data-deck]') : null; if (!w) return; dragId = w.dataset.deck; ev.dataTransfer.effectAllowed = 'move'; ev.dataTransfer.setData('text/plain', `deck:${dragId}`); ev.stopPropagation(); }, true);
  root.addEventListener('dragover', (ev) => { const w = dragId ? ev.target.closest?.('[data-deck]') : null; if (!w) return; ev.preventDefault(); ev.stopPropagation(); for (const x of root.querySelectorAll('.deck-target')) if (x !== w) x.classList.remove('deck-target'); w.classList.add('deck-target'); }, true);
  root.addEventListener('drop', (ev) => { const w = dragId ? ev.target.closest?.('[data-deck]') : null; if (!w) return; ev.preventDefault(); ev.stopPropagation(); const from = dragId; dragId = null; guard(() => { move(root, from, w.dataset.deck); again(); }); }, true);
  root.addEventListener('dragend', () => { dragId = null; for (const x of root.querySelectorAll('.deck-target')) x.classList.remove('deck-target'); }, true);
  root.addEventListener('keydown', (ev) => { if (ev.key === 'Escape' && editing) { ev.stopPropagation(); ev.preventDefault(); editing = false; work = null; panel = null; again(); } }, true);
}

/** Put widget `from` where `to` stands. */
function move(root, from, to) {
  if (!work || !from || !to || from === to) return;
  const ids = ordered(root, work).map((w) => w.id), a = ids.indexOf(from), b = ids.indexOf(to); if (a < 0 || b < 0) return;
  ids.splice(b, 0, ...ids.splice(a, 1));
  work.order = [...ids, ...work.order.filter((x) => !ids.includes(x))];
}
const flip = (list, id) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);

function act(what, id, root, again) {
  switch (what) {
    case 'fold': { if (!id) return; const l = stored(); l.fold = flip(l.fold, id); return void save(l).then(again); }
    case 'edit': editing = true; work = stored(); panel = null; break;
    case 'cancel': editing = false; work = null; panel = null; break;
    case 'save': { const l = work; editing = false; work = null; panel = null; return void save(l).then(() => { again(); ui.notifications.info('Desktop saved for this browser.'); }); }
    case 'reset': work = clean(PRESETS[0]); break;
    case 'widgets': case 'layouts': panel = panel === what ? null : what; break;
    case 'preset': { const p = PRESETS.find((x) => x.id === id); if (p && work) { work.order = [...p.order]; work.wide = [...p.wide]; } break; }
    case 'toggle': case 'off': {
      if (!work || !id) break;
      const shown = ordered(root, work).filter((w) => !work.off.includes(w.id));
      if (!work.off.includes(id) && shown.length <= 1) { ui.notifications.warn('Keep one widget on your desktop.'); break; }
      work.off = flip(work.off, id); break;
    }
    case 'wide': if (work && id) work.wide = flip(work.wide, id); break;
    case 'prev': case 'next': {
      if (!work || !id) break;
      const ids = ordered(root, work).map((w) => w.id), i = ids.indexOf(id), j = i + (what === 'next' ? 1 : -1);
      if (i < 0 || j < 0 || j >= ids.length) break;
      [ids[i], ids[j]] = [ids[j], ids[i]];
      work.order = [...ids, ...work.order.filter((x) => !ids.includes(x))];
      break;
    }
    default: return;
  }
  again();
}

/* ---------------- Full, Window, Compact ---------------- */
const SIZES = Object.freeze([['full', 'fa-expand', 'Full screen'], ['window', 'fa-window-maximize', 'Window'], ['compact', 'fa-table-columns', 'Compact, beside the map']]);
function sizeButtons(app, doc) {
  const head = app.element?.querySelector(':scope > .window-header'); if (!head || app.out) return;
  const now = get(ID, 'deck-size') ?? 'window';
  if (!head.querySelector('.deck-size')) {
    const before = head.querySelector('[data-action="toggleControls"]') ?? head.querySelector('[data-action="close"]');
    for (const [k, icon, label] of SIZES) {
      const b = doc.createElement('button'); b.type = 'button'; b.className = `header-control icon fa-solid ${icon} deck-size`; b.dataset.size = k;
      b.dataset.tooltip = label; b.setAttribute('aria-label', label);
      b.addEventListener('click', (ev) => { ev.stopPropagation(); guard(() => resize(app, k, true)); });
      head.insertBefore(b, before ?? null);
    }
    if (now !== 'window') resize(app, now, false);
  }
  for (const b of head.querySelectorAll('.deck-size')) b.classList.toggle('on', b.dataset.size === (get(ID, 'deck-size') ?? 'window'));
}
function resize(app, k, keep) {
  const W = window.innerWidth, H = window.innerHeight, side = document.getElementById('sidebar')?.getBoundingClientRect();
  const edge = side && side.left > W / 2 ? side.left : W;
  const to = k === 'full' ? { left: 0, top: 0, width: W, height: H }
    : k === 'compact' ? { left: Math.max(0, edge - 420), top: 0, width: Math.min(420, W), height: H }
      : { width: Math.min(1180, W - 40), height: Math.min(820, H - 40), left: Math.max(20, Math.round((W - Math.min(1180, W - 40)) / 2)), top: Math.max(20, Math.round((H - Math.min(820, H - 40)) / 2)) };
  app.setPosition(to);
  if (keep) game.settings.set(ID, 'deck-size', k).then(() => { for (const b of app.element?.querySelectorAll('.deck-size') ?? []) b.classList.toggle('on', b.dataset.size === k); });
}

/* ---------------- On, off, and falling back ---------------- */
function addTo(doc) {
  docs.add(doc);
  doc.documentElement.classList.add('ros-deck');
  doc.documentElement.style.setProperty('--deck-city', `url("${foundry.utils.getRoute(`modules/${ID}/assets/deck-city.webp`)}")`);
  const file = 'styles/ros-deck.css';
  if (doc.head.querySelector(`link[data-raven-os="${file}"]`)) return;
  const link = doc.createElement('link'); link.rel = 'stylesheet'; link.dataset.ravenOs = file;
  link.href = `${foundry.utils.getRoute(`modules/${ID}/${file}`)}?v=${game.modules.get(ID).version}-${DECK_BUILD}`;
  link.addEventListener('error', () => fallBack(new Error(`could not load ${file}`)), { once: true });
  doc.head.append(link);
}
function takeOff() {
  for (const doc of docs) {
    try {
      doc.documentElement.classList.remove('ros-deck');
      doc.head.querySelector('link[data-raven-os="styles/ros-deck.css"]')?.remove();
      for (const root of doc.querySelectorAll('.rcn-root.deck')) {
        root.classList.remove('deck', 'editing'); delete root.dataset.phase; delete root.dataset.wx;
        for (const x of root.querySelectorAll('.deck-fx, .deck-tools, .deck-fold, .deck-ebar')) x.remove();
        for (const x of root.querySelectorAll('[data-deck]')) { x.style.order = ''; x.draggable = false; for (const a of ['data-deck', 'data-deck-wide', 'data-deck-off', 'data-deck-fold']) x.removeAttribute(a); }
      }
      for (const x of doc.querySelectorAll('.deck-size')) x.remove();
    } catch (e) { console.error(`${ID} | deck`, e); }
  }
}
/** Deck failed: Classic for the rest of this session. The setting stays, so a reload tries Deck again. */
function fallBack(error) {
  if (!on) return; on = false; editing = false; work = null;
  console.error(`${ID} | Deck stopped, Classic is back`, error);
  takeOff();
  ui.notifications?.warn('RAVEN//OS: Deck hit an error, so the Classic interface is back until you reload. To stay on Classic, set Interface to Classic in Configure Settings.', { permanent: true });
  game.modules.get(ID)?.api?.console?.refresh?.();
}
function guard(fn) { if (!on) return; try { fn(); } catch (e) { fallBack(e); } }

export function startDeck() {
  if (on) return; on = true;
  addTo(document);
  Hooks.on('renderApplicationV2', (app) => { if (app?.id === CONSOLE) guard(() => dress(app)); });
  Hooks.on('PopOut:popout', (_app, win) => { if (on && win?.document) guard(() => addTo(win.document)); });
  const api = game.modules.get(ID)?.api; if (api) api.deck = Object.freeze({ build: DECK_BUILD, get on() { return on; }, stop: () => fallBack(new Error('stopped by hand')) });
}
