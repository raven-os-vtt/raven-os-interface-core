# RAVEN//OS — Interface Core

The shared RAVEN//OS look for **Cyberpunk RED** (RED-Core) on **Foundry VTT V13**. Each player can switch it on for RED's sheets, dialogs, chat cards and item browser on their own screen, and other modules can use its styles.

![A character sheet with the RAVEN//OS look](.github/images/character-sheet.png)

## Install

In Foundry: **Add-on Modules → Install Module**, paste this manifest URL, then enable the module in your world:

```
https://github.com/raven-os-vtt/raven-os-interface-core/releases/latest/download/module.json
```

Needs Foundry VTT V13 and Cyberpunk RED-Core 0.93.x (tested on 13.351 + 0.93.2). Nothing else is required. Updates arrive through Foundry's normal **Update** button.

## For players: the RED skin

**Quickest way:** Configure Settings → RAVEN//OS — Interface Core → **Turn RAVEN//OS on or off** → **Turn all on**. That switches on every part below and, if you use Pneuma's Visual Tools, sets it to match: chat cards **Cyberpunk Minimal**, and **RAVEN//OS** themes for its Windows, Sidebar and Canvas controls (saved in your own Visual Tools theme list, so you can also pick them there later). **Turn all off** switches everything off and puts your Visual Tools settings back, except any you changed yourself in the meantime. You can also switch single parts on or off in that window. Visual Tools' Cyberpunk RED palette is never changed.

<img src=".github/images/setup-window.png" alt="The RAVEN//OS setup window" width="300"> <img src=".github/images/chat-cards.png" alt="Chat cards: normal rolls cyan, a rolled 10 yellow" width="220">

**Or one part at a time:** Configure Settings → RAVEN//OS — Interface Core. Each switch gives one part of RED the RAVEN//OS look, on your screen only (off by default):

- Character sheets (characters, mooks, Black ICE, demons)
- Stash and shop sheets
- Item sheets
- Roll and prompt dialogs
- Chat cards (RED's own, and Pneuma Visual Tools' Cyberpunk Minimal skins)
- Item browser
- Crew Tools windows (Pneuma's Player Hub, GM Dashboard, payouts: colours and frame only)

Anything left off keeps RED's own Light or Dark theme. The skin only re-points RED's own `--cpr-*` colour variables on those windows and adds a window frame; it changes no RED template, data or behaviour.

## The console

One window that shows what needs you and opens everything else. Open it with the **RAVEN** button at the top left (in Pneuma's Crew Tools strip, or with the token controls when that strip isn't there), with **Shift + O**, or from Configure Settings. Its tabs open inside it, windows of other modules too; "Own window" takes one out. RAVEN//OS windows opened on their own have a "Back to RAVEN" button.

- **Players:** what needs you, what waits on someone else, money, downtime, load and loadout, ways to spend downtime, messages, and your base.
- **GMs:** Home shows the whole game at a glance: what needs you, what is open and yours to step into, the crews, what is coming up. **Crew HQ** has every player and the base (power, alarm, vote). **Calendar** shows the campaign month with Simple Calendar's notes and the weather; add notes and move the clock there.
- **Payouts (GM):** Crew Tools' payout window gets buttons to tick everyone, no one or one crew.
- **The city in the header** follows the campaign clock and today's weather (Night City Weather, else Crew Tools' forecast).
- **Quick tabs:** the row under the RAVEN//OS button opens up to five tabs straight away. Point at a tab in the console and use its pin to choose which.
- **On a second screen:** with the [PopOut!](https://github.com/League-of-Foundry-Developers/fvtt-module-popout) module, the button in the console's title bar gives it a browser window of its own. Its tabs and the dialogs they open stay in that window, and Escape on the main screen leaves it alone. Character sheets, item sheets and the city map open on the main screen.
- It keeps no records. Each part appears only when its module is active; none of them is required.

## Contacts: the people a character knows

Every character has a **Contacts** page in the console, and the GM has the **Cast**. A contact is a person, not a shop.

- **The GM adds someone** with just a name ("New person…"), or from an actor ("From an actor…", or drag one onto the page), and fills in the rest only if it matters: one line about them, the first thing they say, where you find them. The actor is their stat block. It gives them a name and a picture to start with; both can be changed, and several people can share one stat block.
- **Labels** say what they are: Fixer, Bartender, Tyger Claws. The usual ones are suggested and any other word works. A label does nothing by itself. Click the lock to **hide one**: then only the characters the GM lights it for see it. So one person can be a bartender to everybody and a Fixer to one.
- **Share contact with…** some characters, a whole crew or everyone. *Send their number*: "Unknown number" pops up on their screen, with a message; "Add contact" shows who it is. *They call*: the player's phone rings in the middle of the screen; whoever picks up sees who it is and what they say, and can add the contact. *They call, I play it*: it rings the same way, and the GM plays the call. A missed call waits under Needs you. *Put it straight in their contacts*: nothing pops up.
- **How things stand** is one word per character, set by the GM: New, Good, Trusted, Burned or Hostile. It is a cue for the table; nothing happens by itself.
- **A player can share a contact with a crewmate**, with no GM online. Only the number is passed on: the crewmate starts at New and sees the labels that are not hidden. Tick "Require GM approval when a player shares this contact" and it waits for the GM instead.
- **Message a player** (on the GM's Home, or "Message or call as them…" in the Cast): a line on the player's screen, as a message or as a call. It can come from nobody, from someone in the cast, or from **someone new**, who is put on the cast list on the spot. A player who has that contact sees their name and face, anyone else "Unknown number"; a tick puts the person in their contacts as well. The player can write back.
- **Conversations** stand with the person in the Cast, one line per character, with a box to answer in. "Has unread messages" shows only the people somebody is waiting for. **Auto-reply:** a line a person answers with by themselves, once, also with no GM online, and not in the hour after the GM wrote as them; the GM still sees what was written. **Being told** (a row under Needs you) can be switched off for everybody, by each GM for themselves, and set per person.
- **Preview their card as** shows the GM a person exactly as one character sees them. The GM's note is for the GM only.
- Players see only what their own character knows. That is the privacy of a character sheet, not secrecy: Foundry sends world settings and every actor to every browser, so someone who reads the data from the browser's console can find more.
- Nothing here is a service. A module that offers something through a person adds its own button to their card (`api.contacts.actions.register`, below).

## For module authors: using RAVEN//OS in your own module

Your module keeps its own code and IDs; Interface Core only gives it the look. Three steps:

**1. Depend on it** in your `module.json` (use `recommends` instead if your module should also work without it):

```json
"relationships": {
  "requires": [
    { "id": "raven-os-interface-core", "type": "module", "compatibility": { "minimum": "0.3.0" } }
  ]
}
```

**2. Put the `ros` class on your window**, and `ros-root` on your template's outer element:

```js
const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;
class MyApp extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    classes: ['ros', 'mymod'],            // 'ros' = RAVEN//OS look; 'mymod' = your own scope for your own CSS
    window: { title: 'RAVEN//OS — My Module' },
  };
  static PARTS = { main: { template: 'modules/my-module/templates/main.hbs' } };
}
```

```hbs
<div class="ros-root">
  <h3 class="ros-hd">Concert systems</h3>
  <div class="ros-row"><div class="top"><span class="nm">Stage lights</span><span class="where on">Online</span></div></div>
  <footer class="ros-bottom">
    <button type="button" class="ros-btn gear" data-action="start">Start set</button>
    <span class="ros-status">Ready.</span>
  </footer>
</div>
```

Dialogs and macros work the same way: `DialogV2.prompt({ classes: ['ros'], content: '<div class="ros-root ros-pad">…</div>' })`.

**3. Use the tokens for anything else.** Your own CSS (and UI you inject into RED's sheets or the token HUD) can use `var(--ros-red)`, `var(--ros-panel)`, `var(--ros-head)` and the rest, so a future colour change reaches you automatically. Don't copy the hex values.

Run `game.modules.get('raven-os-interface-core').api.showKit()` to see every component.

**Already have your own look?** Add the class `ros-shield` to your window (or to injected elements) instead. Interface Core then keeps Pneuma Visual Tools' window skin off it, so your module looks the same with or without that skin. It changes nothing when Visual Tools' skin is off or Interface Core isn't installed. If your module should still work without Interface Core, check `game.modules.get('raven-os-interface-core')?.active` and leave out the `ros` class when it isn't.

### What the classes are

- **Tokens** on `:root`: `--ros-red`, `--ros-red-dim`, `--ros-red-deep`, `--ros-red-text`, `--ros-cyan`, `--ros-cyan-dim`, `--ros-amber`, `--ros-amber-dim`, `--ros-yellow`, `--ros-green`, `--ros-purple`, `--ros-bg`, `--ros-panel`, `--ros-panel2`, `--ros-text`, `--ros-soft`, `--ros-muted`, `--ros-dim`, `--ros-head` (Rajdhani), `--ros-body`.
- **Components:** `ros-btn` (`gear` = the one yellow primary action, `set`, `stash`, `danger`, `dashed`, `small`), `ros-mini`, `ros-chip`, `ros-pill`, `ros-step`, `ros-hd` (`cyan`, `amber`, `yellow`), `ros-title`, `ros-row` (`stash`, `packed`, `ghost`; `.where` and `.over` notes), `ros-bagrow`, `ros-slot` / `ros-slots`, `ros-card`, `ros-top` / `ros-tabs` / `ros-tab`, `ros-fold`, `ros-panel` (`amber`), `ros-ctx` (right-click menu), `ros-overlay` / `ros-preview` / `ros-lockbox` / `ros-banner`, `ros-bottom` / `ros-status` / `ros-progress`, `#token-hud .ros-hud` / `.ros-hud-list`.
- **Colours mean:** red chrome, light red destructive, yellow the one primary action, cyan bags and secondary actions, amber Stashes, green good / current, purple saved plan / hidden.
- **UX rules** that go with the look (one primary action, say what happened in the status line, preview big changes, never hide a lock): see the [Loadout Manager](https://github.com/raven-os-vtt/cpr-loadout-manager) for a worked example, or open an issue to ask.

## With Pneuma's Visual Tools

Visual Tools has its own skins (Windows, RED palette, canvas, sidebar, chat). Both modules work by setting RED's `--cpr-*` colour variables, so they share one mechanism:

- **Chat:** the RAVEN//OS chat switch colours RED's own cards and Visual Tools' **Cyberpunk Minimal** chat skins, which read RED's variables by design. Pneuma Hub keeps its own palette.
- **Themes:** the setup window adds RAVEN//OS themes to your Visual Tools theme list (Windows, Sidebar, Canvas controls), using Visual Tools' own personal-theme feature.
- **Windows:** a RED window you switched to RAVEN//OS, and every `ros` window, also gives Visual Tools' window variables (`--pvt-base-*`) our colours, so a player can run Pneuma's skin everywhere else and RAVEN//OS where they chose it.
- Visual Tools' code is never changed or restyled.

## API

`game.modules.get('raven-os-interface-core').api`: `version`, `parts`, `isOn(part)`, `showKit()`, `openSetup()`, `turnAllOn()`, `turnAllOff()` (the last two return the status line as text).

**Crews (from 0.9.0):** `api.crews` is the shared crew registry for RAVEN//OS modules, and a GM edits it under Configure Settings → RAVEN//OS crews (or `api.crews.openEditor()`). A crew is `{ id, name, userIds, members: [{ userId, actorId, character, how, problem }] }`: a member is a player plus the one character they play in that crew. `actorId` is the GM's explicit choice; `character` is what the membership means right now. Without a choice it is the player's assigned character (or their only character), but only while they are in one crew; a player in several crews, a deleted character or several unassigned characters means `character: null` with a `problem`, never "any character". Read: `list()`, `get(id)`, `has(crewId, userId, actorId)`, `ofUser(userId)`, `ofActor(actorId)`, `characterOf(crewId, userId)`, `problems()`. GM: `save({ id, name, members })`, `remove(id)`, `backups()`, `restore(index)`. The hook `raven-os.crewsChanged` fires on any change. Interface Core's own setting is the store. While the HQ Extension is active its crew list is kept in step with the same ids, both ways, including changes made while either module was switched off; a restore point is saved before such a catch-up. No game data belongs in a crew.

**Contacts (from 0.15.0):** `api.contacts`. Reading, for a character the user may see: `of(actor)` gives the people that character knows, as that character knows them (`{ id, name, img, about, hello, where, labels, word, since, via, retired }`); `get(personId, actor)`, `knows(actor, personId)`, `pending(actor)` (people who want to meet them; who it is stays unsaid). A player, on their own character: `meet(personId, actor)`, `pass({ personId, to: [actorIds], actor })`. A GM: `cast()`, `preview(personId, actor)`, `save({ id?, name, about, hello, where, labels: ['Bartender', { t: 'Fixer', quiet: true }], actorId, askFirst, retired, auto, tell })`, `fromActor(actor)`, `remove(id)`, `note(id, text)`, `introduce({ personId, to: [actorIds], how: 'quiet' | 'invite' | 'call' | 'play', via, line, sees, word })`, `settle(personId, actorId)`, `answer(personId, actorId, 'through' | 'play' | 'no')`, `forget(personId, actorId)`, `setWord(personId, actorId, word)`, `reveal(personId, actorId, label, on)`. `open(personId?)` opens the console there. The hook `raven-os.contactsChanged` fires when any of it changes. `words` and `types` are the lists. The code still says invite, meet and quiet where the windows say send a number, add contact and hidden.

A module can put a block on top of a player's own Contacts page: `api.contacts.sections.register('my-module', ({ actor }) => [{ title, hint, note, items: [{ label, detail, action, run, off, pinned, bar: { from, to } }] }])`. The items fold away under the title; `pinned` ones stay in sight. An item with `run` gets a button named `action`, and what `run` returns is said at the bottom.

**Work hours (from 0.22.0):** `api.hours`, one explanation for every module that costs hours. `open(actor, { more: [{ label, icon, run }] })` opens the window with that character's balance and a way to Downtime. The module that keeps the balance says what it is: `provide('my-module', (actor) => ({ hours, days, bank, dayHours, note }))`, or `{ text }` when there is nothing to show; `status(actor)` gives it back. Nothing is spent here.

**Picking characters (from 0.17.0):** `api.picker`, one look for every window that asks "who": everybody to tick, and a box above them for everyone or a whole crew. `html({ label, name, people: [{ value, name, player?, note?, off?, on? }], crews: [{ id, name, values }] })` gives the fields for a form inside a `.ros` window, `wire(root)` once it is on screen, `picked(root, name)` the ticked values.

**Things dragged onto a window (from 0.26.0):** `api.drops.zone(element, { type: 'Item', take: ({ uuid }) => ... })`. The item search on Ctrl+Space (Quick Insert), a compendium, the sidebar and a sheet all work, the place is marked while something is held over it, and the item search keeps the cursor. What a drop means is your module's own.

A label grants nothing. What a person will do for a character is your module's to keep, and its button goes on their card:

```js
const off = game.modules.get('raven-os-interface-core')?.api?.contacts?.actions.register('my-module',
  ({ person, actor }) => (iSellThrough(person.id, actor.id) ? [{ id: 'shelf', label: 'See the shelf', run: () => openShelf(person.id, actor) }] : []));
```

### Your module in the console

```js
Hooks.once('ready', () => {
  const hub = game.modules.get('raven-os-interface-core')?.api?.console;
  hub?.register({
    id: 'my-module', label: 'My module', icon: 'fa-solid fa-star', order: 100,
    when: ({ user, isGM, actor }) => true,          // optional: show it at all?
    open: ({ actor }) => openMyWindow(actor),       // the button in the rail (rail: false = none)
    tasks: () => [{ id: 'x1', state: 'needs', title: 'Something to do', detail: 'Why', action: 'Do it', open: () => openMyWindow('x1') }],
  });
  // later, when your data changed:  hub?.refresh();
});
```

A page of your own inside the console (0.15.0): give `page: 'drawn'` and `draw(ctx, tools)`, which returns `[main, side]` as HTML. `tools.button(key, run, classes, innerHTML, attrs)` makes a button the console wires up (a line of text it returns becomes the status line), `tools.field(key, fn)` gives the attribute for an input or select (`fn(value, element)` runs on `change`, or on `input` with `data-on="input"`), `tools.redraw()` draws again, `tools.esc` escapes text. `drop(data)` receives what is dropped on the page. `api.console.go(id)` opens the console at an app.

`dock: 'window-id'` (or a function that gives it) names the ApplicationV2 window your app opens; the console then shows it inside itself. If two apps share a window, `showing: () => true` says which of them it is on right now. `state` is `needs`, `waiting` or, for GMs, `deal`. A row may carry `actorId` (whose character) and `extra: [{ label, run, tone }]`. From 0.16.0 also: `waitsOn` (a few words in a box of their own: "Items being delivered", "Waiting for Sess"), `bar: { from, to }` in campaign time (the console fills it as the clock moves) or `bar: { value }` from 0 to 1, `steps: [{ label, state: 'done' | 'now' | 'todo' }]`, and `tone` (`yellow`, `green`, `amber`, `cyan`, `purple`, `red`) for a row or a button that has that colour in your own window. A `waiting` row shows under "In progress". Also optional: `tiles`, `spend` and `card` for players, `actions` (the buttons on top of a GM's Home) and `about({ user, actor })` for GMs. Every function is asked again on each redraw, so answer from your data as it is now, and only with what this user may see. A `run` that returns a text shows it as the status line. `full: true` on an app or on a card's button closes the console after opening, for things that fill the screen (a map). A line for the message drawer: `Hooks.callAll('raven-os.message', { from, text, open })`. From 0.18.0 it may also carry `mine: true` (the reader's own line: amber, on the right) and `img` (a face). A line for **Night City today**, beside everyone's Home, from a GM's browser: `api.console.post({ tag, text })` (`tag` is a word such as Screamsheet or Rumour). For a line someone said, anywhere in your own window: the kit's `ros-bubble`, with `mine` for the reader's own. From 0.19.0 an app may also give `mail(ctx)`: conversations for Home's Messages, `[{ id, name, face, when, fresh, lines: [{ text, mine }], can, open }]` (`face` is ready HTML, `can`: it can be answered), `clearMail(ctx)` for the Clear button, and `badge(ctx)`: a number added to its tab's count.

More parts, each a function that gets the same context (0.13.0): `news` gives `{ id, title, detail, icon, open }` for "Just happened" on a player's Home, and `putAway()` clears it; `links` gives `{ id, label, hint, icon, run }` for "Your containers"; `dates` gives `{ id, at, name, open }` with `at` in campaign time, for the calendar; a tile may have a `menu` of `{ id, label, on, img, run }` that unfolds when pointed at. `api.pickDate({ title, at, min, time })` asks for a date on the campaign calendar and gives seconds, or null. `api.payout.fill({ label, money, note, userIds })` opens Crew Tools' payout with a job filled in; a GM still checks and applies it.

## Known limits

- Foundry V13 and Cyberpunk RED-Core 0.93.x only.
- Built and tested in one long-running campaign world (GM and player). Not tested yet: Black ICE and demon sheets with the detail colours, very narrow windows, Poor and Standard quality items, the Visual Tools chat skins other than Hub and Cyberpunk Minimal.
- The "Ranged Weapon Skills" heading can wrap onto two lines on a narrow character sheet.
- Popped-out windows: tested with the PopOut! module (Crew Tools Player Hub and GM Dashboard) in a simulated pop-out window, because the test browser blocks real pop-ups. Foundry V13 has no pop-out of its own. Pneuma Visual Tools' window skin does not carry into PopOut! windows; our look does.
- The HP and humanity colours come from the actor's data when a sheet is drawn, so they follow RED's own wound states.
- Contacts: not tested yet with two GMs changing the cast at once, on a second screen, or by a table of real players. "From an actor…" offers every actor that is not a player's character, lockers and vehicles included. What a character came to know by themselves is written down by the first GM who is online; until then it still hangs on the number that was sent, or on the crewmate. An offline player gets no pop-up for a message from a contact: it waits in Contacts.
- Found something odd? [Open an issue](https://github.com/raven-os-vtt/raven-os-interface-core/issues) with a screenshot and which switches were on.

## Credits

Rajdhani by Indian Type Foundry, bundled under the SIL Open Font License 1.1 (`fonts/OFL-Rajdhani.txt`). Our own code: MIT (`LICENSE`).

## Changelog

- **0.26.1** "Pay the crew…" fills in the payout also when Crew Tools' payout window is already open. It used to come out empty then.
- **0.26.0** (released with everything since 0.20.2) One look. Classic, the older interface, is gone, and with it the setting **Interface** and the hook `deckStopped`; `api.interface()` stays and always answers `deck`. The look on RED's own sheets, containers, items, dialogs, chat, browser and Crew Tools windows is a different thing and is as it was: seven switches in Settings, Appearance. When the console cannot go on it closes and offers to reload; everything else in Foundry keeps working. New: `api.drops`, things dragged onto a window. The console asks every module once for each redraw, so pages open quicker.
- **0.25.0** (not released) Deck, the final polish. **Weather:** every kind has a strong look of its own over the skyline (rain, downpour, storm, flood, acid, blood, snow, cold, smog, fog, ash, dust, radiation, wind, heat, blackout), with the temperature beside it. Night City Weather's strange weather is said with its start and end, only shows while it lasts, and is never named before it starts: players read that something is on its way, a GM also what. Classic and the calendar follow the same rule. **Settings** is the one place now: the look (what was the window "My look") and the shortcuts are pages of it, and your shortcuts are kept at once. **Pop-ups** show everything unless you choose less. **Sounds:** a ringtone you try out rings on until you stop it, and files in the world's own folder `raven-sounds` are found by themselves when a GM signs in; "Add sounds…" opens that folder. New: `api.lookState()`, `api.deck.settings(page)`. The setting `sound-files` also has `own`.
- **0.24.0** (not released) Deck: **Settings** is an app in the console, for all our modules: appearance, desktop and shortcuts, notifications, sounds (choose, play, volume, quiet), accessibility, module preferences and, for a GM, what counts for everybody (collected, then saved with one button). It uses the settings the modules already have. New for one computer: `calm` (nothing moves) and `clear-text` (brighter small text).
- **0.23.0** (not released) Deck: the icons are back in Crew Tools' own panel on the map, up to twelve, in the user's order and colours (setting `launcher`: automatic, the panel, or the Agent on its own, which is also what shows without Crew Tools' panel). Money on Home opens RED's ledger. Activity, Find and Applications come up over a docked window. The Cast shows how somebody feels about a character in words, has one search for names, labels and characters, and says who can see what with an eye. `api.signals` is one place for sounds and pop-ups: `play(event)`, `shows(needs)`, `hear(event)`; events are call, alert, offer, message, done, update and tap.
- **0.22.1** (not released) When Deck stops in the middle of a session, the hook `raven-os-interface-core.deckStopped` tells every module, so a window that is open on its Deck page can draw its Classic one.
- **0.22.0** (not released) **Deck 03.** Only while the setting **Interface** is Deck; Classic is as it was. What can be clicked and what only tells something no longer look alike. **Home:** a new skyline whose sun stands between the clock and the card, one bar with Create and Edit desktop, widgets that are as tall as what is in them and follow the window without a jump, and nothing hidden under the dock. The GM's Create buttons take clicks again. **Quick menu:** the RAVEN//OS button on the HUD shows what is new and folds out into an Agent: one job, eight shortcuts, and "Unlock console". **Customise shortcuts:** the dock and the quick menu each have their own. **Messages** is an app: search, select several, read and unread, archive, and for a GM "Needs reply" beside them. **Contacts and Cast** are a list beside one person. For modules: `api.hours` and `api.contacts.sections`. Versions 0.21.0 to 0.21.3 were the first Deck, never released.
- **0.20.2** An auto-reply stays quiet for an hour after the GM wrote as that person, so it never talks over a conversation. Opening a conversation takes that person's cards off the screen.
- **0.20.1** (not released) A missed call or a new contact that is still on screen makes way for the next call; when somebody is on the line already, the GM hears that they did not pick up.
- **0.20.0** (not released) **Contacts can call.** The player's phone rings in the middle of the screen: answer, or let it ring and find a missed call later. A call can bring somebody new, run by itself or be played by the GM, or be a line from a contact. **Message a player** can come from someone new, made on the spot. **The Cast** has a shorter page for the picked person: name, labels, who has their number and the conversations, with a box to answer in; the rest folds away. A filter for unread messages, an **auto-reply** per person, and a choice of whether you are told when a player writes. The crew no longer stands on a player's Contacts page.
- **0.19.0** (not released) **Conversations go both ways.** A player can answer whoever wrote to them, also an unknown number, and write to any of their contacts: from the card on screen (**Reply**), from Messages on Home, or from the contact's card. The answer is kept on their own character, so it needs no GM online. A GM finds it under Needs you ("Ivars wrote to Bazooka Joe"), one row for each pair, and answers as that person, or says that no reply is needed. Home shows the latest conversations as bubbles with a face; they are still there after a reload. **Night City today** has an amber heading and two buttons for a GM: Post… and **Generate**, which makes a line up. **Edit tabs:** put the tabs in your own order (or drag them) and give any of them a colour; the pinned ones under the RAVEN//OS button follow. **The skyline wears the weather:** thick fog for inversion smog, and a look for every condition of Night City Weather. The crews: online green, downtime cyan, in the base amber and last.
- **0.18.1** (not released) The GM's buttons on top of Home are never narrower than their words.
- **0.18.0** (not released) **Home, in the direction of an Agent.** The first thing that needs you is a card of its own with its main button first; the figures above it are one quiet strip; what just happened comes after what is in progress. Beside it, **Night City today**: the weather by itself and lines a GM posts ("Post…"), and **Messages** as bubbles, cyan for what others said and amber for your own. Both fold away with a click on their heading. The clock shows the time large with the weekday. A GM's buttons on top stand out.
- **0.17.1** (not released) Contacts: says it right when a message goes to an offline player; "Take it back" sits beside the row again.
- **0.17.0** (not released) **Contacts talk like a phone:** an unknown number, add contact, share contact with a crewmate; no more introductions and meetings. **Sharing a contact** has a new window that looks like the others, with everybody to tick and a box for a whole crew or everyone. **A linked person keeps their own name** and picture, and several people can share a stat block. "Kept quiet" is now "hidden", and the preview stands apart from sharing, with a button to go on and share. **Message a player** can come from someone in the cast and stays in the player's contacts. Quote marks typed around a line are no longer doubled. For modules: `api.picker`.
- **0.16.1** (not released) The GM's list of running deals and gigs on Home is headed **Step in** (it was "Open, step in if you like").
- **0.16.0** (not released) **Home:** "Waiting on someone else" is now **In progress**, in cyan, and a row can show its steps, a bar and what it waits on. A GM starts a gig, an order or a message from buttons on top. Double-click your portrait or name for your character sheet. **Message a player** puts a card on top of everything on their screen until they close it, keeps it on their Home, and tells the GM whether it arrived (it used to be a small line that an open console covered). **On a second screen** a tab or a dialog no longer shows on the main screen first. A docked window follows when you resize the console. The calendar's weekdays are Simple Calendar's, when it is there. `module.json` now has `socket: true`, so a world has to be relaunched after this update.
- **0.15.2** (not released) Contacts: a character in no crew no longer sees every other crewless character as "Your crew", and can no longer introduce contacts to them from the page.
- **0.15.1** (not released) Contacts, after the first test in a Foundry world. **Once met, they are yours:** what a character came to know by answering a card or through a crewmate is written down by the GM's browser, so retiring the person, ticking "Ask me first" or making the crewmate a stranger no longer takes it away. The card "They are expecting you" turns into the new contact when the GM says they have met, goes away when the invitation does, and makes way for a new invitation. The Introduce window scrolls on a small screen instead of pushing its button off it. Home says what happened after "They have met".
- **0.15.0** (not released) **Contacts:** the people a character knows, for every RAVEN//OS module. A Contacts page for players and a Cast page for the GM: people with labels that can be kept quiet, a word per character for how things stand, introductions (quietly, with a card, or played by the GM), players introducing a contact to a crewmate with no GM online, and "See it as" for the GM. No services, money or items: other modules add their own buttons to a person's card (`api.contacts`). A module can now draw a page of its own inside the console.
- **0.14.0** (not released) **The console works on a second screen:** popped out with PopOut!, it takes its tabs and dialogs along instead of scattering them over the main screen. **Quick tabs** under the RAVEN//OS button. The main button of a dialog stays yellow, only dimmed, until everything needed is filled in. The Calendar page no longer has "Weather and holidays": it only opened Crew Tools' date window, and the date is moved on the page itself.
- **0.13.0** (not released) **The calendar works from the console:** the time and date on top, buttons that move time on (and back), notes added and removed (Simple Calendar keeps them), goods and gig dates in amber. The clock in the header opens it on every page, for players too (they only look). **Crew HQ** is the HQ console itself, with the base, the alarm and power, and who is where beside it. **Home:** point at Wearing for a quick loadout, your linked containers, and what just happened to you. **Payouts:** the names fold into a count, the in-game date is picked from the calendar, Apply payout is yellow. **Crew Tools' strip** has one RAVEN//OS button in place of HQ, Fixer and the hub, and wears the look when it is on for Crew Tools. Buttons keep their colours with every Visual Tools theme. For modules: `api.pickDate()`, `api.payout.fill()`, and `news`, `links`, `dates` and tile menus for console apps.
- **0.12.0** (not released) Tabs open inside the console, other modules' windows included; each can be taken out ("Own window"). A GM's Home is an overview; the players and the base moved to **Crew HQ**. New **Calendar** page. In Crew Tools' payout window: tick everyone, no one or one crew, and keep downtime for people who weren't there within that crew. "Back to RAVEN" in our windows is easier to see. The close button of Crew Tools' windows shows its icon again with the Crew Tools look on.
- **0.11.0** (not released) The RAVEN//OS console. (0.10.0 was a parked build.)
- **0.9.2** (not released) Crew editor: rows wrap and align; the registry tells other modules when a membership's meaning changes (a character deleted or reassigned).
- **0.9.1** (not released) Crew registry: Interface Core is now the store and the HQ Extension's list is a mirror kept in step by a three-way merge (no lost or resurrected crews after either module was off), with restore points. A membership means exactly one character or none. New GM crew editor.
- **0.9.0** Shared crew registry (`api.crews`): crews as player + character pairs for any RAVEN//OS module. Uses the HQ Extension's existing crews and ids when HQ is active; nothing to re-enter. The look is unchanged.
- **0.8.2** (0.8.1 was not released) Popped-out windows (PopOut! module): the Crew Tools look no longer depends on Pneuma Visual Tools' window skin for its window background, so a popped-out Player Hub matches the main window; switching a part on or off now updates windows that are already popped out.
- **0.8.0** Shield: put the class `ros-shield` on your window and Pneuma Visual Tools' window skin no longer recolours its buttons, fields and panels; your module keeps its own look (used by the Loadout Manager). No change while Visual Tools' skin is off.
- **0.7.0** Turn all on also gives Pneuma Visual Tools RAVEN//OS themes for its Windows, Sidebar and Canvas controls (and turns its visual skinning on); Turn all off puts back each Visual Tools setting it changed, unless you changed it since.
- **0.6.0** First release. Setup window in Configure Settings: Turn all on (every part, plus Pneuma Visual Tools' chat cards to Cyberpunk Minimal), Turn all off (puts the old chat style back), or one part at a time; keeps an open Configure Settings window in step. Window close and pop-out icons show in `ros` windows again.
- **0.5.1** HP amber when lightly wounded and glitching at mortally wounded or dead (like humanity under 10); chat totals cyan, crit success (rolled 10) yellow, crit failure (rolled 1) red.
- **0.5.0** Colour round 1: STAT values, skill Base and attack yellow; skill group names green; humanity purple (20s amber, 10s red, under 10 glitching); HP by RED's wound state (read from the actor, so it works with the Stat/Skill Counters box); cyberware categories purple, foundational ware green, installed options cyan; item type crumbs cyan, quality Excellent yellow / Standard cyan / Poor red, property chips green; roll dialog rows cyan, Spend LUCK yellow, situational modifiers + green / - red; gear amounts show the number, not the x. Small read-only script adds the markers CSS can't work out.
- **0.4.0** Detail pass in the Loadout Manager's style on RED's windows (`styles/red-detail.css`): section bars, slot-card STAT boxes, Rajdhani numbers, colours by meaning (HP by wound state, money/IP amber, equipped green, rollable cyan, Confirm yellow, stash sheets amber, pinned/upgrades purple). New switch for Pneuma's Crew Tools windows (its own colour variables given ours; layout untouched).
- **0.3.0** Works with Pneuma's Visual Tools: the chat switch also colours its Cyberpunk Minimal chat skins; RED windows on RAVEN//OS and `ros` windows give its window-skin variables our colours, and kit rules outrank its window skin. Guide for using RAVEN//OS in other modules.
- **0.2.0** Rebuilt from the ground up for V13: per-player RED skin (six parts), the shared `ros-*` kit, bundled Rajdhani. Replaces 0.1.0's `.raven-ui` / `rv-*` styles entirely (nothing in the world used them).
- **0.1.0** V12 prototype (CSS only).

## For maintainers

Releases: on GitHub, **Draft a new release** with tag `v<version>` matching `module.json`, then Publish; the workflow attaches the files. Untested versions go out as **pre-releases**.

---

Part of the [RAVEN//OS modules](https://github.com/raven-os-vtt). MIT licensed.
Unofficial fan-made module. Not affiliated with or endorsed by R. Talsorian Games, the Cyberpunk RED-Core system team, or Foundry VTT.
