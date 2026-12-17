import { describe, expect, it, vi } from "vitest";
import type { ModRecord } from "../../mods/types.js";
import type { IInjector } from "../../ports/IInjector.js";
import type { IModStore } from "../../ports/IModStore.js";
import { ReinjectOnLoad } from "./ReinjectOnLoad.js";

const mod: ModRecord = {
  id: "saved-1",
  prompt: "make headings blue",
  css: "h1{color:blue}",
  js: "",
  enabled: true,
  scope: "page",
  createdAt: 1,
};

describe("ReinjectOnLoad", () => {
  it("does not apply saved code unless the current-page policy review approves it", async () => {
    const inject = vi.fn();
    const injector: IInjector = {
      inject,
      remove: vi.fn(),
      forceLazyImages: vi.fn(),
    };
    const modStore = { list: vi.fn(async () => [mod]) } as unknown as IModStore;
    const persistence = new ReinjectOnLoad({
      modStore,
      injector,
      getLocation: () => ({ hostname: "example.test", href: "https://example.test/" }),
      authorizeMod: async () => ({ allowed: false, reason: "R4.1 unverified" }),
    });

    await persistence.loadAndInject();

    expect(inject).not.toHaveBeenCalled();
  });

  it("re-injects the saved mod after a clean current-page review", async () => {
    const inject = vi.fn();
    const injector: IInjector = {
      inject,
      remove: vi.fn(),
      forceLazyImages: vi.fn(),
    };
    const modStore = { list: vi.fn(async () => [mod]) } as unknown as IModStore;
    const authorizeMod = vi.fn(async () => ({ allowed: true, reason: "T4 passed" }));
    const persistence = new ReinjectOnLoad({
      modStore,
      injector,
      getLocation: () => ({ hostname: "example.test", href: "https://example.test/" }),
      authorizeMod,
    });

    await persistence.loadAndInject();

    expect(authorizeMod).toHaveBeenCalledWith(mod);
    expect(inject).toHaveBeenCalledWith(mod);
  });
});
