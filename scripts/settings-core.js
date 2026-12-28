/**
 * settings-core.js — how the RAVEN//OS settings page sorts what our modules registered (0.24.0), without Foundry. The page keeps nothing of its
 * own: it reads and writes the settings the modules already have. Tests: tests/settings.test.mjs. The page: deck-settings.js.
 */
export const OURS = Object.freeze({ 'raven-os-interface-core': 'RAVEN//OS', 'raven-os-fixer': 'Fixer', 'cpr-loadout-manager': 'Loadout Manager', 'raven-os-go-bag': 'Go-Bag', 'raven-crew-hq': 'Crew HQ' });
export const PAGES = Object.freeze([['look', 'Appearance', 'fa-solid fa-palette'], ['desk', 'Desktop', 'fa-solid fa-desktop'], ['keys', 'Shortcuts', 'fa-solid fa-table-cells-large'], ['note', 'Notifications', 'fa-solid fa-bell'], ['sound', 'Sounds', 'fa-solid fa-volume-high'], ['ease', 'Accessibility', 'fa-solid fa-universal-access'], ['mine', 'Module preferences', 'fa-solid fa-sliders'], ['gm', 'World settings (GM)', 'fa-solid fa-earth-americas', true]]);
const AT = Object.freeze({ interface: 'look', launcher: 'desk', 'console-at-login': 'desk', popups: 'note', calm: 'ease', 'clear-text': 'ease', 'raven-os-fixer.pings': 'note', 'raven-crew-hq.effects': 'ease' });
/** Which page a setting is on. A setting for the whole world is always on the GM's page; one nobody placed is under the module preferences. */
export function pageOf(s) { if (s.scope === 'world') return 'gm'; const id = `${s.namespace}.${s.key}`; return AT[id] ?? (s.namespace === 'raven-os-interface-core' ? AT[s.key] ?? (s.key.startsWith('red-') ? 'look' : 'mine') : 'mine'); }
/** How a setting is changed: 'switch', 'choice', 'number' or 'text'. null: not something a page can change. */
export function kindOf(s) { if (s.choices) return 'choice'; const t = typeof s.type === 'function' ? s.type.name : null; return t === 'Boolean' ? 'switch' : t === 'Number' ? 'number' : t === 'String' ? 'text' : null; }
/** Who a setting is for, in words. */
export const forWhom = (s) => (s.scope === 'world' ? 'Everybody in this world' : s.scope === 'user' ? 'Only you, on every computer' : 'Only this computer');
/** A value from a field as the setting wants it; an error says what is wrong. */
export function valueOf(s, raw) {
  const kind = kindOf(s); if (kind === 'switch') return raw === true || raw === 'true';
  if (kind === 'choice') { const keys = Object.keys(s.choices); if (!keys.includes(String(raw))) throw new Error('That is not one of the choices.'); return typeof s.type === 'function' && s.type.name === 'Number' ? Number(raw) : String(raw); }
  if (kind === 'number') { const n = Number(raw), r = s.range ?? {}; if (raw === '' || !Number.isFinite(n)) throw new Error('That has to be a number.'); if (r.min !== undefined && n < r.min) throw new Error(`Not less than ${r.min}.`); if (r.max !== undefined && n > r.max) throw new Error(`Not more than ${r.max}.`); return n; }
  return String(raw ?? '').trim();
}
/** The settings of our modules on one page, in the modules' order. `list`: Foundry's registered settings. */
export const onPage = (list, page) => Object.keys(OURS).flatMap((ns) => list.filter((s) => s.namespace === ns && s.config === true && kindOf(s) && pageOf(s) === page));
