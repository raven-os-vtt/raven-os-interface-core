import test from 'node:test';
import assert from 'node:assert/strict';

const hooks = new Map(); let n = 0;
globalThis.Hooks = { on: (name, fn) => { hooks.set(++n, { name, fn }); return n; }, once: () => 0, off: (_name, id) => { hooks.delete(id); }, callAll() {} };
globalThis.foundry ??= { utils: { escapeHTML: (t) => t }, applications: { api: { ApplicationV2: class {}, DialogV2: class {}, HandlebarsApplicationMixin: (c) => c } } };
globalThis.game ??= { settings: { register() {}, get() {} }, modules: new Map(), users: [], user: {} };
const { drawn } = await import('../scripts/payout-crews.js');
const draw = (id) => { for (const h of [...hooks.values()]) if (h.name === 'renderApplicationV2') h.fn({ id }, null); };
const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });

test('an open payout window is waited for until it is drawn again', async () => {
  const before = hooks.size; let done = false;
  const p = drawn(() => { setTimeout(() => draw('some-other-window'), 5); setTimeout(() => draw('pneuma-crewtools-window'), 40); }).then((x) => { done = true; return x; });
  await wait(20); assert.equal(done, false, 'another window does not count');
  assert.equal(await p, true); assert.equal(hooks.size, before, 'the hook is taken away again');
});
test('a window drawn at once counts too, and one that never draws does not hold it up for good', async () => {
  assert.equal(await drawn(() => draw('pneuma-crewtools-window')), true);
  assert.equal(await drawn(() => {}, 10), false);
});
test('when opening fails the error is passed on and nothing is left behind', async () => {
  const before = hooks.size;
  await assert.rejects(drawn(() => { throw new Error('no'); }), /no/); assert.equal(hooks.size, before);
});
