/**
 * console-calendar.js — the campaign calendar as the console shows it: a month at a time, read only.
 * The date is Foundry's world time. Notes come from Simple Calendar (Reborn), weather from Night City Weather, else Crew
 * Tools' forecast. Nothing is stored here, and changing the date is left to Crew Tools' and Simple Calendar's own windows.
 */
import { clockOf, weatherNow, monthGrid, dayAt } from './console-core.js';

const simple = () => { try { return globalThis.SimpleCalendar?.api ?? null; } catch { return null; } };
const crewCalendar = () => (game.modules.get('pneuma-crewtools')?.active ? game.modules.get('pneuma-crewtools').api?.calendar ?? null : null);
const get = (mod, key) => { try { return game.modules.get(mod)?.active ? game.settings.get(mod, key) : null; } catch { return null; } };
export const weatherSources = () => ({ nc: get('simple-weather-night-city', 'nightCityRecords'), crew: get('pneuma-crewtools', 'calendarForecast') });
/** Is there anything to show? */
export const hasCalendar = () => !!clockOf(game.time?.worldTime);

/** The notes of one day (month from 0, day from 1). The weather modules keep their data in notes too: those are left out. */
export function notesOn(y, m, d) {
  try {
    return (simple()?.getNotesForDay?.(y, m, d - 1) ?? []).filter((n) => n && !/^Simple Weather\b/i.test(n.name ?? '') && n.testUserPermission?.(game.user, 'OBSERVER') !== false)
      .map((n) => ({ id: n.id, name: String(n.name ?? 'Note'), open: () => { n.sheet?.render(true); } }));
  } catch { return []; }
}
export const today = () => { const c = clockOf(game.time?.worldTime); return c ? { y: Number(c.iso.slice(0, 4)), m: Number(c.iso.slice(5, 7)) - 1, d: Number(c.iso.slice(8, 10)) } : null; };

/** One month: { label, weeks: [[null | { d, today, past, notes, weather }]] }. */
export function month(y, m) {
  const now = today(), src = weatherSources(), at = Date.UTC(now.y, now.m, now.d);
  const { label, weeks } = monthGrid(y, m);
  return { label, weeks: weeks.map((w) => w.map((d) => { if (!d) return null; const t = Date.UTC(y, m, d);
    return { d, today: t === at, past: t < at, notes: notesOn(y, m, d), weather: weatherNow(src, dayAt(y, m, d)) }; })) };
}
/** The next notes from today on, soonest first: [{ when, name, open }]. */
export function comingUp(days = 14, max = 3) {
  const now = today(), out = []; if (!now || !simple()) return out;
  for (let i = 0; i < days && out.length < max; i++) {
    const t = new Date(Date.UTC(now.y, now.m, now.d + i));
    for (const n of notesOn(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate())) if (out.length < max) out.push({ ...n, when: i === 0 ? 'Today' : i === 1 ? 'Tomorrow' : `In ${i} days` });
  }
  return out;
}
/** Windows that change something, each owned by the module that does it. */
export function calendarTools() {
  const out = [];
  if (crewCalendar()?.open && game.user.isGM) out.push({ id: 'date', label: 'Change the date', run: () => { crewCalendar().open(); } });
  if (simple()?.showCalendar) out.push({ id: 'notes', label: 'Open Simple Calendar', run: () => { simple().showCalendar(); } });
  return out;
}
