import { beforeEach, describe, expect, it } from "vitest";
import type { ModRecord } from "../../mods/types.js";
import type { IBrowserAdapter, PortLike, StorageArea } from "../../ports/IBrowserAdapter.js";
import { LocalStorageModStore } from "./LocalStorageModStore.js";

function makeMod(id: string, overrides: Partial<ModRecord> = {}): ModRecord {
  return {
    id,
    prompt: `prompt-${id}`,
    css: "",
    js: "",
    enabled: true,
    scope: "page",
    createdAt: 1,
    ...overrides,
  };
}

function createMemoryAdapter(): IBrowserAdapter & { _store: Map<string, unknown> } {
  const store = new Map<string, unknown>();
  // The interface is generic in T; the fake widens to unknown and lets the
  // call site cast back. Same approach used elsewhere for fake adapters.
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

describe("LocalStorageModStore", () => {
  const HOST = "example.com";
  const URL = "https://example.com/page";
  const KEY_DOMAIN = `mods::${HOST}`;
  const KEY_PAGE = `mods::${URL}`;

  let adapter: ReturnType<typeof createMemoryAdapter>;
  let store: LocalStorageModStore;

  beforeEach(() => {
    adapter = createMemoryAdapter();
    store = new LocalStorageModStore({ browserAdapter: adapter });
  });

  it("list() concatenates domain + page keys", async () => {
    adapter._store.set(KEY_DOMAIN, [makeMod("d1")]);
    adapter._store.set(KEY_PAGE, [makeMod("p1"), makeMod("p2")]);
    const out = await store.list(HOST, URL);
    expect(out.map((m) => m.id)).toEqual(["d1", "p1", "p2"]);
  });

  it("list() returns [] when nothing stored", async () => {
    expect(await store.list(HOST, URL)).toEqual([]);
  });

  it("save() upserts on existing id", async () => {
    adapter._store.set(KEY_PAGE, [makeMod("a"), makeMod("b")]);
    await store.save("page", HOST, URL, makeMod("a", { prompt: "updated" }));
    const stored = adapter._store.get(KEY_PAGE) as ModRecord[];
    expect(stored).toHaveLength(2);
    expect(stored.find((m) => m.id === "a")?.prompt).toBe("updated");
  });

  it("save() appends a new mod", async () => {
    await store.save("page", HOST, URL, makeMod("new"));
    const stored = adapter._store.get(KEY_PAGE) as ModRecord[];
    expect(stored.map((m) => m.id)).toEqual(["new"]);
  });

  it("save() to domain scope writes to domain key", async () => {
    await store.save("domain", HOST, URL, makeMod("d1"));
    expect(adapter._store.get(KEY_DOMAIN)).toBeDefined();
    expect(adapter._store.get(KEY_PAGE)).toBeUndefined();
  });

  it("setEnabled() flips the flag in place", async () => {
    adapter._store.set(KEY_PAGE, [makeMod("a", { enabled: true })]);
    await store.setEnabled(KEY_PAGE, "a", false);
    expect((adapter._store.get(KEY_PAGE) as ModRecord[])[0]?.enabled).toBe(false);
  });

  it("setEnabled() is a no-op for unknown id", async () => {
    adapter._store.set(KEY_PAGE, [makeMod("a")]);
    await store.setEnabled(KEY_PAGE, "missing", false);
    expect((adapter._store.get(KEY_PAGE) as ModRecord[])[0]?.enabled).toBe(true);
  });

  it("remove() filters by id", async () => {
    adapter._store.set(KEY_PAGE, [makeMod("a"), makeMod("b")]);
    await store.remove(KEY_PAGE, "a");
    expect((adapter._store.get(KEY_PAGE) as ModRecord[]).map((m) => m.id)).toEqual(["b"]);
  });

  it("clear() empties both keys", async () => {
    adapter._store.set(KEY_DOMAIN, [makeMod("d1")]);
    adapter._store.set(KEY_PAGE, [makeMod("p1")]);
    await store.clear(HOST, URL);
    expect(adapter._store.get(KEY_DOMAIN)).toEqual([]);
    expect(adapter._store.get(KEY_PAGE)).toEqual([]);
  });
});
