import { beforeEach, describe, expect, it } from "vitest";
import { createJob } from "../../jobs/create-job.js";
import { JobStep } from "../../jobs/steps.js";
import type { Job } from "../../jobs/types.js";
import type { IBrowserAdapter, PortLike, StorageArea } from "../../ports/IBrowserAdapter.js";
import { InMemoryJobStore } from "./InMemoryJobStore.js";

function createMemoryAdapter(): IBrowserAdapter & { _store: Map<string, unknown> } {
  const store = new Map<string, unknown>();
  const local = {
    get: async (keys: string | string[]) => {
      const out: Record<string, unknown> = {};
      const list = Array.isArray(keys) ? keys : [keys];
      for (const k of list) if (store.has(k)) out[k] = store.get(k);
      return out;
    },
    set: async (items: Record<string, unknown>) => {
      for (const [k, v] of Object.entries(items)) store.set(k, v);
    },
    remove: async (keys: string | string[]) => {
      const list = Array.isArray(keys) ? keys : [keys];
      for (const k of list) store.delete(k);
    },
  } as unknown as StorageArea;
  return {
    manifestVersion: 3,
    storage: { local },
    queryActiveTab: () => Promise.resolve(null),
    sendToTab: () => Promise.resolve(null) as unknown as Promise<never>,
    captureVisibleTab: () => Promise.resolve(""),
    sendMessage: () => Promise.resolve(undefined) as unknown as Promise<never>,
    onMessage: () => undefined,
    onConnect: () => undefined,
    connect: (): PortLike => ({
      name: "",
      disconnect: () => undefined,
      onDisconnect: { addListener: () => undefined, removeListener: () => undefined },
    }),
    _store: store,
  };
}

const baseJob = (): Job =>
  createJob(
    {
      tabId: 1,
      prompt: "p",
      scope: "page",
      url: "https://x",
      hostname: "x",
      storageKey: "k",
      existingPrompts: [],
      modelOverride: "auto",
      modeOverride: "verified",
    },
    { now: () => 100 },
  );

describe("InMemoryJobStore", () => {
  let adapter: ReturnType<typeof createMemoryAdapter>;
  let store: InMemoryJobStore;

  beforeEach(() => {
    adapter = createMemoryAdapter();
    store = new InMemoryJobStore({ browserAdapter: adapter });
  });

  it("get/set/clear in memory", () => {
    expect(store.get()).toBeNull();
    const j = baseJob();
    store.set(j);
    expect(store.get()).toBe(j);
    store.clear();
    expect(store.get()).toBeNull();
  });

  it("persist writes the job (sans screenshot) to storage", async () => {
    const j: Job = { ...baseJob(), screenshot: "data:image/png;base64,XXX" };
    store.set(j);
    await store.persist();
    const stored = adapter._store.get("activeJob") as Record<string, unknown>;
    expect(stored).toBeDefined();
    expect(stored["screenshot"]).toBeUndefined();
    expect(stored["modId"]).toBe(j.modId);
  });

  it("persist removes the storage key when active is null", async () => {
    adapter._store.set("activeJob", { foo: 1 });
    store.clear();
    await store.persist();
    expect(adapter._store.has("activeJob")).toBe(false);
  });

  it("restore demotes mid-flight steps to AwaitingConfirm", async () => {
    const persistedJob = { ...baseJob(), step: JobStep.Generating };
    adapter._store.set("activeJob", persistedJob);
    const restored = await store.restore();
    expect(restored?.step).toBe(JobStep.AwaitingConfirm);
    expect(store.get()?.step).toBe(JobStep.AwaitingConfirm);
  });

  it("restore preserves AwaitingConfirm as-is", async () => {
    const persistedJob = { ...baseJob(), step: JobStep.AwaitingConfirm };
    adapter._store.set("activeJob", persistedJob);
    const restored = await store.restore();
    expect(restored?.step).toBe(JobStep.AwaitingConfirm);
  });

  it("restore drops Done jobs and clears the storage key", async () => {
    adapter._store.set("activeJob", { ...baseJob(), step: JobStep.Done });
    const restored = await store.restore();
    expect(restored).toBeNull();
    expect(adapter._store.has("activeJob")).toBe(false);
  });

  it("restore drops Error jobs", async () => {
    adapter._store.set("activeJob", { ...baseJob(), step: JobStep.Error });
    const restored = await store.restore();
    expect(restored).toBeNull();
  });

  it("drops consent waits that cannot resume after a worker restart", async () => {
    adapter._store.set("activeJob", {
      ...baseJob(),
      step: JobStep.AwaitingPolicyConsent,
      policyConsentRequest: {
        codeHash: "a".repeat(64),
        pageOrigin: "https://example.test",
        destinations: ["https://api.example.test/v1"],
        request: "p",
      },
    });

    expect(await store.restore()).toBeNull();
    expect(adapter._store.has("activeJob")).toBe(false);
  });

  it("restore zeroes screenshot and aborted on the resumed job", async () => {
    adapter._store.set("activeJob", {
      ...baseJob(),
      step: JobStep.AwaitingConfirm,
      screenshot: "x",
      aborted: true,
    });
    const restored = await store.restore();
    expect(restored?.screenshot).toBeNull();
    expect(restored?.aborted).toBe(false);
  });

  it("restore returns null on empty storage", async () => {
    expect(await store.restore()).toBeNull();
  });
});
