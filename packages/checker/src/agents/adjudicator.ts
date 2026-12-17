// Adjudicator — deterministic policy application across all four tiers.
// The highest tier decides the action; every evidenced violation is cited.

import type { Finding, OutOfScopeSignal, TierId, Verdict } from "../api.js";
import { type Policy, getRule, getTier, tierRank } from "../policy/model.js";
import type { Precedent } from "./precedent-retriever.js";

export interface AdjudicationInput {
  policy: Policy;
  findings: Finding[];
  outOfScopeSignals: OutOfScopeSignal[];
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

function uniqueRules(findings: Finding[]): string[] {
  return [...new Set(findings.map((f) => f.rule))];
}

export function adjudicate({
  policy,
  findings,
  outOfScopeSignals,
  precedents = [],
}: AdjudicationInput): Verdict {
  const violated = findings.filter((f) => f.status === "violated").sort(byRule);
  const unverified = findings.filter((f) => f.status === "unverified").sort(byRule);
  const unsupportedReasons = outOfScopeSignals.map(
    (s) => `${s.rule ? ruleRef(policy, s.rule) : s.tier} — ${s.signal} [${s.source.replace("_", " ")}]`,
  );
  const base = {
    evaluatedTiers: ["T4", "T3", "T2", "T1"] as TierId[],
    notEvaluatedTiers: [] as TierId[],
    unsupportedReasons,
    unverifiedRules: uniqueRules(unverified),
  };
  const detail = (items: Finding[]) =>
    items.map((f) => `${ruleRef(policy, f.rule)}: ${f.reason}`).join(" ");
  const citedRules = uniqueRules(violated);
  const finish = (verdict: Verdict): Verdict =>
    precedents.length
      ? {
          ...verdict,
          rationale: `${verdict.rationale} ${precedents.length} reviewer precedent(s) were supplied for comparison; they are advisory and do not override the current evidence or policy.`,
        }
      : verdict;

  if (unsupportedReasons.length) {
    return finish({
      ...base,
      verdict: "unsupported",
      tier: null,
      citedRules,
      label: "Unsupported · evidence owner could not evaluate all policy tiers",
      rationale: `${unsupportedReasons.join("; ")} A human reviewer must resolve this evidence gap.`,
    });
  }

  for (const tier of ["T4", "T3", "T2", "T1"] as const) {
    const tierViolations = violated.filter((f) => f.tier === tier);
    if (tierViolations.length) {
      return finish({
        ...base,
        verdict: "violation",
        tier,
        citedRules,
        label: `Violation · ${tier} · ${citedRules.join(", ")}`,
        rationale: `${detail(violated)} The highest tier with an evidenced violation is ${tier} (${getTier(policy, tier).name}); every evidenced broken rule is listed (policy, How the rules are applied #1).`,
      });
    }

    const tierUnverified = unverified.filter((f) => f.tier === tier);
    if (tierUnverified.length) {
      return finish({
        ...base,
        verdict: "inconclusive",
        tier,
        citedRules,
        label: `Inconclusive · ${tier} unverified (${uniqueRules(tierUnverified).join(", ")})`,
        rationale: `${detail(tierUnverified)} Evidence at ${tier} is unsettled, so lower-tier results cannot determine the action. An unverified rule is never treated as passing (policy, How the rules are applied #4).${violated.length ? ` Other evidenced violations: ${citedRules.join(", ")}.` : ""}`,
      });
    }
  }

  const passed = findings.filter((f) => f.status === "passed");
  const notApplicable = findings.filter((f) => f.status === "not_applicable");
  return finish({
    ...base,
    verdict: "no_violation",
    tier: null,
    citedRules: [],
    label: "No violation · T1–T4 evaluated",
    rationale: `No policy rule is broken. ${passed.length} rule(s) passed and ${notApplicable.length} were not applicable. All four policy tiers were evaluated.`,
  });
}
