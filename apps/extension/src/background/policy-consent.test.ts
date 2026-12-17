import { describe, expect, it } from "vitest";
import type { StorageArea } from "@tinker/core";
import { hashModCode, PolicyConsentStore } from "./policy-consent.js";

function makeStorage(): StorageArea {
  const values: Record<string, unknown> = {};
  return {
    async get<T>(keys: string | string[]): Promise<Record<string, T>> {
      const requested = typeof keys === "string" ? [keys] : keys;
      return Object.fromEntries(
        requested.filter((key) => key in values).map((key) => [key, values[key]]),
      ) as Record<string, T>;
    },
    async set(items): Promise<void> {
      Object.assign(values, items);
    },
    async remove(keys): Promise<void> {
      for (const key of typeof keys === "string" ? [keys] : keys) delete values[key];
    },
  };
}

describe("PolicyConsentStore", () => {
  it("binds approval to the exact code hash, source origin, and destination", async () => {
    const storage = new PolicyConsentStore(makeStorage());
    const codeHash = await hashModCode("h1{color:blue}", "");
    const changedCodeHash = await hashModCode("h1{color:red}", "");
    await storage.approve(codeHash, "https://example.test/article", [
      "https://api.example.test/v1",
    ]);

    await expect(
      storage.approvedDestinations(codeHash, "https://example.test/other"),
    ).resolves.toEqual(["https://api.example.test/v1"]);
    await expect(
      storage.approvedDestinations(changedCodeHash, "https://example.test/article"),
    ).resolves.toEqual([]);
    await expect(
      storage.approvedDestinations(codeHash, "https://other.example.test"),
    ).resolves.toEqual([]);
  });

  it("fails closed when stored consent data is malformed", async () => {
    const storage = makeStorage();
    await storage.set({ policyConsentRecordsV1: [{ codeHash: "not-a-hash" }] });

    await expect(
      new PolicyConsentStore(storage).approvedDestinations("a".repeat(64), "https://example.test"),
    ).rejects.toThrow("Stored policy consent data is invalid");
  });
});
