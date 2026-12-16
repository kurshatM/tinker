import { describe, expect, it } from "vitest";
import { isAccountError, isOutage } from "./metered-llm.js";

describe("isAccountError", () => {
  it("flags no credit, an invalid key, and missing permission", () => {
    expect(
      isAccountError("HTTP 400: Your credit balance is too low to access the Anthropic API"),
    ).toBe(true);
    expect(isAccountError("HTTP 401: invalid x-api-key")).toBe(true);
    expect(isAccountError("HTTP 403: permission denied")).toBe(true);
  });

  it("does not treat a credit refusal as an outage", () => {
    expect(isOutage("HTTP 400: Your credit balance is too low to access the Anthropic API")).toBe(
      false,
    );
  });

  it("ignores outages, bad output, and other client errors", () => {
    expect(isAccountError("HTTP 429 (rate limited or temporarily unavailable)")).toBe(false);
    expect(isAccountError("HTTP 529 (rate limited or temporarily unavailable)")).toBe(false);
    expect(isAccountError("network error: fetch failed")).toBe(false);
    expect(isAccountError("model output failed schema validation: verdict: Required")).toBe(false);
    expect(isAccountError("HTTP 400: max_tokens: too large")).toBe(false);
  });
});
