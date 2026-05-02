// RemoteModStore — IModStore that reads/writes via apps/server.
// Future use: cross-device sync + the `shared_mods` marketplace.
//
// Per STACK.md §10 Q4 default (b): direct-with-proxy-fallback. Until the
// backend ships its /v1/mods routes, every method throws a typed error so
// composition roots that accidentally select this impl fail loudly rather
// than silently returning empty data.

import type { ModRecord, ModScope } from "../../mods/types.js";
import type { IModStore } from "../../ports/IModStore.js";

export class RemoteModStoreNotConfiguredError extends Error {
  override readonly name = "RemoteModStoreNotConfiguredError";
  constructor() {
    super(
      "RemoteModStore is not yet wired — apps/server has no /v1/mods routes. " +
        "Use LocalStorageModStore until the backend is implemented.",
    );
  }
}

export interface RemoteModStoreDeps {
  baseUrl: string;
  getAuthToken: () => Promise<string | null>;
  fetch?: typeof fetch;
}

export class RemoteModStore implements IModStore {
  constructor(protected readonly _deps: RemoteModStoreDeps) {}

  list(_hostname: string, _url: string): Promise<ModRecord[]> {
    return Promise.reject(new RemoteModStoreNotConfiguredError());
  }

  listForKey(_storageKey: string): Promise<ModRecord[]> {
    return Promise.reject(new RemoteModStoreNotConfiguredError());
  }

  save(_scope: ModScope, _hostname: string, _url: string, _mod: ModRecord): Promise<void> {
    return Promise.reject(new RemoteModStoreNotConfiguredError());
  }

  setEnabled(_storageKey: string, _modId: string, _enabled: boolean): Promise<void> {
    return Promise.reject(new RemoteModStoreNotConfiguredError());
  }

  remove(_storageKey: string, _modId: string): Promise<void> {
    return Promise.reject(new RemoteModStoreNotConfiguredError());
  }

  clear(_hostname: string, _url: string): Promise<void> {
    return Promise.reject(new RemoteModStoreNotConfiguredError());
  }
}
