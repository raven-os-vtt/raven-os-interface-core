/**
 * deck-mail.js — Messages in Deck: every conversation the user may see as one list beside the open one, with search, read and unread,
 * and putting away. Whose lines may be read is decided where it always was: a player gets `talksOf` their own character, a GM `allTalks`.
 *
 * Read and put away are this user's own (`mail` seen, `deck-mail` arch). Whether a conversation still needs an answer is the world's
 * (`textsDone`), the same for every GM: reading or archiving never answers, and "No reply needed" never reads or archives.
 */
import { talksOf, allTalks, seenStamps, setSeen, noAnswer } from './contacts.js';
import { LIMIT } from './contacts-core.js';
import { feedWhen, plural } from './console-core.js';
import { first } from './console-apps.js';
import { consoleApi, deckData } from './console.js';
import { cleanBox, isAway, newLines, unreadStamp } from './deck-core.js';
import { THREAD, at, title, mineIn, send, blank, face, bubbles, openThread, isReading, wantsFocus, cardBehind, deckThreads } from './threads.js';

const ID = 'raven-os-interface-core', CONTACTS = 'raven-os-contacts', CAST = 'raven-os-cast';
const esc = (t) => foundry.utils.escapeHTML(String(t ?? ''));
const fa = (cls) => `<i class="${esc(cls)}" aria-hidden="true"></i>`;
const keyOf = (x) => `${x.actorId}:${x.personId}`, lastOf = (x) => x.talk.at(-1)?.w ?? 0;
const box = () => { try { return cleanBox(game.settings.get(ID, 'deck-mail')); } catch { return cleanBox(null); } };
const saveBox = (change) => { const b = box(); return game.settings.set(ID, 'deck-mail', { ...b, ...change(b) }); };
/** The list on the page: which part of it, what is searched for, and what is ticked. */
const view = { part: 'inbox', q: '', picked: new Set() };
/** What was typed and not sent, by conversation. */
const drafts = new Map(); let draftOf = '';

/** This user's conversations, the latest first, each with `fresh` (new lines for this user), `away` (put away) and, for a GM, `asks` (somebody waits for an answer). */
export function inbox(ctx = deckData.context()) {
  const b = box(), seen = seenStamps(), gm = ctx.isGM;
  return (gm ? allTalks() : ctx.actor ? talksOf(ctx.actor) : []).map((x) => ({ ...x, key: keyOf(x), fresh: newLines(x.talk, seen[keyOf(x)], { gm, base: b.base }), away: isAway(x.talk, keyOf(x), b), asks: gm && x.told ? x.open.length : 0 }));
}
/** How many conversations have something new in them for this user. What is put away does not count. */
export const unread = (ctx) => inbox(ctx).filter((x) => x.fresh && !x.away).length;
/** The console counts new messages with Contacts, and what a GM should answer with Cast. Deck has Messages for both. */
export function counted(counts, { needs }, ctx) {
  const out = new Map(counts), n = unread(ctx), less = (id, by) => { const v = (out.get(id) ?? 0) - by; if (v > 0) out.set(id, v); else out.delete(id); };
  if (ctx.isGM) less(CAST, needs.filter((r) => r.appId === CAST && r.id.startsWith('talk-')).length); else less(CONTACTS, n);
  if (n) out.set(THREAD, n); return out;
}
/** A GM: the rows "somebody wrote" under Needs you. */
export const isAsk = (r) => r.appId === CAST && r.id.startsWith('talk-');

/** Messages, with the list in front and nothing opened: looking at the list reads nothing. */
export function openInbox(part = 'inbox') { Object.assign(view, { part, q: '' }); view.picked.clear(); at.personId = at.actorId = ''; return consoleApi.go(THREAD); }
/** One conversation, from wherever it was picked. */
export const openOne = (x) => openThread(x.personId, game.user.isGM ? x.actorId : '');
export const titleOf = title, faceOf = (x) => face(x, x.known === false ? 'unknown' : ''), whenOf = (m) => feedWhen(m.at, Number(game.time?.worldTime) || 0);
/** Is one conversation open on the page (in a narrow window: in front of the list)? */
export const reading = () => !!at.personId;

async function read(list, yes) {
  const gm = game.user.isGM, stamps = {};
  for (const x of list) { const w = yes ? lastOf(x) : unreadStamp(x.talk, gm); if (w !== null) stamps[x.key ?? keyOf(x)] = w; }
  if (Object.keys(stamps).length) await setSeen(stamps); return Object.keys(stamps).length;
}
const putAway = (list, yes) => saveBox((b) => { const arch = { ...b.arch }; for (const x of list) { if (yes) arch[x.key] = lastOf(x); else delete arch[x.key]; } return { arch }; });
const closeOne = () => { at.personId = at.actorId = ''; };

const PARTS = (gm) => [['inbox', 'Inbox', (x) => !x.away], gm ? ['asks', 'Needs reply', (x) => x.asks] : ['unread', 'Unread', (x) => x.fresh && !x.away], ['away', 'Archived', (x) => x.away]];
function sift(el, q) {
  const root = el.closest('.dm'), want = q.trim().toLowerCase(); let n = 0;
  for (const r of root.querySelectorAll('[data-find]')) { const on = !want || r.dataset.find.includes(want); r.hidden = !on; if (on) n++; }
  const none = root.querySelector('[data-none]'); if (none) none.hidden = n > 0 || !want;
}
function list(ctx, ui, all) {
  const gm = ctx.isGM, parts = PARTS(gm); if (!parts.some(([id]) => id === view.part)) view.part = 'inbox';
  const shown = all.filter(parts.find(([id]) => id === view.part)[2]); for (const k of [...view.picked]) if (!shown.some((x) => x.key === k)) view.picked.delete(k);
  const redo = (fn) => () => { fn(); ui.redraw(); }, n = { inbox: 0, unread: all.filter(parts[1][2]).length, asks: all.filter((x) => x.asks).length, away: 0 };
  const tab = ([id, label]) => ui.button(`part:${id}`, redo(() => { view.part = id; view.picked.clear(); }), `dk-tab${view.part === id ? ' on' : ''}`, `${label}${n[id] ? ` <em>${n[id]}</em>` : ''}`, `aria-pressed="${view.part === id}"`);
  const q = view.q.trim().toLowerCase(), hay = (x) => [title(x, gm), ...(x.labels ?? []), ...x.talk.slice(-12).map((m) => m.t)].join(' ').toLowerCase(), hit = (x) => !q || hay(x).includes(q);
  const row = (x) => { const m = x.talk.at(-1), on = at.personId === x.personId && (!gm || at.actorId === x.actorId), mine = mineIn(gm)(m);
    return `<div class="dm-row${on ? ' on' : ''}${x.fresh ? ' fresh' : ''}" data-find="${esc(hay(x))}"${hit(x) ? '' : ' hidden'}><label class="dm-tick" title="Select"><input type="checkbox" aria-label="Select ${esc(title(x, gm))}"${view.picked.has(x.key) ? ' checked' : ''} ${ui.field(`pick:${x.key}`, (v) => { if (v) view.picked.add(x.key); else view.picked.delete(x.key); ui.redraw(); })}></label>
      ${ui.button(`talk:${x.key}`, () => openThread(x.personId, gm ? x.actorId : ''), 'dm-open', `${face(x, x.known === false ? 'unknown' : '')}<span class="tx"><b>${esc(title(x, gm))}</b><span>${m.call ? 'Call: ' : ''}${mine ? 'You: ' : ''}${esc(m.t)}</span>${x.asks ? '<small class="ask">Needs a reply</small>' : ''}</span><span class="when"><small>${esc(feedWhen(m.at, Number(game.time?.worldTime) || 0))}</small>${x.fresh ? `<i class="dot" title="New"></i>` : ''}</span>`, `aria-pressed="${on}"`)}</div>`; };
  const picked = shown.filter((x) => view.picked.has(x.key)), bulk = (key, label, fn, cls = '') => ui.button(`bulk:${key}`, async () => { const said = await fn(); view.picked.clear(); return said; }, `deck-btn ${cls}`, label);
  const bar = picked.length ? `<div class="dm-bulk"><b>${picked.length} selected</b>${picked.some((x) => x.fresh) ? bulk('read', 'Mark read', async () => `${plural(await read(picked, true), 'conversation')} marked read.`) : bulk('new', 'Mark unread', async () => `${plural(await read(picked, false), 'conversation')} marked unread.`)}${view.part === 'away' ? bulk('back', 'Restore', async () => { await putAway(picked, false); return `${plural(picked.length, 'conversation')} back in your inbox.`; }) : bulk('away', 'Archive', async () => { await putAway(picked, true); if (picked.some((x) => x.personId === at.personId)) closeOne(); return `${plural(picked.length, 'conversation')} archived. They come back when something new is said.`; })}${gm && picked.some((x) => x.asks) ? bulk('done', 'No reply needed', async () => { for (const x of picked.filter((y) => y.asks)) await noAnswer(x.personId, x.actorId); return 'Nothing is waiting there any more.'; }) : ''}${ui.button('bulk:none', redo(() => view.picked.clear()), 'deck-link', 'Clear')}</div>`
    : shown.length > 1 ? `<div class="dm-bulk quiet">${ui.button('bulk:all', redo(() => { for (const x of shown.filter(hit)) view.picked.add(x.key); }), 'deck-link', 'Select all')}</div>` : '';
  const none = { inbox: 'Your inbox is empty.', unread: 'Nothing new.', asks: 'Nobody is waiting for an answer.', away: 'Nothing is archived.' }[view.part];
  return `<div class="dm"><div class="dm-tools"><input type="search" placeholder="Search names and messages" aria-label="Search your conversations" value="${esc(view.q)}" data-on="input" ${ui.field('mailq', (v, el) => { view.q = v; sift(el, v); })}><div class="dk-tabs">${parts.map(tab).join('')}</div>${bar}</div>
    <div class="dm-list">${shown.map(row).join('') || `<p class="deck-empty">${none}</p>`}<p class="deck-empty" data-none${shown.length && !shown.some(hit) ? '' : ' hidden'}>No conversation matches that.</p></div></div>`;
}
function pane(ctx, ui, all) {
  const gm = ctx.isGM, k = at.personId ? `${gm ? at.actorId : ctx.actor?.id}:${at.personId}` : ''; if (k !== draftOf) { if (!at.draft && drafts.has(k)) at.draft = drafts.get(k); draftOf = k; }
  const x = all.find((c) => c.personId === at.personId && (!gm || c.actorId === at.actorId)) ?? (at.personId ? blank(ctx) : null);
  if (!x) { const n = unread(ctx); return `<div class="dm-none">${fa(n ? 'fa-solid fa-envelope' : 'fa-solid fa-envelope-open')}<h2>${n ? plural(n, 'conversation') + ' with something new' : 'You are caught up'}</h2><p>${all.length ? 'Pick a conversation to read it.' : gm ? 'When a character writes to somebody, it shows here.' : 'When somebody writes to you, it shows here.'}</p></div>`; }
  if (x.fresh) setTimeout(() => { if (isReading(x.personId)) read([x], true).catch((e) => console.warn(`${ID} | messages`, e)); }, 500);
  const who = first(game.actors.get(x.actorId)?.name ?? 'Someone'), open = cardBehind(x), key = x.key ?? keyOf(x), kept = !!x.key;
  const sub = gm ? `<p class="as">You write as <b>${esc(x.name)}</b> to <b>${esc(who)}</b></p>` : `<p>${esc(x.known ? [...x.labels, x.word].filter(Boolean).join(' · ') || 'In your contacts' : 'Not in your contacts')}</p>`;
  const act = (id, label, fn, cls = '') => ui.button(`one:${id}`, fn, `deck-btn ${cls}`, label);
  const tools = kept ? `${x.away ? act('back', 'Restore', async () => { await putAway([x], false); return 'Back in your inbox.'; }) : act('away', 'Archive', async () => { await putAway([x], true); closeOne(); return 'Archived. It comes back when something new is said.'; })}${unreadStamp(x.talk, gm) === null ? '' : act('new', 'Mark unread', async () => { closeOne(); await read([x], false); return 'Marked unread.'; })}${gm && x.open?.length ? act('done', 'No reply needed', async () => { await noAnswer(x.personId, x.actorId); return 'Nothing is waiting there any more.'; }, 'cyan') : ''}` : '';
  return `<div class="dm-one"><header>${ui.button('one:list', () => { closeOne(); ui.redraw(); }, 'deck-back', `${fa('fa-solid fa-chevron-left')}<span>All conversations</span>`)}<div class="who">${face(x, x.known === false ? 'unknown' : '')}<div class="tx"><h2>${esc(gm ? title(x, true) : x.name)}</h2>${sub}</div>${open ? ui.button('one:card', open, 'deck-link', `${gm ? 'Open in Cast' : 'Contact card'}${fa('fa-solid fa-chevron-right')}`) : ''}</div>${tools ? `<div class="does">${tools}</div>` : ''}</header>
    <div class="lines"><div class="in">${x.talk.length ? bubbles(x.talk, mineIn(gm)) : '<p class="deck-empty">Nothing said yet.</p>'}</div></div>
    ${x.gone ? '<p class="deck-empty foot">That number is out of service.</p>' : `<div class="foot"><input type="text" maxlength="${LIMIT.hello}" aria-label="Your message" placeholder="${esc(gm ? `Answer ${who} as ${x.name}…` : `Write to ${x.known ? first(x.name) : 'this number'}…`)}" autocomplete="off" value="${esc(at.draft)}" data-on="input" data-enter="talk:send"${wantsFocus() ? ' data-focus' : ''} ${ui.field('say', (v) => { at.draft = v; if (v) drafts.set(key, v); else drafts.delete(key); })}>${ui.button('talk:send', async () => { const said = await send(ctx, ui, x); if (!at.draft) drafts.delete(key); return said; }, 'deck-act', 'Send')}</div>`}</div>`;
}
function draw(ctx, ui) { const all = inbox(ctx); return [list(ctx, ui, all), pane(ctx, ui, all)]; }

/** Deck is on: this page is drawn here, and a conversation that is put away no longer counts. A GM starts with a clean slate: what was said before today is read. */
export function startMail() {
  deckThreads({ draw, away: (x) => isAway(x.talk, keyOf(x), box()) });
  const go = () => { if (game.user.isGM && !box().base) saveBox(() => ({ base: Date.now() })).catch((e) => console.warn(`${ID} | messages`, e)); };
  if (game.ready) go(); else Hooks.once('ready', go);
}
export const stopMail = () => deckThreads();
