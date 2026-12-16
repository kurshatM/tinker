import { describe, expect, it } from "vitest";
import { hadFailedCall } from "./shared.js";

describe("hadFailedCall", () => {
  it("flags a verdict that survived a failed model call", () => {
    expect(
      hadFailedCall({
        verdict: "unclear",
        llm_failures: ["HTTP 400: Your credit balance is too low"],
      }),
    ).toBe(true);
  });

  it("ignores clean runs and runs already counted as failed", () => {
    expect(hadFailedCall({ verdict: "T2", llm_failures: [] })).toBe(false);
    expect(
      hadFailedCall({
        verdict: "error",
        llm_failures: ["empty model response (possible refusal)"],
      }),
    ).toBe(false);
  });
});
