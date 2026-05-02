// Mv2BrowserAdapter — Firefox MV2 implementation of IBrowserAdapter.
// Uses the global `browser.*` namespace which natively returns Promises.
// MV2 has a persistent background page — IKeepalive is effectively a no-op
// there but the same PortKeepalive class still works.
//
// Firefox-specific notes:
// - browser.tabs.captureVisibleTab takes (windowId | null, options).
// - All browser.* APIs are promise-native (no callback shim needed).

import type { IBrowserAdapter, PortLike, StorageArea } from "../../ports/IBrowserAdapter.js";
import { getBrowserGlobal } from "./browser-globals.js";

export class Mv2BrowserAdapter implements IBrowserAdapter {
  readonly manifestVersion = 2 as const;

  readonly storage: { local: StorageArea };

  constructor() {
    const api = getBrowserGlobal();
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
    const tabs = await getBrowserGlobal().tabs.query({ active: true, currentWindow: true });
    const tab = tabs[0];
    if (!tab || tab.id === undefined || tab.url === undefined) return null;
    return { id: tab.id, url: tab.url };
  }

  async sendToTab<T = unknown>(tabId: number, message: unknown): Promise<T | null> {
    try {
      return await getBrowserGlobal().tabs.sendMessage<T>(tabId, message);
    } catch (err) {
      console.warn(
        "[Tinker] Mv2BrowserAdapter.sendToTab failed:",
        (err as { message?: string })?.message ?? err,
      );
      return null;
    }
  }

  captureVisibleTab(): Promise<string> {
    return getBrowserGlobal().tabs.captureVisibleTab(null, { format: "png" });
  }

  sendMessage<T = unknown>(message: unknown): Promise<T> {
    return getBrowserGlobal().runtime.sendMessage<T>(message);
  }

  onMessage(
    handler: (
      message: unknown,
      sender: { tab?: { id?: number } },
      sendResponse: (response: unknown) => void,
    ) => boolean | void,
  ): void {
    getBrowserGlobal().runtime.onMessage.addListener(handler);
  }

  onConnect(handler: (port: PortLike) => void): void {
    getBrowserGlobal().runtime.onConnect.addListener((port) => {
      handler({
        name: port.name,
        disconnect: () => port.disconnect(),
        onDisconnect: port.onDisconnect,
      });
    });
  }

  connect(opts: { name: string }): PortLike {
    const port = getBrowserGlobal().runtime.connect({ name: opts.name });
    return {
      name: port.name,
      disconnect: () => port.disconnect(),
      onDisconnect: port.onDisconnect,
    };
  }
}
