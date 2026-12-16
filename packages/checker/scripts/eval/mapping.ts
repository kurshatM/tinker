/**
 * @file Maps the checker's output into the shared scoring format.
 *
 * @remarks
 * The checker and the baseline report their answers differently. The baseline
 * returns none, a tier, or unclear directly. The checker returns a verdict kind
 * (violation, no_violation, unsupported, inconclusive) and a proposed action.
 * These two functions are the single place where the checker's output is
 * converted, so the run script and its tests share one definition, and the
 * scoring rules stated in the report match the code exactly.
 *
 * Both functions are pure: no I/O and no model calls.
 *
 * @packageDocumentation
 */

import type { ProposedAction, Verdict } from "../../src/api.js";
import type { RunVerdict } from "./shared.js";

/**
 * Converts the checker's verdict into the format both systems are scored in.
 *
 * @remarks
 * - `violation` becomes its tier. A violation with no tier cannot be scored as
 *   a tier, so it becomes `unclear` rather than guessing one.
 * - `no_violation` becomes `none`.
 * - `unsupported` and `inconclusive` become `unclear`: in both cases the
 *   checker could not decide, which is what the baseline's `unclear` means.
 *
 * @param v - The checker's verdict kind and tier.
 * @returns `none`, a tier from T1 to T4, or `unclear`.
 *
 * @example
 * mapVerdict({ verdict: "violation", tier: "T4" }); // "T4"
 * mapVerdict({ verdict: "inconclusive", tier: null }); // "unclear"
 */
export function mapVerdict(v: Pick<Verdict, "verdict" | "tier">): RunVerdict {
  switch (v.verdict) {
    case "violation":
      return v.tier ?? "unclear";
    case "no_violation":
      return "none";
    default:
      return "unclear";
  }
}

/**
 * Decides whether a checker run counts as sent to a reviewer.
 *
 * @remarks
 * Only an escalation counts. The Action agent marks every action except block
 * as needing approval, so approval alone would just mean "not blocked" and
 * would inflate three rows of Table 1. An escalation is the checker saying the
 * evidence does not settle the case, which is what the assignment means by
 * sent to a reviewer.
 *
 * @param action - The checker's proposed action.
 * @returns `true` only for `escalate_to_reviewer`.
 *
 * @example
 * isSentToReviewer({ type: "escalate_to_reviewer" }); // true
 * isSentToReviewer({ type: "hold_for_consent" }); // false
 */
export function isSentToReviewer(action: Pick<ProposedAction, "type">): boolean {
  return action.type === "escalate_to_reviewer";
}
