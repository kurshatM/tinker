// Reactive store of mods for the current tab. Reads via IModStore (which the
// popup gets through the message bus today; future: direct store handle).

import type { ModRecord } from "@tinker/core";

export interface ModsStore {
  readonly value: ModRecord[];
  refresh(hostname: string, url: string): Promise<void>;
  toggle(modId: string): Promise<void>;
  remove(modId: string): Promise<void>;
  clearAll(): Promise<void>;
}

export function createModsStore(): ModsStore {
  // TODO: $state list, refresh by reading both storage keys.
  throw new Error("createModsStore stub");
}
