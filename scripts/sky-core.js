/**
 * sky-core.js — the weather over Deck's skyline (0.25.0), without Foundry: for every kind of weather the layers that lie over the picture, as HTML.
 * Each layer is one small picture made here in code and repeated, which the browser only has to push along (styles/ros-deck-sky.css), so it costs
 * next to nothing while the console is open. The kinds are those of `skyEffect` in console-core.js, and 'hot' for a plain hot day.
 * Tests: tests/sky.test.mjs.
 */
/** The same numbers every time: weather that looks different after each redraw would jump. */
const dice = (seed) => { let s = seed % 2147483647 || 1; return () => ((s = (s * 16807) % 2147483647) / 2147483647); };
const n1 = (x) => Math.round(x * 10) / 10;
const tile = (w, h, inner) => `url(&quot;data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' width='${w}' height='${h}'>${inner}</svg>`).replace(/'/g, '%27').replace(/\(/g, '%28').replace(/\)/g, '%29')}&quot;)`;
/** What crosses an edge of the picture comes in again on the other side, so it repeats without a seam. */
const around = (w, h, x, y, rx, ry) => [-w, 0, w].flatMap((dx) => [-h, 0, h].map((dy) => [x + dx, y + dy])).filter(([a, b]) => a + rx > 0 && a - rx < w && b + ry > 0 && b - ry < h);

/** Falling: streaks of rain. `n` of them, `len` long, `wide` thick. */
function streaks({ seed, w, h, n, len, wide, ink }) {
  const r = dice(seed); let out = `<linearGradient id='g' x1='0' y1='0' x2='0' y2='1'><stop offset='0' stop-color='${ink}' stop-opacity='0'/><stop offset='1' stop-color='${ink}'/></linearGradient>`;
  for (let i = 0; i < n; i++) { const x = r() * w, y = r() * h, l = len * (.6 + r() * .7), t = wide * (.7 + r() * .6), o = n1(.45 + r() * .55); for (const [a, b] of around(w, h, x, y, t, l)) out += `<rect x='${n1(a)}' y='${n1(b)}' width='${n1(t)}' height='${n1(l)}' rx='${n1(t / 2)}' fill='url(#g)' opacity='${o}'/>`; }
  return tile(w, h, out);
}
/** Flakes, ash, dust: soft dots. */
function flakes({ seed, w, h, n, size, ink, long = 1 }) {
  const r = dice(seed); let out = ''; for (let i = 0; i < n; i++) { const x = r() * w, y = r() * h, s = size * (.45 + r() * .9), o = n1(.35 + r() * .65), c = Array.isArray(ink) ? ink[Math.floor(r() * ink.length)] : ink; for (const [a, b] of around(w, h, x, y, s * long, s)) out += `<ellipse cx='${n1(a)}' cy='${n1(b)}' rx='${n1(s * long)}' ry='${n1(s)}' fill='${c}' opacity='${o}'/>`; }
  return tile(w, h, out);
}
/** A bank of smog, fog or cloud: soft clouds side by side. `y` is its height as a share of the strip. */
function bank({ seed, w = 1500, h = 300, n = 9, y, rx, ry, ink }) {
  const r = dice(seed); let out = `<radialGradient id='g'><stop offset='0' stop-color='${ink}'/><stop offset='.5' stop-color='${ink}' stop-opacity='.55'/><stop offset='1' stop-color='${ink}' stop-opacity='0'/></radialGradient>`;
  for (let i = 0; i < n; i++) { const x = (i + r() * .7) * w / n, cy = h * y + (r() - .5) * ry * .7, a = rx * (.7 + r() * .6), b = ry * (.7 + r() * .6); for (const dx of [-w, 0, w]) if (x + dx + a > 0 && x + dx - a < w) out += `<ellipse cx='${n1(x + dx)}' cy='${n1(cy)}' rx='${n1(a)}' ry='${n1(b)}' fill='url(#g)'/>`; }
  return tile(w, h, out);
}
/** Wind you can see: long thin lines. */
function gusts({ seed, w, h, n, len, wide, ink }) {
  const r = dice(seed); let out = `<linearGradient id='g'><stop offset='0' stop-color='${ink}' stop-opacity='0'/><stop offset='.7' stop-color='${ink}'/><stop offset='1' stop-color='${ink}' stop-opacity='0'/></linearGradient>`;
  for (let i = 0; i < n; i++) { const x = r() * w, y = r() * h, l = len * (.5 + r()), t = wide * (.6 + r() * .8), o = n1(.35 + r() * .65); for (const dx of [-w, 0, w]) if (x + dx + l > 0 && x + dx < w) out += `<rect x='${n1(x + dx)}' y='${n1(y)}' width='${n1(l)}' height='${n1(t)}' rx='${n1(t / 2)}' fill='url(#g)' opacity='${o}'/>`; }
  return tile(w, h, out);
}

const fall = (img, w, h, sec, o = 1, slant = -10) => `<span class="fx-slant" style="--k:${slant}deg"><i class="fx-fall" style="--h:${h}px;--t:${sec}s;background-image:${img};background-size:${w}px ${h}px;opacity:${o}"></i></span>`;
const drift = (img, w, h, sec, o = 1) => `<span class="fx-sway"><i class="fx-fall" style="--h:${h}px;--t:${sec}s;background-image:${img};background-size:${w}px ${h}px;opacity:${o}"></i></span>`;
const blow = (img, w, h, sec, o = 1, back = false) => `<i class="fx-blow${back ? ' back' : ''}" style="--w:${w}px;--t:${sec}s;background-image:${img};background-size:${w}px ${h === '100%' ? h : `${h}px`};opacity:${o}"></i>`;
const wash = (css, cls = '') => `<i class="fx-wash${cls ? ` ${cls}` : ''}" style="background:${css}"></i>`;
const rain = (ink, { much = 1, fast = 1, wide = 1 } = {}) => fall(streaks({ seed: 11, w: 230, h: 260, n: Math.round(26 * much), len: 26, wide: 1 * wide, ink }), 230, 260, n1(1.05 / fast), .55) + fall(streaks({ seed: 23, w: 380, h: 420, n: Math.round(22 * much), len: 54, wide: 1.7 * wide, ink }), 380, 420, n1(1 / fast), .85);
const banks = (ink, o, { low = .78, high = .5 } = {}) => blow(bank({ seed: 5, y: high, rx: 230, ry: 70, ink }), 1500, '100%', 95, o * .8) + blow(bank({ seed: 9, w: 1300, y: low, rx: 210, ry: 62, ink }), 1300, '100%', 58, o, true);
const BOLT = "<svg class=\"fx-bolt\" viewBox=\"0 0 200 160\" preserveAspectRatio=\"none\"><path d=\"M118 0 96 52l20 4-42 62 12-44-19-5L84 0\" fill=\"#f3fbff\"/></svg>";

/** Every kind of weather that has a look. */
const SKIES = Object.freeze({
  cloud: () => wash('linear-gradient(#0c0e18d9, #1a1c2a8c 45%, transparent 90%)') + blow(bank({ seed: 3, y: .16, rx: 260, ry: 74, ink: '#737a94' }), 1500, '100%', 120, .6) + blow(bank({ seed: 7, w: 1200, y: .3, rx: 210, ry: 50, ink: '#4a5068' }), 1200, '100%', 80, .75, true),
  fog: () => wash('linear-gradient(#aab4c81a, #aab4c859 75%)') + banks('#cfd6e4', .62, { low: .74, high: .44 }),
  smog: () => wash('linear-gradient(#7a4f2c59, #b9793d80 70%, #6d4527a6)') + banks('#e0a765', .62, { low: .72, high: .36 }) + blow(bank({ seed: 31, w: 1700, y: .56, rx: 300, ry: 60, ink: '#8d5a30' }), 1700, '100%', 74, .55),
  rain: () => wash('linear-gradient(#0a142499, #0e1c3066)') + rain('#c4e9ff'),
  downpour: () => wash('linear-gradient(#0a142599, #10233a66)') + rain('#d3eeff', { much: 1.9, fast: 1.45, wide: 1.15 }) + blow(bank({ seed: 13, y: .84, rx: 220, ry: 44, ink: '#9fc4dc' }), 1500, '100%', 30, .45),
  storm: () => wash('linear-gradient(#070a18b3, #0c132866)') + blow(bank({ seed: 17, y: .12, rx: 280, ry: 80, ink: '#4b5270' }), 1500, '100%', 60, .85) + `<span class="fx-flash">${BOLT}</span>` + rain('#cfe6ff', { much: 1.7, fast: 1.6, wide: 1.1 }),
  flood: () => wash('linear-gradient(#071220bf, #0b2434a6)') + rain('#bfe8f6', { much: 1.2, fast: 1.2 }) + `<span class="fx-water"><i class="fx-blow" style="--w:620px;--t:9s;background-image:${gusts({ seed: 41, w: 620, h: 90, n: 30, len: 90, wide: 1.6, ink: '#b8f3ff' })};background-size:620px 90px;opacity:.8"></i></span>`,
  acid: () => wash('linear-gradient(#141f0a99, #3d5a1499 70%, #6f9c1f80)') + rain('#c3ff55', { much: 1.15, wide: 1.2 }) + blow(bank({ seed: 19, y: .8, rx: 200, ry: 46, ink: '#a5e03a' }), 1500, '100%', 44, .55),
  blood: () => wash('linear-gradient(#22040ab3, #5e0a16a6 70%, #8d0f1f8c)') + rain('#ff3346', { much: 1.25, wide: 1.55 }) + blow(bank({ seed: 21, y: .84, rx: 210, ry: 42, ink: '#a11022' }), 1500, '100%', 50, .6),
  snow: () => wash('linear-gradient(#93a9c433, #c6d6e866)') + drift(flakes({ seed: 51, w: 260, h: 260, n: 34, size: 1.3, ink: '#ffffff' }), 260, 260, 11, .75) + drift(flakes({ seed: 53, w: 420, h: 420, n: 26, size: 2.7, ink: '#ffffff' }), 420, 420, 10, .95),
  cold: () => wash('linear-gradient(#4f97cc73, #9fd6f580)') + drift(flakes({ seed: 57, w: 460, h: 380, n: 16, size: 1.5, ink: '#eefaff' }), 460, 380, 22, .9) + '<i class="fx-frost"></i>',
  ash: () => wash('linear-gradient(#1d1a1f8c, #4a434673 70%, #7a3f26a6)') + banks('#7a7075', .55, { low: .7, high: .34 }) + drift(flakes({ seed: 61, w: 340, h: 320, n: 40, size: 1.9, ink: ['#d9d2d4', '#a39a9d', '#8b8285'], long: 1.5 }), 340, 320, 13, .9) + drift(flakes({ seed: 63, w: 520, h: 380, n: 9, size: 1.5, ink: '#ff8a3c' }), 520, 380, 8, .95),
  dust: () => wash('linear-gradient(#8a4d1a73, #c97b2e80 70%, #8f5320a6)') + banks('#f0a24e', .55, { low: .7, high: .4 }) + blow(gusts({ seed: 71, w: 900, h: 300, n: 40, len: 190, wide: 1.8, ink: '#ffdcaa' }), 900, 300, 2.6, .75) + blow(flakes({ seed: 73, w: 700, h: 300, n: 70, size: 1.4, ink: '#ffe2b8', long: 2.6 }), 700, 300, 1.7, .8),
  radiation: () => wash('linear-gradient(#1c2606b3, #5d7a0f99 70%, #a4d41480)') + wash('radial-gradient(60% 90% at 41% 45%, #d8ff4a73, transparent 70%)', 'fx-pulse') + blow(gusts({ seed: 81, w: 900, h: 300, n: 30, len: 230, wide: 1.6, ink: '#e6ff8a' }), 900, 300, 2.2, .7) + blow(bank({ seed: 83, y: .74, rx: 210, ry: 56, ink: '#b9ec2c' }), 1500, '100%', 22, .5),
  wind: () => wash('linear-gradient(#1a203040, transparent)') + blow(gusts({ seed: 91, w: 1000, h: 300, n: 30, len: 260, wide: 1.6, ink: '#eef3ff' }), 1000, 300, 3, .6) + blow(gusts({ seed: 93, w: 1400, h: 300, n: 14, len: 380, wide: 2.4, ink: '#ffffff' }), 1400, 300, 2.6, .45),
  heat: () => wash('linear-gradient(#a33a0a59, #ff7a1a8c 78%)') + wash('radial-gradient(42% 100% at 41% 40%, #ffd27ab3, #ff9a3c59 45%, transparent 75%)', 'fx-pulse') + '<i class="fx-shimmer"></i>',
  hot: () => wash('linear-gradient(#a33a0a26, #ff8a2a4d 80%)') + wash('radial-gradient(34% 85% at 41% 40%, #ffd58a66, transparent 75%)', 'fx-pulse'),
  blackout: () => wash('linear-gradient(#01020766, #02030a8c)') + `<i class="fx-lamps" style="background-image:${flakes({ seed: 97, w: 640, h: 90, n: 9, size: 1.7, ink: ['#ff4655', '#ffa940'] })}"></i>`,
});
export const SKY_KINDS = Object.freeze(Object.keys(SKIES));
/** The layers for one kind of weather, or '' when the sky is clear. */
export const skyLayers = (kind) => (Object.hasOwn(SKIES, kind ?? '') ? SKIES[kind]() : '');
