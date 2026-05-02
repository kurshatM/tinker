import { describe, expect, it, vi } from "vitest";
import { BackgroundActions } from "../../messages/actions.js";
import type { IBrowserAdapter, PortLike, StorageArea } from "../../ports/IBrowserAdapter.js";
import { TypedMessageBus } from "./TypedMessageBus.js";

type OnMessageCb = (
  message: unknown,
  sender: { tab?: { id?: number } },
  sendResponse: (response: unknown) => void,
) => boolean | void;

function createFakeBrowserAdapter(): IBrowserAdapter & {
  _emit: (msg: unknown, sender?: { tab?: { id?: number } }) => Promise<unknown>;
  _sendToTab: ReturnType<typeof vi.fn>;
  _sendMessage: ReturnType<typeof vi.fn>;
} {
  let messageCb: OnMessageCb | null = null;
  // The fakes intentionally widen to `unknown` to satisfy the generic
  // signature in IBrowserAdapter without having to thread a generic.
  const sendToTab = vi.fn<(tabId: number, msg: unknown) => Promise<unknown>>(
    async () => null,
  );
  const sendMessage = vi.fn<(msg: unknown) => Promise<unknown>>(async () => undefined);

  const storage: { local: StorageArea } = {
    local: {
      get: () => Promise.resolve({}),
      set: () => Promise.resolve(),
      remove: () => Promise.resolve(),
    },
  };

  return {
    manifestVersion: 3,
    storage,
    queryActiveTab: () => Promise.resolve(null),
    // Cast through unknown: the fakes return unknown, but IBrowserAdapter
    // declares them as generic. The bus only ever stores T as Response<A>.
    sendToTab: sendToTab as unknown as IBrowserAdapter["sendToTab"],
    captureVisibleTab: () => Promise.resolve(""),
    sendMessage: sendMessage as unknown as IBrowserAdapter["sendMessage"],
    onMessage: (cb) => {
      messageCb = cb;
    },
    onConnect: () => undefined,
    connect: (): PortLike => ({
      name: "stub",
      disconnect: () => undefined,
      onDisconnect: { addListener: () => undefined, removeListener: () => undefined },
    }),
    _emit: async (msg, sender = { tab: { id: 1 } }) => {
      return new Promise((resolve) => {
        if (!messageCb) {
          resolve(undefined);
          return;
        }
        const ret = messageCb(msg, sender, resolve);
        if (ret !== true) {
          // Sync handler — sendResponse already called or no response.
          // Resolve with undefined if it wasn't.
          setTimeout(() => resolve(undefined), 0);
        }
      });
    },
    _sendToTab: sendToTab,
    _sendMessage: sendMessage,
  };
}

describe("TypedMessageBus", () => {
  it("throws on duplicate handler registration", () => {
    const adapter = createFakeBrowserAdapter();
    const bus = new TypedMessageBus({ browserAdapter: adapter });
    bus.on(BackgroundActions.GetJobStatus, () => ({ active: false }));
    expect(() => bus.on(BackgroundActions.GetJobStatus, () => ({ active: false }))).toThrow(
      /duplicate handler/,
    );
  });

  it("dispatches a sync handler and returns its value via sendResponse", async () => {
    const adapter = createFakeBrowserAdapter();
    const bus = new TypedMessageBus({ browserAdapter: adapter });
    bus.on(BackgroundActions.GetJobStatus, () => ({ active: false }));
    bus.start();

    const response = await adapter._emit({ action: BackgroundActions.GetJobStatus });
    expect(response).toEqual({ active: false });
  });

  it("dispatches an async handler and resolves with its value", async () => {
    const adapter = createFakeBrowserAdapter();
    const bus = new TypedMessageBus({ browserAdapter: adapter });
    bus.on(BackgroundActions.TestApiKey, async () => ({ ok: true as const }));
    bus.start();

    const response = await adapter._emit({
      action: BackgroundActions.TestApiKey,
      key: "sk-ant-test",
    });
    expect(response).toEqual({ ok: true });
  });

  it("ignores messages whose action has no registered handler", async () => {
    const adapter = createFakeBrowserAdapter();
    const bus = new TypedMessageBus({ browserAdapter: adapter });
    bus.start();

    const response = await adapter._emit({ action: "nope" });
    expect(response).toBeUndefined();
  });

  it("ignores messages that aren't shaped like { action }", async () => {
    const adapter = createFakeBrowserAdapter();
    const bus = new TypedMessageBus({ browserAdapter: adapter });
    bus.on(BackgroundActions.GetJobStatus, () => ({ active: false }));
    bus.start();

    expect(await adapter._emit("not an object")).toBeUndefined();
    expect(await adapter._emit({ no: "action" })).toBeUndefined();
  });

  it("passes sender.tab.id through to the handler", async () => {
    const adapter = createFakeBrowserAdapter();
    const bus = new TypedMessageBus({ browserAdapter: adapter });
    let observedTabId: number | undefined;
    bus.on(BackgroundActions.GetJobStatus, (_req, sender) => {
      observedTabId = sender.tabId;
      return { active: false };
    });
    bus.start();

    await adapter._emit({ action: BackgroundActions.GetJobStatus }, { tab: { id: 42 } });
    expect(observedTabId).toBe(42);
  });

  it("start() is idempotent (no double-listen)", () => {
    const adapter = createFakeBrowserAdapter();
    const onMessageSpy = vi.spyOn(adapter, "onMessage");
    const bus = new TypedMessageBus({ browserAdapter: adapter });
    bus.start();
    bus.start();
    expect(onMessageSpy).toHaveBeenCalledTimes(1);
  });

  it("sendToBackground forwards via browserAdapter.sendMessage", async () => {
    const adapter = createFakeBrowserAdapter();
    const bus = new TypedMessageBus({ browserAdapter: adapter });
    await bus.sendToBackground({ action: BackgroundActions.CancelJob } as never);
    expect(adapter._sendMessage).toHaveBeenCalledWith({ action: BackgroundActions.CancelJob });
  });

  it("sendToTab forwards via browserAdapter.sendToTab", async () => {
    const adapter = createFakeBrowserAdapter();
    const bus = new TypedMessageBus({ browserAdapter: adapter });
    await bus.sendToTab(7, { action: BackgroundActions.CancelJob } as never);
    expect(adapter._sendToTab).toHaveBeenCalledWith(7, { action: BackgroundActions.CancelJob });
  });
});
