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
 */
import { clockOf, phaseOf, PHASE_LABEL, weatherNow, skySVG, cleanRow, arrange, countNeeds, plural, names, monthBy, DAYS } from './console-core.js';
import { builtIns, people, first, characterOf } from './console-apps.js';
import { month, notesOn, today, comingUp, calendarTools, longDate, moveTime, setTime, undoTime, STEPS, canNote, addNote, removeNote } from './console-calendar.js';
import { ofUser, ofActor } from './crews.js';

const ID = 'raven-os-interface-core', KEEP = 20, SMALL = 10;
const { ApplicationV2, DialogV2 } = foundry.applications.api;
const esc = (t) => foundry.utils.escapeHTML(String(t ?? ''));
const HQ_APP = 'raven-crew-hq', CREW_PAGE = 'raven-os-crew', CALENDAR = 'raven-os-calendar';
const apps = new Map();
const messages = [];
let app = null, hudBtn = null, warned = new Set();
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
  const width = Math.min(1180, window.innerWidth - 40), height = Math.min(820, window.innerHeight - 40);
  app.render({ force: true, ...(app.fresh && !app.placed ? { position: { width, height } } : {}) }).then(() => { app.placed = true; app.bringToFront(); });
  return app;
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
  /** The HTML each part shows now: a part is only replaced when it really changed, so nothing flickers or loses its scroll. */
  shown = {};
  /** The page on screen: { app } for one the console draws, { app, win } for a docked window. null is Home. */
  page = null;
  /** Windows the console holds: id -> { app, left, top, width, height } (where each was before). Only one shows; the others are put away. */
  held = new Map();
  /** When a button last ran: a window that opens right after it belongs to that click. */
  clicked = 0;
  /** The month and day on the calendar page. */
  month = null; day = null;
  #watch = null; #narrow = new Map();
  /** Some windows place themselves again after opening: put the docked one back whenever its own style changes. */
  #still = new MutationObserver(() => this.#glue());

  #button(key, run, cls, inner, attrs = '') { this.runs.set(key, run); return `<button type="button" class="${cls}" data-action="run" data-run="${esc(key)}" ${attrs}>${inner}</button>`; }

  async _renderHTML() {
    this.runs.clear();
    const ctx = context(), list = active(ctx), rows = rowsOf(list, ctx), counts = countNeeds(rows), sorted = arrange(rows, ctx.actor?.id);
    if (this.page && !this.page.win && !list.some((a) => a.id === this.page.app)) this.page = null;
    const own = this.page && !this.page.win ? apps.get(this.page.app).page : null;
    const [main, side] = this.#beside(ctx) ? ['', this.#crewSide(ctx, list)] : this.page?.win ? ['', ''] : own === 'crew' ? this.#crewPage(ctx, list) : own === 'calendar' ? this.#calendarPage(ctx, list) : [ctx.isGM ? this.#gmMain(ctx, list, sorted) : this.#playerMain(ctx, list, sorted), this.#side(ctx, list)];
    return { head: this.#head(ctx, sorted), rail: this.#rail(ctx, list, counts), main, side, bar: this.page?.win ? this.#bar() : '', foot: esc(this.status) };
  }

  _replaceHTML(parts, content) {
    let root = content.querySelector('.rcn-root');
    if (!root) {
      this.shown = {};
      content.innerHTML = `<div class="ros-root rcn-root"><header class="rcn-head" data-part="head"></header><div class="rcn-body"><nav class="rcn-rail" data-part="rail" aria-label="Apps"></nav>
        <main class="rcn-main ros-scroll" data-part="main"></main><aside class="rcn-side ros-scroll" data-part="side"></aside><div class="rcn-page"><div class="rcn-bar" data-part="bar"></div><div class="rcn-slot"></div></div></div><footer class="rcn-foot" data-part="foot" role="status"></footer></div>`;
      root = content.querySelector('.rcn-root');
      this.#watch?.disconnect(); this.#watch = new ResizeObserver(() => this.#glue()); this.#watch.observe(root.querySelector('.rcn-slot'));
    }
    const focus = root.contains(document.activeElement) ? document.activeElement?.dataset?.run : null;
    for (const [part, html] of Object.entries(parts)) {
      if (this.shown[part] === html) continue;
      root.querySelector(`[data-part="${part}"]`).innerHTML = html; this.shown[part] = html;
    }
    if (focus && !root.contains(document.activeElement)) root.querySelector(`[data-run="${CSS.escape(focus)}"]`)?.focus({ preventScroll: true });
    root.classList.toggle('folded', folded()); root.classList.toggle('paged', !!this.page); root.classList.toggle('docked', !!this.page?.win); root.classList.toggle('beside', this.#beside(context()));
    this.#glue();
    if (this.fresh) { this.fresh = false; root.classList.remove('boot'); void root.offsetWidth; root.classList.add('boot'); }
  }

  /** The city as it is in the campaign right now, and who you are in it. */
  #head(ctx, { needs, deals }) {
    const clock = clockOf(game.time?.worldTime), phase = phaseOf(clock?.hour), get = (m, k) => { try { return game.settings.get(m, k); } catch { return null; } };
    const weather = weatherNow({ nc: game.modules.get('simple-weather-night-city')?.active ? get('simple-weather-night-city', 'nightCityRecords') : null, crew: game.modules.get('pneuma-crewtools')?.active ? get('pneuma-crewtools', 'calendarForecast') : null }, clock);
    const box = clock ? this.#button('clock', () => this.go(CALENDAR), 'rcn-clock', `<b>${esc(clock.date)}, ${clock.time}</b><span>${PHASE_LABEL[phase]}${weather ? `, ${esc(weather.name.toLowerCase())}` : ''}</span>`, 'title="Open the calendar"') : '';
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
    const at = (this.page?.win ? dockApp(this.page.win, ctx)?.id : null) ?? this.page?.app ?? null, here = at === HQ_APP && ctx.isGM ? CREW_PAGE : at;
    const item = (a) => { const n = counts.get(a.id); return this.#button(`app:${a.id}`, a.page ? () => this.go(a.id) : this.#opener(a, () => this.#open(a, ctx)), `rcn-nav${here === a.id ? ' here' : ''}`, `<i class="${esc(a.icon ?? 'fa-solid fa-square')}" aria-hidden="true"></i><span>${esc(a.label)}</span>${n ? `<em>${n}</em>` : ''}`, `aria-label="${esc(a.label)}${n ? `, ${n} waiting for you` : ''}" title="${esc(a.label)}"${here === a.id ? ' aria-current="page"' : ''}`); };
    const rail = list.filter((a) => (typeof a.rail === 'function' ? ask(a, 'rail', ctx, true) : a.rail) !== false && (a.page || typeof a.open === 'function'));
    return `${this.#button('home', () => this.home(), `rcn-nav${here ? '' : ' here'}`, '<i class="fa-solid fa-house" aria-hidden="true"></i><span>Home</span>', `aria-label="Home" title="Home"${here ? '' : ' aria-current="page"'}`)}${rail.filter((a) => !a.bottom).map(item).join('')}<div class="rcn-gap"></div>${rail.filter((a) => a.bottom).map(item).join('')}
      <button type="button" class="rcn-nav quiet" data-action="fold" aria-label="${folded() ? 'Show names' : 'Icons only'}" title="${folded() ? 'Show names' : 'Icons only'}"><i class="fa-solid ${folded() ? 'fa-angles-right' : 'fa-angles-left'}" aria-hidden="true"></i><span>Icons only</span></button>`;
  }

  #row(r, primary, ctx) {
    const other = !ctx.isGM && r.actorId && r.actorId !== ctx.actor?.id ? game.actors.get(r.actorId)?.name : null, key = `${r.appId}:${r.id}`, icon = r.icon ?? apps.get(r.appId)?.icon ?? 'fa-solid fa-circle';
    return `<div class="rcn-row ${r.state}${primary ? ' first' : ''}"><i class="rcn-ico ${esc(icon)}" aria-hidden="true"></i><div class="tx"><b>${esc(r.title)}</b>${r.detail ? `<span>${esc(r.detail)}</span>` : ''}${other ? `<span class="as">As ${esc(other)}</span>` : ''}</div>
      ${r.extra.map((x, i) => this.#button(`${key}:x${i}`, x.run, 'ros-btn small', esc(x.label))).join('')}${this.#button(key, r.open, `ros-btn small${primary ? ' rcn-go' : ''}`, esc(r.action))}</div>`;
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
      ${this.#news(ctx, list)}
      ${this.#list('Needs you', 'yellow', needs, ctx, { primary: true, empty: 'Nothing right now. New orders, gigs, Hand Offs and votes show up here.' })}
      ${this.#list('Waiting on someone else', 'quiet', waiting, ctx)}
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
      const lines = [['Online', on, 'nobody'], ['Has something to do', stuck], ['In the base', base], ['Downtime to spend', idle]].filter(([, l, none]) => l.length || none).map(([t, l, none]) => `<div class="${t === 'Has something to do' ? 'hot' : ''}"><dt>${t}</dt><dd>${esc(l.length ? who(l) : none)}</dd></div>`).join('');
      return this.#button(`crew:${s.name}`, () => this.go(CREW_PAGE), 'rcn-glance', `<b>${esc(s.name || 'The players')}</b><dl>${lines}</dl>`);
    }).join('');
    const soon = comingUp(14, 5, (y, m, d) => this.#datesOn(ctx, list, y, m, d));
    return `${this.#tiles(ctx, list)}
      ${this.#list('Needs you', 'yellow', needs, ctx, { primary: true, empty: 'Nothing. Everything runs by itself until you want in.' })}
      ${this.#list('Deals you can step into', '', deals, ctx)}
      ${crews ? `<section><h2 class="ros-hd cyan">The crews</h2><div class="rcn-glances">${crews}</div></section>` : ''}
      ${soon.length ? `<section><h2 class="ros-hd quiet">Coming up</h2>${soon.map((n, i) => this.#button(`soon:${i}:${n.id}`, n.open, 'rcn-soon', `<span>${esc(n.when)}</span><b>${esc(n.name)}</b>`)).join('')}</section>` : ''}`;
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
      `<b>${c.d}</b>${c.weather ? `<i class="fa-solid ${SKY[c.weather.kind]}" title="${esc(c.weather.name)}" aria-hidden="true"></i>` : ''}${c.notes.slice(0, 2).map((n) => `<span class="${n.app ? 'app' : ''}">${esc(n.name)}</span>`).join('')}${c.notes.length > 2 ? `<span>${c.notes.length - 2} more</span>` : ''}`,
      `aria-label="${c.d} ${esc(label)}${c.today ? ', today' : ''}${c.notes.length ? `, ${plural(c.notes.length, 'note')}` : ''}"`) : '<div class="rcn-day none"></div>'); };
    const undo = ctx.isGM ? undoTime() : null, clock = clockOf(game.time.worldTime);
    const top = `<div class="rcn-now"><div><small>In Night City it is</small><b>${esc(clock.time)}</b><span>${esc(longDate())}</span></div>${ctx.isGM ? `<div class="steps"><small>Move time on</small>${STEPS.map(([t, s]) => this.#button(`time:${s}`, () => moveTime(s), 'ros-btn small', `+${t}`)).join('')}${this.#button('time:set', setTime, 'ros-btn small set', 'Set…')}${undo ? this.#button('time:undo', undo.run, 'ros-btn small', esc(undo.label)) : ''}</div>` : ''}</div>`;
    const main = `${top}<div class="rcn-month"><h2>${esc(label)}</h2>${this.#button('cal:prev', move(-1), 'ros-btn small', '<i class="fa-solid fa-chevron-left" aria-hidden="true"></i>', 'aria-label="Month before"')}${this.#button('cal:now', move(0), 'ros-btn small', 'Today')}${this.#button('cal:next', move(1), 'ros-btn small', '<i class="fa-solid fa-chevron-right" aria-hidden="true"></i>', 'aria-label="Month after"')}</div>
      <div class="rcn-cal">${DAYS.map((d) => `<div class="wd">${d}</div>`).join('')}${weeks.flat().map(cell).join('')}</div>`;
    const on = [...notesOn(sel.y, sel.m, sel.d), ...this.#datesOn(ctx, list, sel.y, sel.m, sel.d)], its = month(sel.y, sel.m).weeks.flat().find((c) => c?.d === sel.d);
    const side = `<section><h2 class="ros-hd cyan">${sel.d} ${esc(month(sel.y, sel.m).label)}</h2>${its?.weather ? `<p class="ros-note">${esc(its.weather.name)}</p>` : ''}${on.map((n) => `<div class="rcn-note${n.app ? ' app' : ''}">${this.#button(`note:${n.id}`, n.open, 'rcn-soon', `<b>${esc(n.name)}</b>${n.at ? `<span>${esc(clockOf(n.at).time)}</span>` : ''}`)}${n.text ? `<p>${esc(n.text)}</p>` : ''}${canNote() && !n.app ? this.#button(`drop:${n.id}`, () => removeNote(n), 'ros-mini bad', 'Remove') : ''}</div>`).join('') || '<p class="ros-empty">Nothing on this day.</p>'}${canNote() ? this.#button('cal:add', () => addNote({ ...sel }), 'ros-btn small set', 'Add a note…') : ''}</section>
      <section class="rcn-tools">${(ctx.isGM ? calendarTools() : []).map((t) => this.#button(`cal:${t.id}`, t.run, 'ros-btn small set', esc(t.label))).join('')}</section>`;
    return [main, side];
  }

  #side(ctx, list) {
    const mail = messages.length ? messages.map((m) => `<div class="rcn-msg">${this.#button(`msg:${m.key}`, () => m.open?.(), 'go', `<b>${esc(m.from)}</b><span>${esc(m.text)}</span><small>${esc(m.at)}</small>`)}</div>`).join('') : '<p class="ros-empty">No messages since you came in.</p>';
    return `${this.#stir(ctx, list, 'home', 'Stir things up')}
      <section class="mail"><h2 class="ros-hd cyan"><span>Messages</span>${messages.length ? '<button type="button" class="ros-mini" data-action="forget">Clear</button>' : ''}</h2>${mail}</section>
      ${ctx.isGM ? '' : this.#cards(ctx, list)}`;
  }
  /** What a GM can set off. `place` says on which page it sits. */
  #stir(ctx, list, place, title) {
    const all = ctx.isGM ? list.flatMap((a) => ask(a, 'actions', ctx, []).filter((x) => (x.place ?? 'home') === place).map((x) => ({ ...x, key: `do:${a.id}:${x.id}` }))).sort((a, b) => (a.order ?? 500) - (b.order ?? 500)) : [];
    return all.length ? `<section><h2 class="ros-hd">${title}</h2>${all.map((x) => this.#button(x.key, x.run, `rcn-stir${x.on ? ' on' : ''}`, `<i class="${esc(x.icon ?? 'fa-solid fa-bolt')}" aria-hidden="true"></i><span>${esc(x.label)}</span>`)).join('')}</section>` : '';
  }
  #cards(ctx, list) {
    return list.map((a) => [a, ask(a, 'card', ctx, null)]).filter(([, c]) => c).map(([a, c]) => `<div class="ros-card rcn-card"><b>${esc(c.title)}</b><p>${esc(c.text)}</p>${c.alert ? `<p class="bad">${esc(c.alert)}</p>` : ''}${[c.button, c.more].map((b, i) => (b ? this.#button(`card:${a.id}:${i}`, this.#opener(b, b.run), 'ros-btn small set', esc(b.label)) : '')).join('')}</div>`).join('');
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
  /** Show a window inside the console. */
  dock(id, appId) {
    const w = windowOf(id); if (!w || !this.rendered || this.minimized || this.element.ownerDocument !== document) return;
    if (this.page?.win !== id) this.#putAway();
    if (!this.held.has(id)) { const { left, top, width, height } = w.position; this.held.set(id, { left, top, width, height }); w.element.addEventListener('pointerdown', this.#touched, true); }
    if (w.minimized) w.maximize();
    this.page = { app: appId, win: id }; w.element.classList.add('rcn-docked'); w.element.classList.remove('rcn-away');
    this.#still.disconnect(); this.#still.observe(w.element, { attributes: true, attributeFilter: ['style'] });
    this.render().then(() => this.bringToFront());
  }
  #touched = () => { if (this.rendered) this.bringToFront(); };
  /** Take a window out of the console, back to the size it had. */
  release(id) {
    const w = windowOf(id), was = this.held.get(id); this.held.delete(id); if (this.page?.win === id) this.#still.disconnect();
    if (w) { w.element.classList.remove('rcn-docked', 'rcn-away'); w.element.removeEventListener('pointerdown', this.#touched, true); }
    if (this.page?.win === id) { this.page = null; this.render(); }
    if (w && was) { w.setPosition({ ...was, left: Math.max(0, (this.position.left ?? 0) + 60), top: Math.max(0, (this.position.top ?? 0) + 60) }); w.bringToFront(); }
  }
  /** Lay the docked window over the page area. Called whenever either could have moved. */
  #glue() {
    const id = this.page?.win; if (!id || !this.rendered) return;
    const w = windowOf(id), slot = this.element?.querySelector('.rcn-slot'); if (!w || !slot) return;
    const b = slot.getBoundingClientRect(), p = w.position; if (b.width < 40 || b.height < 40) return;
    const at = { left: Math.round(b.left), top: Math.round(b.top), width: Math.round(b.width), height: Math.round(b.height) };
    // Some windows keep a width of their own (Crew Tools' Downtime): those stand in the middle.
    const middle = (own) => ({ ...at, width: own, left: Math.round(at.left + Math.max(0, at.width - own) / 2) }), known = this.#narrow.get(id), to = known && known < at.width ? middle(known) : at;
    if (Object.entries(to).every(([k, v]) => p[k] === v)) return;
    w.setPosition(to);
    const own = w.position.width; if (to === at && Number.isFinite(own) && own < at.width) { this.#narrow.set(id, own); w.setPosition(middle(own)); }
  }
  _onPosition(position) { super._onPosition?.(position); this.#glue(); }
  bringToFront() { super.bringToFront(); windowOf(this.page?.win)?.bringToFront(); }
  async minimize() { this.#putAway(); return super.minimize(); }
  async maximize() { await super.maximize(); windowOf(this.page?.win)?.element.classList.remove('rcn-away'); this.#glue(); this.bringToFront(); }
  /** What was docked closes along, except something half filled in. */
  async close(options) {
    const ids = [...this.held.keys()]; this.page = null;
    for (const id of ids) { const w = windowOf(id), owner = dockApp(id, context()), keep = w && owner?.keep ? ask({ id: owner.id, keep: () => owner.keep(w.element) }, 'keep', null, false) : false; if (keep) this.release(id); else { this.held.delete(id); w?.close({ animate: false }); } }
    this.#still.disconnect(); this.#watch?.disconnect(); this.#watch = null; this.shown = {};
    return super.close(options);
  }

  /** `full`: what opens fills the screen (a map), so the console gets out of its way. */
  #opener(what, run) { return what.full ? async () => { const said = await run(); await this.close(); return said; } : run; }

  /** A button's own work may answer with a line of text: that becomes the status line. */
  static async #run(_ev, el) {
    const key = el.dataset.run, run = this.runs.get(key);
    if (!run || this.busy.has(key)) return;
    this.busy.add(key); this.clicked = Date.now();
    try { const said = await run(); if (typeof said === 'string') this.status = said; else this.status = ''; } catch (e) { console.error(`${ID} | console`, e); this.status = e?.message ?? 'That did not work.'; } finally { this.busy.delete(key); refresh(); }
    // Simple Calendar comes to the front whenever its data changes. Whoever clicked here is working here.
    if (/^(time:|cal:add|drop:)/.test(key)) for (const ms of [50, 500]) setTimeout(() => { if (this.rendered && !this.minimized) this.bringToFront(); }, ms);
  }
  static async #fold() { await game.settings.set(ID, 'console-folded', !folded()); this.render(); }
  static #forget() { messages.length = 0; this.render(); }
}
/** The app whose window this is. Two apps can share one (Deals and Merchants): `showing` says which it is right now. */
const dockApp = (id, ctx) => active(ctx).find((a) => (typeof a.dock === 'function' ? ask(a, 'dock', ctx, null) : a.dock) === id && ask(a, 'showing', ctx, true)) ?? null;
const SKY = Object.freeze({ rain: 'fa-cloud-showers-heavy', haze: 'fa-smog', clear: 'fa-sun' });
const folded = () => { try { return game.settings.get(ID, 'console-folded') === true; } catch { return false; } };

/* ---------------- Ways in ---------------- */
const strip = () => (game.modules.get('pneuma-crewtools')?.active ? game.modules.get('pneuma-crewtools').api?.hudShortcuts : null);
function paintButton() {
  if (!hudBtn) return;
  const ctx = context(), n = [...countNeeds(rowsOf(active(ctx), ctx)).values()].reduce((a, b) => a + b, 0);
  hudBtn.innerHTML = `<i class="fa-solid fa-crow" aria-hidden="true"></i><span>RAVEN<b>//</b>OS</span>${n ? `<em>${n}</em>` : ''}`;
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
  setTimeout(refresh, 6000); // some modules read their own data a moment after the world is ready (Go-Bag's weights)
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
Hooks.on('closeApplicationV2', (a) => { if (!app?.held.has(a.id)) return; app.held.delete(a.id); if (app.page?.win === a.id) { app.page = null; if (app.rendered) app.render(); } });
/* A popped-out console cannot carry windows of this page along. */
Hooks.on('PopOut:popout', (a) => { if (a === app) for (const id of [...app.held.keys()]) app.release(id); });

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
  b.addEventListener('pointerdown', (ev) => ev.stopPropagation());
  b.addEventListener('click', (ev) => { ev.preventDefault(); ev.stopPropagation(); openConsole(); });
  const title = bar.querySelector('.window-title'); if (title) title.after(b); else bar.prepend(b);
});
