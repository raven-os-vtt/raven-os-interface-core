/**
 * console-core.js — the parts of the RAVEN//OS console that need no Foundry: the campaign clock, the weather, the
 * skyline in the header, and putting task rows in order. Pure functions, covered by tests/console.test.mjs.
 */
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const YEAR = 365 * 86400;
const two = (n) => String(n).padStart(2, '0');

/** World time as a date (seconds since 1970, UTC: how Crew Tools and Simple Calendar's Gregorian year count). Null when the world keeps no real date. */
export function clockOf(worldTime) {
  if (!Number.isFinite(worldTime) || worldTime < YEAR) return null;
  const d = new Date(worldTime * 1000);
  if (!Number.isFinite(d.getTime())) return null;
  const y = d.getUTCFullYear(), m = d.getUTCMonth(), day = d.getUTCDate(), hour = d.getUTCHours();
  return { hour, date: `${day} ${MONTHS[m]} ${y}`, time: `${two(hour)}:${two(d.getUTCMinutes())}`, iso: `${String(y).padStart(4, '0')}-${two(m + 1)}-${two(day)}`, nc: `${y}:${m}:${day - 1}` };
}

const LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const DAYS = Object.freeze(['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']);
/** Noon on a day (month from 0, day from 1), in the shape `weatherNow` takes. */
export const dayAt = (y, m, d) => clockOf(Date.UTC(y, m, d, 12) / 1000);
/** A month as weeks of seven days; null where a day belongs to another month. `lead`: how far into the week the 1st falls (weeks from Sunday when left out). */
export function monthGrid(y, m, lead = new Date(Date.UTC(y, m, 1)).getUTCDay()) {
  const n = new Date(Date.UTC(y, m + 1, 0)).getUTCDate(), cells = [...Array(lead).fill(null), ...Array.from({ length: n }, (_, i) => i + 1)];
  while (cells.length % 7) cells.push(null);
  return { label: `${LONG[m]} ${y}`, weeks: Array.from({ length: cells.length / 7 }, (_, i) => cells.slice(i * 7, i * 7 + 7)) };
}
/** Another month: { y, m }, `by` months away. */
export const monthBy = ({ y, m }, by) => { const d = new Date(Date.UTC(y, m + by, 1)); return { y: d.getUTCFullYear(), m: d.getUTCMonth() }; };

/** Part of the day, for the light over the city. */
export const phaseOf = (hour) => (!Number.isFinite(hour) ? 'dusk' : hour < 5 || hour >= 21 ? 'night' : hour < 8 ? 'dawn' : hour < 18 ? 'day' : 'dusk');
export const PHASE_LABEL = Object.freeze({ night: 'Night', dawn: 'Dawn', day: 'Day', dusk: 'Dusk' });

/** What the weather looks like over the skyline, by name: the conditions of Night City Weather and Crew Tools, and anything like them. */
const LOOKS = Object.freeze([['blood', /blood/], ['acid', /acid/], ['radiation', /radia|radioactive|nuclear|fallout/], ['ash', /\bash|cinder|soot/], ['dust', /dust|sand/], ['storm', /thunder|lightning|hurricane|typhoon|tornado|\bstorm/],
  ['snow', /snow|blizzard|sleet|hail/], ['smog', /smog|smoke|pollut/], ['fog', /fog|mist|haz/], ['flood', /flood/], ['downpour', /heavy rain|downpour|torrent/], ['rain', /rain|drizzle|shower/], ['blackout', /blackout|power out/],
  ['heat', /heat|scorch|\bhot\b/], ['cold', /cold|freez|frost|\bice\b/], ['wind', /wind|gale|breez/], ['cloud', /cloud|overcast/]]);
export function skyEffect(name) { const t = String(name ?? '').toLowerCase(); return LOOKS.find(([, re]) => re.test(t))?.[0] ?? ''; }
const WET = new Set(['blood', 'acid', 'storm', 'snow', 'flood', 'downpour', 'rain']), HAZY = new Set(['radiation', 'ash', 'dust', 'smog', 'fog', 'cloud']);
/** The same in three words, for a small icon: rain, haze or clear. */
export function weatherKind(name) { const e = skyEffect(name); return WET.has(e) ? 'rain' : HAZY.has(e) ? 'haze' : 'clear'; }
/** An icon of its own for each kind of weather. '' : none, take the one for the time of day. */
const ICONS = Object.freeze({ blood: 'fa-droplet', acid: 'fa-flask', radiation: 'fa-radiation', ash: 'fa-volcano', dust: 'fa-wind', storm: 'fa-cloud-bolt', snow: 'fa-snowflake', smog: 'fa-smog', fog: 'fa-smog', flood: 'fa-water', downpour: 'fa-cloud-showers-heavy', rain: 'fa-cloud-rain', blackout: 'fa-plug-circle-xmark', heat: 'fa-temperature-high', cold: 'fa-snowflake', wind: 'fa-wind', cloud: 'fa-cloud' });
export const weatherIcon = (w) => (w?.spell?.state === 'ahead' ? 'fa-circle-question' : ICONS[w?.effect] ?? '');

/* Night City Weather rolls strange weather for a day with a start and an end of its own, and keeps it from the players until it starts (`announced`).
   So a day's record is not what the sky does all day: before it starts nobody is told what is coming, and once it is over the sky is clear. */
const UNIT = Object.freeze({ minutes: 60, hours: 3600, days: 86400 }), AHEAD = 'Strange weather';
/** When a day's strange weather starts and ends, in campaign time. Older records have no times: then it starts at midnight, as that module counts it. */
function spanOf(r) {
  const s = r?.strange; if (!s) return null; if (Number.isFinite(s.startTimestamp) && Number.isFinite(s.endTimestamp)) return { from: s.startTimestamp, to: s.endTimestamp };
  const [y, m, d] = r.date ? [r.date.year, r.date.month, r.date.day] : String(r.key ?? '').split(':').map(Number), from = Date.UTC(y, m, d + 1) / 1000, long = Number(s.amount) * (UNIT[s.unit] ?? NaN);
  return Number.isFinite(from) && Number.isFinite(long) ? { from, to: from + long } : null;
}
const inC = (f) => (Number.isFinite(Number(f)) ? (Number(f) - 32) * 5 / 9 : null);
const tempOf = (r, name) => { const over = { heat: { c: 38, how: 'over' }, cold: { c: 0, how: 'below' } }[/heat wave|cold snap/i.test(name) ? skyEffect(name) : '']; return over ?? (Number.isFinite(r?.celsius) ? { c: r.celsius, f: r.fahrenheit } : null); };
const told = (name, more = {}) => ({ name, kind: weatherKind(name), effect: skyEffect(name), temp: null, hot: false, spell: null, ...more });
/** A day's record as it stands at `now`; `day`: what that day was like, over or not. `spell`: { name, state: 'ahead' | 'now' | 'over', from, to }; what is ahead has no name in `name`. */
function ofRecord(r, now, day = false) {
  const name = String(r.condition), span = spanOf(r); const hot = r.temperature === 'Hot'; if (!r.strange) return told(name, { temp: tempOf(r, name), hot });
  const at = Number.isFinite(now) && span ? (now < span.from ? 'ahead' : now < span.to ? 'now' : 'over') : r.strange.announced === false ? 'ahead' : 'now', spell = { name, state: at, from: span?.from ?? null, to: span?.to ?? null };
  if (at === 'ahead') return told(AHEAD, { kind: 'clear', effect: '', temp: tempOf(r, ''), hot, spell }); if (at === 'over' && !day) return told(`${name} (over)`, { kind: 'clear', effect: '', temp: tempOf(r, ''), hot, spell });
  return told(name, { temp: tempOf(r, name), spell });
}
function ofCrew(crew, clock) { const day = crew?.[clock.iso], b = day?.[clock.hour >= 6 && clock.hour < 20 ? 'day' : 'night'] ?? day?.day; return b?.name ? told(String(b.name), { temp: Number.isFinite(b.temperature) ? { c: inC(b.temperature), f: b.temperature } : null }) : null; }
/**
 * The weather at this moment. `nc` is Night City Weather's records (it also drives the effects on the maps, so it wins); `crew` is Crew Tools'
 * forecast. `now`: campaign time in seconds. Strange weather that still goes on from a day before counts too. Null when neither has today.
 */
export function weatherNow({ nc, crew } = {}, clock, now = null) {
  if (!clock) return null;
  const today = nc?.[clock.nc], on = Number.isFinite(now) ? Object.values(nc ?? {}).filter((r) => r?.condition && r.strange).map((r) => [r, spanOf(r)]).filter(([, w]) => w && now >= w.from && now < w.to).sort((a, b) => b[1].from - a[1].from)[0]?.[0] : null;
  if (on) return { ...ofRecord(on, now), temp: tempOf(on, on.condition)?.how ? tempOf(on, on.condition) : tempOf(today ?? on, '') };
  return today?.condition ? ofRecord(today, now) : ofCrew(crew, clock);
}
/** The weather of one day, for the calendar. Nothing that has not started is named. */
export const weatherOn = ({ nc, crew } = {}, day, now = null) => (day ? (nc?.[day.nc]?.condition ? ofRecord(nc[day.nc], now, true) : ofCrew(crew, day)) : null);
/** "21°C", "over 38°C". */
export function tempText(t, celsius = true) { if (!t || !Number.isFinite(t.c)) return ''; const n = celsius ? Math.round(t.c) : Math.round(t.f ?? t.c * 9 / 5 + 32); return `${t.how ? `${t.how} ` : ''}${n}°${celsius ? 'C' : 'F'}`; }
/** "18:00 to 23:00", with the days once it is more than today. */
export function spanText({ from, to } = {}, now = null) {
  const a = clockOf(from), b = clockOf(to), n = clockOf(now) ?? a; if (!a || !b) return ''; const day = (c) => c.date.replace(/ \d+$/, '');
  return a.iso === b.iso && a.iso === n.iso ? `${a.time} to ${b.time}` : a.iso === b.iso ? `${day(a)}, ${a.time} to ${b.time}` : `${day(a)}, ${a.time} to ${day(b)}, ${b.time}`;
}

const PALETTE = {
  //       sky        glow       disc       far        mid        lit windows
  dusk: ['#2a0c18', '#ff4655', '#ff7a5c', '#6b1a2b', '#350f1a', .10],
  dawn: ['#3a1626', '#ff8a7a', '#ffc2a0', '#6d2a3a', '#381420', .05],
  day: ['#7a3a3c', '#ffa27a', '#ffd9b0', '#8a3f42', '#4a1c24', .015],
  night: ['#0a0712', '#3f1440', '#d9c2ff', '#251026', '#170a15', .20],
};
const DISC = { dusk: [710, 72, 50], dawn: [650, 82, 42], day: [710, 38, 22], night: [640, 34, 15] };

/** The skyline as an SVG string, 980 × 150. The same phase, weather and seed always give the same city. */
export function skySVG({ phase = 'dusk', kind = 'clear', effect = '', seed = 4171 } = {}) {
  const P = PALETTE[phase] ?? PALETTE.dusk, D = DISC[phase] ?? DISC.dusk;
  let s = seed % 2147483647 || 1; const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const lights = new Map(), masts = [];
  const layer = (min, max, wMin, wMax, lit, colour, mast = false) => {
    let d = 'M0 150', x = 0;
    while (x < 980) {
      const w = Math.round(wMin + r() * (wMax - wMin)), y = Math.round(150 - min - r() * (max - min));
      d += `V${y}H${x + w}`;
      if (mast && x > 440 && y < 82 && masts.length < 5) masts.push(`M${x + Math.round(w / 3)} ${y}v-22m0 8h7`);
      for (let a = x + 4; a < x + w - 5; a += 7) for (let b = y + 6; b < 146; b += 7) if (r() < lit) {
        const key = `${r() > .8 ? '#5ef6ff' : colour}|${r() > .5 ? '.8' : '.45'}`;
        lights.set(key, `${lights.get(key) ?? ''}M${a} ${b}h3v2h-3z`);
      }
      x += w;
    }
    return `${d}V150Z`;
  };
  const far = layer(45, 95, 16, 44, P[5] * .6, '#ff8a95', true), mid = layer(24, 74, 22, 60, P[5], '#ffb38a'), near = layer(4, 30, 30, 80, P[5] * .5, '#fcee0a');
  const glow = [0, 1, 2, 3, 4, 5, 6].map((i) => `<rect y="${52 + i * 14}" width="980" height="14" fill="${P[1]}" opacity="${(.05 + i * .07).toFixed(2)}"/>`).join('');
  const cuts = phase === 'dusk' ? [[62, 2], [72, 3], [83, 4], [95, 5]].map(([y, h]) => `<rect x="640" y="${y}" width="140" height="${h}" fill="${P[0]}" opacity=".55"/>`).join('') : '';
  // Everything above is drawn the same whatever the weather is, so it stays the same city. From here on: the weather.
  const E = effect || { rain: 'rain', haze: 'fog' }[kind] || '', far_ = [], over = [];
  const wide = (y, h, c, o) => `<rect y="${y}" width="980" height="${h}" fill="${c}" opacity="${o}"/>`;
  const falling = (n, dx, dy, c, o, cls = 'rcn-rain', w = 1) => { let d = ''; for (let i = 0; i < n; i++) { const x = Math.round(r() * 1000), y = Math.round(r() * 150); d += `M${x} ${y}l${dx} ${dy}M${x} ${y - 150}l${dx} ${dy}`; } return `<path class="${cls}" d="${d}" stroke="${c}" stroke-width="${w}" opacity="${o}" fill="none"/>`; };
  const specks = (n, c, o, cls) => { let d = ''; for (let i = 0; i < n; i++) { const x = Math.round(r() * 980), y = Math.round(r() * 150), k = r() > .6 ? 3 : 2; d += `M${x} ${y}h${k}v${k}h-${k}zM${x} ${y - 150}h${k}v${k}h-${k}z`; } return `<path class="${cls}" d="${d}" fill="${c}" opacity="${o}"/>`; };
  // A bank of fog: soft clouds side by side, drawn twice as wide as the sky, so it can drift round without a seam.
  let grads = ''; const bank = (id, c, y, ry, o, cls) => { grads += `<radialGradient id="rcn-g${id}"><stop offset="0" stop-color="${c}" stop-opacity="${o}"/><stop offset=".55" stop-color="${c}" stop-opacity="${(o * .62).toFixed(2)}"/><stop offset="1" stop-color="${c}" stop-opacity="0"/></radialGradient>`;
    const puffs = Array.from({ length: 7 }, (_, i) => [i * 140 + Math.round(r() * 60), y + Math.round((r() - .5) * 16), 130 + Math.round(r() * 70), ry + Math.round(r() * 12)]);
    return `<g class="rcn-fog ${cls}">${[-980, 0, 980].flatMap((dx) => puffs.map(([cx, cy, rx, h]) => `<ellipse cx="${cx + dx}" cy="${cy}" rx="${rx}" ry="${h}" fill="url(#rcn-g${id})"/>`)).join('')}</g>`; };
  const rising = (id, c, o) => { grads += `<linearGradient id="rcn-g${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${c}" stop-opacity="${(o * .35).toFixed(2)}"/><stop offset="1" stop-color="${c}" stop-opacity="${o}"/></linearGradient>`; return `<rect width="980" height="150" fill="url(#rcn-g${id})"/>`; };
  if (E === 'smog') { far_.push(rising('a', '#b98a62', .72), bank('b', '#d9b48a', 82, 26, .75, 'slow')); over.push(rising('c', '#8f6a50', .5), bank('d', '#cfa67e', 112, 30, .8, 'quick'), bank('e', '#e3c39c', 146, 26, .85, 'slow')); }
  else if (E === 'fog') { far_.push(rising('a', '#a893a0', .5), bank('b', '#c9b7c2', 88, 22, .6, 'slow')); over.push(bank('d', '#bfaab6', 122, 26, .62, 'quick'), bank('e', '#d8c8d2', 148, 22, .7, 'slow')); }
  else if (E === 'dust') { far_.push(rising('a', '#b5662e', .7)); over.push(bank('d', '#d98a45', 104, 34, .6, 'quick'), falling(70, 26, 2, '#ffc58a', .4, 'rcn-gust')); }
  else if (E === 'ash') { far_.push(rising('a', '#4c4148', .75)); over.push(bank('d', '#6b5d64', 110, 30, .6, 'slow'), specks(90, '#cfc3c8', .6, 'rcn-snow')); }
  else if (E === 'radiation') { far_.push(rising('a', '#7f9a1e', .55)); over.push(bank('d', '#c8ff3e', 128, 24, .34, 'quick'), falling(50, 30, 3, '#d6ff6b', .45, 'rcn-gust')); }
  else if (E === 'acid') { far_.push(rising('a', '#5f7a1c', .42)); over.push(falling(130, -4, 13, '#b8ff5e', .5)); }
  else if (E === 'blood') { far_.push(rising('a', '#8a0f1c', .5)); over.push(falling(130, -4, 13, '#ff3b4e', .6)); }
  else if (E === 'rain') over.push(falling(110, -4, 13, '#5ef6ff', .32));
  else if (E === 'downpour') { far_.push(wide(0, 150, '#0a0d18', .35)); over.push(falling(230, -6, 17, '#8ff8ff', .42)); }
  else if (E === 'flood') { over.push(falling(170, -5, 15, '#8ff8ff', .36), wide(132, 18, '#0d3a44', .85), '<path class="rcn-gust" d="M20 138h60M160 143h90M330 137h50M470 144h110M660 139h70M800 143h80" stroke="#5ef6ff" stroke-width="1" opacity=".55" fill="none"/>'); }
  else if (E === 'storm') { far_.push(wide(0, 150, '#06040c', .5), '<path class="rcn-bolt" d="M560 0l-14 34h11l-18 40M842 0l12 28h-10l16 36" stroke="#e9f6ff" stroke-width="2" fill="none"/><rect class="rcn-bolt" width="980" height="150" fill="#cfe8ff" fill-opacity=".16"/>'); over.push(falling(210, -7, 17, '#8ff8ff', .4)); }
  else if (E === 'snow') { far_.push(rising('a', '#8fa3b8', .3)); over.push(specks(120, '#ffffff', .75, 'rcn-snow')); }
  else if (E === 'cold') { far_.push(rising('a', '#6f9fc0', .34)); over.push(specks(26, '#dff6ff', .7, 'rcn-snow')); }
  else if (E === 'heat') { far_.push(`<circle cx="${D[0]}" cy="${D[1]}" r="${D[2] * 1.7}" fill="#ffb347" opacity=".28"/>`, rising('a', '#ff7a2e', .4)); over.push(bank('d', '#ffb066', 140, 16, .3, 'quick')); }
  else if (E === 'wind') over.push(falling(46, 30, 1, '#e8c9cd', .3, 'rcn-gust'));
  else if (E === 'cloud') far_.push(bank('b', '#1b1018', 22, 26, .85, 'slow'));
  else if (E === 'blackout') { lights.clear(); far_.push(wide(0, 150, '#000', .3)); }
  return `<svg viewBox="0 0 980 150" preserveAspectRatio="xMaxYMid slice" aria-hidden="true">${grads ? `<defs>${grads}</defs>` : ''}<rect width="980" height="150" fill="${P[0]}"/>${glow}`
    + `<circle cx="${D[0]}" cy="${D[1]}" r="${D[2]}" fill="${P[2]}"/>${cuts}<path d="${far}" fill="${P[3]}"/><path class="rcn-masts" d="${masts.join('')}" stroke="#ff4655" stroke-width="1.5" fill="none"/>${far_.join('')}`
    + `<path d="${mid}" fill="${P[4]}"/><path d="${near}" fill="#0b0608"/>`
    + [...lights].map(([key, d]) => { const [c, o] = key.split('|'); return `<path d="${d}" fill="${c}" opacity="${o}"/>`; }).join('')
    + `${over.join('')}</svg>`;
}

const STATES = ['needs', 'waiting', 'deal'], TONES = ['yellow', 'green', 'amber', 'cyan', 'purple', 'red'];
const toneOf = (t) => (TONES.includes(t) ? t : null);
/** A row's bar: `{ from, to }` in campaign time, or `{ value }` from 0 to 1. */
const cleanBar = (b) => (Number.isFinite(b?.value) ? { value: b.value } : Number.isFinite(b?.from) && Number.isFinite(b?.to) && b.to > b.from ? { from: b.from, to: b.to } : null);
/** How full that bar is at this moment, 0 to 1. */
export const filled = (bar, now) => (bar ? Math.min(1, Math.max(0, 'value' in bar ? bar.value : (now - bar.from) / (bar.to - bar.from))) : null);
/** One task row as the console keeps it, or null when an app hands over something unusable. */
export function cleanRow(appId, row) {
  if (!row || !row.id || !row.title || !STATES.includes(row.state) || typeof row.open !== 'function') return null;
  return { appId, id: String(row.id), state: row.state, title: String(row.title), detail: String(row.detail ?? ''), action: String(row.action ?? 'Open'), open: row.open,
    actorId: row.actorId ?? null, icon: row.icon ? String(row.icon) : null, extra: (row.extra ?? []).filter((x) => x?.label && typeof x.run === 'function').map((x) => ({ ...x, tone: toneOf(x.tone) })), tone: toneOf(row.tone),
    waitsOn: row.waitsOn ? String(row.waitsOn) : '', bar: cleanBar(row.bar), steps: (Array.isArray(row.steps) ? row.steps : []).filter((s) => s?.label).map((s) => ({ label: String(s.label), state: ['done', 'now'].includes(s.state) ? s.state : 'todo' })) };
}
/** Rows by state. The active character's rows come first; the order an app gave is kept inside that. */
export function arrange(rows, activeId = null) {
  const mine = (r) => (!r.actorId || !activeId || r.actorId === activeId ? 0 : 1);
  const pick = (state) => rows.map((r, i) => [r, i]).filter(([r]) => r.state === state).sort((a, b) => mine(a[0]) - mine(b[0]) || a[1] - b[1]).map(([r]) => r);
  return { needs: pick('needs'), waiting: pick('waiting'), deals: pick('deal') };
}
/** How many rows need this user, by app. */
export const countNeeds = (rows) => rows.reduce((n, r) => (r.state === 'needs' ? n.set(r.appId, (n.get(r.appId) ?? 0) + 1) : n), new Map());

/** "Ivars", "Ivars and Sess", "Ivars, Sess and Torque", "Ivars, Sess and 3 more". */
export function names(list, max = 3) {
  if (list.length <= 1) return list[0] ?? '';
  if (list.length <= max) return `${list.slice(0, -1).join(', ')} and ${list.at(-1)}`;
  return `${list.slice(0, max - 1).join(', ')} and ${list.length - max + 1} more`;
}
export const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/* ---------------- Night City today: a few lines for everyone ---------------- */
export const FEED_TAGS = Object.freeze(['Screamsheet', 'NCPD', 'Warning', 'Corp wire', 'Street talk', 'Rumour']);
export const FEED_KEEP = 12;
/** A saved feed as it may be shown: whole lines only, newest first, a dozen at most. `at` is campaign time. */
export function cleanFeed(list) {
  return (Array.isArray(list) ? list : []).filter((l) => l && typeof l.id === 'string' && l.id && typeof l.text === 'string' && l.text.trim())
    .map((l) => ({ id: l.id, tag: String(l.tag ?? '').trim().slice(0, 24) || FEED_TAGS[0], text: l.text.trim().slice(0, 200), at: Number.isFinite(l.at) ? l.at : null }))
    .sort((a, b) => (b.at ?? 0) - (a.at ?? 0)).slice(0, FEED_KEEP);
}
/** With one more line. A line posted at the same moment as another stands above it. */
export const addFeed = (list, line) => cleanFeed([line, ...cleanFeed(list).filter((l) => l.id !== line?.id)]);
export const dropFeed = (list, id) => cleanFeed(list).filter((l) => l.id !== id);
/** When a line was posted, as the feed says it: the time on the same campaign day, the day and month before that. */
export function feedWhen(at, now) { const a = clockOf(at), n = clockOf(now); return !a ? '' : n && a.iso === n.iso ? a.time : a.date.replace(/ \d{4}$/, ''); }
/** The colour a kind of line wears. */
export const feedTone = (tag) => (/rumou?r|street|whisper/i.test(tag) ? 'purple' : /weather/i.test(tag) ? 'soft' : /ncpd|police|badge/i.test(tag) ? 'cyan' : 'red');

/* ---------------- The tabs, in one's own order and colours ---------------- */
const HEX = /^#[0-9a-f]{6}$/i;
/** What a user saved about their tabs: { order: [id], colours: { id: '#rrggbb' } }. */
export function cleanTabs(raw) {
  const order = [...new Set((Array.isArray(raw?.order) ? raw.order : []).filter((x) => typeof x === 'string' && x))].slice(0, 60);
  return { order, colours: Object.fromEntries(Object.entries(raw?.colours && typeof raw.colours === 'object' ? raw.colours : {}).filter(([, c]) => HEX.test(c)).map(([id, c]) => [id, c.toLowerCase()])) };
}
/** Ids in the saved order. One that was never moved (a module that is new) stands behind the one it stands behind by default. */
export function sortTabs(ids, order = []) {
  const out = order.filter((id) => ids.includes(id));
  ids.forEach((id, i) => { if (out.includes(id)) return; const before = ids.slice(0, i).reverse().find((x) => out.includes(x)); out.splice(before === undefined ? 0 : out.indexOf(before) + 1, 0, id); });
  return out;
}
/** The order with one tab put in front of another (`null`: at the end). */
export function moveTab(ids, id, before = null) { if (!ids.includes(id) || id === before) return [...ids]; const out = ids.filter((x) => x !== id), i = before === null ? -1 : out.indexOf(before); out.splice(i < 0 ? out.length : i, 0, id); return out; }
