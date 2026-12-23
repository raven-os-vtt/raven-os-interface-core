/** Loads Interface Core's real files into a simulated client and starts them the way scripts/main.js does. */
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
export const CORE = 'raven-os-interface-core';
export const interfaceCore = (dir) => ({
  id: CORE, files: Object.fromEntries(readdirSync(dir).filter((f) => f.endsWith('.js') && f !== 'main.js').map((f) => [f, join(dir, f)])),
  async start(c, imp) {
    const crews = await imp('crews.js'), identity = await imp('identity.js');
    crews.registerCrews(); identity.registerIdentity();
    Object.assign(c, { crews, identity, manager: await imp('character-manager.js'), editor: await imp('crew-editor.js') });
    c.api[CORE] = { version: 'sim', crews: crews.crewsApi, identity: identity.identityApi };
    /** What a GM client does once at ready, and again whenever something changed (timers are off in the simulation). */
    c.coreReady = async () => { if (c.game.user.isGM) { await crews.reconcileStores(); await identity.tick('ready'); } };
  },
});
