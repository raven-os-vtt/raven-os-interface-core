/**
 * call.js — the phone screen in the middle of a player's view while somebody calls. It only draws: what a call means is decided by whoever
 * opens it (contacts-ui.js). One call at a time.
 *
 *   const call = openCall(state)      call.show(state) · call.close() · call.alive()
 *   state: { tone: 'ring' | 'line' | 'miss' | 'met', tag, name, img?, sub?, say?, note?, buttons: [{ label, cls?, run }], after?: { ms, run } }
 *   A button's `run`, and `after.run`, give the next state, or nothing to close the screen.
 */
import { initials } from './threads.js';

const esc = (t) => foundry.utils.escapeHTML(String(t ?? ''));
const hasPic = (img) => !!img && !/mystery-man/.test(img);
let now = null;
/** Is the phone in use: ringing, or somebody on the line? A missed call or a new contact that is still on screen makes way for the next call. */
export const callUp = () => !!now?.alive() && now.busy();

export function openCall(state) {
  now?.close();
  const el = document.createElement('section'); el.id = 'ros-call'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-live', 'assertive');
  let timer = null, runs = [];
  const call = { alive: () => el.isConnected, busy: () => /ring|line/.test(el.className), close() { clearTimeout(timer); el.remove(); if (now === call) now = null; }, show(s) {
    clearTimeout(timer); runs = s.buttons ?? []; el.className = s.tone; el.setAttribute('aria-label', `${s.tag}: ${s.name}`);
    el.innerHTML = `<b class="tag">${esc(s.tag)}</b><div class="who"><i class="wave" aria-hidden="true"></i><span aria-hidden="true">${hasPic(s.img) ? `<img src="${esc(s.img)}" alt="">` : /^unknown number$/i.test(s.name) ? '?' : esc(initials(s.name))}</span></div>
      <h2>${esc(s.name)}</h2>${s.sub ? `<p class="sub">${esc(s.sub)}</p>` : ''}${s.say ? `<p class="now">“${esc(s.say)}”</p>` : ''}${s.note ? `<p class="sub">${esc(s.note)}</p>` : ''}
      ${runs.length ? `<footer>${runs.map((b, i) => `<button type="button" class="${b.cls ?? ''}" data-i="${i}">${esc(b.label)}</button>`).join('')}</footer>` : ''}<button type="button" class="shut" aria-label="Close">×</button>`;
    if (s.after) timer = setTimeout(() => step(s.after.run), s.after.ms);
  } };
  async function step(run) {
    clearTimeout(timer); for (const b of el.querySelectorAll('footer button')) b.disabled = true;
    try { const next = await run?.(); if (!call.alive()) return; if (next) call.show(next); else call.close(); }
    catch (e) { console.error('raven-os-interface-core | call', e); ui.notifications.error(e?.message ?? 'That did not work.'); call.close(); }
  }
  // Closing a call that still rings is letting it ring: whoever opened it hears about it.
  el.addEventListener('click', (ev) => { const b = ev.target.closest('button'); if (!b) return; if (!b.classList.contains('shut')) return step(runs[Number(b.dataset.i)]?.run); const shut = el.classList.contains('ring') ? runs.find((x) => x.miss) : null; if (shut) shut.run(); call.close(); });
  now = call; call.show(state); document.body.append(el);
  try { if (CONFIG.sounds?.notification) foundry.audio.AudioHelper.play({ src: CONFIG.sounds.notification, volume: 0.5, autoplay: true, loop: false }, false); } catch { /* a call without a sound is still a call */ }
  return call;
}
