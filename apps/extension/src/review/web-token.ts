// Access token for the standalone reviewer page (review-web/, served by
// apps/server at /). The extension keeps its token in browser.storage
// (runtime.ts); the web page has no extension APIs, so it keeps the token in
// this browser's localStorage. Every access is guarded: storage can be missing
// or throw (private windows, blocked site data), and the page must still work
// in the current tab.

/** localStorage key holding the server's CHECKER_API_TOKEN. */
export const WEB_TOKEN_KEY = "tinkerChecker.accessToken";

export type TokenStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

function browserStorage(): TokenStorage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

export function readWebToken(storage: TokenStorage | null = browserStorage()): string | null {
  try {
    const raw = storage?.getItem(WEB_TOKEN_KEY);
    return raw?.trim() ? raw.trim() : null;
  } catch {
    return null;
  }
}

/** False when the browser refused to store it; the caller still uses it for this tab. */
export function saveWebToken(
  token: string,
  storage: TokenStorage | null = browserStorage(),
): boolean {
  if (!storage) return false;
  try {
    storage.setItem(WEB_TOKEN_KEY, token.trim());
    return true;
  } catch {
    return false;
  }
}

export function clearWebToken(storage: TokenStorage | null = browserStorage()): void {
  try {
    storage?.removeItem(WEB_TOKEN_KEY);
  } catch {
    // Storage is blocked, so there is nothing saved to remove.
  }
}
