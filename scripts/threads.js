/**
 * threads.js — conversations between a character and a person: which one is open, the bubbles, writing a line, and the rows a GM gets
 * when somebody waits for an answer. The page itself is deck-mail.js. Amber is whoever owns the console, cyan the other side (Kieran, 2026-12-26). A player reads their own
 * character's conversations; a GM reads all of them and writes as the person. Storage: contacts.js. Rules: contacts-core.js.
 */
import { talksOf, allTalks, say, noAnswer, keepText, characters } from './contacts.js';
import { clockOf, plural } from './console-core.js';
import { first } from './console-apps.js';
import { sendMessage, clearCards } from './console-message.js';
import { consoleApi } from './console.js';

export const THREAD = 'raven-os-thread';
const esc = (t) => foundry.utils.escapeHTML(String(t ?? ''));
const now = () => Number(game.time?.worldTime) || 0;
const whose = (actorId) => first(game.actors.get(actorId)?.name ?? 'Someone');
/** The conversation on the page, and what is being typed there. */
export const at = { personId: '', actorId: '', draft: '' };
let cardOf = () => null;
/** Contacts says how to open someone's card (a player: Contacts, a GM: Cast). */
export function wireThreads({ card }) { cardOf = card; }

export function openThread(personId, actorId = '') {
  if (at.personId !== personId || at.actorId !== actorId) at.draft = '';
  if (!game.user.isGM) clearCards(personId);
  Object.assign(at, { personId, actorId }); focus = true; return consoleApi.go(THREAD);
}
let focus = false;
/** Should the field to write in have the cursor? Once, right after a conversation was opened. */
export const wantsFocus = () => { const f = focus; focus = false; return f; };
/** Is this very conversation on screen? Then a line in it needs no card on top. */
export const isReading = (personId) => at.personId === personId && consoleApi.here() === THREAD;

/** Lines as bubbles, oldest first, with the campaign day over the first of each day. `mine(m)`: the reader's own side. */
export function bubbles(lines, mine) {
  let day = null;
  return lines.map((m) => { const c = clockOf(m.at), d = c?.iso ?? '', head = d && d !== day ? `<small class="rct-day">${c.iso === clockOf(now())?.iso ? 'Today' : esc(c.date)}</small>` : ''; if (d) day = d; return `${head}<div class="ros-bubble${mine(m) ? ' mine' : ''}">${m.call ? '<i class="fa-solid fa-phone rct-called" title="A call" aria-label="A call:"></i> ' : ''}${esc(m.t)}${m.auto && game.user.isGM ? '<small class="rct-auto">Auto-reply</small>' : ''}</div>`; }).join('');
}
export const title = (x, isGM) => (isGM ? `${whose(x.actorId)} and ${x.name}` : x.name);
export const mineIn = (isGM) => (m) => (isGM ? !m.me : m.me);

/** GM: a line to one character as this person: kept in the conversation, and on the player's screen when they are here. */
export async function answerAs(personId, actorId, t) {
  await keepText(personId, [actorId], t);
  const to = characters().filter((c) => c.actor.id === actorId && c.user?.active).map((c) => c.user.id), got = to.length ? await sendMessage({ to, text: t, person: personId }) : [];
  return got.length ? `${whose(actorId)} has it.` : to.length ? `Sent. No answer from ${whose(actorId)}'s screen: they may have to reload.` : `${whose(actorId)} is offline. It waits in their messages.`;
}
export async function send(ctx, ui, x) {
  const t = at.draft.trim(); if (!t) return 'Write something first.';
  at.draft = ''; ui.clear('say');
  try {
    if (!ctx.isGM) { await say(x.personId, ctx.actor, t); return 'Sent.'; }
    return await answerAs(x.personId, x.actorId, t);
  } catch (e) { at.draft = t; throw e; }
}
/** Somebody the reader may write to, before a word was said. */
export function blank(ctx) {
  const c = ctx.isGM ? null : talkable(at.personId, ctx.actor); if (c) return { ...c, actorId: ctx.actor.id, known: true, gone: !!c.retired, talk: [], fresh: 0, personId: at.personId };
  const p = ctx.isGM && at.actorId ? castOne(at.personId) : null; return p ? { personId: at.personId, actorId: at.actorId, name: p.name, img: p.img, labels: [], word: '', known: true, gone: p.retired, talk: [], open: [] } : null;
}
let talkable = () => null, castOne = () => null;
export function wirePeople({ get, cast }) { talkable = get; castOne = (id) => cast().find((x) => x.id === id)?.person ?? null; }
export const initials = (name) => String(name).split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '?';
const pic = (img) => !!img && !/mystery-man/.test(img);
export const face = (x, cls = '') => `<span class="rcn-av ${cls}" aria-hidden="true">${pic(x.img) ? `<img src="${esc(x.img)}" alt="">` : x.known === false ? '?' : esc(initials(x.name))}</span>`;
/** GM: a character wrote to somebody the GM wants to hear about, and nobody has answered. One row for each pair, however many lines it is. */
export const talkTasks = () => allTalks().filter((x) => x.told && x.open.length).map((x) => ({ id: `talk-${x.actorId}-${x.personId}`, state: 'needs', icon: 'fa-solid fa-comment-dots', title: `${whose(x.actorId)} wrote to ${x.name}`,
  detail: `“${x.open.at(-1).t}”${x.open.length > 1 ? ` (${plural(x.open.length, 'line')})` : ''}`, action: 'Reply', open: () => openThread(x.personId, x.actorId), extra: [{ label: 'No reply needed', run: async () => { await noAnswer(x.personId, x.actorId); return 'Nothing is waiting there any more.'; } }] }));
/** A player: conversations with something new in them, for the number on the tab and on the RAVEN//OS button. */
export const freshTalks = (actor) => (actor ? talksOf(actor).filter((x) => x.fresh && !putAway(x)).length : 0);
/** deck-mail.js draws this page, and knows which conversations the user has put away. */
let putAway = () => false, page = () => ['', ''];
export function drawThreads({ draw, away }) { page = draw; putAway = away; }
/** The card behind a conversation's name: a player's Contacts, a GM's Cast. */
export const cardBehind = (x) => cardOf(x);
export const threadApp = () => ({ id: THREAD, label: 'Messages', icon: 'fa-solid fa-comment-dots', order: 26, rail: false, page: 'drawn', when: ({ isGM, actor }) => isGM || !!actor, draw: (ctx, ui) => page(ctx, ui) });
