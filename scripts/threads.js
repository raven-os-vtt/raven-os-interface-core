/**
 * threads.js — conversations between a character and a person: the bubbles, the page with one conversation and a box to write in, and
 * what Home shows of them. Amber is whoever owns the console, cyan the other side (Kieran, 2026-12-26). A player reads their own
 * character's conversations; a GM reads all of them and writes as the person. Storage: contacts.js. Rules: contacts-core.js.
 */
import { talk, talksOf, allTalks, markTalks, say, noAnswer, keepText, characters } from './contacts.js';
import { LIMIT } from './contacts-core.js';
import { clockOf, feedWhen, plural } from './console-core.js';
import { first } from './console-apps.js';
import { sendMessage, clearCards } from './console-message.js';
import { consoleApi } from './console.js';

const ID = 'raven-os-interface-core', ON_HOME = 4;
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
const list = (ctx) => (ctx.isGM ? allTalks() : ctx.actor ? talksOf(ctx.actor) : []);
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
function draw(ctx, ui) {
  const all = list(ctx); let x = all.find((c) => c.personId === at.personId && (!ctx.isGM || c.actorId === at.actorId));
  // Nothing said yet: a contact can still be written to.
  if (!x && at.personId) x = blank(ctx);
  if (!x) return ['<p class="ros-empty">Pick a conversation on the right.</p>', others(all, null, ctx, ui)];
  if (!ctx.isGM && x.fresh) setTimeout(() => { if (isReading(x.personId)) markTalks('seen', [x]).catch((e) => console.warn(`${ID} | messages`, e)); }, 400);
  const name = ctx.isGM ? x.name : x.name, sub = ctx.isGM ? `You write as ${x.name}. ${whose(x.actorId)} reads it.` : x.known ? [...x.labels, x.word].filter(Boolean).join(' · ') : 'Not in your contacts';
  const open = cardOf(x), wants = ctx.isGM && x.open?.length;
  const main = `<div class="rct-thread"><header>${face(x, ctx.isGM ? '' : x.known ? '' : 'unknown')}<div class="tx"><h2>${esc(name)}</h2><p>${esc(sub)}</p></div>${wants ? ui.button('talk:done', async () => { await noAnswer(x.personId, x.actorId); return 'Nothing is waiting there any more.'; }, 'ros-btn small', 'No reply needed') : ''}${open ? ui.button('talk:card', open, 'ros-btn small set', ctx.isGM ? 'Open in Cast' : 'Contact card') : ''}</header>
    <div class="lines"><div class="in">${x.talk.length ? bubbles(x.talk, mineIn(ctx.isGM)) : '<p class="ros-empty">Nothing said yet.</p>'}</div></div>
    ${x.gone ? '<p class="ros-empty foot">That number is out of service.</p>' : `<div class="foot"><input type="text" maxlength="${LIMIT.hello}" aria-label="Your message" placeholder="${esc(ctx.isGM ? `Answer as ${x.name}…` : `Write to ${x.known ? first(x.name) : 'this number'}…`)}" autocomplete="off" value="${esc(at.draft)}" data-on="input" data-enter="talk:send"${focus ? ' data-focus' : ''} ${ui.field('say', (v) => { at.draft = v; })}>${ui.button('talk:send', () => send(ctx, ui, x), 'ros-btn gear', 'Send')}</div>`}</div>`;
  focus = false;
  return [main, others(all, x, ctx, ui)];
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
function others(all, x, ctx, ui) {
  const row = (c) => { const m = c.talk.at(-1), n = ctx.isGM ? (c.told ? c.open.length : 0) : c.fresh, on = x && c.personId === x.personId && c.actorId === x.actorId;
    return ui.button(`talk:${c.actorId}:${c.personId}`, () => { openThread(c.personId, ctx.isGM ? c.actorId : ''); ui.redraw(); }, `rct-talk${on ? ' on' : ''}${n ? ' fresh' : ''}`, `${face(c)}<span class="tx"><b>${esc(title(c, ctx.isGM))}</b><span>${esc(m.t)}</span></span>${n ? `<em>${n}</em>` : ''}`, `aria-pressed="${!!on}"`); };
  return `<section><h2 class="ros-hd cyan">Conversations</h2>${all.map(row).join('') || '<p class="ros-empty">No messages yet.</p>'}</section>`;
}

/** What Home shows under Messages: the latest conversations, two lines of each. */
function mail(ctx) {
  // A line to the whole crew is one conversation per player: a GM's Home only shows those a character has said something in.
  return list(ctx).filter((x) => (ctx.isGM ? (x.told && x.open.length) || (!x.away && x.talk.some((m) => m.me)) : !x.away)).slice(0, ON_HOME).map((x) => ({ id: `${x.actorId}:${x.personId}`, name: title(x, ctx.isGM), face: face(x), fresh: ctx.isGM ? (x.told ? x.open.length : 0) : x.fresh, when: feedWhen(x.talk.at(-1).at, now()),
    lines: x.talk.slice(-2).map((m) => ({ text: m.t, mine: mineIn(ctx.isGM)(m) })), can: !x.gone, open: () => openThread(x.personId, ctx.isGM ? x.actorId : '') }));
}
/** GM: a character wrote to somebody the GM wants to hear about, and nobody has answered. One row for each pair, however many lines it is. */
export const talkTasks = () => allTalks().filter((x) => x.told && x.open.length).map((x) => ({ id: `talk-${x.actorId}-${x.personId}`, state: 'needs', icon: 'fa-solid fa-comment-dots', title: `${whose(x.actorId)} wrote to ${x.name}`,
  detail: `“${x.open.at(-1).t}”${x.open.length > 1 ? ` (${plural(x.open.length, 'line')})` : ''}`, action: 'Reply', open: () => openThread(x.personId, x.actorId), extra: [{ label: 'No reply needed', run: async () => { await noAnswer(x.personId, x.actorId); return 'Nothing is waiting there any more.'; } }] }));
/** A player: conversations with something new in them, for the number on the tab and on the RAVEN//OS button. */
export const freshTalks = (actor) => (actor ? talksOf(actor).filter((x) => x.fresh && !putAway(x)).length : 0);
/** Deck draws this page its own way and lets a user put conversations away. Classic: nothing is put away, and the page is `draw` above. */
let putAway = () => false, deckDraw = null;
export function deckThreads({ draw: fn = null, away = () => false } = {}) { deckDraw = fn; putAway = away; }
/** The card behind a conversation's name: a player's Contacts, a GM's Cast. */
export const cardBehind = (x) => cardOf(x);
export const threadApp = () => ({ id: THREAD, label: 'Messages', icon: 'fa-solid fa-comment-dots', order: 26, rail: false, page: 'drawn', when: ({ isGM, actor }) => isGM || !!actor, draw: (ctx, ui) => (deckDraw ?? draw)(ctx, ui), mail, clearMail: (ctx) => markTalks('away', list(ctx)) });
