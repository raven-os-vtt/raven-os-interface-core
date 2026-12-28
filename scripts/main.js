/**
 * RAVEN//OS — Interface Core.
 *
 * 1. RED skin: per-player switches (client settings) that give chosen parts of Cyberpunk RED (and Pneuma's Crew Tools
 *    windows) the RAVEN//OS look.
 *    Each switch only puts a class on <html> (ros-red-<part>); styles/red-skin.css does the rest with RED's own
 *    --cpr-* variables. No RED template, data or hook is changed.
 * 2. Shared kit: styles/ros-kit.css (the .ros scope and ros-* classes) for any window, dialog or macro.
 * 3. Setup window (Configure Settings → "RAVEN//OS setup"): one click turns every part on and gives Pneuma Visual
 *    Tools matching settings (chat skin Cyberpunk Minimal; windows, sidebar and canvas controls on RAVEN//OS themes
 *    saved as the player's own Visual Tools themes); one click turns it all off and puts the player's old settings back.
 * 4. Console (scripts/console.js): one window that shows what needs you and opens every other RAVEN//OS and Pneuma window.
 * 5. Contacts (scripts/contacts.js): the people a character knows, for every RAVEN//OS module. A Contacts page for players, a Cast page for the GM.
 * 6. api: game.modules.get('raven-os-interface-core').api
 */
import { registerCrews, reconcileStores, crewsApi } from './crews.js';
import { CrewEditor, openCrewEditor } from './crew-editor.js';
import { fillPayout } from './payout-crews.js';
import { pickDate } from './console-calendar.js';
import { registerConsole, startConsole, consoleApi, openConsole } from './console.js';
import { registerContacts, contactsApi } from './contacts.js';
import { pickerApi } from './picker.js';
import { contactApps, startContacts, openContacts } from './contacts-ui.js';
import { hoursApi } from './hours.js';
import { registerSignals, startSignals, signalsApi } from './signals.js';
const ID = 'raven-os-interface-core';

/** The RED parts a player can switch on. Order = order in Configure Settings. */
const PARTS = ['sheets', 'containers', 'items', 'dialogs', 'chat', 'browser', 'crewtools'];

const settingKey = (part) => `red-${part}`;

function isOn(part) {
  try { return game.settings.get(ID, settingKey(part)) === true; } catch { return false; }
}

/** Put or remove the html classes for every part. `doc` lets a popped-out window get them too. */
function applyClasses(doc = document) {
  const root = doc?.documentElement;
  if (!root) return;
  for (const part of PARTS) root.classList.toggle(`ros-red-${part}`, isOn(part));
}

/** PopOut! windows we've seen open; their documents get our classes too. */
const popouts = new Set();

/** Every document showing our windows: the main one plus any PopOut! windows still open. */
function allDocs() {
  const docs = [document];
  for (const win of popouts) {
    if (win.closed || !win.document) { popouts.delete(win); continue; }
    if (!docs.includes(win.document)) docs.push(win.document);
  }
  return docs;
}

function applyAll() { for (const doc of allDocs()) applyClasses(doc); }

/**
 * Stylesheets are added here, not in module.json: Foundry V13 puts module.json styles in its "modules" cascade
 * layer, and Pneuma Visual Tools loads its window skin unlayered, which beats every layer. Loading ours
 * unlayered too lets ordinary specificity decide, so both skins can be on at once. ?v= busts the browser cache.
 */
function addStylesheets(doc = document) {
  const mod = game.modules.get(ID);
  for (const file of ['styles/ros-kit.css', 'styles/ros-console.css', 'styles/ros-contacts.css', 'styles/red-skin.css', 'styles/red-detail.css']) {
    const href = `${foundry.utils.getRoute(`modules/${ID}/${file}`)}?v=${mod.version}`;
    if (doc.head.querySelector(`link[data-raven-os="${file}"]`)) continue;
    const link = doc.createElement('link');
    link.rel = 'stylesheet';
    link.href = href;
    link.dataset.ravenOs = file;
    link.addEventListener('error', () => console.error(`${ID} | could not load ${file}`), { once: true });
    doc.head.append(link);
  }
}

Hooks.once('init', () => {
  addStylesheets();
  for (const part of PARTS) {
    game.settings.register(ID, settingKey(part), {
      name: `RAVEN_OS_CORE.settings.${part}.name`,
      hint: `RAVEN_OS_CORE.settings.${part}.hint`,
      scope: 'client',
      config: true,
      type: Boolean,
      default: false,
      onChange: () => applyAll(),
    });
  }
  // The player's Pneuma Visual Tools settings from before "Turn all on", so "Turn all off" can put them back.
  // { key: { was, set } } per Pneuma setting we changed; {} = nothing saved. 'pneuma-chat-before' is 0.6.0's version.
  game.settings.register(ID, 'pneuma-before', { scope: 'client', config: false, type: Object, default: {} });
  game.settings.register(ID, 'pneuma-chat-before', { scope: 'client', config: false, type: String, default: '' });
  game.settings.registerMenu(ID, 'setup', {
    name: 'RAVEN_OS_CORE.setup.menuName',
    label: 'RAVEN_OS_CORE.setup.menuLabel',
    hint: 'RAVEN_OS_CORE.setup.menuHint',
    icon: 'fa-solid fa-bolt',
    type: RosSetup,
    restricted: false,
  });
  registerCrews();
  registerContacts();
  game.settings.registerMenu(ID, 'crews', {
    name: 'RAVEN_OS_CORE.crews.menuName',
    label: 'RAVEN_OS_CORE.crews.menuLabel',
    hint: 'RAVEN_OS_CORE.crews.menuHint',
    icon: 'fa-solid fa-people-group',
    type: CrewEditor,
    restricted: true,
  });
  registerConsole({ openSetup, openCrewEditor, apps: contactApps() });
  game.settings.registerMenu(ID, 'console', {
    name: 'RAVEN_OS_CORE.console.menuName',
    label: 'RAVEN_OS_CORE.console.menuLabel',
    hint: 'RAVEN_OS_CORE.console.menuHint',
    icon: 'fa-solid fa-crow',
    type: class extends foundry.applications.api.ApplicationV2 { async render() { openConsole(); return this; } },
    restricted: false,
  });
  applyClasses();

  // The interface this player sees. Classic is the console as it has been; Deck (scripts/deck.js, styles/ros-deck.css) draws
  // the same console as a desktop. Deck is only ever loaded from here, inside a catch: if it cannot load, Classic stays.
  game.settings.register(ID, 'interface', {
    name: 'Interface',
    hint: 'Classic is the RAVEN//OS you know. Deck is the new desktop look, still being built. If Deck fails, Classic comes back by itself.',
    scope: 'client', config: true, type: String, choices: { classic: 'Classic', deck: 'Deck (preview)' }, default: 'classic', requiresReload: true,
  });
  registerSignals();
  game.settings.register(ID, 'launcher', {
    name: 'RAVEN//OS on the map (Deck)',
    hint: 'How you open RAVEN//OS from the map. Automatic: the button and your icons in the Crew Tools panel at the top left, and the standalone Agent when that panel is not there. Only for the Deck interface.',
    scope: 'user', config: true, type: String, choices: { auto: 'Automatic', panel: 'In the Crew Tools panel', agent: 'Standalone Agent' }, default: 'auto', onChange: () => consoleApi.refresh(),
  });
  // Deck: for eyes that want it calmer or clearer. Classes on the page, so every window of ours follows.
  const ease = () => { for (const doc of allDocs()) { doc.documentElement.classList.toggle('ros-calm', game.settings.get(ID, 'calm')); doc.documentElement.classList.toggle('ros-clear', game.settings.get(ID, 'clear-text')); } };
  game.settings.register(ID, 'calm', { name: 'Nothing moves (Deck)', hint: 'RAVEN//OS windows change at once, without sliding, fading or blinking.', scope: 'client', config: true, type: Boolean, default: false, onChange: ease });
  game.settings.register(ID, 'clear-text', { name: 'Brighter small text (Deck)', hint: 'Notes, labels and lines in RAVEN//OS windows stand out more.', scope: 'client', config: true, type: Boolean, default: false, onChange: ease });
  ease(); Hooks.on('renderApplicationV2', (app) => { if (app?.element?.ownerDocument !== document) ease(); });
  game.settings.register(ID, 'launcher-at', { scope: 'client', config: false, type: Object, default: {} });
  game.settings.register(ID, 'deck-layout', { scope: 'client', config: false, type: Object, default: {} });
  game.settings.register(ID, 'deck-size', { scope: 'client', config: false, type: String, default: 'window' });
  // Deck, per user and so on every computer they use: the dock's order and what is off it, the quick menu's pins and colours, and which conversations are put away.
  for (const key of ['deck-dock', 'deck-quick', 'deck-mail']) game.settings.register(ID, key, { scope: 'user', config: false, type: Object, default: {}, onChange: () => consoleApi.refresh() });

  const mod = game.modules.get(ID);
  mod.api = {
    version: mod.version,
    /** RED parts that can be skinned. */
    parts: [...PARTS],
    /** Whether this player has the RAVEN//OS look on for a RED part. */
    isOn,
    /** Opens a small window showing the shared kit (for module authors and testing). */
    showKit,
    /** Turns every part on and sets Pneuma's chat skin to Cyberpunk Minimal (saves the old one). */
    turnAllOn,
    /** Turns every part off and puts the saved Pneuma chat skin back. */
    turnAllOff,
    /** Opens this player's look: the setup window, on Deck the page Appearance in Settings. */
    openSetup,
    /** Where this player's look stands, for the Settings app: { on, of, off, theirs, saved }. See `lookState`. */
    lookState,
    /** Shared crew registry: crews as player + character pairs, for every RAVEN//OS module. See scripts/crews.js. */
    crews: Object.freeze({ ...crewsApi, openEditor: openCrewEditor }),
    /** The console: open(), go(id), register(app), refresh(). See scripts/console.js and the README. */
    console: consoleApi,
    /** The people a character knows: of(actor), knows(actor, personId), introduce(...), actions.register(...). See scripts/contacts.js and the README. */
    contacts: Object.freeze({ ...contactsApi, open: openContacts }),
    /** One way to pick characters or players, whole crews included: html(...), wire(root), picked(root). See scripts/picker.js. */
    picker: pickerApi,
    /** The campaign calendar as a date picker: pickDate({ title, at, min, time }) gives campaign time in seconds, or null. */
    pickDate,
    /** Work hours, explained in one place for every module: provide(id, fn) says how many a character has, open(actor) shows it. See scripts/hours.js. */
    hours: hoursApi,
    /** Sounds and pop-ups, in one place for every module (signals.js). */
    signals: signalsApi,
    /** GM: Crew Tools' payout window with a job filled in: fill({ label, money, note, userIds }). Nothing is paid by it. */
    payout: Object.freeze({ fill: fillPayout }),
  };
  mod.api.interface = () => { try { return game.settings.get(ID, 'interface'); } catch { return 'classic'; } };
  if (mod.api.interface() === 'deck') {
    import(`./deck.js?v=${mod.version}`).then((deck) => deck.startDeck()).catch((e) => {
      console.error(`${ID} | Deck could not load, Classic stays`, e);
      Hooks.once('ready', () => ui.notifications.warn('RAVEN//OS: Deck could not load, so the Classic interface is on. The error is in the browser console (F12).', { permanent: true }));
    });
  }
});

Hooks.once('ready', () => { startConsole(); startContacts(); startSignals(); reconcileStores().catch((e) => console.error(`${ID} | crews`, e)); });

// Popout! (in Paul's world) opens windows in a new browser window: give that page the same classes. Untested.
Hooks.on('PopOut:popout', (_app, win) => { if (win?.document) { popouts.add(win); addStylesheets(win.document); applyClasses(win.document); } });

/**
 * Markers for things CSS can't work out on its own. Read-only: they only add data attributes and classes to the
 * rendered window, never change a document. The colours apply only while the matching switch is on.
 *   Actor sheets: data-ros-wound (RED's wound state) and data-ros-humanity (ok >= 30, low 20s, critical 10s, psycho < 10).
 *   Item sheets:  the quality crumb (Poor / Standard / Excellent) gets ros-q-<quality>.
 *   Roll dialogs: modifier rows get ros-plus / ros-minus from their sign.
 */
function humanityBand(value) {
  if (!Number.isFinite(value)) return null;
  if (value >= 30) return 'ok';
  if (value >= 20) return 'low';
  if (value >= 10) return 'critical';
  return 'psycho';
}

function decorate(app, element) {
  const root = element instanceof HTMLElement ? element : app?.element;
  if (!root) return;
  const doc = app?.document;
  try {
    if (doc?.documentName === 'Actor') {
      const stats = doc.system?.derivedStats;
      if (stats?.currentWoundState) root.dataset.rosWound = stats.currentWoundState;
      const band = humanityBand(Number(stats?.humanity?.value));
      if (band) root.dataset.rosHumanity = band; else delete root.dataset.rosHumanity;
    } else if (doc?.documentName === 'Item') {
      const quality = String(doc.system?.quality ?? '').toLowerCase();
      if (quality) {
        for (const seg of root.querySelectorAll('.item-header-breadcrumb-segment')) {
          if (seg.textContent.trim().toLowerCase() === quality) seg.classList.add('ros-quality', `ros-q-${quality}`);
        }
      }
    }
    for (const value of root.querySelectorAll('.situational-mod-value')) {
      const text = value.textContent.trim();
      const row = value.closest('li') ?? value;
      row.classList.toggle('ros-plus', text.startsWith('+'));
      row.classList.toggle('ros-minus', text.startsWith('-') || text.startsWith('−'));
    }
  } catch (err) {
    console.warn(`${ID} | could not mark a window for the RED skin`, err);
  }
}
Hooks.on('renderApplicationV2', decorate);

const KIT_HTML = `
<div class="ros-root ros-pad">
  <div class="ros-hdrow"><div class="ros-title">RAVEN<span>//</span>OS</div></div>
  <h3 class="ros-hd">Buttons</h3>
  <div style="display:flex;gap:6px;flex-wrap:wrap">
    <button type="button" class="ros-btn gear">Gear up</button>
    <button type="button" class="ros-btn set">Secondary</button>
    <button type="button" class="ros-btn stash">Stash</button>
    <button type="button" class="ros-btn">Default</button>
    <button type="button" class="ros-btn danger">Delete</button>
  </div>
  <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px">
    <button type="button" class="ros-mini">Mini</button><button type="button" class="ros-mini cyan">Bag</button>
    <button type="button" class="ros-mini amber">Stash</button><button type="button" class="ros-mini bad">Remove</button>
    <button type="button" class="ros-chip on">Concealed</button><button type="button" class="ros-pill on">On</button><button type="button" class="ros-pill">Off</button>
  </div>
  <h3 class="ros-hd cyan">Rows</h3>
  <div class="ros-row"><div class="top"><span class="nm">Heavy Pistol</span><span class="where on">Equipped</span></div><span class="over">→ goes to HQ Lockers</span></div>
  <div class="ros-row stash"><div class="top"><span class="nm">Kevlar Vest</span><span class="where stash">in HQ Lockers</span></div></div>
  <div class="ros-bagrow"><span class="nm">Backpack</span><span class="load">2.4 / 10</span></div>
  <div class="ros-row packed"><div class="top"><span class="nm">Road Flares ×3</span><span class="where bag">packed</span></div></div>
  <div class="ros-row ghost"><div class="top"><span class="nm">Smart Glasses</span><span class="where missing">not here yet</span></div></div>
  <h3 class="ros-hd amber">Slots</h3>
  <div class="ros-slots"><div class="ros-slot"><span class="lbl">Head</span><span class="nm">Light Helmet</span></div><div class="ros-slot empty"><span class="lbl">Body</span><span class="nm">—</span></div></div>
  <footer class="ros-bottom"><button type="button" class="ros-btn gear small">Primary</button><span class="ros-status">Helmet stored in HQ Lockers.</span></footer>
</div>`;

function showKit() {
  const { DialogV2 } = foundry.applications.api;
  return DialogV2.prompt({
    classes: ['ros'],
    window: { title: 'RAVEN//OS — Interface Core kit' },
    position: { width: 560 },
    content: KIT_HTML,
    ok: { label: 'Close' },
    rejectClose: false,
  });
}

/* ---------------------------------------------------------------------------------------------------------------
 * Setup window: everything on / everything off, including Pneuma Visual Tools.
 * Pneuma is changed only through its own per-user settings (game.settings), never its code:
 *  - chat card skin → Cyberpunk Minimal (it reads RED's colours, so our chat switch styles it; Hub keeps its own);
 *  - window, sidebar and canvas-controls themes → "RAVEN//OS" themes, stored in the player's own Visual Tools theme
 *    library (personalThemes), so they also show in Visual Tools' pickers; "Enable visual skinning" on.
 * Its RED palette is left alone (our switches already colour RED's windows). "Off (native chat)" is left alone too.
 * Turn all off puts back each Pneuma setting we changed, unless the player has changed it since.
 * ------------------------------------------------------------------------------------------------------------- */
const PVT = 'pneuma-visualtools';
const PVT_CHAT = 'technical';
const PVT_THEME = 'raven-os';
const PVT_AREAS = { windowTheme: 'Windows', sidebarTheme: 'Sidebar', canvasTheme: 'Canvas controls' };

/** RAVEN//OS themes in Visual Tools' own theme format (area, mode, five colours; canvas also opacity and glow). */
function ravenThemes() {
  const colors = { background: '#0b0608', field: '#170b0e', text: '#f5e9ea', border: '#7a2531', accent: '#ff4655' };
  return [
    { id: PVT_THEME, name: 'RAVEN//OS', area: 'windowTheme', mode: 'dark', colors: { ...colors } },
    { id: PVT_THEME, name: 'RAVEN//OS', area: 'sidebarTheme', mode: 'dark', colors: { ...colors } },
    { id: PVT_THEME, name: 'RAVEN//OS', area: 'canvasTheme', mode: 'dark', colors: { ...colors },
      effects: { opacity: 85, hoverOpacity: 60, glow: '#ff4655' } },
  ];
}

const pvtGet = (key) => { try { return game.settings.get(PVT, key); } catch { return undefined; } };
const pvtReg = (key) => game.settings.settings.get(`${PVT}.${key}`);

/** What Visual Tools offers here; null when it isn't active. */
function pneuma() {
  if (!game.modules.get(PVT)?.active || !pvtReg('chatSkin')) return null;
  const label = (key, id) => {
    if (key in PVT_AREAS && id === PVT_THEME) return 'RAVEN//OS';
    const choice = pvtReg(key)?.choices?.[id];
    return choice ? game.i18n.localize(String(choice)) : String(id);
  };
  const themes = Object.keys(PVT_AREAS).every((key) => pvtReg(key)) && Array.isArray(pvtGet('personalThemes'));
  return { label, themes, cards: pvtGet('chatCards') !== false, chat: pvtGet('chatSkin'), skinning: pvtGet('visualSkinningEnabled') === true };
}

/** The Pneuma settings Turn all on would set: { key: value }. Empty when Visual Tools already matches. */
function pneumaTargets(p = pneuma()) {
  const out = {};
  if (!p) return out;
  if (p.cards && p.chat !== 'off' && p.chat !== PVT_CHAT && pvtReg('chatSkin')?.choices?.[PVT_CHAT]) out.chatSkin = PVT_CHAT;
  if (p.themes) {
    for (const key of Object.keys(PVT_AREAS)) if (pvtGet(key) !== PVT_THEME) out[key] = PVT_THEME;
    if (!p.skinning) out.visualSkinningEnabled = true;
  }
  return out;
}

/** Add or refresh our themes in the player's Visual Tools library (their own themes are kept as they are). */
async function ensureRavenThemes() {
  const library = foundry.utils.deepClone(pvtGet('personalThemes') ?? []);
  let changed = false;
  for (const theme of ravenThemes()) {
    const i = library.findIndex((t) => t?.area === theme.area && t?.id === theme.id);
    if (i < 0) { library.push(theme); changed = true; }
    else if (JSON.stringify(library[i]) !== JSON.stringify(theme)) { library[i] = theme; changed = true; }
    const reg = pvtReg(theme.area);
    if (reg?.choices) reg.choices[PVT_THEME] = 'RAVEN//OS';
  }
  if (changed) await game.settings.set(PVT, 'personalThemes', library);
}

/** Keep an open Configure Settings window in step, so its Save button can't put the old values back. */
function syncSettingsForm() {
  for (const form of document.querySelectorAll('form, .application')) {
    for (const part of PARTS) {
      const box = form.querySelector?.(`input[name="${ID}.${settingKey(part)}"]`);
      if (box) box.checked = isOn(part);
    }
    if (!game.modules.get(PVT)?.active) continue;
    for (const key of ['chatSkin', ...Object.keys(PVT_AREAS)]) {
      const select = form.querySelector?.(`select[name="${PVT}.${key}"]`);
      const value = pvtGet(key);
      if (!select || value === undefined) continue;
      if (![...select.options].some((o) => o.value === value)) select.add(new Option(pneuma()?.label(key, value) ?? value, value));
      select.value = value;
    }
    const box = form.querySelector?.(`input[name="${PVT}.visualSkinningEnabled"]`);
    if (box) box.checked = pvtGet('visualSkinningEnabled') === true;
  }
}

function savedPneuma() {
  const saved = foundry.utils.deepClone(game.settings.get(ID, 'pneuma-before') ?? {});
  const old = game.settings.get(ID, 'pneuma-chat-before');
  if (old && !saved.chatSkin) saved.chatSkin = { was: old, set: PVT_CHAT };
  return saved;
}

async function turnAllOn() {
  const done = [];
  for (const part of PARTS) if (!isOn(part)) await game.settings.set(ID, settingKey(part), true);
  done.push(`RAVEN//OS look on for all ${PARTS.length} parts.`);
  const p = pneuma();
  const targets = pneumaTargets(p);
  if (p && Object.keys(targets).length) {
    if (p.themes) await ensureRavenThemes();
    const saved = savedPneuma();
    for (const [key, value] of Object.entries(targets)) {
      if (!saved[key]) saved[key] = { was: pvtGet(key), set: value };
      await game.settings.set(PVT, key, value);
    }
    await game.settings.set(ID, 'pneuma-before', saved);
    const changed = [];
    if (targets.chatSkin) changed.push(`chat cards ${p.label('chatSkin', PVT_CHAT)}`);
    const areas = Object.keys(PVT_AREAS).filter((k) => targets[k]).map((k) => PVT_AREAS[k].toLowerCase());
    if (areas.length) changed.push(`${areas.join(', ')} RAVEN//OS`);
    if (targets.visualSkinningEnabled) changed.push('visual skinning on');
    done.push(`Visual Tools: ${changed.join('; ')}.`);
  }
  syncSettingsForm();
  return done.join(' ');
}

async function turnAllOff() {
  const done = [];
  for (const part of PARTS) if (isOn(part)) await game.settings.set(ID, settingKey(part), false);
  done.push('RAVEN//OS look off.');
  const saved = savedPneuma();
  const p = pneuma();
  if (p) {
    let restored = 0;
    // Skinning last, so the themes are back before it switches off.
    const keys = Object.keys(saved).sort((a, b) => (a === 'visualSkinningEnabled') - (b === 'visualSkinningEnabled'));
    for (const key of keys) {
      const { was, set } = saved[key] ?? {};
      if (was === undefined || pvtGet(key) !== set) continue; // the player has changed it since: leave it
      await game.settings.set(PVT, key, was);
      restored++;
    }
    if (restored) done.push('Visual Tools settings put back as they were.');
  }
  if (Object.keys(saved).length) await game.settings.set(ID, 'pneuma-before', {});
  if (game.settings.get(ID, 'pneuma-chat-before')) await game.settings.set(ID, 'pneuma-chat-before', '');
  syncSettingsForm();
  return done.join(' ');
}

/** How far the look is on: `on` of `of` RED parts, `left` Pneuma settings that do not match yet, `theirs` Pneuma's rows (null: Visual Tools is not there), `saved`: is there something to put back. */
function lookState() {
  const p = pneuma(), left = pneumaTargets(p), row = (name, key, value) => ({ name, value: String(value), same: !(key in left) });
  return { on: PARTS.filter(isOn).length, of: PARTS.length, left: Object.keys(left).length, saved: Object.keys(savedPneuma()).length > 0,
    theirs: p ? [row('Chat cards', 'chatSkin', p.cards ? p.label('chatSkin', p.chat) : "Off, so RED's own"), ...(p.themes ? [...Object.entries(PVT_AREAS).map(([key, name]) => row(name, key, p.label(key, pvtGet(key)))), row('Visual skinning', 'visualSkinningEnabled', p.skinning ? 'On' : 'Off')] : [])] : null };
}
/** On Deck the look is a page of the Settings app. */
const openSetup = () => (game.modules.get(ID)?.api?.deck?.on ? game.modules.get(ID).api.deck.settings('look') : new RosSetup().render({ force: true }));

const esc = (text) => foundry.utils.escapeHTML(String(text));

class RosSetup extends foundry.applications.api.ApplicationV2 {
  static DEFAULT_OPTIONS = {
    id: 'raven-os-setup',
    classes: ['ros', 'ros-setup'],
    tag: 'div',
    window: { title: 'RAVEN//OS setup', icon: 'fa-solid fa-bolt' },
    position: { width: 420, height: 'auto' },
    actions: {
      allOn: RosSetup.#run(turnAllOn),
      allOff: RosSetup.#run(turnAllOff),
      toggle: RosSetup.#toggle,
    },
  };

  status = '';
  busy = false;

  static #run(fn) {
    return async function () {
      if (this.busy) return;
      this.busy = true;
      this.status = 'Working…';
      await this.render();
      try { this.status = await fn(); }
      catch (err) { console.error(`${ID} | setup`, err); this.status = 'Could not change the settings (see console).'; }
      finally { this.busy = false; await this.render(); }
    };
  }

  static async #toggle(_event, target) {
    const part = target.dataset.part;
    if (!PARTS.includes(part) || this.busy) return;
    const on = !isOn(part);
    await game.settings.set(ID, settingKey(part), on);
    syncSettingsForm();
    this.status = `${game.i18n.localize(`RAVEN_OS_CORE.parts.${part}`)}: ${on ? 'on' : 'off'}.`;
    await this.render();
  }

  async _renderHTML() {
    const t = (key) => game.i18n.localize(`RAVEN_OS_CORE.${key}`);
    const onCount = PARTS.filter(isOn).length;
    const rows = PARTS.map((part) => {
      const on = isOn(part);
      return `<div class="ros-row"><div class="top"><span class="nm">${esc(t(`parts.${part}`))}</span>
        <button type="button" class="ros-pill${on ? ' on' : ''}" data-action="toggle" data-part="${part}" aria-pressed="${on}"
          aria-label="${esc(t(`parts.${part}`))}: ${on ? 'on' : 'off'}" ${this.busy ? 'disabled' : ''}>${on ? 'On' : 'Off'}</button></div></div>`;
    }).join('');

    const p = pneuma();
    const targets = pneumaTargets(p);
    let pneumaHTML;
    if (!p) pneumaHTML = `<p class="ros-note">Pneuma Visual Tools isn't active, so there's nothing to set there.</p>`;
    else {
      const row = (name, key, value, note = '') => {
        const match = !(key in targets);
        return `<div class="ros-row"><div class="top"><span class="nm">${esc(name)}</span>
          <span class="where${match ? ' on' : ''}">${esc(value)}</span></div>${note}</div>`;
      };
      let chatNote = '';
      if (!p.cards) chatNote = `<span class="over note">Pneuma chat cards are off; RED's own cards take the look.</span>`;
      else if (p.chat === 'off') chatNote = `<span class="over note">Native chat: RED's own cards take the look.</span>`;
      pneumaHTML = row('Chat card style', 'chatSkin', p.label('chatSkin', p.chat), chatNote);
      if (p.themes) {
        for (const [key, name] of Object.entries(PVT_AREAS)) pneumaHTML += row(name, key, p.label(key, pvtGet(key)));
        pneumaHTML += row('Visual skinning', 'visualSkinningEnabled', p.skinning ? 'On' : 'Off');
      }
      pneumaHTML += Object.keys(targets).length
        ? `<p class="ros-note"><span class="over">→ Turn all on sets the rows that aren't green to match RAVEN//OS. Turn all off puts them back.</span></p>`
        : `<p class="ros-note">Visual Tools matches RAVEN//OS.</p>`;
      pneumaHTML += `<p class="ros-note">Its Cyberpunk RED palette stays as you set it. The RAVEN//OS themes stay in Visual Tools' theme lists after Turn all off.</p>`;
    }

    const allOn = onCount === PARTS.length && !Object.keys(targets).length;
    const status = this.status || (onCount ? `On for ${onCount} of ${PARTS.length} parts.` : 'RAVEN//OS look is off.');
    return `<div class="ros-root">
      <div class="ros-pad">
        <h3 class="ros-hd">Your RAVEN//OS look</h3>
        <p class="ros-note">Only on your screen. Each part can also be switched on its own here.</p>
        ${rows}
        <h3 class="ros-hd cyan">Pneuma Visual Tools</h3>
        ${pneumaHTML}
      </div>
      <footer class="ros-bottom">
        <button type="button" class="ros-btn gear small" data-action="allOn" ${this.busy || allOn ? 'disabled' : ''}>Turn all on</button>
        <button type="button" class="ros-btn small" data-action="allOff" ${this.busy || (!onCount && !Object.keys(savedPneuma()).length) ? 'disabled' : ''}>Turn all off</button>
        <span class="ros-status" role="status">${esc(status)}</span>
      </footer>
    </div>`;
  }

  _replaceHTML(result, content) {
    content.innerHTML = result;
  }
}
