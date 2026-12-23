/**
 * A small simulated world for the identity service. Two GMs; Kieran (IVARS; REDLINE is a dormant second character), Dylan
 * (RONIN), Scott (SESS), Alex (NEWBOKE, in no crew); a party sheet several of them own. Names only make the tests readable:
 * nothing in the module looks at them.
 */
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';
import { Server, connect, settle } from './foundry.mjs';
import { interfaceCore, CORE } from './core.mjs';
const SCRIPTS = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'scripts');
export { CORE };
export async function people({ crews = { c1: { name: 'Lucky', userIds: ['kieran', 'dylan', 'scott'], actors: {} } }, settings = {}, latency, start = true, change = () => {} } = {}) {
  const s = new Server({ load: [interfaceCore(SCRIPTS)], ns: CORE });
  const char = (name, ...owners) => ({ name, type: 'character', ownership: { default: 0, ...Object.fromEntries(owners.map((o) => [o, 3])) }, system: {}, flags: {}, items: [] });
  Object.assign(s.world, {
    users: { gm: { name: 'GM', isGM: true }, gm2: { name: 'GM Two', isGM: true }, kieran: { name: 'Kieran', isGM: false, character: 'IVARS' }, dylan: { name: 'Dylan', isGM: false, character: 'RONIN' }, scott: { name: 'Scott', isGM: false, character: 'SESS' }, alex: { name: 'Alex', isGM: false, character: 'NEWBOKE' } },
    actors: { IVARS: char('Ivars', 'kieran'), REDLINE: char('Redline', 'kieran'), RONIN: char('Ronin', 'dylan'), SESS: char('Sess', 'scott'), NEWBOKE: char('NewBoke', 'alex'), PARTY: char('Party sheet', 'kieran', 'dylan', 'scott'), MOOK: { ...char('Mook', 'kieran'), type: 'mook' } },
    settings: { [`${CORE}.crews`]: crews, ...settings },
  });
  change(s.world);
  const join = async (id) => connect(s, id, latency ? { latency } : {});
  const gm = await join('gm'); if (start) { await gm.coreReady(); await settle(s); }
  const w = { s, gm, join, settle: () => settle(s), id: (c = gm) => c.identity.identityApi,
    own: async (actor, map) => { await gm.send({ op: 'updateActors', updates: [{ _id: actor, ...Object.fromEntries(Object.entries(map).map(([u, l]) => [`ownership.${u}`, l])) }] }); await settle(s); },
    assign: async (user, actor) => { await gm.send({ op: 'user', id: user, changes: { character: actor } }); await settle(s); },
    date: async (d) => { await gm.send({ op: 'world', key: 'date', value: d }); await settle(s); },
    /** Let the authority look: housekeeping and requests. */
    tick: async (c = gm) => { const r = await c.identity.tick('test'); await settle(s); return r; },
    may: (user, actor, action = 'retail', scope = action === 'retail' ? null : 'c1', c = gm) => { const d = c.identity.decideNow({ userId: user, actorId: actor, action, scopeId: scope }); return d.ok ? d.how : d.code; },
    log: () => Object.values(s.world.journals).flatMap((j) => Object.values(j.pages)).map((p) => p.flags[CORE]?.identity).filter(Boolean).sort((a, b) => a.seq - b.seq),
    close: () => s.close() };
  /** A player asks for something and the authority answers. */
  w.ask = async (c, req, { by = gm, tick = true } = {}) => { const id = await c.identity.request(req); await settle(s); if (tick) { await w.tick(by); return structuredClone(c.identity.lastResult()?.id === id ? c.identity.lastResult() : null); } return id; };
  return w;
}
