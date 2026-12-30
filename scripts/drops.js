/**
 * drops.js — something dragged onto one of our windows (0.26.0), the same way in every RAVEN//OS module.
 *
 *   const { drops } = game.modules.get('raven-os-interface-core').api;
 *   drops.zone(element, { take: (data, ev) => ... });              // anything Foundry can drag: { type, uuid, … }
 *   drops.zone(element, { type: 'Item', take: ({ uuid }) => ... }); // items only; anything else goes on to whoever is behind
 *
 * The item search on Ctrl+Space (Quick Insert), a compendium, the sidebar and a sheet all hand over Foundry's own drop data, so nothing here knows
 * about any of them. While something is held over a zone it is marked (class `ros-drop`, ros-kit.css). What a drop means is the module's own.
 */
const ID = 'raven-os-interface-core', ON = 'ros-drop';

/** What is being dropped, as Foundry describes it, or null. */
export function dataOf(ev) { try { const d = JSON.parse(ev.dataTransfer?.getData('text/plain') || 'null'); return d && typeof d === 'object' && typeof d.type === 'string' ? d : null; } catch { return null; } }
/** The uuid of the item in a drag, or null when it is something else. */
export function itemOf(ev) { const d = dataOf(ev); return d?.type === 'Item' && typeof d.uuid === 'string' ? d.uuid : null; }
/** A drag takes the cursor out of the item search, and Esc would then close the windows under it instead. Quick Insert, when it is what is open, gets it back. */
export function backToSearch() { try { const q = globalThis.QuickInsert?.app; if (q?.visible) q.focus?.(); } catch { /* another version, or none */ } }

/** `el` takes what is dropped on it. `take(data, ev)` runs once for each drop; `type`: only that kind. A zone inside a zone keeps to itself. */
export function zone(el, { type = null, take } = {}) {
  if (!el || typeof take !== 'function') return; let deep = 0; const mark = (on) => el.classList.toggle(ON, on);
  el.addEventListener('dragenter', (ev) => { ev.preventDefault(); ev.stopPropagation(); deep += 1; mark(true); });
  el.addEventListener('dragleave', (ev) => { ev.stopPropagation(); deep = Math.max(0, deep - 1); if (!deep) mark(false); });
  el.addEventListener('dragover', (ev) => { ev.preventDefault(); if (ev.dataTransfer) ev.dataTransfer.dropEffect = ev.dataTransfer.effectAllowed === 'move' ? 'move' : 'copy'; });
  el.addEventListener('drop', async (ev) => {
    deep = 0; mark(false); const data = dataOf(ev); if (!data || (type && data.type !== type) || (data.type === 'Item' && typeof data.uuid !== 'string')) return;
    ev.preventDefault(); ev.stopPropagation(); try { await take(data, ev); } catch (e) { console.error(`${ID} | a drop`, e); ui.notifications.error('That could not be taken. Nothing was changed.'); } backToSearch();
  });
}
export const dropsApi = Object.freeze({ zone, dataOf, itemOf, backToSearch });
