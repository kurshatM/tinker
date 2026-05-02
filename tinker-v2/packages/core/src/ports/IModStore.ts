// IModStore — read/write of persisted ModRecords.
// Two impls planned:
//   - LocalStorageModStore: today's `browser.storage.local` (default).
//   - RemoteModStore:       talks to apps/server (future).
// Call sites use IModStore so swapping is mechanical.

import type { ModRecord, ModScope } from "../mods/types.js";

export interface IModStore {
  list(hostname: string, url: string): Promise<ModRecord[]>;
  listForKey(storageKey: string): Promise<ModRecord[]>;
  save(scope: ModScope, hostname: string, url: string, mod: ModRecord): Promise<void>;
  setEnabled(storageKey: string, modId: string, enabled: boolean): Promise<void>;
  remove(storageKey: string, modId: string): Promise<void>;
  clear(hostname: string, url: string): Promise<void>;
}
