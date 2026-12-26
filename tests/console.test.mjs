import test from 'node:test';
import assert from 'node:assert/strict';
import { clockOf, phaseOf, weatherKind, weatherNow, skySVG, cleanRow, arrange, countNeeds, names, plural, monthGrid, monthBy, dayAt, filled } from '../scripts/console-core.js';

test('campaign clock: 2045, UTC, with both weather keys', () => {
  assert.deepEqual(clockOf(2385833512), { hour: 19, date: '8 Aug 2045', time: '19:31', iso: '2045-08-08', nc: '2045:7:7' });
  assert.equal(clockOf(0), null); assert.equal(clockOf(NaN), null); assert.equal(clockOf(86400), null);
});
test('parts of the day', () => {
  assert.deepEqual([0, 4, 5, 7, 8, 17, 18, 20, 21, 23].map(phaseOf), ['night', 'night', 'dawn', 'dawn', 'day', 'day', 'dusk', 'dusk', 'night', 'night']);
  assert.equal(phaseOf(undefined), 'dusk');
});
test('weather: Night City Weather wins, Crew Tools fills in, nothing is fine too', () => {
  const clock = clockOf(2385833512), crew = { '2045-08-08': { day: { name: 'Clear skies' }, night: { name: 'Coastal fog' } } };
  assert.deepEqual(weatherNow({ nc: { '2045:7:7': { condition: 'Light Rain' } }, crew }, clock), { name: 'Light Rain', kind: 'rain' });
  assert.deepEqual(weatherNow({ nc: null, crew }, clock), { name: 'Clear skies', kind: 'clear' });
  assert.deepEqual(weatherNow({ crew }, { ...clock, hour: 23 }), { name: 'Coastal fog', kind: 'haze' });
  assert.equal(weatherNow({ nc: {}, crew: {} }, clock), null); assert.equal(weatherNow({}, null), null);
  assert.deepEqual(['Inversion Smog', 'Acid Rain', 'Overcast', ''].map(weatherKind), ['haze', 'rain', 'haze', 'clear']);
});
test('skyline: same input, same city; rain only when it rains; no broken numbers', () => {
  for (const phase of ['dusk', 'dawn', 'day', 'night', 'odd']) for (const kind of ['clear', 'haze', 'rain']) {
    const a = skySVG({ phase, kind }); assert.equal(a, skySVG({ phase, kind })); assert.equal(a.includes('rcn-rain'), kind === 'rain'); assert.ok(!/NaN|undefined/.test(a));
  }
});
test('rows: unusable ones are dropped, the active character comes first, counts are per app', () => {
  const open = () => {}, row = (id, state, actorId) => cleanRow('fixer', { id, state, title: id, actorId, open });
  assert.equal(cleanRow('x', { id: 'a', title: 'a', state: 'needs' }), null); assert.equal(cleanRow('x', { id: 'a', title: 'a', state: 'odd', open }), null); assert.equal(cleanRow('x', null), null);
  const rows = [row('other', 'needs', 'B'), row('mine', 'needs', 'A'), row('w', 'waiting', 'A'), row('d', 'deal'), cleanRow('hq', { id: 'v', title: 'v', state: 'needs', open })];
  const s = arrange(rows, 'A');
  assert.deepEqual(s.needs.map((r) => r.id), ['mine', 'v', 'other']); assert.deepEqual(s.waiting.map((r) => r.id), ['w']); assert.deepEqual(s.deals.map((r) => r.id), ['d']);
  assert.deepEqual([...countNeeds(rows)], [['fixer', 2], ['hq', 1]]);
});
test('words', () => {
  assert.equal(names(['Ivars']), 'Ivars'); assert.equal(names(['Ivars', 'Sess']), 'Ivars and Sess'); assert.equal(names(['a', 'b', 'c']), 'a, b and c'); assert.equal(names(['a', 'b', 'c', 'd', 'e']), 'a, b and 3 more');
  assert.equal(plural(1, 'thing'), '1 thing'); assert.equal(plural(2, 'thing'), '2 things');
});

test('calendar: weeks run Sunday to Saturday, leap years and year ends hold', () => {
  const aug = monthGrid(2045, 7); assert.equal(aug.label, 'August 2045'); assert.deepEqual(aug.weeks[0], [null, null, 1, 2, 3, 4, 5]); assert.equal(aug.weeks.flat().filter(Boolean).length, 31); assert.ok(aug.weeks.every((w) => w.length === 7));
  assert.equal(monthGrid(2048, 1).weeks.flat().filter(Boolean).length, 29); assert.equal(monthGrid(2045, 1).weeks.flat().filter(Boolean).length, 28);
  assert.deepEqual(monthBy({ y: 2045, m: 11 }, 1), { y: 2046, m: 0 }); assert.deepEqual(monthBy({ y: 2045, m: 0 }, -1), { y: 2044, m: 11 });
  assert.deepEqual([dayAt(2045, 7, 8).iso, dayAt(2045, 7, 8).nc], ['2045-08-08', '2045:7:7']);
});

test('a row may bring an icon of its own', () => {
  const row = (icon) => cleanRow('a', { id: 1, title: 'x', state: 'deal', open() {}, icon });
  assert.equal(row('fa-solid fa-bolt').icon, 'fa-solid fa-bolt'); assert.equal(row(undefined).icon, null);
});

test('a row carries what it waits on, its steps and a bar that follows campaign time', () => {
  const open = () => {}, r = cleanRow('fixer', { id: 1, title: 'Rifle', state: 'waiting', open, waitsOn: 'Items being delivered', bar: { from: 100, to: 200 }, tone: 'amber', steps: [{ label: 'Ordered', state: 'done' }, { label: 'Sourcing', state: 'now' }, { label: 'The dealer' }, {}], extra: [{ label: 'It arrives now', run: open, tone: 'green' }, { label: 'x', run: open, tone: 'pink' }] });
  assert.equal(r.waitsOn, 'Items being delivered'); assert.equal(r.tone, 'amber'); assert.deepEqual(r.steps.map((s) => s.state), ['done', 'now', 'todo']); assert.deepEqual(r.extra.map((x) => x.tone), ['green', null]);
  assert.equal(filled(r.bar, 150), 0.5); assert.equal(filled(r.bar, 50), 0); assert.equal(filled(r.bar, 900), 1); assert.equal(filled({ value: 0.3 }, 0), 0.3); assert.equal(filled(null, 0), null);
  const old = cleanRow('fixer', { id: 2, title: 'Old', state: 'waiting', open, bar: { from: 5, to: 5 } }); assert.deepEqual([old.bar, old.steps, old.waitsOn, old.tone], [null, [], '', null]);
});
test('a month can start on the campaign\'s own weekday', () => {
  assert.deepEqual(monthGrid(2045, 7, 0).weeks[0], [1, 2, 3, 4, 5, 6, 7]); assert.deepEqual(monthGrid(2045, 7, undefined).weeks[0], [null, null, 1, 2, 3, 4, 5]);
});

test('Night City today keeps whole lines, newest first, a dozen at most', async () => {
  const { cleanFeed, addFeed, dropFeed, feedWhen, feedTone, FEED_KEEP } = await import('../scripts/console-core.js');
  const day = Date.UTC(2045, 7, 18) / 1000;
  assert.deepEqual(cleanFeed(null), []);
  assert.deepEqual(cleanFeed([{ id: 'a', text: '  ' }, { text: 'no id' }, null, { id: 'b', tag: '', text: ' Shots fired. ', at: day }]), [{ id: 'b', tag: 'Screamsheet', text: 'Shots fired.', at: day }]);
  let list = [];
  for (let i = 0; i < FEED_KEEP + 3; i++) list = addFeed(list, { id: `l${i}`, tag: 'Rumour', text: `Line ${i}`, at: day + i * 60 });
  assert.equal(list.length, FEED_KEEP); assert.equal(list[0].id, `l${FEED_KEEP + 2}`); assert.equal(list.at(-1).id, 'l3');
  const same = addFeed(addFeed([], { id: 'x', text: 'First', at: day }), { id: 'y', text: 'Second', at: day });
  assert.deepEqual(same.map((l) => l.id), ['y', 'x'], 'posted in the same minute: the later one on top');
  assert.deepEqual(dropFeed(same, 'y').map((l) => l.id), ['x']);
  assert.equal(addFeed(same, { id: 'x', text: 'Again', at: day }).length, 2, 'the same line twice is one line');
  assert.equal(cleanFeed([{ id: 'long', text: 'x'.repeat(500) }])[0].text.length, 200);
  assert.equal(feedWhen(day + 6 * 3600 + 600, day + 7 * 3600), '06:10');
  assert.equal(feedWhen(day - 3600, day + 7 * 3600), '17 Aug');
  assert.equal(feedWhen(null, day), '');
  assert.deepEqual(['Rumour', 'Street talk', 'Weather', 'NCPD', 'Screamsheet', 'Biotechnica'].map(feedTone), ['purple', 'purple', 'soft', 'cyan', 'red', 'red']);
});

test('tabs: own order and colours, and a new module\'s tab finds a place', async () => {
  const { cleanTabs, sortTabs, moveTab } = await import('../scripts/console-core.js');
  assert.deepEqual(cleanTabs(null), { order: [], colours: {} });
  assert.deepEqual(cleanTabs({ order: ['a', 'a', '', 3, 'b'], colours: { a: '#FF00aa', b: 'red', c: '#12345', d: 'url(x)' } }), { order: ['a', 'b'], colours: { a: '#ff00aa' } });
  assert.deepEqual(sortTabs(['a', 'b', 'c']), ['a', 'b', 'c']);
  assert.deepEqual(sortTabs(['a', 'b', 'c'], ['c', 'a', 'gone', 'b']), ['c', 'a', 'b']);
  assert.deepEqual(sortTabs(['a', 'new', 'b', 'c'], ['c', 'a', 'b']), ['c', 'a', 'new', 'b']);
  assert.deepEqual(sortTabs(['new', 'a', 'b'], ['b', 'a']), ['new', 'b', 'a']);
  assert.deepEqual(moveTab(['a', 'b', 'c'], 'c', 'a'), ['c', 'a', 'b']); assert.deepEqual(moveTab(['a', 'b', 'c'], 'a'), ['b', 'c', 'a']);
  assert.deepEqual(moveTab(['a', 'b'], 'x', 'a'), ['a', 'b']); assert.deepEqual(moveTab(['a', 'b'], 'a', 'a'), ['a', 'b']);
});
test('the weather over the skyline: every condition has a look, over the same city', async () => {
  const { skyEffect } = await import('../scripts/console-core.js');
  const looks = { 'Inversion Smog': 'smog', 'Acid Rain': 'acid', 'Blood Rain': 'blood', 'Ash Storm': 'ash', 'Dust Storm': 'dust', 'Radioactive Windstorm': 'radiation', Radiation: 'radiation', Thunderstorm: 'storm', 'Heavy Rain': 'downpour', 'Light Rain': 'rain', 'Heat Wave': 'heat', 'Cold Snap': 'cold', Flooding: 'flood', Blackout: 'blackout', 'Coastal fog': 'fog', 'Clear skies': '', Overcast: 'cloud' };
  for (const [name, e] of Object.entries(looks)) assert.equal(skyEffect(name), e, name);
  assert.equal(skyEffect(null), ''); assert.equal(skyEffect('Washed out'), '', 'not ash');
  const city = (s) => s.match(/<path d="M0 150[^"]+"/g).join('|'), clear = skySVG({ phase: 'dawn' });
  for (const e of new Set(Object.values(looks))) { const s = skySVG({ phase: 'dawn', effect: e }); assert.equal(s, skySVG({ phase: 'dawn', effect: e })); assert.equal(city(s), city(clear), e); assert.ok(!/NaN|undefined/.test(s), e); if (e) assert.notEqual(s, clear, e); }
});
