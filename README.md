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

**Crews (0.9.x, not released yet):** `api.crews` is the shared crew registry for RAVEN//OS modules, and a GM edits it under Configure Settings → RAVEN//OS crews (or `api.crews.openEditor()`). A crew is `{ id, name, userIds, members: [{ userId, actorId, character, how, problem }] }`: a member is a player plus the one character they play in that crew. `actorId` is the GM's explicit choice; `character` is what the membership means right now. Without a choice it is the player's assigned character (or their only character), but only while they are in one crew; a player in several crews, a deleted character or several unassigned characters means `character: null` with a `problem`, never "any character". Read: `list()`, `get(id)`, `has(crewId, userId, actorId)`, `ofUser(userId)`, `ofActor(actorId)`, `characterOf(crewId, userId)`, `problems()`. GM: `save({ id, name, members })`, `remove(id)`, `backups()`, `restore(index)`. The hook `raven-os.crewsChanged` fires on any change. Interface Core's own setting is the store. While the HQ Extension is active its crew list is kept in step with the same ids, both ways, including changes made while either module was switched off; a restore point is saved before such a catch-up. No game data belongs in a crew.

**Characters (0.10.0, not released yet):** `api.identity` (the same object as `api.crews.identity`) answers "may this player do this with this character?", so every module gives the same answer. Owner access is always needed and never enough: a lent sheet does not lend its wallet. Players manage their own characters themselves (Configure Settings → RAVEN//OS characters, or `api.identity.openManager()`): one primary and any number of alternates per crew, retire, add again. A GM only handles exceptions (RAVEN//OS crews → Loans, marks and owners).

- `capability` (now `1`), `status()` → `{ state: 'ready' | 'setup' | 'unavailable', configured, text }`. If the property `identity` is missing, the installed Interface Core is too old. Never read "no answer" as "nobody is set up".
- `decide({ userId, actorId, action, scopeId })` → `{ ok, code, text, basis: 'home' | 'loan', how, role, scopeId, grantId, revision }`. `action`: `'retail'` (needs no crew), `'request'`, `'fulfil'`. Ask again right before anything that can't be undone.
- `charactersOf()` (your own), `membersFor(scopeId, action)` (for members of that crew), `mine()`, `myScopes()`, `revision()`, `activeCharacter()` / `setActive(id)` (which one a player is using now; a preference, never a permission).
- `request({ op: 'add' | 'primary' | 'retire', actorId, scopeId, confirm })`, `pendingRequest()`, `cancelRequest()`, `lastResult()`. A request waits for a GM client and gives nothing until then.
- `registerScopes(key, () => [{ id, name, members: [{ userId, actorId? }] }])` adds a module's own groups; they are addressed as `scopeId(key, id)`.
- GM: `gm.change({ op, … })` (`claim`, `release`, `mark`, `unmark`, `set`, `add`, `retire`, `delegate`, `revoke`, `dismiss`), `gm.overview()`, `gm.repair()`.
- Hooks: `raven-os.identityChanged`, and `raven-os.crewsChanged` as before.

`crews.list()` and the rest of the crew API keep their shape: `actorId` / `character` are a player's primary there, and alternates are never listed as extra members. Every change is a numbered page in the GM-only journal "RAVEN//OS identity", which is also the audit trail; don't edit it.

## Known limits

- Foundry V13 and Cyberpunk RED-Core 0.93.x only.
- Built and tested in one long-running campaign world (GM and player). Not tested yet: Black ICE and demon sheets with the detail colours, very narrow windows, Poor and Standard quality items, the Visual Tools chat skins other than Hub and Cyberpunk Minimal.
- The "Ranged Weapon Skills" heading can wrap onto two lines on a narrow character sheet.
- An unmarked loan of a sheet that nobody has claimed, to one player alone, looks exactly like that player's own unused character. Mark such a sheet (RAVEN//OS crews → Loans, marks and owners) before you lend it.
- Foundry sends every world document to every browser. Who may trade as whom, loans and their reasons are kept out of other players' windows, not out of the browser console.
- Popped-out windows: tested with the PopOut! module (Crew Tools Player Hub and GM Dashboard) in a simulated pop-out window, because the test browser blocks real pop-ups. Foundry V13 has no pop-out of its own. Pneuma Visual Tools' window skin does not carry into PopOut! windows; our look does.
- The HP and humanity colours come from the actor's data when a sheet is drawn, so they follow RED's own wound states.
- Found something odd? [Open an issue](https://github.com/raven-os-vtt/raven-os-interface-core/issues) with a screenshot and which switches were on.

## Credits

Rajdhani by Indian Type Foundry, bundled under the SIL Open Font License 1.1 (`fonts/OFL-Rajdhani.txt`). Our own code: MIT (`LICENSE`).

## Changelog

- **0.10.0** (not released) Character identity: whose character is whose is kept for good (it no longer follows a changed Foundry assignment or lent owner access), players choose a primary and alternates per crew themselves, a GM can allow trading with someone else's character for one crew until a campaign date, and mark sheets as on loan, blocked or storage. First start takes over explicit pairs and each player's own assigned character; anything doubtful is listed for the GM. New windows: RAVEN//OS characters (players), and a Characters page in the crew editor.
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
