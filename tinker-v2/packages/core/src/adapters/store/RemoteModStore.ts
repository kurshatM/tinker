// RemoteModStore — IModStore that reads/writes via apps/server.
// Future use: cross-device sync + the `shared_mods` marketplace. Stubbed now.

import type { ModRecord, ModScope } from "../../mods/types.js";
import type { IModStore } from "../../ports/IModStore.js";

export interface RemoteModStoreDeps {
  baseUrl: string;
  getAuthToken: () => Promise<string | null>;
  fetch?: typeof fetch;
}

export class RemoteModStore implements IModStore {
  constructor(protected readonly _deps: RemoteModStoreDeps) {}

  list(_hostname: string, _url: string): Promise<ModRecord[]> {
    // TODO: GET /v1/mods?hostname=…&url=…
    return Promise.resolve([]);
  }

  listForKey(_storageKey: string): Promise<ModRecord[]> {
    // TODO.
    return Promise.resolve([]);
  }

  save(_scope: ModScope, _hostname: string, _url: string, _mod: ModRecord): Promise<void> {
    // TODO: PUT /v1/mods/:id.
    return Promise.resolve();
  }

  setEnabled(_storageKey: string, _modId: string, _enabled: boolean): Promise<void> {
    // TODO: PATCH /v1/mods/:id { enabled }.
    return Promise.resolve();
  }

  remove(_storageKey: string, _modId: string): Promise<void> {
    // TODO: DELETE /v1/mods/:id.
    return Promise.resolve();
  }

  clear(_hostname: string, _url: string): Promise<void> {
    // TODO.
    return Promise.resolve();
  }
}
