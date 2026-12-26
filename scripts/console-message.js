/**
 * console-message.js — a GM's line to one or more players. It shows as a card on top of everything on their main screen and stays
 * until they close it, and it is kept with the messages on their Home. Combat Tools' HUD, where it is on, flashes the line too:
 * on its own that was easy to miss, because its line lies behind an open window and goes away by itself.
 * The player's browser answers when the card is up, so the GM hears whether it really arrived.
 */
const ID = 'raven-os-interface-core', CHANNEL = `module.${ID}`, MOST = 3;
const waiting = new Map();
let keep = () => {};

function card({ text, from }) {
  let box = document.getElementById('rcn-comms');
  if (!box) { box = document.createElement('div'); box.id = 'rcn-comms'; box.setAttribute('role', 'log'); box.setAttribute('aria-live', 'assertive'); document.body.append(box); }
  const el = document.createElement('div'); el.className = 'rcn-comm';
  const head = document.createElement('b'), line = document.createElement('p'), shut = document.createElement('button');
  head.textContent = from || 'Incoming message'; line.textContent = text;
  shut.type = 'button'; shut.textContent = 'Got it'; shut.addEventListener('click', () => { el.remove(); if (!box.children.length) box.remove(); });
  el.append(head, line, shut); box.append(el);
  while (box.children.length > MOST) box.firstElementChild.remove();
}
function receive(data, senderId) {
  if (!data || !Array.isArray(data.to) || !data.to.includes(game.user.id)) return;
  if (data.kind === 'got') { waiting.get(data.id)?.(data.by); return; }
  if (data.kind !== 'message' || typeof data.text !== 'string' || !data.text.trim()) return;
  if (senderId && !game.users.get(senderId)?.isGM) return;
  const text = data.text.slice(0, 200);
  card({ text }); keep({ from: 'GM', text });
  if (data.sender) game.socket.emit(CHANNEL, { kind: 'got', id: data.id, to: [data.sender], by: game.user.id });
}
/** Send a line. Resolves to the ids of the users whose browser showed it. */
export async function sendMessage({ to, text, patience = 2500 }) {
  if (!game.user.isGM) throw new Error('Only a GM can send this.');
  const id = foundry.utils.randomID(), got = new Set();
  const all = new Promise((done) => { waiting.set(id, (by) => { got.add(by); if (to.every((u) => got.has(u))) done(); }); setTimeout(done, patience); });
  game.socket.emit(CHANNEL, { kind: 'message', id, to, text, sender: game.user.id });
  try { game.modules.get('pneuma-combattools')?.api?.hud?.send?.({ source: ID, text, mode: 'flash', recipients: to }); } catch (e) { console.warn(`${ID} | HUD message`, e); }
  await all; waiting.delete(id); return [...got];
}
/** `onLine` keeps a line with the messages on Home. */
export function startMessages(onLine) { keep = onLine; game.socket.on(CHANNEL, receive); }
