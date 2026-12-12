// Queue status and short names (docs/fp4/api-contract.md, "Case status").

import type { CaseInput, CaseSource, CaseStatus, QueueItem } from "@tinker/checker/api";
import type { CaseActivity } from "./store.js";

const NAME_MAX = 80;

/** "github_repo: Add a copy button to code blocks", at most 80 characters. */
export function caseName(input: CaseInput): string {
  const request = input.request.replace(/\s+/g, " ").trim();
  const full = input.page ? `${input.page}: ${request}` : request;
  return full.length > NAME_MAX ? `${full.slice(0, NAME_MAX - 1)}…` : full;
}

export function deriveStatus(a: CaseActivity | undefined): CaseStatus {
  const job = a?.latestJob ?? null;
  const ev = a?.latestEvaluation ?? null;
  if (job && (job.status === "queued" || job.status === "running")) return "running";
  if (job && job.status === "failed" && (!ev || job.createdAt > ev.createdAt)) return "failed";
  if (ev) return ev.status === "proposed" ? "awaiting_review" : "closed";
  if (job?.status === "failed") return "failed";
  return "not_run";
}

export function queueItem(
  input: CaseInput,
  source: CaseSource,
  a: CaseActivity | undefined,
): QueueItem {
  const ev = a?.latestEvaluation ?? null;
  const job = a?.latestJob ?? null;
  const times = [
    job?.finishedAt,
    job?.startedAt,
    job?.createdAt,
    ev?.createdAt,
    a?.latestDecisionAt,
  ]
    .filter((t): t is string => !!t)
    .sort();
  return {
    id: input.caseId,
    name: caseName(input),
    source,
    status: deriveStatus(a),
    verdict: ev?.verdict ?? null,
    tier: ev?.tier ?? null,
    citedRuleIds: ev?.citedRuleIds ?? [],
    actionType: ev?.actionType ?? null,
    latestEvaluationId: ev?.id ?? null,
    latestJobId: job?.id ?? null,
    updatedAt: times.at(-1) ?? null,
  };
}

const ORDER: Record<CaseStatus, number> = {
  running: 0,
  awaiting_review: 1,
  failed: 2,
  closed: 3,
  not_run: 4,
};

export function sortQueue(items: QueueItem[]): QueueItem[] {
  return items.sort(
    (a, b) =>
      ORDER[a.status] - ORDER[b.status] ||
      (b.updatedAt ?? "").localeCompare(a.updatedAt ?? "") ||
      a.id.localeCompare(b.id),
  );
}
