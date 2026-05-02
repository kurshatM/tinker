/**
 * Minimal browser/chrome API polyfill.
 * MV3 uses chrome.* but the codebase uses browser.*.
 * This shim ensures browser.* works in Chrome MV3.
 */
if (typeof globalThis.browser === "undefined") {
  globalThis.browser = chrome;
}
