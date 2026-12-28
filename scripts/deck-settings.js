/**
 * deck-settings.js — RAVEN//OS settings as an app in the console (Deck, 0.24.0; since 0.25.0 the one place, the look and the shortcuts included): how it
 * looks, the desktop, the dock and icons, what may pop up and sound, and what our other modules offer, sorted by what it is about (settings-core.js). It says for every choice whom it is for: this computer, you, or the
 * whole world. Yours are kept at once. What counts for everybody is collected and saved with one button, by somebody Foundry lets change it.
 */
import { consoleApi, deckData } from './console.js';
import { EVENTS, RINGS, TONES } from './signals-core.js';
import { addSounds, files, hear, ownFolder, readFolder, readOwn, setSounds, sounds, stopTrying, tryingOut } from './signals.js';
import { OURS, PAGES, forWhom, kindOf, onPage, valueOf } from './settings-core.js';
import { shortcutsPage } from './deck-nav.js';

const ID = 'raven-os-interface-core', PAGE = 'raven-os-settings', core = () => game.modules.get(ID)?.api;
export const SETTINGS = PAGE;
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
const card = (title, who, inner, tone = '', id = '') => (inner ? `<section class="ds-card ${tone}"${id ? ` data-card="${id}"` : ''}><h2>${title}${who ? `<em>${who}</em>` : ''}</h2>${inner}</section>` : '');
/** Settings grouped by whom they are for. */
const rows = (ui, page) => { const list = onPage(all(), page), by = new Map(); for (const s of list) { const k = forWhom(s); by.set(k, [...(by.get(k) ?? []), s]); } return by; };
const cards = (ui, page) => [...rows(ui, page)].map(([who, l]) => card(who, '', l.map((s) => row(ui, s)).join(''))).join('');
/** The look in one go: what was the window "My look". */
function allLook(ui) {
  const l = core().lookState(), full = l.on === l.of && !l.left, run = (fn) => async () => { const said = await fn(); ui.redraw(); return said; };
  const theirs = l.theirs ? `<p class="ds-p">Pneuma's Visual Tools, which draws the chat cards and Foundry's own windows:</p>${l.theirs.map((r) => `<div class="ds-row slim"><div><b>${esc(r.name)}</b></div><span class="ds-fact${r.same ? ' green' : ''}">${esc(r.value)}</span></div>`).join('')}` : '';
  return `<div class="ds-row"><div><b>Everything in the RAVEN//OS look</b><small>${full ? 'All of it is on.' : l.on ? `On for ${l.on} of ${l.of} parts of RED${l.left ? `, and ${l.left} of Pneuma's settings differ` : ''}.` : 'Now off.'} Off puts back what you had before.</small></div><div class="ds-pair">${ui.button('look:on', run(core().turnAllOn), 'deck-btn cyan', 'All on', full ? 'disabled' : '')}${ui.button('look:off', run(core().turnAllOff), 'deck-btn', 'All off', l.on || l.saved ? '' : 'disabled')}</div></div>${theirs}`;
}

const draw = {
  look: (ui) => cards(ui, 'look') + card('All at once', 'Only this computer', allLook(ui)),
  desk: (ui) => cards(ui, 'desk') + card('Good to know', '', `<p class="ds-p">Drag the console by its title bar and pull it by its corner: it keeps its size. <b>Edit</b> on Home moves and hides what stands there. Shift + O opens and closes RAVEN//OS.</p>`),
  keys: (ui, ctx) => shortcutsPage(ctx, ui),
  note: (ui) => cards(ui, 'note') + card('What never gets lost', '', `<p class="ds-p">Whatever does not pop up waits for you: on the RAVEN//OS button as a number, under the bell, and in Recent on Home.</p>`),
  ease: (ui) => cards(ui, 'ease') + card('From Foundry itself', 'Only this computer', `<p class="ds-p">Letter size, colours and Foundry's own photosensitive mode are in Configure Settings.</p><div class="ds-acts">${ui.button('fvtt', () => { game.settings.sheet.render(true); }, 'deck-btn cyan', 'Configure Settings')}</div>`),
  mine: (ui) => cards(ui, 'mine') || '<p class="ds-p">Your modules have nothing here to choose.</p>',
  sound(ui) {
    const s = sounds(), list = files(), save = async (change) => { await setSounds(change); ui.redraw(); }, quiet = game.audio?.locked;
    const opts = (event) => { const mine = s.pick[event] ?? EVENTS[event].sound, tones = Object.entries(TONES).filter(([k]) => (event === 'call' ? RINGS.includes(k) : !RINGS.includes(k))); return `<option value=""${mine === '' ? ' selected' : ''}>No sound</option><optgroup label="RAVEN//OS">${tones.map(([k, t]) => `<option value="${k}"${mine === k ? ' selected' : ''}>${esc(t.label)}</option>`).join('')}</optgroup>${list.length ? `<optgroup label="Your world's sounds">${list.map((x) => `<option value="${esc(x.path)}"${mine === x.path ? ' selected' : ''}>${esc(x.label)}</option>`).join('')}</optgroup>` : ''}`; };
    const line = ([event, e]) => { const none = (s.pick[event] ?? e.sound) === ''; return `<div class="ds-row ds-sound${s.on && !(s.only && !e.needs) ? '' : ' off'}"><div><b>${e.label}</b><small>${e.hint}</small></div><select ${ui.field(`snd:${event}`, async (v) => { await save({ pick: { [event]: v } }); if (v) hear(event, v); else stopTrying(); ui.redraw(); })} aria-label="Sound for: ${e.label}">${opts(event)}</select>
      <input type="range" min="0" max="100" step="5" value="${s.loud[event] ?? 100}" ${ui.field(`loud:${event}`, async (v) => { await save({ loud: { [event]: Number(v) } }); hear(event, null, { once: true }); })} aria-label="How loud: ${e.label}" title="How loud, of the volume above" ${none ? 'disabled' : ''}>${tryingOut() === event ? ui.button(`hear:${event}`, () => { stopTrying(); }, 'deck-btn cyan', `${fa('fa-solid fa-stop')}<span>Stop</span>`, `aria-label="Stop: ${e.label}"`) : ui.button(`hear:${event}`, () => { hear(event); }, 'deck-btn cyan', `${fa('fa-solid fa-play')}<span>Play</span>`, `aria-label="Play: ${e.label}"${none ? ' disabled' : ''}`)}</div>`; };
    return card('Volume', 'Only this computer', `<div class="ds-row"><div><b>RAVEN//OS makes sounds</b><small>Off: silence, whatever is chosen below.</small></div><label class="ds-switch"><input type="checkbox" ${ui.field('snd-on', (v) => save({ on: v }))} ${s.on ? 'checked' : ''} aria-label="RAVEN//OS makes sounds"><i></i><span>${s.on ? 'On' : 'Off'}</span></label></div>
      <div class="ds-row"><div><b>How loud</b><small>On top of this, Foundry's own Interface volume counts too.</small></div><input type="range" min="0" max="100" step="5" value="${s.volume}" ${ui.field('snd-vol', async (v) => { await save({ volume: Number(v) }); hear('message'); })} aria-label="How loud"><span class="ds-n">${s.volume}%</span></div>
      <div class="ds-row"><div><b>Quiet: only what needs me</b><small>Calls, offers, messages and decisions still sound. Deliveries and progress do not.</small></div><label class="ds-switch"><input type="checkbox" ${ui.field('snd-only', (v) => save({ only: v }))} ${s.only ? 'checked' : ''} aria-label="Quiet: only what needs me"><i></i><span>${s.only ? 'On' : 'Off'}</span></label></div>${quiet ? '<p class="ds-p ds-amber">Your browser holds sounds back until you have clicked somewhere in Foundry.</p>' : ''}`)
      + card('What you hear', 'Only this computer', Object.entries(EVENTS).map(line).join(''));
  },
  gm(ui) {
    const by = new Map(); for (const s of onPage(all(), 'gm')) by.set(s.namespace, [...(by.get(s.namespace) ?? []), s]);
    const saved = game.settings.get(ID, 'sound-files') ?? {}, folder = at.folder ?? saved.folder ?? '', mine = saved.own?.length ?? 0, more = files().length - mine, count = (l) => (l.length ? `${l.length} sound${l.length === 1 ? '' : 's'} in the list.` : 'No sound files in there yet.'), off = may() ? '' : 'disabled';
    const own = `<div class="ds-row"><div><b>Your own sounds and ringtones</b><small>Put mp3, ogg or wav files in <b class="ds-path">${esc(ownFolder())}</b> in Foundry's Data folder. RAVEN//OS reads it by itself when a GM signs in, and everybody can pick from them under Sounds. Only use sounds you may use. ${mine ? `${mine} there now.` : 'None there yet.'}</small></div><div class="ds-pair">${ui.button('snd:add', () => addSounds(() => ui.redraw()), 'deck-btn cyan', 'Add sounds…', off)}${ui.button('snd:own', async () => { const l = await readOwn(); ui.redraw(); return count(l); }, 'deck-btn', 'Read it now', off)}</div></div>
      <div class="ds-row"><div><b>Another folder with sounds</b><small>Only if you keep them somewhere else. ${more > 0 ? `${more} from there.` : 'Not used.'}</small></div><input type="text" ${ui.field('folder', (v) => { at.folder = v; })} value="${esc(folder)}" placeholder="e.g. shared/sounds" aria-label="Another folder with sounds"${off ? ' disabled' : ''}>${ui.button('read', async () => { const l = await readFolder(at.folder ?? folder), none = !(at.folder ?? folder); at.folder = null; ui.redraw(); return none ? 'That folder is off the list.' : count(l); }, 'deck-btn', 'Read', off)}</div>
      <div class="ds-row"><div><b>Crews</b><small>Which player and character belong together, for every RAVEN//OS module.</small></div>${ui.button('crews', () => { core().crews.openEditor(); }, 'deck-btn cyan', 'Edit crews…')}</div>`;
    /** Scrolls the page that holds the card, and nothing around it. */
    const show = (ns) => { const to = deckData.app()?.element?.querySelector(`[data-card="${ns}"]`); let box = to?.parentElement; while (box && !(box.scrollHeight > box.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(box).overflowY))) box = box.parentElement; if (box) box.scrollTop += to.getBoundingClientRect().top - box.getBoundingClientRect().top - 12; };
    const jump = (ns) => ui.button(`jump:${ns}`, () => { show(ns); }, 'deck-link', `${OURS[ns]}${fa('fa-solid fa-chevron-down')}`);
    return `<p class="ds-p">What you change here counts for everybody in this world, and only once you press "Save for everybody".${may() ? '' : ' <span class="ds-amber">Foundry lets only some users change it. You can look, not change.</span>'}</p><div class="ds-jumps">${[...by.keys()].filter((ns) => ns !== ID).map(jump).join('')}${jump(ID)}</div>
      ${[...by].filter(([ns]) => ns !== ID).map(([ns, l]) => card(OURS[ns], '', l.map((s) => row(ui, s)).join(''), '', ns)).join('')}${card(OURS[ID], '', (by.get(ID) ?? []).map((s) => row(ui, s)).join('') + own, '', ID)}`;
  },
};
function page(ctx, ui) {
  const shown = PAGES.filter(([, , , gm]) => !gm || ctx.isGM); if (!shown.some(([k]) => k === at.page)) at.page = 'look';
  const n = Object.keys(at.draft).length, title = shown.find(([k]) => k === at.page)[1], go = (k) => () => { at.page = k; ui.redraw(); };
  const saveAll = async () => { let done = 0, again = false; for (const [id, v] of Object.entries(at.draft)) { const s = game.settings.settings.get(id); await game.settings.set(s.namespace, s.key, v); delete at.draft[id]; again ||= !!s.requiresReload; done++; } if (again) at.reload = true; ui.redraw(); return `${done} setting${done === 1 ? '' : 's'} saved for everybody.`; };
  return [`<div class="ds"><header class="ds-head"><h1>Settings</h1></header><div class="ds-two"><nav class="ds-nav" aria-label="Settings">${shown.map(([k, label, icon]) => ui.button(`page:${k}`, go(k), `ds-tab${at.page === k ? ' on' : ''}`, `${fa(icon)}<span>${label}</span>${k === 'gm' && n ? `<em>${n}</em>` : ''}`, `aria-current="${at.page === k}"`)).join('')}</nav>
    <div class="ds-page"><h2 class="ds-title">${title}</h2>${at.reload ? `<div class="ds-bar"><span>Something you changed counts after a reload.</span>${ui.button('reload', () => { foundry.utils.debouncedReload(); }, 'deck-btn cyan', 'Reload now')}</div>` : ''}${draw[at.page](ui, ctx)}
    ${n ? `<div class="ds-bar save"><span><b>${n} change${n === 1 ? '' : 's'} for everybody</b> not saved yet.</span>${ui.button('undo', () => { at.draft = {}; ui.redraw(); }, 'deck-btn', 'Undo')}${ui.button('save', saveAll, 'deck-act', 'Save for everybody')}</div>` : ''}</div></div></div>`, ''];
}
export const settingsApp = () => ({ id: PAGE, label: 'Settings', icon: 'fa-solid fa-gear', order: 880, bottom: true, page: 'drawn', draw: page });
