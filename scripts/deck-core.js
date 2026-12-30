/**
 * deck-core.js — the parts of the Deck interface that need no Foundry: where the skyline lies, how big things are drawn, what
 * fits in the dock, and what a player saved about the dock, the quick menu and their conversations. Tests: tests/deck.test.mjs.
 */

/* ---------------- The desktop ---------------- */
/** The skyline picture (assets/deck-night-city.webp): its size and where its sun is. */
export const PICTURE = Object.freeze({ w: 2172, h: 724, sunX: .411, sunY: .367 });
/**
 * How to lay the skyline over a strip of `w` × `h` so that its sun stands at `x`, `y` (measured in the strip). The picture always covers
 * the whole strip: where that and the sun's place cannot both be had, covering wins. Gives { width, height, left, top }.
 */
export function skyAt({ w, h, x, y, zoom = 1 }, pic = PICTURE) {
  if (!(w > 0) || !(h > 0)) return null;
  const at = Math.min(w, Math.max(0, x)), ratio = pic.w / pic.h, most = Math.max(w, h * ratio) * 1.7;
  const width = Math.min(most, Math.max(w, h * ratio * zoom, at / pic.sunX, (w - at) / (1 - pic.sunX))), height = width / ratio;
  const within = (v, room, size) => Math.min(0, Math.max(room - size, v));
  return { width: Math.round(width), height: Math.round(height), left: Math.round(within(at - pic.sunX * width, w, width)), top: Math.round(within(y - pic.sunY * height, h, height)) };
}
/** How much bigger Home is drawn on a big screen: nothing up to 1700 wide, then evenly up to a third more at 2560. No steps. */
export const scaleOf = (width) => Math.round(Math.min(1.34, Math.max(1, 1 + (width - 1700) * .34 / 860)) * 1000) / 1000;
/** The height of the strip with the sky: a share of the window's height, less of it in a narrow window. It changes evenly with both, without a step at any width. */
export function heroOf(height, width = 1200) {
  const low = Math.min(168, Math.max(138, height * .19)), high = Math.min(286, Math.max(184, height * .28)), t = Math.min(1, Math.max(0, (width - 480) / 480));
  return Math.round(low + (high - low) * t);
}
/** How many conversations Home shows: three, and more only where the window is tall enough to leave room for them. */
export const talksOn = (height) => Math.min(6, Math.max(3, 3 + Math.floor((height - 860) / 90)));
/** Of things this wide, how many fit in `room`, the last one (`all`, always shown) included. */
export function fitting(widths, room, all = 0, gap = 4) {
  const total = (n) => widths.slice(0, n).reduce((a, b) => a + b + gap, 0) + all; let n = widths.length;
  while (n > 0 && total(n) > room) n--;
  return n;
}

/* ---------------- The dock and the quick menu: each with its own order ---------------- */
/** The most icons a launcher takes, and how many there are for somebody who never chose. */
export const PINS = 12, FIRST_PINS = 8;
/** How `n` icons stand under the RAVEN//OS button: one row up to five, then rows of four, five or six. */
export const pinColumns = (n) => (n <= 5 ? Math.max(1, n) : n <= 8 ? 4 : n <= 10 ? 5 : 6);
/** Which launcher is on the map: 'panel' (in Crew Tools' strip), 'agent' (on its own) or 'none' (only the token controls' button). Never two. */
export const launcherOf = (choice, stripThere) => (choice === 'agent' ? 'agent' : stripThere ? 'panel' : choice === 'panel' ? 'none' : 'agent');
export const COLOURS = Object.freeze([['Cyan', '#5ef6ff'], ['Yellow', '#fcee0a'], ['Red', '#ff4655'], ['Purple', '#c79bff'], ['Green', '#3fffa8'], ['Amber', '#ffa940']]);
const HEX = /^#[0-9a-f]{6}$/i, ids = (l) => [...new Set((Array.isArray(l) ? l : []).filter((x) => typeof x === 'string' && x && x.length < 80))].slice(0, 80);
/** What a user saved about the dock: { order, off }. Empty: nothing was changed yet. */
export const cleanDock = (raw) => ({ order: ids(raw?.order), off: ids(raw?.off) });
/** What a user saved about the quick menu. `pins` is null until they saved one: then the first set counts. */
export const cleanQuick = (raw) => ({ pins: Array.isArray(raw?.pins) ? ids(raw.pins).slice(0, PINS) : null, colours: Object.fromEntries(Object.entries(raw?.colours && typeof raw.colours === 'object' ? raw.colours : {}).filter(([, c]) => HEX.test(c)).map(([id, c]) => [id, c.toLowerCase()])) });
/** The pins to show: the saved ones that are there now, or a first set: what was pinned before 0.26.0 (`old`), then `usual`, then whatever comes. */
export function pinsOf(there, saved, { old = [], usual = [] } = {}) {
  if (saved.pins) return saved.pins.filter((id) => there.includes(id));
  return [...new Set([...old, ...usual, ...there])].filter((id) => there.includes(id)).slice(0, FIRST_PINS);
}
/** The colour of the pin at place `i`: the user's own for that app, else one from the row of six by place. */
export const pinColour = (id, i, colours) => colours[id] ?? COLOURS[[0, 1, 2, 3, 4, 5, 0, 3][i % 8]][1];
/** A list with the one at `i` a place earlier (-1) or later (1). */
export function shift(list, i, by) { const j = i + by, out = [...list]; if (i < 0 || j < 0 || i >= out.length || j >= out.length) return out; [out[i], out[j]] = [out[j], out[i]]; return out; }

/* ---------------- Conversations: read and put away, for this user alone ---------------- */
const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
/** { arch: { key: stamp }, base }: a conversation is away until something newer than that stamp is said. `base`: lines from before a GM first used Deck count as read. */
export const cleanBox = (raw) => ({ arch: Object.fromEntries(Object.entries(obj(obj(raw).arch)).filter(([, v]) => Number.isFinite(v))), base: Number.isFinite(obj(raw).base) ? obj(raw).base : 0 });
const last = (talk) => talk.at(-1)?.w ?? 0;
export const isAway = (talk, key, box) => box.arch[key] !== undefined && last(talk) <= box.arch[key];
/** Lines from the other side that this user has not looked at. A GM reads for everybody the characters write to, so there the other side is the character. */
export const newLines = (talk, seen, { gm = false, base = 0 } = {}) => talk.filter((m) => (gm ? m.me : !m.me) && (m.w ?? 0) > Math.max(seen ?? 0, gm ? base : 0)).length;
/** The stamp that makes the latest line from the other side new again, or null when they never wrote. */
export function unreadStamp(talk, gm = false) { const m = [...talk].reverse().find((x) => (gm ? x.me : !x.me)); return m ? (m.w ?? 1) - 1 : null; }
