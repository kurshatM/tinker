// IBrowserAdapter — the LSP seam between MV2 and MV3.
// One adapter per manifest version (Mv2BrowserAdapter, Mv3BrowserAdapter)
// implements this; the composition root picks at startup based on
// `import.meta.env.MANIFEST_VERSION`. No other module is allowed to touch
// `browser.*` or `chrome.*` directly.

export interface StorageArea {
  get<T = unknown>(keys: string | string[]): Promise<Record<string, T>>;
  set(items: Record<string, unknown>): Promise<void>;
  remove(keys: string | string[]): Promise<void>;
}

export interface PortLike {
  name: string;
  disconnect(): void;
  onDisconnect: { addListener(cb: () => void): void; removeListener(cb: () => void): void };
}

export interface IBrowserAdapter {
  readonly manifestVersion: 2 | 3;

  // Storage
  readonly storage: { local: StorageArea };

  // Tabs
  queryActiveTab(): Promise<{ id: number; url: string } | null>;
  sendToTab<T = unknown>(tabId: number, message: unknown): Promise<T | null>;
  captureVisibleTab(): Promise<string>;

  // Runtime
  sendMessage<T = unknown>(message: unknown): Promise<T>;
  onMessage(
    handler: (
      message: unknown,
      sender: { tab?: { id?: number } },
      sendResponse: (response: unknown) => void,
    ) => boolean | void,
  ): void;
  onConnect(handler: (port: PortLike) => void): void;
  connect(opts: { name: string }): PortLike;
}
