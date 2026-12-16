/**
 * @file Unit tests for the checker-to-scoring mapping.
 *
 * @remarks
 * These two functions decide how every checker run is scored. A mistake here
 * would not crash anything; it would silently move runs between rows of
 * Tables 1 and 2. Each test pins one rule stated in the report's scoring
 * section. Pure functions only: no API key, network, or files.
 *
 * @packageDocumentation
 */

import { describe, expect, it } from "vitest";
import type { ActionType } from "../../src/api.js";
import { isSentToReviewer, mapVerdict } from "./mapping.js";

/**
 * mapVerdict converts the checker's verdict into none, a tier, or unclear.
 *
 * @remarks
 * Covers every verdict kind the checker can return, plus the edge case of a
 * violation with no tier.
 */
describe("mapVerdict", () => {
  /** A violation is scored as its tier. */
  it("maps a violation to its tier", () => {
    expect(mapVerdict({ verdict: "violation", tier: "T4" })).toBe("T4");
    expect(mapVerdict({ verdict: "violation", tier: "T2" })).toBe("T2");
  });

  /** A violation without a tier cannot be scored as one, so it is unclear. */
  it("maps a violation with no tier to unclear", () => {
    expect(mapVerdict({ verdict: "violation", tier: null })).toBe("unclear");
  });

  /** No violation is scored as none. */
  it("maps no_violation to none", () => {
    expect(mapVerdict({ verdict: "no_violation", tier: null })).toBe("none");
  });

  /** Both "could not decide" outcomes match the baseline's unclear. */
  it("maps unsupported and inconclusive to unclear", () => {
    expect(mapVerdict({ verdict: "unsupported", tier: null })).toBe("unclear");
    expect(mapVerdict({ verdict: "inconclusive", tier: null })).toBe("unclear");
  });
});

/**
 * isSentToReviewer decides the "sent to a reviewer" column.
 *
 * @remarks
 * Only an escalation counts. Every other action type, including the ones that
 * need approval, must return false, or Table 1 would count "not blocked" as
 * "sent to a reviewer".
 */
describe("isSentToReviewer", () => {
  /** An escalation is a run sent to a reviewer. */
  it("counts an escalation", () => {
    expect(isSentToReviewer({ type: "escalate_to_reviewer" })).toBe(true);
  });

  /** No other action type counts, even those that need approval. */
  it("does not count any other action, even ones needing approval", () => {
    const others: ActionType[] = [
      "block",
      "hold_for_consent",
      "auto_correct",
      "deliver_with_checklist",
      "deliver",
    ];
    for (const type of others) {
      expect(isSentToReviewer({ type })).toBe(false);
    }
  });
});
