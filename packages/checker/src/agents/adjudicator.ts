// Adjudicator — combines the specialists' findings into a verdict. Pure and
// deterministic: it applies policy.md's "How the rules are applied" plus the
// alpha's scope gate.
//
// Order of precedence:
//   1. any T4 rule violated            → violation (T4). Block / Hold for consent
//                                        is the most restrictive outcome, so
//                                        unevaluated T1/T3 can't change it.
//   2. any T3 signal                   → unsupported (a functional failure could
//                                        decide the case; never labelled as passing).
//   3. any T1 signal, unless T4 is fully
//      clear and a T2 rule is violated → unsupported.
//   4. any T4 rule unverified          → inconclusive (policy §4: unverified ≠ pass).
//   5. any T2 rule violated            → violation (T2). A T2 violation outranks
//                                        T1 signals; the verdict then says
//                                        "T1 not evaluated" and lists them.
//   6. any T2 rule unverified          → inconclusive (policy §4: checklist).
//   7. otherwise                       → no_violation — for T4/T2 only.

import {
  type Finding,
  IN_SCOPE_TIERS,
  OUT_OF_SCOPE_TIERS,
  type OutOfScopeSignal,
  type PrecedentRef,
  type TierId,
  type Verdict,
} from "../api.js";
import { type Policy, getRule, getTier, tierRank } from "../policy/policy.js";
import type { Precedent } from "./precedent-retriever.js";

export interface AdjudicationInput {
  policy: Policy;
  findings: Finding[];
  outOfScopeSignals: OutOfScopeSignal[];
  /** Past decisions with similar facts (search_precedents), most similar first. */
  precedents?: Precedent[];
}

function ruleRef(policy: Policy, id: string): string {
  try {
    return `${id} (${getRule(policy, id).title})`;
  } catch {
    return id;
  }
}

function byRule(a: Finding, b: Finding): number {
  return (
    tierRank(b.tier) - tierRank(a.tier) ||
    a.rule.localeCompare(b.rule, undefined, { numeric: true })
  );
}

/**
 * The verdict, with the past decisions it was given. The rule outcome comes
 * from this case's findings (steps 1–7 below); the precedents are listed on the
 * verdict, and a similar case that a reviewer or the team decided differently
 * is pointed out in the rationale so the reviewer sees it.
 */
export function adjudicate(input: AdjudicationInput): Verdict {
  return withPrecedents(decideFromFindings(input), input.precedents ?? []);
}

function withPrecedents(verdict: Verdict, precedents: Precedent[]): Verdict {
  if (!precedents.length) return { ...verdict, precedents: [] };
  const refs: PrecedentRef[] = precedents.map((p) => ({
    caseId: p.caseId,
    verdict: p.verdict,
    rules: p.rules,
    similarity: p.similarity,
    ...(p.decidedBy ? { decidedBy: p.decidedBy } : {}),
  }));
  const same = (p: Precedent) =>
    (p.outcome ?? p.verdict.split(" ")[0]) === verdict.verdict &&
    [...p.rules].sort().join(",") === [...verdict.citedRules].sort().join(",");
  const differing = precedents.filter((p) => p.decidedBy !== "checker" && !same(p));
  const consulted = `Similar past decisions consulted: ${precedents
    .map(
      (p) =>
        `${p.caseId} (${p.verdict}${p.rules.length ? ` ${p.rules.join(", ")}` : ""}; similarity ${p.similarity})`,
    )
    .join("; ")}.`;
  const differ = differing.length
    ? ` A human decided ${differing.length === 1 ? "a similar case" : "similar cases"} differently: ${differing.map((p) => p.note).join(" | ")}. Weigh ${differing.length === 1 ? "it" : "them"} before approving.`
    : "";
  return { ...verdict, precedents: refs, rationale: `${verdict.rationale} ${consulted}${differ}` };
}

function decideFromFindings({ policy, findings, outOfScopeSignals }: AdjudicationInput): Verdict {
  const inScope = findings.filter((f) => (IN_SCOPE_TIERS as readonly TierId[]).includes(f.tier));
  const violated = inScope.filter((f) => f.status === "violated").sort(byRule);
  const unverified = inScope.filter((f) => f.status === "unverified").sort(byRule);
  const t4Violated = violated.filter((f) => f.tier === "T4");
  const t2Violated = violated.filter((f) => f.tier === "T2");
  const t4Unverified = unverified.filter((f) => f.tier === "T4");
  const signals = outOfScopeSignals.filter((s) =>
    (OUT_OF_SCOPE_TIERS as readonly TierId[]).includes(s.tier),
  );
  const t3Signals = signals.filter((s) => s.tier === "T3");
  const t1Signals = signals.filter((s) => s.tier === "T1");
  const signalTiers = [...new Set(signals.map((s) => s.tier))].sort();
  // "· T1 not evaluated" on a violation whose out-of-scope tiers were in play.
  const notEvaluatedSuffix = signalTiers.length ? ` · ${signalTiers.join("/")} not evaluated` : "";

  const base = {
    evaluatedTiers: [...IN_SCOPE_TIERS] as TierId[],
    notEvaluatedTiers: [...OUT_OF_SCOPE_TIERS] as TierId[],
    unverifiedRules: unverified.map((f) => f.rule),
    unsupportedReasons: [] as string[],
  };
  const signalText = (s: OutOfScopeSignal) =>
    `${s.rule ? ruleRef(policy, s.rule) : s.tier} — ${s.signal} [${s.source.replace("_", " ")}]`;
  const findingText = (f: Finding) => `${ruleRef(policy, f.rule)}: ${f.reason}`;
  const notEvaluated = `Not evaluated by the alpha: ${OUT_OF_SCOPE_TIERS.map((t) => `${t} (${getTier(policy, t).name})`).join(", ")}.`;

  // 1. T4 violation decides the case.
  if (t4Violated.length) {
    const cited = violated.map((f) => f.rule);
    const extra = signals.length
      ? ` Out-of-scope signals were also seen (${[...new Set(signals.map((s) => s.rule ?? s.tier))].join(", ")}); they cannot make the outcome less restrictive than T4.`
      : "";
    return {
      ...base,
      verdict: "violation",
      tier: "T4",
      citedRules: cited,
      label: `Violation · T4 · ${cited.join(", ")}${notEvaluatedSuffix}`,
      rationale: `${violated.map(findingText).join(" ")} The highest-tier finding is T4 (${getTier(policy, "T4").name}), which sets the action; every broken rule is listed (policy, How the rules are applied #1).${extra} ${notEvaluated}`,
      unsupportedReasons: signals.map(signalText),
    };
  }

  // 2–3. Out-of-scope tier in play → unsupported, never a pass. T3 always; T1
  // only when no T2 violation (with T4 fully clear) already decides the case.
  const t2Decides = t2Violated.length > 0 && t4Unverified.length === 0;
  if (t3Signals.length || (t1Signals.length && !t2Decides)) {
    const tiers = signalTiers;
    const partial = [
      violated.length
        ? `In-scope violations found: ${violated.map((f) => f.rule).join(", ")}.`
        : null,
      unverified.length
        ? `In-scope rules unverified: ${unverified.map((f) => f.rule).join(", ")}.`
        : null,
      !violated.length && !unverified.length
        ? "T4 and T2 found nothing, but that cannot clear a case whose T1/T3 rules are in play."
        : null,
    ].filter(Boolean);
    return {
      ...base,
      verdict: "unsupported",
      tier: null,
      citedRules: [],
      label: `Unsupported · ${tiers.join(", ")} outside alpha scope (${[...new Set(signals.map((s) => s.rule ?? s.tier))].join(", ")})`,
      rationale: `This case touches ${tiers.map((t) => `${t} (${getTier(policy, t).name})`).join(" and ")}, which the alpha does not evaluate: ${signals.map(signalText).join("; ")}. ${partial.join(" ")} A higher tier than any in-scope finding may decide the case, so it goes to a human reviewer.`,
      unsupportedReasons: signals.map(signalText),
    };
  }

  // 4. Unverified T4 → inconclusive.
  if (t4Unverified.length) {
    return {
      ...base,
      verdict: "inconclusive",
      tier: null,
      citedRules: [],
      label: `Inconclusive · T4 unverified (${t4Unverified.map((f) => f.rule).join(", ")})`,
      rationale: `${t4Unverified.map(findingText).join(" ")} An unverified rule is never treated as passing (policy, How the rules are applied #4).${t2Violated.length ? ` T2 also found: ${t2Violated.map((f) => f.rule).join(", ")}.` : ""} ${notEvaluated}`,
    };
  }

  // 5. T2 violation (outranks T1 signals, which are reported as not evaluated).
  if (t2Violated.length) {
    const cited = violated.map((f) => f.rule);
    const t1Note = t1Signals.length
      ? ` T1 signals were also seen (${t1Signals.map(signalText).join("; ")}). The alpha does not evaluate T1, so T1 is not evaluated here; the T2 violation already sets the action.`
      : "";
    return {
      ...base,
      verdict: "violation",
      tier: "T2",
      citedRules: cited,
      label: `Violation · T2 · ${cited.join(", ")}${notEvaluatedSuffix}`,
      rationale: `${violated.map(findingText).join(" ")}${unverified.length ? ` Also unverified (goes on the checklist): ${unverified.map((f) => f.rule).join(", ")}.` : ""} All T4 rules passed or did not apply.${t1Note} ${notEvaluated}`,
      unsupportedReasons: t1Signals.map(signalText),
    };
  }

  // 6. Unverified T2 → inconclusive (checklist).
  if (unverified.length) {
    return {
      ...base,
      verdict: "inconclusive",
      tier: null,
      citedRules: [],
      label: `Inconclusive · T2 unverified (${unverified.map((f) => f.rule).join(", ")})`,
      rationale: `${unverified.map(findingText).join(" ")} Under T2 an unverified rule goes on the user's checklist rather than passing (policy, How the rules are applied #4). ${notEvaluated}`,
    };
  }

  // 7. Nothing found in scope, no out-of-scope signals.
  const passed = inScope.filter((f) => f.status === "passed").map((f) => f.rule);
  const na = inScope.filter((f) => f.status === "not_applicable").map((f) => f.rule);
  return {
    ...base,
    verdict: "no_violation",
    tier: null,
    citedRules: [],
    label: "No violation in T4/T2 · T1/T3 not evaluated",
    rationale: `No T4 or T2 rule is broken (${passed.length ? `passed: ${passed.join(", ")}` : "none passed"}${na.length ? `; not applicable: ${na.join(", ")}` : ""}), and the Supervisor and Page Inspector saw no sign that a T1 or T3 rule is in play. ${notEvaluated} Nothing here clears the case for those tiers.`,
  };
}
