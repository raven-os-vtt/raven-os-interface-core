/**
 * deck-people.js — Contacts (a player) and Cast (a GM) in Deck: a list beside one person, and in a narrow window the list first and
 * then the person, with a way back. The list, the card, the editor and everything they do are the ones in contacts-ui.js; here they
 * only get their place, and on top of a player's list what other modules add (`contacts.sections`): looking for a new contact.
 */
import { sectionsFor } from './contacts.js';
import { deckPeople } from './contacts-ui.js';
import { filled } from './console-core.js';

const esc = (t) => foundry.utils.escapeHTML(String(t ?? ''));
const fa = (cls) => `<i class="${esc(cls)}" aria-hidden="true"></i>`;
const state = { reading: false, open: new Set() };
export const reading = () => state.reading;
/** The page is about to be opened: from the dock on its list, from anywhere else (a conversation, a new contact) on the person. */
export const arrive = (onList) => { state.reading = !onList; };

function block(b, ui) {
  const open = state.open.has(b.id), now = Number(game.time?.worldTime) || 0;
  const item = (x, i) => { const full = filled(x.bar, now); return `<div class="dp-item${x.off ? ' off' : ''}"><div class="tx"><b>${esc(x.label)}</b>${x.detail ? `<small>${esc(x.detail)}</small>` : ''}${full === null ? '' : `<span class="deck-fill"><i style="width:${Math.max(2, Math.round(full * 100))}%"></i></span>`}</div>${x.run && x.action ? ui.button(`block:${b.id}:${i}`, x.run, 'deck-btn cyan', esc(x.action), x.off ? 'disabled' : '') : ''}</div>`; };
  const busy = b.items.filter((x) => x.pinned), rest = b.items.filter((x) => !x.pinned);
  return `<section class="dp-block">${busy.map((x) => item(x, b.items.indexOf(x))).join('')}${rest.length ? `${ui.button(`more:${b.id}`, () => { if (!state.open.delete(b.id)) state.open.add(b.id); ui.redraw(); }, 'dp-more', `${fa('fa-solid fa-magnifying-glass')}<span><b>${esc(b.title)}</b>${b.hint ? `<small>${esc(b.hint)}</small>` : ''}</span>${fa(`fa-solid ${open ? 'fa-chevron-up' : 'fa-chevron-down'}`)}`, `aria-expanded="${open}"`)}${open ? `<div class="dp-items">${b.note ? `<p class="dk-note">${esc(b.note)}</p>` : ''}${rest.map((x) => item(x, b.items.indexOf(x))).join('')}</div>` : ''}` : ''}</section>`;
}
function around(base, ctx, ui) {
  // Picking somebody in the list also brings them to the front in a narrow window.
  const hands = { ...ui, button: (key, run, ...rest) => ui.button(key, /^pick:/.test(key) ? () => { state.reading = true; return run(); } : run, ...rest) };
  const [main, side] = base(ctx, hands), more = ctx.isGM || !ctx.actor ? '' : sectionsFor(ctx.actor).map((b) => block(b, ui)).join('');
  const back = ui.button('people:list', () => { state.reading = false; ui.redraw(); }, 'deck-back', `${fa('fa-solid fa-chevron-left')}<span>Everybody</span>`);
  return [`${more}${main}`, side ? `${back}${side}` : `<div class="dm-none">${fa('fa-solid fa-address-book')}<h2>${ctx.isGM ? 'Nobody picked' : 'No contacts yet'}</h2><p>${ctx.isGM ? 'Pick somebody, or add a new person.' : 'When somebody gets in touch, their number shows up here.'}</p></div>`];
}
export const startPeople = () => deckPeople(around, (someone) => arrive(!someone));
export const stopPeople = () => deckPeople(null);
