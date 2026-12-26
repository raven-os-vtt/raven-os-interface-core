/**
 * contacts-ui.js — what people see of the contacts: the players' Contacts page and the GM's Cast page in the console,
 * the windows for sharing somebody's number, and the card "Unknown number". Rules: contacts-core.js. Storage: contacts.js.
 * The words are those of a phone (Kieran, 2026-12-26): numbers are shared and added. In the code an invitation is still an invitation.
 *
 * A player's page is drawn from `of(actor)` and `pending(actor)` only, so it can show nothing their character doesn't know.
 * The GM's "See it as" draws that very same card for a character, to check what they will see.
 */
import { of, get, pending, cast, preview, labels, characters, myActors, save, fromActor, remove, note, introduce, settle, answer, forget, setWord, reveal, meet, pass, actionsFor, keepSoon, talk, keepText } from './contacts.js';
import { WORDS, WORD_NOTE, summary, LIMIT } from './contacts-core.js';
import { clockOf, names, plural } from './console-core.js';
import { first, characterOf } from './console-apps.js';
import { sendMessage, speaksAs } from './console-message.js';
import { consoleApi } from './console.js';
import { list as crewList } from './crews.js';
import * as picker from './picker.js';
import { bubbles, openThread, isReading, talkTasks, freshTalks, threadApp, wireThreads, wirePeople } from './threads.js';

const ID = 'raven-os-interface-core';
export const CONTACTS = 'raven-os-contacts', CAST = 'raven-os-cast';
const esc = (t) => foundry.utils.escapeHTML(String(t ?? ''));
const ask = (o) => foundry.applications.api.DialogV2.prompt({ classes: ['ros'], rejectClose: false, ...o });
const nameOf = (actorId) => first(game.actors.get(actorId)?.name ?? 'Someone');
const date = (t) => clockOf(t)?.date ?? '';
const hasPic = (img) => !!img && !/mystery-man/.test(img);
const initials = (name) => String(name).split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '?';
const face = (p, cls = '') => `<span class="rct-face ${cls}" aria-hidden="true">${hasPic(p.img) ? `<img src="${esc(p.img)}" alt="">` : esc(initials(p.name))}</span>`;
const wordTag = (w) => `<span class="rct-word ${w.toLowerCase()}">${esc(w)}</span>`;
const chip = (t, quiet = false) => `<span class="ros-chip rct-chip${quiet ? ' quiet' : ''}">${quiet ? '<i class="fa-solid fa-lock" aria-hidden="true"></i> ' : ''}${esc(t)}</span>`;
const find = (...parts) => esc(parts.flat().join(' ').toLowerCase());
/** Hide what the search box doesn't match, without drawing the page again (the box keeps its place and its cursor). */
function sift(el, q) {
  const box = el.closest('.rcn-main'), want = q.trim().toLowerCase(); let n = 0;
  for (const c of box.querySelectorAll('[data-find]')) { const on = !want || c.dataset.find.includes(want); c.hidden = !on; if (on) n++; }
  const count = box.querySelector('[data-count]'); if (count) count.textContent = n;
  const none = box.querySelector('[data-none]'); if (none) none.hidden = n > 0;
}

/* ================= a player: Contacts ================= */

const st = { sel: null, q: '', type: '', fresh: new Set() };
/** One person as a character knows them: the card beside the list, and the GM's "See it as". */
function cardHtml(c, { ui = null, actor = null, texts = [] } = {}) {
  const acts = ui && actor ? actionsFor(c, actor) : [], mates = actor ? crewmates(actor) : [];
  const facts = [['Find them', c.where], ['Contact since', date(c.since)], ['Through', c.via ? nameOf(c.via) : '']].filter(([, v]) => v);
  return `<div class="rct-top">${face(c, `big ${c.word.toLowerCase()}`)}<div>${wordTag(c.word)}<h2>${esc(c.name)}</h2>${c.about ? `<p>${esc(c.about)}</p>` : ''}</div></div>
    ${WORD_NOTE[c.word] ? `<p class="rct-cue ${c.word.toLowerCase()}">${esc(WORD_NOTE[c.word])}</p>` : ''}
    ${c.hello ? `<blockquote class="rct-say">“${esc(c.hello)}”</blockquote>` : ''}
    ${facts.length ? `<dl class="rct-facts">${facts.map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join('')}</dl>` : ''}
    <section><h2 class="ros-hd">You know them as</h2>${c.labels.length ? `<div class="rct-chips">${c.labels.map((t) => chip(t)).join('')}</div>` : '<p class="ros-empty">Nothing in particular.</p>'}</section>
    ${acts.length ? `<section><h2 class="ros-hd cyan">Ask them</h2>${acts.map((x) => ui.button(`ask:${x.id}`, x.run, 'ros-btn small set rct-wide', esc(x.label), x.hint ? `title="${esc(x.hint)}"` : '')).join('')}</section>` : ''}
    ${texts.length || (ui && actor && !c.retired) ? `<section><h2 class="ros-hd cyan">Messages</h2>${texts.length ? `<div class="rct-texts">${bubbles(texts.slice(-4), (m) => m.me)}</div>` : ''}${ui && actor && !c.retired ? ui.button('write', () => openThread(c.id), 'ros-btn small set rct-wide', texts.length ? 'Reply…' : `Write to ${esc(first(c.name))}…`) : ''}</section>` : ''}
    ${c.retired ? '<p class="ros-note">They are not around any more.</p>' : ui && actor && mates.length ? ui.button('pass', () => passDialog(c, actor, mates), 'ros-btn set rct-wide rct-end', 'Share contact with a crewmate…') : ''}`;
}
/** The other characters in this character's crews. A character in no crew has no crewmates: the crewless are not a crew of their own. */
function crewmates(actor) {
  const all = characters(), mine = new Set(all.filter((c) => c.actor.id === actor.id && c.crewId).map((c) => c.crewId));
  return all.filter((c) => c.actor.id !== actor.id && c.crewId && mine.has(c.crewId));
}
const role = (a) => { const r = String(a.system?.roleInfo?.activeRole ?? '').trim(); return r ? r[0].toUpperCase() + r.slice(1) : ''; };

async function goMeet(personId, actor) {
  const r = await meet(personId, actor);
  if (r?.met) { st.sel = personId; st.fresh.add(personId); st.q = ''; st.type = ''; return `${r.met.name} is in your contacts now.`; }
  return r?.waiting ? 'Ringing. Waiting for your GM to pick up.' : 'That number is out of service.';
}
function waitRow(w, actor, ui) {
  const by = w.viaName ? `<span class="as">${esc(first(w.viaName))} gave them your number.</span>` : '';
  const act = w.mode === 'play' && w.asked ? '<span class="rct-wait">Waiting for your GM to pick up</span>' : ui.button(`meet:${w.personId}`, () => goMeet(w.personId, actor), 'ros-btn small rcn-go', 'Add contact');
  const going = w.mode === 'play' && w.asked;
  return `<div class="rcn-row ${going ? 'waiting' : 'needs first'}"><i class="rcn-ico fa-solid fa-phone-volume" aria-hidden="true"></i><div class="tx"><b>${going ? 'Ringing…' : 'Unknown number'}</b>${w.line ? `<span>“${esc(w.line)}”</span>` : ''}${by}</div>${act}</div>`;
}
function drawContacts(ctx, ui) {
  const actor = ctx.actor; if (!actor) return ['<p class="ros-empty">You have no character yet. Ask your GM to assign one.</p>', ''];
  const cards = of(actor), waits = pending(actor), mates = crewmates(actor);
  if (!cards.some((c) => c.id === st.sel)) st.sel = cards[0]?.id ?? null;
  const types = [...new Set(cards.flatMap((c) => c.labels))].sort((a, b) => a.localeCompare(b));
  if (st.type && !types.includes(st.type)) st.type = '';
  const list = cards.filter((c) => !st.type || c.labels.includes(st.type)), q = st.q.trim().toLowerCase(), hit = (c) => !q || [c.name, c.about, ...c.labels].join(' ').toLowerCase().includes(q);
  const card = (c) => ui.button(`pick:${c.id}`, () => { st.sel = c.id; st.fresh.delete(c.id); ui.redraw(); }, `rct-card ${c.word.toLowerCase()}${c.id === st.sel ? ' on' : ''}${st.fresh.has(c.id) ? ' fresh' : ''}${c.retired ? ' gone' : ''}`,
    `${face(c, c.word.toLowerCase())}<span class="tx"><span class="top"><b>${esc(c.name)}</b>${wordTag(c.word)}</span>${c.about ? `<span class="about">${esc(c.about)}</span>` : ''}<span class="rct-chips">${c.labels.map((t) => chip(t)).join('')}</span></span>`,
    `aria-pressed="${c.id === st.sel}" data-find="${find(c.name, c.about, c.labels)}"${hit(c) ? '' : ' hidden'}`);
  const tools = cards.length ? `<div class="rct-tools"><input type="search" class="rct-search" placeholder="Search by name or label" aria-label="Search your contacts" value="${esc(st.q)}" data-on="input" ${ui.field('q', (v, el) => { st.q = v; sift(el, v); })}>
    ${types.length ? `<select aria-label="Show a kind of contact" ${ui.field('type', (v) => { st.type = v; ui.redraw(); })}><option value="">Everyone</option>${types.map((t) => `<option value="${esc(t)}"${t === st.type ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select>` : ''}</div>` : '';
  const crew = mates.length ? `<section><h2 class="ros-hd cyan">Your crew</h2><div class="rct-crew">${mates.map((m) => `<div class="rct-mate"><span class="dot${m.user?.active ? ' on' : ''}" title="${m.user?.active ? 'Online' : 'Offline'}"></span><b>${esc(first(m.actor.name))}</b><span>${esc(role(m.actor))}</span></div>`).join('')}</div></section>` : '';
  const main = `${waits.map((w) => waitRow(w, actor, ui)).join('')}${tools}${crew}
    <section><h2 class="ros-hd">Your contacts · <span data-count>${list.filter(hit).length}</span></h2>
    ${cards.length ? `<div class="rct-grid">${list.map(card).join('')}</div><p class="ros-empty" data-none${list.some(hit) ? ' hidden' : ''}>Nobody matches that.</p>` : '<p class="ros-empty">Nobody yet. When somebody gets in touch, their number shows up here.</p>'}</section>`;
  const sel = cards.find((c) => c.id === st.sel);
  return [main, sel ? cardHtml(sel, { ui, actor, texts: talk(sel.id, actor) }) : ''];
}
/** A character as a line in the picker, the player's name behind it. */
const asPick = (c) => ({ value: c.actor.id, name: first(c.actor.name), player: c.user?.name ?? '' });
/** A window with a picker: wire it, and keep its button off until somebody is ticked. */
function needsPick(_ev, dialog) {
  const root = dialog.element ?? dialog, go = root.querySelector('button[data-action="ok"]'), show = () => { if (go) go.disabled = !picker.picked(root).length; };
  picker.wire(root); root.addEventListener('change', show); show(); return root;
}
async function passDialog(c, actor, mates) {
  const to = await ask({ window: { title: `Share contact · ${c.name}`, icon: 'fa-solid fa-address-book' }, position: { width: 440 },
    content: `<div class="ros-root ros-pad rct-form rct-fields">${picker.html({ label: 'Who gets the number', people: mates.map(asPick) })}<p class="ros-note">They see an unknown number, and that it came from you. How things stand between you and ${esc(c.name)} stays yours.</p></div>`,
    render: needsPick, ok: { label: 'Share', class: 'ros-go', callback: (_ev, b) => picker.picked(b.form) } });
  if (!to) return null;
  if (!to.length) return 'Nobody was picked.';
  const n = await pass({ personId: c.id, to, actor });
  return n ? `You shared ${c.name}'s number with ${plural(n, 'crewmate')}.` : 'Nothing was sent.';
}

/* ---- what the console's Home shows a player ---- */
const sessionNews = [], knownAtStart = new Map();
/** People this player came to know while they were here. The first look only learns how things are. */
function learnNews() {
  const before = sessionNews.length;
  for (const a of myActors()) {
    const cards = of(a), had = knownAtStart.get(a.id);
    if (had) for (const c of cards) if (!had.has(c.id)) { had.add(c.id); sessionNews.unshift({ id: `${a.id}:${c.id}`, title: `New contact: ${c.name}`, detail: c.about || c.labels.join(', '), icon: 'fa-solid fa-address-book', open: () => showContact(c.id) }); }
    if (!had) knownAtStart.set(a.id, new Set(cards.map((c) => c.id)));
  }
  if (sessionNews.length !== before) consoleApi.refresh();
  sessionNews.length = Math.min(sessionNews.length, 8);
}
function showContact(personId) { st.sel = personId; st.q = ''; st.type = ''; return consoleApi.go(CONTACTS); }
const playerTasks = () => myActors().flatMap((a) => pending(a).map((w) => (w.mode === 'play' && w.asked
  ? { id: `meet-${w.k}`, state: 'waiting', actorId: a.id, icon: 'fa-solid fa-phone-volume', title: 'Ringing…', detail: w.line ? `“${w.line}”` : 'An unknown number.', waitsOn: 'Waiting for your GM to pick up', action: 'Contacts', open: () => consoleApi.go(CONTACTS) }
  : { id: `meet-${w.k}`, state: 'needs', actorId: a.id, icon: 'fa-solid fa-phone-volume', title: 'Unknown number', detail: w.line ? `“${w.line}”` : '', action: 'Add contact', open: async () => { const said = await goMeet(w.personId, a); await consoleApi.go(CONTACTS); return said; } })));

/* ================= the GM: Cast ================= */

const gm = { sel: null, q: '', type: '', who: '', as: '' };
const since = (l) => [date(l.since), l.via ? `through ${nameOf(l.via)}` : ''].filter(Boolean).join(', ');

function waitText(w, person) {
  const to = nameOf(w.to), by = w.by === 'gm' ? '' : nameOf(w.by);
  if (w.needsOk) return [`${by} wants to share ${person.name}'s number with ${to}`, 'Waiting for your approval.'];
  if (w.mode === 'play') return w.asked ? [`${to} is calling ${person.name}`, 'You play this call.'] : [`${person.name}'s number, sent to ${to}`, 'Not answered yet. You play the first call.'];
  return [`${person.name}'s number, sent to ${to}`, by ? `${by} shared it. Not answered yet.` : 'Not answered yet.'];
}
/** The buttons for one number that was sent. */
function waitActs(w, person, ui, key) {
  const run = (how, said) => async () => { if (how === 'met') await settle(w.personId, w.to); else if (how === 'back') await forget(w.personId, w.to); else await answer(w.personId, w.to, how); return said; };
  if (w.needsOk) return [ui.button(`${key}:ok`, run('through', `${nameOf(w.to)} gets the number.`), 'ros-btn small rcn-go', 'Approve'), ui.button(`${key}:play`, run('play', 'You play it when they call.'), 'ros-btn small', 'Approve, I play the call'), ui.button(`${key}:no`, run('no', 'It goes no further.'), 'ros-mini bad', 'No')].join('');
  if (w.mode === 'play') return [ui.button(`${key}:met`, run('met', `${person.name} is in ${nameOf(w.to)}'s contacts now.`), `ros-btn small${w.asked ? ' rcn-go' : ''}`, "They're in touch"), ui.button(`${key}:back`, run('back', w.asked ? 'You hung up. They are not a contact.' : 'Taken back.'), 'ros-mini bad', w.asked ? 'Hang up' : 'Take it back')].join('');
  return ui.button(`${key}:back`, run('back', 'Taken back.'), 'ros-mini bad', 'Take it back');
}
function drawCast(_ctx, ui) {
  const all = cast(), chars = characters();
  if (!all.some((x) => x.id === gm.sel)) { gm.sel = all[0]?.id ?? null; gm.as = ''; }
  const types = [...new Set(all.flatMap((x) => x.person.labels.map((l) => l.t)))].sort((a, b) => a.localeCompare(b));
  if (gm.type && !types.includes(gm.type)) gm.type = '';
  if (gm.who && gm.who !== 'none' && !chars.some((c) => c.actor.id === gm.who)) gm.who = '';
  const list = all.filter((x) => (!gm.type || x.person.labels.some((l) => l.t === gm.type)) && (!gm.who || (gm.who === 'none' ? !Object.keys(x.known).length && !x.waits.length : !!x.known[gm.who])));
  const q = gm.q.trim().toLowerCase(), hit = (x) => !q || [x.person.name, x.person.about, ...x.person.labels.map((l) => l.t)].join(' ').toLowerCase().includes(q);
  const waits = all.flatMap((x) => x.waits.map((w) => ({ w, person: x.person })));
  const row = (x) => ui.button(`pick:${x.id}`, () => { gm.sel = x.id; gm.as = ''; ui.redraw(); }, `rct-line${x.id === gm.sel ? ' on' : ''}${x.person.retired ? ' gone' : ''}`,
    `${face(x.person)}<span class="tx"><b>${esc(x.person.name)}${x.person.retired ? ' <small>retired</small>' : ''}</b>${x.person.about ? `<span class="about">${esc(x.person.about)}</span>` : ''}<span class="who">${esc(summary(x.known, x.waits, nameOf))}</span></span><span class="rct-chips">${x.person.labels.map((l) => chip(l.t, l.quiet)).join('')}</span>`,
    `aria-pressed="${x.id === gm.sel}" data-find="${find(x.person.name, x.person.about, x.person.labels.map((l) => l.t))}"${hit(x) ? '' : ' hidden'}`);
  const main = `<div class="rct-tools">${ui.button('new', () => newPerson(), 'ros-btn rcn-go', 'New person…')}${ui.button('actor', () => pickActor(), 'ros-btn set', 'From an actor…')}
      <input type="search" class="rct-search" placeholder="Search by name or label" aria-label="Search the cast" value="${esc(gm.q)}" data-on="input" ${ui.field('q', (v, el) => { gm.q = v; sift(el, v); })}></div>
    <p class="ros-note rct-hint">A name is enough. You can also drag an actor from the sidebar onto this page: it is their stat block, and they keep a name of their own.</p>
    ${all.length ? `<div class="rct-tools"><select aria-label="Show a kind of person" ${ui.field('type', (v) => { gm.type = v; ui.redraw(); })}><option value="">Every label</option>${types.map((t) => `<option value="${esc(t)}"${t === gm.type ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select>
      <select aria-label="Show whose contacts" ${ui.field('who', (v) => { gm.who = v; ui.redraw(); })}><option value="">Anybody's contacts</option><option value="none"${gm.who === 'none' ? ' selected' : ''}>Nobody's contact yet</option>${chars.map((c) => `<option value="${c.actor.id}"${c.actor.id === gm.who ? ' selected' : ''}>Contacts of ${esc(c.actor.name)}${c.crew ? ` (${esc(c.crew)})` : ''}</option>`).join('')}</select></div>` : ''}
    ${waits.length ? `<section><h2 class="ros-hd yellow">Not answered yet · ${waits.length}</h2>${waits.map(({ w, person }, i) => { const [t, d] = waitText(w, person); return `<div class="rcn-row rct-way${w.needsOk || w.asked ? ' first' : ''}">${face(person)}<div class="tx"><b>${esc(t)}</b><span>${esc(d)}</span></div>${waitActs(w, person, ui, `way${i}`)}</div>`; }).join('')}</section>` : ''}
    <section><h2 class="ros-hd">The cast · <span data-count>${list.filter(hit).length}</span></h2>
    ${all.length ? `${list.map(row).join('')}<p class="ros-empty" data-none${list.some(hit) ? ' hidden' : ''}>Nobody matches that.</p>` : '<p class="ros-empty">Nobody yet. Add the first person with “New person…”.</p>'}</section>`;
  const sel = all.find((x) => x.id === gm.sel);
  return [main, sel ? (gm.as ? seeAs(sel, chars, ui) : editor(sel, chars, ui)) : ''];
}
/** The picked person exactly as one character sees them. */
function seeAs(x, chars, ui) {
  const c = preview(x.id, gm.as), who = nameOf(gm.as), known = !!x.known[gm.as], sent = x.waits.some((w) => w.to === gm.as);
  return `<div class="rct-as"><b>Preview: what ${esc(who)} sees</b>${ui.button('as:back', () => { gm.as = ''; ui.redraw(); }, 'ros-mini cyan', 'Back to editing')}</div>
    ${known ? '' : `<p class="ros-note">${sent ? `${esc(who)} has not answered yet. This is what they will see when they add the contact.` : `Only a preview: ${esc(who)} doesn't have this number. This is what they would see.`}</p>`}
    ${known || sent || x.person.retired ? '' : ui.button('as:share', () => shareDialog(x, chars, gm.as), 'ros-btn small set rct-wide', `Share contact with ${esc(who)}…`)}${c ? cardHtml(c, { texts: talk(x.id, gm.as) }) : ''}`;
}
function editor(x, chars, ui) {
  const p = x.person, id = x.id, quiet = p.labels.filter((l) => l.quiet), set = (field, said) => async (v) => { await save({ id, [field]: v }); return said ?? 'Saved.'; };
  const text = (label, field, max, ph = '') => `<label class="rct-f">${label}<input type="text" maxlength="${max}" placeholder="${esc(ph)}" value="${esc(p[field])}" ${ui.field(`f:${field}`, set(field))}></label>`;
  const labelsNow = () => p.labels.map((l) => ({ ...l }));
  const lab = (l, i) => `<span class="rct-lab${l.quiet ? ' quiet' : ''}">${esc(l.t)}${ui.button(`lab:q:${i}`, async () => { const next = labelsNow(); next[i].quiet = !l.quiet; await save({ id, labels: next }); return l.quiet ? `${l.t}: everyone who has this contact sees it.` : `${l.t} is hidden. Light it for the characters who should see it.`; }, 'lock', `<i class="fa-solid ${l.quiet ? 'fa-lock' : 'fa-lock-open'}" aria-hidden="true"></i>`, `aria-pressed="${l.quiet}" aria-label="Hide ${esc(l.t)}" title="${l.quiet ? 'Hidden: only the characters you light it for see it. Click to show it to everyone.' : 'Everyone who has this contact sees it. Click to hide it.'}"`)}${ui.button(`lab:x:${i}`, async () => { await save({ id, labels: labelsNow().filter((_, k) => k !== i) }); return `${l.t} taken off.`; }, 'x', '×', `aria-label="Take ${esc(l.t)} off"`)}</span>`;
  const knownRow = (c) => { const l = x.known[c.actor.id]; return `<div class="rct-knows"><b>${esc(first(c.actor.name))}</b><span class="when">${esc(since(l))}</span>
      <select class="rct-word ${l.word.toLowerCase()}" aria-label="How things stand with ${esc(c.actor.name)}" ${ui.field(`word:${c.actor.id}`, async (v) => { await setWord(id, c.actor.id, v); return `${first(c.actor.name)}: ${v}.`; })}>${WORDS.map((w) => `<option${w === l.word ? ' selected' : ''}>${w}</option>`).join('')}</select>
      ${ui.button(`forget:${c.actor.id}`, async () => { await forget(id, c.actor.id); return `${p.name} is out of ${first(c.actor.name)}'s contacts.`; }, 'ros-mini bad', '×', `aria-label="Take them out of ${esc(c.actor.name)}'s contacts" title="Take them out of ${esc(first(c.actor.name))}'s contacts"`)}
      ${quiet.length ? `<span class="lit"><small>Sees</small>${quiet.map((q, i) => { const on = l.sees.some((t) => t.toLowerCase() === q.t.toLowerCase()); return ui.button(`lit:${c.actor.id}:${i}`, async () => { await reveal(id, c.actor.id, q.t, !on); return on ? `${first(c.actor.name)} no longer sees ${q.t}.` : `${first(c.actor.name)} sees ${q.t} now.`; }, `ros-pill cyan${on ? ' on' : ''}`, esc(q.t), `aria-pressed="${on}" title="${on ? 'They see this label. Click to hide it.' : 'They do not see this label. Click to show it.'}"`); }).join('')}</span>` : ''}</div>`; };
  const who = chars.filter((c) => x.known[c.actor.id]);
  return `<div class="rct-top">${face(p, 'big')}<div><label class="rct-f">Name<input type="text" class="name" maxlength="${LIMIT.name}" value="${esc(p.name)}" ${ui.field('f:name', set('name'))}></label>
      <p class="ros-note">${x.linked ? `Stat block: ${esc(game.actors.get(p.actorId).name)}` : 'No stat block linked.'}</p>
      <div class="rct-acts">${x.linked ? `${ui.button('sheet', () => { game.actors.get(p.actorId)?.sheet.render(true); }, 'ros-mini', 'Open the sheet')}${ui.button('unlink', async () => { await save({ id, actorId: '', img: p.img }); return 'Unlinked. They keep the name and the picture.'; }, 'ros-mini', 'Unlink')}` : ui.button('link', () => pickActor(id), 'ros-mini', 'Link an actor…')}${ui.button('pic', () => pickPicture(id, p.img), 'ros-mini', 'Picture…')}</div></div></div>
    <label class="rct-preview">Preview their card as<select ${ui.field('as', (v) => { gm.as = v; ui.redraw(); })}><option value="">Pick a character</option>${chars.map((c) => `<option value="${c.actor.id}">${esc(first(c.actor.name))}</option>`).join('')}</select></label>
    ${text('About them, in one line', 'about', LIMIT.about)}${text('How they talk: the first thing they say', 'hello', LIMIT.hello)}${text('Where you find them', 'where', LIMIT.where)}
    <section><h2 class="ros-hd">Labels</h2><div class="rct-labs">${p.labels.map(lab).join('')}<input type="text" class="add" list="rct-label-list" maxlength="${LIMIT.label}" placeholder="Add a label…" aria-label="Add a label" ${ui.field('lab:add', async (v, el) => { const t = v.trim(); if (!t) return null; el.value = ''; await save({ id, labels: [...labelsNow(), { t, quiet: false }] }); return `${t} added.`; })}></div>
      <datalist id="rct-label-list">${labels().map((t) => `<option value="${esc(t)}"></option>`).join('')}</datalist>
      <p class="ros-note">What they are: Fixer, Bartender, Tyger Claws. A label does nothing by itself. Click the lock to hide one from players.</p></section>
    <section><h2 class="ros-hd cyan">Who has their number · ${who.length}</h2>${who.map(knownRow).join('') || '<p class="ros-empty">Nobody yet.</p>'}
      <div class="rct-acts">${p.retired ? '' : `${ui.button('intro', () => shareDialog(x, chars), 'ros-btn small set', 'Share contact with…')}${ui.button('text', () => messageDialog(id), 'ros-btn small', 'Send a message as them…')}`}</div>
      <label class="rct-tick"><input type="checkbox"${p.askFirst ? ' checked' : ''} ${ui.field('f:askFirst', async (v) => { await save({ id, askFirst: v }); return v ? 'A player who shares this contact has to wait for your approval.' : 'Players can share this contact freely.'; })}><span>Require GM approval when a player shares this contact</span></label></section>
    <section class="rct-private"><h2 class="ros-hd">Only you see this</h2><label class="rct-f">Your note: secrets, favours, debts<textarea rows="3" maxlength="${LIMIT.note}" ${ui.field('note', async (v) => { await note(id, v); return 'Note saved.'; })}>${esc(x.note)}</textarea></label></section>
    <div class="rct-acts rct-end">${ui.button('retire', async () => { await save({ id, retired: !p.retired }); return p.retired ? `${p.name} is back.` : `${p.name} is retired. Whoever has the number keeps it.`; }, 'ros-mini', p.retired ? 'Bring back' : 'Retire')}${ui.button('delete', () => deletePerson(x), 'ros-mini bad', 'Delete…')}</div>`;
}

async function newPerson() {
  const data = await ask({ window: { title: 'New person', icon: 'fa-solid fa-user-plus' }, position: { width: 400 },
    content: `<div class="ros-root ros-pad rct-form"><label class="rct-f">Name<input type="text" name="name" maxlength="${LIMIT.name}" required autofocus></label>
      <label class="rct-f">What they are (optional)<input type="text" name="label" list="rct-new-labels" maxlength="${LIMIT.label}" placeholder="Fixer, Bartender, Tyger Claws…"></label><datalist id="rct-new-labels">${labels().map((t) => `<option value="${esc(t)}"></option>`).join('')}</datalist>
      <p class="ros-note">Everything else can wait, or never come.</p></div>`,
    ok: { label: 'Add', class: 'ros-go', callback: (_ev, b) => ({ name: b.form.elements.name.value, label: b.form.elements.label.value }) } });
  if (!data) return null;
  gm.sel = await save({ name: data.name, labels: data.label.trim() ? [data.label] : [] }); gm.as = ''; gm.q = ''; gm.type = ''; gm.who = '';
  return `${data.name.trim()} is on the cast list.`;
}
/** Pick an actor by name. With an id: link that person to it. Without: put the actor on the cast list. */
async function pickActor(id = null) {
  const pcs = new Set(characters().map((c) => c.actor.id)), npcs = game.actors.filter((a) => !pcs.has(a.id)).sort((a, b) => a.name.localeCompare(b.name));
  const name = await ask({ window: { title: id ? 'Link an actor' : 'From an actor', icon: 'fa-solid fa-user-tag' }, position: { width: 400 },
    content: `<div class="ros-root ros-pad rct-form"><label class="rct-f">Their name in the Actors list<input type="text" name="actor" list="rct-actor-list" autofocus></label><datalist id="rct-actor-list">${npcs.slice(0, 2000).map((a) => `<option value="${esc(a.name)}"></option>`).join('')}</datalist>
      <p class="ros-note">${id ? 'It becomes their stat block. The name you gave them stays.' : 'It gives them a name and a picture to start with. Change either one afterwards: several people can share a stat block.'}</p></div>`,
    ok: { label: id ? 'Link' : 'Add', class: 'ros-go', callback: (_ev, b) => b.form.elements.actor.value.trim() } });
  if (!name) return null;
  const actor = npcs.find((a) => a.name === name) ?? npcs.find((a) => a.name.toLowerCase() === name.toLowerCase());
  if (!actor) return `No actor is called “${name}”.`;
  if (id) { const now = cast().find((x) => x.id === id)?.person; await save({ id, actorId: actor.id, ...(hasPic(now?.img) ? {} : { img: actor.img ?? '' }) }); return `Linked to ${actor.name}.`; }
  gm.sel = await fromActor(actor); gm.as = ''; gm.q = ''; gm.type = ''; gm.who = '';
  return `${actor.name} is on the cast list.`;
}
function pickPicture(id, current) {
  const Picker = foundry.applications.apps?.FilePicker?.implementation ?? globalThis.FilePicker;
  new Picker({ type: 'image', current: current || '', callback: (path) => save({ id, img: path }).catch((e) => ui.notifications.error(e.message)) }).browse();
}
async function deletePerson(x) {
  const n = Object.keys(x.known).length;
  const ok = await foundry.applications.api.DialogV2.confirm({ window: { title: `Delete ${x.person.name}?` }, classes: ['ros'], rejectClose: false,
    content: `<div class="ros-root ros-pad"><p>${esc(x.person.name)} is taken off the cast list${n ? ` and out of the contacts of ${plural(n, 'character')}` : ''}. Your note goes too. This can't be undone.</p><p class="ros-note">Retire keeps them for whoever has the number.</p></div>` });
  if (!ok) return null;
  await remove(x.id); return `${x.person.name} is gone.`;
}
/** A GM drops an actor on the Cast page. */
async function dropped(data) {
  if (data?.type !== 'Actor' || !data.uuid) return null;
  if (String(data.uuid).startsWith('Compendium.')) return 'Import them into the world first, then drag them here.';
  const actor = await fromUuid(data.uuid); if (!actor) return null;
  if (characters().some((c) => c.actor.id === actor.id)) return `${actor.name} is a player's character.`;
  gm.sel = await fromActor(actor); gm.as = ''; gm.q = ''; gm.type = ''; gm.who = '';
  return `${actor.name} is on the cast list.`;
}
const HOW = Object.freeze({
  invite: ['Send their number', 'An unknown number pops up on their screen. When they add the contact, they see who it is. It happens by itself.'],
  play: ['Send it, I play the first call', 'The same pop-up. When they add the contact it rings, and waits for you to pick up.'],
  quiet: ['Put it straight in their contacts', 'They already know each other. Nothing pops up.'],
});
/** GM: share somebody's number. `to`: a character who is ticked already. */
async function shareDialog(x, chars, to = '') {
  const p = x.person, hidden = p.labels.filter((l) => l.quiet), shown = p.labels.filter((l) => !l.quiet), has = chars.filter((c) => x.known[c.actor.id]);
  const people = chars.map((c) => { const known = !!x.known[c.actor.id], sent = x.waits.some((w) => w.to === c.actor.id); return { ...asPick(c), off: known || sent, on: c.actor.id === to, note: known ? 'has it' : sent ? 'sent' : '' }; });
  const crews = crewList().map((c) => ({ id: c.id, name: c.name, values: c.members.map((m) => m.character).filter(Boolean) }));
  const data = await ask({ window: { title: `Share contact · ${p.name}`, icon: 'fa-solid fa-address-book' }, position: { width: 600 },
    content: `<div class="ros-root ros-pad rct-form rct-fields">${picker.html({ label: 'Who gets the number', people, crews })}
      <div class="rct-three"><label>How<select name="how">${Object.entries(HOW).map(([k, [t]]) => `<option value="${k}">${esc(t)}</option>`).join('')}</select></label>
        <label>Who gave it to them<select name="via"><option value="">Nobody in particular</option>${has.map((c) => `<option value="${c.actor.id}">${esc(first(c.actor.name))}</option>`).join('')}</select></label>
        <label>How things stand<select name="word">${WORDS.map((w) => `<option>${w}</option>`).join('')}</select></label></div>
      <p class="ros-note" role="status" data-how></p>
      <label data-line>The message that comes with it<input type="text" name="line" maxlength="${LIMIT.hello}" value="${esc(p.hello)}" placeholder="Ivars gave me your number. Heard you have a rifle that won't hold zero."></label>
      ${hidden.length ? `<div class="rct-see"><b>What they'll see</b>${shown.length ? `<span>Always: ${esc(shown.map((l) => l.t).join(', '))}</span>` : ''}<span class="also">Also reveal:${hidden.map((l) => `<label class="rct-tick"><input type="checkbox" name="sees" value="${esc(l.t)}"><span>${esc(l.t)}</span></label>`).join('')}</span></div>` : ''}</div>`,
    render: (ev, dialog) => { const root = needsPick(ev, dialog), how = root.querySelector('[name="how"]'), show = () => { root.querySelector('[data-how]').textContent = HOW[how.value][1]; root.querySelector('[data-line]').hidden = how.value === 'quiet'; }; how.addEventListener('change', show); show(); },
    ok: { label: 'Share contact', class: 'ros-go', callback: (_ev, b) => { const f = b.form; return { to: picker.picked(f), how: f.elements.how.value, line: f.elements.line.value, via: f.elements.via.value, word: f.elements.word.value, sees: [...f.querySelectorAll('[name="sees"]:checked')].map((i) => i.value) }; } } });
  if (!data) return null;
  if (!data.to.length) return 'Nobody was picked.';
  const added = await introduce({ personId: x.id, ...data }); gm.as = '';
  if (!added.length) return 'Nothing changed: they have the number already.';
  const who = names(added.map(nameOf), 3);
  return data.how === 'quiet' ? `${p.name} is in the contacts of ${who} now.` : `Sent to ${who}.${data.how === 'play' ? ' You play the first call.' : ''}`;
}
/** GM: a line on players' screens, from someone in the cast or from nobody. What a person wrote stays with them in the player's contacts. */
async function messageDialog(personId = '') {
  const users = game.users.filter((u) => !u.isGM).map((user) => ({ user, actor: characterOf(user) })).sort((a, b) => (a.actor?.name ?? a.user.name).localeCompare(b.actor?.name ?? b.user.name)); if (!users.length) return 'There are no players in this world.';
  const cards = cast().filter((x) => !x.person.retired), whoIs = ({ user, actor }) => first(actor?.name ?? user.name);
  const data = await ask({ window: { title: 'Message a player', icon: 'fa-solid fa-comment-dots' }, position: { width: 600 },
    content: `<div class="ros-root ros-pad rct-form rct-fields"><label>Who is speaking<select name="from"><option value="">Nobody: just a message</option>${cards.map((x) => `<option value="${x.id}"${x.id === personId ? ' selected' : ''}>${esc(x.person.name)}</option>`).join('')}</select></label>
      ${picker.html({ label: 'Who gets it', people: users.map((m) => ({ value: m.user.id, name: whoIs(m), player: m.user.name, note: m.user.active ? '' : 'offline' })), crews: crewList().map((c) => ({ id: c.id, name: c.name, values: c.members.map((m) => m.userId) })) })}
      <label>What it says<textarea name="text" rows="3" maxlength="${LIMIT.hello}" placeholder="You're being watched from the rooftop."></textarea></label><p class="ros-note" role="status" data-say></p></div>`,
    render: (ev, dialog) => { const root = needsPick(ev, dialog), from = root.querySelector('[name="from"]'), text = root.querySelector('[name="text"]'), go = root.querySelector('button[data-action="ok"]');
      const show = () => { const x = cards.find((c) => c.id === from.value), to = picker.picked(root), lacks = x ? users.filter((m) => to.includes(m.user.id) && !(m.actor && x.known[m.actor.id])).map(whoIs) : []; if (go) go.disabled = !to.length || !text.value.trim();
        root.querySelector('[data-say]').textContent = !x ? 'It pops up on their screen until they close it. Players who are offline do not get it.' : `It pops up on their screen and stays with ${x.person.name} in their contacts.${lacks.length ? ` ${names(lacks, 4)} ${lacks.length === 1 ? "doesn't" : "don't"} have the number and will see "Unknown number".` : ''}`; };
      root.addEventListener('change', show); root.addEventListener('input', show); show(); },
    ok: { label: 'Send', class: 'ros-go', callback: (_ev, b) => ({ to: picker.picked(b.form), from: b.form.elements.from.value, text: b.form.elements.text.value.trim() }) } });
  if (!data) return null;
  if (!data.text || !data.to.length) return 'Nothing was sent: it needs a line and somebody to read it.';
  const picked = users.filter((m) => data.to.includes(m.user.id)), on = picked.filter((m) => m.user.active), off = picked.filter((m) => !m.user.active);
  if (data.from) await keepText(data.from, picked.map((m) => m.actor?.id).filter(Boolean), data.text);
  const got = on.length ? await sendMessage({ to: on.map((m) => m.user.id), text: data.text, person: data.from }) : [], say = (list) => names(list.map(whoIs), 4), here = on.filter((m) => got.includes(m.user.id)), missed = on.filter((m) => !got.includes(m.user.id));
  return [here.length ? `On screen for ${say(here)}.` : '', missed.length ? `No answer from ${say(missed)}: they may have to reload.` : '', off.length ? `${say(off)} ${off.length === 1 ? 'is' : 'are'} offline${data.from ? ': it waits with this person in their contacts, once they have the number.' : ' and did not get it.'}` : ''].filter(Boolean).join(' ');
}
const gmTasks = () => cast().flatMap((x) => x.waits.filter((w) => w.needsOk || (w.mode === 'play' && w.asked)).map((w) => { const [title, detail] = waitText(w, x.person), go = (how) => async () => { if (how === 'met') await settle(w.personId, w.to); else await answer(w.personId, w.to, how);
    return how === 'met' ? `${x.person.name} is in ${nameOf(w.to)}'s contacts now.` : how === 'through' ? `${nameOf(w.to)} gets the number.` : how === 'play' ? 'You play it when they call.' : 'It goes no further.'; };
  return { id: `meet-${w.k}`, state: 'needs', icon: 'fa-solid fa-phone-volume', title, detail, action: w.needsOk ? 'Approve' : "They're in touch", open: go(w.needsOk ? 'through' : 'met'),
    extra: w.needsOk ? [{ label: 'Approve, I play the call', run: go('play') }, { label: 'No', run: go('no') }] : [{ label: 'Cast', run: () => { gm.sel = x.id; gm.as = ''; return consoleApi.go(CAST); } }] }; }));

/* ================= the card: an unknown number ================= */

/** Invitations this user has been shown a card for, so each one comes up once. Kept on their own user. */
const shownCards = () => { const v = game.user.flags?.[ID]?.meetShown; return Array.isArray(v) ? v : []; };
/** The card on screen: { w, actor, mode: 'ask' | 'wait' | 'met', told }. */
let up = null;
const cardUp = () => (document.getElementById('ros-meet') ? up : (up = null));
function closeCard() { document.getElementById('ros-meet')?.remove(); up = null; }
function meetCard(w, actor) {
  closeCard();
  const el = document.createElement('section'); el.id = 'ros-meet'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Unknown number');
  const ask = () => { up.mode = 'ask'; el.className = ''; el.innerHTML = `<div class="who"><i class="fa-solid fa-phone-volume" aria-hidden="true"></i></div><div class="say"><header><b>Unknown number</b>${w.viaName ? `<small>${esc(first(w.viaName))} gave them your number</small>` : ''}</header>
    ${w.line ? `<p class="now">“${esc(w.line)}”</p>` : ''}<footer><button type="button" class="go" data-go>Add contact</button><button type="button" data-later>Not now</button><small>It waits under Needs you.</small></footer></div><button type="button" class="shut" data-later aria-label="Close">×</button>`; };
  const told = (c) => { up.mode = 'met'; el.className = 'met'; el.innerHTML = `<div class="who">${hasPic(c.img) ? `<img src="${esc(c.img)}" alt="">` : `<span>${esc(initials(c.name))}</span>`}</div><div class="say"><header><b>${esc(c.name)}</b><small>New contact</small></header>
    ${c.about ? `<p>${esc(c.about)}</p>` : ''}${c.hello ? `<p class="now">“${esc(c.hello)}”</p>` : ''}<footer>${c.labels.map((t) => `<span class="lab">${esc(t)}</span>`).join('')}${c.where ? `<small>${esc(c.where)}</small>` : ''}<button type="button" data-show>Show in Contacts</button></footer></div><button type="button" class="shut" data-later aria-label="Close">×</button>`; };
  const wait = () => { up.mode = 'wait'; el.className = ''; el.innerHTML = `<div class="who"><i class="fa-solid fa-phone-volume" aria-hidden="true"></i></div><div class="say"><header><b>Ringing…</b></header><p class="now">Waiting for your GM to pick up.</p></div><button type="button" class="shut" data-later aria-label="Close">×</button>`; };
  el.addEventListener('click', async (ev) => {
    const b = ev.target.closest('button'); if (!b) return;
    if ('later' in b.dataset) return closeCard();
    if ('show' in b.dataset) { closeCard(); return showContact(w.personId); }
    b.disabled = true;
    try { const r = await meet(w.personId, actor); if (!el.isConnected) return; if (r?.met) { st.fresh.add(w.personId); told(r.met); } else if (r?.waiting) wait(); else closeCard(); } catch (e) { console.error(`${ID} | contacts`, e); ui.notifications.error(e?.message ?? 'That did not work.'); closeCard(); }
  });
  up = { w, actor, mode: 'ask', told }; ask(); document.body.append(el);
  try { if (CONFIG.sounds?.notification) foundry.audio.AudioHelper.play({ src: CONFIG.sounds.notification, volume: 0.4, autoplay: true, loop: false }, false); } catch { /* a card without a sound is still a card */ }
}
let watching = null;
/** Something changed: a new invitation gets its card, once. One card at a time; the rest wait under Needs you. */
function watch() {
  if (game.user.isGM) return;
  clearTimeout(watching); watching = setTimeout(async () => {
    try {
      learnNews();
      // A card that is on screen follows what happened meanwhile: the GM said they are in touch, or the invitation is gone.
      const on = cardUp();
      if (on && on.mode !== 'met' && !pending(on.actor).some((x) => x.k === on.w.k)) { const c = get(on.w.personId, on.actor); if (c) { st.fresh.add(c.id); on.told(c); } else closeCard(); }
      const seen = new Set(shownCards()), fresh = myActors().flatMap((a) => pending(a).filter((w) => !seen.has(w.k) && !(w.mode === 'play' && w.asked)).map((w) => ({ w, a })));
      if (!fresh.length) return;
      await game.user.update({ [`flags.${ID}.meetShown`]: [...seen, ...fresh.map((f) => f.w.k)].slice(-60) });
      // A card that only says it is ringing makes way for a new invitation. One that asks, or shows who it was, stays.
      if (!cardUp() || up.mode === 'wait') meetCard(fresh[0].w, fresh[0].a);
    } catch (e) { console.warn(`${ID} | contacts card`, e); }
  }, 300);
}

/* ================= joining the console ================= */

export const contactApps = () => [
  { id: CONTACTS, label: 'Contacts', icon: 'fa-solid fa-address-book', order: 25, page: 'drawn', when: ({ isGM, actor }) => !isGM && !!actor, draw: drawContacts, badge: ({ actor }) => freshTalks(actor), tasks: playerTasks, news: () => sessionNews, putAway: () => { sessionNews.length = 0; } },
  { id: CAST, label: 'Cast', icon: 'fa-solid fa-masks-theater', order: 55, page: 'drawn', when: ({ isGM }) => isGM, draw: drawCast, drop: dropped, tasks: () => [...gmTasks(), ...talkTasks()] },
  threadApp(),
  { id: 'raven-os-message', label: 'Messages', rail: false, when: ({ isGM }) => isGM, actions: () => [{ id: 'hud', order: 20, icon: 'fa-solid fa-comment-dots', label: 'Message a player', run: () => messageDialog() }] },
];
export function startContacts() {
  Hooks.on('raven-os.contactsChanged', () => { consoleApi.refresh(); watch(); keepSoon(); });
  // Who a line is from, to this player: a contact with name and face, or an unknown number. Either way they can answer.
  speaksAs((personId) => { const a = characterOf(game.user); if (!a) return null; const c = get(personId, a); return { name: c?.name ?? 'Unknown number', img: c && hasPic(c.img) ? c.img : '', reply: () => openThread(personId), reading: isReading(personId) }; });
  wirePeople({ get, cast });
  wireThreads({ card: (x) => (game.user.isGM ? () => { gm.sel = x.personId; gm.as = ''; return consoleApi.go(CAST); } : x.known ? () => showContact(x.personId) : null) });
  watch(); keepSoon();
}
/** Open the console at Contacts (a player) or Cast (a GM), at one person if given. */
export function openContacts(personId = null) { if (game.user.isGM) { if (personId) { gm.sel = personId; gm.as = ''; } return consoleApi.go(CAST); } if (personId) st.sel = personId; return consoleApi.go(CONTACTS); }
