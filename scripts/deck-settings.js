/**
 * deck-settings.js — RAVEN//OS settings as an app in the console (Deck, 0.24.0): how it looks, the desktop, what may pop up and sound, and what
 * our other modules offer, sorted by what it is about (settings-core.js). It says for every choice whom it is for: this computer, you, or the
 * whole world. Yours are kept at once. What counts for everybody is collected and saved with one button, by somebody Foundry lets change it.
 */
import { consoleApi } from './console.js';
import { EVENTS, RINGS, TONES } from './signals-core.js';
import { files, hear, readFolder, setSounds, sounds } from './signals.js';
import { OURS, PAGES, forWhom, kindOf, onPage, valueOf } from './settings-core.js';
import { customise } from './deck-nav.js';

const ID = 'raven-os-interface-core', PAGE = 'raven-os-settings', core = () => game.modules.get(ID)?.api;
const at = { page: 'look', draft: {}, reload: false, folder: null };
const esc = (t) => foundry.utils.escapeHTML(String(t ?? ''));
const words = (t) => esc(game.i18n.localize(t ?? '')), fa = (c) => `<i class="${c}" aria-hidden="true"></i>`;
const all = () => [...game.settings.settings.values()], idOf = (s) => `${s.namespace}.${s.key}`;
const may = () => game.user.can('SETTINGS_MODIFY');
export const openSettings = (page = 'look') => { at.page = page; return consoleApi.go(PAGE); };

/** One setting as a row. World settings wait in the draft until they are saved. */
function row(ui, s) {
  const id = idOf(s), world = s.scope === 'world', now = world && id in at.draft ? at.draft[id] : game.settings.get(s.namespace, s.key), kind = kindOf(s), r = s.range ?? {}, off = world && !may() ? ' disabled' : '', label = `aria-label="${words(s.name)}"`;
  const set = async (raw) => {
    const v = valueOf(s, raw);
    if (world) { if (v === game.settings.get(s.namespace, s.key)) delete at.draft[id]; else at.draft[id] = v; ui.redraw(); return; }
    await game.settings.set(s.namespace, s.key, v); if (s.requiresReload) at.reload = true; ui.redraw(); return `${game.i18n.localize(s.name)}: saved.`;
  };
  const f = ui.field(`set:${id}`, set), input = kind === 'switch' ? `<label class="ds-switch"><input type="checkbox" ${f} ${now ? 'checked' : ''} ${label}${off}><i></i><span>${now ? 'On' : 'Off'}</span></label>`
    : kind === 'choice' ? `<select ${f} ${label}${off}>${Object.entries(s.choices).map(([k, t]) => `<option value="${esc(k)}"${String(now) === k ? ' selected' : ''}>${words(t)}</option>`).join('')}</select>`
    : kind === 'number' ? `<input type="number" ${f} value="${esc(now)}" ${r.min !== undefined ? `min="${r.min}"` : ''} ${r.max !== undefined ? `max="${r.max}"` : ''} step="${r.step ?? 'any'}" ${label}${off}>` : `<input type="text" ${f} value="${esc(now)}" ${label}${off}>`;
  return `<div class="ds-row${id in at.draft ? ' new' : ''}"><div><b>${words(s.name)}</b>${s.hint ? `<small>${words(s.hint)}</small>` : ''}${s.requiresReload ? '<small class="ds-amber">Counts after a reload.</small>' : ''}</div>${input}</div>`;
}
const card = (title, who, inner, tone = '') => (inner ? `<section class="ds-card ${tone}"><h2>${title}${who ? `<em>${who}</em>` : ''}</h2>${inner}</section>` : '');
/** Settings grouped by whom they are for. */
const rows = (ui, page) => { const list = onPage(all(), page), by = new Map(); for (const s of list) { const k = forWhom(s); by.set(k, [...(by.get(k) ?? []), s]); } return by; };
const cards = (ui, page) => [...rows(ui, page)].map(([who, l]) => card(who, '', l.map((s) => row(ui, s)).join(''))).join('');
const link = (ui, key, run, icon, title, hint) => `<div class="ds-row"><div><b>${title}</b><small>${hint}</small></div>${ui.button(key, run, 'deck-btn cyan', `${fa(icon)}<span>Open</span>`, `aria-label="Open: ${esc(title)}"`)}</div>`;

const draw = {
  look: (ui) => cards(ui, 'look') + card('All at once', 'Only this computer', link(ui, 'look', () => { core().openSetup(); }, 'fa-solid fa-bolt', 'Everything in the RAVEN//OS look', "Turns every RED part on or off together, and sets Pneuma's chat cards to match.")),
  desk: (ui) => cards(ui, 'desk') + card('Shortcuts', 'Only you, on every computer', link(ui, 'dock', () => customise('dock'), 'fa-solid fa-table-cells-large', 'The dock', 'Which apps stand in it, and in what order.') + link(ui, 'pins', () => customise('quick'), 'fa-solid fa-map', 'The icons on the map', 'Which apps are one click away under the RAVEN//OS button, in which order and colour.'))
    + card('Good to know', '', `<p class="ds-p">Drag the console by its title bar and pull it by its corner: it keeps its size. <b>Edit</b> on Home moves and hides what stands there. Shift + O opens and closes RAVEN//OS.</p>`),
  note: (ui) => cards(ui, 'note') + card('What never gets lost', '', `<p class="ds-p">Whatever does not pop up waits for you: on the RAVEN//OS button as a number, under the bell, and in Recent on Home.</p>`),
  ease: (ui) => cards(ui, 'ease') + card('From Foundry itself', 'Only this computer', `<p class="ds-p">Letter size, colours and Foundry's own photosensitive mode are in Configure Settings.</p><div class="ds-acts">${ui.button('fvtt', () => { game.settings.sheet.render(true); }, 'deck-btn cyan', 'Configure Settings')}</div>`),
  mine: (ui) => cards(ui, 'mine') || '<p class="ds-p">Your modules have nothing here to choose.</p>',
  sound(ui) {
    const s = sounds(), list = files(), save = async (change) => { await setSounds(change); ui.redraw(); }, quiet = game.audio?.locked;
    const opts = (event) => { const mine = s.pick[event] ?? EVENTS[event].sound, tones = Object.entries(TONES).filter(([k]) => (event === 'call' ? RINGS.includes(k) : !RINGS.includes(k))); return `<option value=""${mine === '' ? ' selected' : ''}>No sound</option><optgroup label="RAVEN//OS">${tones.map(([k, t]) => `<option value="${k}"${mine === k ? ' selected' : ''}>${esc(t.label)}</option>`).join('')}</optgroup>${list.length ? `<optgroup label="Your world's sounds">${list.map((x) => `<option value="${esc(x.path)}"${mine === x.path ? ' selected' : ''}>${esc(x.label)}</option>`).join('')}</optgroup>` : ''}`; };
    const line = ([event, e]) => { const none = (s.pick[event] ?? e.sound) === ''; return `<div class="ds-row ds-sound${s.on && !(s.only && !e.needs) ? '' : ' off'}"><div><b>${e.label}</b><small>${e.hint}</small></div><select ${ui.field(`snd:${event}`, async (v) => { await save({ pick: { [event]: v } }); if (v) hear(event, v); })} aria-label="Sound for: ${e.label}">${opts(event)}</select>
      <input type="range" min="0" max="100" step="5" value="${s.loud[event] ?? 100}" ${ui.field(`loud:${event}`, async (v) => { await save({ loud: { [event]: Number(v) } }); hear(event); })} aria-label="How loud: ${e.label}" title="How loud, of the volume above" ${none ? 'disabled' : ''}>${ui.button(`hear:${event}`, () => { hear(event); }, 'deck-btn cyan', `${fa('fa-solid fa-play')}<span>Play</span>`, `aria-label="Play: ${e.label}"${none ? ' disabled' : ''}`)}</div>`; };
    return card('Volume', 'Only this computer', `<div class="ds-row"><div><b>RAVEN//OS makes sounds</b><small>Off: silence, whatever is chosen below.</small></div><label class="ds-switch"><input type="checkbox" ${ui.field('snd-on', (v) => save({ on: v }))} ${s.on ? 'checked' : ''} aria-label="RAVEN//OS makes sounds"><i></i><span>${s.on ? 'On' : 'Off'}</span></label></div>
      <div class="ds-row"><div><b>How loud</b><small>On top of this, Foundry's own Interface volume counts too.</small></div><input type="range" min="0" max="100" step="5" value="${s.volume}" ${ui.field('snd-vol', async (v) => { await save({ volume: Number(v) }); hear('message'); })} aria-label="How loud"><span class="ds-n">${s.volume}%</span></div>
      <div class="ds-row"><div><b>Quiet: only what needs me</b><small>Calls, offers, messages and decisions still sound. Deliveries and progress do not.</small></div><label class="ds-switch"><input type="checkbox" ${ui.field('snd-only', (v) => save({ only: v }))} ${s.only ? 'checked' : ''} aria-label="Quiet: only what needs me"><i></i><span>${s.only ? 'On' : 'Off'}</span></label></div>${quiet ? '<p class="ds-p ds-amber">Your browser holds sounds back until you have clicked somewhere in Foundry.</p>' : ''}`)
      + card('What you hear', 'Only this computer', Object.entries(EVENTS).map(line).join(''));
  },
  gm(ui) {
    const by = new Map(); for (const s of onPage(all(), 'gm')) by.set(s.namespace, [...(by.get(s.namespace) ?? []), s]);
    const folder = at.folder ?? game.settings.get(ID, 'sound-files')?.folder ?? '', n = files().length;
    const own = `<div class="ds-row"><div><b>Sounds from a folder</b><small>Mp3, ogg or wav files in Foundry's Data folder, for everybody to pick from under Sounds. Only use sounds you may use. ${n ? `${n} in the list now.` : 'None yet.'}</small></div><input type="text" ${ui.field('folder', (v) => { at.folder = v; })} value="${esc(folder)}" placeholder="e.g. raven-sounds" aria-label="Folder with sounds"></div>
      <div class="ds-acts">${ui.button('read', async () => { const l = await readFolder(at.folder ?? folder); at.folder = null; ui.redraw(); return l.length ? `${l.length} sounds are in the list.` : folder || at.folder ? 'No sound files in that folder.' : 'The list is empty again.'; }, 'deck-btn cyan', 'Read the folder')}${ui.button('crews', () => { core().crews.openEditor(); }, 'deck-btn cyan', 'Edit crews…')}</div>`;
    return `${may() ? '' : '<p class="ds-p ds-amber">Foundry lets only some users change what counts for everybody. You can look, not change.</p>'}${[...by].map(([ns, l]) => card(OURS[ns], 'Everybody in this world', l.map((s) => row(ui, s)).join(''))).join('')}${card('RAVEN//OS', 'Everybody in this world', own)}`;
  },
};
function page(ctx, ui) {
  const shown = PAGES.filter(([, , , gm]) => !gm || ctx.isGM); if (!shown.some(([k]) => k === at.page)) at.page = 'look';
  const n = Object.keys(at.draft).length, title = shown.find(([k]) => k === at.page)[1], go = (k) => () => { at.page = k; ui.redraw(); };
  const saveAll = async () => { let done = 0, again = false; for (const [id, v] of Object.entries(at.draft)) { const s = game.settings.settings.get(id); await game.settings.set(s.namespace, s.key, v); delete at.draft[id]; again ||= !!s.requiresReload; done++; } if (again) at.reload = true; ui.redraw(); return `${done} setting${done === 1 ? '' : 's'} saved for everybody.`; };
  return [`<div class="ds"><header class="ds-head"><h1>Settings</h1></header><div class="ds-two"><nav class="ds-nav" aria-label="Settings">${shown.map(([k, label, icon]) => ui.button(`page:${k}`, go(k), `ds-tab${at.page === k ? ' on' : ''}`, `${fa(icon)}<span>${label}</span>${k === 'gm' && n ? `<em>${n}</em>` : ''}`, `aria-current="${at.page === k}"`)).join('')}</nav>
    <div class="ds-page"><h2 class="ds-title">${title}</h2>${at.reload ? `<div class="ds-bar"><span>Something you changed counts after a reload.</span>${ui.button('reload', () => { foundry.utils.debouncedReload(); }, 'deck-btn cyan', 'Reload now')}</div>` : ''}${draw[at.page](ui)}
    ${n ? `<div class="ds-bar save"><span><b>${n} change${n === 1 ? '' : 's'} for everybody</b> not saved yet.</span>${ui.button('undo', () => { at.draft = {}; ui.redraw(); }, 'deck-btn', 'Undo')}${ui.button('save', saveAll, 'deck-act', 'Save for everybody')}</div>` : ''}</div></div></div>`, ''];
}
export const settingsApp = () => ({ id: PAGE, label: 'Settings', icon: 'fa-solid fa-gear', order: 880, bottom: true, page: 'drawn', draw: page });
