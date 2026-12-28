/**
 * hours.js — work hours, explained in one place for every RAVEN//OS module (0.22.0).
 *
 *   const { hours } = game.modules.get('raven-os-interface-core').api;
 *   hours.provide('my-module', (actor) => ({ hours: 51.5, days: 6, bank: 3.5, dayHours: 8 }));   // whoever keeps the balance
 *   hours.status(actor);   // that same object, or null
 *   hours.open(actor);     // the window "Work hours"
 *
 * Nothing is kept or spent here. The module that owns the hours (today the Fixer) says how many a character has; any other
 * module that costs hours calls `open` and gets the same explanation with the real numbers.
 *   hours: everything that can be spent now · days: whole downtime days behind it · bank: hours left over from days already opened
 *   note: one more line about it ('1 more day is kept for Medtech work.')
 *   dayHours: what one day gives · text: said instead of a balance, when there is none to show ("No downtime account yet.")
 */
const ID = 'raven-os-interface-core';
const givers = new Map();
const esc = (t) => foundry.utils.escapeHTML(String(t ?? ''));
const n = (x) => (Math.round((Number(x) || 0) * 100) / 100).toLocaleString('en-US');

function provide(id, fn) { if (!id || typeof fn !== 'function') throw new Error('hours.provide needs an id and a function.'); givers.set(String(id), fn); return () => givers.delete(String(id)); }
/** What the first module that knows says about this character. */
function status(actor) {
  if (!actor) return null;
  for (const [id, fn] of givers) { try { const s = fn(actor); if (s) return { dayHours: 8, ...s }; } catch (e) { console.warn(`${ID} | work hours: ${id}`, e); } }
  return null;
}
const downtime = () => (game.modules.get('pneuma-crewtools')?.active ? game.modules.get('pneuma-crewtools').api?.downtime?.open ?? null : null);

/** The window. `more`: extra buttons, [{ label, icon, run }]. Resolves when it is closed. */
async function open(actor = null, { more = [] } = {}) {
  const s = status(actor), per = s?.dayHours ?? 8, has = s && !s.text;
  const line = (a, b) => `<div class="dh-line"><span>${a}</span><b>${b}</b></div>`;
  const content = `<div class="ros-root ros-pad dh">${has ? `<section class="dh-now"><small>${esc(actor.name)}</small><h2>${n(s.hours)} h <span>available</span></h2>
      ${line(`${n(s.days)} downtime ${s.days === 1 ? 'day' : 'days'} × ${n(per)} h`, `${n(s.days * per)} h`)}${line('Left over from days already started', `${n(s.bank)} h`)}${s.note ? `<p class="dh-note">${esc(s.note)}</p>` : ''}</section>` : s?.text ? `<p class="dh-none">${esc(s.text)}</p>` : ''}
    <p><b>One downtime day gives ${n(per)} work hours.</b> A job costs only the hours it says. What is left of a day stays yours for the next job.</p>
    <p>Work hours are your own legwork: calling around, meeting people, haggling. Your GM's payouts give you downtime days.</p>
    <p class="dh-free"><b>Waiting is free.</b> A delivery or a meeting has a date on the campaign calendar. It costs you no work hours.</p></div>`;
  const go = downtime(), buttons = [...more.map((m, i) => ({ action: `more${i}`, label: m.label, icon: m.icon ?? 'fa-solid fa-arrow-right', callback: () => { m.run(); } })), ...(actor && go ? [{ action: 'downtime', label: 'Open Downtime', icon: 'fa-solid fa-hourglass-half', callback: () => { go(actor.id); } }] : []), { action: 'close', label: 'Close', icon: 'fa-solid fa-xmark', default: true }];
  await foundry.applications.api.DialogV2.wait({ window: { title: 'Work hours', icon: 'fa-solid fa-hourglass-half' }, classes: ['ros', 'ros-hours'], position: { width: 460 }, rejectClose: false, content, buttons });
}
export const hoursApi = Object.freeze({ provide, status, open });
