// Postgres ReviewStore (Drizzle). State changes are conditional updates
// (`… where status = 'proposed'`), and decide() runs in one transaction, so
// two reviewers racing on one evaluation can't both win and an approval
// can't create two executions (action_executions.evaluation_id is unique too).

import type {
  ActionType,
  CaseInput,
  Decision,
  EvaluationRecord,
  EvaluationResult,
  EvaluationSummary,
  Execution,
  Job,
  TierId,
  VerdictKind,
} from "@tinker/checker/api";
import { and, count, desc, eq, inArray, max, sql } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { type CaseEvaluationRow, caseEvaluations } from "../db/schema/case-evaluations.js";
import {
  type ActionExecutionRow,
  type ReviewDecisionRow,
  type RunJobRow,
  actionExecutions,
  customCases,
  reviewDecisions,
  runJobs,
} from "../db/schema/review.js";
import {
  type CaseActivity,
  type DecideResult,
  type ListOptions,
  type NewDecision,
  RESTART_EXECUTION_ERROR,
  RESTART_JOB_ERROR,
  type RecoveryReport,
  type ReviewStore,
  evaluationRow,
  toSummary,
} from "./store.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const iso = (d: Date | null) => (d ? d.toISOString() : null);

function toEvaluation(row: CaseEvaluationRow): EvaluationRecord {
  return {
    id: row.id,
    caseId: row.caseId,
    caseInput: row.caseInput,
    routing: row.routing,
    verdict: row.verdict,
    tier: row.tier ?? null,
    citedRuleIds: row.citedRuleIds,
    evidence: row.evidence,
    findings: row.findings,
    verdictDetail: row.verdictDetail,
    rationale: row.rationale,
    proposedAction: row.proposedAction,
    status: row.status,
    policyVersion: row.policyVersion,
    model: row.model,
    trace: row.trace,
    durationMs: row.durationMs,
    createdAt: row.createdAt.toISOString(),
    statusUpdatedAt: iso(row.statusUpdatedAt),
  };
}

function toJob(r: RunJobRow): Job {
  return {
    id: r.id,
    caseId: r.caseId,
    status: r.status,
    evaluationId: r.evaluationId,
    error: r.error,
    createdAt: r.createdAt.toISOString(),
    startedAt: iso(r.startedAt),
    finishedAt: iso(r.finishedAt),
  };
}

function toDecision(r: ReviewDecisionRow): Decision {
  return {
    id: r.id,
    caseId: r.caseId,
    evaluationId: r.evaluationId,
    decision: r.decision,
    outcome: r.outcome,
    ruleIds: r.ruleIds,
    reason: r.reason,
    proposedVerdict: r.proposedVerdict,
    proposedTier: r.proposedTier ?? null,
    proposedRuleIds: r.proposedRuleIds,
    proposedActionType: r.proposedActionType,
    request: r.request,
    site: r.site,
    createdAt: r.createdAt.toISOString(),
  };
}

function toExecution(r: ActionExecutionRow): Execution {
  return {
    id: r.id,
    evaluationId: r.evaluationId,
    caseId: r.caseId,
    actionType: r.actionType,
    status: r.status,
    tool: r.tool,
    summary: r.summary,
    error: r.error,
    createdAt: r.createdAt.toISOString(),
    finishedAt: iso(r.finishedAt),
  };
}

/** Summary columns only: the queue doesn't need the evaluation's big JSON columns. */
const summaryColumns = {
  id: caseEvaluations.id,
  caseId: caseEvaluations.caseId,
  verdict: caseEvaluations.verdict,
  tier: caseEvaluations.tier,
  citedRuleIds: caseEvaluations.citedRuleIds,
  status: caseEvaluations.status,
  createdAt: caseEvaluations.createdAt,
  policyVersion: caseEvaluations.policyVersion,
  model: caseEvaluations.model,
  request: sql<string>`${caseEvaluations.caseInput}->>'request'`,
  actionType: sql<ActionType>`${caseEvaluations.proposedAction}->>'type'`,
  actionLabel: sql<string>`${caseEvaluations.proposedAction}->>'label'`,
};

type SummaryRow = {
  id: string;
  caseId: string;
  verdict: VerdictKind;
  tier: string | null;
  citedRuleIds: string[];
  status: EvaluationRecord["status"];
  createdAt: Date;
  policyVersion: string;
  model: string | null;
  request: string;
  actionType: ActionType;
  actionLabel: string;
};

function toSummaryRow(r: SummaryRow): EvaluationSummary {
  return { ...r, tier: (r.tier as TierId | null) ?? null, createdAt: r.createdAt.toISOString() };
}

export class DrizzleReviewStore implements ReviewStore {
  constructor(private readonly db: Db) {}

  async insertEvaluation(result: EvaluationResult) {
    const [row] = await this.db.insert(caseEvaluations).values(evaluationRow(result)).returning();
    if (!row) throw new Error("insert returned no row");
    return toEvaluation(row);
  }

  async getEvaluation(id: string) {
    if (!UUID.test(id)) return null;
    const [row] = await this.db.select().from(caseEvaluations).where(eq(caseEvaluations.id, id));
    return row ? toEvaluation(row) : null;
  }

  async listEvaluations({ limit, offset, caseId }: ListOptions) {
    const where = caseId ? eq(caseEvaluations.caseId, caseId) : undefined;
    const rows = await this.db
      .select(summaryColumns)
      .from(caseEvaluations)
      .where(where)
      .orderBy(desc(caseEvaluations.createdAt))
      .limit(limit)
      .offset(offset);
    const [totalRow] = await this.db.select({ n: count() }).from(caseEvaluations).where(where);
    return { items: rows.map(toSummaryRow), total: Number(totalRow?.n ?? 0) };
  }

  async createJob(caseId: string) {
    const [row] = await this.db.insert(runJobs).values({ caseId }).returning();
    if (!row) throw new Error("insert returned no row");
    return toJob(row);
  }

  async getJob(id: string) {
    if (!UUID.test(id)) return null;
    const [row] = await this.db.select().from(runJobs).where(eq(runJobs.id, id));
    return row ? toJob(row) : null;
  }

  async startJob(id: string) {
    const [row] = await this.db
      .update(runJobs)
      .set({ status: "running", startedAt: sql`now()` })
      .where(and(eq(runJobs.id, id), eq(runJobs.status, "queued")))
      .returning();
    return row ? toJob(row) : null;
  }

  async finishJob(id: string, evaluationId: string) {
    const [row] = await this.db
      .update(runJobs)
      .set({ status: "succeeded", evaluationId, finishedAt: sql`now()` })
      .where(and(eq(runJobs.id, id), eq(runJobs.status, "running")))
      .returning();
    return row ? toJob(row) : null;
  }

  async failJob(id: string, error: string) {
    const [row] = await this.db
      .update(runJobs)
      .set({ status: "failed", error, finishedAt: sql`now()` })
      .where(and(eq(runJobs.id, id), inArray(runJobs.status, ["queued", "running"])))
      .returning();
    return row ? toJob(row) : null;
  }

  async decide(
    d: NewDecision,
    execution: { tool: string; actionType: ActionType } | null,
  ): Promise<DecideResult> {
    if (!UUID.test(d.evaluationId)) return { ok: false, reason: "not_found" };
    return this.db.transaction(async (tx) => {
      const [ev] = await tx
        .update(caseEvaluations)
        .set({
          status: d.decision === "approve" ? "approved" : "rejected",
          statusUpdatedAt: sql`now()`,
        })
        .where(
          and(
            eq(caseEvaluations.id, d.evaluationId),
            eq(caseEvaluations.caseId, d.caseId),
            eq(caseEvaluations.status, "proposed"),
          ),
        )
        .returning();
      if (!ev) {
        const [existing] = await tx
          .select({ status: caseEvaluations.status, caseId: caseEvaluations.caseId })
          .from(caseEvaluations)
          .where(eq(caseEvaluations.id, d.evaluationId));
        return existing && existing.caseId === d.caseId
          ? { ok: false as const, reason: "conflict" as const, current: existing.status }
          : { ok: false as const, reason: "not_found" as const };
      }
      const [dec] = await tx.insert(reviewDecisions).values(d).returning();
      if (!dec) throw new Error("decision insert returned no row");
      let exec: ActionExecutionRow | undefined;
      if (execution) {
        [exec] = await tx
          .insert(actionExecutions)
          .values({
            evaluationId: d.evaluationId,
            caseId: d.caseId,
            actionType: execution.actionType,
            tool: execution.tool,
          })
          .returning();
      }
      return {
        ok: true as const,
        decision: toDecision(dec),
        evaluation: toEvaluation(ev),
        execution: exec ? toExecution(exec) : null,
      };
    });
  }

  async finishExecution(
    id: string,
    status: "succeeded" | "failed",
    result: { summary: string | null; error: string | null; detail?: unknown },
  ) {
    const [row] = await this.db
      .update(actionExecutions)
      .set({
        status,
        summary: result.summary,
        error: result.error,
        detail: result.detail ?? null,
        finishedAt: sql`now()`,
      })
      .where(and(eq(actionExecutions.id, id), eq(actionExecutions.status, "pending")))
      .returning();
    return row ? toExecution(row) : null;
  }

  async getDecisionForEvaluation(evaluationId: string) {
    if (!UUID.test(evaluationId)) return null;
    const [row] = await this.db
      .select()
      .from(reviewDecisions)
      .where(eq(reviewDecisions.evaluationId, evaluationId));
    return row ? toDecision(row) : null;
  }

  async getExecutionForEvaluation(evaluationId: string) {
    if (!UUID.test(evaluationId)) return null;
    const [row] = await this.db
      .select()
      .from(actionExecutions)
      .where(eq(actionExecutions.evaluationId, evaluationId));
    return row ? toExecution(row) : null;
  }

  async listDecisions(limit: number) {
    const rows = await this.db
      .select()
      .from(reviewDecisions)
      .orderBy(desc(reviewDecisions.createdAt))
      .limit(limit);
    return rows.map(toDecision);
  }

  async saveCustomCase(input: CaseInput) {
    await this.db
      .insert(customCases)
      .values({ id: input.caseId, caseInput: input })
      .onConflictDoNothing();
    return (await this.getCustomCase(input.caseId)) ?? input;
  }

  async getCustomCase(id: string) {
    const [row] = await this.db.select().from(customCases).where(eq(customCases.id, id));
    return row ? row.caseInput : null;
  }

  async listCustomCases() {
    const rows = await this.db.select().from(customCases).orderBy(desc(customCases.createdAt));
    return rows.map((r) => r.caseInput);
  }

  async caseActivity(caseId?: string): Promise<CaseActivity[]> {
    const jobs = await this.db
      .selectDistinctOn([runJobs.caseId])
      .from(runJobs)
      .where(caseId ? eq(runJobs.caseId, caseId) : undefined)
      .orderBy(runJobs.caseId, desc(runJobs.createdAt));
    const evals = await this.db
      .selectDistinctOn([caseEvaluations.caseId], summaryColumns)
      .from(caseEvaluations)
      .where(caseId ? eq(caseEvaluations.caseId, caseId) : undefined)
      .orderBy(caseEvaluations.caseId, desc(caseEvaluations.createdAt));
    const decisions = await this.db
      .select({ caseId: reviewDecisions.caseId, at: max(reviewDecisions.createdAt) })
      .from(reviewDecisions)
      .where(caseId ? eq(reviewDecisions.caseId, caseId) : undefined)
      .groupBy(reviewDecisions.caseId);
    const byCase = new Map<string, CaseActivity>();
    const get = (id: string) => {
      let a = byCase.get(id);
      if (!a) {
        a = { caseId: id, latestJob: null, latestEvaluation: null, latestDecisionAt: null };
        byCase.set(id, a);
      }
      return a;
    };
    for (const j of jobs) get(j.caseId).latestJob = toJob(j);
    for (const e of evals) get(e.caseId).latestEvaluation = toSummaryRow(e);
    for (const d of decisions) get(d.caseId).latestDecisionAt = iso(d.at);
    return [...byCase.values()];
  }

  async caseActivityFor(caseId: string): Promise<CaseActivity> {
    const [a] = await this.caseActivity(caseId);
    return a ?? { caseId, latestJob: null, latestEvaluation: null, latestDecisionAt: null };
  }

  async recoverInterrupted(): Promise<RecoveryReport> {
    const jobs = await this.db
      .update(runJobs)
      .set({ status: "failed", error: RESTART_JOB_ERROR, finishedAt: sql`now()` })
      .where(inArray(runJobs.status, ["queued", "running"]))
      .returning({ id: runJobs.id });
    const execs = await this.db
      .update(actionExecutions)
      .set({ status: "interrupted", error: RESTART_EXECUTION_ERROR, finishedAt: sql`now()` })
      .where(eq(actionExecutions.status, "pending"))
      .returning({ id: actionExecutions.id });
    return { failedJobs: jobs.length, interruptedExecutions: execs.length };
  }

  async ping() {
    await this.db.execute(sql`select 1`);
  }
}

// Kept for callers that only need the FP3 summary mapping.
export { toSummary };
