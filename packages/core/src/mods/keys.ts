// Storage-key helpers for mods. Direct port of v1's `src/shared/storage.js`.
// "mods::<hostname>" for domain-scoped, "mods::<full-url>" for page-scoped.

import type { ModScope } from "./types.js";

export const MODS_PREFIX = "mods::" as const;

export function getStorageKey(scope: ModScope, hostname: string, url: string): string {
  return scope === "domain" ? `${MODS_PREFIX}${hostname}` : `${MODS_PREFIX}${url}`;
}

/** Both keys for a given location, returned in [domain, page] order. */
export function getAllStorageKeys(hostname: string, url: string): [string, string] {
  return [`${MODS_PREFIX}${hostname}`, `${MODS_PREFIX}${url}`];
}
