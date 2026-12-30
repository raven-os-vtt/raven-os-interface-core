/* Something dragged onto a window: read the same way everywhere, marked while it is held, and taken once. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { dataOf, itemOf, zone } from '../scripts/drops.js';
const drag = (d) => ({ getData: () => (typeof d === 'string' ? d : JSON.stringify(d)) });
class El extends EventTarget { on = new Set(); classList = { toggle: (c, on) => { if (on) this.on.add(c); else this.on.delete(c); } }; }
const send = async (el, type, d) => { const ev = new Event(type, { cancelable: true, bubbles: true }); ev.dataTransfer = d === undefined ? {} : drag(d); let went = true; ev.stopPropagation = () => { went = false; }; el.dispatchEvent(ev); await new Promise((r) => setTimeout(r)); return { stopped: ev.defaultPrevented, on: went, ev }; };
test('what is in a drag: the item, and nothing else', () => {
  assert.equal(itemOf({ dataTransfer: drag({ type: 'Item', uuid: 'Compendium.x.Item.1' }) }), 'Compendium.x.Item.1'); assert.equal(dataOf({ dataTransfer: drag({ type: 'Actor', uuid: 'Actor.1' }) }).type, 'Actor');
  for (const d of [{ type: 'Actor', uuid: 'Actor.1' }, { type: 'Item' }, 'some words', '', '7', 'null']) assert.equal(itemOf({ dataTransfer: drag(d) }), null); assert.equal(dataOf({}), null);
});
test('a zone is marked while something is held over it, also over what is in it, and takes it once', async () => {
  const el = new El(), got = []; zone(el, { type: 'Item', take: (d) => { got.push(d.uuid); } });
  await send(el, 'dragenter'); await send(el, 'dragenter'); await send(el, 'dragleave'); assert.ok(el.on.has('ros-drop')); const over = await send(el, 'dragover'); assert.equal(over.stopped, true); assert.equal(over.ev.dataTransfer.dropEffect, 'copy');
  const r = await send(el, 'drop', { type: 'Item', uuid: 'Item.1' }); assert.deepEqual([got, el.on.size, r.stopped, r.on], [['Item.1'], 0, true, false]);
  const other = await send(el, 'drop', { type: 'Actor', uuid: 'Actor.1' }); assert.deepEqual([got.length, other.on], [1, true], 'not an item: left to whoever is behind');
});
test('a zone that fails says so, and the cursor still goes back to the item search', async () => {
  const el = new El(), said = [], err = console.error; let back = 0; console.error = () => {}; globalThis.ui = { notifications: { error: (t) => said.push(t) } }; globalThis.QuickInsert = { app: { visible: true, focus: () => { back += 1; } } };
  zone(el, { take: async () => { throw new Error('no'); } }); await send(el, 'drop', { type: 'Item', uuid: 'Item.1' }); console.error = err; assert.equal(said.length, 1); assert.equal(back, 1); delete globalThis.QuickInsert; delete globalThis.ui;
});
