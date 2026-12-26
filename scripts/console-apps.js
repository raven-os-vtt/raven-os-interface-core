/**
 * console-apps.js — what the console offers out of the box: HQ, Crew Tools, Loadout Manager, Go-Bag, the city map and
 * our own windows, all through calls those modules already offer. Each one shows only while its module is active.
 * A module that registers itself (as the Fixer does) needs nothing here. See `api.console.register` in the README.
 *
 * `dock` names the window an app opens (its element id, or a function that gives it): the console then shows that window
 * inside itself. `page` is a page the console draws itself. An action with `place: 'crew'` sits on the Crew HQ page.
 */
import { names, plural } from './console-core.js';
import { hasCalendar } from './console-calendar.js';
import { list as crewList } from './crews.js';
import { sendMessage } from './console-message.js';

const api = (id) => { const m = game.modules.get(id); return m?.active ? m.api ?? null : null; };
/** Who this player is right now: their assigned character, else the one a GM paired with them in a crew. */
export const characterOf = (user) => user.character ?? crewList().flatMap((c) => c.members).filter((m) => m.userId === user.id && m.character).map((m) => game.actors.get(m.character)).find(Boolean) ?? null;
export const first = (name) => String(name ?? '').trim().split(/\s+/)[0] || 'Someone';
/** Players with a character: [{ user, actor }]. */
const cast = () => game.users.filter((u) => !u.isGM).map((user) => ({ user, actor: characterOf(user) })).filter((m) => m.actor);

/* ---- HQ Extension ---- */
const HQ = 'raven-crew-hq';
const bases = () => (api(HQ)?.linkedScenes?.() ?? []).map((scene) => ({ scene, link: api(HQ).linkOf(scene) ?? {} }));
/** The base this user belongs to: the one on screen, else their crew's, else one without a crew (the HQ's own rule). */
function myBase(user) {
  const crews = new Map((api(HQ)?.crews?.list?.() ?? []).map((c) => [c.id, c]));
  const all = bases().filter(({ link }) => user.isGM || !crews.has(link.crewId) || crews.get(link.crewId).userIds.includes(user.id));
  return all.find(({ scene }) => scene === canvas?.scene) ?? all.find(({ link }) => crews.has(link.crewId)) ?? all[0] ?? null;
}
const hqName = ({ scene, link }) => { try { return api(HQ).readHq?.(link.hqActorId)?.name ?? scene.name; } catch { return scene.name; } };
const inside = (scene) => { const ids = new Set(scene.tokens.map((t) => t.actorId)); return [...new Set(cast().map((m) => m.actor).filter((a) => ids.has(a.id)))]; };

const hq = {
  id: HQ, label: 'HQ', icon: 'fa-solid fa-warehouse', order: 20,
  rail: ({ isGM }) => !isGM, // a GM gets to it through the Crew HQ page
  dock: ({ isGM }) => (isGM ? 'raven-crew-hq-console' : 'raven-crew-hq-player'),
  when: () => !!api(HQ)?.linkedScenes,
  tiles({ user, isGM }) {
    if (!isGM) return [];
    const b = myBase(user); if (!b) return [];
    const mode = b.scene.flags?.[HQ]?.mode ?? 'normal', alarm = !!b.scene.flags?.[HQ]?.alarm, v = api(HQ).vote?.state?.(b.link.hqActorId);
    return [{ id: 'state', order: 40, label: hqName(b), value: alarm ? 'Alarm on' : mode !== 'normal' ? 'Power out' : 'All quiet', tone: alarm || mode !== 'normal' ? 'bad' : '', note: v?.id && v.status === 'open' ? `Vote open, ${v.voted?.length ?? 0} of ${v.eligible.length} in` : `Morale ${b.link.levels?.moraleBoost ?? 0}`, page: 'raven-os-crew' }];
  },
  open: ({ isGM }) => (isGM ? api(HQ).openConsole() : api(HQ).openPlayerConsole()),
  tasks({ user, isGM }) {
    if (isGM) return [];
    return bases().flatMap((b) => {
      const v = api(HQ).vote?.state?.(b.link.hqActorId);
      if (!v?.id || v.status !== 'open' || !v.eligible?.includes(user.id) || v.voted?.includes(user.id)) return [];
      return [{ id: `vote-${v.id}`, state: 'needs', title: 'What does the HQ build next?', detail: `${hqName(b)}. ${v.voted?.length ?? 0} of ${v.eligible.length} have voted.`, action: 'Vote', open: () => api(HQ).vote.window(b.link.hqActorId) }];
    });
  },
  card({ user, isGM, actor }) {
    const b = myBase(user);
    if (!b) return null;
    const who = inside(b.scene), isIn = !!actor && who.some((a) => a.id === actor.id), mode = b.scene.flags?.[HQ]?.mode ?? 'normal';
    const people = who.length ? `${names(who.map((a) => first(a.name)))} ${who.length === 1 ? 'is' : 'are'} inside.` : 'Nobody is inside.';
    return { title: hqName(b), text: `Morale ${b.link.levels?.moraleBoost ?? 0}. ${people}`, alert: [mode === 'blackout' ? 'The power is out.' : mode === 'emergency' ? 'Running on emergency lights.' : '', b.scene.flags?.[HQ]?.alarm ? 'The alarm is going off.' : ''].filter(Boolean).join(' '),
      button: isGM ? { label: 'View the map', full: true, run: () => b.scene.view() } : actor ? { label: isIn ? 'Leave base' : 'Enter base', run: () => (isIn ? api(HQ).leaveBase(b.scene) : api(HQ).enterBase(b.scene)) } : null };
  },
  about({ actor }) { return bases().some(({ scene }) => scene.tokens.some((t) => t.actorId === actor.id)) ? [{ text: 'In the base', tag: 'base' }] : []; },
  actions({ user }) {
    const b = myBase(user);
    if (!b) return [];
    const mode = b.scene.flags?.[HQ]?.mode ?? 'normal', alarm = !!b.scene.flags?.[HQ]?.alarm, name = bases().length > 1 ? ` (${hqName(b)})` : '';
    return [
      { id: 'power', place: 'crew', icon: 'fa-solid fa-plug-circle-xmark', on: mode !== 'normal', label: (mode === 'normal' ? "Cut the HQ's power" : "Restore the HQ's power") + name, run: async () => { await api(HQ).setMode(b.scene, mode === 'normal' ? 'blackout' : 'normal'); return mode === 'normal' ? 'The HQ has gone dark.' : 'The HQ has power again.'; } },
      { id: 'alarm', place: 'crew', icon: 'fa-solid fa-bell', on: alarm, label: (alarm ? 'Stop the HQ alarm' : 'Sound the HQ alarm') + name, run: async () => { await api(HQ).setAlarm(b.scene, !alarm); return alarm ? 'The alarm is off.' : 'The alarm is going off.'; } },
    ];
  },
};

/* ---- Pneuma's Crew Tools ---- */
const CT = 'pneuma-crewtools';
const downtime = {
  id: `${CT}-downtime`, label: 'Downtime', icon: 'fa-solid fa-hourglass-half', order: 40, dock: `${CT}-downtime`,
  when: ({ isGM, actor }) => !isGM && !!actor && !!api(CT)?.downtime?.open,
  open: ({ actor }) => api(CT).downtime.open(actor.id),
  spend: ({ actor }) => [{ id: 'other', label: 'Everything else', hint: 'Rest, hustle, projects', order: 90, run: () => api(CT).downtime.open(actor.id) }],
};
const hub = { id: `${CT}-hub`, label: 'Player hub', icon: 'fa-solid fa-inbox', order: 45, dock: `${CT}-inbox`, when: ({ isGM }) => !isGM && !!api(CT)?.openPlayerHub, open: () => api(CT).openPlayerHub() };
const payouts = { id: `${CT}-payouts`, label: 'Payouts', icon: 'fa-solid fa-sack-dollar', order: 30, dock: `${CT}-window`,
  /* A payout someone started filling in is not thrown away with the console: it becomes a window of its own. */ keep: (el) => !!el.querySelector('[name="sessionLabel"]')?.value.trim(), when: ({ isGM }) => isGM && !!api(CT)?.openPayoutWindow, open: () => api(CT).openPayoutWindow() };
const gmHub = { id: `${CT}-gm`, label: 'GM hub', icon: 'fa-solid fa-gauge-high', order: 40, dock: `${CT}-gm-dashboard`, when: ({ isGM }) => isGM && !!api(CT)?.openGMDashboard, open: () => api(CT).openGMDashboard() };

/* ---- Gear: Loadout Manager and Go-Bag ---- */
const LM = 'cpr-loadout-manager', GB = 'raven-os-go-bag';
const loadout = {
  id: LM, label: 'Loadout', icon: 'fa-solid fa-shirt', order: 30, dock: ({ actor }) => (actor ? `cprlm-${actor.id}` : null),
  when: ({ isGM, actor }) => !isGM && !!actor && !!api(LM)?.open,
  open: ({ actor }) => api(LM).open(actor),
  tiles({ actor }) {
    if (!api(LM).worn) return [];
    const w = api(LM).worn(actor);
    return [{ id: 'worn', order: 40, label: 'Wearing', value: w ? w.name : 'No loadout', tone: w ? 'good' : 'dim', run: () => api(LM).open(actor), menuTitle: 'Gear up',
      menu: (api(LM).loadouts?.(actor) ?? []).map((l) => ({ id: l.id, label: l.name, on: l.worn, img: l.art, run: async () => { await api(LM).gearUp(actor, l.id); } })) }];
  },
  links: ({ actor }) => (api(LM).stashes?.(actor) ?? []).map((s) => ({ id: s.actor.id, label: s.name, icon: s.vehicle ? 'fa-solid fa-car-side' : 'fa-solid fa-box-archive', hint: `${plural(s.items, 'item')} of gear`, run: () => { s.actor.sheet.render(true); } })),
};
const goBag = {
  id: GB, label: 'Go-Bag', when: ({ isGM, actor }) => !isGM && !!actor && !!api(GB)?.weight, rail: false,
  tiles({ actor }) {
    const w = api(GB).weight(actor);
    if (!Number.isFinite(w?.current) || !Number.isFinite(w?.max)) return [];
    const n = (x) => Number(x.toFixed(1)).toLocaleString();
    return [{ id: 'load', order: 30, label: 'Carrying', value: `${n(w.current)} of ${n(w.max)}`, tone: w.current > w.max ? 'bad' : '', run: () => { actor.sheet.render(true); } }];
  },
};

/* ---- Night City map (not ours; opened, never read) ---- */
const MAP = 'night-city-map';
const city = { id: MAP, label: 'City map', icon: 'fa-solid fa-map-location-dot', order: 50, full: true, when: () => !!api(MAP)?.open, open: () => api(MAP).open() };

/* ---- A line to a player's screen ---- */
const hudMessage = {
  id: 'raven-os-message', label: 'Messages', rail: false, when: ({ isGM }) => isGM,
  actions: () => [{ id: 'hud', order: 20, icon: 'fa-solid fa-comment-dots', label: 'Message a player', run: sendToHud }],
};
async function sendToHud() {
  const online = game.users.filter((u) => u.active && !u.isGM);
  if (!online.length) return 'No players are online to read it.';
  const esc = foundry.utils.escapeHTML;
  const data = await foundry.applications.api.DialogV2.prompt({
    window: { title: 'Message a player', icon: 'fa-solid fa-comment-dots' }, classes: ['ros'], position: { width: 420 }, rejectClose: false,
    content: `<div class="ros-root ros-pad rcn-form"><label>Who sees it<select name="to"><option value="">Everyone online</option>${online.map((u) => `<option value="${u.id}">${esc(u.character?.name ?? u.name)} (${esc(u.name)})</option>`).join('')}</select></label>
      <label>What it says<textarea name="text" rows="3" maxlength="200" placeholder="You're being watched from the rooftop." autofocus></textarea></label><p class="ros-note">It pops up on their screen until they close it, and stays in the messages on their Home.</p></div>`,
    ok: { label: 'Send', class: 'ros-go', callback: (_ev, button) => ({ to: button.form.elements.to.value, text: button.form.elements.text.value.trim() }) },
  });
  if (!data) return null;
  if (!data.text) return 'Nothing was sent: the message was empty.';
  const to = data.to ? [data.to] : online.map((u) => u.id), got = await sendMessage({ to, text: data.text }), who = (ids) => names(ids.map((id) => first(game.users.get(id)?.character?.name ?? game.users.get(id)?.name)), 4), missed = to.filter((id) => !got.includes(id));
  return `${got.length ? `On screen for ${who(got)}.` : ''}${missed.length ? ` No answer from ${who(missed)}: they may have to reload.` : ''}`.trim();
}

/* ---- Money, straight from RED's sheet ---- */
const money = {
  id: 'red-money', label: 'Money', rail: false, when: ({ isGM, actor }) => !isGM && Number.isFinite(Number(actor?.system?.wealth?.value)),
  tiles: ({ actor }) => [{ id: 'eb', order: 10, label: 'Money', value: `${Number(actor.system.wealth.value).toLocaleString()} eb` }],
};

/** `core` = this module's own windows: { openSetup, openCrewEditor }. */
export const builtIns = (core) => [hq, downtime, hub, payouts, gmHub, loadout, goBag, city, hudMessage, money,
  { id: 'raven-os-crew', label: 'Crew HQ', icon: 'fa-solid fa-warehouse', order: 20, page: 'crew', when: ({ isGM }) => isGM,
    tiles: () => { const all = people().flatMap((s) => s.members), on = all.filter((m) => m.user.active).length; return [{ id: 'online', order: 10, label: 'Players online', value: `${on} of ${all.length}`, tone: on ? 'good' : 'dim', page: 'raven-os-crew' }]; } },
  { id: 'raven-os-calendar', label: 'Calendar', icon: 'fa-solid fa-calendar-days', order: 48, page: 'calendar', when: () => hasCalendar() },
  { id: 'raven-os-crews', label: 'Edit crews', icon: 'fa-solid fa-people-group', order: 60, dock: 'raven-os-crews', when: ({ isGM }) => isGM, open: () => core.openCrewEditor() },
  { id: 'raven-os-look', label: 'My look', icon: 'fa-solid fa-palette', order: 900, dock: 'raven-os-setup', bottom: true, open: () => core.openSetup() },
  { id: 'foundry-settings', label: 'Settings', icon: 'fa-solid fa-gear', order: 910, bottom: true, when: ({ isGM }) => isGM, open: () => { game.settings.sheet.render(true); } },
];

/** The people a GM looks after: by crew when crews are set, else everyone with a character. */
export function people() {
  const crews = crewList();
  const sets = crews.length ? crews.map((c) => ({ name: c.name, members: c.members.map((m) => ({ user: game.users.get(m.userId), actor: game.actors.get(m.character) })) }))
    : [{ name: '', members: cast() }];
  return sets.map((s) => ({ ...s, members: s.members.filter((m) => m.user && m.actor) })).filter((s) => s.members.length);
}
