/** The settings page (0.24.0): every setting lands on one page, what is for everybody is never among a player's own, and values are checked. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { PAGES, forWhom, kindOf, onPage, pageOf, valueOf } from '../scripts/settings-core.js';
const S = (namespace, key, more = {}) => ({ namespace, key, scope: 'client', config: true, type: Boolean, ...more }), C = 'raven-os-interface-core', F = 'raven-os-fixer';
test('a setting has one place, and a world setting is always the GM\'s', () => {
  const list = [S(C, 'interface', { type: String, choices: { classic: 1, deck: 1 } }), S(C, 'red-sheets'), S(C, 'popups', { type: String, choices: { all: 1 } }), S(C, 'launcher', { type: String, scope: 'user', choices: { auto: 1 } }), S(F, 'pings'), S(F, 'liveMode', { scope: 'world' }), S('cpr-loadout-manager', 'showIcons'), S('raven-crew-hq', 'effects', { type: String, choices: { low: 1 } }), S(C, 'hidden', { config: false }), S('someone-else', 'x')];
  assert.deepEqual(list.slice(0, 8).map(pageOf), ['look', 'look', 'note', 'desk', 'note', 'gm', 'mine', 'ease']);
  const seen = PAGES.flatMap(([p]) => onPage(list, p)); assert.equal(seen.length, 8); assert.equal(new Set(seen).size, 8); assert.ok(PAGES.find(([p]) => p === 'gm')[3], 'the page for everybody is for GMs');
  assert.deepEqual([forWhom(list[0]), forWhom(list[3]), forWhom(list[5])], ['Only this computer', 'Only you, on every computer', 'Everybody in this world']);
});
test('values are what the setting takes, or it says why not', () => {
  assert.equal(valueOf(S(C, 'a'), true), true); assert.equal(valueOf(S(C, 'a', { type: Number, choices: { 1: 'x', 2: 'y' } }), '2'), 2); assert.throws(() => valueOf(S(C, 'a', { type: String, choices: { x: 1 } }), 'y'), /choices/);
  const n = S(C, 'a', { type: Number, range: { min: 1, max: 20 } }); assert.equal(valueOf(n, '5'), 5); assert.throws(() => valueOf(n, '0'), /less than 1/); assert.throws(() => valueOf(n, ''), /number/); assert.equal(kindOf(S(C, 'a', { type: Object })), null);
});
