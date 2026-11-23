// SpendGuardGraderLlm: the corpus runner's protection against paying for
// calls that can't help. The inner model is a FakeGraderLlm whose thrown
// messages are the exact strings AnthropicDirectClient throws.

import { describe, expect, it } from "vitest";
import { z } from "zod";
import type { LlmJsonRequest } from "../ports/IGraderLlm.js";
import {
  FakeGraderLlm,
  NOT_SENT,
  RetryingGraderLlm,
  SpendGuardGraderLlm,
  classifyFailure,
} from "./llm.js";

const req: LlmJsonRequest<{ ok: boolean }> = {
  agent: "code_auditor",
  system: "s",
  user: "u",
  schema: z.object({ ok: z.boolean() }),
};

const NO_CREDIT = "Something went wrong. Please try again."; // any 4xx but 401/429
const RATE_LIMITED = "Rate limited. Please wait a moment and try again.";
const CUT_OFF =
  "Claude's response was too long and got cut off. Try a simpler or more specific request.";

/** Inner model that plays back one behavior per call: a reply, or a thrown error. */
function scripted(steps: Array<{ reply: unknown } | { throw: string }>) {
  let i = 0;
  return new FakeGraderLlm(() => {
    const s = steps[Math.min(i++, steps.length - 1)];
    if (!s) throw new Error("no step");
    if ("throw" in s) throw new Error(s.throw);
    return s.reply;
  });
}
const good = { reply: { ok: true } };

describe("classifyFailure", () => {
  it("separates billed, maybe-billed, and rejected failures", () => {
    const f = (error: string, raw?: string) =>
      classifyFailure(
        raw === undefined
          ? { ok: false, error, durationMs: 0 }
          : { ok: false, error, raw, durationMs: 0 },
      );
    expect(f("model output failed schema validation: x", "{}")).toBe("billed_unusable");
    expect(f("empty model response (possible refusal)", "")).toBe("billed_unusable");
    expect(f(CUT_OFF)).toBe("billed_unusable");
    expect(f("TIMEOUT")).toBe("maybe_billed");
    expect(f(RATE_LIMITED)).toBe("rejected_transient");
    expect(f("API is temporarily unavailable. Try again shortly.")).toBe("rejected_transient");
    expect(f(NO_CREDIT)).toBe("rejected_account");
    expect(f("Invalid API key. Please check your key.")).toBe("rejected_account");
  });
});

describe("SpendGuardGraderLlm", () => {
  it("stops on the first account-level rejection; later calls never reach the API", async () => {
    const inner = scripted([{ throw: NO_CREDIT }]);
    const guard = new SpendGuardGraderLlm(inner, { maxCalls: 100 });
    const first = await guard.completeJson(req);
    expect(first.ok).toBe(false);
    for (let i = 0; i < 5; i++) {
      const r = await guard.completeJson(req);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error.startsWith(NOT_SENT)).toBe(true);
    }
    expect(inner.calls).toHaveLength(1);
    expect(guard.stopped).toBe(true);
    expect(guard.stoppedBy).toEqual({ agent: "code_auditor", error: NO_CREDIT });
    expect(guard.billed).toBe(0);
    expect(guard.rejected).toBe(1);
  });

  it("enforces the cap, even for calls already in flight together", async () => {
    const inner = scripted([good]);
    const guard = new SpendGuardGraderLlm(inner, { maxCalls: 2 });
    const rs = await Promise.all(Array.from({ length: 5 }, () => guard.completeJson(req)));
    expect(inner.calls).toHaveLength(2);
    expect(rs.filter((r) => r.ok)).toHaveLength(2);
    expect(guard.billed).toBe(2);
    expect(guard.stopReason).toMatch(/cap of 2/);
  });

  it("a cap of 0 sends nothing", async () => {
    const inner = scripted([good]);
    const guard = new SpendGuardGraderLlm(inner, { maxCalls: 0 });
    expect((await guard.completeJson(req)).ok).toBe(false);
    expect(inner.calls).toHaveLength(0);
  });

  it("rate limits aren't billed, don't count toward the cap, and don't stop the run", async () => {
    const inner = scripted([{ throw: RATE_LIMITED }, { throw: RATE_LIMITED }, good]);
    const guard = new SpendGuardGraderLlm(inner, { maxCalls: 1 });
    const retrying = new RetryingGraderLlm(guard, 4, 0, async () => {});
    const r = await retrying.completeJson(req);
    expect(r.ok).toBe(true);
    expect(inner.calls).toHaveLength(3);
    expect(guard.rejected).toBe(2);
    expect(guard.billed).toBe(1);
    expect(guard.stopped).toBe(false);
  });

  it("stops after 3 unusable paid replies in a row (cut off, malformed, schema)", async () => {
    const inner = scripted([
      { throw: CUT_OFF },
      { reply: "not json" },
      { reply: { ok: "x" } },
      good,
    ]);
    const guard = new SpendGuardGraderLlm(inner, { maxCalls: 100 });
    for (let i = 0; i < 4; i++) await guard.completeJson(req);
    expect(inner.calls).toHaveLength(3);
    expect(guard.unusable).toBe(3);
    expect(guard.billed).toBe(3);
    expect(guard.stopReason).toMatch(/3 paid replies in a row/);
  });

  it("a usable reply resets the unusable-in-a-row count", async () => {
    const inner = scripted([
      { reply: "x" },
      { reply: "x" },
      good,
      { reply: "x" },
      { reply: "x" },
      good,
    ]);
    const guard = new SpendGuardGraderLlm(inner, { maxCalls: 100 });
    for (let i = 0; i < 6; i++) await guard.completeJson(req);
    expect(inner.calls).toHaveLength(6);
    expect(guard.stopped).toBe(false);
    expect(guard.usable).toBe(2);
    expect(guard.unusable).toBe(4);
  });

  it("RetryingGraderLlm doesn't retry a call the guard refused to send", async () => {
    const inner = scripted([good]);
    const guard = new SpendGuardGraderLlm(inner, { maxCalls: 0 });
    let sleeps = 0;
    const retrying = new RetryingGraderLlm(guard, 4, 0, async () => {
      sleeps++;
    });
    const r = await retrying.completeJson(req);
    expect(r.ok).toBe(false);
    expect(sleeps).toBe(0);
  });
});
