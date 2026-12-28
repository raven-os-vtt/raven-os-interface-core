/**
 * console-calendar.js — the campaign calendar as the console shows it: a month at a time, the clock, notes, and a date picker
 * any of our windows can use (`pickDate`). The date is Foundry's world time: moving it here is the same as moving it in Crew
 * Tools or Simple Calendar, and both follow. Notes are Simple Calendar's (Reborn) own, made and removed through its API;
 * weather comes from Night City Weather, else Crew Tools' forecast. Nothing is stored here.
 */
import { clockOf, weatherNow, weatherOn, tempText, spanText, monthGrid, monthBy, dayAt, DAYS as REAL } from './console-core.js';

const simple = () => { try { return globalThis.SimpleCalendar?.api ?? null; } catch { return null; } };
const get = (mod, key) => { try { return game.modules.get(mod)?.active ? game.settings.get(mod, key) : null; } catch { return null; } };
export const weatherSources = () => ({ nc: get('simple-weather-night-city', 'nightCityRecords'), crew: get('pneuma-crewtools', 'calendarForecast') });
const nowAt = () => Number(game.time?.worldTime) || 0;
/** The weather at this moment, or null. */
export const weather = () => weatherNow(weatherSources(), clockOf(game.time?.worldTime), nowAt());
/** Degrees as this user reads them: Night City Weather's own choice, else Crew Tools' (which is the world's). */
export const degrees = (w) => tempText(w?.temp, get('simple-weather-night-city', 'useCelsius') ?? get('pneuma-crewtools', 'calendarWeatherTemperatureUnit') !== 'F');
/**
 * Strange weather in words: { text, brief, tone, gm, gmBrief }. What has not started is not named, except to a GM (`gm`: only for their eyes). `day`: said of
 * a day on the calendar. The `brief` ones are for where there is little room.
 */
export function spellText(w, { day = false } = {}) {
  const s = w?.spell; if (!s) return null; const now = nowAt(), when = spanText(s, now), end = clockOf(s.to), till = !end ? '' : ` until ${end.iso === clockOf(now)?.iso ? end.time : `${end.date.replace(/ \d+$/, '')}, ${end.time}`}`;
  const say = (text, brief, tone, gm = '', gmBrief = gm) => ({ text, brief, tone, gm: game.user.isGM ? gm : '', gmBrief: game.user.isGM ? gmBrief : '' });
  if (s.state === 'ahead') return say('Strange weather on its way', 'Strange weather coming', 'amber', `Only GMs see this: ${s.name}${when ? `, ${when}` : ''}`, `GMs only: ${s.name}${when ? `, ${when}` : ''}`);
  return s.state === 'now' || day ? say(`${s.name}${when ? `, ${when}` : ''}`, `${s.name}${till}`, s.state === 'now' ? 'red' : '') : say(`${s.name} is over${when ? ` (${when})` : ''}`, `${s.name} is over`, '');
}
/** Is there anything to show? */
export const hasCalendar = () => !!clockOf(game.time?.worldTime);

const plain = (n) => { try { const t = document.createElement('template'); t.innerHTML = n.pages?.contents?.[0]?.text?.content ?? ''; return t.content.textContent.trim().slice(0, 160); } catch { return ''; } };
/** The notes of one day (month from 0, day from 1). The weather modules keep their data in notes too: those are left out. */
export function notesOn(y, m, d) {
  try {
    return (simple()?.getNotesForDay?.(y, m, d - 1) ?? []).filter((n) => n && !/^Simple Weather\b/i.test(n.name ?? '') && n.testUserPermission?.(game.user, 'OBSERVER') !== false)
      .map((n) => ({ id: n.id, name: String(n.name ?? 'Note'), text: plain(n), mine: game.user.isGM || n.isOwner === true, open: () => { n.sheet?.render(true); } }));
  } catch { return []; }
}
export const today = () => { const c = clockOf(game.time?.worldTime); return c ? { y: Number(c.iso.slice(0, 4)), m: Number(c.iso.slice(5, 7)) - 1, d: Number(c.iso.slice(8, 10)) } : null; };

/**
 * The weekdays are Simple Calendar's where it is there: the campaign's record (Kieran, 2026-12-25), though it can differ from the real
 * calendar that Crew Tools counts by. Otherwise the real ones, from Sunday.
 */
const weekday = (y, m, d) => { try { const n = simple()?.timestampToDate?.(Date.UTC(y, m, d, 12) / 1000), w = n?.weekdays; return n?.month === m && n.day === d - 1 && w?.length === 7 && Number.isInteger(n.dayOfTheWeek) ? { at: n.dayOfTheWeek, names: w.map(String) } : null; } catch { return null; } };
export const dayNames = () => { const t = today(), w = t && weekday(t.y, t.m, t.d); return w ? w.names.map((n) => n.slice(0, 3)) : REAL; };
/** One month: { label, weeks: [[null | { d, today, past, notes, weather }]] }. */
export function month(y, m) {
  const now = today(), src = weatherSources(), at = Date.UTC(now.y, now.m, now.d);
  const { label, weeks } = monthGrid(y, m, weekday(y, m, 1)?.at);
  return { label, weeks: weeks.map((w) => w.map((d) => { if (!d) return null; const t = Date.UTC(y, m, d);
    return { d, today: t === at, past: t < at, notes: notesOn(y, m, d), weather: weatherOn(src, dayAt(y, m, d), nowAt()) }; })) };
}
/** The next notes from today on, soonest first: [{ when, name, open }]. */
export function comingUp(days = 14, max = 4, extra = () => []) {
  const now = today(), out = []; if (!now) return out;
  for (let i = 0; i < days && out.length < max; i++) {
    const t = new Date(Date.UTC(now.y, now.m, now.d + i));
    for (const n of [...notesOn(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate()), ...extra(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate())]) if (out.length < max) out.push({ ...n, when: i === 0 ? 'Today' : i === 1 ? 'Tomorrow' : `In ${i} days` });
  }
  return out;
}
/** Windows that change something, each owned by the module that does it. */
export function calendarTools() {
  const out = [];
  if (simple()?.showCalendar) out.push({ id: 'notes', label: 'Open Simple Calendar', run: () => { simple().showCalendar(); } });
  return out;
}

/* ---- the clock (GM) ---- */
const LONG = { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' };
/** "Tuesday 8 August 2045" */
export const longDate = (at = game.time.worldTime) => { const d = new Date(at * 1000), w = weekday(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()); return `${w ? w.names[w.at] : d.toLocaleDateString('en-GB', { weekday: 'long', timeZone: 'UTC' })} ${d.toLocaleDateString('en-GB', LONG)}`; };
const said = (at) => { const c = clockOf(at); return `${c.date}, ${c.time}`; };
/** Where the clock stood before it was moved here, to put it back. */
let before = null;
export const undoTime = () => (before === null ? null : { label: `Back to ${said(before)}`, run: async () => { const to = before; before = null; await game.time.advance(to - game.time.worldTime); return `It is ${said(to)} again. What had already happened stays that way.`; } });
export async function moveTime(seconds) {
  if (!game.user.isGM || !seconds) return null;
  const was = game.time.worldTime; if (!clockOf(was + seconds)) throw new Error('That is before the calendar starts.');
  before = was; await game.time.advance(seconds); return `It is now ${said(was + seconds)}.`;
}
export async function setTime() { const at = await pickDate({ title: 'Set the campaign date', at: game.time.worldTime }); return at === null ? null : moveTime(at - game.time.worldTime); }
export const STEPS = Object.freeze([['10 min', 600], ['1 hour', 3600], ['8 hours', 28800], ['1 day', 86400], ['1 week', 604800]]);

/* ---- notes (GM), kept by Simple Calendar ---- */
export const canNote = () => game.user.isGM && !!simple()?.addNote && !!simple()?.removeNote;
export async function addNote({ y, m, d }) {
  const esc = foundry.utils.escapeHTML, data = await foundry.applications.api.DialogV2.prompt({ window: { title: `Note for ${longDate(Date.UTC(y, m, d) / 1000)}`, icon: 'fa-solid fa-note-sticky' }, classes: ['ros'], position: { width: 460 }, rejectClose: false,
    content: '<div class="ros-root ros-pad rcn-form"><label>What it says<input type="text" name="title" maxlength="80" placeholder="Meet Rourke at the pier" autocomplete="off" autofocus></label><label>More (optional)<textarea name="text" rows="3" maxlength="2000"></textarea></label><label>Who sees it<select name="who"><option value="gm">Only GMs</option><option value="all">Everyone</option></select></label></div>',
    ok: { label: 'Add note', class: 'ros-go', callback: (_ev, b) => { const f = b.form.elements; return { title: f.title.value.trim(), text: f.text.value.trim(), all: f.who.value === 'all' }; } } });
  if (!data) return null; if (!data.title) return 'Nothing was added: the note was empty.';
  const day = { year: y, month: m, day: d - 1, hour: 0, minute: 0, seconds: 0 };
  // Simple Calendar gives a note to its writer only. Other GMs can open every journal anyway.
  const n = await simple().addNote(data.title, data.text ? `<p>${esc(data.text).replace(/\n/g, '<br>')}</p>` : '', day, day, true, 0, [], 'active', 'none', data.all ? ['default'] : []);
  if (!n) throw new Error('Simple Calendar did not add the note.');
  return `Added: ${data.title}.`;
}
export async function removeNote(note) {
  const ok = await foundry.applications.api.DialogV2.confirm({ window: { title: 'Remove this note?' }, classes: ['ros'], rejectClose: false, content: `<div class="ros-root ros-pad"><p>${foundry.utils.escapeHTML(note.name)} is deleted for everyone.</p></div>` });
  if (!ok) return null; if (!(await simple().removeNote(note.id))) throw new Error('Simple Calendar did not remove the note.'); return `Removed: ${note.name}.`;
}

/* ---- pick a date ---- */
/**
 * The campaign calendar as a date picker. Resolves to campaign time in seconds, or null when closed. `min`: nothing before
 * that moment. `time: false` asks for the day only (it answers with noon).
 */
export async function pickDate({ title = 'Pick a date', at = game.time.worldTime, min = null, time = true } = {}) {
  const c = clockOf(at) ?? clockOf(game.time.worldTime); if (!c) return null;
  let sel = { y: Number(c.iso.slice(0, 4)), m: Number(c.iso.slice(5, 7)) - 1, d: Number(c.iso.slice(8, 10)) }, on = { y: sel.y, m: sel.m };
  const esc = foundry.utils.escapeHTML, floor = min === null ? null : Math.floor(min / 86400);
  const grid = () => { const { label, weeks } = month(on.y, on.m); return `<div class="rcn-month"><h2>${esc(label)}</h2><button type="button" class="ros-btn small" data-move="-1" aria-label="Month before"><i class="fa-solid fa-chevron-left"></i></button><button type="button" class="ros-btn small" data-move="0">Today</button><button type="button" class="ros-btn small" data-move="1" aria-label="Month after"><i class="fa-solid fa-chevron-right"></i></button></div>
    <div class="rcn-cal small">${dayNames().map((d) => `<div class="wd">${esc(d)}</div>`).join('')}${weeks.flat().map((x) => (x ? `<button type="button" class="rcn-day${x.today ? ' today' : ''}${sel.y === on.y && sel.m === on.m && sel.d === x.d ? ' sel' : ''}" data-day="${x.d}" ${floor !== null && Date.UTC(on.y, on.m, x.d) / 86400000 < floor ? 'disabled' : ''} title="${esc(x.notes.map((n) => n.name).join(', '))}"><b>${x.d}</b>${x.notes.length ? '<em></em>' : ''}</button>` : '<div class="rcn-day none"></div>')).join('')}</div>`; };
  const value = (form) => { const [h, mi] = time ? form.elements.clock.value.split(':').map(Number) : [12, 0]; return Date.UTC(sel.y, sel.m, sel.d, h || 0, mi || 0) / 1000; };
  const got = await foundry.applications.api.DialogV2.prompt({ window: { title, icon: 'fa-solid fa-calendar-days' }, classes: ['ros', 'ros-picker'], position: { width: 460 }, rejectClose: false,
    content: `<div class="ros-root ros-pad rcn-root rcn-picker"><div data-grid>${grid()}</div><div class="rcn-picked"><b data-said></b>${time ? `<label>Time<input type="time" name="clock" value="${c.time}"></label>` : ''}</div></div>`,
    render: (_ev, dialog) => {
      const root = dialog.element ?? dialog, form = root.querySelector('form') ?? root.closest('form'), box = root.querySelector('[data-grid]'), ok = root.querySelector('button[data-action="ok"]');
      const show = () => { const v = value(form); root.querySelector('[data-said]').textContent = longDate(v); if (ok) ok.disabled = min !== null && time && v <= min; };
      box.addEventListener('click', (ev) => { const b = ev.target.closest('button'); if (!b) return; ev.preventDefault(); if (b.dataset.day) sel = { ...on, d: Number(b.dataset.day) }; else if (b.dataset.move === '0') { const t = today(); on = { y: t.y, m: t.m }; sel = t; } else on = monthBy(on, Number(b.dataset.move)); box.innerHTML = grid(); show(); });
      box.addEventListener('dblclick', (ev) => { if (ev.target.closest('[data-day]') && ok && !ok.disabled) ok.click(); }); root.querySelector('[name="clock"]')?.addEventListener('input', show); show();
    },
    ok: { label: 'Choose', class: 'ros-go', callback: (_ev, b) => value(b.form) } });
  return Number.isFinite(got) ? got : null;
}
