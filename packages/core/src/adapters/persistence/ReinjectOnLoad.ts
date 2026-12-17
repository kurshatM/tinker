// ReinjectOnLoad — IPersistence that pulls enabled mods for the current
// location, asks the policy reviewer to authorize each one, then injects it.
// Direct port of v1's
// `src/content/persist.js`.

import type { IInjector } from "../../ports/IInjector.js";
import type { IModStore } from "../../ports/IModStore.js";
import type { IPersistence } from "../../ports/IPersistence.js";
import type { ModRecord } from "../../mods/types.js";

export interface ReinjectOnLoadDeps {
  modStore: IModStore;
  injector: IInjector;
  /** Browser-supplied `location` — injected so this is testable in JSDOM. */
  getLocation: () => { hostname: string; href: string };
  /** Re-evaluate each saved mod against the current page before applying it. */
  authorizeMod: (mod: ModRecord) => Promise<{ allowed: boolean; reason: string }>;
}

export class ReinjectOnLoad implements IPersistence {
  constructor(protected readonly _deps: ReinjectOnLoadDeps) {}

  async loadAndInject(): Promise<void> {
    const { hostname, href } = this._deps.getLocation();
    const mods = await this._deps.modStore.list(hostname, href);
    console.log("[Tinker] Loading persisted mods:", mods.length);
    for (const mod of mods) {
      if (!mod.enabled) continue;
      const review = await this._deps.authorizeMod(mod);
      if (!review.allowed) {
        console.warn(`[Tinker] Saved mod ${mod.id} was not re-injected: ${review.reason}`);
        continue;
      }
      this._deps.injector.inject(mod);
    }
  }
}
