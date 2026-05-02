// LocalStorageModStore — IModStore over `browser.storage.local`, keyed by
// "mods::<scope>". Today's persistence path; selected by default in the
// composition root.

import { getAllStorageKeys, getStorageKey } from "../../mods/keys.js";
import type { ModRecord, ModScope } from "../../mods/types.js";
import type { IBrowserAdapter } from "../../ports/IBrowserAdapter.js";
import type { IModStore } from "../../ports/IModStore.js";

export interface LocalStorageModStoreDeps {
  browserAdapter: IBrowserAdapter;
}

export class LocalStorageModStore implements IModStore {
  constructor(protected readonly _deps: LocalStorageModStoreDeps) {}

  async list(hostname: string, url: string): Promise<ModRecord[]> {
    const keys = getAllStorageKeys(hostname, url);
    const stored = await this._deps.browserAdapter.storage.local.get<ModRecord[]>(
      keys as unknown as string[],
    );
    const out: ModRecord[] = [];
    for (const key of keys) {
      const value = stored[key];
      if (Array.isArray(value)) out.push(...value);
    }
    return out;
  }

  async listForKey(storageKey: string): Promise<ModRecord[]> {
    const stored = await this._deps.browserAdapter.storage.local.get<ModRecord[]>(storageKey);
    const value = stored[storageKey];
    return Array.isArray(value) ? value : [];
  }

  async save(scope: ModScope, hostname: string, url: string, mod: ModRecord): Promise<void> {
    const key = getStorageKey(scope, hostname, url);
    const existing = await this.listForKey(key);
    const idx = existing.findIndex((m) => m.id === mod.id);
    if (idx >= 0) existing[idx] = mod;
    else existing.push(mod);
    await this._deps.browserAdapter.storage.local.set({ [key]: existing });
  }

  async setEnabled(storageKey: string, modId: string, enabled: boolean): Promise<void> {
    const mods = await this.listForKey(storageKey);
    const target = mods.find((m) => m.id === modId);
    if (!target) return;
    target.enabled = enabled;
    await this._deps.browserAdapter.storage.local.set({ [storageKey]: mods });
  }

  async remove(storageKey: string, modId: string): Promise<void> {
    const mods = await this.listForKey(storageKey);
    const filtered = mods.filter((m) => m.id !== modId);
    await this._deps.browserAdapter.storage.local.set({ [storageKey]: filtered });
  }

  async clear(hostname: string, url: string): Promise<void> {
    const keys = getAllStorageKeys(hostname, url);
    const empty: Record<string, ModRecord[]> = {};
    for (const key of keys) empty[key] = [];
    await this._deps.browserAdapter.storage.local.set(empty);
  }
}
