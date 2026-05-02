// ReinjectOnLoad — IPersistence that pulls every enabled mod for the current
// location and asks the injector to apply it. Direct port of v1's
// `content/persist.js`.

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

  loadAndInject(): Promise<void> {
    // TODO: list mods for current hostname/url, filter `enabled`, injector.inject(mod).
    return Promise.resolve();
  }
}
