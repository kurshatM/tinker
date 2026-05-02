import "../shared/polyfill.js";
import { Actions } from "../shared/constants.js";
import { getDomSnapshot } from "./snapshot.js";
import { gatherDiagnostics, getModifiedElements, cropElement } from "./diagnostics.js";
import { injectMod, removeMod } from "./inject.js";
import { showConfirmToast, showFixingSpinner, removeConfirmToast } from "./toast.js";
import { loadPersistedMods } from "./persist.js";

// Global error catcher (must be early)
export const pageforgeErrors = [];
window.addEventListener("error", (e) => {
  pageforgeErrors.push(`${e.message} at ${e.filename}:${e.lineno}`);
});

// Skip initialization on internal browser pages
const isInternalPage = /^(about:|chrome:|moz-extension:|chrome-extension:)/.test(location.href);

if (!isInternalPage) {
  // Load persisted modifications on page load
  loadPersistedMods();

  // Keepalive port — keeps the MV3 service worker alive during long jobs.
  // Opened/closed by background via messages.
  let keepAlivePort = null;

  function openKeepalive() {
    if (keepAlivePort) return;
    try {
      keepAlivePort = browser.runtime.connect({ name: "tinker-keepalive" });
      keepAlivePort.onDisconnect.addListener(() => { keepAlivePort = null; });
    } catch {}
  }

  function closeKeepalive() {
    if (keepAlivePort) {
      try { keepAlivePort.disconnect(); } catch {}
      keepAlivePort = null;
    }
  }

  // Message listener
  browser.runtime.onMessage.addListener((message, sender, sendResponse) => {
    console.log("[Tinker] Content script received:", message.action);
    switch (message.action) {
      case Actions.GET_SNAPSHOT:
        sendResponse({ snapshot: getDomSnapshot() });
        return;

      case Actions.GET_DIAGNOSTICS:
        sendResponse(gatherDiagnostics());
        return;

      case Actions.INJECT:
        injectMod(message.mod);
        sendResponse({ ok: true });
        return;

      case Actions.REMOVE_MOD:
        removeMod(message.modId);
        sendResponse({ ok: true });
        return;

      case Actions.GET_MODIFIED_ELEMENTS: {
        const elements = getModifiedElements(message.css || "");
        sendResponse({ elements });
        return;
      }

      case Actions.CROP_ELEMENT: {
        const { rect, screenshotDataUrl } = message;
        cropElement(rect, screenshotDataUrl).then((croppedDataUrl) => {
          sendResponse({ croppedDataUrl });
        });
        return true; // async response
      }

      case Actions.SHOW_CONFIRM_TOAST:
        showConfirmToast();
        sendResponse({ ok: true });
        return;

      case Actions.SHOW_FIXING_SPINNER:
        showFixingSpinner(message.message);
        sendResponse({ ok: true });
        return;

      case Actions.REMOVE_CONFIRM_TOAST:
        removeConfirmToast();
        sendResponse({ ok: true });
        return;

      case Actions.OPEN_KEEPALIVE:
        openKeepalive();
        sendResponse({ ok: true });
        return;

      case Actions.CLOSE_KEEPALIVE:
        closeKeepalive();
        sendResponse({ ok: true });
        return;
    }
  });
}
