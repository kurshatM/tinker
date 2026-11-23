// Extension-page helpers for runtime/tabs calls that IBrowserAdapter doesn't
// cover (openOptionsPage, getURL, tabs.create). Same globalThis lookup the
// background uses for OpenSmartEditor, so wxt's auto-import rewrite never
// touches a bare `chrome` / `browser` identifier.

import type { StorageArea } from "@tinker/core";
import { normalizeServerUrl } from "./api-client.js";

/** browser.storage.local key holding the grader server base URL. */
export const SERVER_URL_KEY = "checkerServerUrl";

function api(): typeof chrome | undefined {
  const g = globalThis as { chrome?: typeof chrome; browser?: typeof chrome };
  return g.browser?.runtime?.id ? g.browser : g.chrome;
}

/**
 * browser.storage.local key holding the shared bearer token the server
 * requires on /v1 (CHECKER_API_TOKEN). Kept in local storage, never synced.
 */
export const SERVER_TOKEN_KEY = "checkerApiToken";

export async function readServerToken(storage: StorageArea): Promise<string | null> {
  const stored = await storage.get<string>(SERVER_TOKEN_KEY);
  const raw = stored[SERVER_TOKEN_KEY];
  return typeof raw === "string" && raw.trim() ? raw.trim() : null;
}

export async function readServerUrl(storage: StorageArea): Promise<string | null> {
  const stored = await storage.get<string>(SERVER_URL_KEY);
  const raw = stored[SERVER_URL_KEY];
  if (typeof raw !== "string" || !raw) return null;
  const norm = normalizeServerUrl(raw);
  return norm.ok ? norm.url : null;
}

export function openOptionsPage(): void {
  const a = api();
  if (a?.runtime?.openOptionsPage) {
    void a.runtime.openOptionsPage();
    return;
  }
  window.open(extensionUrl("options.html"), "_blank");
}

export function extensionUrl(path: string): string {
  const a = api();
  return a?.runtime?.getURL ? a.runtime.getURL(path) : `/${path}`;
}

export function openReviewer(): void {
  const url = extensionUrl("review.html");
  const a = api();
  if (a?.tabs?.create) {
    void a.tabs.create({ url, active: true });
    return;
  }
  window.open(url, "_blank");
}
