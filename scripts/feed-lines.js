/**
 * feed-lines.js — lines for "Night City today" that a GM can have made up at the click of a button. Small talk of the city: nothing here
 * names a person of the campaign, kills anyone the players know, or promises something that a GM would have to play. Places are the
 * districts of 2045 (Core p.283, Night City Atlas). Pure functions, covered by tests/feed.test.mjs.
 */
const SLOTS = {
  place: ['the Glen', 'Little Europe', 'Upper Marina', 'Little China', 'the University District', 'Old Japantown', 'South Night City', 'Watson', 'Kabuki', 'Charter Hill', 'Heywood', 'Santo Domingo', 'Pacifica', 'Rancho Coronado', 'the Reclamation Zone', 'the Old Combat Zone'],
  rough: ['the Old Combat Zone', 'South Night City', 'the edge of the Hot Zone', 'the Reclamation Zone', 'the back streets of Kabuki', 'the Heywood docks'],
  time: ['until midnight', 'until dawn', 'for the rest of the day', 'until further notice', 'until the weekend'],
  many: ['Three', 'Four', 'Five', 'Six', 'A dozen'], few: ['two', 'three', 'four', 'five'],
  food: ['kibble', 'SCOP burgers', 'vat-grown shrimp', 'instant noodles', 'real coffee', 'canned peaches'],
  goods: ['smartgun links', 'burner Agents', 'medical-grade foam', 'cyberdeck parts', 'armorjack', 'boxes of heavy pistol ammo', 'cargo drones', 'replacement cyberoptics'],
  thing: ['a locked fridge', 'a crate of cyberarms', 'a delivery drone', 'half a vending machine', 'an unmarked briefcase', 'a very angry goat', 'a coffin full of noodles'],
  crowd: ['Boosters', 'Two poser gangs', 'Dockworkers', 'Off-duty rent-a-cops', 'Rival food carts', 'Rockerboy fans'],
  corp: ['Biotechnica', 'Petrochem', 'SovOil', 'Ziggurat', 'Zhirafa', 'Rocklin', 'Continental Brands', 'Network 54'],
  color: ['pink', 'matte black', 'gold', 'bright green', 'chrome'], car: ['compact groundcar', 'van', 'high performance groundcar', 'roadbike', 'delivery truck'],
  who: ['a woman in a white raincoat', 'a man with chrome teeth', 'a kid with a cargo drone', 'somebody with corp plates', 'a fixer nobody can name', 'two nomads with cash'],
  spot: ['a noodle bar', 'a parking garage', 'the back room of a laundromat', 'a cube hotel', 'a closed arcade', 'a rooftop garden'], eb: ['50eb', '100eb', '200eb', '500eb'],
};
const LINES = {
  Screamsheet: ['Tanker stuck at the port. CHOOH2 prices climb across {place}.', '{crowd} brawl over {thing} in {place}. Nobody will say who started it.', 'Power back on in {place} after nine hours. Residents bill the city, city bills the residents.', 'Landlords in {place} raise cube rents again. "Air is extra," says a spokesman.',
    'Queues round the block in {place} as {food} run out.', 'Sinkhole swallows a {color} {car} in {place}. The driver is fine, and suing.', 'Night Market shut down in {place}. It reopened an hour later, one street over.', '{many} hurt as a stage collapses mid-song in {place}. The band played on.'],
  NCPD: ['Checkpoint on the main road into {place} {time}. Have your ID ready.', 'Two blocks of {place} are closed after shots fired overnight.', 'Officers seek the driver of a {color} {car} last seen in {place}. Reward: {eb}.', 'Seized goods go to auction on Friday. Lots include {goods} and {thing}.',
    'Curfew for unlicensed vehicles in {place} {time}.', 'Response times in {rough} are currently "best effort".', 'Found in {place}: {thing}. The owner may collect it at the precinct, with a lawyer.'],
  Warning: ['NCART tunnel under {place} is flooded. Take the bus, or a boat.', 'Do not drink the tap water in {place} {time}.', 'Bad batch of street drugs going round {place}. If it glows, leave it.', 'Loose cargo drone over {place}. It is armed. Nobody has claimed it.', 'Stay away from {rough} tonight. {crowd} are out in numbers.',
    'Pickpockets working the crowds in {place}. Check your Agent.', 'Air quality in {place} is "chewable". Filters recommended {time}.'],
  'Corp wire': ['{corp} denies everything. No questions were asked.', '{corp} opens a clinic in {place}. First visit free, second one is not.', '{corp} recalls {goods} after "unplanned warmth".', 'Hiring day at {corp} in {place}. Bring your own chair.', '{corp} buys a whole street in {place} and renames it after itself.', 'Shares in {corp} drop. So does part of their sign, on {place}.',
    '{corp} thanks its night shift for {few} days without an incident.'],
  'Street talk': ['Best {food} in the city this week: a cart in {place}, no sign, pay in cash.', 'Somebody painted every camera in {place} {color}. Nobody minds.', '{crowd} have a truce in {place} {time}. Enjoy the quiet.', 'Free show tonight on a rooftop in {place}. Bring your own lights.', 'A {color} {car} has been parked in {place} for a week. People are placing bets.',
    'The vending machine by the station in {place} gives {food} for free, if you hit it right.'],
  Rumour: ['Someone in {place} is buying all the {goods} they can get, and paying double.', 'They say {who} is asking questions in {place}. Friendly ones, so far.', 'There is a door in {spot} in {place} that wasn\'t there last week.', '{who} pays {eb} for a quiet delivery to {place}. No names.', 'A convoy came in without plates last night. It went to {rough} and did not come out.',
    'Word is that {corp} lost something small in {place}, and wants it back badly.', 'Ask in {spot} in {place} about the {goods}. Do not say who sent you.'],
};
export const GENERATED = Object.freeze(Object.keys(LINES));
const pick = (list, rand) => list[Math.min(list.length - 1, Math.floor(rand() * list.length))];
/** Fill one pattern in. The same slot twice in a line gives two different words. */
function fill(pattern, rand) {
  const used = new Set();
  const text = pattern.replace(/\{(\w+)\}/g, (_, slot) => { const left = SLOTS[slot].filter((w) => !used.has(w)), w = pick(left, rand); used.add(w); return w; });
  return text.replace(/^[a-z]/, (c) => c.toUpperCase()).replace(/([.?!] )([a-z])/g, (_, a, c) => a + c.toUpperCase());
}
/** One line: { tag, text }. `tag`: only of that kind. `taken`: what the feed says now; its kind of line is not repeated while others are left. */
export function randomLine({ tag = '', taken = [], rand = Math.random } = {}) {
  const have = new Set(taken.map((l) => l.text)), last = taken[0]?.tag, kinds = LINES[tag] ? [tag] : GENERATED.filter((k) => k !== last);
  let line = null;
  for (let i = 0; i < 12; i++) { const kind = pick(kinds, rand); line = { tag: kind, text: fill(pick(LINES[kind], rand), rand) }; if (!have.has(line.text)) break; }
  return line;
}
/** For the tests: every pattern, and the words it may take. */
export const _all = { LINES, SLOTS };
