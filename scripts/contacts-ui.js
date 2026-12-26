/**
 * contacts-ui.js — what people see of the contacts: the players' Contacts page and the GM's Cast page in the console,
 * the windows for introducing someone, and the card "Someone wants to meet you". Rules: contacts-core.js. Storage: contacts.js.
 *
 * A player's page is drawn from `of(actor)` and `pending(actor)` only, so it can show nothing their character doesn't know.
 * The GM's "See it as" draws that very same card for a character, to check what they will see.
 */
import { of, get, pending, cast, preview, labels, characters, myActors, save, fromActor, remove, note, introduce, settle, answer, forget, setWord, reveal, meet, pass, actionsFor, keepSoon } from './contacts.js';
import { WORDS, WORD_NOTE, summary, LIMIT } from './contacts-core.js';
import { clockOf, plural } from './console-core.js';
import { first } from './console-apps.js';
import { consoleApi } from './console.js';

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
function cardHtml(c, { ui = null, actor = null } = {}) {
  const acts = ui && actor ? actionsFor(c, actor) : [], mates = actor ? crewmates(actor) : [];
  const facts = [['Find them', c.where], ['Known since', date(c.since)], ['Through', c.via ? nameOf(c.via) : '']].filter(([, v]) => v);
  return `<div class="rct-top">${face(c, `big ${c.word.toLowerCase()}`)}<div>${wordTag(c.word)}<h2>${esc(c.name)}</h2>${c.about ? `<p>${esc(c.about)}</p>` : ''}</div></div>
    ${WORD_NOTE[c.word] ? `<p class="rct-cue ${c.word.toLowerCase()}">${esc(WORD_NOTE[c.word])}</p>` : ''}
    ${c.hello ? `<blockquote class="rct-say">“${esc(c.hello)}”</blockquote>` : ''}
    ${facts.length ? `<dl class="rct-facts">${facts.map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join('')}</dl>` : ''}
    <section><h2 class="ros-hd">You know them as</h2>${c.labels.length ? `<div class="rct-chips">${c.labels.map((t) => chip(t)).join('')}</div>` : '<p class="ros-empty">Someone you know.</p>'}</section>
    ${acts.length ? `<section><h2 class="ros-hd cyan">Ask them</h2>${acts.map((x) => ui.button(`ask:${x.id}`, x.run, 'ros-btn small set rct-wide', esc(x.label), x.hint ? `title="${esc(x.hint)}"` : '')).join('')}</section>` : ''}
    ${c.retired ? '<p class="ros-note">They are not around any more.</p>' : ui && actor && mates.length ? ui.button('pass', () => passDialog(c, actor, mates), 'ros-btn set rct-wide rct-end', 'Introduce to a crewmate…') : ''}`;
}
/** The other characters in this character's crews. A character in no crew has no crewmates: the crewless are not a crew of their own. */
function crewmates(actor) {
  const all = characters(), mine = new Set(all.filter((c) => c.actor.id === actor.id && c.crewId).map((c) => c.crewId));
  return all.filter((c) => c.actor.id !== actor.id && c.crewId && mine.has(c.crewId));
}
const role = (a) => { const r = String(a.system?.roleInfo?.activeRole ?? '').trim(); return r ? r[0].toUpperCase() + r.slice(1) : ''; };

async function goMeet(personId, actor) {
  const r = await meet(personId, actor);
  if (r?.met) { st.sel = personId; st.fresh.add(personId); st.q = ''; st.type = ''; return `You know ${r.met.name} now.`; }
  return r?.waiting ? 'They are expecting you. Your GM plays this one.' : 'Nobody is waiting any more.';
}
function waitRow(w, actor, ui) {
  const by = w.viaName ? `<span class="as">${esc(first(w.viaName))} gave them your name.</span>` : '';
  const act = w.mode === 'play' && w.asked ? '<span class="rct-wait">Your GM plays this meeting.</span>' : ui.button(`meet:${w.personId}`, () => goMeet(w.personId, actor), 'ros-btn small rcn-go', 'Go meet them');
  const going = w.mode === 'play' && w.asked;
  return `<div class="rcn-row ${going ? 'waiting' : 'needs first'}"><i class="rcn-ico fa-solid fa-user-secret" aria-hidden="true"></i><div class="tx"><b>${going ? 'Someone is expecting you' : 'Someone wants to meet you'}</b>${w.line ? `<span>“${esc(w.line)}”</span>` : ''}${by}</div>${act}</div>`;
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
    <section><h2 class="ros-hd">People you know · <span data-count>${list.filter(hit).length}</span></h2>
    ${cards.length ? `<div class="rct-grid">${list.map(card).join('')}</div><p class="ros-empty" data-none${list.some(hit) ? ' hidden' : ''}>Nobody matches that.</p>` : '<p class="ros-empty">Nobody yet. When someone wants to meet you, it shows up here.</p>'}</section>`;
  const sel = cards.find((c) => c.id === st.sel);
  return [main, sel ? cardHtml(sel, { ui, actor }) : ''];
}
async function passDialog(c, actor, mates) {
  const to = await ask({ window: { title: `Introduce ${c.name}`, icon: 'fa-solid fa-address-book' }, position: { width: 400 },
    content: `<div class="ros-root ros-pad rct-form"><p class="ros-note">They get a card: someone wants to meet them, and that you gave their name. What you have with ${esc(c.name)} stays yours.</p>
      ${mates.map((m) => `<label class="rct-tick"><input type="checkbox" name="to" value="${m.actor.id}"><span>${esc(m.actor.name)}</span></label>`).join('')}</div>`,
    ok: { label: 'Introduce', class: 'ros-go', callback: (_ev, b) => [...b.form.querySelectorAll('[name="to"]:checked')].map((x) => x.value) } });
  if (!to) return null;
  if (!to.length) return 'Nobody was picked.';
  const n = await pass({ personId: c.id, to, actor });
  return n ? `You gave ${c.name}'s name to ${plural(n, 'crewmate')}.` : 'Nothing was sent.';
}

/* ---- what the console's Home shows a player ---- */
const sessionNews = [], knownAtStart = new Map();
/** People this player came to know while they were here. The first look only learns how things are. */
function learnNews() {
  const before = sessionNews.length;
  for (const a of myActors()) {
    const cards = of(a), had = knownAtStart.get(a.id);
    if (had) for (const c of cards) if (!had.has(c.id)) { had.add(c.id); sessionNews.unshift({ id: `${a.id}:${c.id}`, title: `You know ${c.name} now`, detail: c.about || c.labels.join(', '), icon: 'fa-solid fa-address-book', open: () => showContact(c.id) }); }
    if (!had) knownAtStart.set(a.id, new Set(cards.map((c) => c.id)));
  }
  if (sessionNews.length !== before) consoleApi.refresh();
  sessionNews.length = Math.min(sessionNews.length, 8);
}
function showContact(personId) { st.sel = personId; st.q = ''; st.type = ''; return consoleApi.go(CONTACTS); }
const playerTasks = () => myActors().flatMap((a) => pending(a).map((w) => (w.mode === 'play' && w.asked
  ? { id: `meet-${w.k}`, state: 'waiting', actorId: a.id, icon: 'fa-solid fa-user-secret', title: 'Someone is expecting you', detail: 'Your GM plays this meeting.', waitsOn: 'Waiting for your GM', action: 'Contacts', open: () => consoleApi.go(CONTACTS) }
  : { id: `meet-${w.k}`, state: 'needs', actorId: a.id, icon: 'fa-solid fa-user-secret', title: 'Someone wants to meet you', detail: w.line ? `“${w.line}”` : '', action: 'Go meet them', open: async () => { const said = await goMeet(w.personId, a); await consoleApi.go(CONTACTS); return said; } })));

/* ================= the GM: Cast ================= */

const gm = { sel: null, q: '', type: '', who: '', as: '' };
const since = (l) => [date(l.since), l.via ? `through ${nameOf(l.via)}` : ''].filter(Boolean).join(', ');

function waitText(w, person) {
  if (w.needsOk) return [`${nameOf(w.by)} wants to introduce ${person.name} to ${nameOf(w.to)}`, 'Waiting for your word.'];
  if (w.mode === 'play') return w.asked ? [`${nameOf(w.to)} is at the door: ${person.name}`, 'You play this meeting.'] : [`${person.name} wants to meet ${nameOf(w.to)}`, 'Not opened yet. You play this one, at the table or when they go.'];
  return [`${person.name} wants to meet ${nameOf(w.to)}`, w.by === 'gm' ? 'Not opened yet.' : `${nameOf(w.by)} gave the name. Not opened yet.`];
}
/** The buttons for one meeting that is on its way. */
function waitActs(w, person, ui, key) {
  const run = (how, said) => async () => { if (how === 'met') await settle(w.personId, w.to); else if (how === 'back') await forget(w.personId, w.to); else await answer(w.personId, w.to, how); return said; };
  if (w.needsOk) return [ui.button(`${key}:ok`, run('through', `${nameOf(w.to)} gets the card.`), 'ros-btn small rcn-go', 'Let it through'), ui.button(`${key}:play`, run('play', 'You play it when they go.'), 'ros-btn small', 'Play it'), ui.button(`${key}:no`, run('no', 'It goes no further.'), 'ros-mini bad', 'No')].join('');
  if (w.mode === 'play') return [ui.button(`${key}:met`, run('met', `${nameOf(w.to)} knows ${person.name} now.`), `ros-btn small${w.asked ? ' rcn-go' : ''}`, 'They have met'), ui.button(`${key}:back`, run('back', 'Called off.'), 'ros-mini bad', w.asked ? 'Call it off' : 'Take it back')].join('');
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
    <p class="ros-note rct-hint">A name is enough. You can also drag an actor from the sidebar onto this page.</p>
    ${all.length ? `<div class="rct-tools"><select aria-label="Show a kind of person" ${ui.field('type', (v) => { gm.type = v; ui.redraw(); })}><option value="">Every label</option>${types.map((t) => `<option value="${esc(t)}"${t === gm.type ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select>
      <select aria-label="Show who someone knows" ${ui.field('who', (v) => { gm.who = v; ui.redraw(); })}><option value="">Whoever knows them</option><option value="none"${gm.who === 'none' ? ' selected' : ''}>Nobody knows them yet</option>${chars.map((c) => `<option value="${c.actor.id}"${c.actor.id === gm.who ? ' selected' : ''}>Known to ${esc(c.actor.name)}${c.crew ? ` (${esc(c.crew)})` : ''}</option>`).join('')}</select></div>` : ''}
    ${waits.length ? `<section><h2 class="ros-hd yellow">On their way · ${waits.length}</h2>${waits.map(({ w, person }, i) => { const [t, d] = waitText(w, person); return `<div class="rcn-row${w.needsOk || w.asked ? ' first' : ''}">${face(person)}<div class="tx"><b>${esc(t)}</b><span>${esc(d)}</span></div>${waitActs(w, person, ui, `way${i}`)}</div>`; }).join('')}</section>` : ''}
    <section><h2 class="ros-hd">The cast · <span data-count>${list.filter(hit).length}</span></h2>
    ${all.length ? `${list.map(row).join('')}<p class="ros-empty" data-none${list.some(hit) ? ' hidden' : ''}>Nobody matches that.</p>` : '<p class="ros-empty">Nobody yet. Add the first person with “New person…”.</p>'}</section>`;
  const sel = all.find((x) => x.id === gm.sel);
  return [main, sel ? (gm.as ? seeAs(sel, ui) : editor(sel, chars, ui)) : ''];
}
/** The picked person exactly as one character sees them. */
function seeAs(x, ui) {
  const c = preview(x.id, gm.as), known = !!x.known[gm.as];
  return `<div class="rct-as"><b>This is what ${esc(nameOf(gm.as))} sees</b>${ui.button('as:back', () => { gm.as = ''; ui.redraw(); }, 'ros-mini cyan', 'Back to editing')}</div>
    ${known ? '' : `<p class="ros-note">${esc(nameOf(gm.as))} does not know them yet. This is what they would see.</p>`}${c ? cardHtml(c) : ''}`;
}
function editor(x, chars, ui) {
  const p = x.person, id = x.id, quiet = p.labels.filter((l) => l.quiet), set = (field, said) => async (v) => { await save({ id, [field]: v }); return said ?? 'Saved.'; };
  const text = (label, field, max, ph = '') => `<label class="rct-f">${label}<input type="text" maxlength="${max}" placeholder="${esc(ph)}" value="${esc(p[field])}" ${ui.field(`f:${field}`, set(field))}></label>`;
  const labelsNow = () => p.labels.map((l) => ({ ...l }));
  const lab = (l, i) => `<span class="rct-lab${l.quiet ? ' quiet' : ''}">${esc(l.t)}${ui.button(`lab:q:${i}`, async () => { const next = labelsNow(); next[i].quiet = !l.quiet; await save({ id, labels: next }); return l.quiet ? `${l.t}: everyone who knows them sees it.` : `${l.t} is kept quiet. Light it for the characters who should see it.`; }, 'lock', `<i class="fa-solid ${l.quiet ? 'fa-lock' : 'fa-lock-open'}" aria-hidden="true"></i>`, `aria-pressed="${l.quiet}" aria-label="Keep ${esc(l.t)} quiet" title="${l.quiet ? 'Kept quiet: only the characters you light it for see it. Click to open it.' : 'Open: everyone who knows them sees it. Click to keep it quiet.'}"`)}${ui.button(`lab:x:${i}`, async () => { await save({ id, labels: labelsNow().filter((_, k) => k !== i) }); return `${l.t} taken off.`; }, 'x', '×', `aria-label="Take ${esc(l.t)} off"`)}</span>`;
  const knownRow = (c) => { const l = x.known[c.actor.id]; return `<div class="rct-knows"><b>${esc(first(c.actor.name))}</b><span class="when">${esc(since(l))}</span>
      <select class="rct-word ${l.word.toLowerCase()}" aria-label="How things stand with ${esc(c.actor.name)}" ${ui.field(`word:${c.actor.id}`, async (v) => { await setWord(id, c.actor.id, v); return `${first(c.actor.name)}: ${v}.`; })}>${WORDS.map((w) => `<option${w === l.word ? ' selected' : ''}>${w}</option>`).join('')}</select>
      ${ui.button(`forget:${c.actor.id}`, async () => { await forget(id, c.actor.id); return `${first(c.actor.name)} no longer knows ${p.name}.`; }, 'ros-mini bad', '×', `aria-label="${esc(c.actor.name)} no longer knows them" title="They are strangers again"`)}
      ${quiet.length ? `<span class="lit"><small>Sees</small>${quiet.map((q, i) => { const on = l.sees.some((t) => t.toLowerCase() === q.t.toLowerCase()); return ui.button(`lit:${c.actor.id}:${i}`, async () => { await reveal(id, c.actor.id, q.t, !on); return on ? `${first(c.actor.name)} no longer sees ${q.t}.` : `${first(c.actor.name)} sees ${q.t} now.`; }, `ros-pill cyan${on ? ' on' : ''}`, esc(q.t), `aria-pressed="${on}" title="${on ? 'They see this label. Click to hide it.' : 'They do not see this label. Click to show it.'}"`); }).join('')}</span>` : ''}</div>`; };
  const who = chars.filter((c) => x.known[c.actor.id]);
  return `<div class="rct-top">${face(p, 'big')}<div><label class="rct-f">Name<input type="text" class="name" maxlength="${LIMIT.name}" value="${esc(p.name)}"${x.linked ? ' disabled' : ''} ${ui.field('f:name', set('name'))}></label>
      <p class="ros-note">${x.linked ? 'Name and picture come from their sheet.' : 'No sheet linked.'}</p>
      <div class="rct-acts">${x.linked ? `${ui.button('sheet', () => { game.actors.get(p.actorId)?.sheet.render(true); }, 'ros-mini', 'Open the sheet')}${ui.button('unlink', async () => { await save({ id, actorId: '', name: p.name, img: p.img }); return 'Unlinked. They keep the name and the picture.'; }, 'ros-mini', 'Unlink')}` : `${ui.button('link', () => pickActor(id), 'ros-mini', 'Link an actor…')}${ui.button('pic', () => pickPicture(id, p.img), 'ros-mini', 'Picture…')}`}</div></div></div>
    ${text('About them, in one line', 'about', LIMIT.about)}${text('How they talk: the first thing they say', 'hello', LIMIT.hello)}${text('Where you find them', 'where', LIMIT.where)}
    <section><h2 class="ros-hd">Labels</h2><div class="rct-labs">${p.labels.map(lab).join('')}<input type="text" class="add" list="rct-label-list" maxlength="${LIMIT.label}" placeholder="Add a label…" aria-label="Add a label" ${ui.field('lab:add', async (v, el) => { const t = v.trim(); if (!t) return null; el.value = ''; await save({ id, labels: [...labelsNow(), { t, quiet: false }] }); return `${t} added.`; })}></div>
      <datalist id="rct-label-list">${labels().map((t) => `<option value="${esc(t)}"></option>`).join('')}</datalist>
      <p class="ros-note">What they are: Fixer, Bartender, Tyger Claws. A label does nothing by itself. Click the lock to keep one quiet.</p></section>
    <section><h2 class="ros-hd cyan">Who knows them · ${who.length}</h2>${who.map(knownRow).join('') || '<p class="ros-empty">Nobody yet.</p>'}
      <div class="rct-acts">${p.retired ? '' : ui.button('intro', () => introduceDialog(x, chars), 'ros-btn small set', 'Introduce to…')}
        <select aria-label="See them as a character does" ${ui.field('as', (v) => { gm.as = v; ui.redraw(); })}><option value="">See it as…</option>${chars.map((c) => `<option value="${c.actor.id}">${esc(first(c.actor.name))}${x.known[c.actor.id] ? '' : ' (does not know them)'}</option>`).join('')}</select></div>
      <label class="rct-tick"><input type="checkbox"${p.askFirst ? ' checked' : ''} ${ui.field('f:askFirst', async (v) => { await save({ id, askFirst: v }); return v ? 'A player who introduces them has to wait for you.' : 'Players can introduce them freely.'; })}><span>Ask me first when a player introduces them</span></label></section>
    <section class="rct-private"><h2 class="ros-hd">Only you see this</h2><label class="rct-f">Your note: secrets, favours, debts<textarea rows="3" maxlength="${LIMIT.note}" ${ui.field('note', async (v) => { await note(id, v); return 'Note saved.'; })}>${esc(x.note)}</textarea></label></section>
    <div class="rct-acts rct-end">${ui.button('retire', async () => { await save({ id, retired: !p.retired }); return p.retired ? `${p.name} is back.` : `${p.name} is retired. Whoever knows them still does.`; }, 'ros-mini', p.retired ? 'Bring back' : 'Retire')}${ui.button('delete', () => deletePerson(x), 'ros-mini bad', 'Delete…')}</div>`;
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
      <p class="ros-note">Name and picture come from the sheet and follow it.</p></div>`,
    ok: { label: id ? 'Link' : 'Add', class: 'ros-go', callback: (_ev, b) => b.form.elements.actor.value.trim() } });
  if (!name) return null;
  const actor = npcs.find((a) => a.name === name) ?? npcs.find((a) => a.name.toLowerCase() === name.toLowerCase());
  if (!actor) return `No actor is called “${name}”.`;
  if (id) { await save({ id, actorId: actor.id, name: actor.name }); return `Linked to ${actor.name}.`; }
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
    content: `<div class="ros-root ros-pad"><p>${esc(x.person.name)} is taken off the cast list${n ? ` and ${plural(n, 'character')} no longer ${n === 1 ? 'knows' : 'know'} them` : ''}. Your note goes too. This can't be undone.</p><p class="ros-note">Retire keeps them for whoever knows them.</p></div>` });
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
async function introduceDialog(x, chars) {
  const p = x.person, quiet = p.labels.filter((l) => l.quiet), crews = [...new Map(chars.filter((c) => c.crewId).map((c) => [c.crewId, c.crew])).entries()];
  const tick = (c) => { const known = !!x.known[c.actor.id], way = x.waits.some((w) => w.to === c.actor.id); return `<label class="rct-tick"><input type="checkbox" name="to" value="${c.actor.id}" data-crew="${c.crewId}"${known || way ? ' disabled' : ''}><span>${esc(c.actor.name)}</span>${known ? '<small>knows them</small>' : way ? '<small>on their way</small>' : ''}</label>`; };
  const data = await ask({ window: { title: `Introduce ${p.name}`, icon: 'fa-solid fa-address-book' }, position: { width: 480 },
    content: `<div class="ros-root ros-pad rct-form"><h2 class="ros-hd">To whom</h2>
      ${crews.map(([cid, name]) => `<label class="rct-tick crew"><input type="checkbox" data-all="${cid}"><span>${esc(name)}, the whole crew</span></label>`).join('')}<div class="rct-two">${chars.map(tick).join('')}</div>
      <h2 class="ros-hd">How</h2>
      <label class="rct-tick"><input type="radio" name="how" value="quiet"><span><b>Add quietly</b> They already know each other. No card.</span></label>
      <label class="rct-tick"><input type="radio" name="how" value="invite" checked><span><b>Send an introduction</b> A card: someone wants to meet you. It happens by itself.</span></label>
      <label class="rct-tick"><input type="radio" name="how" value="play"><span><b>Play the meeting</b> The same card, and it waits for you when they go.</span></label>
      <label class="rct-f">The line on the card<input type="text" name="line" maxlength="${LIMIT.hello}" value="${esc(p.hello)}" placeholder="Ivars sent me. Heard you have a rifle that won't hold zero."></label>
      <div class="rct-two"><label class="rct-f">Through whom<select name="via"><option value="">Nobody</option>${chars.filter((c) => x.known[c.actor.id]).map((c) => `<option value="${c.actor.id}">${esc(c.actor.name)}</option>`).join('')}</select></label>
        <label class="rct-f">Things start at<select name="word">${WORDS.map((w) => `<option>${w}</option>`).join('')}</select></label></div>
      ${quiet.length ? `<h2 class="ros-hd">They know them as</h2><p class="ros-note">${esc(p.labels.filter((l) => !l.quiet).map((l) => l.t).join(', ') || 'No open labels')}, and of the quiet ones:</p>${quiet.map((l) => `<label class="rct-tick"><input type="checkbox" name="sees" value="${esc(l.t)}"><span>${esc(l.t)}</span></label>`).join('')}` : ''}</div>`,
    render: (_ev, dialog) => { const root = dialog.element ?? dialog; root.addEventListener('change', (ev) => { const all = ev.target.closest?.('[data-all]'); if (all) for (const b of root.querySelectorAll(`[name="to"][data-crew="${all.dataset.all}"]:not(:disabled)`)) b.checked = all.checked; }); },
    ok: { label: 'Introduce', class: 'ros-go', callback: (_ev, b) => { const f = b.form; return { to: [...f.querySelectorAll('[name="to"]:checked')].map((i) => i.value), how: f.elements.how.value, line: f.elements.line.value, via: f.elements.via.value, word: f.elements.word.value, sees: [...f.querySelectorAll('[name="sees"]:checked')].map((i) => i.value) }; } } });
  if (!data) return null;
  if (!data.to.length) return 'Nobody was picked.';
  const added = await introduce({ personId: x.id, ...data });
  if (!added.length) return 'Nothing changed: they already know them.';
  const who = added.length === 1 ? nameOf(added[0]) : plural(added.length, 'character');
  return data.how === 'quiet' ? `${who} ${added.length === 1 ? 'knows' : 'know'} ${p.name} now.` : data.how === 'play' ? `${who} ${added.length === 1 ? 'gets' : 'get'} the card. The meeting waits for you.` : `${who} ${added.length === 1 ? 'gets' : 'get'} the card.`;
}
const gmTasks = () => cast().flatMap((x) => x.waits.filter((w) => w.needsOk || (w.mode === 'play' && w.asked)).map((w) => { const [title, detail] = waitText(w, x.person), go = (how) => async () => { if (how === 'met') await settle(w.personId, w.to); else await answer(w.personId, w.to, how);
    return how === 'met' ? `${nameOf(w.to)} knows ${x.person.name} now.` : how === 'through' ? `${nameOf(w.to)} gets the card.` : how === 'play' ? 'You play it when they go.' : 'It goes no further.'; };
  return { id: `meet-${w.k}`, state: 'needs', icon: 'fa-solid fa-masks-theater', title, detail, action: w.needsOk ? 'Let it through' : 'They have met', open: go(w.needsOk ? 'through' : 'met'),
    extra: w.needsOk ? [{ label: 'Play it', run: go('play') }, { label: 'No', run: go('no') }] : [{ label: 'Cast', run: () => { gm.sel = x.id; gm.as = ''; return consoleApi.go(CAST); } }] }; }));

/* ================= the card: someone wants to meet you ================= */

/** Invitations this user has been shown a card for, so each one comes up once. Kept on their own user. */
const shownCards = () => { const v = game.user.flags?.[ID]?.meetShown; return Array.isArray(v) ? v : []; };
/** The card on screen: { w, actor, mode: 'ask' | 'wait' | 'met', told }. */
let up = null;
const cardUp = () => (document.getElementById('ros-meet') ? up : (up = null));
function closeCard() { document.getElementById('ros-meet')?.remove(); up = null; }
function meetCard(w, actor) {
  closeCard();
  const el = document.createElement('section'); el.id = 'ros-meet'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Someone wants to meet you');
  const ask = () => { up.mode = 'ask'; el.className = ''; el.innerHTML = `<div class="who"><i class="fa-solid fa-user-secret" aria-hidden="true"></i></div><div class="say"><header><b>Someone wants to meet you</b>${w.viaName ? `<small>${esc(first(w.viaName))} gave them your name</small>` : ''}</header>
    ${w.line ? `<p class="now">“${esc(w.line)}”</p>` : ''}<footer><button type="button" class="go" data-go>Go meet them</button><button type="button" data-later>Not now</button><small>It waits under Needs you.</small></footer></div><button type="button" class="shut" data-later aria-label="Close">×</button>`; };
  const told = (c) => { up.mode = 'met'; el.className = 'met'; el.innerHTML = `<div class="who">${hasPic(c.img) ? `<img src="${esc(c.img)}" alt="">` : `<span>${esc(initials(c.name))}</span>`}</div><div class="say"><header><b>${esc(c.name)}</b><small>New contact</small></header>
    ${c.about ? `<p>${esc(c.about)}</p>` : ''}${c.hello ? `<p class="now">“${esc(c.hello)}”</p>` : ''}<footer>${c.labels.map((t) => `<span class="lab">${esc(t)}</span>`).join('')}${c.where ? `<small>${esc(c.where)}</small>` : ''}<button type="button" data-show>Show in Contacts</button></footer></div><button type="button" class="shut" data-later aria-label="Close">×</button>`; };
  const wait = () => { up.mode = 'wait'; el.className = ''; el.innerHTML = `<div class="who"><i class="fa-solid fa-user-secret" aria-hidden="true"></i></div><div class="say"><header><b>They are expecting you</b></header><p class="now">Your GM plays this meeting.</p></div><button type="button" class="shut" data-later aria-label="Close">×</button>`; };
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
      // A card that is on screen follows what happened meanwhile: the GM said they have met, or the invitation is gone.
      const on = cardUp();
      if (on && on.mode !== 'met' && !pending(on.actor).some((x) => x.k === on.w.k)) { const c = get(on.w.personId, on.actor); if (c) { st.fresh.add(c.id); on.told(c); } else closeCard(); }
      const seen = new Set(shownCards()), fresh = myActors().flatMap((a) => pending(a).filter((w) => !seen.has(w.k) && !(w.mode === 'play' && w.asked)).map((w) => ({ w, a })));
      if (!fresh.length) return;
      await game.user.update({ [`flags.${ID}.meetShown`]: [...seen, ...fresh.map((f) => f.w.k)].slice(-60) });
      // A card that only says "they are expecting you" makes way for a new invitation. One that asks, or shows who it was, stays.
      if (!cardUp() || up.mode === 'wait') meetCard(fresh[0].w, fresh[0].a);
    } catch (e) { console.warn(`${ID} | contacts card`, e); }
  }, 300);
}

/* ================= joining the console ================= */

export const contactApps = () => [
  { id: CONTACTS, label: 'Contacts', icon: 'fa-solid fa-address-book', order: 25, page: 'drawn', when: ({ isGM, actor }) => !isGM && !!actor, draw: drawContacts, tasks: playerTasks, news: () => sessionNews, putAway: () => { sessionNews.length = 0; } },
  { id: CAST, label: 'Cast', icon: 'fa-solid fa-masks-theater', order: 55, page: 'drawn', when: ({ isGM }) => isGM, draw: drawCast, drop: dropped, tasks: gmTasks },
];
export function startContacts() {
  Hooks.on('raven-os.contactsChanged', () => { consoleApi.refresh(); watch(); keepSoon(); });
  watch(); keepSoon();
}
/** Open the console at Contacts (a player) or Cast (a GM), at one person if given. */
export function openContacts(personId = null) { if (game.user.isGM) { if (personId) { gm.sel = personId; gm.as = ''; } return consoleApi.go(CAST); } if (personId) st.sel = personId; return consoleApi.go(CONTACTS); }
