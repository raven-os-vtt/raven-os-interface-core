/** Every name one of our files asks another for is there. A missing one stops Deck from loading at all, and no other test sees it: these files need Foundry. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
const dir = new URL('../scripts/', import.meta.url), rd = (f) => readFileSync(new URL(f, dir), 'utf8');
test('imports and exports agree', () => {
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.js'))) for (const m of rd(f).matchAll(/import\s*\{([^}]*)\}\s*from\s*'\.\/([^'?]+)/g)) {
    assert.ok(existsSync(new URL(m[2], dir)), `${f} asks for ${m[2]}`); const e = rd(m[2]);
    for (const n of m[1].split(',').map((x) => x.trim().split(' as ')[0]).filter(Boolean)) assert.ok(new RegExp(`export\\s+(?:async\\s+)?(?:const|let|function|class)\\s+${n}\\b|export\\s*\\{[^}]*\\b${n}\\b|export const [^;]*\\b${n}\\s*=`).test(e), `${f} asks ${m[2]} for ${n}`);
  }
});
