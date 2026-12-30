/**
 * RAVEN//OS — Interface Core · one way to pick characters (0.17.0), for every RAVEN//OS window.
 *
 * Everybody is always on screen to tick. The box above them ticks a whole crew or everyone in one go, and says what is
 * ticked now. For other modules: `api.picker`.
 *
 *   html({ label, name, people, crews })   people: [{ value, name, player?, note?, off?, on? }], crews: [{ id, name, values }]
 *   wire(root)                             once, when the window is there
 *   picked(root, name)                     the ticked values
 */
const esc = (t) => foundry.utils.escapeHTML(String(t ?? ''));

/** Above the list: a tick for everybody and one for each crew (Kieran, 2026-12-27: no dropdown). What a group's tick says now: 'all', 'some' or ''. */
export const groupOf = (on, can, values) => { const l = values.filter((v) => can.includes(v)), n = l.filter((v) => on.includes(v)).length; return !l.length || !n ? '' : n === l.length ? 'all' : 'some'; };
export function html({ label = 'Who', name = 'to', people = [], crews = [] }) {
  const can = new Set(people.filter((p) => !p.off).map((p) => p.value));
  return `<div class="ros-pick" data-pick="${esc(name)}" data-crews="${esc(JSON.stringify(crews.map((c) => ({ id: c.id, values: c.values }))))}">
    <div class="ros-pick-sets"><b>${esc(label)}</b><label><input type="checkbox" data-group="all"${can.size ? '' : ' disabled'}><span>Everyone</span></label>${crews.map((c) => `<label><input type="checkbox" data-group="${esc(c.id)}"${c.values.some((v) => can.has(v)) ? '' : ' disabled'}><span>${esc(c.name)}</span></label>`).join('')}<output data-picked></output></div>
    <div class="ros-pick-list" role="group" aria-label="${esc(label)}">${people.map((p) => `<label${p.off ? ' class="off"' : ''}><input type="checkbox" name="${esc(name)}" value="${esc(p.value)}"${p.off ? ' disabled' : p.on ? ' checked' : ''}><span>${esc(p.name)}${p.player && p.player !== p.name ? ` <i>(${esc(p.player)})</i>` : ''}${p.note ? ` <small>${esc(p.note)}</small>` : ''}</span></label>`).join('')}</div></div>`;
}
export function wire(root) {
  for (const box of root.querySelectorAll('[data-pick]')) {
    const ticks = [...box.querySelectorAll('.ros-pick-list input[type="checkbox"]:not(:disabled)')], crews = JSON.parse(box.dataset.crews), can = ticks.map((t) => t.value);
    const groups = [...box.querySelectorAll('[data-group]')], of = (g) => (g.dataset.group === 'all' ? can : crews.find((c) => String(c.id) === g.dataset.group)?.values ?? []), told = box.querySelector('[data-picked]');
    const show = () => { const on = ticks.filter((t) => t.checked).map((t) => t.value); for (const g of groups) { const is = groupOf(on, can, of(g)); g.checked = is === 'all'; g.indeterminate = is === 'some'; } told.textContent = on.length ? `${on.length} picked` : 'Nobody yet'; };
    box.addEventListener('change', (ev) => { const g = ev.target.closest('[data-group]'); if (g) { const want = of(g); for (const t of ticks) if (want.includes(t.value)) t.checked = g.checked; } show(); });
    show();
  }
}
export const picked = (root, name = 'to') => [...root.querySelectorAll(`[data-pick="${CSS.escape(name)}"] .ros-pick-list input[type="checkbox"]:checked`)].map((t) => t.value);
export const pickerApi = Object.freeze({ html, wire, picked });
