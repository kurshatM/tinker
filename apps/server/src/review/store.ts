// Persistence port for the FP4 reviewer flow: evaluations (FP3 table),
// background run jobs, reviewer decisions, approved-action executions and
// custom cases. Two implementations: Postgres (drizzle-store.ts) and memory
// (memory-store.ts, for tests). Both enforce the same state rules, so the
// tests on the memory store say what the Postgres store does:
//   - an evaluation moves proposed → approved | rejected once, together with
//     its decision row (decide() is atomic);
//   - approving creates the action's execution row in the same step, so the
//     write tool can be called at most once per evaluation;
//   - on boot, recoverInterrupted() fails queued/running jobs and marks
//     pending executions interrupted (never re-run).

import type {
  ActionType,
  CaseInput,
  Decision,
  EvaluationRecord,
  EvaluationResult,
  EvaluationSummary,
  Execution,
  ExecutionStatus,
  Job,
} from "@tinker/checker/api";

export interface ListOptions {
  limit: number;
  offset: number;
  caseId?: string;
}

/** Newest job, evaluation and decision for one case: the inputs of its queue status. */
export interface CaseActivity {
  caseId: string;
  latestJob: Job | null;
  latestEvaluation: EvaluationSummary | null;
  latestDecisionAt: string | null;
}

export type NewDecision = Omit<Decision, "id" | "createdAt">;

export type DecideResult =
  | { ok: true; decision: Decision; evaluation: EvaluationRecord; execution: Execution | null }
  | { ok: false; reason: "not_found" | "conflict"; current?: EvaluationRecord["status"] };

export interface RecoveryReport {
  failedJobs: number;
  interruptedExecutions: number;
}

export const RESTART_JOB_ERROR = "Server restarted while the run was in progress";
export const RESTART_EXECUTION_ERROR =
  "Server restarted before the write tool reported back; it was not run again. Check by hand whether the action took effect.";

export interface ReviewStore {
  // Evaluations (case_evaluations)
  insertEvaluation(result: EvaluationResult): Promise<EvaluationRecord>;
  getEvaluation(id: string): Promise<EvaluationRecord | null>;
  listEvaluations(opts: ListOptions): Promise<{ items: EvaluationSummary[]; total: number }>;

  // Run jobs
  createJob(caseId: string): Promise<Job>;
  getJob(id: string): Promise<Job | null>;
  /** queued → running. Returns null if the job isn't queued any more. */
  startJob(id: string): Promise<Job | null>;
  /** running → succeeded, linking the evaluation. */
  finishJob(id: string, evaluationId: string): Promise<Job | null>;
  /** queued | running → failed. */
  failJob(id: string, error: string): Promise<Job | null>;

  // Decisions and executions
  /**
   * Atomically: evaluation proposed → approved | rejected, insert the decision,
   * and for an approval insert a pending execution for `executionTool`.
   */
  decide(
    decision: NewDecision,
    execution: { tool: string; actionType: ActionType } | null,
  ): Promise<DecideResult>;
  /** pending → succeeded | failed. */
  finishExecution(
    id: string,
    status: Extract<ExecutionStatus, "succeeded" | "failed">,
    result: { summary: string | null; error: string | null; detail?: unknown },
  ): Promise<Execution | null>;
  getDecisionForEvaluation(evaluationId: string): Promise<Decision | null>;
  getExecutionForEvaluation(evaluationId: string): Promise<Execution | null>;
  /** All decisions, newest first (the precedent source). */
  listDecisions(limit: number): Promise<Decision[]>;

  // Custom cases
  /** Insert, or return the existing row when the same case was pasted before. */
  saveCustomCase(input: CaseInput): Promise<CaseInput>;
  getCustomCase(id: string): Promise<CaseInput | null>;
  listCustomCases(): Promise<CaseInput[]>;

  // Queue
  /** Newest job / evaluation / decision per case that has any. */
  caseActivity(): Promise<CaseActivity[]>;
  caseActivityFor(caseId: string): Promise<CaseActivity>;

  /** Boot recovery: see the header comment. */
  recoverInterrupted(): Promise<RecoveryReport>;
  ping(): Promise<void>;
}

// ─── Row ↔ record mapping shared by both stores ────────────────────────────

export function evaluationRow(r: EvaluationResult) {
  return {
    caseId: r.caseId,
    caseInput: r.input,
    routing: r.routing,
    verdict: r.verdict.verdict,
    tier: r.verdict.tier,
    citedRuleIds: r.verdict.citedRules,
    evidence: r.evidence,
    findings: r.findings,
    verdictDetail: r.verdict,
    rationale: r.verdict.rationale,
    proposedAction: r.action,
    status: "proposed" as const,
    policyVersion: r.policyVersion,
    model: r.model,
    trace: r.trace,
    durationMs: r.durationMs,
  };
}

export function toSummary(r: EvaluationRecord): EvaluationSummary {
  return {
    id: r.id,
    caseId: r.caseId,
    verdict: r.verdict,
    tier: r.tier,
    citedRuleIds: r.citedRuleIds,
    status: r.status,
    createdAt: r.createdAt,
    policyVersion: r.policyVersion,
    model: r.model,
    request: r.caseInput.request,
    actionType: r.proposedAction.type,
    actionLabel: r.proposedAction.label,
  };
}
