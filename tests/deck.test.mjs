import test from 'node:test';
import assert from 'node:assert/strict';
import { PICTURE, skyAt, scaleOf, heroOf, talksOn, fitting, cleanDock, cleanQuick, pinsOf, pinColour, shift, cleanBox, isAway, newLines, unreadStamp, PINS, COLOURS } from '../scripts/deck-core.js';

test('the skyline covers the strip at every size, and its sun stands where it is asked', () => {
  for (const w of [380, 420, 700, 1024, 1180, 1300, 1600, 1920, 2560, 3440]) for (const h of [140, 176, 240, 286]) for (const share of [.35, .45, .55, .62]) {
    const s = skyAt({ w, h, x: w * share, y: h * .45 });
    assert.ok(s.left <= 0 && s.top <= 0, `${w}x${h}: starts inside`); assert.ok(s.left + s.width >= w - 1 && s.top + s.height >= h - 1, `${w}x${h}: ends short`);
    assert.ok(Math.abs(s.left + s.width * PICTURE.sunX - w * share) <= 2, `${w}x${h} at ${share}: the sun is off`);
  }
  assert.equal(skyAt({ w: 0, h: 200, x: 0, y: 0 }), null);
});
test('nothing on Home jumps: a pixel more never changes a size by more than a pixel or two', () => {
  for (let w = 400; w < 3000; w++) assert.ok(Math.abs(scaleOf(w + 1) - scaleOf(w)) < .002);
  for (let h = 400; h < 1600; h += 7) for (let w = 380; w < 2700; w += 3) { assert.ok(Math.abs(heroOf(h + 1, w) - heroOf(h, w)) <= 1); assert.ok(Math.abs(heroOf(h, w + 1) - heroOf(h, w)) <= 1); }
  assert.equal(scaleOf(1180), 1); assert.equal(scaleOf(2560), 1.34); assert.equal(scaleOf(5000), 1.34);
  assert.equal(talksOn(700), 3); assert.equal(talksOn(860), 3); assert.equal(talksOn(1080), 5); assert.equal(talksOn(3000), 6);
});
test('the dock shows as many apps as fit, and Apps always', () => {
  assert.equal(fitting([70, 70, 70], 300, 70), 3); assert.equal(fitting([70, 70, 70], 220, 70), 2); assert.equal(fitting([70, 70], 40, 70), 0); assert.equal(fitting([], 100, 70), 0);
});
test('the dock and the quick menu keep what was saved, and nothing else', () => {
  assert.deepEqual(cleanDock(null), { order: [], off: [] }); assert.deepEqual(cleanDock({ order: ['a', 'a', 3, ''], off: ['b'] }), { order: ['a'], off: ['b'] });
  assert.deepEqual(cleanQuick({}), { pins: null, colours: {} });
  assert.deepEqual(cleanQuick({ pins: ['a', 'b', 'a'], colours: { a: '#5EF6FF', b: 'red', c: '#12' } }), { pins: ['a', 'b'], colours: { a: '#5ef6ff' } });
  assert.equal(cleanQuick({ pins: 'abcdefghijkl'.split('') }).pins.length, PINS);
});
test('the first pins are the ones from before Deck, filled up to eight; saved ones are taken as they are, an empty row too', () => {
  const there = 'abcdefghijk'.split('');
  assert.deepEqual(pinsOf(there, cleanQuick({}), { old: ['c', 'gone'], usual: ['a', 'b'] }), ['c', 'a', 'b', 'd', 'e', 'f', 'g', 'h']);
  assert.deepEqual(pinsOf(there, cleanQuick({ pins: ['k', 'gone', 'a'] }), { old: ['c'] }), ['k', 'a']); assert.deepEqual(pinsOf(there, cleanQuick({ pins: [] })), []);
  assert.equal(pinColour('a', 1, {}), COLOURS[1][1]); assert.equal(pinColour('a', 1, { a: '#123456' }), '#123456');
  assert.deepEqual(shift(['a', 'b', 'c'], 0, 1), ['b', 'a', 'c']); assert.deepEqual(shift(['a', 'b'], 0, -1), ['a', 'b']); assert.deepEqual(shift(['a', 'b'], 1, 1), ['a', 'b']);
});
const talk = [{ t: 'a', w: 10, me: false }, { t: 'b', w: 20, me: true }, { t: 'c', w: 30, me: false }];
test('put away: until something newer is said', () => {
  const box = cleanBox({ arch: { k: 30, bad: 'x' } }); assert.deepEqual(box, { arch: { k: 30 }, base: 0 });
  assert.equal(isAway(talk, 'k', box), true); assert.equal(isAway([...talk, { t: 'd', w: 31, me: false }], 'k', box), false); assert.equal(isAway(talk, 'other', box), false);
});
test('new lines: a player counts the other side, a GM the character, and nothing from before a GM first looked', () => {
  assert.equal(newLines(talk, undefined), 2); assert.equal(newLines(talk, 10), 1); assert.equal(newLines(talk, 30), 0);
  assert.equal(newLines(talk, 0, { gm: true }), 1); assert.equal(newLines(talk, 0, { gm: true, base: 25 }), 0); assert.equal(newLines(talk, 20, { gm: true }), 0);
});
test('mark unread: the latest line from the other side is new again, and only that one', () => {
  assert.equal(newLines(talk, unreadStamp(talk)), 1); assert.equal(newLines(talk, unreadStamp(talk, true), { gm: true }), 1); assert.equal(unreadStamp([{ t: 'x', w: 5, me: true }]), null);
});

test('the launcher: one at a time, whatever is chosen', async () => {
  const { launcherOf, pinColumns, pinsOf, cleanQuick, PINS } = await import('../scripts/deck-core.js');
  assert.deepEqual([launcherOf('auto', true), launcherOf('auto', false), launcherOf('panel', true), launcherOf('panel', false), launcherOf('agent', true), launcherOf('agent', false)], ['panel', 'agent', 'panel', 'none', 'agent', 'agent']);
  assert.deepEqual([1, 5, 6, 8, 9, 10, 12].map(pinColumns), [1, 5, 4, 4, 5, 5, 6]);
  const twelve = Array.from({ length: 15 }, (_, i) => `a${i}`);
  assert.equal(cleanQuick({ pins: twelve }).pins.length, PINS); assert.equal(pinsOf(twelve, cleanQuick({})).length, 8);
});
test('ticks for a whole crew say all, some or none', async () => {
  const { groupOf } = await import('../scripts/picker.js');
  assert.deepEqual([groupOf(['a', 'b'], ['a', 'b', 'c'], ['a', 'b']), groupOf(['a'], ['a', 'b'], ['a', 'b']), groupOf([], ['a'], ['a']), groupOf(['a'], ['a'], ['z'])], ['all', 'some', '', '']);
});
