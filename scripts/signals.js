/**
 * signals.js — one place for what RAVEN//OS plays and pops up on this screen (0.23.0), for every RAVEN//OS module.
 *
 *   const { signals } = game.modules.get('raven-os-interface-core').api;
 *   signals.play('offer');                    // one of signals.events: the user's own sound for it, once, or nothing
 *   const ring = signals.play('call', { loop: true }); ring?.stop();
 *   if (signals.shows(true)) …                // may something that needs the user pop up over the map? (false: something routine)
 *
 * Volume follows Foundry's own Interface slider. The sounds are made in code; a GM can offer files from a folder of the world's Data
 * (`sound-files`), and every user picks for themselves. In the Classic interface it is as before: Foundry's notification sound, and everything shows.
 */
import { EVENTS, TONES, cleanSounds, soundOf, maySound, mayShow, filesFrom } from './signals-core.js';

const ID = 'raven-os-interface-core';
const get = (key) => { try { return game.settings.get(ID, key); } catch { return null; } };
const deck = () => document.documentElement.classList.contains('ros-deck');
export const sounds = () => cleanSounds(get('sounds'));
export const files = () => (Array.isArray(get('sound-files')?.list) ? get('sound-files').list : []);
export const setSounds = (change) => { const s = sounds(); return game.settings.set(ID, 'sounds', cleanSounds({ ...s, ...change, pick: { ...s.pick, ...(change.pick ?? {}) }, loud: { ...s.loud, ...(change.loud ?? {}) } })); };
let last = null, preview = null;

/** A sound made in code, through Foundry's interface channel. */
function tone(def, volume, loop) {
  const ctx = game.audio?.interface; if (!ctx || ctx.state === 'closed') return null;
  const out = ctx.createGain(); out.gain.value = volume; out.connect(ctx.gainNode ?? ctx.destination); let live = new Set(), timer = null, over = false;
  const once = () => { const t0 = ctx.currentTime + .02; for (const [f, at, len, loud] of def.notes) { const o = ctx.createOscillator(), g = ctx.createGain(); o.type = def.wave; o.frequency.value = f; g.gain.setValueAtTime(0, t0 + at); g.gain.linearRampToValueAtTime(loud, t0 + at + .008); g.gain.setValueAtTime(loud, t0 + at + len * .6); g.gain.exponentialRampToValueAtTime(.0008, t0 + at + len + .06); o.connect(g).connect(out); o.start(t0 + at); o.stop(t0 + at + len + .08); live.add(o); o.onended = () => live.delete(o); } };
  once(); if (loop) timer = setInterval(once, (def.every ?? 2.5) * 1000);
  return { stop() { if (over) return; over = true; clearInterval(timer); for (const o of live) try { o.stop(); } catch { /* it had ended */ } out.disconnect(); } };
}
function file(src, volume, loop) {
  let sound = null, over = false;
  Promise.resolve(foundry.audio.AudioHelper.play({ src, volume, loop, autoplay: true, channel: 'interface' }, false)).then((s) => { sound = s; if (over) s?.stop?.(); }).catch((e) => console.warn(`${ID} | sound`, e));
  return { stop() { over = true; sound?.stop?.(); } };
}
/** Play one sound by its name or path. */
export function playSound(which, { volume = 1, loop = false } = {}) { if (!which || !(volume > 0)) return null; try { return TONES[which] ? tone(TONES[which], volume, loop) : file(which, volume, loop); } catch (e) { console.warn(`${ID} | sound`, e); return null; } }
export function play(event, { loop = false } = {}) {
  if (!EVENTS[event]) return null;
  if (!deck()) { if (['call', 'message', 'done'].includes(event) && CONFIG.sounds?.notification) try { foundry.audio.AudioHelper.play({ src: CONFIG.sounds.notification, volume: event === 'call' ? .5 : .4, autoplay: true, loop: false }, false); } catch { /* silence is fine */ } return null; }
  const s = sounds(), now = Date.now(); if (game.audio?.locked || !maySound(event, s, last, now)) return null;
  const which = soundOf(event, s, files()); if (!which) return null;
  if (event !== 'tap' || !last || now - last.at > 600) last = { event, at: now };
  return playSound(which, { volume: (s.volume / 100) * ((s.loud[event] ?? 100) / 100), loop });
}
/** Hear a sound from the settings page, also while sounds are off: one at a time. */
export function hear(event, which = null) { preview?.stop(); const s = sounds(); preview = playSound(which ?? soundOf(event, s, files()), { volume: Math.max(.05, s.volume / 100) * ((s.loud[event] ?? 100) / 100) }); const mine = preview; setTimeout(() => mine?.stop(), 6000); return !!preview; }
/** GM: read the audio files of a folder in the world's Data (and one level of folders in it), for everybody to pick from. */
export async function readFolder(folder) {
  if (!game.user.isGM) throw new Error('Only a GM can do this.');
  const path = String(folder ?? '').trim().replace(/^\/+|\/+$/g, ''); if (!path) { await game.settings.set(ID, 'sound-files', {}); return []; }
  const FP = foundry.applications.apps.FilePicker.implementation, top = await FP.browse('data', path), found = [...top.files];
  for (const d of top.dirs.slice(0, 20)) try { found.push(...(await FP.browse('data', d)).files); } catch { /* a folder we may not read */ }
  const list = filesFrom(found); await game.settings.set(ID, 'sound-files', { folder: path, list }); return list;
}
export const shows = (needs = true) => !deck() || mayShow(needs, get('popups') ?? 'needs');
export function registerSignals() {
  game.settings.register(ID, 'sounds', { scope: 'client', config: false, type: Object, default: {} });
  game.settings.register(ID, 'sound-files', { scope: 'world', config: false, type: Object, default: {} });
  game.settings.register(ID, 'popups', { name: 'Pop-ups over the map (Deck)', hint: 'What may come up over the map by itself. Everything else waits quietly on the RAVEN//OS button, on Home and under the bell.', scope: 'client', config: true, type: String, choices: { needs: 'Only what needs me', all: 'Everything', none: 'Nothing' }, default: 'needs' });
}
export function startSignals() { document.addEventListener('click', (ev) => { if (ev.isTrusted && deck() && ev.target.closest?.('.ros button, #deck-agent button, #deck-quick button')) play('tap'); }, true); }
export const signalsApi = Object.freeze({ version: 1, events: Object.freeze(Object.keys(EVENTS)), play, shows, hear });
