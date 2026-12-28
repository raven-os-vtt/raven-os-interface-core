/** The weather over Deck's skyline (0.25.0): every kind has a look of its own, the same after every redraw, and nothing in it can leave the picture's own code. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SKY_KINDS, skyLayers } from '../scripts/sky-core.js';
import { skyEffect } from '../scripts/console-core.js';
const css = readFileSync(new URL('../styles/ros-deck-sky.css', import.meta.url), 'utf8');
test('every condition Night City Weather and Crew Tools know has layers and a light of its own', () => {
  for (const name of ['Light Rain', 'Heavy Rain', 'Overcast', 'Radioactive Windstorm', 'Ash Storm', 'Flooding', 'Blood Rain', 'Acid Rain', 'Deadly Thunderstorm', 'Inversion Smog', 'Heat Wave', 'Cold Snap', 'Dust Storm', 'Blackout', 'Coastal fog', 'Passing showers', 'Overcast skies']) { const e = skyEffect(name); assert.ok(skyLayers(e), `${name}: ${e}`); assert.ok(css.includes(`[data-wx="${e}"]`), `${name} has no light`); }
  assert.equal(new Set(SKY_KINDS.map(skyLayers)).size, SKY_KINDS.length, 'no two alike');
});
test('a redraw gives the same sky, and an unknown or clear one gives none', () => {
  for (const k of SKY_KINDS) { const s = skyLayers(k); assert.equal(s, skyLayers(k), k); assert.ok(!/NaN|undefined|Infinity/.test(s), k); assert.ok(s.length < 60000, `${k} is ${s.length}`); }
  for (const k of ['', null, undefined, 'clear', 'toString', 'constructor']) assert.equal(skyLayers(k), '');
});
test('it only pushes layers along, stands still when asked to, and cannot touch Classic', () => {
  for (const m of css.matchAll(/@keyframes [\w-]+ \{((?:[^{}]*\{[^{}]*\})*)\s*\}/g)) for (const p of m[1].matchAll(/([a-z-]+):/g)) assert.ok(['transform', 'opacity'].includes(p[1]), p[1]);
  assert.match(css, /prefers-reduced-motion/); assert.match(css, /no-flash/);
  const plain = css.replace(/\/\*[\s\S]*?\*\//g, '').replace(/@keyframes [\w-]+ \{(?:[^{}]*\{[^{}]*\})*\s*\}/g, '');
  for (const m of plain.matchAll(/(?:^|[}{])\s*([^{}@]+)\{/g)) if (m[1].trim()) for (const one of m[1].split(/,(?![^()]*\))/)) assert.ok(one.trim().startsWith('html.ros-deck'), one);
});
