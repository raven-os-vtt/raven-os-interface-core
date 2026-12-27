/**
 * deck.js — the Deck interface: the console drawn as a desktop, after the Deck 02 study.
 *
 * Loaded only while this player's "Interface" setting is Deck (main.js imports it inside a try). It changes no rule and
 * no record. The Classic console still does all the work: it collects the rows, keeps the pages, docks the windows.
 * After each of its redraws Deck draws its own top bar, tabs, Home (clock, identity, widgets) and dock from the same
 * data (`deckData` in console.js), and hides the Classic header, tab list and the three sections it replaces. The other
 * Classic sections stay available as widgets. If anything here throws, Deck takes itself off and Classic is back.
 *
 * Kept per browser and world (client settings): `deck-layout` (widgets: order, width, folded, hidden; a GM's and a
 * player's apart) and `deck-size` (full, window, compact). No game data.
 */
import { clockOf, phaseOf, weatherNow, arrange, filled, PHASE_LABEL } from './console-core.js';
import { longDate } from './console-calendar.js';
import { deckData } from './console.js';

const ID = 'raven-os-interface-core';
const CONSOLE = 'raven-os-console';
const CALENDAR = 'raven-os-calendar';
/** Bumped with every change to ros-deck.css, so no browser keeps an old copy. */
export const DECK_BUILD = '6';

let on = false;
let editing = false;
let work = null;        // the layout being edited; saved only by Save
let panel = null;       // 'widgets' | 'layouts' | null, under the toolbar while editing
let veil = null;        // 'apps' | 'find' | 'activity' | null: the sheet over the desktop
let recent = false;     // is "Recent" open in In progress
let dragId = null;
const opened = [];      // apps opened this session, as tabs

const docs = new Set([document]);
const role = () => (game.user.isGM ? 'gm' : 'player');
const esc = (s) => foundry.utils.escapeHTML(String(s ?? ''));
const get = (m, k) => { try { return game.settings.get(m, k); } catch { return null; } };
const fa = (cls) => `<i class="${esc(cls)}" aria-hidden="true"></i>`;

/* ---------------- The layout ---------------- */
const CORE = () => (game.user.isGM ? ['needs', 'stepin', 'mail'] : ['needs', 'progress', 'mail']);
const EXTRA = ['status', 'news', 'crews', 'soon', 'city', 'spend', 'links'];
const PRESETS = Object.freeze([
  { id: 'essentials', name: 'Essentials', hint: 'Decisions, progress and messages', order: ['needs', 'progress', 'stepin', 'mail', 'crews', 'soon', 'city', 'status', 'spend', 'links'], wide: [], off: [...EXTRA] },
  { id: 'tracking', name: 'Tracking', hint: 'Wide progress, with what is coming', order: ['progress', 'stepin', 'needs', 'soon', 'crews', 'mail', 'city', 'status', 'spend', 'links'], wide: ['progress', 'stepin'], off: ['status', 'spend', 'links', 'city'] },
  { id: 'comms', name: 'Comms', hint: 'Messages and the city first', order: ['mail', 'city', 'needs', 'progress', 'stepin', 'crews', 'soon', 'status', 'spend', 'links'], wide: [], off: ['status', 'spend', 'links', 'crews', 'soon'] },
]);
const clean = (l) => { const out = { order: [], wide: [], fold: [], off: [] }; for (const k of Object.keys(out)) out[k] = Array.isArray(l?.[k]) ? [...new Set(l[k].filter((x) => typeof x === 'string' && x.length < 60))].slice(0, 60) : []; return out; };
const stored = () => { const s = get(ID, 'deck-layout')?.[role()]; return clean(s?.v === 2 ? s : PRESETS[0]); };
const layout = () => (editing && work ? work : stored());
const save = (l) => game.settings.set(ID, 'deck-layout', { ...(get(ID, 'deck-layout') ?? {}), [role()]: { v: 2, ...clean(l) } });
const flip = (list, id) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);

/* ---------------- What the console knows ---------------- */
function know() {
  const d = deckData, ctx = d.context(), list = d.active(ctx), rows = d.rowsOf(list, ctx), sorted = arrange(rows, ctx.actor?.id);
  const rail = d.inOrder(list.filter((a) => d.inRail(a, ctx)));
  return { ctx, list, rows, ...sorted, counts: d.countAll(list, ctx, rows), rail, app: d.app() };
}
/** A button that runs through the console's own handler: one click at a time, the status line, the redraw. */
function runner(app) { return (key, fn, cls, inner, attrs = '') => { app.runs.set(`deck:${key}`, fn); return `<button type="button" class="${cls}" data-action="run" data-run="deck:${esc(key)}" ${attrs}>${inner}</button>`; }; }
const openApp = (app, a) => () => { app.visit(a.id); };

/* ---------------- Dressing the console ---------------- */
function dress(app) {
  const root = app.element?.querySelector('.rcn-root'); if (!root) return;
  const doc = root.ownerDocument, k = know(), btn = runner(app);
  root.classList.add('deck'); root.dataset.role = role();
  const home = !root.classList.contains('paged');
  if (!home && editing) { editing = false; work = null; panel = null; }
  root.classList.toggle('editing', editing);
  const here = app.here?.(k.ctx) ?? null;
  if (here && !opened.includes(here) && k.list.some((a) => a.id === here)) opened.push(here);
  for (let i = opened.length - 1; i >= 0; i--) if (!k.list.some((a) => a.id === opened[i])) opened.splice(i, 1);
  sky(root, doc);
  sizeButtons(app, doc);
  wire(root, app);
  part(root, doc, 'deck-mast', 'header', root.querySelector(':scope > .rcn-head'), mast(k, btn, app, root));
  part(root, doc, 'deck-tabs', 'nav', root.querySelector(':scope > .rcn-head'), tabs(k, btn, app, here));
  part(root, doc, 'deck-dock', 'nav', root.querySelector(':scope > .rcn-foot'), dock(k, btn, app, here));
  part(root, doc, 'deck-veil', 'div', null, sheet(k, btn, app));
  const body = root.querySelector(':scope > .rcn-body'); if (!body) return;
  for (const id of ['hero', 'create', 'tools', 'w-needs', 'w-work', 'w-mail']) if (!home) body.querySelector(`:scope > .deck-${id}`)?.remove();
  if (!home) return;
  const l = layout();
  inBody(body, doc, 'deck-hero', hero(k, btn, app, root));
  inBody(body, doc, 'deck-create', create(k, btn));
  inBody(body, doc, 'deck-tools', tools(root, l));
  inBody(body, doc, 'deck-w-needs', needsWidget(k, btn), { deck: 'needs' });
  inBody(body, doc, 'deck-w-work', workWidget(k, btn), { deck: k.ctx.isGM ? 'stepin' : 'progress' });
  inBody(body, doc, 'deck-w-mail', mailWidget(k, btn, app), { deck: 'mail' });
  // Classic's own sections: the three Deck draws itself are put away, the rest are widgets.
  for (const el of body.querySelectorAll(':scope > .rcn-main > *, :scope > .rcn-side > *')) {
    const id = classicId(el);
    el.toggleAttribute('data-deck-own', !id); if (id) el.dataset.deck = id; else delete el.dataset.deck;
  }
  const list = ordered(body, l);
  list.forEach(({ el, id }, n) => {
    el.style.order = String(n);
    el.toggleAttribute('data-deck-wide', l.wide.includes(id));
    el.toggleAttribute('data-deck-off', l.off.includes(id));
    const h = el.querySelector(':scope > h2'), ownFold = !!h?.querySelector('.rcn-foldbtn');
    el.toggleAttribute('data-deck-fold', !ownFold && l.fold.includes(id) && !editing);
    if (h && !ownFold) {
      let b = h.querySelector(':scope > .deck-fold');
      if (!b) { b = doc.createElement('button'); b.type = 'button'; b.className = 'deck-fold'; b.dataset.deckDo = 'fold'; h.append(b); }
      const shut = l.fold.includes(id), name = titleOf(el);
      b.innerHTML = fa(`fa-solid ${shut ? 'fa-chevron-down' : 'fa-chevron-up'}`);
      b.setAttribute('aria-expanded', String(!shut)); b.setAttribute('aria-label', `${shut ? 'Expand' : 'Collapse'} ${name}`); b.title = `${shut ? 'Expand' : 'Collapse'} ${name}`;
      b.hidden = editing;
    }
    el.draggable = editing;
    let bar = el.querySelector(':scope > .deck-ebar');
    if (!editing) { bar?.remove(); return; }
    if (!bar) { bar = doc.createElement('div'); bar.className = 'deck-ebar'; if (h) h.after(bar); else el.prepend(bar); }
    const name = esc(titleOf(el)), off = l.off.includes(id), wide = l.wide.includes(id);
    bar.innerHTML = `<span><button type="button" class="deck-ebtn" data-deck-do="prev" ${n === 0 ? 'disabled' : ''} aria-label="Move ${name} earlier" title="Earlier">${fa('fa-solid fa-arrow-left')}</button><button type="button" class="deck-ebtn" data-deck-do="next" ${n === list.length - 1 ? 'disabled' : ''} aria-label="Move ${name} later" title="Later">${fa('fa-solid fa-arrow-right')}</button></span>
      <button type="button" class="deck-ebtn deck-widen" data-deck-do="wide">${fa('fa-solid fa-arrows-left-right')}${wide ? 'Narrow' : 'Widen'}</button>
      <button type="button" class="deck-ebtn" data-deck-do="off" aria-label="${off ? 'Show' : 'Hide'} ${name}">${off ? `${fa('fa-solid fa-eye')}Show` : `${fa('fa-solid fa-xmark')}Hide`}</button>`;
  });
}
/** One of Deck's own parts of the frame: made once, redrawn only when its HTML changed. Empty HTML hides it. */
function part(root, doc, cls, tag, before, html) {
  let el = root.querySelector(`:scope > .${cls}`);
  if (!el) { el = doc.createElement(tag); el.className = cls; if (before) before.before(el); else root.append(el); }
  el.hidden = !html;
  if (el.dataset.html !== html) { el.innerHTML = html; el.dataset.html = html; }
  return el;
}
function inBody(body, doc, cls, html, data = {}) {
  let el = body.querySelector(`:scope > .${cls}`);
  if (!html) { el?.remove(); return null; }
  if (!el) { el = doc.createElement(cls.startsWith('deck-w-') ? 'section' : 'div'); el.className = `${cls}${cls.startsWith('deck-w-') ? ' deck-w' : ''}`; body.append(el); }
  for (const [key, v] of Object.entries(data)) el.dataset[key] = v;
  if (el.dataset.html !== html) { el.innerHTML = html; el.dataset.html = html; }
  return el;
}

/** A Classic section's widget id, or null when Deck draws that part itself. */
const NAMES = Object.freeze({ 'spend your hours': 'spend', 'your containers': 'links', 'the crews': 'crews', 'coming up': 'soon' });
const OWN = new Set(['needs you', 'in progress', 'step in']);
function classicId(el) {
  if (el.matches('.rcn-acts, .mail, .rcn-newsbox')) return null;
  if (el.classList.contains('rcn-tiles')) return 'status';
  if (el.classList.contains('city')) return 'city';
  if (el.classList.contains('rcn-card')) return `card-${(el.querySelector('b')?.textContent ?? '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 30) || 'x'}`;
  const t = titleOf(el).toLowerCase(); if (!t || OWN.has(t)) return null;
  return NAMES[t] ?? t.replace(/[^a-z0-9]+/g, '-').slice(0, 40);
}
function titleOf(el) {
  if (el.classList.contains('rcn-tiles')) return 'At a glance';
  if (el.classList.contains('rcn-card')) return (el.querySelector('b')?.textContent ?? 'Card').trim();
  const h = el.querySelector(':scope > h2'); if (!h) return '';
  return (h.querySelector('.rcn-foldbtn > span, :scope > span')?.textContent ?? '').trim() || h.textContent.trim();
}
/** Every widget on Home in the layout's order; ones it does not know come last, as drawn. */
function ordered(body, l = layout()) {
  const all = [...body.querySelectorAll(':scope > .deck-w, :scope > .rcn-main > [data-deck], :scope > .rcn-side > [data-deck]')].map((el, i) => ({ el, id: el.dataset.deck, i }));
  const at = (id) => { const i = l.order.indexOf(id); return i < 0 ? 1000 : i; };
  return all.sort((a, b) => at(a.id) - at(b.id) || a.i - b.i);
}

/* ---------------- The frame: top bar, tabs, dock ---------------- */
const RAVEN = '<svg class="deck-raven" viewBox="0 0 52 44" aria-hidden="true"><path fill="currentColor" d="M0 3 30 10 38 5 45 8 52 16 41 14 32 25 29 34 17 43 21 30 8 37 16 25 6 21 20 21 3 12 26 17Z"/></svg>';
function mast(k, btn, app, root) {
  const clock = clockOf(game.time?.worldTime), face = root.querySelector('.rcn-head .rcn-face')?.getAttribute('src');
  const who = root.querySelector('.rcn-head .rcn-who h1')?.textContent ?? game.user.name, n = k.needs.length;
  const cal = k.list.find((a) => a.id === CALENDAR);
  return `${btn('home', () => { app.home(); }, 'deck-brand', `${RAVEN}<span>RAVEN<b>//</b>OS</span>`, 'aria-label="Home" title="Home"')}<span class="deck-vr"></span>
    <button type="button" class="deck-mbtn wide" data-deck-do="veil" data-id="apps">${fa('fa-solid fa-table-cells-large')}<span>Applications</span></button>
    <span class="deck-gap"></span>
    <button type="button" class="deck-mbtn" data-deck-do="veil" data-id="find" aria-label="Find an app or a conversation" title="Find (Ctrl+K)">${fa('fa-solid fa-magnifying-glass')}</button>
    <button type="button" class="deck-mbtn" data-deck-do="veil" data-id="activity" aria-label="Activity${n ? `, ${n} waiting for you` : ''}" title="Activity">${fa('fa-solid fa-bell')}${n ? `<em>${n}</em>` : ''}</button>
    <span class="deck-vr"></span>
    ${clock ? (cal ? btn('cal', () => { app.go(CALENDAR); }, 'deck-clock', `<small>${esc(longDate())}</small><b>${clock.time}</b>`, 'title="Open the calendar"') : `<span class="deck-clock"><small>${esc(longDate())}</small><b>${clock.time}</b></span>`) : ''}
    ${face ? `<img class="deck-me" src="${esc(face)}" alt="" data-sheet tabindex="0" title="Double-click for ${esc(who)}'s sheet">` : ''}`;
}
function tabs(k, btn, app, here) {
  if (!opened.length) return '';
  const tab = (a) => `<div class="deck-tab${here === a.id ? ' on' : ''}">${btn(`tab:${a.id}`, openApp(app, a), 'go', `${fa(a.icon ?? 'fa-solid fa-square')}<span>${esc(a.label)}</span>`, here === a.id ? 'aria-current="page"' : '')}<button type="button" class="x" data-deck-do="close" data-id="${esc(a.id)}" aria-label="Close ${esc(a.label)}" title="Close">${fa('fa-solid fa-xmark')}</button></div>`;
  return `<div class="deck-tab${here ? '' : ' on'}">${btn('tab:home', () => { app.home(); }, 'go', `${fa('fa-solid fa-house')}<span>Home</span>`)}</div>${opened.map((id) => k.list.find((a) => a.id === id)).filter(Boolean).map(tab).join('')}`;
}
function dock(k, btn, app, here) {
  const item = (a) => { const n = k.counts.get(a.id); return btn(`dock:${a.id}`, openApp(app, a), `deck-app${here === a.id ? ' here' : ''}`, `${fa(a.icon ?? 'fa-solid fa-square')}<span>${esc(a.label)}</span>${n ? `<em>${n}</em>` : ''}`, `aria-label="${esc(a.label)}${n ? `, ${n} waiting for you` : ''}"${here === a.id ? ' aria-current="page"' : ''}`); };
  const main = k.rail.filter((a) => !a.bottom), more = [...k.counts].filter(([id]) => !main.slice(0, 3).some((a) => a.id === id)).reduce((n, [, c]) => n + c, 0);
  return `${btn('dock:home', () => { app.home(); }, `deck-app${here ? '' : ' here'}`, `${fa('fa-solid fa-house')}<span>Home</span>`)}${main.map(item).join('')}
    <button type="button" class="deck-app all" data-deck-do="veil" data-id="apps" aria-label="All applications">${fa('fa-solid fa-table-cells-large')}<span>Apps</span>${more ? `<em class="few">${more}</em>` : ''}</button>`;
}

/* ---------------- Home ---------------- */
function hero(k, btn, app, root) {
  const head = root.querySelector(':scope > .rcn-head'), text = (sel) => head?.querySelector(sel)?.textContent.trim() ?? '';
  const clock = clockOf(game.time?.worldTime), phase = phaseOf(clock?.hour), active = (m) => game.modules.get(m)?.active;
  const weather = weatherNow({ nc: active('simple-weather-night-city') ? get('simple-weather-night-city', 'nightCityRecords') : null, crew: active('pneuma-crewtools') ? get('pneuma-crewtools', 'calendarForecast') : null }, clock);
  const face = head?.querySelector('.rcn-face')?.getAttribute('src'), name = text('.rcn-who h1'), mark = text('.rcn-mark'), sub = text('.rcn-who p:not(.rcn-need)');
  const tiles = k.list.flatMap((a) => deckData.ask(a, 'tiles', k.ctx, []).map((t) => ({ ...t, key: `tile:${a.id}:${t.id}` }))).sort((a, b) => (a.order ?? 500) - (b.order ?? 500)).slice(0, 5);
  const stat = (t) => { const inner = `<b class="${esc(t.tone ?? '')}">${esc(t.value)}</b><small>${esc(t.label)}</small>`, run = t.page ? () => { app.go(t.page); } : t.run; return run ? btn(t.key, run, 'deck-stat', inner, `title="${esc(t.note ?? t.label)}"`) : `<span class="deck-stat">${inner}</span>`; };
  const cal = k.list.some((a) => a.id === CALENDAR);
  const time = clock ? `<small class="deck-label">Night City / ${esc(longDate())}</small><b class="deck-time">${clock.time}</b><span class="deck-wx">${fa('fa-solid fa-cloud-moon-rain')}${PHASE_LABEL[phase] ?? ''}${weather ? ` · ${esc(weather.name)}` : ''}</span>` : '';
  return `${cal && clock ? btn('hero:cal', () => { app.go(CALENDAR); }, 'deck-sky', time, 'title="Open the calendar"') : `<div class="deck-sky">${time}</div>`}
    <div class="deck-id"><div class="who">${face ? `<img src="${esc(face)}" alt="" data-sheet tabindex="0" title="Double-click for ${esc(name)}'s sheet">` : `<span class="crest">${RAVEN}</span>`}<div><h1>${esc(name)}</h1><small>${esc((k.ctx.isGM ? [mark] : [sub, mark]).filter(Boolean).join('  ·  '))}</small></div></div>${tiles.length ? `<div class="deck-stats">${tiles.map(stat).join('')}</div>` : ''}</div>`;
}
/** A GM's row of things to start: one row, icons only when it is narrow. */
function create(k, btn) {
  if (!k.ctx.isGM) return '';
  const all = k.list.flatMap((a) => deckData.ask(a, 'actions', k.ctx, []).filter((x) => (x.place ?? 'home') === 'home').map((x) => ({ ...x, key: `do:${a.id}:${x.id}` }))).sort((a, b) => (a.order ?? 500) - (b.order ?? 500));
  return all.length ? `<span class="deck-label">Create</span>${all.map((x) => btn(x.key, x.run, `deck-btn${x.on ? ' on' : ''}`, `${fa(x.icon ?? 'fa-solid fa-bolt')}<span>${esc(x.label)}</span>`, `title="${esc(x.label)}" aria-label="${esc(x.label)}"`)).join('')}` : '';
}
const head = (icon, title, n, tone) => `<h2 class="deck-wh ${tone}">${fa(icon)}<span>${title}</span>${n ? `<em>${n}</em>` : ''}</h2>`;
const ico = (r) => `<span class="deck-ico${r.tone ? ` t-${r.tone}` : ''}">${fa(r.icon ?? 'fa-solid fa-circle')}</span>`;
function needsWidget(k, btn) {
  const row = (r, i) => { const key = `${r.appId}:${r.id}`, other = !k.ctx.isGM && r.actorId && r.actorId !== k.ctx.actor?.id ? game.actors.get(r.actorId)?.name : null;
    return `<div class="deck-row${i ? '' : ' hot'}">${ico({ ...r, icon: r.icon ?? k.list.find((a) => a.id === r.appId)?.icon })}<div class="tx"><b>${esc(r.title)}</b>${r.detail ? `<small>${esc(r.detail)}</small>` : ''}${other ? `<small class="as">As ${esc(other)}</small>` : ''}${r.waitsOn ? `<small class="wait">${esc(r.waitsOn)}</small>` : ''}</div>
      <div class="does">${r.extra.map((x, j) => btn(`${key}:x${j}`, x.run, `deck-link${x.tone ? ` t-${x.tone}` : ''}`, esc(x.label))).join('')}${btn(key, r.open, i ? 'deck-link' : 'deck-act', `${esc(r.action)}${i ? fa('fa-solid fa-chevron-right') : ''}`)}</div></div>`; };
  return `${head('fa-solid fa-bolt', 'Needs you', k.needs.length, 'yellow')}<div class="deck-wc">${k.needs.map(row).join('') || `<p class="deck-empty">${fa('fa-solid fa-check')}All caught up.</p>`}</div>`;
}
/** In progress (a GM: Step in). Stages and bars are the ones each module gave: nothing is made up. */
function workWidget(k, btn) {
  const gm = k.ctx.isGM, jobs = gm ? k.deals : k.waiting, now = Number(game.time?.worldTime) || 0;
  const job = (r) => { const key = `${r.appId}:${r.id}`, at = r.steps.findIndex((s) => s.state === 'now'), done = r.steps.filter((s) => s.state === 'done').length, full = filled(r.bar, now);
    const tone = r.waitsOn ? 'amber' : r.tone || 'cyan', state = at >= 0 ? r.steps[at].label : r.waitsOn ? 'Waiting' : '';
    const track = r.steps.length ? `<div class="deck-track" role="img" aria-label="${done + (at >= 0 ? 1 : 0)} of ${r.steps.length} stages">${r.steps.map((s) => `<i class="${s.state}" title="${esc(s.label)}"></i>`).join('')}</div>` : '';
    const bar = full === null ? '' : `<div class="deck-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(full * 100)}"><i style="width:${Math.max(1, Math.round(full * 100))}%"></i></div>`;
    return `<div class="deck-job ${tone}"><div class="top">${ico({ ...r, icon: r.icon ?? k.list.find((a) => a.id === r.appId)?.icon })}<b>${esc(r.title)}</b>${state ? `<span class="state">${esc(state)}</span>` : ''}</div>${track}${bar}
      <div class="bot"><span>${r.waitsOn ? `<small class="wait">${esc(r.waitsOn)}</small>` : ''}${r.detail ? `<small>${esc(r.detail)}</small>` : ''}</span>${r.steps.length ? `<span class="n">${done + (at >= 0 ? 1 : 0)} / ${r.steps.length}</span>` : ''}</div>
      <div class="does">${r.extra.map((x, j) => btn(`${key}:x${j}`, x.run, `deck-link${x.tone ? ` t-${x.tone}` : ''}`, esc(x.label))).join('')}${btn(key, r.open, 'deck-link', `${esc(r.action)}${fa('fa-solid fa-chevron-right')}`)}</div></div>`; };
  const news = gm ? [] : k.list.flatMap((a) => deckData.ask(a, 'news', k.ctx, []).map((n) => ({ ...n, a })));
  const old = news.length ? `<button type="button" class="deck-more" data-deck-do="recent" aria-expanded="${recent}">${fa(`fa-solid ${recent ? 'fa-caret-down' : 'fa-caret-right'}`)}Recent<em>${news.length}</em></button>${recent ? `${news.map((n) => `<div class="deck-row done">${ico({ icon: n.icon ?? n.a.icon, tone: 'green' })}<div class="tx"><b>${esc(n.title)}</b>${n.detail ? `<small>${esc(n.detail)}</small>` : ''}</div><div class="does">${btn(`news:${n.a.id}:${n.id}`, n.open, 'deck-link', `Show me${fa('fa-solid fa-chevron-right')}`)}</div></div>`).join('')}${btn('news:away', () => { for (const a of new Set(news.map((n) => n.a))) a.putAway?.(); }, 'deck-btn', 'Got it')}` : ''}` : '';
  return `${head('fa-solid fa-wave-square', gm ? 'Step in' : 'In progress', jobs.length, 'cyan')}<div class="deck-wc">${jobs.map(job).join('') || `<p class="deck-empty">${gm ? 'No open deals. They run by themselves until you want in.' : 'Nothing under way.'}</p>`}${old}</div>`;
}
/** The three latest conversations: who, the last line, when, and whether it is new. The thread itself opens on a click. */
function mailWidget(k, btn, app) {
  const talks = k.list.flatMap((a) => deckData.ask(a, 'mail', k.ctx, []).map((t) => ({ key: `mail:${a.id}:${t.id}`, face: t.face ?? '', name: t.name, line: t.lines?.at(-1), when: t.when, fresh: t.fresh, open: t.open })));
  const notes = deckData.messages().map((m) => ({ key: `msg:${m.key}`, face: m.img ? `<img src="${esc(m.img)}" alt="">` : '', name: m.mine ? 'You' : m.from, line: { text: m.text, mine: m.mine }, when: m.at, fresh: 0, open: () => m.open?.() }));
  const all = [...talks, ...notes], n = all.reduce((x, t) => x + (Number(t.fresh) || 0), 0);
  const row = (t) => btn(t.key, t.open, `deck-talk${t.fresh ? ' fresh' : ''}`, `<span class="deck-face">${t.face || fa('fa-solid fa-user')}</span><span class="tx"><b>${esc(t.name)}</b><small>${t.line ? `${t.line.mine ? 'You: ' : ''}${esc(t.line.text)}` : 'No messages yet'}</small></span><span class="when"><small>${esc(t.when ?? '')}</small>${t.fresh ? `<i class="dot" aria-label="${t.fresh} new"></i>` : ''}</span>`, 'title="Open the conversation"');
  const book = k.list.find((a) => /^(contacts|cast)$/i.test(a.label ?? ''));
  return `${head('fa-solid fa-message', 'Messages', n, 'red')}<div class="deck-wc">${all.slice(0, 3).map(row).join('') || '<p class="deck-empty">No messages.</p>'}${book ? btn('mail:all', openApp(app, book), 'deck-link all', `${all.length > 3 ? `All ${all.length} conversations` : esc(book.label)}${fa('fa-solid fa-chevron-right')}`) : ''}</div>`;
}

/** Edit desktop, and while editing: Widgets, Layouts, Reset, Cancel, Save. */
function tools(root, l) {
  const b = (act, label, icon, cls = '') => `<button type="button" class="deck-btn ${cls}" data-deck-do="${act}">${icon ? fa(`fa-solid ${icon}`) : ''}<span>${label}</span></button>`;
  if (!editing) return b('edit', 'Edit desktop', 'fa-table-columns');
  const body = root.querySelector(':scope > .rcn-body'), names = { needs: 'Needs you', progress: 'In progress', stepin: 'Step in', mail: 'Messages' };
  const list = panel === 'widgets' ? ordered(body, l).map(({ el, id }) => { const shown = !l.off.includes(id); return `<button type="button" class="deck-btn ${shown ? 'on' : ''}" data-deck-do="toggle" data-id="${esc(id)}" aria-pressed="${shown}"><span>${esc(names[id] ?? titleOf(el))}</span><small>${shown ? 'On' : 'Hidden'}</small></button>`; }).join('')
    : panel === 'layouts' ? PRESETS.map((p) => `<button type="button" class="deck-btn" data-deck-do="preset" data-id="${p.id}"><span>${p.name}</span><small>${p.hint}</small></button>`).join('') : '';
  return `<span class="deck-hint">${fa('fa-solid fa-grip-vertical')} Drag a widget by its title, or use the arrows. The bell still lists everything that needs you.</span>
    ${b('widgets', 'Widgets', 'fa-plus')}${b('layouts', 'Layouts', 'fa-table-cells-large')}${b('reset', 'Reset', 'fa-rotate-left')}${b('cancel', 'Cancel', '')}${b('save', 'Save', 'fa-check', 'save')}
    ${list ? `<div class="deck-panel" role="group" aria-label="${panel === 'widgets' ? 'Widgets' : 'Layouts'}">${list}</div>` : ''}`;
}

/* ---------------- The sheet over the desktop: Applications, Find, Activity ---------------- */
function sheet(k, btn, app) {
  if (!veil) return '';
  const tile = (a) => { const n = k.counts.get(a.id); return btn(`veil:${a.id}`, () => { veil = null; app.visit(a.id); }, 'deck-tile', `${fa(a.icon ?? 'fa-solid fa-square')}<span>${esc(a.label)}</span>${n ? `<em>${n}</em>` : ''}`, `data-find="${esc(a.label.toLowerCase())}"`); };
  let title, inner;
  if (veil === 'apps') { title = 'Applications'; inner = `<div class="deck-grid">${k.rail.map(tile).join('')}</div>`; }
  else if (veil === 'find') {
    const talks = k.list.flatMap((a) => deckData.ask(a, 'mail', k.ctx, []).map((t) => btn(`find:${a.id}:${t.id}`, () => { veil = null; t.open?.(); }, 'deck-tile talk', `${fa('fa-solid fa-message')}<span>${esc(t.name)}</span>`, `data-find="${esc(String(t.name).toLowerCase())}"`)));
    title = 'Find'; inner = `<input type="search" class="deck-find" placeholder="An app or a conversation" aria-label="Find an app or a conversation" data-focus><div class="deck-grid">${k.rail.map(tile).join('')}${talks.join('')}</div><p class="deck-empty" hidden>No match.</p>`;
  } else {
    const line = (r) => `<div class="deck-row">${ico({ ...r, icon: r.icon ?? k.list.find((a) => a.id === r.appId)?.icon })}<div class="tx"><b>${esc(r.title)}</b>${r.detail ? `<small>${esc(r.detail)}</small>` : ''}${r.waitsOn ? `<small class="wait">${esc(r.waitsOn)}</small>` : ''}</div><div class="does">${btn(`act:${r.appId}:${r.id}`, () => { veil = null; return r.open(); }, 'deck-link', `${esc(r.action)}${fa('fa-solid fa-chevron-right')}`)}</div></div>`;
    const rest = k.ctx.isGM ? k.deals : k.waiting;
    title = 'Activity'; inner = `<h3 class="deck-label">Needs you</h3>${k.needs.map(line).join('') || '<p class="deck-empty">Nothing needs you.</p>'}${rest.length ? `<h3 class="deck-label">${k.ctx.isGM ? 'Step in' : 'In progress'}</h3>${rest.map(line).join('')}` : ''}`;
  }
  return `<section class="deck-modal" role="dialog" aria-modal="true" aria-label="${title}"><header><h2>${title}</h2><button type="button" class="deck-mbtn" data-deck-do="veil" data-id="" aria-label="Close">${fa('fa-solid fa-xmark')}</button></header>${inner}</section>`;
}

/** The picture behind everything, with the time of day and the weather the console already knows. */
function sky(root, doc) {
  if (!root.querySelector(':scope > .deck-fx')) { const fx = doc.createElement('div'); fx.className = 'deck-fx'; fx.setAttribute('aria-hidden', 'true'); root.prepend(fx); }
  const clock = clockOf(game.time?.worldTime), active = (m) => game.modules.get(m)?.active;
  const weather = weatherNow({ nc: active('simple-weather-night-city') ? get('simple-weather-night-city', 'nightCityRecords') : null, crew: active('pneuma-crewtools') ? get('pneuma-crewtools', 'calendarForecast') : null }, clock);
  root.dataset.phase = phaseOf(clock?.hour); root.dataset.wx = weather?.kind ?? '';
}

/* ---------------- Clicks, drags, keys ---------------- */
function wire(root, app) {
  if (root.dataset.deckWired) return; root.dataset.deckWired = '1';
  const again = () => guard(() => dress(app));
  root.addEventListener('click', (ev) => {
    if (ev.target.classList?.contains('deck-veil')) { veil = null; return again(); }
    const b = ev.target.closest?.('[data-deck-do]'); if (!b || !root.contains(b)) return;
    ev.preventDefault(); ev.stopPropagation();
    guard(() => act(b.dataset.deckDo, b.dataset.id ?? b.closest('[data-deck]')?.dataset.deck ?? null, root, app, again));
  });
  root.addEventListener('input', (ev) => {
    const f = ev.target.closest?.('.deck-find'); if (!f) return; ev.stopPropagation();
    const q = f.value.trim().toLowerCase(), box = f.closest('.deck-modal'); let n = 0;
    for (const t of box.querySelectorAll('[data-find]')) { const ok = t.dataset.find.includes(q); t.hidden = !ok; if (ok) n++; }
    box.querySelector('.deck-empty').hidden = n > 0;
  }, true);
  root.addEventListener('dragstart', (ev) => { const w = editing ? ev.target.closest?.('[data-deck]') : null; if (!w) return; dragId = w.dataset.deck; ev.dataTransfer.effectAllowed = 'move'; ev.dataTransfer.setData('text/plain', `deck:${dragId}`); ev.stopPropagation(); }, true);
  root.addEventListener('dragover', (ev) => { const w = dragId ? ev.target.closest?.('[data-deck]') : null; if (!w) return; ev.preventDefault(); ev.stopPropagation(); for (const x of root.querySelectorAll('.deck-target')) if (x !== w) x.classList.remove('deck-target'); w.classList.add('deck-target'); }, true);
  root.addEventListener('drop', (ev) => { const w = dragId ? ev.target.closest?.('[data-deck]') : null; if (!w) return; ev.preventDefault(); ev.stopPropagation(); const from = dragId; dragId = null; guard(() => { move(root, from, w.dataset.deck); again(); }); }, true);
  root.addEventListener('dragend', () => { dragId = null; for (const x of root.querySelectorAll('.deck-target')) x.classList.remove('deck-target'); }, true);
  root.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape' && (veil || editing)) { ev.stopPropagation(); ev.preventDefault(); if (veil) veil = null; else { editing = false; work = null; panel = null; } return again(); }
    if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'k') { ev.preventDefault(); ev.stopPropagation(); veil = 'find'; again(); root.querySelector('.deck-find')?.focus(); }
  }, true);
}
function move(root, from, to) {
  if (!work || !from || !to || from === to) return;
  const ids = ordered(root.querySelector(':scope > .rcn-body'), work).map((w) => w.id), a = ids.indexOf(from), b = ids.indexOf(to); if (a < 0 || b < 0) return;
  ids.splice(b, 0, ...ids.splice(a, 1));
  work.order = [...ids, ...work.order.filter((x) => !ids.includes(x))];
}
function act(what, id, root, app, again) {
  const body = root.querySelector(':scope > .rcn-body');
  switch (what) {
    case 'veil': veil = id || null; again(); if (veil === 'find') root.querySelector('.deck-find')?.focus(); return;
    case 'close': { const i = opened.indexOf(id); if (i >= 0) opened.splice(i, 1); if (app.here?.() === id) return void app.home(); break; }
    case 'recent': recent = !recent; again(); if (recent) root.querySelector('.deck-more[data-deck-do="recent"]')?.parentElement?.lastElementChild?.scrollIntoView({ block: 'nearest' }); return; // opened: bring its end up clear of the dock (0.21.3)
    case 'fold': { if (!id) return; const l = stored(); l.fold = flip(l.fold, id); return void save(l).then(again); }
    case 'edit': editing = true; work = stored(); panel = null; break;
    case 'cancel': editing = false; work = null; panel = null; break;
    case 'save': { const l = work; editing = false; work = null; panel = null; return void save(l).then(() => { again(); ui.notifications.info('Desktop saved for this browser.'); }); }
    case 'reset': work = clean(PRESETS[0]); break;
    case 'widgets': case 'layouts': panel = panel === what ? null : what; break;
    case 'preset': { const p = PRESETS.find((x) => x.id === id); if (p && work) work = clean(p); break; }
    case 'toggle': case 'off': {
      if (!work || !id) break;
      const shown = ordered(body, work).filter((w) => !work.off.includes(w.id));
      if (!work.off.includes(id) && shown.length <= 1) { ui.notifications.warn('Keep one widget on your desktop.'); break; }
      work.off = flip(work.off, id); break;
    }
    case 'wide': if (work && id) work.wide = flip(work.wide, id); break;
    case 'prev': case 'next': {
      if (!work || !id) break;
      const ids = ordered(body, work).map((w) => w.id), i = ids.indexOf(id), j = i + (what === 'next' ? 1 : -1);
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
  const head_ = app.element?.querySelector(':scope > .window-header'); if (!head_ || app.out) return;
  if (!head_.querySelector('.deck-size')) {
    const before = head_.querySelector('[data-action="toggleControls"]') ?? head_.querySelector('[data-action="close"]');
    for (const [key, icon, label] of SIZES) {
      const b = doc.createElement('button'); b.type = 'button'; b.className = `header-control icon fa-solid ${icon} deck-size`; b.dataset.size = key;
      b.dataset.tooltip = label; b.setAttribute('aria-label', label);
      b.addEventListener('click', (ev) => { ev.stopPropagation(); guard(() => resize(app, key, true)); });
      head_.insertBefore(b, before ?? null);
    }
    const now = get(ID, 'deck-size') ?? 'window'; if (now !== 'window') resize(app, now, false);
  }
  for (const b of head_.querySelectorAll('.deck-size')) b.classList.toggle('on', b.dataset.size === (get(ID, 'deck-size') ?? 'window'));
}
function resize(app, key, keep) {
  const W = window.innerWidth, H = window.innerHeight, side = document.getElementById('sidebar')?.getBoundingClientRect();
  const edge = side && side.left > W / 2 ? side.left : W, w = Math.min(1180, W - 40), h = Math.min(820, H - 40);
  app.setPosition(key === 'full' ? { left: 0, top: 0, width: W, height: H } : key === 'compact' ? { left: Math.max(0, edge - 420), top: 0, width: Math.min(420, W), height: H } : { width: w, height: h, left: Math.max(20, Math.round((W - w) / 2)), top: Math.max(20, Math.round((H - h) / 2)) });
  if (keep) game.settings.set(ID, 'deck-size', key).then(() => { for (const b of app.element?.querySelectorAll('.deck-size') ?? []) b.classList.toggle('on', b.dataset.size === key); });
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
        root.classList.remove('deck', 'editing'); for (const d of ['phase', 'wx', 'role']) delete root.dataset[d];
        for (const x of root.querySelectorAll('.deck-fx, .deck-mast, .deck-tabs, .deck-dock, .deck-veil, .deck-hero, .deck-create, .deck-tools, .deck-w, .deck-fold, .deck-ebar')) x.remove();
        for (const x of root.querySelectorAll('[data-deck], [data-deck-own]')) { x.style.order = ''; x.draggable = false; for (const a of ['data-deck', 'data-deck-own', 'data-deck-wide', 'data-deck-off', 'data-deck-fold']) x.removeAttribute(a); }
      }
      for (const x of doc.querySelectorAll('.deck-size')) x.remove();
    } catch (e) { console.error(`${ID} | deck`, e); }
  }
}
/** Deck failed: Classic for the rest of this session. The setting stays, so a reload tries Deck again. */
function fallBack(error) {
  if (!on) return; on = false; editing = false; work = null; veil = null;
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
