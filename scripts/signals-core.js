/**
 * signals-core.js — what RAVEN//OS may play and show on a player's screen, without Foundry: the kinds of events, the sounds made in code,
 * what a user saved about them, and when a sound stays out. Tests: tests/signals.test.mjs. Playing: signals.js.
 */
/** Every event that can have a sound. `needs`: it wants something from you (or went wrong); the others are routine. Higher `rank` wins when two come at once. */
export const EVENTS = Object.freeze({
  call: { label: 'Incoming call', hint: 'Rings until you answer or it is missed.', sound: 'ring', rank: 6, needs: true },
  alert: { label: 'Something needs you', hint: 'A decision, a meeting, a price, or a deal that went wrong.', sound: 'alert', rank: 5, needs: true },
  offer: { label: 'Job offer', hint: 'A new requisition or a gig for you.', sound: 'offer', rank: 4, needs: true },
  message: { label: 'Message', hint: 'Somebody wrote to you, or a new number.', sound: 'message', rank: 3, needs: true },
  done: { label: 'Delivered, or done', hint: 'Goods arrive, a deal is closed.', sound: 'done', rank: 2, needs: false },
  update: { label: 'A job moves on', hint: 'On its way, agreed, running late.', sound: '', rank: 1, needs: false },
  tap: { label: 'Buttons', hint: 'A quiet tick when you click in RAVEN//OS.', sound: '', rank: 0, needs: false },
});
/** Sounds made in code: no files, no licence. Notes are [frequency, start, length, loudness], `wave` is the oscillator, `every` how often a ringtone repeats (seconds). */
export const TONES = Object.freeze({
  ring: { label: 'Night line', wave: 'triangle', every: 2.6, notes: [[660, 0, .16, .5], [880, .18, .16, .5], [660, .36, .16, .5], [880, .54, .3, .5]] },
  ringLow: { label: 'Old handset', wave: 'square', every: 2.8, notes: [[440, 0, .05, .2], [480, .05, .05, .2], [440, .1, .05, .2], [480, .15, .05, .2], [440, .2, .05, .2], [480, .25, .05, .2], [440, .8, .05, .2], [480, .85, .05, .2], [440, .9, .05, .2], [480, .95, .05, .2], [440, 1, .05, .2], [480, 1.05, .05, .2]] },
  ringNeon: { label: 'Neon pulse', wave: 'sawtooth', every: 2.4, notes: [[330, 0, .12, .22], [494, .14, .12, .22], [659, .28, .12, .22], [494, .42, .12, .22], [659, .56, .34, .22]] },
  message: { label: 'Two notes', wave: 'sine', notes: [[784, 0, .1, .5], [1175, .11, .2, .5]] },
  ping: { label: 'Single ping', wave: 'sine', notes: [[1047, 0, .28, .5]] },
  offer: { label: 'Rising', wave: 'triangle', notes: [[523, 0, .1, .5], [659, .1, .1, .5], [784, .2, .24, .5]] },
  done: { label: 'Settled', wave: 'sine', notes: [[659, 0, .1, .4], [988, .1, .3, .4]] },
  alert: { label: 'Look up', wave: 'triangle', notes: [[880, 0, .1, .55], [698, .13, .1, .55], [880, .26, .2, .55]] },
  low: { label: 'Low pulse', wave: 'square', notes: [[196, 0, .12, .25], [196, .2, .18, .25]] },
  tick: { label: 'Tick', wave: 'sine', notes: [[1400, 0, .025, .3]] },
});
export const RINGS = Object.freeze(['ring', 'ringLow', 'ringNeon']);
export const VOLUME = 60;
/** How long a call rings before it counts as missed (milliseconds): on the phone screen, and at most when a ringtone is tried out in Settings. */
export const CALL_RINGS = 45000;
const num = (v, or) => (Number.isFinite(Number(v)) && v !== null && v !== '' ? Math.max(0, Math.min(100, Math.round(Number(v)))) : or);
/** What a user saved, made whole: { on, volume, only, pick: { event: sound }, loud: { event: 0-100 } }. '' as a sound is silence; a path is a file. */
export function cleanSounds(raw) {
  const r = raw && typeof raw === 'object' ? raw : {}, pick = {}, loud = {};
  for (const k of Object.keys(EVENTS)) { const p = r.pick?.[k]; if (typeof p === 'string' && p.length < 400) pick[k] = p; const l = num(r.loud?.[k], null); if (l !== null) loud[k] = l; }
  return { on: r.on !== false, volume: num(r.volume, VOLUME), only: r.only === true, pick, loud };
}
/** The sound of an event: the user's choice, else ours. A file that is no longer offered falls back to ours. */
export function soundOf(event, s, files = []) { const p = s.pick[event]; if (p === undefined) return EVENTS[event]?.sound ?? ''; if (p === '' || TONES[p]) return p; return files.some((f) => f.path === p) ? p : EVENTS[event]?.sound ?? ''; }
/** Whether an event may sound now. `last`: { event, at }. The same event again within two seconds, or a lesser one right after another, stays out. */
export function maySound(event, s, last, now) {
  const e = EVENTS[event]; if (!e || !s.on || (s.only && !e.needs)) return false;
  if (!last || event === 'call') return true;
  const ago = now - last.at; if (event === 'tap') return ago > 60;
  return !(last.event === event && ago < 2000) && !(ago < 600 && e.rank <= (EVENTS[last.event]?.rank ?? 0));
}
/** Whether something may pop up over the map. `choice`: 'needs' (what needs you), 'all' or 'none'. */
export const mayShow = (needs, choice) => (choice === 'none' ? false : choice === 'all' ? true : needs === true);
const AUDIO = /\.(mp3|ogg|oga|opus|wav|webm|flac|m4a|aac)$/i;
/** The files everybody can pick from: the world's own folder first, then another one a GM pointed at. `saved` is the world setting { own, folder, list }. */
export function offered(saved) { const seen = new Set(), of = (l) => (Array.isArray(l) ? l : []).filter((f) => typeof f?.path === 'string' && typeof f.label === 'string' && !seen.has(f.path) && seen.add(f.path)); return [...of(saved?.own), ...of(saved?.list)]; }
/** Files in a folder as choices: a readable name from the file's own, sorted. */
export const filesFrom = (paths) => [...new Set(paths.filter((p) => typeof p === 'string' && AUDIO.test(p)))].slice(0, 200).map((path) => ({ path, label: decodeURIComponent(path.split('/').pop()).replace(AUDIO, '').replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim() })).sort((a, b) => a.label.localeCompare(b.label));
