# RAVEN//OS Interface Core v0.1.0 (prototype)

An opt-in **presentation-only** theme for custom Cyberpunk RED Foundry macros. This does not automatically restyle third-party modules or existing scripts. It does not use actor data, update documents, override hooks, or change macro behavior.

## Install on Foundry v12

1. Back up the working macro(s) you plan to restyle.
2. Extract `raven-os-interface-core/` into Foundry's User Data `Data/modules/` folder, alongside other module folders. Do not nest it twice.
3. Have the server administrator restart Foundry if necessary for module discovery.
4. In the world, open **Manage Modules**, enable **RAVEN//OS Interface Core**, and reload.
5. Create a new SCRIPT macro and paste `examples/raven-demo-macro.js` to test.
6. To style an existing macro, wrap its HTML content in `<section class="raven-ui" data-raven-theme="hq"> ... </section>` then add the component classes in the supplied CSS. Existing event handlers must remain attached to their original working selectors.

## What it deliberately does not do

It does NOT automatically theme every Foundry dialog, override Paul's Pneuma modules, patch existing custom modules, change data or APIs, or inject JavaScript into application windows. Each owned macro is migrated incrementally.

## Themes

Default/HQ red; `data-raven-theme="loadout"` amber; `net` cyan; `salvage` violet. Additional palette variants can be added in the CSS variables.

## Changelog

- **0.1.0** Initial CSS and Foundry v12 Dialog demo; opt-in styling, CSS-only animations, reduced-motion handling.

## Compatibility

Designed against Foundry v12 `Dialog` and Foundry module style loading documentation. **Not run or tested in the user's Foundry environment.**

---

## Install from GitHub

Manifest URL for Foundry's **Install Module**:

```
https://github.com/raven-os-vtt/raven-os-interface-core/releases/latest/download/module.json
```

Releases: on GitHub, **Draft a new release** with tag `v<version>` matching `module.json`, then Publish; the workflow attaches the files. Untested versions go out as **pre-releases**. MIT licensed.
