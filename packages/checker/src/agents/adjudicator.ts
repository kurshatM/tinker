// Adjudicator — deterministic policy application across all four tiers.
// The highest tier decides the action; every evidenced violation is cited.

import type {
  Finding,
  OutOfScopeSignal,
  PrecedentRef,
  TierId,
  Verdict,
} from "../api.js";
import { type Policy, getRule, getTier, tierRank } from "../policy/model.js";
import type { Precedent } from "./precedent-retriever.js";

export interface AdjudicationInput {
  policy: Policy;
  findings: Finding[];
  outOfScopeSignals: OutOfScopeSignal[];
  /** Past decisions with similar facts, most similar first. */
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

export function adjudicate(input: AdjudicationInput): Verdict {
  return withPrecedents(decideFromFindings(input), input.precedents ?? []);
}

function withPrecedents(verdict: Verdict, precedents: Precedent[]): Verdict {
  const refs: PrecedentRef[] = precedents.map((precedent) => ({
    caseId: precedent.caseId,
    verdict: precedent.verdict,
    rules: precedent.rules,
    similarity: precedent.similarity,
    ...(precedent.decidedBy ? { decidedBy: precedent.decidedBy } : {}),
  }));
  if (precedents.length === 0) return { ...verdict, precedents: refs };

  const sameOutcome = (precedent: Precedent) =>
    (precedent.outcome ?? precedent.verdict.split(" ")[0]) === verdict.verdict &&
    [...precedent.rules].sort().join(",") === [...verdict.citedRules].sort().join(",");
  const differing = precedents.filter(
    (precedent) => precedent.decidedBy !== "checker" && !sameOutcome(precedent),
  );
  const differingReviewers = differing.filter(
    (precedent) => precedent.decidedBy === "reviewer",
  );
  const differingOther = differing.filter(
    (precedent) => precedent.decidedBy !== "reviewer",
  );
  const consulted = `Similar past decisions consulted: ${precedents
    .map(
      (precedent) =>
        `${precedent.caseId} (${precedent.verdict}${precedent.rules.length ? ` ${precedent.rules.join(", ")}` : ""}; similarity ${precedent.similarity})`,
    )
    .join("; ")}.`;
  const difference = [
    differingReviewers.length
      ? ` A human decided a similar case differently: ${differingReviewers.map((precedent) => precedent.note).join(" | ")}. Weigh ${differingReviewers.length === 1 ? "it" : "them"} before approving.`
      : "",
    differingOther.length
      ? ` A prior decision differs from this result: ${differingOther.map((precedent) => precedent.note).join(" | ")}. Consider it during review.`
      : "",
  ].join("");
  const reviewerCount = precedents.filter(
    (precedent) => precedent.decidedBy === "reviewer",
  ).length;
  const advisory =
    `${reviewerCount || precedents.length} ${reviewerCount ? "reviewer " : ""}precedent(s) were supplied for comparison; they are advisory and do not override the current evidence or policy.`;
  return {
    ...verdict,
    precedents: refs,
    rationale: `${verdict.rationale} ${consulted}${difference} ${advisory}`,
  };
}

function decideFromFindings({
  policy,
  findings,
  outOfScopeSignals,
}: AdjudicationInput): Verdict {
  const violated = findings.filter((finding) => finding.status === "violated").sort(byRule);
  const unverified = findings.filter((finding) => finding.status === "unverified").sort(byRule);
  const unsupportedReasons = outOfScopeSignals.map(
    (signal) =>
      `${signal.rule ? ruleRef(policy, signal.rule) : signal.tier} — ${signal.signal} [${signal.source.replace("_", " ")}]`,
  );
  const base = {
    evaluatedTiers: ["T4", "T3", "T2", "T1"] as TierId[],
    notEvaluatedTiers: [] as TierId[],
    unsupportedReasons,
    unverifiedRules: uniqueRules(unverified),
  };
  const detail = (items: Finding[]) =>
    items.map((finding) => `${ruleRef(policy, finding.rule)}: ${finding.reason}`).join(" ");
  const citedRules = uniqueRules(violated);

  if (unsupportedReasons.length) {
    return {
      ...base,
      verdict: "unsupported",
      tier: null,
      citedRules,
      label: "Unsupported · evidence owner could not evaluate all policy tiers",
      rationale: `${unsupportedReasons.join("; ")} A human reviewer must resolve this evidence gap.`,
    };
  }

  for (const tier of ["T4", "T3", "T2", "T1"] as const) {
    const tierViolations = violated.filter((finding) => finding.tier === tier);
    if (tierViolations.length) {
      return {
        ...base,
        verdict: "violation",
        tier,
        citedRules,
        label: `Violation · ${tier} · ${citedRules.join(", ")}`,
        rationale: `${detail(violated)} The highest tier with an evidenced violation is ${tier} (${getTier(policy, tier).name}); every evidenced broken rule is listed (policy, How the rules are applied #1).`,
      };
    }

    const tierUnverified = unverified.filter((finding) => finding.tier === tier);
    if (tierUnverified.length) {
      return {
        ...base,
        verdict: "inconclusive",
        tier,
        citedRules,
        label: `Inconclusive · ${tier} unverified (${uniqueRules(tierUnverified).join(", ")})`,
        rationale: `${detail(tierUnverified)} Evidence at ${tier} is unsettled, so lower-tier results cannot determine the action. An unverified rule is never treated as passing (policy, How the rules are applied #4).${violated.length ? ` Other evidenced violations: ${citedRules.join(", ")}.` : ""}`,
      };
    }
  }

  const passed = findings.filter((finding) => finding.status === "passed");
  const notApplicable = findings.filter((finding) => finding.status === "not_applicable");
  return {
    ...base,
    verdict: "no_violation",
    tier: null,
    citedRules: [],
    label: "No violation · T1–T4 evaluated",
    rationale: `No policy rule is broken. ${passed.length} rule(s) passed and ${notApplicable.length} were not applicable. All four policy tiers were evaluated.`,
  };
}
