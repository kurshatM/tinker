// LocalStorageModStore — IModStore over `browser.storage.local`, keyed by
// "mods::<scope>". Today's persistence path; selected by default in the
// composition root.

import type { ModRecord, ModScope } from "../../mods/types.js";
import type { IBrowserAdapter } from "../../ports/IBrowserAdapter.js";
import type { IModStore } from "../../ports/IModStore.js";

export interface LocalStorageModStoreDeps {
  browserAdapter: IBrowserAdapter;
}

export class LocalStorageModStore implements IModStore {
  constructor(protected readonly _deps: LocalStorageModStoreDeps) {}

  list(_hostname: string, _url: string): Promise<ModRecord[]> {
    // TODO: read both keys (domain + page), concat.
    return Promise.resolve([]);
  }

  listForKey(_storageKey: string): Promise<ModRecord[]> {
    // TODO.
    return Promise.resolve([]);
  }

  save(_scope: ModScope, _hostname: string, _url: string, _mod: ModRecord): Promise<void> {
    // TODO: get current list, upsert by id, set.
    return Promise.resolve();
  }

  setEnabled(_storageKey: string, _modId: string, _enabled: boolean): Promise<void> {
    // TODO.
    return Promise.resolve();
  }

  remove(_storageKey: string, _modId: string): Promise<void> {
    // TODO.
    return Promise.resolve();
  }

  clear(_hostname: string, _url: string): Promise<void> {
    // TODO: set both keys to [].
    return Promise.resolve();
  }
}
