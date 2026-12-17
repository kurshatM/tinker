// Display helpers for the review page. Pure functions — tested in format.test.ts.

import type {
  ActionType,
  CaseStatus,
  ExecutionStatus,
  FindingStatus,
  OverrideOutcome,
  PolicySummary,
  TierId,
  Verdict,
  VerdictKind,
} from "@tinker/checker/api";

export const VERDICT_TEXT: Record<VerdictKind, string> = {
  violation: "Violation",
  unsupported: "Unsupported",
  inconclusive: "Inconclusive",
  no_violation: "No violation",
};

export const STATUS_TEXT: Record<FindingStatus, string> = {
  violated: "violated",
  passed: "passed",
  unverified: "unverified",
  not_applicable: "n/a",
};

export const ACTION_TEXT: Record<ActionType, string> = {
  block: "Block",
  hold_for_consent: "Hold for consent",
  auto_correct: "Auto-correct",
  deliver_with_checklist: "Deliver with checklist",
  report_failure: "Report failure",
  deliver: "Deliver",
  escalate_to_reviewer: "Escalate to reviewer",
};

export const CASE_STATUS_TEXT: Record<CaseStatus, string> = {
  not_run: "Not run",
  running: "Running",
  awaiting_review: "Awaiting review",
  closed: "Closed",
  failed: "Failed",
};

export const EXECUTION_TEXT: Record<ExecutionStatus, string> = {
  pending: "running",
  succeeded: "ran",
  failed: "failed",
  interrupted: "interrupted by a server restart",
};

export const OUTCOME_TEXT: Record<OverrideOutcome, string> = {
  no_violation: "No violation (the code is fine)",
  violation: "Violation (name the broken rules)",
  unsupported: "Unsupported (needs a human; out of scope)",
};

/** "1:05" for a running job's elapsed time. */
export function formatElapsed(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

export const AGENT_TEXT: Record<string, string> = {
  supervisor: "Supervisor",
  code_auditor: "Code Auditor",
  page_inspector: "Page Inspector",
  precedent_retriever: "Precedent Retriever",
  adjudicator: "Adjudicator",
  action: "Action",
};

export function agentName(agent: string): string {
  return AGENT_TEXT[agent] ?? agent;
}

function tierList(tiers: readonly TierId[]): string {
  return tiers.length ? tiers.join("/") : "none";
}

/**
 * Headline for the verdict banner. Uses the server's label, but a
 * no_violation verdict always carries its scope so it can never read as an
 * unqualified "clean" result.
 */
export function verdictHeadline(v: Verdict): string {
  const scope = v.notEvaluatedTiers.length
    ? `No violation in ${tierList(v.evaluatedTiers)} · ${tierList(v.notEvaluatedTiers)} not evaluated`
    : `No violation · all ${tierList(v.evaluatedTiers)} policy tiers evaluated`;
  if (v.verdict === "no_violation") {
    return scope;
  }
  const label = v.label?.trim();
  if (label) return label;
  if (v.verdict === "violation") {
    const rules = v.citedRules.length ? ` · ${v.citedRules.join(", ")}` : "";
    return `Violation${v.tier ? ` · ${v.tier}` : ""}${rules}`;
  }
  return VERDICT_TEXT[v.verdict];
}

/** Scope line shown under every banner. */
export function scopeLine(v: Verdict): string {
  return `Evaluated: ${tierList(v.evaluatedTiers)} · Not evaluated: ${tierList(v.notEvaluatedTiers)}`;
}

export function ruleTitle(policy: PolicySummary | null, ruleId: string): string {
  return policy?.rules.find((r) => r.id === ruleId)?.title ?? "";
}

export function formatDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

export function formatDuration(ms: number | null | undefined): string {
  if (ms === null || ms === undefined) return "—";
  if (ms < 1000) return `${ms} ms`;
  return `${(ms / 1000).toFixed(1)} s`;
}

export function snippet(text: string, max = 90): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}

/** Defensive: never let the literal word "clean" reach the verdict UI. */
export function noCleanWording(text: string): string {
  return text.replace(/\bclean\b/gi, "no in-scope violation");
}
