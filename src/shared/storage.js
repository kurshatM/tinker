const MODS_PREFIX = "mods::";

/**
 * Get the storage key for modifications based on scope.
 */
export function getStorageKey(scope, hostname, url) {
  return scope === "domain" ? `${MODS_PREFIX}${hostname}` : `${MODS_PREFIX}${url}`;
}

/**
 * Get all storage keys (both domain and page) for a given location.
 */
export function getAllStorageKeys(hostname, url) {
  return [`${MODS_PREFIX}${hostname}`, `${MODS_PREFIX}${url}`];
}
