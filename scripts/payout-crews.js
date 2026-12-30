/**
 * payout-crews.js — an add-on to Pneuma Crew Tools' payout window (GM): tick everyone, no one, or one crew.
 *
 * Crew Tools' own code, template and data are untouched. The buttons only tick its boxes, as a GM would by hand, and tell
 * it so with the usual change event. Its "Grant downtime to non-participants" gives days to every player who is not
 * ticked, in every crew. While one crew is picked here, that is narrowed to this crew: for the moment Crew Tools works
 * out its preview, it is shown the players of this crew only. The preview lists who gets what before anything is applied,
 * and it is checked here as well: if someone from outside the crew is on it after all, the option is switched off and said so.
 */
import { list as crewList } from './crews.js';
import { hasCalendar, pickDate } from './console-calendar.js';

const WINDOW = 'pneuma-crewtools-window';
const esc = (t) => foundry.utils.escapeHTML(String(t ?? ''));
/** Per open window: the crew whose members these are, or null for everybody. */
const picked = new WeakMap();

/** Which boxes belong to a crew: user -> the character they play in it (null: Crew Tools' own first choice). */
export const membersOf = (crew) => new Map(crew.members.map((m) => [m.userId, m.character ?? null]));

function tick(root, crew) {
  const want = crew === 'all' ? null : crew ? membersOf(crew) : new Map(); let n = 0;
  const fire = (box, on) => { if (box.checked === on) return; box.checked = on; box.dispatchEvent(new Event('change', { bubbles: true })); };
  for (const row of root.querySelectorAll('[data-player-row]')) {
    const user = row.querySelector('[data-user-toggle]'); if (!user || user.disabled) continue;
    const on = !want || want.has(row.dataset.userId); fire(user, on); if (!on) continue; n++;
    const actorId = want?.get(row.dataset.userId), box = actorId ? row.querySelector(`[data-actor-toggle][data-actor-id="${CSS.escape(actorId)}"]`) : null;
    if (box && !box.checked) { for (const other of row.querySelectorAll('[data-actor-toggle]')) if (other !== box) other.checked = false; fire(box, true); }
  }
  return n;
}

/** Let Crew Tools see only these players (and GMs) until its preview is drawn. Always undone, also when it fails. */
function narrow(root, crew) {
  const users = game.users, all = users[Symbol.iterator], ids = new Set(crew.userIds);
  if (Object.hasOwn(users, Symbol.iterator)) return;
  const only = function* () { for (const u of all.call(users)) if (u.isGM || ids.has(u.id)) yield u; };
  Object.defineProperty(users, Symbol.iterator, { value: only, configurable: true });
  const panel = root.querySelector('[data-step-panel="preview"]'); let done = false;
  const undo = () => { if (done) return; done = true; watch.disconnect(); delete users[Symbol.iterator]; check(root, crew); };
  const watch = new MutationObserver(() => { if (!panel.hidden) undo(); });
  watch.observe(panel, { attributes: true, attributeFilter: ['hidden'] });
  setTimeout(undo, 2500);
}
function check(root, crew) {
  const panel = root.querySelector('[data-step-panel="preview"]'); if (panel.hidden) return;
  const names = new Set(crew.members.map((m) => game.actors.get(m.character)?.name).filter(Boolean)), users = new Set(crew.userIds);
  for (const a of game.actors) if (a.type === 'character' && game.users.some((u) => users.has(u.id) && a.testUserPermission(u, 'OWNER'))) names.add(a.name);
  const strangers = [...root.querySelectorAll('[data-preview-absent] > *')].filter((li) => ![...names].some((n) => li.textContent.includes(n)));
  if (!strangers.length) return;
  const box = root.querySelector('[name="grantAbsentDowntime"]'); if (box?.checked) box.click();
  root.querySelector('[data-preview-back]')?.click();
  ui.notifications.warn(`Downtime for players who weren't there could not be kept to ${crew.name}, so it was switched off. Nothing was paid.`);
}

/** Names get a line of their own: a count that unfolds into the whole list when pointed at or tabbed to. */
function foldNames(root) {
  for (const span of root.querySelectorAll('[data-recipient-list], [data-preview-recipients]')) {
    const cell = span.parentElement; if (!cell || cell.classList.contains('rcn-names')) continue; cell.classList.add('rcn-names');
    const b = document.createElement('button'); b.type = 'button'; b.className = 'rcn-count'; span.before(b);
    const count = () => { const n = span.querySelectorAll('a').length || span.textContent.split(',').filter((t) => t.trim()).length; b.textContent = n === 1 ? '1 person' : `${n} people`; b.setAttribute('aria-label', `${b.textContent}: ${span.textContent.trim()}`); };
    new MutationObserver(count).observe(span, { childList: true, subtree: true, characterData: true }); count();
  }
}
/** The in-game date is picked from the campaign calendar. It stays Crew Tools' own field, in its own M-D-YYYY. */
function pickDates(root) {
  const input = root.querySelector('[name="inGameDate"]'); if (!input || input.dataset.rcn || !hasCalendar()) return; input.dataset.rcn = '1'; input.title = 'Pick it from the calendar'; let open = false;
  const pick = async () => { if (open) return; open = true; const [m, d, y] = input.value.split('-').map(Number), at = m && d && y ? Date.UTC(y, m - 1, d, 12) / 1000 : undefined;
    try { const to = await pickDate({ title: 'In-game date', time: false, ...(Number.isFinite(at) ? { at } : {}) }); if (to === null) return; const x = new Date(to * 1000); input.value = `${x.getUTCMonth() + 1}-${x.getUTCDate()}-${x.getUTCFullYear()}`; for (const t of ['input', 'change']) input.dispatchEvent(new Event(t, { bubbles: true })); const shown = root.querySelector('[data-reward-in-game-date]'); if (shown?.textContent.trim()) shown.textContent = input.value; } finally { open = false; } };
  input.addEventListener('click', pick);
  const shown = root.querySelector('[data-reward-in-game-date]'); if (shown) { shown.classList.add('rcn-pickable'); shown.title = 'Change the date'; shown.addEventListener('click', pick); }
}
/**
 * Open the window and wait until Crew Tools has drawn it. An open one is drawn again from nothing, and its call comes back
 * before that is done: what was filled in too early went with the old form (0.26.1). After `patience` it goes on anyway.
 */
export async function drawn(open, patience = 4000) {
  let hook = null, late = null;
  const done = new Promise((r) => { hook = Hooks.on('renderApplicationV2', (a) => { if (a?.id === WINDOW) r(true); }); late = setTimeout(() => r(false), patience); });
  try { await open(); return await done; } finally { Hooks.off('renderApplicationV2', hook); clearTimeout(late); }
}
/** Open Crew Tools' payout with a job filled in: who took part, what each gets, what for. The GM checks and applies it there. */
export async function fillPayout({ label = '', money = 0, note = '', userIds = [] } = {}) {
  const api = game.modules.get('pneuma-crewtools')?.active ? game.modules.get('pneuma-crewtools').api : null;
  if (!game.user.isGM || !api?.openPayoutWindow) throw new Error("Crew Tools' payout window is not available.");
  await drawn(() => api.openPayoutWindow()); let root = null;
  for (let i = 0; i < 40 && !(root = document.querySelector(`#${WINDOW} .payout-form`)); i++) await new Promise((r) => { setTimeout(r, 100); });
  if (!root) throw new Error("Crew Tools' payout window did not open.");
  const put = (name, value) => { const el = root.querySelector(`[name="${name}"]`); if (!el) return; el.value = value; for (const t of ['input', 'change']) el.dispatchEvent(new Event(t, { bubbles: true })); };
  put('sessionLabel', String(label).slice(0, 100)); put('notes', String(note).slice(0, 100)); put('groupMoney', String(Math.max(0, Math.round(money)))); put('groupMoneyDescription', String(note).slice(0, 100));
  const pairs = new Map(crewList().flatMap((c) => c.members).map((m) => [m.userId, m.character ?? null]));
  return tick(root, { members: userIds.map((userId) => ({ userId, character: game.users.get(userId)?.character?.id ?? pairs.get(userId) ?? null })) });
}

function dress(root) {
  foldNames(root); pickDates(root);
  const at = root.querySelector('.participant-instructions'); if (!at || root.querySelector('.rcn-pay')) return;
  const crews = crewList(), bar = document.createElement('div'); bar.className = 'rcn-pay';
  bar.innerHTML = `<span>Tick</span><button type="button" data-pay="all">Everyone</button><button type="button" data-pay="none">No one</button>${crews.map((c) => `<button type="button" data-pay="${esc(c.id)}">${esc(c.name)}</button>`).join('')}`;
  at.after(bar);
  const label = root.querySelector('label[for="crew-grant-absent-downtime"]'), text = label ? [...label.childNodes].find((n) => n.nodeType === 3 && n.textContent.trim()) : null, was = text?.textContent;
  const mark = (id) => { for (const b of bar.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.pay === id)); };
  bar.addEventListener('click', (ev) => {
    const b = ev.target.closest('button[data-pay]'); if (!b) return; ev.preventDefault();
    const crew = crews.find((c) => c.id === b.dataset.pay) ?? null; tick(root, crew ?? (b.dataset.pay === 'all' ? 'all' : null)); mark(b.dataset.pay); picked.set(root, crew);
    if (text) text.textContent = crew ? ` Grant downtime to ${crew.name} who weren't there ` : was;
  });
  root.addEventListener('click', (ev) => { const crew = picked.get(root); if (crew && ev.target.closest?.('[data-preview-step]') && root.querySelector('[name="grantAbsentDowntime"]')?.checked) narrow(root, crew); }, true);
}
Hooks.on('renderApplicationV2', (a, el) => { if (a?.id === WINDOW && game.user.isGM) try { const root = (el instanceof HTMLElement ? el : a.element)?.querySelector('.payout-form'); if (root) dress(root); } catch (e) { console.warn('raven-os-interface-core | payout crews', e); } });
