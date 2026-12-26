/**
 * console-feed.js — "Night City today": a short list of lines for everyone, beside Home. A GM posts one in a few words (a
 * screamsheet headline, a rumour); the weather writes itself in console.js. One world setting, newest first, a dozen at most.
 * Another module posts with `api.console.post({ tag, text })` in a GM's browser.
 */
import { cleanFeed, addFeed, dropFeed, FEED_TAGS } from './console-core.js';
import { randomLine } from './feed-lines.js';

const ID = 'raven-os-interface-core';
const esc = (t) => foundry.utils.escapeHTML(String(t ?? ''));

export function registerFeed(onChange) { game.settings.register(ID, 'feed', { scope: 'world', config: false, type: Array, default: [], onChange }); }
export const feed = () => { try { return cleanFeed(game.settings.get(ID, 'feed')); } catch { return []; } };

/** Put a line on the feed. Gives its id, or null when there was nothing to say. */
export async function post({ tag = FEED_TAGS[0], text } = {}) {
  if (!game.user.isGM) throw new Error('Only a GM can post to Night City today.');
  const said = String(text ?? '').trim(); if (!said) return null;
  const line = { id: foundry.utils.randomID(), tag: String(tag ?? '').trim() || FEED_TAGS[0], text: said, at: Number(game.time?.worldTime) || null };
  await game.settings.set(ID, 'feed', addFeed(feed(), line)); return line.id;
}
export async function unpost(id) { if (!game.user.isGM) throw new Error('Only a GM can take a line off.'); await game.settings.set(ID, 'feed', dropFeed(feed(), id)); }

/** Make a line up and post it. Gives the status line for the console. */
export async function generate() { const l = randomLine({ taken: feed() }); await post(l); return `Posted: ${l.text}`; }

/** Ask a GM for a line. Gives the status line for the console. */
export async function postDialog() {
  const data = await foundry.applications.api.DialogV2.prompt({ window: { title: 'Post to Night City today', icon: 'fa-solid fa-newspaper' }, classes: ['ros'], position: { width: 460 }, rejectClose: false,
    content: `<div class="ros-root ros-pad rcn-form"><label>What kind of line<select name="tag">${FEED_TAGS.map((t) => `<option>${esc(t)}</option>`).join('')}<option value="">Something else…</option></select></label>
      <label>Or your own word for it (optional)<input type="text" name="own" maxlength="24" placeholder="Biotechnica" autocomplete="off"></label>
      <label>What it says<textarea name="text" rows="3" maxlength="200" placeholder="NCPD closes two blocks of the Glen after shots fired overnight." autofocus></textarea></label>
      <button type="button" class="ros-btn small set" data-roll><i class="fa-solid fa-dice" aria-hidden="true"></i> Make one up</button>
      <p class="ros-note">Every player sees it beside their Home, with the campaign time. A dozen lines are kept.</p></div>`,
    render: (_ev, dialog) => { const root = dialog.element ?? dialog, f = (n) => root.querySelector(`[name="${n}"]`); root.querySelector('[data-roll]')?.addEventListener('click', () => { const l = randomLine({ tag: f('tag').value, taken: feed() }); f('tag').value = l.tag; f('text').value = l.text; }); },
    ok: { label: 'Post', class: 'ros-go', callback: (_ev, b) => { const f = b.form.elements; return { tag: f.own.value.trim() || f.tag.value, text: f.text.value }; } } });
  if (!data) return null;
  return (await post(data)) ? 'Posted to Night City today.' : 'Nothing was posted: the line was empty.';
}
