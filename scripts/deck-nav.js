/**
 * deck-nav.js — the ways around in Deck: which apps stand in the dock and in what order, the quick menu (a glance at your Agent,
 * beside the map), and the page "Customise shortcuts" for both. The dock and the quick menu are kept apart (deck-dock, deck-quick):
 * changing one never changes the other, nor the tabs and pins of Classic. Rules: deck-core.js.
 */
import { clockOf, feedWhen, filled, sortTabs, arrange, plural } from './console-core.js';
import { longDate } from './console-calendar.js';
import { deckData, consoleApi } from './console.js';
import { cleanDock, cleanQuick, pinsOf, pinColour, pinColumns, launcherOf, shift, PINS, COLOURS } from './deck-core.js';
import { THREAD } from './threads.js';
import * as mail from './deck-mail.js';
import { arrive } from './deck-people.js';
import { play } from './signals.js';

const ID = 'raven-os-interface-core', CLASSIC_TABS = 'raven-os-tabs', CALENDAR = 'raven-os-calendar';
export const SHORTCUTS = 'raven-os-shortcuts';
const esc = (t) => foundry.utils.escapeHTML(String(t ?? ''));
const fa = (cls) => `<i class="${esc(cls)}" aria-hidden="true"></i>`;
const get = (key) => { try { return game.settings.get(ID, key); } catch { return null; } };
const dockSaved = () => cleanDock(get('deck-dock')), quickSaved = () => cleanQuick(get('deck-quick'));
/** The first eight for somebody who never chose: what each side opens most. Apps that are not there are left out. */
const USUAL = Object.freeze({ gm: ['raven-os-fixer', 'raven-os-fixer-gigs', THREAD, 'raven-os-cast', 'raven-os-crew', 'pneuma-crewtools-payouts', CALENDAR, 'raven-os-fixer-merchants'], player: ['raven-os-fixer', 'raven-os-fixer-gigs', THREAD, 'raven-os-contacts', 'raven-os-fixer-shop', 'cpr-loadout-manager', 'raven-crew-hq', 'pneuma-crewtools-downtime'] });

/** Every app Deck offers as a destination, in the user's order. Messages is one here; Classic's own "Edit tabs" is not. */
export function appsOf(list, ctx) {
  const all = deckData.inOrder(list.filter((a) => a.id === THREAD || (a.id !== CLASSIC_TABS && a.id !== SHORTCUTS && deckData.inRail(a, ctx))));
  // Nothing chosen in Deck: the order of their tabs in Classic, and without one the usual first eight in front.
  const own = dockSaved().order, late = [...all.filter((a) => !a.bottom), ...all.filter((a) => a.bottom)], saved = { order: own.length ? own : deckData.order().length ? [] : USUAL[ctx.isGM ? 'gm' : 'player'] }; if (!saved.order.length) return late;
  const by = new Map(late.map((a) => [a.id, a])); if (own.length) return sortTabs([...by.keys()], own).map((id) => by.get(id));
  const front = saved.order.filter((id) => by.has(id)); return [...front, ...late.map((a) => a.id).filter((id) => !front.includes(id))].map((id) => by.get(id));
}
/** Those that stand in the dock. What is at the bottom of Classic's list (settings) starts out under Apps only. */
export function dockOf(apps) { const { order, off } = dockSaved(); return apps.filter((a) => (order.includes(a.id) ? !off.includes(a.id) : !a.bottom && !off.includes(a.id))); }
const pins = (apps, ctx, list) => pinsOf(apps.map((a) => a.id), quickSaved(), { classic: get('console-quick') ? deckData.quickIds(ctx, list) : [], usual: USUAL[ctx.isGM ? 'gm' : 'player'] });
/** The user's own colour for an app, or null. In Crew Tools' panel an icon without one keeps the panel's red; on the Agent card it gets one by its place. */
const ownColour = (id, saved = quickSaved()) => saved.colours[id] ?? deckData.colours()[id] ?? null;
const colourOf = (id, i, saved = quickSaved()) => ownColour(id, saved) ?? pinColour(id, i, {});

/* ---------------- Customise shortcuts ---------------- */
const page = { box: 'dock', dock: null, quick: null };
export function customise(box = 'dock') { page.box = box; page.dock = page.quick = null; return consoleApi.go(SHORTCUTS); }
function begin(apps, ctx, list) {
  page.dock ??= { order: apps.map((a) => a.id), off: apps.filter((a) => !dockOf(apps).includes(a)).map((a) => a.id) };
  page.quick ??= (() => { const now = pins(apps, ctx, list), saved = quickSaved(); return { pins: now, colours: Object.fromEntries(now.map((id) => [id, ownColour(id, saved)]).filter(([, c]) => c)) }; })();
}
function draw(ctx, ui) {
  const list = deckData.active(ctx), apps = appsOf(list, ctx), by = new Map(apps.map((a) => [a.id, a])); begin(apps, ctx, list);
  const quick = page.box === 'quick', d = page.dock, q = page.quick, redo = (fn) => () => { fn(); ui.redraw(); };
  for (const a of apps) if (!d.order.includes(a.id)) d.order.push(a.id);
  const order = (quick ? q.pins : d.order).filter((id) => by.has(id)), move = (id, way) => redo(() => { if (quick) q.pins = shift(order, order.indexOf(id), way); else d.order = [...shift(order, order.indexOf(id), way), ...d.order.filter((x) => !by.has(x))]; });
  const arrows = (a, i) => `<span class="dk-move">${ui.button(`up:${a.id}`, move(a.id, -1), 'dk-sq', fa('fa-solid fa-arrow-up'), `aria-label="Move ${esc(a.label)} earlier" title="Earlier"${i ? '' : ' disabled'}`)}${ui.button(`down:${a.id}`, move(a.id, 1), 'dk-sq', fa('fa-solid fa-arrow-down'), `aria-label="Move ${esc(a.label)} later" title="Later"${i < order.length - 1 ? '' : ' disabled'}`)}</span>`;
  const row = (id, i) => { const a = by.get(id);
    if (!quick) { const on = !d.off.includes(id); return `<div class="dk-row${on ? '' : ' off'}">${fa(a.icon ?? 'fa-solid fa-square')}<b>${esc(a.label)}</b>${ui.button(`show:${id}`, redo(() => { d.off = on ? [...d.off, id] : d.off.filter((x) => x !== id); }), `deck-btn${on ? '' : ' cyan'}`, on ? 'Take off the dock' : 'Put in the dock', `aria-label="${on ? 'Take' : 'Put'} ${esc(a.label)} ${on ? 'off' : 'in'} the dock"`)}${arrows(a, i)}</div>`; }
    const c = q.colours[id] ?? null;
    return `<div class="dk-row" style="--pin:${c ?? '#ff8a95'}">${fa(`${a.icon ?? 'fa-solid fa-square'} pin`)}<b>${esc(a.label)}</b><span class="dk-colours" role="group" aria-label="Colour of ${esc(a.label)}">${ui.button(`c:${id}:none`, redo(() => { delete q.colours[id]; }), `dk-dot none${c ? '' : ' on'}`, '', `title="No colour of its own" aria-label="No colour of its own" aria-pressed="${!c}"`)}${COLOURS.map(([name, hex]) => ui.button(`c:${id}:${hex}`, redo(() => { q.colours[id] = hex; }), `dk-dot${c === hex ? ' on' : ''}`, '', `style="--dot:${hex}" title="${name}" aria-label="${name}" aria-pressed="${c === hex}"`)).join('')}</span>${arrows(a, i)}${ui.button(`out:${id}`, redo(() => { q.pins = order.filter((x) => x !== id); }), 'dk-sq', fa('fa-solid fa-xmark'), `aria-label="Take ${esc(a.label)} off the launcher" title="Take it off"`)}</div>`; };
  const more = quick ? apps.filter((a) => !order.includes(a.id)) : [];
  const done = (said) => async () => { await said(); page.dock = page.quick = null; consoleApi.refresh(); };
  const save = async () => { await game.settings.set(ID, 'deck-dock', cleanDock(page.dock)); await game.settings.set(ID, 'deck-quick', cleanQuick(page.quick)); page.dock = page.quick = null; deckData.app()?.home(); return 'Your shortcuts are saved.'; };
  const seg = (id, label) => ui.button(`box:${id}`, redo(() => { page.box = id; }), `dk-tab${page.box === id ? ' on' : ''}`, label, `aria-pressed="${page.box === id}"`);
  return [`<div class="dk"><header class="dk-head"><h1>Customise shortcuts</h1><span>${ui.button('cancel', () => { page.dock = page.quick = null; deckData.app()?.home(); }, 'deck-btn', 'Cancel')}${ui.button('save', save, 'deck-act', 'Save')}</span></header>
    <div class="dk-tabs">${seg('dock', 'Dock')}${seg('quick', 'Icons on the map')}</div>
    <p class="dk-note">${quick ? `Up to ${PINS} icons under the RAVEN//OS button at the top left, one click away, each in a colour of your choice. The standalone Agent shows the same ones. The dock does not change.` : 'The order of your dock, and what stands in it. Home and Apps are always there. What does not fit is under Apps. The icons on the map do not change.'}</p>
    ${order.map(row).join('') || '<p class="deck-empty">No icons yet.</p>'}
    ${quick ? `<div class="dk-more">${order.length >= PINS ? `<span class="dk-note">All ${PINS} places are taken. Take one off to add another.</span>` : more.map((a) => ui.button(`add:${a.id}`, redo(() => { q.pins = [...order, a.id]; }), 'deck-btn', `${fa('fa-solid fa-plus')}<span>${esc(a.label)}</span>`)).join('')}</div>` : ''}
    <div class="dk-more">${ui.button('usual', done(() => game.settings.set(ID, quick ? 'deck-quick' : 'deck-dock', {})), 'deck-link', `Back to how the ${quick ? 'icons' : 'dock'} came`)}</div></div>`, ''];
}
export const shortcutsApp = () => ({ id: SHORTCUTS, label: 'Customise shortcuts', icon: 'fa-solid fa-sliders', order: 895, rail: false, page: 'drawn', draw });

/* ---------------- The quick menu: a glance at your Agent ---------------- */
let card = null, strip = null, runs = new Map(), leaving = null;
const RAVEN = '<svg viewBox="0 0 52 44" aria-hidden="true"><path fill="currentColor" d="M0 3 30 10 38 5 45 8 52 16 41 14 32 25 29 34 17 43 21 30 8 37 16 25 6 21 20 21 3 12 26 17Z"/></svg>';
/** The one job worth a glance: what waits for this user first, else what is due soonest. */
function oneJob({ needs, waiting, deals }, isGM) {
  const going = (isGM ? deals : waiting), due = (r) => r.bar?.to ?? Infinity;
  return needs[0] ?? [...going].sort((a, b) => due(a) - due(b))[0] ?? null;
}
function look() { const ctx = deckData.context(), list = deckData.active(ctx), rows = deckData.rowsOf(list, ctx), sorted = arrange(rows, ctx.actor?.id); return { ctx, list, sorted, counts: mail.counted(deckData.countAll(list, ctx, rows), sorted, ctx), job: oneJob(sorted, ctx.isGM), fresh: mail.unread(ctx) }; }
const short = (r) => (r.state === 'needs' ? r.action : r.bar?.to ? feedWhen(r.bar.to, Number(game.time?.worldTime) || 0) : r.waitsOn || r.steps.find((s) => s.state === 'now')?.label || '');
function cardHtml(k) {
  runs = new Map(); const btn = (key, fn, cls, inner, attrs = '') => { runs.set(key, fn); return `<button type="button" class="${cls}" data-go="${esc(key)}" ${attrs}>${inner}</button>`; };
  const clock = clockOf(game.time?.worldTime), apps = appsOf(k.list, k.ctx), by = new Map(apps.map((a) => [a.id, a])), saved = quickSaved(), r = k.job, at = r?.steps.findIndex((s) => s.state === 'now') ?? -1, full = r ? filled(r.bar, Number(game.time?.worldTime) || 0) : null;
  const job = r ? btn('job', () => { r.open(); }, 'dq-job', `<span class="top"><b>${esc(r.title)}</b><small class="${r.state === 'needs' ? 'yes' : ''}">${esc(short(r))}</small></span>${r.steps.length ? `<span class="deck-track">${r.steps.map((s) => `<i class="${s.state}"></i>`).join('')}</span>` : full !== null ? `<span class="deck-fill"><i style="width:${Math.max(2, Math.round(full * 100))}%"></i></span>` : ''}<span class="sub">${esc(r.state === 'needs' ? 'Needs you' : at >= 0 ? `${r.steps[at].label} · ${r.waitsOn || r.detail}` : r.waitsOn || r.detail)}</span>`, `title="${esc(r.detail || r.title)}"`) : '<p class="dq-calm">Nothing needs you right now.</p>';
  const pin = (id, i) => { const a = by.get(id), n = k.counts.get(id); return btn(`pin:${id}`, () => openPin(a, k.ctx), 'dq-pin', `${fa(a.icon ?? 'fa-solid fa-square')}<span>${esc(a.label)}</span>${n ? `<em>${n}</em>` : ''}`, `style="--pin:${colourOf(id, i, saved)}" aria-label="${esc(a.label)}${n ? `, ${n} new` : ''}"`); };
  const others = Math.max(0, k.sorted.needs.length - (r?.state === 'needs' ? 1 : 0));
  return `<header><span class="brand">${RAVEN}<span>RAVEN<b>//</b>OS</span></span><span>${btn('edit', () => customise('quick'), 'dq-sq', fa('fa-solid fa-sliders'), 'aria-label="Customise the quick menu" title="Customise"')}${btn('shut', () => {}, 'dq-sq', fa('fa-solid fa-xmark'), 'aria-label="Put your Agent away" title="Put away"')}</span></header>
    <div class="dq-clock">${clock ? `<b>${clock.time}</b><small>${esc(longDate())}</small>` : `<b>RAVEN</b>`}</div>
    <section class="dq-now"><div class="who"><b>${esc(k.ctx.isGM ? game.user.name : k.ctx.actor?.name ?? game.user.name)}</b>${btn('mail', () => mail.openInbox(), 'dq-mail', `${fa('fa-solid fa-message')}${k.fresh ? `${k.fresh} new` : 'No new messages'}`)}</div>${job}${others ? btn('more', () => { consoleApi.open(); }, 'dq-more', `${plural(others, 'more thing')} for you`) : ''}</section>
    <div class="dq-pins">${pins(apps, k.ctx, k.list).map(pin).join('')}</div>
    ${btn('unlock', unlock, 'dq-unlock', `${fa('fa-solid fa-lock')}<span>Unlock console</span>`)}`;
}
/** What a pin opens. Messages, Contacts and Cast start on their list; what fills the screen (the city map) needs no console. */
function openPin(a, ctx) { if (a.id === THREAD) return mail.openInbox(); arrive(true); return a.full ? a.open(ctx) : consoleApi.go(a.id); }
/** Opening the console from here looks like unlocking the phone: the card grows and fades while the console comes up. Nobody waits for it. */
function unlock() { const el = card; card = null; if (el) { el.classList.add('open'); el.querySelector('.dq-unlock i')?.classList.replace('fa-lock', 'fa-lock-open'); clearTimeout(leaving); leaving = setTimeout(() => el.remove(), 260); } consoleApi.open(); paintStrip(); }
function shut(focus = false) { card?.remove(); card = null; paintStrip(); if (focus) strip?.querySelector('.go')?.focus(); }
/** The card unfolds from the standalone Agent: under it, or over it where there is no room under it. */
function place() {
  const box = strip?.getBoundingClientRect(); if (!card || !box) return;
  const w = card.offsetWidth, h = card.offsetHeight, W = window.innerWidth, H = window.innerHeight, fit = (v, size, room) => Math.round(Math.max(8, Math.min(room - size - 8, v)));
  card.style.left = `${fit(box.left, w, W)}px`; card.style.top = `${fit(box.bottom + 8 + h <= H - 8 ? box.bottom + 8 : box.top - 8 - h, h, H)}px`;
}
function paintCard(k) { if (!card) return; const html = cardHtml(k); if (card.dataset.html === html) return; const had = card.contains(document.activeElement) ? document.activeElement?.dataset?.go : null; card.innerHTML = html; card.dataset.html = html; if (had) card.querySelector(`[data-go="${CSS.escape(had)}"]`)?.focus({ preventScroll: true }); place(); }
function openCard() {
  card = document.createElement('section'); card.id = 'deck-quick'; card.setAttribute('role', 'dialog'); card.setAttribute('aria-label', 'Your Agent at a glance');
  card.addEventListener('click', (ev) => { const b = ev.target.closest('[data-go]'); if (!b) return; ev.preventDefault(); ev.stopPropagation(); const key = b.dataset.go, fn = runs.get(key); if (key !== 'unlock') shut(key === 'shut'); Promise.resolve(fn?.()).catch((e) => console.error(`${ID} | quick menu`, e)); });
  card.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); shut(true); } });
  document.body.append(card); paintCard(look()); place(); paintStrip(); card.querySelector('.dq-unlock')?.focus({ preventScroll: true });
}
/* ---------------- On the map: icons in Crew Tools' panel, or the Agent on its own ---------------- */
let row = null;
/** The icons under the RAVEN//OS button, as in Classic but with Deck's own list: more of them, in rows. A second click on the open app closes the console. */
function paintRow(k) {
  const box = deckData.hud(); if (!box) return;
  if (!row) {
    row = document.createElement('div'); row.className = 'rcn-quick deck-pins'; row.setAttribute('role', 'group'); row.setAttribute('aria-label', 'Your RAVEN//OS shortcuts');
    row.addEventListener('click', (ev) => { const b = ev.target.closest('[data-pin]'); if (!b) return; ev.preventDefault(); const ctx = deckData.context(), a = deckData.active(ctx).find((x) => x.id === b.dataset.pin); if (!a) return; if (!a.full && consoleApi.here() === a.id && !deckData.app()?.out) return void consoleApi.close(); Promise.resolve(openPin(a, ctx)).catch((e) => console.error(`${ID} | shortcut`, e)); });
    row.addEventListener('contextmenu', (ev) => { ev.preventDefault(); ev.stopPropagation(); customise('quick'); });
  }
  if (row.parentElement !== box) box.append(row);
  const apps = appsOf(k.list, k.ctx), by = new Map(apps.map((a) => [a.id, a])), saved = quickSaved(), ids = pins(apps, k.ctx, k.list);
  const html = ids.map((id) => { const a = by.get(id), n = k.counts.get(id) ?? 0, c = ownColour(id, saved), t = `${a.label}${n ? `, ${n} waiting for you` : ''}`; return `<button type="button" data-pin="${esc(id)}" class="${n ? 'calls' : ''}${c ? ' tinted' : ''}"${c ? ` style="--tab:${c}"` : ''} title="${esc(t)}. Right-click to change your icons." aria-label="${esc(t)}">${fa(a.icon ?? 'fa-solid fa-square')}</button>`; }).join('');
  if (row.dataset.html !== html) { row.innerHTML = html; row.dataset.html = html; row.style.setProperty('--n', pinColumns(ids.length)); } row.hidden = !html;
}
/** The standalone Agent: one button that opens the console at once, one line with what is new that unfolds the card. It can be dragged anywhere. */
function paintStrip(k = look()) {
  if (!strip) return;
  const n = k.sorted.needs.length, html = `<button type="button" class="go" data-a="go" title="Open RAVEN//OS" aria-label="Open RAVEN//OS${n ? `, ${plural(n, 'thing')} for you` : ''}">${RAVEN}<span>RAVEN<b>//</b>OS</span>${n ? `<em>${n}</em>` : ''}</button><button type="button" class="more" data-a="card" aria-expanded="${!!card}" title="Your Agent at a glance" aria-label="Your Agent at a glance"><span class="n${k.fresh ? ' new' : ''}">${fa('fa-solid fa-message')}${k.fresh || ''}</span><span class="t">${esc(k.job ? k.job.title : 'All quiet')}</span>${fa(`fa-solid ${card ? 'fa-chevron-up' : 'fa-chevron-down'}`)}</button>`;
  if (strip.dataset.html !== html) { const had = strip.contains(document.activeElement) ? document.activeElement.dataset.a : null; strip.innerHTML = html; strip.dataset.html = html; if (had) strip.querySelector(`[data-a="${had}"]`)?.focus({ preventScroll: true }); }
}
function seat() {
  if (!strip) return; const at = get('launcher-at') ?? {}, W = window.innerWidth, H = window.innerHeight, w = strip.offsetWidth, h = strip.offsetHeight;
  const left = ['#pneuma-crewtools-calendar', '#ui-left-column-2', '#ui-left-column-1', '#ui-left'].map((q) => document.querySelector(q)?.getBoundingClientRect()).filter((r) => r?.width && r.right < W / 2).reduce((m, r) => Math.max(m, r.right), 0);
  const x = Number.isFinite(at.x) ? at.x * W : left + 12, y = Number.isFinite(at.y) ? at.y * H : 10;
  strip.style.left = `${Math.round(Math.max(4, Math.min(W - w - 4, x)))}px`; strip.style.top = `${Math.round(Math.max(4, Math.min(H - h - 4, y)))}px`; place();
}
function agentOn() {
  if (strip) return;
  strip = document.createElement('div'); strip.id = 'deck-agent'; strip.setAttribute('role', 'group'); strip.setAttribute('aria-label', 'RAVEN//OS');
  let from = null, moved = false;
  strip.addEventListener('pointerdown', (ev) => { if (ev.button) return; const r = strip.getBoundingClientRect(); from = { x: ev.clientX - r.left, y: ev.clientY - r.top, sx: ev.clientX, sy: ev.clientY }; moved = false; });
  strip.addEventListener('pointermove', (ev) => { if (!from || !(ev.buttons & 1)) return; if (!moved && Math.hypot(ev.clientX - from.sx, ev.clientY - from.sy) < 6) return; if (!moved) { moved = true; strip.setPointerCapture?.(ev.pointerId); } strip.style.left = `${ev.clientX - from.x}px`; strip.style.top = `${ev.clientY - from.y}px`; place(); });
  strip.addEventListener('pointerup', () => { if (moved) { const r = strip.getBoundingClientRect(); game.settings.set(ID, 'launcher-at', { x: r.left / window.innerWidth, y: r.top / window.innerHeight }).then(seat); setTimeout(() => { moved = false; }); } from = null; });
  strip.addEventListener('click', (ev) => { const b = ev.target.closest('[data-a]'); if (!b) return; ev.preventDefault(); ev.stopPropagation(); if (moved) return; if (b.dataset.a === 'go') { shut(); deckData.toggle(); } else if (card) shut(); else openCard(); });
  strip.addEventListener('contextmenu', (ev) => { ev.preventDefault(); customise('quick'); });
  document.body.append(strip);
}
/** Draw whichever launcher this user has, and take the other one away: never two at once. */
let heard = null;
export function paintQuick() {
  const k = look(); if (k.ctx.isGM && heard !== null && k.fresh > heard) play('message'); heard = k.fresh; // a player hears it when the line arrives (console-message.js)
  const kind = launcherOf(get('launcher') ?? 'auto', deckData.strip());
  document.documentElement.classList.toggle('ros-agent', kind === 'agent'); deckData.inStrip(kind !== 'agent');
  if (kind === 'agent') { const fresh = !strip; agentOn(); paintStrip(k); if (fresh) seat(); paintCard(k); } else { card?.remove(); card = null; strip?.remove(); strip = null; paintRow(k); }
}
const again = () => { if (strip) seat(); };
window.addEventListener('resize', again);
export function stopNav() { card?.remove(); card = null; strip?.remove(); strip = null; row?.remove(); row = null; document.documentElement.classList.remove('ros-agent'); deckData.inStrip(true); deckData.onPaint(null); }
