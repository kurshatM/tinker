// ReinjectOnLoad — IPersistence that pulls every enabled mod for the current
// location and asks the injector to apply it. Direct port of v1's
// `src/content/persist.js`.

import type { IInjector } from "../../ports/IInjector.js";
import type { IModStore } from "../../ports/IModStore.js";
import type { IPersistence } from "../../ports/IPersistence.js";

export interface ReinjectOnLoadDeps {
  modStore: IModStore;
  injector: IInjector;
  /** Browser-supplied `location` — injected so this is testable in JSDOM. */
  getLocation: () => { hostname: string; href: string };
}

export class ReinjectOnLoad implements IPersistence {
  constructor(protected readonly _deps: ReinjectOnLoadDeps) {}

  async loadAndInject(): Promise<void> {
    const { hostname, href } = this._deps.getLocation();
    const mods = await this._deps.modStore.list(hostname, href);
    console.log("[Tinker] Loading persisted mods:", mods.length);
    for (const mod of mods) {
      if (mod.enabled) this._deps.injector.inject(mod);
    }
  }
}
