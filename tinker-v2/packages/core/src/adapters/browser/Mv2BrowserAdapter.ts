// Mv2BrowserAdapter — Firefox MV2 implementation of IBrowserAdapter.
// Uses the global `browser.*` namespace which natively returns Promises.
// No keepalive needed (MV2 has a persistent background page) — IKeepalive is
// a no-op there.

import type { IBrowserAdapter, PortLike, StorageArea } from "../../ports/IBrowserAdapter.js";

export class Mv2BrowserAdapter implements IBrowserAdapter {
  readonly manifestVersion = 2 as const;

  readonly storage: { local: StorageArea } = {
    local: {
      // TODO: forward to browser.storage.local.* (already Promise-returning).
      get: () => Promise.resolve({}),
      set: () => Promise.resolve(),
      remove: () => Promise.resolve(),
    },
  };

  queryActiveTab(): Promise<{ id: number; url: string } | null> {
    // TODO: browser.tabs.query({ active: true, currentWindow: true }).
    return Promise.resolve(null);
  }

  sendToTab<T = unknown>(_tabId: number, _message: unknown): Promise<T | null> {
    // TODO: browser.tabs.sendMessage with try/catch -> null on missing listener.
    return Promise.resolve(null);
  }

  captureVisibleTab(): Promise<string> {
    // TODO: browser.tabs.captureVisibleTab(null, { format: "png" }).
    return Promise.resolve("");
  }

  sendMessage<T = unknown>(_message: unknown): Promise<T> {
    // TODO: browser.runtime.sendMessage.
    return Promise.resolve(undefined as T);
  }

  onMessage(
    _handler: (
      message: unknown,
      sender: { tab?: { id?: number } },
      sendResponse: (response: unknown) => void,
    ) => boolean | void,
  ): void {
    // TODO: browser.runtime.onMessage.addListener.
  }

  onConnect(_handler: (port: PortLike) => void): void {
    // TODO: browser.runtime.onConnect.addListener.
  }

  connect(_opts: { name: string }): PortLike {
    // TODO: browser.runtime.connect({ name }).
    throw new Error("Not implemented");
  }
}
