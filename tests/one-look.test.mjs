/* Since 0.26.0 there is one interface. These keep the old one from creeping back, and hold what has to stand in its place. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
const at = (p) => new URL(`../${p}`, import.meta.url), rd = (p) => readFileSync(at(p), 'utf8');
const scripts = readdirSync(at('scripts')).filter((f) => f.endsWith('.js')), all = scripts.map((f) => rd(`scripts/${f}`)).join('\n');
test('nothing asks which interface is on, and nothing falls back to another one', () => {
  assert.doesNotMatch(all, /classic/i); assert.doesNotMatch(all, /deckStopped/); assert.doesNotMatch(all, /contains\('ros-deck'\)/);
});
test('when something breaks: the console closes, the window in view is let go, and a notice offers to reload', () => {
  const con = rd('scripts/console.js'), deck = rd('scripts/deck.js'), stop = con.slice(con.indexOf('export function stopConsole'), con.indexOf('function sayStopped'));
  assert.match(stop, /app\.release\(app\.page\.win\)[\s\S]*app\.close\(\)/); assert.match(con, /label: 'Reload'[\s\S]*location\.reload/); assert.match(con, /if \(stopped\) \{ sayStopped\(\); return null; \}/);
  assert.match(deck, /catch \(e\) \{ giveUp\(e\); \}/); assert.match(rd('scripts/main.js'), /import\(`\.\/deck\.js[\s\S]*catch\([\s\S]*stopConsole\(\)/);
});
test('the look on RED and on chat cards hangs on its own seven switches only', () => {
  for (const f of ['styles/red-skin.css', 'styles/red-detail.css']) { const css = rd(f); assert.doesNotMatch(css, /ros-deck/); assert.match(css, /html\.ros-red-/); }
  assert.match(rd('scripts/main.js'), /'styles\/red-skin\.css', 'styles\/red-detail\.css'/);
  assert.match(rd('scripts/main.js'), /PARTS = \['sheets', 'containers', 'items', 'dialogs', 'chat', 'browser', 'crewtools'\]/);
});
test('what an app answered is asked once in a round, and forgotten before every redraw', () => {
  const con = rd('scripts/console.js'); assert.match(con, /async _renderHTML\(\) \{\s*this\.runs\.clear\(\); this\.fields\.clear\(\); asked\.clear\(\);/); assert.match(con, /forget\.port1\.onmessage = \(\) => asked\.clear\(\)/);
});
