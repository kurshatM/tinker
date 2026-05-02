// Storage-key helpers for mods. Direct port of v1's `src/shared/storage.js`.
// "mods::<hostname>" for domain-scoped, "mods::<full-url>" for page-scoped.

import type { ModScope } from "./types.js";

export const MODS_PREFIX = "mods::" as const;

export function getStorageKey(_scope: ModScope, _hostname: string, _url: string): string {
  // TODO: scope === "domain" ? prefix+hostname : prefix+url.
  return "";
}

/** Both keys for a given location, returned in [domain, page] order. */
export function getAllStorageKeys(_hostname: string, _url: string): [string, string] {
  // TODO.
  return ["", ""];
}
