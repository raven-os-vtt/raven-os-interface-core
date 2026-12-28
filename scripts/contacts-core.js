/**
 * contacts-core.js — the people your character knows: the rules, with no Foundry in them. Covered by tests/contacts.test.mjs.
 *
 * Three things are kept apart:
 *   who someone is           a person: a name, and labels such as "Bartender" or "Tyger Claws". A label is open, or kept quiet.
 *   what a character knows   a link between one character and one person: how things stand, since when, through whom, and
 *                            which quiet labels this character has been shown.
 *   what they will do        nothing here. A module that offers something through a person keeps its own records, per character.
 *
 * Two hands write. A GM writes the people and the links (world settings). A player can only write on their own character,
 * with or without a GM online: "I went to meet them" and "I gave their name to a crewmate". `resolve` puts the two together,
 * so nothing has to be copied from one place to the other, and nothing waits for a GM that isn't there.
 *
 * An invitation carries a token (`k`). Going to meet someone records that token, so whether an invitation was answered
 * never depends on two computers agreeing what time it is.
 */
import { names } from './console-core.js';

export const WORDS = Object.freeze(['New', 'Good', 'Trusted', 'Burned', 'Hostile']);
/** Cues for the table. Nothing happens by itself. */
export const WORD_NOTE = Object.freeze({ Burned: "Burned: they won't stick their neck out for you.", Hostile: 'Hostile: they may act against you.' });
/** What each word stands for and what it does, for the GM who picks one. It is the same everywhere: the word shows on that player's card, and no price or roll changes. */
export const WORD_MEANS = Object.freeze({
  New: 'They have the number and not much history yet. Where everybody starts.',
  Good: 'On good terms: they pick up, and they are glad to help.',
  Trusted: 'A proven friend: they go out on a limb for this character.',
  Burned: "Something went wrong between them. The card warns that they won't stick their neck out.",
  Hostile: 'An enemy with this number. The card warns that they may act against this character.' });
/** Words a GM is offered when labelling someone. Any other word works too; none of them does anything by itself. */
export const TYPES = Object.freeze(['Fixer', 'Tech', 'Medtech', 'Ripperdoc', 'Merchant', 'Nomad', 'Netrunner', 'Employer', 'Informant', 'Corporate Representative', 'Gang Member', 'Friend', 'Crew Member',
  'Drug Dealer', 'Gang Lieutenant', 'Corrupt Cop', 'Media', 'Bartender', 'Corporate Insider', 'Lawyer', 'Security Contractor', 'Courier']);
export const LIMIT = Object.freeze({ name: 60, about: 140, hello: 200, where: 80, label: 40, labels: 12, note: 2000 });
const STATES = ['knows', 'invited', 'play', 'no'];
/** Whether a GM hears about it when a character writes to this person: always, never, or ('') as that GM set it for everybody. */
const TELL = ['on', 'off'];
export const tells = (person, usual = true) => (person?.tell ? person.tell === 'on' : usual !== false);

const text = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
/** A line somebody says. We put the quote marks around it, so a pair that was typed around the whole line is dropped. */
const spoken = (v, max) => { const t = text(v, max + 2), m = /^["“”]([^"“”]*)["“”]$/.exec(t); return text(m ? m[1] : t, max); };
const idOk = (v) => typeof v === 'string' && /^[A-Za-z0-9]{1,32}$/.test(v);
const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
const low = (t) => String(t).toLowerCase();
const num = (v, or = 0) => (Number.isFinite(v) ? v : or);

/** Labels as stored: [{ t, quiet }]. Plain words are taken as open labels. The same word twice is kept once. */
export function cleanLabels(list) {
  const seen = new Set(), out = [];
  for (const l of Array.isArray(list) ? list : []) {
    const t = text(typeof l === 'string' ? l : l?.t, LIMIT.label);
    if (!t || seen.has(low(t)) || out.length >= LIMIT.labels) continue;
    seen.add(low(t)); out.push({ t, quiet: typeof l === 'object' && l?.quiet === true });
  }
  return out;
}
/** A person as stored, made safe to use. null when there is no name. */
export function cleanPerson(raw) {
  const name = text(raw?.name, LIMIT.name);
  if (!name) return null;
  return { name, img: String(raw.img ?? '').trim().slice(0, 300), actorId: idOk(raw.actorId) ? raw.actorId : '', about: text(raw.about, LIMIT.about), hello: spoken(raw.hello, LIMIT.hello), where: text(raw.where, LIMIT.where),
    labels: cleanLabels(raw.labels), askFirst: raw.askFirst === true, retired: raw.retired === true, auto: spoken(raw.auto, LIMIT.hello), tell: TELL.includes(raw.tell) ? raw.tell : '' };
}
export const cleanPeople = (raw) => Object.fromEntries(Object.entries(obj(raw)).filter(([id]) => idOk(id)).map(([id, p]) => [id, cleanPerson(p)]).filter(([, p]) => p));

const cleanLink = (l) => ({ state: STATES.includes(l?.state) ? l.state : '', k: idOk(l?.k) ? l.k : '', word: WORDS.includes(l?.word) ? l.word : '', since: Number.isFinite(l?.since) ? l.since : null, via: idOk(l?.via) ? l.via : '',
  line: spoken(l?.line, LIMIT.hello), sees: cleanLabels(l?.sees).map((x) => x.t), no: (Array.isArray(l?.no) ? l.no : []).filter(idOk).slice(-40), at: num(l?.at), ...(l?.call === true ? { call: true } : {}) });
/** The GM's links: { personId: { actorId: link } }. */
export const cleanLinks = (raw) => Object.fromEntries(Object.entries(obj(raw)).filter(([p]) => idOk(p)).map(([p, by]) => [p, Object.fromEntries(Object.entries(obj(by)).filter(([a]) => idOk(a)).map(([a, l]) => [a, cleanLink(l)]))]));

/** One line: what was said, the campaign time, and `w`, a stamp that keeps two people's lines in order (campaign time often stands still). */
const cleanLine = (m) => ({ t: spoken(m?.t, LIMIT.hello), at: Number.isFinite(m?.at) ? m.at : null, ...(Number.isFinite(m?.w) ? { w: m.w } : {}), ...(m?.call === true ? { call: true } : {}), ...(m?.auto === true ? { auto: true } : {}) });
/** What people wrote to characters: { personId: { actorId: [{ t, at }] } }, oldest first, the last 20 of each. `at` is campaign time. */
export const cleanTexts = (raw) => Object.fromEntries(Object.entries(obj(raw)).filter(([p]) => idOk(p)).map(([p, by]) => [p, Object.fromEntries(Object.entries(obj(by)).filter(([a]) => idOk(a)).map(([a, l]) => [a, (Array.isArray(l) ? l : []).map(cleanLine).filter((m) => m.t).slice(-20)]))]));
export function addText(texts, personId, to, t, at = null, w = null, call = false) {
  const by = { ...(texts[personId] ?? {}) }; for (const a of to) by[a] = [...(by[a] ?? []), { t, at, ...(w === null ? {} : { w }), ...(call ? { call: true } : {}) }];
  return cleanTexts({ ...texts, [personId]: by });
}

const EMPTY = Object.freeze({ met: Object.freeze({}), asked: Object.freeze({}), intro: Object.freeze({}) });
/** What one character has written about themselves: { met: { personId: { k, since } }, asked: { personId: k }, intro: { personId: { toActorId: { k, at } } } }. */
export function cleanOwn(raw) {
  const r = obj(raw), met = {}, asked = {}, intro = {};
  for (const [p, m] of Object.entries(obj(r.met))) if (idOk(p) && idOk(m?.k)) met[p] = { k: m.k, since: Number.isFinite(m.since) ? m.since : null };
  for (const [p, k] of Object.entries(obj(r.asked))) if (idOk(p) && idOk(k)) asked[p] = k;
  for (const [p, to] of Object.entries(obj(r.intro))) { if (!idOk(p)) continue; const list = Object.entries(obj(to)).filter(([a, i]) => idOk(a) && idOk(i?.k)).map(([a, i]) => [a, { k: i.k, at: num(i.at) }]); if (list.length) intro[p] = Object.fromEntries(list); }
  return { met, asked, intro };
}

/**
 * Who knows whom, and who is still on their way.
 *   knows:   { personId: { actorId: { word, sees, since, via } } }
 *   pending: [{ personId, to, by, via, line, k, at, mode: 'invite' | 'play', call, asked, needsOk }]   oldest first
 * `by` is 'gm' or the character who gave the name. `needsOk`: the GM wants to see this introduction first, so the
 * character it is for is not shown it yet. `asked`: the character has gone to a meeting the GM plays.
 */
export function resolve({ people = {}, links = {}, own = {} } = {}) {
  const knows = {}, pending = [];
  for (const [pid, person] of Object.entries(people)) {
    const L = links[pid] ?? {}, known = {}, waits = new Map();
    const rest = (a) => ({ word: L[a]?.word || 'New', sees: L[a]?.sees ?? [] });
    for (const [a, l] of Object.entries(L)) {
      const mine = own[a] ?? EMPTY;
      if (l.state === 'knows') known[a] = { ...rest(a), since: l.since, via: l.via };
      else if (l.state === 'invited' && l.k && mine.met[pid]?.k === l.k) known[a] = { ...rest(a), since: mine.met[pid].since, via: l.via };
      else if (l.state === 'invited' || l.state === 'play') waits.set(a, { personId: pid, to: a, by: 'gm', via: l.via, line: l.line || person.hello, k: l.k, at: l.at, mode: l.state === 'play' ? 'play' : 'invite', call: l.state === 'play' || l.call === true, asked: l.state === 'play' && !!l.k && mine.asked[pid] === l.k, needsOk: false });
    }
    // A crewmate gave their name. It only counts from someone who knows them, so two people can't vouch each other into knowing.
    const intros = [];
    for (const [from, o] of Object.entries(own)) for (const [to, i] of Object.entries(o.intro[pid] ?? {})) if (to !== from) intros.push({ from, to, ...i });
    intros.sort((x, y) => x.at - y.at);
    const open = (i) => !known[i.to] && !!known[i.from] && !waits.has(i.to) && !(L[i.to]?.no ?? []).includes(i.k) && !person.retired;
    for (let changed = true; changed;) {
      changed = false;
      for (const i of intros) {
        if (!open(i) || person.askFirst || (own[i.to] ?? EMPTY).met[pid]?.k !== i.k) continue;
        known[i.to] = { ...rest(i.to), since: own[i.to].met[pid].since, via: i.from }; changed = true;
      }
    }
    for (const i of intros) if (open(i)) waits.set(i.to, { personId: pid, to: i.to, by: i.from, via: i.from, line: person.hello, k: i.k, at: i.at, mode: 'invite', call: false, asked: false, needsOk: person.askFirst });
    knows[pid] = known; pending.push(...waits.values());
  }
  return { knows, pending: pending.sort((a, b) => a.at - b.at) };
}

/** The labels one character sees on someone: the open ones, and the quiet ones they have been shown. */
export const seenLabels = (person, sees = []) => { const on = new Set(sees.map(low)); return person.labels.filter((l) => !l.quiet || on.has(low(l.t))).map((l) => l.t); };
/**
 * A person as one character knows them. Nothing else may reach a player's screen: no note, no quiet label they have
 * not been shown, no linked sheet, nothing about who else knows them.
 */
export const cardFor = (id, person, link) => ({ id, name: person.name, img: person.img, about: person.about, hello: person.hello, where: person.where, labels: seenLabels(person, link?.sees),
  word: link?.word || 'New', since: link?.since ?? null, via: link?.via ?? '', retired: person.retired });

/** Best friends first, trouble last, then by name. */
export const byStanding = (a, b) => WORDS_ORDER[a.word] - WORDS_ORDER[b.word] || a.name.localeCompare(b.name);
const WORDS_ORDER = Object.freeze({ Trusted: 0, Good: 1, New: 2, Burned: 3, Hostile: 4 });

/** Every label in use, the suggested ones first. For the box a GM types a label into. */
export function labelsUsed(people) {
  const seen = new Set(TYPES.map(low)), own = [];
  for (const p of Object.values(people)) for (const l of p.labels) if (!seen.has(low(l.t))) { seen.add(low(l.t)); own.push(l.t); }
  return [...TYPES, ...own.sort((a, b) => a.localeCompare(b))];
}

/** One line for the cast list: whose contact they are, and who was sent the number and has not answered. */
export function summary(known = {}, waits = [], nameOf = (id) => id) {
  const k = Object.keys(known).map(nameOf).sort((a, b) => a.localeCompare(b)), w = waits.map((p) => nameOf(p.to)).sort((a, b) => a.localeCompare(b));
  const t = [k.length ? `Contact of ${names(k, 3)}` : w.length ? '' : "Nobody's contact yet", w.length ? `sent to ${names(w, 3)}` : ''].filter(Boolean).join(' · ');
  return t[0].toUpperCase() + t.slice(1);
}

/* ---------------- what a GM changes ---------------- */

const put = (links, pid, a, link) => ({ ...links, [pid]: { ...(links[pid] ?? {}), [a]: link } });
const blank = () => cleanLink({});

/**
 * Introduce someone to characters. `how`: 'quiet' (they simply know them), 'invite' (a card: someone wants to meet you)
 * 'call' (it rings, and runs by itself) or 'play' (it rings, and the GM plays the call). Whoever already knows them is left exactly as they are,
 * and what a character already had with them (the word, the quiet labels shown) is kept. `token()` makes a new id.
 * Returns { links, added }: the characters something changed for.
 */
export function introduce(links, known = {}, { personId, to = [], how = 'invite', via = '', line = '', sees = [], word = 'New', since = null, now = 0, token }) {
  let next = links; const added = [];
  for (const a of [...new Set(to)]) {
    if (!idOk(a) || known[a]) continue;
    const prev = links[personId]?.[a] ?? blank();
    const { call: _was, ...kept } = prev;
    next = put(next, personId, a, { ...kept, ...(how === 'call' ? { call: true } : {}), state: how === 'quiet' ? 'knows' : how === 'play' ? 'play' : 'invited', k: token(), via: via === a ? '' : via, line: spoken(line, LIMIT.hello), since: how === 'quiet' ? since : null,
      word: prev.word || (WORDS.includes(word) ? word : 'New'), sees: cleanLabels([...prev.sees, ...sees]).map((x) => x.t), at: now });
    added.push(a);
  }
  return { links: next, added };
}
/** A meeting the GM played is over: they know each other now. */
export const settle = (links, personId, actorId, since, now = 0) => put(links, personId, actorId, { ...(links[personId]?.[actorId] ?? blank()), state: 'knows', since, at: now });
export const setWord = (links, personId, actorId, word) => put(links, personId, actorId, { ...(links[personId]?.[actorId] ?? blank()), word: WORDS.includes(word) ? word : '' });
/** Show one quiet label to a character, or hide it again. */
export function reveal(links, personId, actorId, label, on) {
  const prev = links[personId]?.[actorId] ?? blank(), rest = prev.sees.filter((t) => low(t) !== low(label));
  return put(links, personId, actorId, { ...prev, sees: on ? [...rest, text(label, LIMIT.label)] : rest });
}
/**
 * This character and this person are strangers again: an invitation is taken back, an introduction is refused, or the GM
 * makes them forget. `tokens` are the introductions crewmates have made so far; those stop counting. A new one counts again.
 */
export const block = (links, personId, actorId, tokens = [], now = 0) => put(links, personId, actorId, { ...blank(), state: 'no', no: [...new Set([...(links[personId]?.[actorId]?.no ?? []), ...tokens])].slice(-40), at: now });
/**
 * Write down what characters came to know by their own doing: a card they answered, a crewmate's introduction they
 * followed. Until then it hangs on the invitation and on the crewmate's own record; afterwards it is theirs, whatever
 * happens to the crewmate, and whether or not the person is later retired or put on "ask me first".
 * `knows` is what `resolve` worked out. Returns { links, kept }: how many were written down.
 */
export function keep(links, knows = {}) {
  let next = links, kept = 0;
  for (const [pid, known] of Object.entries(knows)) for (const [a, k] of Object.entries(known)) {
    const prev = links[pid]?.[a] ?? blank();
    if (prev.state === 'knows') continue;
    next = put(next, pid, a, { ...prev, state: 'knows', since: k.since ?? null, via: k.via ?? '' }); kept++;
  }
  return { links: next, kept };
}
/** A label was renamed or removed on the person: what characters were shown follows. */
export function relabel(links, personId, from, to = '') {
  const by = links[personId]; if (!by) return links;
  return { ...links, [personId]: Object.fromEntries(Object.entries(by).map(([a, l]) => [a, { ...l, sees: cleanLabels(l.sees.map((t) => (low(t) === low(from) ? to : t))).map((x) => x.t) }])) };
}
export const withoutPerson = (links, personId) => { const next = { ...links }; delete next[personId]; return next; };

/* ---------------- two-way: a character writes back ---------------- */
/** What one character wrote, kept on that character: { personId: [{ t, at, w }] }, oldest first, the last 20 to each. */
export const cleanSays = (raw) => Object.fromEntries(Object.entries(obj(raw)).filter(([p]) => idOk(p)).map(([p, l]) => [p, (Array.isArray(l) ? l : []).map(cleanLine).filter((m) => m.t).slice(-20)]).filter(([, l]) => l.length));
/**
 * One conversation, oldest first: [{ t, at, w, me, auto?, call? }]. `me`: the character wrote it. An auto-reply (`auto`) is theirs, though it is kept
 * with the character's own lines: that character's browser writes it, so it needs no GM online. `call`: it came as a call.
 */
export const talkOf = (theirs = [], mine = []) => [...theirs.map((m) => ({ ...m, me: false })), ...mine.map((m) => ({ ...m, me: !m.auto }))].map((m, i) => ({ m, i })).sort((a, b) => (a.m.w ?? 0) - (b.m.w ?? 0) || a.i - b.i).map((x) => x.m);
/** A stamp for the next line. Never earlier than the last one, so a computer whose clock is off can't put an answer above its question. */
export const nextStamp = (talk, now) => Math.max(now, (talk.at(-1)?.w ?? 0) + 1);
/** The lines of a character that nobody has answered yet. An auto-reply is not an answer. `done`: up to where a GM said no answer is needed. */
export function unanswered(talk, done = 0) { const out = []; for (let i = talk.length - 1; i >= 0 && (talk[i].me || talk[i].auto); i--) if (talk[i].me && (talk[i].w ?? 0) > done) out.unshift(talk[i]); return out; }
/** For this long after a GM wrote as somebody, their auto-reply stays quiet: the GM is there. */
const THERE = 3600000;
/** Does the auto-reply answer the next line? Once, and then not again until the GM has written something as them and left it at that for an hour. */
export function autoNow(talk, now = Infinity) { for (let i = talk.length - 1; i >= 0; i--) { if (talk[i].auto) return false; if (!talk[i].me) return now - (talk[i].w ?? 0) > THERE; } return true; }
/** How many lines of theirs came in after `seen`. */
export const unread = (talk, seen = 0) => talk.filter((m) => !m.me && (m.w ?? 0) > seen).length;
/** Stamps by key: { key: number }. */
export const cleanStamps = (raw) => Object.fromEntries(Object.entries(obj(raw)).filter(([, v]) => Number.isFinite(v)));
