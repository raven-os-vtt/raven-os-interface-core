/**
 * console.js — the RAVEN//OS console: one window that shows what needs you and opens everything else.
 *
 * It keeps no records of its own. Every redraw asks the registered apps what is going on, so a missed message can
 * never hide unfinished work, and reading one never clears it. Each app decides what its own user may see. Acting on
 * something happens in the app that owns it: a row opens that app at the right place.
 *
 * Tabs open inside the console. The window that belongs to a tab stays its owner's window, untouched: the console lays it
 * exactly over its own page area, hides its title bar and moves it along ("docked"). So this works for windows that are
 * not ours too, and nothing of their code or styles is changed. "Own window" lets it go again.
 *
 * On a second screen (the PopOut! module) the console takes its docked windows along: their elements move into that page
 * with it, and so do the small dialogs that a click there opens. Closing or popping in brings everything back.
 */
import { clockOf, phaseOf, PHASE_LABEL, weatherIcon, skySVG, cleanRow, arrange, countNeeds, plural, names, monthBy, filled, feedWhen, feedTone, cleanTabs, sortTabs, moveTab } from './console-core.js';
import { builtIns, people, first, characterOf } from './console-apps.js';
import { dayNames, month, notesOn, today, comingUp, calendarTools, weather, degrees, spellText, longDate, moveTime, setTime, undoTime, STEPS, canNote, addNote, removeNote } from './console-calendar.js';
import { ofUser, ofActor } from './crews.js';
import { startMessages } from './console-message.js';
import { registerFeed, feed, post, unpost, postDialog, generate } from './console-feed.js';

const ID = 'raven-os-interface-core', KEEP = 20, SMALL = 10;
const { ApplicationV2, DialogV2 } = foundry.applications.api;
const esc = (t) => foundry.utils.escapeHTML(String(t ?? ''));
const HQ_APP = 'raven-crew-hq', CREW_PAGE = 'raven-os-crew', CALENDAR = 'raven-os-calendar', TABS = 'raven-os-tabs';
const apps = new Map();
const messages = [];
let app = null, hudBtn = null, hudBox = null, warned = new Set(), painted = null;
const windowOf = (id) => { const w = id ? foundry.applications.instances.get(id) : null; return w?.rendered && w.element?.isConnected ? w : null; };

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
/** What waits, by app: rows that need the user, and what an app counts by itself (`badge`: unread messages). */
function countAll(list, ctx, rows) { const n = countNeeds(rows); for (const a of list) { const b = Number(ask(a, 'badge', ctx, 0)); if (b > 0) n.set(a.id, (n.get(a.id) ?? 0) + b); } return n; }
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
  if (app.out && !app.out.closed) { app.out.focus(); app.render(); return app; }
  app.fresh = !app.rendered;
  const width = Math.min(1180, window.innerWidth - 40), height = Math.min(820, window.innerHeight - 40);
  app.opening = app.render({ force: true, ...(app.fresh && !app.placed ? { position: { width, height } } : {}) }).then(() => { app.placed = true; app.bringToFront(); });
  return app;
}

/** Escape on the main screen closes every window. What stands on a second screen stays: PopOut! does this for the console, this for
 *  what is docked in it. Another module may have put a `close` of its own on the window: that one is kept, inside ours. */
const guards = new Map();
function guard(w) {
  if (guards.has(w)) return;
  const own = Object.getOwnPropertyDescriptor(w, 'close'), before = w.close;
  const close = function (options, ...rest) { return options?.closeKey || game.keyboard.downKeys.has('Escape') ? Promise.resolve(this) : before.call(this, options, ...rest); };
  guards.set(w, { own, close }); w.close = close;
}
function unguard(w) {
  const g = guards.get(w); guards.delete(w); if (!g || w.close !== g.close) return;
  if (g.own) Object.defineProperty(w, 'close', g.own); else delete w.close;
}

/* ---------------- The window ---------------- */
class RavenConsole extends ApplicationV2 {
  static DEFAULT_OPTIONS = {
    id: 'raven-os-console', classes: ['ros', 'ros-console'], tag: 'div',
    window: { title: 'RAVEN//OS — Console', icon: 'fa-solid fa-crow', resizable: true },
    position: { width: 1180, height: 820 },
    actions: { run: RavenConsole.#run, fold: RavenConsole.#fold, forget: RavenConsole.#forget },
  };
  fresh = true; placed = false; status = '';
  /** Buttons whose work is still going on: a second click does nothing. The rest stays usable. */
  busy = new Set();
  /** What each button on screen does, by key. Rebuilt on every redraw. */
  runs = new Map();
  /** What each field on a drawn page does with what is typed or picked in it, by key. Rebuilt on every redraw. */
  fields = new Map();
  /** The HTML each part shows now: a part is only replaced when it really changed, so nothing flickers or loses its scroll. */
  shown = {};
  /** The page on screen: { app } for one the console draws, { app, win } for a docked window. null is Home. */
  page = null;
  /** Windows the console holds: id -> { app, left, top, width, height } (where each was before). Only one shows; the others are put away. */
  held = new Map();
  /** When a button last ran: a window that opens right after it belongs to that click. */
  clicked = 0;
  /** The browser window the console is in when it is popped out, whether it has arrived there, and when it was last clicked. */
  out = null; there = false; outClick = 0;
  /** Dialogs that opened from a click out there, shown over the console. */
  over = new Set();
  /** The month and day on the calendar page. */
  month = null; day = null;
  #watch = null; #narrow = new Map();
  /** Some windows place themselves again after opening: put the docked one back whenever its own style changes. */
  #still = new MutationObserver(() => this.#glue());

  #button(key, run, cls, inner, attrs = '') { this.runs.set(key, run); return `<button type="button" class="${cls}" data-action="run" data-run="${esc(key)}" ${attrs}>${inner}</button>`; }

  async _renderHTML() {
    this.runs.clear(); this.fields.clear();
    const ctx = context(), list = active(ctx), rows = rowsOf(list, ctx), counts = countAll(list, ctx, rows), sorted = arrange(rows, ctx.actor?.id);
    if (this.page && !this.page.win && !list.some((a) => a.id === this.page.app)) this.page = null;
    const mine = this.page && !this.page.win ? apps.get(this.page.app) : null, own = mine?.page ?? null;
    const [main, side] = this.#beside(ctx) ? ['', this.#crewSide(ctx, list)] : this.page?.win ? ['', ''] : typeof mine?.draw === 'function' ? this.#drawn(mine, ctx) : own === 'crew' ? this.#crewPage(ctx, list) : own === 'calendar' ? this.#calendarPage(ctx, list) : [ctx.isGM ? this.#gmMain(ctx, list, sorted) : this.#playerMain(ctx, list, sorted), this.#side(ctx, list)];
    return { head: this.#head(ctx, sorted), rail: this.#rail(ctx, list, counts), main, side, bar: this.page?.win ? this.#bar() : '', foot: esc(this.status) };
  }

  _replaceHTML(parts, content) {
    let root = content.querySelector('.rcn-root');
    if (!root) {
      this.shown = {};
      content.innerHTML = `<div class="ros-root rcn-root"><header class="rcn-head" data-part="head"></header><div class="rcn-body"><nav class="rcn-rail" data-part="rail" aria-label="Apps"></nav>
        <main class="rcn-main ros-scroll" data-part="main"></main><aside class="rcn-side ros-scroll" data-part="side"></aside><div class="rcn-page"><div class="rcn-bar" data-part="bar"></div><div class="rcn-slot"></div></div></div><footer class="rcn-foot" data-part="foot" role="status"></footer></div>`;
      root = content.querySelector('.rcn-root');
      for (const type of ['input', 'change']) root.addEventListener(type, (ev) => this.#typed(ev));
      root.addEventListener('dragover', (ev) => { if (this.#dropsOn()) ev.preventDefault(); }); root.addEventListener('drop', (ev) => this.#dropped(ev));
      this.#watch?.disconnect(); this.#watch = new ResizeObserver(() => this.#glue()); this.#watch.observe(root.querySelector('.rcn-slot')); // it also sees changes in a popped-out page
      root.addEventListener('keydown', (ev) => { const f = ev.key === 'Enter' && !ev.shiftKey && !ev.isComposing ? ev.target?.closest?.('[data-enter]') : null; if (!f) return; ev.preventDefault(); root.querySelector(`[data-run="${CSS.escape(f.dataset.enter)}"]`)?.click(); });
      this.#dragTabs(root);
      const sheet = (ev) => { if (!ev.target?.closest?.('[data-sheet]')) return; ev.preventDefault(); context().actor?.sheet.render(true); };
      root.addEventListener('dblclick', sheet); root.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') sheet(ev); });
    }
    const at = () => root.ownerDocument.activeElement, was = root.contains(at()) ? at() : null, focus = was?.dataset?.run ?? null;
    // A field someone is typing in: what they typed, and where the cursor is, come back after the redraw.
    const typing = was?.dataset?.field ? { key: was.dataset.field, text: /^(INPUT|TEXTAREA)$/.test(was.tagName) && was.type !== 'checkbox' && was.value !== was.defaultValue ? was.value : null, from: was.selectionStart ?? null, to: was.selectionEnd ?? null } : null;
    for (const [part, html] of Object.entries(parts)) {
      if (this.shown[part] === html) continue;
      root.querySelector(`[data-part="${part}"]`).innerHTML = html; this.shown[part] = html;
    }
    if (focus && !root.contains(at())) root.querySelector(`[data-run="${CSS.escape(focus)}"]`)?.focus({ preventScroll: true });
    const first_ = root.querySelector('[data-focus]'); if (first_) { first_.removeAttribute('data-focus'); first_.focus({ preventScroll: true }); }
    if (typing && !root.contains(at())) { const el = root.querySelector(`[data-field="${CSS.escape(typing.key)}"]`); if (el) { if (typing.text !== null) el.value = typing.text; el.focus({ preventScroll: true }); try { if (typing.from !== null) el.setSelectionRange(typing.from, typing.to); } catch { /* not a text field */ } } }
    root.dataset.page = this.page && !this.page.win ? this.page.app : '';
    root.classList.toggle('folded', folded()); root.classList.toggle('paged', !!this.page); root.classList.toggle('docked', !!this.page?.win); root.classList.toggle('beside', this.#beside(context()));
    this.#glue();
    if (this.fresh) { this.fresh = false; root.classList.remove('boot'); void root.offsetWidth; root.classList.add('boot'); }
  }

  /** The city as it is in the campaign right now, and who you are in it. */
  #head(ctx, { needs, deals }) {
    const clock = clockOf(game.time?.worldTime), phase = phaseOf(clock?.hour), wx = weather();
    const box = clock ? this.#button('clock', () => this.go(CALENDAR), 'rcn-clock', `<b>${clock.time}</b><span>${esc(longDate())}</span><span class="wx">${PHASE_LABEL[phase]}${wx ? `, ${esc(wx.name.toLowerCase())}` : ''}</span>`, `title="Open the calendar" aria-label="${esc(clock.date)}, ${clock.time}. Open the calendar"`) : '';
    const need = needs.length === 1 ? needs[0].title : needs.length ? `${plural(needs.length, 'thing')} need you` : 'Nothing needs you right now';
    let who, sub, mark, face = '', sheet = '';
    if (ctx.isGM) {
      const players = people().flatMap((s) => s.members), on = players.filter((m) => m.user.active).length;
      mark = 'Game master'; who = 'Night City is yours'; sub = `${on} of ${plural(players.length, 'player')} online${deals.length ? `. ${plural(deals.length, 'thing')} open` : ''}`;
    } else {
      const a = ctx.actor, role = a?.system?.roleInfo?.activeRole, crew = a ? ofActor(a.id)[0] : ofUser(game.user.id)[0];
      mark = crew?.name ?? 'No crew'; who = a?.name ?? game.user.name; sub = a ? role || 'No role set' : 'You have no character yet. Ask your GM to assign one.';
      if (a) { sheet = ` data-sheet tabindex="0" title="Double-click for ${esc(a.name)}'s sheet"`; face = `<img class="rcn-face" src="${esc(a.img)}" alt="" data-sheet title="Double-click for ${esc(a.name)}'s sheet">`; }
    }
    return `<div class="rcn-sky">${skySVG({ phase, kind: wx?.kind, effect: wx?.effect })}</div><div class="rcn-shade"></div><div class="rcn-id">${face}<div class="rcn-who"><div class="rcn-mark">${esc(mark)}</div><h1${sheet}>${esc(who)}</h1><p>${esc(sub)}</p>
      <p class="rcn-need${needs.length ? ' on' : ''}">${esc(need)}${ctx.isGM && !needs.length ? '. The rest runs by itself.' : ''}</p></div>${box}</div>`;
  }

  /** A tab can be dragged to another place in the rail. The same with buttons, for a keyboard: the page "Edit tabs". */
  #dragTabs(root) {
    let held = null; const row = (ev) => ev.target?.closest?.('[data-tab]'), clean = () => { for (const el of root.querySelectorAll('.rcn-navrow.above, .rcn-navrow.below, .rcn-navrow.held')) el.classList.remove('above', 'below', 'held'); };
    const under = (ev, el) => { const b = el.getBoundingClientRect(); return ev.clientY > b.top + b.height / 2; };
    root.addEventListener('dragstart', (ev) => { const el = row(ev); if (!el) return; held = el.dataset.tab; el.classList.add('held'); ev.dataTransfer.effectAllowed = 'move'; ev.dataTransfer.setData('text/plain', ''); });
    root.addEventListener('dragover', (ev) => { const el = held && row(ev); if (!el) return; ev.preventDefault(); clean(); if (el.dataset.tab !== held) el.classList.add(under(ev, el) ? 'below' : 'above'); });
    root.addEventListener('drop', (ev) => { const el = held && row(ev), id = held; if (!el) return; ev.preventDefault(); ev.stopImmediatePropagation(); clean(); held = null; if (el.dataset.tab === id) return;
      const ids = movable().map((a) => a.id).filter((x) => x !== id), i = ids.indexOf(el.dataset.tab) + (under(ev, el) ? 1 : 0); putTab(id, ids[i] ?? null).catch((e) => console.error(`${ID} | tabs`, e)); });
    root.addEventListener('dragend', () => { held = null; clean(); });
  }

  /** The app on screen now, as the rail names it. null is Home. */
  here(ctx = context()) { const at = (this.page?.win ? dockApp(this.page.win, ctx)?.id : null) ?? this.page?.app ?? null; return at === HQ_APP && ctx.isGM ? CREW_PAGE : at; }
  /** Go to an app, as its line in the rail does. */
  visit(id) { const ctx = context(), a = active(ctx).find((x) => x.id === id); if (!a) return null; this.clicked = Date.now(); this.expect(); return a.page ? this.go(a.id) : this.#opener(a, () => this.#open(a, ctx))(); }
  #rail(ctx, list, counts) {
    const here = this.here(ctx), tabs = myTabs();
    const pins = strip()?.register ? quickIds(ctx, list) : null;
    const pin = (a) => { if (!pins) return ''; const on = pins.includes(a.id); return this.#button(`pin:${a.id}`, () => pinQuick(a), `rcn-pin${on ? ' on' : ''}`, '<i class="fa-solid fa-thumbtack" aria-hidden="true"></i>', `aria-pressed="${on}" aria-label="${esc(a.label)} under the RAVEN//OS button" title="${on ? 'Take it off the row under the RAVEN//OS button' : 'Put it under the RAVEN//OS button'}"`); };
    const item = (a) => { const n = counts.get(a.id); const tint = tabs.colours[a.id]; return `<div class="rcn-navrow"${a.bottom ? '' : ` draggable="true" data-tab="${esc(a.id)}"`}>${this.#button(`app:${a.id}`, a.page ? () => this.go(a.id) : this.#opener(a, () => this.#open(a, ctx)), `rcn-nav${here === a.id ? ' here' : ''}${tint ? ' tinted' : ''}`, `<i class="${esc(a.icon ?? 'fa-solid fa-square')}" aria-hidden="true"></i><span>${esc(a.label)}</span>${n ? `<em>${n}</em>` : ''}`, `aria-label="${esc(a.label)}${n ? `, ${n} waiting for you` : ''}" title="${esc(a.label)}"${tint ? ` style="--tab:${tint}"` : ''}${here === a.id ? ' aria-current="page"' : ''}`)}${pin(a)}</div>`; };
    const rail = inOrder(list.filter((a) => inRail(a, ctx)));
    return `${this.#button('home', () => this.home(), `rcn-nav${here ? '' : ' here'}`, '<i class="fa-solid fa-house" aria-hidden="true"></i><span>Home</span>', `aria-label="Home" title="Home"${here ? '' : ' aria-current="page"'}`)}${rail.filter((a) => !a.bottom).map(item).join('')}<div class="rcn-gap"></div>${rail.filter((a) => a.bottom).map(item).join('')}
      <button type="button" class="rcn-nav quiet" data-action="fold" aria-label="${folded() ? 'Show names' : 'Icons only'}" title="${folded() ? 'Show names' : 'Icons only'}"><i class="fa-solid ${folded() ? 'fa-angles-right' : 'fa-angles-left'}" aria-hidden="true"></i><span>Icons only</span></button>`;
  }

  #row(r, primary, ctx) {
    const other = !ctx.isGM && r.actorId && r.actorId !== ctx.actor?.id ? game.actors.get(r.actorId)?.name : null, key = `${r.appId}:${r.id}`, icon = r.icon ?? apps.get(r.appId)?.icon ?? 'fa-solid fa-circle';
    const full = filled(r.bar, Number(game.time?.worldTime) || 0);
    const track = r.steps.length ? `<div class="rcn-steps">${r.steps.map((s) => `<span class="${s.state}"${s.state === 'now' ? ' aria-current="step"' : ''}>${esc(s.label)}</span>`).join('')}</div>` : '';
    const bar = full === null ? '' : `<div class="rcn-bar2" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(full * 100)}"><i style="width:${Math.max(1, Math.round(full * 100))}%"></i></div>`;
    return `<div class="rcn-row ${r.state}${primary ? ' first hero' : ''}${r.tone ? ` t-${r.tone}` : ''}"><i class="rcn-ico ${esc(icon)}" aria-hidden="true"></i><div class="tx">${primary ? `<small class="kick">${esc(apps.get(r.appId)?.label ?? '')}</small>` : ''}<b>${esc(r.title)}</b>${r.detail ? `<span>${esc(r.detail)}</span>` : ''}${other ? `<span class="as">As ${esc(other)}</span>` : ''}</div>${r.waitsOn ? `<span class="rcn-waits">${esc(r.waitsOn)}</span>` : ''}
      <div class="rcn-does">${primary ? this.#button(key, r.open, 'ros-btn small rcn-go', esc(r.action)) : ''}${r.extra.map((x, i) => this.#button(`${key}:x${i}`, x.run, `ros-btn small${x.tone ? ` t-${x.tone}` : ''}`, esc(x.label))).join('')}${primary ? '' : this.#button(key, r.open, 'ros-btn small', esc(r.action))}</div>${track || bar ? `<div class="rcn-prog">${track}${bar}</div>` : ''}</div>`;
  }
  #list(title, cls, rows, ctx, { primary = false, empty = '' } = {}) {
    if (!rows.length && !empty) return '';
    return `<section><h2 class="ros-hd ${cls}">${title}</h2>${rows.map((r, i) => this.#row(r, primary && i === 0, ctx)).join('') || `<p class="ros-empty">${empty}</p>`}</section>`;
  }

  /** The row of figures. A tile leads somewhere through `run`, or through `page`, the id of a console page. */
  #tiles(ctx, list) {
    const tiles = list.flatMap((a) => ask(a, 'tiles', ctx, []).map((t) => ({ ...t, key: `tile:${a.id}:${t.id}`, run: t.page ? () => this.go(t.page) : t.run }))).sort((a, b) => (a.order ?? 500) - (b.order ?? 500));
    const menu = (t) => (t.menu?.length ? `<div class="rcn-pop" role="group" aria-label="${esc(t.menuTitle ?? t.label)}"><div class="hd">${esc(t.menuTitle ?? t.label)}</div>${t.menu.map((x) => this.#button(`${t.key}:${x.id}`, x.run, `it${x.on ? ' on' : ''}`, `${x.img ? `<img src="${esc(x.img)}" alt="">` : '<span class="ph"></span>'}<span>${esc(x.label)}</span>${x.on ? '<i class="fa-solid fa-check" aria-hidden="true"></i>' : ''}`)).join('')}</div>` : '');
    const tile = (t) => { const inner = `<small>${esc(t.label)}</small><b class="${esc(t.tone ?? '')}${String(t.value).length > 11 ? ' long' : ''}" title="${esc(t.value)}">${esc(t.value)}</b>${t.note ? `<small>${esc(t.note)}</small>` : ''}`; const box = t.run ? this.#button(t.key, t.run, 'rcn-tile', inner) : `<div class="rcn-tile">${inner}</div>`; return t.menu?.length ? `<div class="rcn-has">${box}${menu(t)}</div>` : box; };
    return tiles.length ? `<div class="rcn-tiles">${tiles.map(tile).join('')}</div>` : '';
  }
  #playerMain(ctx, list, { needs, waiting }) {
    const sort = (l) => l.sort((a, b) => (a.order ?? 500) - (b.order ?? 500));
    const spend = sort(list.flatMap((a) => ask(a, 'spend', ctx, []).map((t) => ({ ...t, key: `spend:${a.id}:${t.id}` }))));
    const links = list.flatMap((a) => ask(a, 'links', ctx, []).map((l) => ({ ...l, key: `link:${a.id}:${l.id}` })));
    return `${this.#tiles(ctx, list)}
      ${this.#list('Needs you', 'yellow', needs, ctx, { primary: true, empty: 'Nothing right now. New orders, gigs, Hand Offs and votes show up here.' })}
      ${this.#list('In progress', 'cyan', waiting, ctx)}
      ${this.#news(ctx, list)}
      ${spend.length ? `<section><h2 class="ros-hd cyan">Spend your hours</h2><div class="rcn-spend">${spend.map((s) => this.#button(s.key, s.run, 'rcn-pick', `<b>${esc(s.label)}</b><span>${esc(s.hint ?? '')}</span>`)).join('')}</div></section>` : ''}
      ${links.length ? `<section><h2 class="ros-hd amber">Your containers</h2><div class="rcn-spend">${links.map((l) => this.#button(l.key, l.run, 'rcn-pick stash', `<b><i class="${esc(l.icon ?? 'fa-solid fa-box-archive')}" aria-hidden="true"></i> ${esc(l.label)}</b><span>${esc(l.hint ?? '')}</span>`)).join('')}</div></section>` : ''}`;
  }
  /** What happened to this player lately, until they put it away. */
  #news(ctx, list) {
    const with_ = list.map((a) => [a, ask(a, 'news', ctx, [])]).filter(([, l]) => l.length); if (!with_.length) return '';
    return `<section class="rcn-newsbox"><h2 class="ros-hd"><span>Just happened</span>${this.#button('news:away', () => { for (const [a] of with_) a.putAway?.(); }, 'ros-mini', 'Got it')}</h2>${with_.flatMap(([a, l]) => l.map((n) => `<div class="rcn-row news"><i class="rcn-ico ${esc(n.icon ?? a.icon)}" aria-hidden="true"></i><div class="tx"><b>${esc(n.title)}</b>${n.detail ? `<span>${esc(n.detail)}</span>` : ''}</div>${this.#button(`news:${a.id}:${n.id}`, n.open, 'ros-btn small', 'Show me')}</div>`)).join('')}</section>`;
  }

  /** The players by crew, each with what every app has to say about them. */
  #crews(ctx, list) { return people().map((s) => ({ ...s, members: s.members.map((m) => ({ ...m, facts: list.flatMap((a) => ask(a, 'about', { ...ctx, user: m.user, actor: m.actor }, [])) })) })); }
  /** A GM's Home: the whole game at a glance, with everything that wants an answer on top. */
  #gmMain(ctx, list, { needs, deals }) {
    const has = (m, tag) => m.facts.some((f) => f.tag === tag);
    const crews = this.#crews(ctx, list).map((s) => {
      const who = (l) => names(l.map((m) => first(m.actor.name)), 4), on = s.members.filter((m) => m.user.active), base = s.members.filter((m) => has(m, 'base')), stuck = s.members.filter((m) => m.facts.some((f) => f.pressing)), idle = s.members.filter((m) => has(m, 'downtime'));
      const lines = [['Online', on, 'good', 'nobody'], ['Has something to do', stuck, 'hot'], ['Downtime to spend', idle, 'time'], ['In the base', base, 'base']].filter(([, l, , none]) => l.length || none).map(([t, l, tone, none]) => `<div class="${l.length ? tone : ''}"><dt>${t}</dt><dd>${esc(l.length ? who(l) : none)}</dd></div>`).join('');
      return this.#button(`crew:${s.name}`, () => this.go(CREW_PAGE), 'rcn-glance', `<b>${esc(s.name || 'The players')}</b><dl>${lines}</dl>`);
    }).join('');
    const soon = comingUp(14, 5, (y, m, d) => this.#datesOn(ctx, list, y, m, d));
    return `${this.#stir(ctx, list, 'home', '')}${this.#tiles(ctx, list)}
      ${this.#list('Needs you', 'yellow', needs, ctx, { primary: true, empty: 'Nothing. Everything runs by itself until you want in.' })}
      ${this.#list('Step in', 'cyan', deals, ctx)}
      ${crews ? `<section><h2 class="ros-hd cyan">The crews</h2><div class="rcn-glances">${crews}</div></section>` : ''}
      ${soon.length ? `<section><h2 class="ros-hd quiet">Coming up</h2>${soon.map((n, i) => this.#button(`soon:${i}:${n.id}`, n.open, 'rcn-soon', `<span>${esc(n.when)}</span><b>${esc(n.name)}</b>`)).join('')}</section>` : ''}`;
  }

  /* ---------------- A page an app draws itself ---------------- */
  /** `draw(ctx, tools)` gives [main, side] as HTML. A page that fails says so and leaves the console standing. */
  #drawn(a, ctx) {
    try { const [main = '', side = ''] = a.draw(ctx, this.#tools()) ?? []; return [main, side]; } catch (e) { console.error(`${ID} | console page ${a.id}`, e); return ['<p class="ros-empty">This page could not be drawn.</p>', '']; }
  }
  /** What a drawn page gets: buttons and fields that the console wires up, and a way to ask for a redraw. */
  #tools() {
    return { esc, button: (key, run, cls, inner, attrs = '') => this.#button(key, run, cls, inner, attrs), field: (key, fn) => { this.fields.set(String(key), fn); return `data-field="${esc(key)}"`; }, redraw: () => this.render(), clear: (key) => { const el = this.element?.querySelector(`[data-field="${CSS.escape(String(key))}"]`); if (el) { el.value = ''; el.defaultValue = ''; } }, say: (t) => { this.status = String(t ?? ''); } };
  }
  /**
   * A window that opens from a click here would show for a moment at its own place before the console has it: on a second screen that
   * is the other monitor. So for as long as such a window may still be on its way, it stays out of sight until it is docked.
   */
  expect() {
    const ctx = context(), ids = [...new Set(active(ctx).map((a) => (typeof a.dock === 'function' ? ask(a, 'dock', ctx, null) : a.dock)).filter((id) => id && !windowOf(id)))];
    let el = document.getElementById('rcn-expect'); if (!el) { el = document.createElement('style'); el.id = 'rcn-expect'; document.head.append(el); }
    el.textContent = ids.length ? `${ids.map((id) => `#${CSS.escape(id)}:not(.rcn-docked)`).join(', ')} { visibility: hidden !important; }` : '';
    clearTimeout(this.#soon); this.#soon = setTimeout(() => { el.textContent = ''; }, 3200);
  }
  #soon = null;

  /** Something was typed or picked in a field of a drawn page. A field listens for `change`, or for `input` when it says data-on="input". A line of text in answer becomes the status line. */
  async #typed(ev) {
    const el = ev.target?.closest?.('[data-field]'), fn = el ? this.fields.get(el.dataset.field) : null;
    if (!fn || (el.dataset.on ?? 'change') !== ev.type) return;
    try { const said = await fn(el.type === 'checkbox' ? el.checked : el.value, el); if (typeof said === 'string') { this.status = said; refresh(); } }
    catch (e) { console.error(`${ID} | console`, e); this.status = e?.message ?? 'That did not work.'; refresh(); }
  }
  #dropsOn() { const a = this.page && !this.page.win ? apps.get(this.page.app) : null; return typeof a?.drop === 'function' ? a : null; }
  /** Something from Foundry (an actor from the sidebar, say) was dropped on a drawn page that takes drops. */
  async #dropped(ev) {
    const a = this.#dropsOn(); if (!a) return;
    let data = null; try { data = JSON.parse(ev.dataTransfer?.getData('text/plain') ?? ''); } catch { return; }
    ev.preventDefault();
    try { const said = await a.drop(data, context()); if (typeof said === 'string') this.status = said; } catch (e) { console.error(`${ID} | console`, e); this.status = e?.message ?? 'That did not work.'; }
    refresh();
  }

  /** Is the HQ console docked with the base's state beside it (the GM's Crew HQ)? */
  #beside(ctx) { return ctx.isGM && this.page?.app === HQ_APP && !!this.page.win; }
  /** Beside the HQ console: the base at a glance, who is where, and what can be set off in it. */
  #crewSide(ctx, list) {
    const line = ({ user, actor, facts }) => { const base = facts.some((f) => f.tag === 'base'), rest = facts.filter((f) => f.pressing || f.tag === 'downtime'); return `<div class="rcn-mate${user.active ? '' : ' away'}"><span class="dot${user.active ? ' on' : ''}" title="${user.active ? 'Online' : 'Offline'}"></span>${this.#button(`who:${actor.id}:${user.id}`, () => { actor.sheet.render(true); }, 'rcn-name', esc(first(actor.name)), `title="${esc(`${actor.name}, played by ${user.name}`)}"`)}${base ? '<i class="fa-solid fa-warehouse" title="In the base" aria-label="In the base"></i>' : ''}<span class="facts">${rest.map((f) => `<span class="${f.pressing ? 'hot' : ''}">${esc(f.text)}</span>`).join('')}</span></div>`; };
    return `${this.#cards(ctx, list)}${this.#stir(ctx, list, 'crew', 'In the base')}${this.#crews(ctx, list).map((s) => `<section><h2 class="ros-hd cyan">${esc(s.name || 'The players')}</h2>${s.members.sort((a, b) => b.user.active - a.user.active).map(line).join('')}</section>`).join('')}`;
  }
  /** The Crew HQ page without the HQ module: everyone by crew. */
  #crewPage(ctx, list) {
    const person = ({ user, actor, facts }) => `<div class="rcn-person${user.active ? '' : ' away'}"><span class="dot${user.active ? ' on' : ''}" title="${user.active ? 'Online' : 'Offline'}"></span>${this.#button(`who:${actor.id}:${user.id}`, () => { actor.sheet.render(true); }, 'rcn-name', esc(first(actor.name)), `title="${esc(`${actor.name}, played by ${user.name}`)}"`)}
      <span class="facts">${facts.length ? facts.map((f) => `<span class="${f.pressing ? 'hot' : ''}">${esc(f.text)}</span>`).join('') : `<span>${user.active ? 'Nothing open' : 'Offline'}</span>`}</span></div>`;
    const sets = this.#crews(ctx, list), main = sets.map((s) => {
      const show = s.members.filter((m) => s.members.length <= SMALL || m.user.active || m.facts.some((f) => f.pressing)).sort((a, b) => b.user.active - a.user.active), rest = s.members.length - show.length;
      return `<section><h2 class="ros-hd cyan">${s.name ? esc(s.name) : 'The players'} right now</h2>${show.map(person).join('')}${rest ? `<p class="ros-note">${show.length ? `${rest} more offline.` : 'Nobody is online.'}</p>` : ''}</section>`;
    }).join('') || '<p class="ros-empty">No players with a character yet.</p>';
    return [main, `${this.#cards(ctx, list)}${this.#stir(ctx, list, 'crew', 'In the base')}`];
  }

  /** The weather of a day in words: what it is, how warm, and strange weather with its start and end. */
  #wx(w) { const s = spellText(w, { day: true }), t = degrees(w); return `<p class="ros-note">${esc([s ? s.text : w.name, t].filter(Boolean).join(' · '))}</p>${s?.gm ? `<p class="ros-note rcn-gmonly">${esc(s.gm)}</p>` : ''}`; }

  /** What the apps say falls on one day: goods arriving, dates of gigs. In the shape of a note. */
  #datesOn(ctx, list, y, m, d) {
    const from = Date.UTC(y, m, d) / 1000; return list.flatMap((a) => ask(a, 'dates', ctx, []).filter((x) => x.at >= from && x.at < from + 86400).map((x) => ({ id: `${a.id}:${x.id}`, name: x.name, open: x.open, at: x.at, app: true }))).sort((a, b) => a.at - b.at);
  }
  /** The Calendar page: the clock, one month, and the day you clicked beside it. Only a GM can change anything. */
  #calendarPage(ctx, list) {
    const now = today(); if (!now) return ['<p class="ros-empty">This world keeps no date.</p>', ''];
    this.month ??= { y: now.y, m: now.m }; this.day ??= { ...now };
    const { y, m } = this.month, { label, weeks } = month(y, m), sel = this.day, move = (by) => () => { this.month = by ? monthBy(this.month, by) : { y: now.y, m: now.m }; if (!by) this.day = { ...now }; this.render(); };
    const cell = (c) => { if (c) c.notes = [...c.notes, ...this.#datesOn(ctx, list, y, m, c.d)]; return (c ? this.#button(`day:${y}-${m}-${c.d}`, () => { this.day = { y, m, d: c.d }; this.render(); }, `rcn-day${c.today ? ' today' : ''}${c.past ? ' past' : ''}${sel.y === y && sel.m === m && sel.d === c.d ? ' sel' : ''}`,
      `<b>${c.d}</b>${c.weather ? `<i class="fa-solid ${weatherIcon(c.weather) || SKY[c.weather.kind]}" title="${esc(c.weather.name)}" aria-hidden="true"></i>` : ''}${c.notes.slice(0, 2).map((n) => `<span class="${n.app ? 'app' : ''}">${esc(n.name)}</span>`).join('')}${c.notes.length > 2 ? `<span>${c.notes.length - 2} more</span>` : ''}`,
      `aria-label="${c.d} ${esc(label)}${c.today ? ', today' : ''}${c.notes.length ? `, ${plural(c.notes.length, 'note')}` : ''}"`) : '<div class="rcn-day none"></div>'); };
    const undo = ctx.isGM ? undoTime() : null, clock = clockOf(game.time.worldTime);
    const top = `<div class="rcn-now"><div><small>In Night City it is</small><b>${esc(clock.time)}</b><span>${esc(longDate())}</span></div>${ctx.isGM ? `<div class="steps"><small>Move time on</small>${STEPS.map(([t, s]) => this.#button(`time:${s}`, () => moveTime(s), 'ros-btn small', `+${t}`)).join('')}${this.#button('time:set', setTime, 'ros-btn small set', 'Set…')}${undo ? this.#button('time:undo', undo.run, 'ros-btn small', esc(undo.label)) : ''}</div>` : ''}</div>`;
    const main = `${top}<div class="rcn-month"><h2>${esc(label)}</h2>${this.#button('cal:prev', move(-1), 'ros-btn small', '<i class="fa-solid fa-chevron-left" aria-hidden="true"></i>', 'aria-label="Month before"')}${this.#button('cal:now', move(0), 'ros-btn small', 'Today')}${this.#button('cal:next', move(1), 'ros-btn small', '<i class="fa-solid fa-chevron-right" aria-hidden="true"></i>', 'aria-label="Month after"')}</div>
      <div class="rcn-cal">${dayNames().map((d) => `<div class="wd">${esc(d)}</div>`).join('')}${weeks.flat().map(cell).join('')}</div>`;
    const on = [...notesOn(sel.y, sel.m, sel.d), ...this.#datesOn(ctx, list, sel.y, sel.m, sel.d)], its = month(sel.y, sel.m).weeks.flat().find((c) => c?.d === sel.d);
    const side = `<section><h2 class="ros-hd cyan">${sel.d} ${esc(month(sel.y, sel.m).label)}</h2>${its?.weather ? this.#wx(its.weather) : ''}${on.map((n) => `<div class="rcn-note${n.app ? ' app' : ''}">${this.#button(`note:${n.id}`, n.open, 'rcn-soon', `<b>${esc(n.name)}</b>${n.at ? `<span>${esc(clockOf(n.at).time)}</span>` : ''}`)}${n.text ? `<p>${esc(n.text)}</p>` : ''}${canNote() && !n.app ? this.#button(`drop:${n.id}`, () => removeNote(n), 'ros-mini bad', 'Remove') : ''}</div>`).join('') || '<p class="ros-empty">Nothing on this day.</p>'}${canNote() ? this.#button('cal:add', () => addNote({ ...sel }), 'ros-btn small set', 'Add a note…') : ''}</section>
      <section class="rcn-tools">${(ctx.isGM ? calendarTools() : []).map((t) => this.#button(`cal:${t.id}`, t.run, 'ros-btn small set', esc(t.label))).join('')}</section>`;
    return [main, side];
  }

  /** A heading that folds its part of the side column away. Folded, it says how much is in there. */
  #foldHead(id, title, cls, n, more = '') {
    const shut = shutParts().includes(id);
    return `<h2 class="ros-hd ${cls} rcn-foldhd">${this.#button(`fold:${id}`, () => foldPart(id), 'rcn-foldbtn', `<i class="fa-solid ${shut ? 'fa-caret-right' : 'fa-caret-down'}" aria-hidden="true"></i><span>${title}</span>${shut && n ? `<em>${n}</em>` : ''}`, `aria-expanded="${!shut}"`)}${shut ? '' : more}</h2>`;
  }
  /** Night City today: the weather by itself, and what a GM posted. */
  #city(ctx) {
    const now = Number(game.time?.worldTime) || 0, wx = weather(), odd = spellText(wx), lines = feed();
    const all = [...(wx ? [{ id: 'weather', tag: 'Weather', text: `${[odd ? odd.text : `${wx.name} over Night City`, degrees(wx)].filter(Boolean).join('. ')}.`, at: null }] : []), ...lines];
    const shut = shutParts().includes('city'), acts = ctx.isGM ? `<div class="rcn-feedacts">${this.#button('feed:post', () => postDialog(), 'rcn-act small', '<i class="fa-solid fa-pen" aria-hidden="true"></i><span>Post…</span>', 'title="Write a line everyone sees"')}${this.#button('feed:make', () => generate(), 'rcn-act small', '<i class="fa-solid fa-dice" aria-hidden="true"></i><span>Generate</span>', 'title="Make a line up and post it. Take it off with the × if you do not like it."')}</div>` : '';
    const line = (l) => `<div class="rcn-feed t-${feedTone(l.tag)}"><small>${esc(l.tag)}${l.at ? ` · ${esc(feedWhen(l.at, now))}` : ''}</small><p>${esc(l.text)}</p>${ctx.isGM && l.id !== 'weather' ? this.#button(`feed:x:${l.id}`, async () => { await unpost(l.id); return 'Taken off Night City today.'; }, 'rcn-x', '<i class="fa-solid fa-xmark" aria-hidden="true"></i>', `aria-label="Take this line off" title="Take this line off"`) : ''}</div>`;
    if (!all.length && !ctx.isGM) return '';
    return `<section class="city">${this.#foldHead('city', 'Night City today', 'amber', all.length)}${shut ? '' : acts}${shut ? '' : all.map(line).join('') || '<p class="ros-empty">Nothing yet. Post a headline or a rumour for the players.</p>'}</section>`;
  }
  /** Messages: conversations with people first (an app's `mail`), then lines that only this session knows. */
  #side(ctx, list) {
    const shut = shutParts().includes('mail'), talks = list.flatMap((a) => ask(a, 'mail', ctx, []).map((t) => ({ ...t, key: `mail:${a.id}:${t.id}` })));
    const talk = (t) => `<div class="rcn-msg${t.fresh ? ' fresh' : ''}">${this.#button(`${t.key}:who`, t.open, 'who', `${t.face}<b>${esc(t.name)}</b>${t.fresh ? `<em>${t.fresh} new</em>` : ''}<small>${esc(t.when)}</small>`, `title="Open the conversation"`)}${t.lines.map((l, i) => this.#button(`${t.key}:${i}`, t.open, `ros-bubble${l.mine ? ' mine' : ''}`, esc(l.text))).join('')}${t.can ? this.#button(`${t.key}:reply`, t.open, 'ros-mini reply', '<i class="fa-solid fa-reply" aria-hidden="true"></i> Reply') : ''}</div>`;
    const line = (m) => `<div class="rcn-msg${m.mine ? ' mine' : ''}"><div class="who">${m.img ? `<span class="rcn-av"><img src="${esc(m.img)}" alt=""></span>` : ''}<b>${esc(m.mine ? 'You' : m.from)}</b><small>${esc(m.at)}</small></div>${this.#button(`msg:${m.key}`, () => m.open?.(), `ros-bubble${m.mine ? ' mine' : ''}`, esc(m.text))}</div>`;
    const n = talks.length + messages.length, all = n ? talks.map(talk).join('') + messages.map(line).join('') : '<p class="ros-empty">No messages.</p>';
    return `${this.#city(ctx)}<section class="mail">${this.#foldHead('mail', 'Messages', 'cyan', n, n ? '<button type="button" class="ros-mini" data-action="forget" title="Take these off Home. What contacts wrote stays in Contacts.">Clear</button>' : '')}${shut ? '' : all}</section>
      ${ctx.isGM ? '' : this.#cards(ctx, list)}`;
  }
  /** What a GM can set off. `place` says on which page it sits. Without a title: a row of buttons, for the top of a page. */
  #stir(ctx, list, place, title) {
    const all = ctx.isGM ? list.flatMap((a) => ask(a, 'actions', ctx, []).filter((x) => (x.place ?? 'home') === place).map((x) => ({ ...x, key: `do:${a.id}:${x.id}` }))).sort((a, b) => (a.order ?? 500) - (b.order ?? 500)) : [];
    if (all.length && !title) return `<div class="rcn-acts" role="group" aria-label="Start something">${all.map((x) => this.#button(x.key, x.run, `rcn-act${x.on ? ' on' : ''}`, `<i class="${esc(x.icon ?? 'fa-solid fa-bolt')}" aria-hidden="true"></i><span>${esc(x.label)}</span>`)).join('')}</div>`;
    return all.length ? `<section><h2 class="ros-hd">${title}</h2>${all.map((x) => this.#button(x.key, x.run, `rcn-stir${x.on ? ' on' : ''}`, `<i class="${esc(x.icon ?? 'fa-solid fa-bolt')}" aria-hidden="true"></i><span>${esc(x.label)}</span>`)).join('')}</section>` : '';
  }
  #cards(ctx, list) {
    return list.map((a) => [a, ask(a, 'card', ctx, null)]).filter(([, c]) => c).map(([a, c]) => `<div class="ros-card rcn-card">${document.documentElement.classList.contains('ros-deck') ? `<h2 class="ros-hd cyan"><span>${esc(c.title)}</span></h2>` : `<b>${esc(c.title)}</b>`}<p>${esc(c.text)}</p>${c.alert ? `<p class="bad">${esc(c.alert)}</p>` : ''}${[c.button, c.more].map((b, i) => (b ? this.#button(`card:${a.id}:${i}`, this.#opener(b, b.run), 'ros-btn small set', esc(b.label)) : '')).join('')}</div>`).join('');
  }

  /* ---------------- Pages ---------------- */
  /** Over a docked window: what it is, and the way to let it go. */
  #bar() {
    const w = windowOf(this.page.win);
    return `<b>${esc(this.#beside(context()) ? apps.get(CREW_PAGE)?.label : (dockApp(this.page.win, context()) ?? apps.get(this.page.app))?.label ?? w?.title ?? '')}</b>${this.#button('undock', () => this.release(this.page?.win), 'ros-mini', '<i class="fa-solid fa-up-right-from-square" aria-hidden="true"></i> Own window', 'title="Take this out of the console, into a window of its own"')}`;
  }
  /** Open an app. Something half filled in (`keep`) is shown as it is: asking its owner to open it again would empty it. */
  #open(a, ctx) {
    const id = a.keep ? (typeof a.dock === 'function' ? a.dock(ctx) : a.dock) : null;
    return id && windowOf(id) ? this.dock(id, a.id) : a.open(ctx);
  }
  home() { this.#putAway(); this.page = null; this.render(); }
  /** One of the console's own pages. */
  go(appId) {
    if (!apps.get(appId)?.page) return;
    // A GM's Crew HQ is the HQ console itself, with the base's state beside it.
    const hq = appId === CREW_PAGE ? apps.get(HQ_APP) : null, ctx = context(); if (hq && ctx.isGM && active(ctx).includes(hq)) { this.clicked = Date.now(); return this.#open(hq, ctx); }
    this.#putAway(); this.page = { app: appId }; if (appId === CALENDAR) { this.month = null; this.day = null; } this.render();
  }
  #putAway() { windowOf(this.page?.win)?.element.classList.add('rcn-away'); }
  /** Put a window's element into the page the console is in. Its listeners come along; only its place changes. */
  #carry(w, doc = this.element.ownerDocument) {
    const el = w?.element; if (!el || el.ownerDocument === doc) return;
    doc.body.append(doc.adoptNode(el));
    if (doc === document) unguard(w); else guard(w);
  }
  /** Show a window inside the console. */
  dock(id, appId) {
    const w = windowOf(id); if (!w || !this.rendered || (this.minimized && !this.out)) return;
    if (this.page?.win !== id) this.#putAway();
    if (!this.held.has(id)) { const { left, top, width, height } = w.position; this.held.set(id, { left, top, width, height }); w.element.addEventListener('pointerdown', this.#touched, true); }
    if (w.minimized) w.maximize();
    this.#carry(w); this.#laid = null;
    this.page = { app: appId, win: id }; w.element.classList.add('rcn-docked'); w.element.classList.remove('rcn-away');
    this.#still.disconnect(); this.#still.observe(w.element, { attributes: true, attributeFilter: ['style'] });
    this.render().then(() => this.bringToFront());
  }
  #touched = () => { if (this.rendered) this.bringToFront(); };
  /** Take a window out of the console, back to the size it had. From a second screen it goes to the main one. */
  release(id) {
    const w = windowOf(id), was = this.held.get(id); this.held.delete(id); if (this.page?.win === id) this.#still.disconnect();
    if (w) { this.#carry(w, document); w.element.classList.remove('rcn-docked', 'rcn-away'); w.element.removeEventListener('pointerdown', this.#touched, true); }
    if (this.page?.win === id) { this.page = null; this.render(); }
    if (w && was) { const from = this.out ? { left: 60, top: 60 } : this.position; w.setPosition({ ...was, left: Math.max(0, (from.left ?? 0) + 60), top: Math.max(0, (from.top ?? 0) + 60) }); w.bringToFront(); }
  }
  /** What the docked window was last told about its place in a popped-out page. */
  #laid = null;
  /** Lay the docked window over the page area. Called whenever either could have moved. */
  #glue() {
    const id = this.page?.win; if (!id || !this.rendered || (this.out && !this.there)) return;
    const w = windowOf(id), slot = this.element?.querySelector('.rcn-slot'); if (!w || !slot || w.element.ownerDocument !== slot.ownerDocument) return;
    const b = slot.getBoundingClientRect(), p = w.position; if (b.width < 40 || b.height < 40) return;
    const at = { left: Math.round(b.left), top: Math.round(b.top), width: Math.round(b.width), height: Math.round(b.height) };
    w.element.style.setProperty('--rcn-room', `${at.width}px`); // Deck's Compact: never wider than the console (ros-deck.css)
    // Some windows keep a width of their own (Crew Tools' Downtime): those stand in the middle.
    const middle = (own) => ({ ...at, width: own, left: Math.round(at.left + Math.max(0, at.width - own) / 2) }), known = this.#narrow.get(id);
    if (this.there) return this.#glueOut(w, id, at, middle);
    const to = known && known < at.width ? middle(known) : at;
    if (Object.entries(to).every(([k, v]) => p[k] === v)) return;
    w.setPosition(to);
    const own = w.position.width; if (to === at && Number.isFinite(own) && own < at.width) { this.#narrow.set(id, own); w.setPosition(middle(own)); }
  }
  /** The same in a popped-out page. Foundry keeps every window within the size of the main screen, so the place is set by hand. */
  #glueOut(w, id, at, middle) {
    const key = `${id}:${at.left},${at.top},${at.width},${at.height}`;
    if (this.#laid !== key) {
      this.#laid = key; w.setPosition(at); // the window hears about its new size
      const own = w.position.width; if (!this.#narrow.has(id) && Number.isFinite(own) && own < Math.min(at.width, document.documentElement.clientWidth) - 1) this.#narrow.set(id, own);
    }
    const known = this.#narrow.get(id), to = known && known < at.width ? middle(known) : at, style = w.element.style;
    for (const [k, v] of Object.entries(to)) if (style[k] !== `${v}px`) style[k] = `${v}px`;
  }

  /* ---------------- On a second screen (PopOut!) ---------------- */
  /** PopOut! has opened a window for the console. What is docked waits, put away, until the console is there. */
  leaving(win) {
    this.out = win; this.there = false; this.#laid = null;
    for (const id of this.held.keys()) windowOf(id)?.element.classList.add('rcn-away');
  }
  /** The console stands in its own browser window now: everything it holds comes along. */
  arrived() {
    if (!this.out || this.element.ownerDocument === document) return;
    this.there = true; this.element.classList.add('rcn-out');
    this.out.addEventListener('pointerdown', () => { this.outClick = Date.now(); this.#dialogs(); }, true);
    this.out.addEventListener('resize', () => this.#glue());
    for (const id of this.held.keys()) this.#carry(windowOf(id));
    windowOf(this.page?.win)?.element.classList.remove('rcn-away'); this.render(); this.#glue();
  }
  /** The same for a dialog that a click out there opens: those already on the main screen stay in sight, a new one shows once it is out here. */
  #dialogs() {
    for (const d of document.querySelectorAll('.application.dialog')) d.classList.add('rcn-stays');
    document.body.classList.add('rcn-guest'); clearTimeout(this.#guest); this.#guest = setTimeout(() => document.body.classList.remove('rcn-guest'), 2500);
  }
  #guest = null;
  /** The console comes back, or closes: bring everything home first, that page is about to be gone. */
  back() {
    if (!this.out) return;
    document.body.classList.remove('rcn-guest');
    this.out = null; this.there = false; this.#laid = null; this.element?.classList.remove('rcn-out');
    for (const id of this.held.keys()) this.#carry(windowOf(id), document);
    for (const d of this.over) if (d.rendered && d.element) { this.#carry(d, document); d.element.classList.remove('rcn-over'); }
    this.over.clear();
  }
  /** A dialog that belongs to a click out there: show it there, in the middle, instead of on the main screen. The newest lies on top. */
  overlay(d) { this.over.add(d); this.#carry(d); d.element.classList.add('rcn-over'); d.element.style.setProperty('--rcn-z', 1000 + this.over.size); d.element.querySelector('[autofocus]')?.focus(); }

  _onPosition(position) { super._onPosition?.(position); this.#glue(); }
  bringToFront() { super.bringToFront(); windowOf(this.page?.win)?.bringToFront(); }
  async minimize() { this.#putAway(); return super.minimize(); }
  async maximize() { await super.maximize(); windowOf(this.page?.win)?.element.classList.remove('rcn-away'); this.#glue(); this.bringToFront(); }
  /** What was docked closes along, except something half filled in. */
  async close(options) {
    this.back(); const ids = [...this.held.keys()]; this.page = null;
    for (const id of ids) { const w = windowOf(id), owner = dockApp(id, context()), keep = w && owner?.keep ? ask({ id: owner.id, keep: () => owner.keep(w.element) }, 'keep', null, false) : false; if (keep) this.release(id); else { this.held.delete(id); w?.close({ animate: false }); } }
    this.#still.disconnect(); this.#watch?.disconnect(); this.#watch = null; this.shown = {};
    return super.close(options);
  }

  /** `full`: what opens fills the screen (a map), so the console gets out of its way. */
  #opener(what, run) { return what.full ? async () => { const said = await run(); if (!this.out) await this.close(); return said; } : run; }

  /** A button's own work may answer with a line of text: that becomes the status line. */
  static async #run(_ev, el) {
    const key = el.dataset.run, run = this.runs.get(key);
    if (!run || this.busy.has(key)) return;
    this.busy.add(key); this.clicked = Date.now(); this.expect();
    try { const said = await run(); if (typeof said === 'string') this.status = said; else this.status = ''; } catch (e) { console.error(`${ID} | console`, e); this.status = e?.message ?? 'That did not work.'; } finally { this.busy.delete(key); refresh(); }
    // Simple Calendar comes to the front whenever its data changes. Whoever clicked here is working here.
    if (/^(time:|cal:add|drop:)/.test(key)) for (const ms of [50, 500]) setTimeout(() => { if (this.rendered && !this.minimized && !this.out) this.bringToFront(); }, ms);
  }
  static async #fold() { await game.settings.set(ID, 'console-folded', !folded()); this.render(); }
  static async #forget() { messages.length = 0; const ctx = context(); for (const a of active(ctx)) await ask(a, 'clearMail', ctx, null); this.render(); }
}
/** The page "Edit tabs": every tab with its place, its colour and its pin. */
const SWATCH = Object.freeze([['Cyan', '#5ef6ff'], ['Yellow', '#fcee0a'], ['Green', '#3fffa8'], ['Amber', '#ffa940'], ['Purple', '#c79bff'], ['Red', '#ff4655']]);
function drawTabs(ctx, ui) {
  const list = movable(ctx), { colours, order } = myTabs(), pins = strip()?.register ? quickIds(ctx) : null;
  const paint = (id, c) => saveTabs((t) => { const next = { ...t.colours }; if (c) next[id] = c; else delete next[id]; return { colours: next }; });
  const row = (a, i) => { const c = colours[a.id], own = c && !SWATCH.some(([, h]) => h === c);
    return `<div class="rcn-tabrow"${c ? ` style="--tab:${c}"` : ''}><div class="move">${ui.button(`up:${a.id}`, () => putTab(a.id, list[i - 1].id), 'rcn-mv', '<i class="fa-solid fa-chevron-up" aria-hidden="true"></i>', `aria-label="Move ${esc(a.label)} up" title="Up"${i ? '' : ' disabled'}`)}${ui.button(`down:${a.id}`, () => putTab(a.id, list[i + 2]?.id ?? null), 'rcn-mv', '<i class="fa-solid fa-chevron-down" aria-hidden="true"></i>', `aria-label="Move ${esc(a.label)} down" title="Down"${i < list.length - 1 ? '' : ' disabled'}`)}</div>
      <i class="ic ${esc(a.icon ?? 'fa-solid fa-square')}" aria-hidden="true"></i><b>${esc(a.label)}</b>
      <div class="sw" role="group" aria-label="Colour of ${esc(a.label)}">${ui.button(`c:${a.id}:`, () => paint(a.id, null), `rcn-sw plain${c ? '' : ' on'}`, '', `title="The console's own colour" aria-label="The console's own colour" aria-pressed="${!c}"`)}${SWATCH.map(([n, h]) => ui.button(`c:${a.id}:${h}`, () => paint(a.id, h), `rcn-sw${c === h ? ' on' : ''}`, '', `style="--sw:${h}" title="${n}" aria-label="${n}" aria-pressed="${c === h}"`)).join('')}<label class="rcn-sw own${own ? ' on' : ''}" title="Any other colour"${own ? ` style="--sw:${c}"` : ''}><input type="color" value="${c ?? '#5ef6ff'}" aria-label="Any other colour for ${esc(a.label)}" ${ui.field(`c:${a.id}`, (v) => paint(a.id, v).then(() => undefined))}></label></div>
      ${pins ? ui.button(`p:${a.id}`, () => pinQuick(a), `ros-mini${pins.includes(a.id) ? ' cyan' : ''}`, `<i class="fa-solid fa-thumbtack" aria-hidden="true"></i> ${pins.includes(a.id) ? 'Pinned' : 'Pin'}`, `aria-pressed="${pins.includes(a.id)}" title="Under the RAVEN//OS button"`) : ''}</div>`; };
  const changed = order.length || Object.keys(colours).length;
  return [`<section><h2 class="ros-hd cyan">Your tabs</h2><p class="ros-note">Only for you, on every computer you sign in from. You can also drag a tab up or down on the left. Pinned tabs under the RAVEN//OS button follow this order and these colours.</p>${list.map(row).join('')}</section>
    ${changed ? ui.button('reset', async () => { await saveTabs(() => ({ order: [], colours: {} })); return 'Your tabs are back to how they came.'; }, 'ros-btn small rcn-reset', 'Back to how they came') : ''}`, ''];
}
/** The app whose window this is. Two apps can share one (Deals and Merchants): `showing` says which it is right now. */
const dockApp = (id, ctx) => active(ctx).find((a) => (typeof a.dock === 'function' ? ask(a, 'dock', ctx, null) : a.dock) === id && ask(a, 'showing', ctx, true)) ?? null;
const SKY = Object.freeze({ rain: 'fa-cloud-showers-heavy', haze: 'fa-smog', clear: 'fa-sun' });
const folded = () => { try { return game.settings.get(ID, 'console-folded') === true; } catch { return false; } };
/** The parts of the side column this browser has folded away ('city', 'mail'). */
const shutParts = () => { try { return String(game.settings.get(ID, 'console-shut') ?? '').split(',').filter(Boolean); } catch { return []; } };
async function foldPart(id) { const now = shutParts(); await game.settings.set(ID, 'console-shut', (now.includes(id) ? now.filter((x) => x !== id) : [...now, id]).join(',')); }

/* ---------------- Ways in ---------------- */
const strip = () => (game.modules.get('pneuma-crewtools')?.active ? game.modules.get('pneuma-crewtools').api?.hudShortcuts : null);
/* The row under the RAVEN//OS button: up to five apps of your own choice, one click away. Picked with the pins in the rail. */
/** The user's own order and colours for the tabs. */
const myTabs = () => { try { return cleanTabs(game.settings.get(ID, 'console-tabs')); } catch { return cleanTabs(null); } };
const inOrder = (list) => { const by = new Map(list.map((a) => [a.id, a])); return sortTabs([...by.keys()], myTabs().order).map((id) => by.get(id)); };
const saveTabs = (change) => { const t = myTabs(); return game.settings.set(ID, 'console-tabs', cleanTabs({ ...t, ...change(t) })); };
/** The tabs that can be moved, as they stand now. */
const movable = (ctx = context()) => inOrder(active(ctx).filter((a) => inRail(a, ctx) && !a.bottom));
/** Put a tab before another one, or at the end. Tabs that are not there now (a module that is off) are remembered after them. */
const putTab = (id, before) => { const all = sortTabs(movable().map((a) => a.id), myTabs().order), kept = myTabs().order.filter((x) => !all.includes(x)); return saveTabs(() => ({ order: [...moveTab(all, id, before), ...kept] })); };
const QUICK = 5, FIRST = Object.freeze({ gm: ['raven-os-fixer', 'raven-os-fixer-gigs', CREW_PAGE, 'pneuma-crewtools-payouts', CALENDAR], player: [HQ_APP, 'raven-os-fixer', 'cpr-loadout-manager', 'raven-os-fixer-gigs', CALENDAR] });
const inRail = (a, ctx) => (typeof a.rail === 'function' ? ask(a, 'rail', ctx, true) : a.rail) !== false && (a.page || typeof a.open === 'function');
/** Their ids, only those that are there now. Nothing chosen yet: a first set. */
function quickIds(ctx, list = active(ctx)) {
  let own; try { own = game.settings.get(ID, 'console-quick'); } catch { own = ''; }
  const ids = own ? own.split(',') : FIRST[ctx.isGM ? 'gm' : 'player'];
  const there = ids.filter((id) => list.some((a) => a.id === id && inRail(a, ctx))).slice(0, QUICK);
  return inOrder(list.filter((a) => there.includes(a.id))).map((a) => a.id); // in the order of the tabs
}
async function pinQuick(a) {
  const ids = quickIds(context()), on = ids.includes(a.id);
  if (!on && ids.length >= QUICK) return `Only ${QUICK} fit under the RAVEN//OS button. Take one off first.`;
  const next = on ? ids.filter((id) => id !== a.id) : [...ids, a.id];
  await game.settings.set(ID, 'console-quick', next.join(',') || '-'); paintButton();
  return on ? `${a.label} is off the row under the RAVEN//OS button.` : `${a.label} is under the RAVEN//OS button now.`;
}
/** A click on one: the console at that app. A second click on the one you are looking at closes it, unless it stands on another screen. */
async function openQuick(id) {
  const a = apps.get(id); if (!a) return;
  if (a.full) return void await a.open(context());
  if (app?.rendered && !app.out && !app.minimized && app.here() === id) return void app.close();
  openConsole(); if (app.minimized && !app.out) await app.maximize(); await app.opening; app.visit(id);
}
function paintButton() {
  if (!hudBtn) return void painted?.();
  const ctx = context(), list = active(ctx), counts = countAll(list, ctx, rowsOf(list, ctx)), n = [...counts.values()].reduce((a, b) => a + b, 0);
  hudBtn.innerHTML = `<i class="fa-solid fa-crow" aria-hidden="true"></i><span>RAVEN<b>//</b>OS</span>${n ? `<em>${n}</em>` : ''}`;
  hudBtn.title = n ? `RAVEN//OS console: ${plural(n, 'thing')} ${n === 1 ? 'needs' : 'need'} you` : 'RAVEN//OS console';
  hudBtn.classList.toggle('calls', n > 0);
  const { colours } = myTabs(), row = hudBox.querySelector('.rcn-quick'), html = quickIds(ctx, list).map((id) => { const a = apps.get(id), c = counts.get(id) ?? 0, t = `${a.label}${c ? `, ${c} waiting for you` : ''}`; return `<button type="button" data-quick="${esc(id)}" class="${c ? 'calls' : ''}${colours[id] ? ' tinted' : ''}"${colours[id] ? ` style="--tab:${colours[id]}"` : ''} title="${esc(t)}" aria-label="${esc(t)}"><i class="${esc(a.icon ?? 'fa-solid fa-square')}" aria-hidden="true"></i></button>`; }).join('');
  if (row.dataset.html !== html) { row.innerHTML = html; row.dataset.html = html; } row.hidden = !html;
  painted?.();
}
function addButton() {
  const s = strip();
  if (!s?.register || hudBtn) return;
  hudBox = document.createElement('div'); hudBox.className = 'rcn-hud';
  hudBtn = document.createElement('button'); hudBtn.type = 'button'; hudBtn.className = 'rcn-hudbtn';
  hudBtn.addEventListener('click', (ev) => { ev.preventDefault(); toggleConsole(); });
  const row = document.createElement('div'); row.className = 'rcn-quick'; row.setAttribute('role', 'group'); row.setAttribute('aria-label', 'Quick tabs');
  row.addEventListener('click', (ev) => { const b = ev.target.closest('[data-quick]'); if (!b) return; ev.preventDefault(); openQuick(b.dataset.quick).catch((e) => console.error(`${ID} | quick tab`, e)); });
  hudBox.append(hudBtn, row);
  try { s.register(ID, hudBox); s.subscribe?.(() => { ui.controls?.render({ reset: true }); painted?.(); }); } catch (e) { console.warn(`${ID} | console button`, e); hudBtn = null; }
  paintButton();
}
/** Open or close. A console on another screen is brought forward instead: it is closed there. */
function toggleConsole() { if (app?.rendered && !app.out) app.close(); else openConsole(); }

export function registerConsole(core) {
  game.settings.register(ID, 'console-quick', { scope: 'user', config: false, type: String, default: '' });
  game.settings.register(ID, 'console-folded', { scope: 'client', config: false, type: Boolean, default: false });
  game.settings.register(ID, 'console-shut', { scope: 'client', config: false, type: String, default: '' });
  game.settings.register(ID, 'console-tabs', { scope: 'user', config: false, type: Object, default: {}, onChange: () => refresh() });
  registerFeed(() => refreshOpen());
  game.settings.register(ID, 'console-at-login', { name: 'RAVEN_OS_CORE.console.login.name', hint: 'RAVEN_OS_CORE.console.login.hint', scope: 'client', config: true, type: Boolean, default: false });
  game.keybindings.register(ID, 'console', { name: 'RAVEN_OS_CORE.console.key', editable: [{ key: 'KeyO', modifiers: ['Shift'] }], onDown: () => { toggleConsole(); return true; } });
  for (const a of [...builtIns(core), ...(core.apps ?? [])]) apps.set(a.id, a);
  apps.set(TABS, { id: TABS, label: 'Edit tabs', icon: 'fa-solid fa-arrow-down-up-across-line', order: 890, page: 'drawn', bottom: true, draw: drawTabs });
}
export function startConsole() {
  addButton(); startMessages(take);
  if (game.settings.get(ID, 'console-at-login')) openConsole();
  setTimeout(refresh, 6000); // some modules read their own data a moment after the world is ready (Go-Bag's weights)
}
/** Open the console at one app, as its line in the rail does. */
async function goTo(id) { openConsole(); if (app.minimized && !app.out) await app.maximize(); await app.opening; app.visit(id); }
/** For the Deck interface (deck.js): what the console knows, to read. Classic itself does not use it. */
export const deckData = Object.freeze({ context, active, rowsOf, ask, countAll, inRail, inOrder, messages: () => [...messages], app: () => app,
  /** The box with the RAVEN//OS button in Crew Tools' strip, what is pinned under it in Classic, and the user's own colours for tabs. `onPaint`: hear about it when the button is drawn again. */
  hud: () => hudBox, win: () => (app?.page?.win ? windowOf(app.page.win)?.element ?? null : null),
  /** Whether Crew Tools shows its strip right now, and taking our box in or out of it (a user who wants the standalone Agent). */
  strip: () => !!hudBox && strip()?.isAvailable?.() === true, inStrip: (on) => { const s = strip(); if (hudBox && s && on !== hudBox.isConnected) try { if (on) s.register(ID, hudBox); else s.unregister?.(ID); } catch (e) { console.warn(`${ID} | launcher`, e); } },
  toggle: () => toggleConsole(), quickIds: (ctx, list) => quickIds(ctx, list), colours: () => myTabs().colours, order: () => myTabs().order, onPaint: (fn) => { painted = fn; } });
export const consoleApi = Object.freeze({ version: 1, open: openConsole, close: () => app?.close(), go: goTo, register, unregister: (id) => { apps.delete(String(id)); refresh(); }, refresh, ids: () => [...apps.keys()], here: () => (app?.rendered && !app.minimized ? app.here() : null), post: (line) => post(line) });

/* Without Crew Tools' strip (module off, or its HUD hidden) the way in is a button with the token controls. */
Hooks.on('getSceneControlButtons', (controls) => {
  const tools = controls.tokens?.tools;
  if (!tools || strip()?.isAvailable?.() || !game.ready || document.getElementById('deck-agent')) return;
  tools[`${ID}-console`] = { name: `${ID}-console`, title: 'RAVEN//OS console', icon: 'fa-solid fa-crow', order: Object.keys(tools).length, button: true, visible: true, onChange: () => openConsole() };
});

/** A module may send a line for the drawer: { from, text, open }. The Fixer's own messages arrive through its hook. */
function take({ from, text, open, mine = false, img = null }) {
  if (!text) return;
  const now = new Date();
  messages.unshift({ key: foundry.utils.randomID(), from: from ?? 'RAVEN//OS', text, open, mine: mine === true, img: typeof img === 'string' && img ? img : null, at: now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) });
  messages.length = Math.min(messages.length, KEEP); refresh();
}
Hooks.on('raven-os.message', take);
Hooks.on('raven-os-fixer.ping', (p) => { if (p?.kind !== 'waiting') take({ from: p?.tab === 'gigs' ? 'Gigs' : 'Fixer', text: p?.text, open: p?.open }); });

/* What can change a row, a figure or the sky. Everything is read again; nothing is carried over. */
Hooks.on('raven-os.crewsChanged', refresh);
Hooks.on('updateSetting', (s) => { if (/^(raven-crew-hq\.(vote|crews)|pneuma-crewtools\.calendarForecast|simple-weather-night-city\.)/.test(s?.key ?? '')) refresh(); });
Hooks.on('updateUser', (u, c) => { if ('character' in (c ?? {})) refresh(); });
Hooks.on('userConnected', refreshOpen);
Hooks.on('updateWorldTime', refreshOpen);
for (const h of ['createJournalEntry', 'updateJournalEntry', 'deleteJournalEntry']) Hooks.on(h, (j) => { if (j?.flags?.['foundryvtt-simple-calendar'] || j?.flags?.['foundryvtt-simple-calendar-reborn']) refreshOpen(); });
Hooks.on('updateScene', (_s, c) => { if (c?.flags) refreshOpen(); });
for (const h of ['createToken', 'deleteToken', 'canvasReady', 'createActor', 'deleteActor']) Hooks.on(h, refreshOpen);
const mine = (a) => !!a && !game.user.isGM && a === characterOf(game.user);
Hooks.on('updateActor', (a) => { if (mine(a)) refreshOpen(); });
for (const h of ['createItem', 'updateItem', 'deleteItem']) Hooks.on(h, (i) => { if (mine(i?.parent)) refreshOpen(); });
for (const h of ['createJournalEntryPage', 'updateJournalEntryPage']) Hooks.on(h, (p) => { if (p?.flags?.['pneuma-crewtools']) refreshOpen(); });

/* A window that opens from a click in the console, or one the console already holds that is asked for again, shows inside it. */
Hooks.on('renderApplicationV2', (a, _el, _ctx, options) => {
  if (!app?.rendered || a === app || a instanceof DialogV2 || !(options?.force || options?.isFirstRender)) return;
  if (!app.held.has(a.id) && Date.now() - app.clicked > 3000) return;
  const owner = dockApp(a.id, context()); if (owner) setTimeout(() => app.dock(a.id, owner.id), 0);
});
Hooks.on('closeApplicationV2', (a) => { app?.over.delete(a); unguard(a); if (!app?.held.has(a.id)) return; app.held.delete(a.id); if (app.page?.win === a.id) { app.page = null; if (app.rendered) app.render(); } });
/* PopOut!: `popout` when the browser window opens, `loaded` when the console stands in it, `popin` and `close` just before the way back. */
Hooks.on('PopOut:popout', (a, win) => { if (a === app) app.leaving(win); });
Hooks.on('PopOut:loaded', (a) => { if (a === app) app.arrived(); });
for (const h of ['PopOut:popin', 'PopOut:close']) Hooks.on(h, (a) => { if (a === app) app.back(); });
Hooks.on('renderApplicationV2', (a, _el, _ctx, options) => { if (app?.there && a instanceof DialogV2 && options?.isFirstRender && Date.now() - app.outClick < 5000) app.overlay(a); });

/** In the title bar of our other windows: one click back to the console. */
Hooks.on('renderApplicationV2', (a, el) => {
  const root = el instanceof HTMLElement ? el : a?.element;
  if (!root || a instanceof RavenConsole || a instanceof DialogV2 || !(root.classList.contains('ros') || root.classList.contains('cprlm3'))) return;
  const bar = root.querySelector(':scope > .window-header');
  if (!bar || bar.querySelector('.rcn-back')) return;
  const b = document.createElement('button');
  b.type = 'button'; b.className = 'rcn-back'; b.textContent = '\u2039 Back to RAVEN'; b.title = 'Open the RAVEN//OS console';
  // Inline on purpose: the Loadout Manager's window is shielded from every outside style.
  b.style.cssText = "flex:none;width:auto;height:22px;margin:0 8px 0 0;padding:0 10px;border:1px solid #fcee0a;border-radius:0;background:#1c1a05;color:#fcee0a;font:700 12px/1 Rajdhani,'Arial Narrow',sans-serif;letter-spacing:.1em;text-transform:uppercase;cursor:pointer";
  if (document.documentElement.classList.contains('ros-deck')) b.style.cssText = "flex:none;width:auto;height:24px;min-height:0;margin:0 10px 0 0;padding:0 4px;border:0;border-radius:5px;background:none;box-shadow:none;color:#5ef6ff;font:600 12.5px/1 'Segoe UI',Inter,sans-serif;letter-spacing:0;text-transform:none;cursor:pointer"; // a way back is a link there
  b.addEventListener('pointerdown', (ev) => ev.stopPropagation());
  b.addEventListener('click', (ev) => { ev.preventDefault(); ev.stopPropagation(); openConsole(); });
  const title = bar.querySelector('.window-title'); if (title) title.after(b); else bar.prepend(b);
});
