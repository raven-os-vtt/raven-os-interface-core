import test from 'node:test';
import assert from 'node:assert/strict';
import { EVENTS, TONES, RINGS, cleanSounds, soundOf, maySound, mayShow, filesFrom, offered, VOLUME } from '../scripts/signals-core.js';

test('what was saved is made whole, whatever it was', () => {
  for (const raw of [null, 5, 'x', {}, { pick: 3, loud: 'a', volume: 'loud' }]) assert.deepEqual(cleanSounds(raw), { on: true, volume: VOLUME, only: false, pick: {}, loud: {} });
  assert.deepEqual(cleanSounds({ on: false, volume: 140, only: true, pick: { call: 'ringLow', nope: 'x', tap: '' }, loud: { call: -4, done: '30' } }), { on: false, volume: 100, only: true, pick: { call: 'ringLow', tap: '' }, loud: { call: 0, done: 30 } });
});
test('every event has a sound that exists, or none; ringtones repeat', () => {
  for (const e of Object.values(EVENTS)) assert.ok(e.sound === '' || TONES[e.sound], e.label);
  for (const r of RINGS) assert.ok(TONES[r].every > 1);
});
test('the user\'s choice counts, silence too, and a file that is gone falls back', () => {
  const files = [{ path: 'raven/a.mp3', label: 'a' }], s = cleanSounds({ pick: { call: 'raven/a.mp3', message: '', offer: 'raven/gone.mp3' } });
  assert.deepEqual([soundOf('call', s, files), soundOf('message', s, files), soundOf('offer', s, files), soundOf('done', s, files)], ['raven/a.mp3', '', 'offer', 'done']);
});
test('no sound twice for one thing, and the more important one wins', () => {
  const s = cleanSounds({});
  assert.equal(maySound('offer', s, null, 0), true);
  assert.equal(maySound('offer', s, { event: 'offer', at: 0 }, 1500), false); assert.equal(maySound('offer', s, { event: 'offer', at: 0 }, 2500), true);
  assert.equal(maySound('done', s, { event: 'alert', at: 0 }, 300), false); assert.equal(maySound('alert', s, { event: 'done', at: 0 }, 300), true);
  assert.equal(maySound('call', s, { event: 'call', at: 0 }, 10), true);
  assert.equal(maySound('alert', cleanSounds({ on: false }), null, 0), false);
  assert.deepEqual(['call', 'alert', 'offer', 'message', 'done', 'update', 'tap'].map((e) => maySound(e, cleanSounds({ only: true }), null, 0)), [true, true, true, true, false, false, false]);
});
test('pop-ups: only what needs you, everything, or nothing', () => {
  assert.deepEqual([mayShow(true, 'needs'), mayShow(false, 'needs'), mayShow(false, 'all'), mayShow(true, 'none')], [true, false, true, false]);
});
test('files of a folder become readable choices', () => {
  assert.deepEqual(filesFrom(['s/what_s_up_choom.mp3', 's/readme.txt', 's/Dial%20tone.ogg', 's/Dial%20tone.ogg']), [{ path: 's/Dial%20tone.ogg', label: 'Dial tone' }, { path: 's/what_s_up_choom.mp3', label: 'what s up choom' }]);
});
test('the world\'s own folder comes first, and a file in both is offered once', () => {
  const a = { path: 'worlds/w/raven-sounds/a.mp3', label: 'a' }, b = { path: 'shared/b.ogg', label: 'b' };
  assert.deepEqual(offered({ own: [a], folder: 'shared', list: [b, a] }), [a, b]); assert.deepEqual(offered({ folder: 'x', list: [b] }), [b], 'what 0.24 saved still counts');
  for (const x of [null, {}, { own: 5, list: 'x' }, { own: [null, {}, { path: 3 }] }]) assert.deepEqual(offered(x), []);
});
