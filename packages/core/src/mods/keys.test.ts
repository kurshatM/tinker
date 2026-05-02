import { describe, expect, it } from "vitest";
import { MODS_PREFIX, getAllStorageKeys, getStorageKey } from "./keys.js";

describe("getStorageKey", () => {
  it("uses hostname for domain scope", () => {
    expect(getStorageKey("domain", "example.com", "https://example.com/foo")).toBe(
      `${MODS_PREFIX}example.com`,
    );
  });

  it("uses full url for page scope", () => {
    expect(getStorageKey("page", "example.com", "https://example.com/foo")).toBe(
      `${MODS_PREFIX}https://example.com/foo`,
    );
  });
});

describe("getAllStorageKeys", () => {
  it("returns [domain-key, page-key] in that order", () => {
    expect(getAllStorageKeys("example.com", "https://example.com/foo")).toEqual([
      `${MODS_PREFIX}example.com`,
      `${MODS_PREFIX}https://example.com/foo`,
    ]);
  });
});
