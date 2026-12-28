/**
 * console-message.js — a GM's line to one or more players. It shows as a card on top of everything on their main screen and stays
 * until they close it, and it is kept with the messages on their Home. Combat Tools' HUD, where it is on, flashes the line too:
 * on its own that was easy to miss, because its line lies behind an open window and goes away by itself.
 * The player's browser answers when the card is up, so the GM hears whether it really arrived.
 * A line can come from someone in the cast. Who that is to this player, their own contacts say (`speaker`): a name and a face, or an unknown number.
 */
import { play } from './signals.js';

const ID = 'raven-os-interface-core', CHANNEL = `module.${ID}`, MOST = 3;
const waiting = new Map();
let keep = () => {}, speaker = () => null, rings = () => false, picked = () => {};
/** Contacts tells who a person is to this player: { name, img, reply, reading }, or null when the player has no character to be written to. */
export function speaksAs(fn) { speaker = fn; }
/**
 * A line that comes as a call. `ring({ person, text, who, answered })` shows it and gives true, or false when it can't (then it is a card like any
 * other). It calls `answered(yes)` once. `heard(person, userId, yes)`: the GM who called learns whether the player picked up.
 */
export function ringsWith(ring, heard) { rings = ring; picked = heard; }

/** The reader opened the conversation with this person: their cards have done their job. */
export function clearCards(person) { const box = document.getElementById('rcn-comms'); for (const el of box?.querySelectorAll('.rcn-comm') ?? []) if (el.dataset.person === person) el.remove(); if (box && !box.children.length) box.remove(); }
function card({ text, from, img, reply, person = '' }) {
  let box = document.getElementById('rcn-comms');
  if (!box) { box = document.createElement('div'); box.id = 'rcn-comms'; box.setAttribute('role', 'log'); box.setAttribute('aria-live', 'assertive'); document.body.append(box); }
  const el = document.createElement('div'); el.className = 'rcn-comm'; el.dataset.person = person;
  const head = document.createElement('b'), line = document.createElement('p'), shut = document.createElement('button');
  head.textContent = from || 'Incoming message'; line.textContent = text;
  const away = () => { el.remove(); if (!box.children.length) box.remove(); }, does = document.createElement('div'); does.className = 'does';
  shut.type = 'button'; shut.textContent = 'Got it'; shut.addEventListener('click', away);
  if (reply) { const back = document.createElement('button'); back.type = 'button'; back.className = 'reply'; back.textContent = 'Reply'; back.addEventListener('click', () => { away(); reply(); }); does.append(back); }
  does.append(shut);
  if (img) { const face = document.createElement('img'); face.src = img; face.alt = ''; el.classList.add('faced'); el.append(face); }
  el.append(head, line, does); box.append(el);
  while (box.children.length > MOST) box.firstElementChild.remove();
}
function receive(data, senderId) {
  if (!data || !Array.isArray(data.to) || !data.to.includes(game.user.id)) return;
  if (data.kind === 'got') { waiting.get(data.id)?.(data.by); return; }
  if (data.kind === 'picked') { if (game.user.isGM && typeof data.person === 'string') picked(data.person, data.by, data.yes === true); return; }
  if (data.kind !== 'message' || typeof data.text !== 'string' || !data.text.trim()) return;
  if (senderId && !game.users.get(senderId)?.isGM) return;
  const text = data.text.slice(0, 200);
  const who = typeof data.person === 'string' && data.person ? speaker(data.person) ?? { name: 'Unknown number' } : null;
  // A person's line is kept in the conversation with them, which Home shows by itself. Only what has no conversation is kept here.
  const answered = (yes) => { if (data.sender) game.socket.emit(CHANNEL, { kind: 'picked', to: [data.sender], by: game.user.id, person: data.person, yes }); };
  const wanted = data.call === true && who, called = wanted && rings({ person: data.person, text, who, answered });
  if (wanted && !called) answered(false); // on the phone already: it is a card like any other
  if (!called && !who?.reading && document.documentElement.classList.contains('ros-deck')) play('message');
  if (!called && !who?.reading) card({ text, from: who?.name, img: who?.img, reply: who?.reply, person: who ? data.person : '' });
  if (!who?.reply) keep({ from: who?.name ?? 'GM', text });
  if (data.sender) game.socket.emit(CHANNEL, { kind: 'got', id: data.id, to: [data.sender], by: game.user.id });
}
/** Send a line. Resolves to the ids of the users whose browser showed it. */
export async function sendMessage({ to, text, person = '', call = false, patience = 2500 }) {
  if (!game.user.isGM) throw new Error('Only a GM can send this.');
  const id = foundry.utils.randomID(), got = new Set();
  const all = new Promise((done) => { waiting.set(id, (by) => { got.add(by); if (to.every((u) => got.has(u))) done(); }); setTimeout(done, patience); });
  game.socket.emit(CHANNEL, { kind: 'message', id, to, text, person, call, sender: game.user.id });
  // The HUD would give away what a caller says before anybody picked up.
  if (!call) try { game.modules.get('pneuma-combattools')?.api?.hud?.send?.({ source: ID, text, mode: 'flash', recipients: to }); } catch (e) { console.warn(`${ID} | HUD message`, e); }
  await all; waiting.delete(id); return [...got];
}
/** `onLine` keeps a line with the messages on Home. */
export function startMessages(onLine) { keep = onLine; game.socket.on(CHANNEL, receive); }
