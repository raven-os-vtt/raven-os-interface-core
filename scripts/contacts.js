/**
 * RAVEN//OS — Interface Core · contacts: the people a character knows (0.20.2)
 *
 *   game.modules.get('raven-os-interface-core').api.contacts
 *
 * The rules are in contacts-core.js. This file is where things are kept in a Foundry world, and who may write what.
 *   - The cast, who knows whom, and the GM's notes: three world settings (`people`, `links`, `castNotes`), and what people wrote to a character in a fourth (`texts`). Only a GM can write them.
 *   - What a character writes back: a flag on that character (`says`), so it needs no GM online. How far a GM is done with it: a fifth setting (`textsDone`).
 *   - What a player does: a flag on their own character (`flags.raven-os-interface-core.contacts`). A player can write
 *     that with no GM online, so going to meet someone and giving a name to a crewmate never wait for a GM.
 *     What a character came to know that way is written into `links` by a GM's browser as soon as one sees it
 *     (`keepNow`), so it stops hanging on the crewmate's record, on "ask me first" and on the person not being retired.
 * No money, items or services are kept here. A module that offers something through a person adds its own buttons to
 * their card (`actions.register`) and keeps its own records of who may ask for it.
 *
 * Privacy is what Foundry gives a character sheet: our windows show a player only what their own character knows.
 * Foundry sends world settings and every actor to every browser, so this is not secrecy against someone who reads
 * the data from the browser's console.
 */
import { cleanPeople, cleanPerson, cleanLabels, cleanLinks, cleanOwn, resolve, cardFor, labelsUsed, byStanding, introduce as addLinks, settle as settleLink, setWord as wordLink, reveal as revealLink, block, relabel, withoutPerson, keep as keepLinks, cleanTexts, addText, cleanSays, talkOf, nextStamp, unanswered, unread, autoNow, tells, cleanStamps, WORDS, TYPES, LIMIT } from './contacts-core.js';
import { list as crewList } from './crews.js';

const ID = 'raven-os-interface-core', FLAG = 'contacts', SAYS = 'says';
const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
const setting = (key) => { try { return obj(game.settings.get(ID, key)); } catch { return {}; } };
const low = (t) => String(t).toLowerCase();

let cache = null, soon = null;
/** Something that the picture is made of changed: forget it, and tell whoever shows it once the burst is over. */
function changed() { cache = null; clearTimeout(soon); soon = setTimeout(() => Hooks.callAll('raven-os.contactsChanged'), 120); }

export function registerContacts() {
  game.settings.register(ID, 'mail', { scope: 'user', config: false, type: Object, default: {}, onChange: changed });
  game.settings.register(ID, 'cast-tell', { scope: 'user', config: false, type: Boolean, default: true, onChange: changed });
  for (const key of ['people', 'links', 'castNotes', 'texts', 'textsDone']) game.settings.register(ID, key, { scope: 'world', config: false, type: Object, default: {}, onChange: changed });
  Hooks.on('updateActor', (a, c) => { if (c?.flags?.[ID] !== undefined || c?.name !== undefined || c?.img !== undefined || c?.ownership !== undefined) changed(); });
  Hooks.on('createActor', changed); Hooks.on('deleteActor', changed);
  Hooks.on('raven-os.crewsChanged', changed);
  Hooks.on('updateUser', (_u, c) => { if (c?.character !== undefined) changed(); });
}

/* ---------------- reading ---------------- */

/** Everything, put together: { people, links, own, knows, pending }. Worked out once per change. */
function picture() {
  if (cache) return cache;
  const people = cleanPeople(setting('people')), links = cleanLinks(setting('links')), own = {};
  for (const a of game.actors) { const f = a.type === 'character' ? a.flags?.[ID]?.[FLAG] : null; if (f) own[a.id] = cleanOwn(f); }
  return (cache = { people, links, own, ...resolve({ people, links, own }) });
}
/** A person as shown. A linked sheet is their stat block: the name is their own, and so is the picture once they have one. */
function shown(p) { return p.img ? p : { ...p, img: (p.actorId ? game.actors.get(p.actorId)?.img : '') ?? '' }; }

/** The characters who can know someone: every crew member's character, and every player's assigned one. [{ actor, user, crewId, crew }] */
export function characters() {
  const seen = new Map();
  for (const c of crewList()) for (const m of c.members) { const actor = game.actors.get(m.character); if (actor && !seen.has(actor.id)) seen.set(actor.id, { actor, user: game.users.get(m.userId) ?? null, crewId: c.id, crew: c.name }); }
  for (const user of game.users) if (!user.isGM && user.character && !seen.has(user.character.id)) seen.set(user.character.id, { actor: user.character, user, crewId: '', crew: '' });
  return [...seen.values()].sort((a, b) => a.crew.localeCompare(b.crew) || a.actor.name.localeCompare(b.actor.name));
}
const actorOf = (a) => (typeof a === 'string' ? game.actors.get(a) : a) ?? null;
const mayRead = (actor) => !!actor && (game.user.isGM || actor.testUserPermission(game.user, 'OWNER'));
/** The characters this user plays. */
export const myActors = () => (game.user.isGM ? [] : characters().filter((c) => c.user?.id === game.user.id).map((c) => c.actor));

/** The people one character knows, as that character knows them, friends first. Somebody else's character: nothing. */
export function of(actor) {
  const a = actorOf(actor); if (!mayRead(a)) return [];
  const p = picture();
  return Object.entries(p.knows).filter(([, known]) => known[a.id]).map(([id, known]) => cardFor(id, shown(p.people[id]), known[a.id])).sort(byStanding);
}
export const get = (personId, actor) => of(actor).find((c) => c.id === personId) ?? null;
/** Does this character know this person? Only answered for a character the user may see. */
export function knows(actor, personId) { const a = actorOf(actor); return mayRead(a) && !!picture().knows[personId]?.[a.id]; }
/* ---------------- conversations ---------------- */
const saysOf = (a) => cleanSays(a?.flags?.[ID]?.[SAYS]);
/** What a person and a character wrote to each other, oldest first: [{ t, at, w, me }], `me` for the character's lines. Only for a character this user may see. */
export function talk(personId, actor) { const a = actorOf(actor); return mayRead(a) ? talkOf(cleanTexts(setting('texts'))[personId]?.[a.id], saysOf(a)[personId]) : []; }
const lastOf = (t) => t.at(-1)?.w ?? 0, marks = () => { try { const m = obj(game.settings.get(ID, 'mail')); return { seen: cleanStamps(m.seen), away: cleanStamps(m.away) }; } catch { return { seen: {}, away: {} }; } };
/**
 * A character's conversations, the latest first: [{ personId, name, img, known, gone, talk, fresh, away }]. Somebody who is not a contact
 * is an unknown number, and stays one. `fresh`: lines this user has not looked at. `away`: taken off Home, and quiet since.
 */
export function talksOf(actor) {
  const a = actorOf(actor); if (!mayRead(a)) return [];
  const p = picture(), texts = cleanTexts(setting('texts')), says = saysOf(a), m = marks();
  return [...new Set([...Object.keys(texts).filter((id) => texts[id][a.id]?.length), ...Object.keys(says)])].filter((id) => p.people[id]).map((id) => {
    const c = get(id, a), t = talkOf(texts[id]?.[a.id], says[id]), key = `${a.id}:${id}`;
    return { personId: id, actorId: a.id, name: c?.name ?? 'Unknown number', img: c?.img ?? '', labels: c?.labels ?? [], word: c?.word ?? '', known: !!c, gone: !!p.people[id].retired, talk: t, fresh: unread(t, m.seen[key]), away: lastOf(t) <= (m.away[key] ?? -1) };
  }).filter((x) => x.talk.length).sort((x, y) => lastOf(y.talk) - lastOf(x.talk));
}
/** What this GM set for everybody who has no choice of their own: hear about it when a character writes. */
export const usualTell = () => { try { return game.settings.get(ID, 'cast-tell') !== false; } catch { return true; } };
export const setUsualTell = (on) => game.settings.set(ID, 'cast-tell', !!on);
/** GM: every conversation in the world, the latest first: [{ personId, actorId, name, img, talk, open, told }]. `open`: the character's lines nobody has answered. `told`: this GM wants to hear about it. */
export function allTalks() {
  if (!game.user.isGM) return [];
  const p = picture(), texts = cleanTexts(setting('texts')), done = obj(setting('textsDone')), away = marks().away, out = [];
  for (const { actor } of characters()) { const says = saysOf(actor);
    for (const id of new Set([...Object.keys(texts).filter((x) => texts[x][actor.id]?.length), ...Object.keys(says)])) { const person = p.people[id]; if (!person) continue;
      const t = talkOf(texts[id]?.[actor.id], says[id]); if (t.length) out.push({ personId: id, actorId: actor.id, name: person.name, img: shown(person).img, labels: person.labels.map((l) => l.t), word: '', known: true, gone: person.retired, talk: t, open: unanswered(t, Number(obj(done[id])[actor.id]) || 0), told: tells(person, usualTell()), away: lastOf(t) <= (away[`${actor.id}:${id}`] ?? -1) }); } }
  return out.sort((x, y) => lastOf(y.talk) - lastOf(x.talk));
}
/** This user looked at a conversation (`seen`), or took it off Home until something new is said (`away`). */
export async function markTalks(kind, list) { const m = marks(); for (const x of list) m[kind][`${x.actorId}:${x.personId}`] = lastOf(x.talk); await game.settings.set(ID, 'mail', m); }
/** Deck: how far this user has read, by conversation (`actorId:personId`), and setting that for some of them: { key: stamp }. */
export const seenStamps = () => marks().seen;
export async function setSeen(stamps) { const m = marks(); Object.assign(m.seen, stamps); await game.settings.set(ID, 'mail', m); }
/** A character writes to somebody whose number they have, or who wrote to them first. It needs no GM online. */
export async function say(personId, actor, t) {
  const a = actorOf(actor); if (!a || game.user.isGM || !a.testUserPermission(game.user, 'OWNER')) throw new Error('You can only write as your own character.');
  const person = picture().people[personId], before = talk(personId, a); if (!person || person.retired) throw new Error('That number is out of service.');
  if (!knows(a, personId) && !before.some((m) => !m.me)) throw new Error('You do not have that number.');
  if (!String(t ?? '').trim()) return false;
  const w = nextStamp(before, now()), back = person.auto && autoNow(before, now()) ? [{ t: person.auto, at: today(), w: w + 1, auto: true }] : [];
  const next = cleanSays({ [personId]: [...(saysOf(a)[personId] ?? []), { t, at: today(), w }, ...back] })[personId] ?? [];
  await a.update({ [`flags.${ID}.${SAYS}.${personId}`]: next }, { render: false }); cache = null; return true;
}
/** GM: what a character wrote to this person wants no answer. */
export async function noAnswer(personId, actorId) { gm(); return inTurn(() => { const d = obj(setting('textsDone')); return write('textsDone', { ...d, [personId]: { ...obj(d[personId]), [actorId]: lastOf(talk(personId, actorId)) } }); }); }
/** People who want to meet this character: [{ personId, k, line, via, viaName, mode, asked, at }]. Who it is stays unsaid until they go. */
export function pending(actor) {
  const a = actorOf(actor); if (!mayRead(a)) return [];
  return picture().pending.filter((x) => x.to === a.id && !x.needsOk).map((x) => ({ personId: x.personId, k: x.k, line: x.line, via: x.via, viaName: x.via ? game.actors.get(x.via)?.name ?? '' : '', mode: x.mode, call: x.call, asked: x.asked, at: x.at }));
}
/** Somebody who calls this character, and is not played by the GM: who it is, for the moment the character picks up. Nothing for anybody else. */
export function caller(personId, actor) {
  const a = actorOf(actor), p = picture(), person = p.people[personId];
  if (!mayRead(a) || !person || !p.pending.some((x) => x.personId === personId && x.to === a.id && x.call && x.mode !== 'play' && !x.needsOk)) return null;
  const l = p.links[personId]?.[a.id]; return cardFor(personId, shown(person), { word: l?.word, sees: l?.sees ?? [] });
}
/** GM: the whole cast. [{ id, person, known: { actorId: link }, waits: [pending], note }] by name. */
export function cast() {
  if (!game.user.isGM) return [];
  const p = picture(), notes = setting('castNotes');
  return Object.entries(p.people).map(([id, person]) => ({ id, person: shown(person), linked: !!(person.actorId && game.actors.get(person.actorId)), known: p.knows[id] ?? {}, waits: p.pending.filter((x) => x.personId === id), note: String(notes[id] ?? '') }))
    .sort((a, b) => a.person.name.localeCompare(b.person.name));
}
/** GM: someone as one character sees them, whether or not that character knows them yet. */
export function preview(personId, actor) {
  if (!game.user.isGM) return null;
  const p = picture(), a = actorOf(actor), person = p.people[personId]; if (!person || !a) return null;
  return cardFor(personId, shown(person), p.knows[personId]?.[a.id] ?? { word: p.links[personId]?.[a.id]?.word, sees: p.links[personId]?.[a.id]?.sees ?? [] });
}
/** Words a GM is offered for a label: the suggested ones, then every other one in use. */
export const labels = () => labelsUsed(game.user.isGM ? picture().people : {});

/* ---------------- what other modules add ---------------- */

const offers = new Map();
/** A module's buttons on a person's card: `fn({ person, actor })` gives [{ id, label, hint?, run }]. It decides for whom. Returns a way to take it off again. */
function registerActions(id, fn) { if (!id || typeof fn !== 'function') throw new Error('actions.register needs an id and a function.'); offers.set(String(id), fn); changed(); return () => { offers.delete(String(id)); changed(); }; }
export function actionsFor(person, actor) {
  return [...offers].flatMap(([id, fn]) => { try { return (fn({ person, actor }) ?? []).filter((x) => x?.label && typeof x.run === 'function').map((x) => ({ ...x, id: `${id}:${x.id ?? x.label}` })); } catch (e) { console.warn(`${ID} | contacts: ${id}`, e); return []; } });
}

const blocks = new Map();
/**
 * What a module adds on top of a player's own Contacts page (Deck only; Classic does not show it): `fn({ actor })` gives
 * [{ title, hint?, note?, items: [{ label, detail?, action?, off?, bar?, run? }] }]. An item with `run` gets a button named `action`. Returns a way to take it off again.
 */
function registerSection(id, fn) { if (!id || typeof fn !== 'function') throw new Error('sections.register needs an id and a function.'); blocks.set(String(id), fn); changed(); return () => { blocks.delete(String(id)); changed(); }; }
export function sectionsFor(actor) {
  return [...blocks].flatMap(([id, fn]) => { try { return (fn({ actor }) ?? []).filter((x) => x?.title && Array.isArray(x.items)).map((x, i) => ({ ...x, id: `${id}:${i}` })); } catch (e) { console.warn(`${ID} | contacts: ${id}`, e); return []; } });
}

/* ---------------- writing: a GM ---------------- */

const gm = () => { if (!game.user.isGM) throw new Error('Only a GM can change the cast.'); };
let line = Promise.resolve();
/** One change at a time, each starting from what the last one left. */
const inTurn = (fn) => { const run = line.then(fn, fn); line = run.catch(() => {}); return run; };
const write = async (key, value) => { await game.settings.set(ID, key, value); cache = null; };
const now = () => Date.now(), today = () => (Number.isFinite(game.time?.worldTime) ? game.time.worldTime : null);
const token = () => foundry.utils.randomID();

/** Create someone (no id) or change them. Only what is given changes. Returns the id. */
export async function save({ id = null, ...fields }) {
  gm();
  return inTurn(async () => {
    const all = cleanPeople(setting('people')), key = id ?? token(), before = all[key];
    if (id && !before) throw new Error('That person is no longer on the list.');
    if (before && (fields.retired === true || fields.askFirst === true)) await keepNow();
    const next = cleanPerson({ ...(before ?? {}), ...fields });
    if (!next) throw new Error('Give them a name.');
    // A label that is gone, or no longer kept quiet, needs no "shown to" any more.
    const gone = (before?.labels ?? []).filter((l) => l.quiet && !next.labels.some((n) => n.quiet && low(n.t) === low(l.t)));
    if (gone.length) { let links = cleanLinks(setting('links')); for (const l of gone) links = relabel(links, key, l.t); await write('links', links); }
    await write('people', { ...all, [key]: next });
    return key;
  });
}
/**
 * Someone from a sheet: it gives them a name and a picture to start with. Several people can share one stat block, so a
 * sheet that is already someone's makes a new person, unless that someone still goes by the sheet's own name.
 */
export async function fromActor(actor) {
  gm();
  const a = actorOf(actor); if (!a) throw new Error('That sheet no longer exists.');
  const had = Object.entries(cleanPeople(setting('people'))).find(([, p]) => p.actorId === a.id && low(p.name) === low(a.name.trim()));
  return had ? Promise.resolve(had[0]) : save({ name: a.name, img: a.img ?? '', actorId: a.id });
}
export async function remove(id) {
  gm();
  return inTurn(async () => {
    const all = cleanPeople(setting('people')); if (!all[id]) return;
    delete all[id]; const notes = { ...setting('castNotes') }; delete notes[id]; const texts = cleanTexts(setting('texts')); if (texts[id]) { delete texts[id]; await write('texts', texts); }
    await write('links', withoutPerson(cleanLinks(setting('links')), id)); await write('castNotes', notes); await write('people', all);
  });
}
/** Keep a line this person wrote to these characters. Showing it on a screen is console-message.js. */
export async function keepText(personId, to, t, call = false) { gm(); return inTurn(() => { const w = Math.max(now(), ...to.map((a) => nextStamp(talk(personId, a), 0))); return write('texts', addText(cleanTexts(setting('texts')), personId, to, t, today(), w, call)); }); }
export async function note(id, text) { gm(); return inTurn(() => write('castNotes', { ...setting('castNotes'), [id]: String(text ?? '').slice(0, LIMIT.note) })); }

const links = () => cleanLinks(setting('links'));
/** Write down what characters came to know by themselves. Call it inside a turn. Returns how many were written. */
async function keepNow() {
  cache = null; const r = keepLinks(links(), picture().knows);
  if (r.kept) await write('links', r.links);
  return r.kept;
}
/** One GM's browser does this for everybody, whenever something changed: the first GM who is online. */
export function keepSoon() {
  if (!game.user.isGM || game.users.activeGM?.id !== game.user.id) return;
  inTurn(keepNow).catch((e) => console.warn(`${ID} | contacts: keeping what characters know`, e));
}
/** Tokens of every introduction crewmates have made of this person to this character. */
const introsTo = (personId, actorId) => Object.values(picture().own).map((o) => o.intro[personId]?.[actorId]?.k).filter(Boolean);
/**
 * Introduce someone. `to`: character ids. `how`: 'quiet', 'invite', 'call' or 'play'. `via`: the character who gave the name
 * (optional). `sees`: quiet labels these characters are shown. Whoever already knows them is left as they are.
 * Returns the characters something changed for.
 */
export async function introduce({ personId, to = [], how = 'invite', via = '', line: said = '', sees = [], word = 'New' }) {
  gm();
  return inTurn(async () => {
    cache = null; const p = picture(); if (!p.people[personId]) throw new Error('That person is no longer on the list.');
    if (p.people[personId].retired) throw new Error('They are retired. Bring them back first.');
    const r = addLinks(links(), p.knows[personId], { personId, to, how, via, line: said, sees, word, since: today(), now: now(), token });
    if (r.added.length) await write('links', r.links);
    return r.added;
  });
}
/** A meeting the GM played is over. */
export async function settle(personId, actorId) { gm(); return inTurn(() => write('links', settleLink(links(), personId, actorId, today(), now()))); }
/** A player's introduction that waited for the GM: 'through' (they get the card), 'play' (the GM plays it) or 'no'. */
export async function answer(personId, actorId, how) {
  gm();
  return inTurn(async () => {
    cache = null; const p = picture(), w = p.pending.find((x) => x.personId === personId && x.to === actorId);
    if (!w) return false;
    if (how === 'no') await write('links', block(links(), personId, actorId, introsTo(personId, actorId), now()));
    else await write('links', addLinks(links(), p.knows[personId], { personId, to: [actorId], how: how === 'play' ? 'play' : 'invite', via: w.by === 'gm' ? w.via : w.by, since: today(), now: now(), token }).links);
    return true;
  });
}
/** Take an invitation back, or make a character and a person strangers again. */
export async function forget(personId, actorId) { gm(); return inTurn(async () => { await keepNow(); cache = null; await write('links', block(links(), personId, actorId, introsTo(personId, actorId), now())); }); }
export async function setWord(personId, actorId, word) { gm(); if (!WORDS.includes(word)) throw new Error(`How things stand is one of: ${WORDS.join(', ')}.`); return inTurn(() => write('links', wordLink(links(), personId, actorId, word))); }
/** Show a quiet label to one character, or hide it again. */
export async function reveal(personId, actorId, label, on = true) { gm(); return inTurn(() => write('links', revealLink(links(), personId, actorId, label, on))); }

/* ---------------- writing: a player, on their own character ---------------- */

const mine = (actor) => { const a = actorOf(actor); if (!a || !a.isOwner) throw new Error('That is not your character.'); return a; };
/**
 * Go and meet whoever asked. Gives { met: card } when you know them now, or { waiting: true } when the GM plays the
 * meeting and has been told you are there. null when nobody was waiting.
 */
export async function meet(personId, actor) {
  const a = mine(actor); cache = null;
  const w = picture().pending.find((x) => x.personId === personId && x.to === a.id && !x.needsOk);
  if (!w) return get(personId, a) ? { met: get(personId, a) } : null;
  if (w.mode === 'play') { if (!w.asked) await a.update({ [`flags.${ID}.${FLAG}.asked.${personId}`]: w.k }); cache = null; return { waiting: true }; }
  await a.update({ [`flags.${ID}.${FLAG}.met.${personId}`]: { k: w.k, since: today() } });
  cache = null; return { met: get(personId, a) };
}
/** Give someone's name to crewmates. It only counts from a character who knows them. Returns how many names were given. */
export async function pass({ personId, to = [], actor }) {
  const a = mine(actor); cache = null;
  const p = picture(), person = p.people[personId];
  if (!person || !p.knows[personId]?.[a.id]) throw new Error('You can only share a contact you have.');
  if (person.retired) throw new Error('They are not around any more.');
  const ok = new Set(characters().map((c) => c.actor.id)), list = [...new Set(to)].filter((t) => t !== a.id && ok.has(t));
  if (!list.length) return 0;
  await a.update(Object.fromEntries(list.map((t) => [`flags.${ID}.${FLAG}.intro.${personId}.${t}`, { k: token(), at: now() }])));
  cache = null; return list.length;
}

export const contactsApi = Object.freeze({ version: 1, words: WORDS, types: TYPES, of, get, knows, pending, characters, cast, preview, labels, save, fromActor, remove, note, introduce, settle, answer, forget, setWord, reveal, meet, pass, talk, say,
  actions: Object.freeze({ register: registerActions }), sections: Object.freeze({ register: registerSection }) });
export { cleanLabels };
