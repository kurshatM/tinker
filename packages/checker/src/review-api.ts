// FP4 reviewer API: queue, background runs, reviewer decisions and
// the action run after approval. Type-only, like api.ts, so the extension can
// `import type` it. The routes are described in docs/fp4/api-contract.md.

import type {
  ActionType,
  CaseInput,
  CorpusLabel,
  EvaluationRecord,
  EvaluationSummary,
  TierId,
  VerdictKind,
} from "./api.js";

export const CASE_STATUSES = ["not_run", "running", "awaiting_review", "closed", "failed"] as const;
export type CaseStatus = (typeof CASE_STATUSES)[number];

export type CaseSource = "corpus" | "custom";

export type JobStatus = "queued" | "running" | "succeeded" | "failed";

export interface Job {
  id: string;
  caseId: string;
  status: JobStatus;
  evaluationId: string | null;
  error: string | null;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
}

/** Outcomes a reviewer can choose when overriding a proposal. */
export const OVERRIDE_OUTCOMES = ["no_violation", "violation", "unsupported"] as const;
export type OverrideOutcome = (typeof OVERRIDE_OUTCOMES)[number];

export type DecisionKind = "approve" | "override";

export interface Decision {
  id: string;
  caseId: string;
  evaluationId: string;
  decision: DecisionKind;
  /** approve: the proposed verdict. override: the reviewer's outcome. */
  outcome: VerdictKind;
  /** approve: the cited rules. override: the reviewer's rules. */
  ruleIds: string[];
  /** Required for override; null for approve. */
  reason: string | null;
  proposedVerdict: VerdictKind;
  proposedTier: TierId | null;
  proposedRuleIds: string[];
  proposedActionType: ActionType;
  /** Copied from the case so precedent search doesn't need the evaluation. */
  request: string;
  site: string | null;
  createdAt: string;
}

export type ExecutionStatus = "pending" | "succeeded" | "failed" | "interrupted";

export interface Execution {
  id: string;
  evaluationId: string;
  caseId: string;
  actionType: ActionType;
  status: ExecutionStatus;
  /** Which write tool ran it: "live" in production, "stub" in tests. */
  tool: string;
  summary: string | null;
  error: string | null;
  createdAt: string;
  finishedAt: string | null;
}

/** What search_precedents returned to the Adjudicator (Precedent in precedent-retriever.ts). */
export interface PrecedentView {
  caseId: string;
  verdict: string;
  rules: string[];
  similarity: number;
  note: string;
  /** Embedding precedent store only: who decided ("reviewer" | "seed" | "checker"), why, and when. */
  decidedBy?: "reviewer" | "seed" | "checker";
  reason?: string;
  caseSummary?: string;
  decidedAt?: string;
}

export interface QueueItem {
  id: string;
  /** Page and request, at most 80 characters. */
  name: string;
  source: CaseSource;
  status: CaseStatus;
  verdict: VerdictKind | null;
  tier: TierId | null;
  citedRuleIds: string[];
  actionType: ActionType | null;
  latestEvaluationId: string | null;
  latestJobId: string | null;
  updatedAt: string | null;
}

export interface QueueResponse {
  items: QueueItem[];
  counts: Record<CaseStatus, number>;
  total: number;
}

export interface CaseDetailResponse {
  case: {
    id: string;
    name: string;
    source: CaseSource;
    status: CaseStatus;
    input: CaseInput;
  };
  /** Corpus label, for reviewer comparison only; null for custom cases. Never sent to agents. */
  label: CorpusLabel | null;
  latestJob: Job | null;
  evaluation: EvaluationRecord | null;
  precedents: PrecedentView[];
  decision: Decision | null;
  execution: Execution | null;
  history: EvaluationSummary[];
}

export interface CreateCaseRequest {
  case: Omit<CaseInput, "caseId">;
}

export interface CreateCaseResponse {
  id: string;
  name: string;
}

export interface RunCaseResponse {
  jobId: string;
  status: JobStatus;
}

export interface GetJobResponse extends Job {}

export type DecisionRequest =
  | { evaluationId: string; decision: "approve" }
  | {
      evaluationId: string;
      decision: "override";
      outcome: OverrideOutcome;
      ruleIds: string[];
      reason: string;
    };

export interface DecisionResponse {
  decision: Decision;
  execution: Execution | null;
  evaluation: EvaluationRecord;
}
