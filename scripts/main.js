/**
 * RAVEN//OS — Interface Core.
 *
 * 1. RED skin: per-player switches (client settings) that give chosen parts of Cyberpunk RED (and Pneuma's Crew Tools
 *    windows) the RAVEN//OS look.
 *    Each switch only puts a class on <html> (ros-red-<part>); styles/red-skin.css does the rest with RED's own
 *    --cpr-* variables. No RED template, data or hook is changed.
 * 2. Shared kit: styles/ros-kit.css (the .ros scope and ros-* classes) for any window, dialog or macro.
 * 3. Setup window (Configure Settings → "RAVEN//OS setup"): one click turns every part on and sets Pneuma Visual
 *    Tools' chat skin to Cyberpunk Minimal; one click turns it all off and puts the player's old chat skin back.
 * 4. api: game.modules.get('raven-os-interface-core').api
 */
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

/**
 * Stylesheets are added here, not in module.json: Foundry V13 puts module.json styles in its "modules" cascade
 * layer, and Pneuma Visual Tools loads its window skin unlayered, which beats every layer. Loading ours
 * unlayered too lets ordinary specificity decide, so both skins can be on at once. ?v= busts the browser cache.
 */
function addStylesheets(doc = document) {
  const mod = game.modules.get(ID);
  for (const file of ['styles/ros-kit.css', 'styles/red-skin.css', 'styles/red-detail.css']) {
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
      onChange: () => applyClasses(),
    });
  }
  // The player's Pneuma chat skin from before "Turn all on", so "Turn all off" can put it back. '' = nothing saved.
  game.settings.register(ID, 'pneuma-chat-before', { scope: 'client', config: false, type: String, default: '' });
  game.settings.registerMenu(ID, 'setup', {
    name: 'RAVEN_OS_CORE.setup.menuName',
    label: 'RAVEN_OS_CORE.setup.menuLabel',
    hint: 'RAVEN_OS_CORE.setup.menuHint',
    icon: 'fa-solid fa-bolt',
    type: RosSetup,
    restricted: false,
  });
  applyClasses();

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
    /** Opens the setup window. */
    openSetup: () => new RosSetup().render({ force: true }),
  };
});

// Popout! (in Paul's world) opens windows in a new browser window: give that page the same classes. Untested.
Hooks.on('PopOut:popout', (_app, win) => { if (win?.document) { addStylesheets(win.document); applyClasses(win.document); } });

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
 * Setup window: everything on / everything off, including Pneuma Visual Tools' chat skin.
 * Pneuma's settings are changed through game.settings only (its own per-user setting); its code is not touched.
 * Only the chat skin is changed: the Hub skins keep their own colours, Cyberpunk Minimal takes the RAVEN//OS look.
 * "Off (native chat)" is left alone, because RED's own cards take the look too. Window, sidebar and canvas themes
 * are the player's own choice and stay as they are.
 * ------------------------------------------------------------------------------------------------------------- */
const PVT = 'pneuma-visualtools';
const PVT_TARGET = 'technical';

function pneumaChat() {
  const reg = game.modules.get(PVT)?.active ? game.settings.settings.get(`${PVT}.chatSkin`) : null;
  if (!reg) return null;
  const value = game.settings.get(PVT, 'chatSkin');
  const label = (id) => game.i18n.localize(String(reg.choices?.[id] ?? id));
  let cards = true;
  try { cards = game.settings.get(PVT, 'chatCards') !== false; } catch { /* older Visual Tools */ }
  return { value, label, cards, has: (id) => Object.hasOwn(reg.choices ?? {}, id) };
}

/** Keep an open Configure Settings window in step, so its Save button can't put the old values back. */
function syncSettingsForm() {
  for (const form of document.querySelectorAll('form, .application')) {
    for (const part of PARTS) {
      const box = form.querySelector?.(`input[name="${ID}.${settingKey(part)}"]`);
      if (box) box.checked = isOn(part);
    }
    const chat = pneumaChat();
    const select = form.querySelector?.(`select[name="${PVT}.chatSkin"]`);
    if (chat && select) select.value = chat.value;
  }
}

async function turnAllOn() {
  const done = [];
  for (const part of PARTS) if (!isOn(part)) await game.settings.set(ID, settingKey(part), true);
  done.push(`RAVEN//OS look on for all ${PARTS.length} parts.`);
  const chat = pneumaChat();
  if (chat && chat.cards && chat.value !== 'off' && chat.value !== PVT_TARGET && chat.has(PVT_TARGET)) {
    await game.settings.set(ID, 'pneuma-chat-before', chat.value);
    await game.settings.set(PVT, 'chatSkin', PVT_TARGET);
    done.push(`Pneuma chat cards set to ${chat.label(PVT_TARGET)}.`);
  }
  syncSettingsForm();
  return done.join(' ');
}

async function turnAllOff() {
  const done = [];
  for (const part of PARTS) if (isOn(part)) await game.settings.set(ID, settingKey(part), false);
  done.push('RAVEN//OS look off.');
  const before = game.settings.get(ID, 'pneuma-chat-before');
  const chat = pneumaChat();
  if (before && chat && chat.has(before) && chat.value === PVT_TARGET) {
    await game.settings.set(PVT, 'chatSkin', before);
    done.push(`Pneuma chat cards back to ${chat.label(before)}.`);
  }
  if (before) await game.settings.set(ID, 'pneuma-chat-before', '');
  syncSettingsForm();
  return done.join(' ');
}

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

    const chat = pneumaChat();
    let pneuma;
    if (!chat) pneuma = `<p class="ros-note">Pneuma Visual Tools isn't active, so there's nothing to set there. RED's own chat cards take the look.</p>`;
    else {
      let note;
      if (!chat.cards) note = `<span class="over note">Pneuma chat cards are off in Visual Tools; RED's own cards take the look.</span>`;
      else if (chat.value === 'off') note = `<span class="over note">Native chat: RED's own cards take the look. Left as it is.</span>`;
      else if (chat.value === PVT_TARGET) note = `<span class="over note">Matches RAVEN//OS.</span>`;
      else note = `<span class="over">→ Turn all on changes it to ${esc(chat.label(PVT_TARGET))} (Turn all off puts it back).</span>`;
      pneuma = `<div class="ros-row"><div class="top"><span class="nm">Chat card style</span>
        <span class="where${chat.value === PVT_TARGET ? ' on' : ''}">${esc(chat.label(chat.value))}</span></div>${note}</div>
        <p class="ros-note">Window, sidebar and canvas themes stay as you set them.</p>`;
    }

    const allOn = onCount === PARTS.length && (!chat || !chat.cards || chat.value === 'off' || chat.value === PVT_TARGET);
    const status = this.status || (onCount ? `On for ${onCount} of ${PARTS.length} parts.` : 'RAVEN//OS look is off.');
    return `<div class="ros-root">
      <div class="ros-pad">
        <h3 class="ros-hd">Your RAVEN//OS look</h3>
        <p class="ros-note">Only on your screen. Each part can also be switched on its own here.</p>
        ${rows}
        <h3 class="ros-hd cyan">Pneuma Visual Tools</h3>
        ${pneuma}
      </div>
      <footer class="ros-bottom">
        <button type="button" class="ros-btn gear small" data-action="allOn" ${this.busy || allOn ? 'disabled' : ''}>Turn all on</button>
        <button type="button" class="ros-btn small" data-action="allOff" ${this.busy || !onCount ? 'disabled' : ''}>Turn all off</button>
        <span class="ros-status" role="status">${esc(status)}</span>
      </footer>
    </div>`;
  }

  _replaceHTML(result, content) {
    content.innerHTML = result;
  }
}
