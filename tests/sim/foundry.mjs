/**
 * tests/sim/foundry.mjs — a small stand-in for a Foundry 13 server with several connected clients. The same file is used by
 * Interface Core and the Fixer; which modules a client loads is up to the test world (`load`).
 *
 * It runs the modules' REAL adapter code, once per client, each with its own `game`,
 * its own copy of the world and its own network delay. The server behaves the way our code relies on (tested on
 * Foundry 13.351, docs/FIXER_DESIGN.md section 1): one operation at a time, a second document with an id that exists is refused,
 * stamps are the server's, every client hears about every change in the same order, and a client's own request
 * answers only after everything the server did before it has arrived.
 * Time is simulated too (clock.mjs), for the server, the network and the module's own `Date.now()`.
 * It is a simulation. It proves the logic and the races we can think of, not Foundry itself.
 */
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { SimClock } from './clock.mjs';

const GLOBALS = ['game', 'foundry', 'CONST', 'Hooks', 'Actor', 'JournalEntry', 'JournalEntryPage', 'Folder', 'fromUuid', 'ui', 'document', 'console', 'setTimeout', 'clearTimeout', 'Date'];
const clone = (x) => (x === undefined ? undefined : structuredClone(x));
const plain = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const merge = (t, s) => { for (const [k, v] of Object.entries(s)) { if (plain(v) && plain(t[k])) merge(t[k], v); else t[k] = clone(v); } return t; };
function applyChanges(doc, changes) {
  for (const [path, value] of Object.entries(changes)) {
    if (path === '_id') continue;
    const keys = path.split('.'); let at = doc;
    if (keys.at(-1).startsWith('-=')) { for (const k of keys.slice(0, -1)) at = at?.[k]; if (at) delete at[keys.at(-1).slice(2)]; continue; } // Foundry's way to delete a key
    for (const k of keys.slice(0, -1)) at = (plain(at[k]) ? at[k] : (at[k] = {}));
    const last = keys.at(-1);
    if (plain(value) && plain(at[last])) merge(at[last], value); else at[last] = clone(value);
  }
}
class DocMap extends Map {
  *[Symbol.iterator]() { yield* this.values(); }
  filter(f) { return [...this.values()].filter(f); } some(f) { return [...this.values()].some(f); } find(f) { return [...this.values()].find(f); }
  map(f) { return [...this.values()].map(f); } get contents() { return [...this.values()]; }
}
let seq = 0;
const newId = () => `id${String(++seq).padStart(14, '0')}`;

export class Server {
  constructor({ skew = 5000, products = [], load = [], ns = null } = {}) {
    this.apis = {}; this.load = load; this.ns = ns; // modules each client loads: [{ id, files: { name: absolute path }, start(client, imports) }]; ns: prefix of unprefixed setting keys
    this.clock = new SimClock(); this.skew = skew; this.clients = []; this.products = products; this.log = []; this.refused = 0;
    this.world = { actors: {}, journals: {}, folders: {}, settings: {}, crew: {}, combats: [], users: {}, modules: {}, date: '2045-08-08' };
  }
  now() { return this.clock.now() + this.skew; }
  key(k) { return k.includes('.') || !this.ns ? k : `${this.ns}.${k}`; }
  /** One operation, start to finish; then everyone is told, in the same order. */
  run(user, op) {
    const events = this.#exec(user, op);
    this.log.push({ user, ...op });
    for (const c of this.clients) c._receive(events);
  }
  #exec(user, op) {
    const w = this.world, u = w.users[user], t = this.now();
    const stamp = (d, created) => { d._stats = { ...(d._stats ?? {}), ...(created ? { createdTime: t } : {}), modifiedTime: t, lastModifiedBy: user }; };
    switch (op.op) {
      case 'createJournal': case 'createFolder': {
        if (!u.isGM) throw new Error(`User ${u.name} lacks permission to create`);
        const coll = op.op === 'createJournal' ? w.journals : w.folders, id = op.data._id ?? newId();
        if (coll[id]) throw new Error(`Document with _id ${id} already exists`);
        const d = clone({ ...op.data, _id: id }); if (coll === w.journals) d.pages = {}; stamp(d, true); coll[id] = d;
        return [{ e: op.op, d: clone(d) }];
      }
      case 'createPage': {
        const j = w.journals[op.parent]; if (!j) throw new Error('No such journal');
        if (!u.isGM && j.ownership?.[user] !== 3) throw new Error('lacks permission');
        const id = op.data._id ?? newId();
        if (j.pages[id]) { this.refused++; throw new Error(`JournalEntryPage with _id ${id} already exists`); }
        const d = clone({ ...op.data, _id: id }); stamp(d, true); j.pages[id] = d;
        return [{ e: 'page', parent: op.parent, d: clone(d) }];
      }
      case 'updatePage': {
        const j = w.journals[op.parent], d = j?.pages[op.id]; if (!d) throw new Error(`JournalEntryPage ${op.id} does not exist`);
        if (!u.isGM && j.ownership?.[user] !== 3) throw new Error('lacks permission');
        applyChanges(d, op.changes); stamp(d, false);
        return [{ e: 'pageUpdate', parent: op.parent, id: op.id, changes: clone(op.changes), stats: clone(d._stats) }];
      }
      case 'deletePage': {
        const j = w.journals[op.parent]; if (!j?.pages[op.id]) throw new Error(`JournalEntryPage ${op.id} does not exist`);
        if (!u.isGM && j.ownership?.[user] !== 3) throw new Error('lacks permission');
        delete j.pages[op.id]; return [{ e: 'pageDelete', parent: op.parent, id: op.id }];
      }
      case 'updateJournal': { if (!u.isGM) throw new Error('lacks permission'); const j = w.journals[op.id]; applyChanges(j, op.changes); stamp(j, false); return [{ e: 'journalUpdate', id: op.id, changes: { ...clone(op.changes), _stats: clone(j._stats) } }]; }
      case 'updateActors': {
        for (const up of op.updates) { const a = w.actors[up._id]; if (!a) throw new Error(`Actor ${up._id} does not exist`); if (!u.isGM && a.ownership?.[user] !== 3) throw new Error('lacks permission'); }
        for (const up of op.updates) applyChanges(w.actors[up._id], up);
        return op.updates.map((up) => ({ e: 'actor', id: up._id, changes: clone(up) }));
      }
      case 'createItems': {
        const a = w.actors[op.actor]; if (!a) throw new Error('Actor does not exist');
        const made = op.items.map((i) => ({ ...clone(i), _id: newId() })); a.items.push(...clone(made));
        return [{ e: 'items', id: op.actor, items: made }];
      }
      case 'deleteItem': { const a = w.actors[op.actor]; a.items = a.items.filter((i) => i._id !== op.id); return [{ e: 'itemDelete', actor: op.actor, id: op.id }]; }
      case 'deleteActor': delete w.actors[op.id]; return [{ e: 'actorDelete', id: op.id }];
      case 'crewUse': { // Pneuma Crew Tools 2.0.7 `downtime.use`: whole days; refuses a short balance and a reserved Medtech day
        const c = w.crew[op.actor]; if (!c) throw new Error("A GM must open Downtime once to prepare this character's Journal.");
        const bal = c.events.reduce((n, e) => n + (e.kind === 'award' ? e.days : -e.days), 0);
        const reserved = c.activities.some((a) => a.kind === 'medicalDay' && a.status === 'active' && a.details?.hours) ? 1 : 0;
        if (reserved && op.days > bal - reserved) throw new Error('One downtime day is reserved for the Medtech work list. Finish that workday first.');
        if (op.days > bal) throw new Error('Not enough unspent downtime days.');
        c.events.push({ id: newId(), actorId: op.actor, kind: op.kind, days: op.days, reason: op.reason });
        return [{ e: 'crew', id: op.actor, d: clone(c) }];
      }
      case 'crewSet': w.crew[op.actor] = clone(op.data); return [{ e: 'crew', id: op.actor, d: clone(op.data) }];
      case 'setting': if (!u.isGM) throw new Error('lacks permission to change world settings'); w.settings[this.key(op.key)] = clone(op.value); return [{ e: 'setting', key: this.key(op.key), value: clone(op.value) }];
      case 'world': w[op.key] = clone(op.value); return [{ e: 'world', key: op.key, value: clone(op.value) }];
      case 'user': { // a user record: only its own user or a GM; nobody but a GM changes a role
        if (!u.isGM && (op.id !== user || 'role' in op.changes)) throw new Error('lacks permission to update another user');
        const d = w.users[op.id]; applyChanges(d, op.changes); stamp(d, false); return [{ e: 'user', id: op.id, changes: { ...clone(op.changes), _stats: clone(d._stats) } }]; }
      case 'deleteUser': if (!u.isGM) throw new Error('lacks permission'); delete w.users[op.id]; return [{ e: 'userDelete', id: op.id }];
      case 'deleteJournal': if (!u.isGM) throw new Error('lacks permission'); delete w.journals[op.id]; return [{ e: 'journalDelete', id: op.id }];
      case 'combats': w.combats = clone(op.value); return [{ e: 'combats', value: clone(op.value) }];
      default: throw new Error(`unknown op ${op.op}`);
    }
  }
  close() { for (const c of this.clients) c.close(); }
}

export class Client {
  constructor(server, userId, { latency = () => 1 } = {}) {
    this.server = server; this.userId = userId; this.latency = latency; this.inbox = []; this.busy = false; this.open = true;
    this.pausedIn = null; this.gates = []; this.hooks = []; this.notices = [];
    this.world = clone(server.world);
  }
  /** Everything this client is told arrives in order, one delay apart. */
  _receive(events, done) { this.inbox.push({ events, done }); this.#pump(); }
  async #pump() {
    if (this.busy) return; this.busy = true;
    while (this.inbox.length) {
      await this.server.clock.sleep(this.latency());
      while (this.pausedIn) await this.pausedIn.promise;
      const { events, done } = this.inbox.shift();
      for (const ev of events ?? []) { this.#apply(ev); this.#tell(ev); for (const h of this.hooks) h(ev); }
      done?.();
    }
    this.busy = false;
  }
  #apply(ev) {
    const w = this.world;
    if (ev.e === 'createJournal') w.journals[ev.d._id] = ev.d; else if (ev.e === 'createFolder') w.folders[ev.d._id] = ev.d;
    else if (ev.e === 'page') w.journals[ev.parent].pages[ev.d._id] = ev.d;
    else if (ev.e === 'pageUpdate') { const d = w.journals[ev.parent].pages[ev.id]; if (d) { applyChanges(d, ev.changes); d._stats = ev.stats; } }
    else if (ev.e === 'pageDelete') delete w.journals[ev.parent].pages[ev.id];
    else if (ev.e === 'journalUpdate') applyChanges(w.journals[ev.id], ev.changes);
    else if (ev.e === 'actor') { if (w.actors[ev.id]) applyChanges(w.actors[ev.id], ev.changes); }
    else if (ev.e === 'items') w.actors[ev.id].items.push(...ev.items);
    else if (ev.e === 'itemDelete') w.actors[ev.actor].items = w.actors[ev.actor].items.filter((i) => i._id !== ev.id);
    else if (ev.e === 'actorDelete') delete w.actors[ev.id];
    else if (ev.e === 'crew') w.crew[ev.id] = ev.d; else if (ev.e === 'setting') w.settings[ev.key] = ev.value; else if (ev.e === 'combats') w.combats = ev.value;
    else if (ev.e === 'userDelete') delete w.users[ev.id]; else if (ev.e === 'journalDelete') delete w.journals[ev.id];
    else if (ev.e === 'world') w[ev.key] = ev.value; else if (ev.e === 'user') applyChanges(w.users[ev.id], ev.changes);
  }
  /** Foundry's hooks for what just arrived, for the modules that listen. */
  #tell(ev) {
    const H = this.Hooks; if (!H) return; const g = this.game;
    if (ev.e === 'page') H.callAll('createJournalEntryPage', g.journal.get(ev.parent)?.pages.get(ev.d._id));
    else if (ev.e === 'pageUpdate') H.callAll('updateJournalEntryPage', g.journal.get(ev.parent)?.pages.get(ev.id), ev.changes);
    else if (ev.e === 'pageDelete') H.callAll('deleteJournalEntryPage', { id: ev.id, parent: g.journal.get(ev.parent) });
    else if (ev.e === 'journalDelete') H.callAll('deleteJournalEntry', { id: ev.id });
    else if (ev.e === 'user') { const c = {}; applyChanges(c, Object.fromEntries(Object.entries(ev.changes).map(([k, v]) => [k.replace('.-=', '.~'), v]))); H.callAll('updateUser', g.users.get(ev.id), c); }
    else if (ev.e === 'userDelete') H.callAll('deleteUser', { id: ev.id });
    else if (ev.e === 'actor') { const c = {}; applyChanges(c, ev.changes); H.callAll('updateActor', g.actors.get(ev.id), c); }
    else if (ev.e === 'actorDelete') H.callAll('deleteActor', { id: ev.id, type: 'character' });
    else if (ev.e === 'setting') { this.onSetting?.get(ev.key)?.(ev.value); H.callAll('updateSetting', { key: ev.key }); }
    else if (ev.e === 'world' && ev.key === 'date') H.callAll('updateWorldTime');
  }
  /** Send one operation; answers after everything that happened on the server before it has reached this client. */
  async send(op) {
    if (!this.open) return new Promise(() => {}); // a closed browser never answers
    await this.server.clock.sleep(this.latency());
    for (const g of [...this.gates]) if (g.match(op)) { this.gates.splice(this.gates.indexOf(g), 1); g.reached(); await g.promise; }
    if (!this.open) return new Promise(() => {});
    let err = null;
    try { this.server.run(this.userId, clone(op)); } catch (e) { err = e; }
    await new Promise((r) => this._receive([], r));
    if (err) throw err;
  }
  /** Hold the next matching request on this client's side (a slow or sleeping computer). */
  hold(match) {
    let release, reached; const g = { match, promise: new Promise((r) => { release = r; }), arrived: new Promise((r) => { reached = r; }) };
    g.reached = reached; this.gates.push(g); return { arrived: g.arrived, release };
  }
  /** Stop (and later resume) hearing from the server. */
  deafen() { let release; const promise = new Promise((r) => { release = r; }); this.pausedIn = { promise }; return () => { this.pausedIn = null; release(); }; }
  close() { this.open = false; }

  async load() {
    const self = this, w = () => this.world, S = this.server;
    const connected = (id) => S.clients.some((c) => c.open && c.userId === id), first = () => Object.entries(w().users).filter(([id, u]) => u.isGM && connected(id)).sort(([a, x], [b, y]) => (y.role ?? 4) - (x.role ?? 4) || (a < b ? -1 : 1))[0]?.[0];
    const user = (id) => { const u = w().users[id]; return u && { ...u, role: u.role ?? (u.isGM ? 4 : 1), id, isActiveGM: first() === id, update: (changes) => self.send({ op: 'user', id, changes }), get character() { return u.character ? actor(u.character) : null; }, get active() { return S.clients.some((c) => c.open && c.userId === id); } }; };
    const cache = new Map(); // one wrapper per document, like Foundry
    const actor = (id) => { if (!w().actors[id]) return undefined; if (!cache.has(id)) cache.set(id, wrapActor(id)); return cache.get(id); };
    const wrapActor = (id) => ({ id, documentName: 'Actor', get name() { return w().actors[id]?.name; }, get type() { return w().actors[id]?.type; }, get system() { return w().actors[id]?.system; }, get flags() { return w().actors[id]?.flags; }, get ownership() { return w().actors[id]?.ownership; },
      get items() { return (w().actors[id]?.items ?? []).map((i) => ({ ...i, id: i._id })); }, get itemTypes() { return { role: (w().actors[id]?.items ?? []).filter((i) => i.type === 'role') }; },
      get isOwner() { return !!w().users[self.userId].isGM || (w().actors[id]?.ownership?.[self.userId] ?? w().actors[id]?.ownership?.default) === 3; }, testUserPermission: (u) => u.isGM || (w().actors[id]?.ownership?.[u.id] ?? w().actors[id]?.ownership?.default) === 3,
      update: (changes) => self.send({ op: 'updateActors', updates: [{ _id: id, ...changes }] }),
      createEmbeddedDocuments: (_t, items) => self.send({ op: 'createItems', actor: id, items }) });
    const page = (jid, d) => ({ id: d._id, name: d.name, get flags() { return w().journals[jid]?.pages[d._id]?.flags ?? d.flags; }, get _stats() { return w().journals[jid]?.pages[d._id]?._stats ?? d._stats; }, text: d.text, parent: { id: jid },
      update: (changes) => self.send({ op: 'updatePage', parent: jid, id: d._id, changes }), delete: () => self.send({ op: 'deletePage', parent: jid, id: d._id }) });
    const journal = (id) => { const j = w().journals[id]; if (!j) return undefined; const pages = new DocMap(Object.values(j.pages).map((d) => [d._id, page(id, d)])); return { id, name: j.name, get flags() { return w().journals[id].flags; }, get _stats() { return w().journals[id]._stats; }, ownership: j.ownership, pages, update: (changes) => self.send({ op: 'updateJournal', id, changes }) }; };
    const coll = (names, get) => { const m = new DocMap(names().map((id) => [id, get(id)])); return m; };
    const pack = { collection: 'sim.gear', documentName: 'Item', visible: true, metadata: { packageType: 'world', label: 'Sim' }, getIndex: async () => S.products.map((p) => ({ uuid: p.uuid, name: p.name, img: '', type: p.type ?? 'gear', system: { price: { market: p.price }, sources: [{ book: 'Core' }] } })) };
    const productDoc = (p) => ({ documentName: 'Item', pack: 'sim.gear', uuid: p.uuid, name: p.name, img: '', type: p.type ?? 'gear', system: { price: { market: p.price }, sources: [{ book: 'Core' }], ...(p.amount !== undefined ? { amount: p.amount, variety: p.variety } : {}) }, toObject() { return clone({ _id: 'x', name: p.name, type: p.type ?? 'gear', system: this.system, flags: {} }); } });
    const crewApi = { calendar: { getDate: () => { if (!w().date) throw new Error('no date'); return w().date; } }, downtime: { getState: (id) => { const ids = id ? [id] : Object.keys(w().crew); const have = ids.filter((i) => w().crew[i]); return clone({ accounts: have.map((actorId) => ({ actorId })), events: have.flatMap((i) => w().crew[i].events), activities: have.flatMap((i) => w().crew[i].activities) }); },
      use: (days, kind, reason, actorId) => self.send({ op: 'crewUse', actor: actorId, days, kind, reason }) } };
    const defaults = new Map(); this.onSetting = new Map(); this.api = {};
    const listeners = new Map(); let hookId = 0;
    const Hooks = this.Hooks = { on: (h, fn) => { if (!listeners.has(h)) listeners.set(h, new Map()); listeners.get(h).set(++hookId, fn); return hookId; }, once: () => {}, off: (h, id) => listeners.get(h)?.delete(id), callAll: (h, ...a) => { for (const fn of [...(listeners.get(h)?.values() ?? [])]) fn(...a); } };
    const game = this.game = {
      get user() { return user(self.userId); }, get users() { return coll(() => Object.keys(w().users), user); },
      get actors() { return coll(() => Object.keys(w().actors), actor); }, get journal() { return coll(() => Object.keys(w().journals), journal); }, get folders() { return coll(() => Object.keys(w().folders), (id) => w().folders[id]); },
      get combats() { return w().combats; }, system: { id: 'cyberpunk-red-core' }, packs: Object.assign(new DocMap([['sim.gear', pack]])),
      ready: true,
      // world.modules: { id: false } switches a module off; a name picks a stand-in from server.apis (an older version, for instance).
      get modules() { return new Map([['pneuma-crewtools', crewApi], ...Object.keys(self.api).map((id) => [id, self.api[id]]), ...Object.entries(w().modules).filter(([, v]) => typeof v === 'string').map(([id, v]) => [id, S.apis[v]])]
        .map(([id, api]) => [id, { active: w().modules[id] !== false, api, version: 'sim' }]).concat(Object.entries(w().modules).filter(([id, v]) => v === true && !self.api[id] && id !== 'pneuma-crewtools').map(([id]) => [id, { active: true, api: {} }]))); },
      settings: { get: (m, k) => { const key = `${m}.${k}`; return clone(w().settings[key] ?? defaults.get(key)); }, set: (m, k, v) => self.send({ op: 'setting', key: `${m}.${k}`, value: v }),
        register: (m, k, d) => { defaults.set(`${m}.${k}`, d.default); if (d.onChange) self.onSetting.set(`${m}.${k}`, d.onChange); }, settings: { has: (key) => defaults.has(key) || (key === 'raven-crew-hq.crews' && w().modules['raven-crew-hq'] === true) },
        storage: { get: () => ({ getSetting: (key) => (key in w().settings ? { value: w().settings[key] } : undefined) }) } },
      i18n: { format: (k, d) => `${k.includes('increase') ? 'increased' : 'decreased'} by ${d.amount} to ${d.total}` },
    };
    const env = { game, document: { activeElement: null }, CONST: { DOCUMENT_OWNERSHIP_LEVELS: { OWNER: 3 } }, Hooks, ui: { notifications: { warn: (t) => self.notices.push(t), error: (t) => self.notices.push(t), info: (t) => self.notices.push(t) } },
      foundry: { utils: { randomID: () => newId(), escapeHTML: (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'), deepClone: clone },
        applications: { api: { ApplicationV2: class { rendered = false; render() { return this; } close() { return this; } }, HandlebarsApplicationMixin: (B) => B, DialogV2: {} } } },
      Actor: { updateDocuments: (updates) => self.send({ op: 'updateActors', updates }) },
      JournalEntry: { create: (data) => self.send({ op: 'createJournal', data }) }, Folder: { create: (data) => self.send({ op: 'createFolder', data }) },
      JournalEntryPage: { create: async (data, { parent }) => { await self.send({ op: 'createPage', parent: parent.id, data }); return journal(parent.id).pages.get(data._id); } },
      // Timers of the module are switched off: a test decides when a client reconciles, so every race is on purpose.
      setTimeout: () => 0, clearTimeout: () => {}, Date: class extends Date { constructor(...a) { super(...(a.length ? a : [S.clock.now()])); } static now() { return S.clock.now(); } },
      fromUuid: async (uuid) => { const p = S.products.find((x) => x.uuid === uuid); return p ? productDoc(p) : null; },
      console: { ...console, info: (...a) => self.notices.push(a.join(' ')), error: (...a) => self.notices.push(a.map((x) => x?.message ?? x).join(' ')), warn: (...a) => self.notices.push(a.map((x) => x?.message ?? x).join(' ')) } };
    // The real files, copied once per client with this client's globals put in front, so each client has its own module state.
    const dir = this.dir = mkdtempSync(join(tmpdir(), 'ros-sim-')); const key = `__sim_${newId()}`; globalThis[key] = env;
    writeFileSync(join(dir, 'package.json'), '{"type":"module"}');
    for (const m of S.load) for (const [name, path] of Object.entries(m.files)) { const to = join(dir, m.id, name); mkdirSync(dirname(to), { recursive: true }); writeFileSync(to, `const { ${GLOBALS.join(', ')} } = globalThis['${key}'];\n${readFileSync(path, 'utf8')}`); }
    for (const m of S.load) await m.start(this, (f) => import(pathToFileURL(join(dir, m.id, f)).href));
    rmSync(dir, { recursive: true, force: true });
    return this;
  }
}
/** Join: the client starts from the server's world as it is now. */
export async function connect(server, userId, opts) { const c = new Client(server, userId, opts); server.clients.push(c); await server.clock.hold(() => c.load()); return c; }
/** Wait until nothing is on its way to anyone. */
export async function settle(server, ms = 25) { let quiet = 0; while (quiet < ms) { const busy = server.clients.some((c) => c.open && c.inbox.length && !c.pausedIn); quiet = busy ? 0 : quiet + 5; await server.clock.sleep(5); } }
