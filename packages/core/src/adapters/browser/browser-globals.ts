// Minimal ambient surface for the `chrome` / `browser` globals.
// Kept here (not in IBrowserAdapter.ts) so port consumers never accidentally
// import these types — they should depend on IBrowserAdapter, never on the
// raw browser API. Only the two adapter files in this directory may use them.
//
// Note: we resolve via `globalThis["chrome"]` / `globalThis["browser"]`
// rather than referencing the bare identifiers, to avoid wxt's auto-import
// transformer rewriting them at extension build time.

export interface BrowserPortLike {
  name: string;
  disconnect(): void;
  onDisconnect: {
    addListener(cb: () => void): void;
    removeListener(cb: () => void): void;
  };
  onMessage?: { addListener(cb: (msg: unknown) => void): void };
  postMessage?(msg: unknown): void;
}

export interface BrowserStorageArea {
  get(keys: string | string[]): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
  remove(keys: string | string[]): Promise<void>;
}

export interface BrowserNamespace {
  storage: { local: BrowserStorageArea };
  tabs: {
    query(info: { active?: boolean; currentWindow?: boolean }): Promise<
      Array<{ id?: number; url?: string }>
    >;
    sendMessage<T = unknown>(tabId: number, message: unknown): Promise<T>;
    captureVisibleTab(
      windowIdOrOptions?: number | null | { format?: "png" | "jpeg" },
      maybeOptions?: { format?: "png" | "jpeg" },
    ): Promise<string>;
  };
  runtime: {
    sendMessage<T = unknown>(message: unknown): Promise<T>;
    connect(opts: { name?: string }): BrowserPortLike;
    onMessage: {
      addListener(
        cb: (
          message: unknown,
          sender: { tab?: { id?: number } },
          sendResponse: (response: unknown) => void,
        ) => boolean | void,
      ): void;
    };
    onConnect: { addListener(cb: (port: BrowserPortLike) => void): void };
    lastError?: { message: string };
  };
}

/** Resolve the right global. Caller decides which manifest version it expects. */
export function getChromeGlobal(): BrowserNamespace {
  return (globalThis as unknown as { chrome: BrowserNamespace }).chrome;
}

export function getBrowserGlobal(): BrowserNamespace {
  return (globalThis as unknown as { browser: BrowserNamespace }).browser;
}
