import { describe, expect, it } from "vitest";
import {
  type TokenStorage,
  WEB_TOKEN_KEY,
  clearWebToken,
  readWebToken,
  saveWebToken,
} from "./web-token.js";

function memoryStorage(): TokenStorage & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, v),
    removeItem: (k) => void data.delete(k),
  };
}

const blocked: TokenStorage = {
  getItem: () => {
    throw new Error("SecurityError");
  },
  setItem: () => {
    throw new Error("QuotaExceededError");
  },
  removeItem: () => {
    throw new Error("SecurityError");
  },
};

describe("web reviewer token (localStorage)", () => {
  it("saves trimmed, reads back, and forgets", () => {
    const s = memoryStorage();
    expect(readWebToken(s)).toBeNull();
    expect(saveWebToken("  abc123  ", s)).toBe(true);
    expect(s.data.get(WEB_TOKEN_KEY)).toBe("abc123");
    expect(readWebToken(s)).toBe("abc123");
    clearWebToken(s);
    expect(readWebToken(s)).toBeNull();
  });

  it("treats a blank stored value as no token", () => {
    const s = memoryStorage();
    s.data.set(WEB_TOKEN_KEY, "   ");
    expect(readWebToken(s)).toBeNull();
  });

  it("never throws when storage is blocked or missing", () => {
    expect(readWebToken(blocked)).toBeNull();
    expect(saveWebToken("abc", blocked)).toBe(false);
    expect(() => clearWebToken(blocked)).not.toThrow();
    expect(readWebToken(null)).toBeNull();
    expect(saveWebToken("abc", null)).toBe(false);
  });
});
