// Mv3BrowserAdapter — Chrome MV3 implementation of IBrowserAdapter.
// Uses the global `chrome.*` namespace; the only place in the codebase that
// touches it directly. Wired by composition root when wxt builds for Chrome.

import type { IBrowserAdapter, PortLike, StorageArea } from "../../ports/IBrowserAdapter.js";

export class Mv3BrowserAdapter implements IBrowserAdapter {
  readonly manifestVersion = 3 as const;

  readonly storage: { local: StorageArea } = {
    local: {
      // TODO: forward to chrome.storage.local.get/set/remove (callback -> Promise).
      get: () => Promise.resolve({}),
      set: () => Promise.resolve(),
      remove: () => Promise.resolve(),
    },
  };

  queryActiveTab(): Promise<{ id: number; url: string } | null> {
    // TODO: chrome.tabs.query({ active: true, currentWindow: true }).
    return Promise.resolve(null);
  }

  sendToTab<T = unknown>(_tabId: number, _message: unknown): Promise<T | null> {
    // TODO: chrome.tabs.sendMessage; catch the no-listener / no-tab errors and return null.
    return Promise.resolve(null);
  }

  captureVisibleTab(): Promise<string> {
    // TODO: chrome.tabs.captureVisibleTab(undefined, { format: "png" }).
    return Promise.resolve("");
  }

  sendMessage<T = unknown>(_message: unknown): Promise<T> {
    // TODO: chrome.runtime.sendMessage.
    return Promise.resolve(undefined as T);
  }

  onMessage(
    _handler: (
      message: unknown,
      sender: { tab?: { id?: number } },
      sendResponse: (response: unknown) => void,
    ) => boolean | void,
  ): void {
    // TODO: chrome.runtime.onMessage.addListener.
  }

  onConnect(_handler: (port: PortLike) => void): void {
    // TODO: chrome.runtime.onConnect.addListener.
  }

  connect(_opts: { name: string }): PortLike {
    // TODO: chrome.runtime.connect({ name }).
    throw new Error("Not implemented");
  }
}
