import test from 'node:test';
import assert from 'node:assert/strict';
import { mergeStores, resolveMember, cleanCrew, sameCrew } from '../scripts/crews-core.js';

/** The part of a store HQ keeps. */
const mirrorOf = (core = {}) => Object.fromEntries(Object.entries(core).map(([id, c]) => [id, { name: c.name, userIds: [...(c.userIds ?? [])] }]));
const crew = (name, userIds, actors = {}) => ({ name, userIds, actors });
const A = crew('Unlucky 1\'s', ['u1', 'u2']);
const base = mirrorOf({ A });

test('nothing changed: nothing is written', () => {
  const m = mergeStores({ A }, mirrorOf({ A }), base);
  assert.equal(m.coreChanged, false); assert.equal(m.hqChanged, false); assert.deepEqual(m.conflicts, []);
});
test('first meeting: HQ has crews, the registry has none -> taken over with the same ids', () => {
  const m = mergeStores({}, { A: { name: 'Unlucky 1\'s', userIds: ['u1', 'u2'] } }, null);
  assert.deepEqual(Object.keys(m.core), ['A']); assert.equal(m.coreChanged, true); assert.equal(m.hqChanged, false);
});
test('HQ was off: crews created, edited and deleted in the registry all reach HQ; nothing old comes back', () => {
  const hq = { A: { name: 'Unlucky 1\'s', userIds: ['u1', 'u2'] }, B: { name: 'Old', userIds: ['u3'] } };
  const b = { ...hq };
  const core = { A: crew('Unlucky 1\'s', ['u1', 'u2', 'u4'], { u4: 'ACT4' }), C: crew('New crew', ['u5']) }; // A edited, B deleted, C created
  const m = mergeStores(core, hq, b);
  assert.deepEqual(Object.keys(m.hq).sort(), ['A', 'C']);
  assert.deepEqual(m.hq.A.userIds, ['u1', 'u2', 'u4']);
  assert.equal(m.coreChanged, false); assert.equal(m.hqChanged, true); assert.deepEqual(m.conflicts, []);
  assert.deepEqual(m.core.A.actors, { u4: 'ACT4' }); // pairings untouched
});
test('Interface Core was off: changes made in HQ reach the registry; pairings of players who stay are kept', () => {
  const core = { A: crew('Unlucky 1\'s', ['u1', 'u2'], { u1: 'ACT1', u2: 'ACT2' }), B: crew('Old', ['u3']) };
  const b = mirrorOf(core);
  const hq = { A: { name: 'Lucky now', userIds: ['u1', 'u9'] }, D: { name: 'Made in HQ', userIds: ['u7'] } }; // A edited, B deleted, D created
  const m = mergeStores(core, hq, b);
  assert.deepEqual(Object.keys(m.core).sort(), ['A', 'D']);
  assert.equal(m.core.A.name, 'Lucky now'); assert.deepEqual(m.core.A.userIds, ['u1', 'u9']);
  assert.deepEqual(m.core.A.actors, { u1: 'ACT1' }); // u2 left: pairing gone; u1 stays paired
  assert.equal(m.hqChanged, false); assert.equal(m.coreChanged, true); assert.deepEqual(m.conflicts, []);
});
test('conflicting edits: the registry wins and it is reported', () => {
  const m = mergeStores({ A: crew('Registry name', ['u1']) }, { A: { name: 'HQ name', userIds: ['u2'] } }, base);
  assert.equal(m.core.A.name, 'Registry name'); assert.equal(m.hq.A.name, 'Registry name'); assert.deepEqual(m.hq.A.userIds, ['u1']);
  assert.equal(m.conflicts.length, 1);
});
test('an edit beats a delete, both ways', () => {
  const one = mergeStores({}, { A: { name: 'Edited in HQ', userIds: ['u1'] } }, base);
  assert.equal(one.core.A.name, 'Edited in HQ'); assert.equal(one.conflicts.length, 1);
  const two = mergeStores({ A: crew('Edited here', ['u1']) }, {}, base);
  assert.equal(two.hq.A.name, 'Edited here'); assert.equal(two.conflicts.length, 1);
});
test('both deleted, or both made the same change: no conflict', () => {
  assert.deepEqual(mergeStores({}, {}, base).conflicts, []);
  const same = mergeStores({ A: crew('X', ['u1']) }, { A: { name: 'X', userIds: ['u1'] } }, base);
  assert.deepEqual(same.conflicts, []); assert.equal(same.hqChanged, false);
});
test('no shared history and different crews under one id: registry wins, reported', () => {
  const m = mergeStores({ A: crew('Mine', ['u1']) }, { A: { name: 'Theirs', userIds: ['u2'] }, Z: { name: 'Only HQ', userIds: ['u3'] } }, null);
  assert.equal(m.core.A.name, 'Mine'); assert.equal(m.core.Z.name, 'Only HQ'); assert.equal(m.conflicts.length, 1);
});
test('fields HQ stores that we do not know are kept; player order does not count as a change', () => {
  const m = mergeStores({ A: crew('Unlucky 1\'s', ['u2', 'u1']) }, { A: { name: 'Unlucky 1\'s', userIds: ['u1', 'u2'], colour: 'red' } }, base);
  assert.equal(m.hqChanged, false); assert.equal(m.hq.A.colour, 'red');
  assert.equal(sameCrew({ name: ' X ', userIds: ['a', 'b'] }, { name: 'X', userIds: ['b', 'a', 'a'] }), true);
});
test('cleanCrew drops pairings of players who are not in the crew', () => {
  assert.deepEqual(cleanCrew({ name: 'X', userIds: ['u1'], actors: { u1: 'A1', u2: 'A2' } }).actors, { u1: 'A1' });
});

/* ---------------- which character a membership means ---------------- */
const world = ({ actors = ['A1', 'A2', 'B1'], owner = { A1: 'u1', A2: 'u1', B1: 'u2' }, assigned = {}, crews = 1 } = {}) => ({
  exists: (a) => actors.includes(a), owns: (u, a) => owner[a] === u, assigned: (u) => assigned[u] ?? null,
  owned: (u) => actors.filter((a) => owner[a] === u), crewCount: () => crews,
});
test('explicit pairing wins', () => {
  assert.deepEqual(resolveMember(crew('X', ['u1'], { u1: 'A2' }), 'u1', world({ assigned: { u1: 'A1' } })), { actorId: 'A2', how: 'paired', problem: null });
});
test('a deleted paired character means nobody: it does not fall back to the assigned character', () => {
  const r = resolveMember(crew('X', ['u1'], { u1: 'GONE' }), 'u1', world({ assigned: { u1: 'A1' } }));
  assert.equal(r.actorId, null); assert.equal(r.problem, 'deleted');
});
test('a paired character the player no longer owns means nobody', () => {
  assert.equal(resolveMember(crew('X', ['u1'], { u1: 'B1' }), 'u1', world()).problem, 'not-owner');
});
test('no pairing, one crew: the assigned character', () => {
  assert.deepEqual(resolveMember(crew('X', ['u1']), 'u1', world({ assigned: { u1: 'A1' } })), { actorId: 'A1', how: 'assigned', problem: null });
});
test('no pairing, one crew, nothing assigned: the only character if there is exactly one, never "any"', () => {
  assert.deepEqual(resolveMember(crew('X', ['u2']), 'u2', world()), { actorId: 'B1', how: 'only', problem: null });
  assert.equal(resolveMember(crew('X', ['u1']), 'u1', world()).problem, 'several-characters'); // u1 owns A1 and A2
  assert.equal(resolveMember(crew('X', ['u9']), 'u9', world()).problem, 'no-character');
});
test('a player in two crews without pairings is in neither as a character (no cross-campaign access)', () => {
  const r = resolveMember(crew('X', ['u1']), 'u1', world({ assigned: { u1: 'A1' }, crews: 2 }));
  assert.equal(r.actorId, null); assert.equal(r.problem, 'several-crews');
  assert.equal(resolveMember(crew('X', ['u1'], { u1: 'A1' }), 'u1', world({ crews: 2 })).actorId, 'A1'); // paired: fine
});
test('someone who is not in the crew resolves to nobody, without a problem', () => {
  assert.deepEqual(resolveMember(crew('X', ['u1']), 'u2', world()), { actorId: null, how: null, problem: null });
});
