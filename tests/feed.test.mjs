import test from 'node:test';
import assert from 'node:assert/strict';
import { randomLine, GENERATED, _all } from '../scripts/feed-lines.js';
import { FEED_TAGS } from '../scripts/console-core.js';

test('made-up lines: every pattern fills in, fits the feed, and is a kind the feed knows', () => {
  assert.deepEqual([...GENERATED].sort(), [...FEED_TAGS].sort());
  let s = 7; const rand = () => ((s = (s * 16807) % 2147483647) / 2147483647), seen = new Set();
  for (let i = 0; i < 6000; i++) { const l = randomLine({ rand }); assert.ok(l.text.length <= 200 && l.text.length > 15, l.text); assert.ok(!/[{}]|undefined/.test(l.text), l.text); assert.match(l.text, /^["A-Z0-9]/, l.text); seen.add(l.text); }
  assert.ok(seen.size > 1500, `${seen.size} different lines`);
  for (const [kind, lines] of Object.entries(_all.LINES)) for (const p of lines) for (const [, slot] of p.matchAll(/\{(\w+)\}/g)) assert.ok(_all.SLOTS[slot]?.length > 1, `${kind}: ${slot}`);
});
test('made-up lines: one kind on request, another kind than the last, never the same line again', () => {
  for (const tag of GENERATED) for (let i = 0; i < 30; i++) assert.equal(randomLine({ tag }).tag, tag);
  for (let i = 0; i < 300; i++) assert.notEqual(randomLine({ taken: [{ tag: 'NCPD', text: 'x' }] }).tag, 'NCPD');
  assert.ok(randomLine({ tag: 'Biotechnica' }).text); assert.ok(randomLine({ rand: () => 0.9999999 }).text); assert.ok(randomLine({ rand: () => 0 }).text);
});
