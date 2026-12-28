/**
 * signals.js — one place for what RAVEN//OS plays and pops up on this screen (0.23.0), for every RAVEN//OS module.
 *
 *   const { signals } = game.modules.get('raven-os-interface-core').api;
 *   signals.play('offer');                    // one of signals.events: the user's own sound for it, once, or nothing
 *   const ring = signals.play('call', { loop: true }); ring?.stop();
 *   if (signals.shows(true)) …                // may something that needs the user pop up over the map? (false: something routine)
 *
 * Volume follows Foundry's own Interface slider. The sounds are made in code. Files in the world's own folder `raven-sounds` are offered too: a GM's
 * browser reads that folder by itself (`sound-files`), and every user picks for themselves. In the Classic interface it is as before: Foundry's notification sound, and everything shows.
 */
import { EVENTS, TONES, CALL_RINGS, cleanSounds, soundOf, maySound, mayShow, filesFrom, offered } from './signals-core.js';

const ID = 'raven-os-interface-core';
const get = (key) => { try { return game.settings.get(ID, key); } catch { return null; } };
const deck = () => document.documentElement.classList.contains('ros-deck');
export const sounds = () => cleanSounds(get('sounds'));
export const files = () => offered(get('sound-files'));
export const setSounds = (change) => { const s = sounds(); return game.settings.set(ID, 'sounds', cleanSounds({ ...s, ...change, pick: { ...s.pick, ...(change.pick ?? {}) }, loud: { ...s.loud, ...(change.loud ?? {}) } })); };
let last = null, trying = null;

/** A sound made in code, through Foundry's interface channel. */
function tone(def, volume, loop, ended) {
  const ctx = game.audio?.interface; if (!ctx || ctx.state === 'closed') return null;
  const out = ctx.createGain(); out.gain.value = volume; out.connect(ctx.gainNode ?? ctx.destination); let live = new Set(), timer = null, over = false;
  const once = () => { const t0 = ctx.currentTime + .02; for (const [f, at, len, loud] of def.notes) { const o = ctx.createOscillator(), g = ctx.createGain(); o.type = def.wave; o.frequency.value = f; g.gain.setValueAtTime(0, t0 + at); g.gain.linearRampToValueAtTime(loud, t0 + at + .008); g.gain.setValueAtTime(loud, t0 + at + len * .6); g.gain.exponentialRampToValueAtTime(.0008, t0 + at + len + .06); o.connect(g).connect(out); o.start(t0 + at); o.stop(t0 + at + len + .08); live.add(o); o.onended = () => live.delete(o); } };
  once(); if (loop) timer = setInterval(once, (def.every ?? 2.5) * 1000); else timer = setTimeout(() => ended?.(), Math.max(...def.notes.map(([, at, len]) => at + len)) * 1000 + 150);
  return { stop() { if (over) return; over = true; clearInterval(timer); for (const o of live) try { o.stop(); } catch { /* it had ended */ } out.disconnect(); } };
}
function file(src, volume, loop, ended) {
  let sound = null, over = false;
  Promise.resolve(foundry.audio.AudioHelper.play({ src, volume, loop, autoplay: true, channel: 'interface' }, false)).then((s) => { sound = s; if (over) return void s?.stop?.(); if (!s) return void ended?.(); if (!loop) s.addEventListener?.('end', () => ended?.(), { once: true }); }).catch((e) => { console.warn(`${ID} | sound`, e); ended?.(); });
  return { stop() { over = true; sound?.stop?.(); } };
}
/** Play one sound by its name or path. */
export function playSound(which, { volume = 1, loop = false, ended = null } = {}) { if (!which || !(volume > 0)) return null; try { return TONES[which] ? tone(TONES[which], volume, loop, ended) : file(which, volume, loop, ended); } catch (e) { console.warn(`${ID} | sound`, e); return null; } }
export function play(event, { loop = false } = {}) {
  if (!EVENTS[event]) return null;
  if (!deck()) { if (['call', 'message', 'done'].includes(event) && CONFIG.sounds?.notification) try { foundry.audio.AudioHelper.play({ src: CONFIG.sounds.notification, volume: event === 'call' ? .5 : .4, autoplay: true, loop: false }, false); } catch { /* silence is fine */ } return null; }
  const s = sounds(), now = Date.now(); if (game.audio?.locked || !maySound(event, s, last, now)) return null;
  const which = soundOf(event, s, files()); if (!which) return null;
  if (event !== 'tap' || !last || now - last.at > 600) last = { event, at: now };
  return playSound(which, { volume: (s.volume / 100) * ((s.loud[event] ?? 100) / 100), loop });
}
/** Trying a sound out in Settings, also while sounds are off: one at a time, whole, and a ringtone rings on as a real call does until it is stopped. */
let told = null;
export const onTrying = (fn) => { told = fn; };
export const tryingOut = () => trying?.event ?? null;
export function stopTrying() { const t = trying; if (!t) return; trying = null; clearTimeout(t.timer); t.sound?.stop(); told?.(); }
/** `once`: play it one time, also a ringtone (a slider was moved). */
export function hear(event, which = null, { once = false } = {}) {
  stopTrying(); const s = sounds(), loop = event === 'call' && !once, mine = { event, sound: null, timer: null }, over = () => { if (trying === mine) stopTrying(); };
  trying = mine; mine.sound = playSound(which ?? soundOf(event, s, files()), { volume: Math.max(.05, s.volume / 100) * ((s.loud[event] ?? 100) / 100), loop, ended: over });
  if (!mine.sound) { trying = null; return false; } if (loop) mine.timer = setTimeout(over, CALL_RINGS); return true;
}

/* ---- files from the world's own folder, and from another one a GM points at ---- */
const picker = () => foundry.applications.apps.FilePicker.implementation;
/** Where a world keeps sounds of its own. It belongs to the world, so no update of a module touches it and nothing in it is ever published with one. */
export const ownFolder = () => `worlds/${game.world.id}/raven-sounds`;
const mayRead = () => game.user.isGM && game.user.can('SETTINGS_MODIFY') && game.user.can('FILES_BROWSE');
/** The audio files of a folder, and of the folders in it. */
async function listFolder(path) { const top = await picker().browse('data', path), found = [...top.files]; for (const d of top.dirs.slice(0, 20)) try { found.push(...(await picker().browse('data', d)).files); } catch { /* a folder we may not read */ } return filesFrom(found); }
const keep = async (change) => { const was = get('sound-files') ?? {}, now = { ...was, ...change }; if (JSON.stringify(was) !== JSON.stringify(now)) await game.settings.set(ID, 'sound-files', now); return now; };
/** Read the world's own folder. No such folder: no files. Any other trouble leaves the list as it was. */
export async function readOwn() {
  if (!mayRead()) throw new Error('Only a GM who may change settings can do this.');
  try { const own = await listFolder(ownFolder()); return (await keep({ own, ...(get('sound-files')?.folder === ownFolder() ? { folder: '', list: [] } : {}) })).own; } catch (e) { if (!/does not exist/i.test(e?.message ?? '')) throw e; await keep({ own: [] }); return []; }
}
/** GM: Foundry's own file window on that folder, to put sounds in. It makes the folder when it is not there yet, and reads it when the window closes. */
export async function addSounds(done) {
  if (!mayRead()) throw new Error('Only a GM who may change settings can do this.');
  try { await picker().browse('data', ownFolder()); } catch { await picker().createDirectory('data', ownFolder(), {}); }
  const win = new (picker())({ type: 'audio', current: ownFolder() }); win.addEventListener('close', () => { readOwn().then((l) => done?.(l)).catch((e) => console.warn(`${ID} | sounds`, e)); }, { once: true }); await win.browse(ownFolder());
}
/** GM: read another folder in Foundry's Data, for everybody to pick from. '' takes it off the list. */
export async function readFolder(folder) {
  if (!mayRead()) throw new Error('Only a GM who may change settings can do this.');
  const path = String(folder ?? '').trim().replace(/^\/+|\/+$/g, ''); if (!path || path === ownFolder()) { await keep({ folder: '', list: [] }); return path ? readOwn() : []; }
  return (await keep({ folder: path, list: await listFolder(path) })).list;
}
export const shows = (needs = true) => !deck() || mayShow(needs, get('popups') ?? 'all');
export function registerSignals() {
  game.settings.register(ID, 'sounds', { scope: 'client', config: false, type: Object, default: {} });
  game.settings.register(ID, 'sound-files', { scope: 'world', config: false, type: Object, default: {} });
  game.settings.register(ID, 'popups', { name: 'Pop-ups over the map (Deck)', hint: 'What may come up over the map by itself. Whatever does not still waits for you on the RAVEN//OS button, on Home and under the bell.', scope: 'client', config: true, type: String, choices: { all: 'Everything', needs: 'Only what needs me', none: 'Nothing' }, default: 'all' });
}
export function startSignals() { document.addEventListener('click', (ev) => { if (ev.isTrusted && deck() && ev.target.closest?.('.ros button, #deck-agent button, #deck-quick button')) play('tap'); }, true);
  Hooks.on('closeApplicationV2', (app) => { if (app?.id === 'raven-os-console') stopTrying(); });
  // One GM's browser reads the world's folder when it signs in: put a file in, and it is on everybody's list from then on.
  if (game.users.activeGM?.isSelf && mayRead()) readOwn().catch((e) => console.warn(`${ID} | sounds`, e)); }
export const signalsApi = Object.freeze({ version: 1, events: Object.freeze(Object.keys(EVENTS)), play, shows, hear });
