// Mv3BrowserAdapter — Chrome MV3 implementation of IBrowserAdapter.
// Uses the global `chrome.*` namespace, the only place in the codebase that
// touches it directly. Wired by composition root when wxt builds for Chrome.
//
// MV3-specific notes:
// - chrome.* APIs return Promises when no callback is provided (modern MV3).
// - Service worker can be evicted between events; the keepalive port pattern
//   (PortKeepalive adapter) addresses this — this adapter just opens/sends.
// - chrome.tabs.captureVisibleTab takes (windowId | undefined, options).

import type { IBrowserAdapter, PortLike, StorageArea } from "../../ports/IBrowserAdapter.js";
import { getChromeGlobal } from "./browser-globals.js";

export class Mv3BrowserAdapter implements IBrowserAdapter {
  readonly manifestVersion = 3 as const;

  readonly storage: { local: StorageArea };

  constructor() {
    const api = getChromeGlobal();
    this.storage = {
      local: {
        get: <T = unknown>(keys: string | string[]) =>
          api.storage.local.get(keys) as Promise<Record<string, T>>,
        set: (items) => api.storage.local.set(items),
        remove: (keys) => api.storage.local.remove(keys),
      },
    };
  }

  async queryActiveTab(): Promise<{ id: number; url: string } | null> {
    const tabs = await getChromeGlobal().tabs.query({ active: true, currentWindow: true });
    const tab = tabs[0];
    if (!tab || tab.id === undefined || tab.url === undefined) return null;
    return { id: tab.id, url: tab.url };
  }

  async sendToTab<T = unknown>(tabId: number, message: unknown): Promise<T | null> {
    try {
      return await getChromeGlobal().tabs.sendMessage<T>(tabId, message);
    } catch (err) {
      // Tab gone or no listener — swallow and return null (matches v1 behavior
      // in `src/shared/messages.js`).
      console.warn(
        "[Tinker] Mv3BrowserAdapter.sendToTab failed:",
        (err as { message?: string })?.message ?? err,
      );
      return null;
    }
  }

  captureVisibleTab(): Promise<string> {
    return getChromeGlobal().tabs.captureVisibleTab(undefined, { format: "png" });
  }

  sendMessage<T = unknown>(message: unknown): Promise<T> {
    return getChromeGlobal().runtime.sendMessage<T>(message);
  }

  onMessage(
    handler: (
      message: unknown,
      sender: { tab?: { id?: number } },
      sendResponse: (response: unknown) => void,
    ) => boolean | void,
  ): void {
    getChromeGlobal().runtime.onMessage.addListener(handler);
  }

  onConnect(handler: (port: PortLike) => void): void {
    getChromeGlobal().runtime.onConnect.addListener((port) => {
      handler({
        name: port.name,
        disconnect: () => port.disconnect(),
        onDisconnect: port.onDisconnect,
      });
    });
  }

  connect(opts: { name: string }): PortLike {
    const port = getChromeGlobal().runtime.connect({ name: opts.name });
    return {
      name: port.name,
      disconnect: () => port.disconnect(),
      onDisconnect: port.onDisconnect,
    };
  }
}
