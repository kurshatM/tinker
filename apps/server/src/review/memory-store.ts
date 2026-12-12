// In-memory ReviewStore for tests. Same state rules as the Postgres store
// (see store.ts). Reusing one instance across two createApp() calls is how
// the tests simulate a server restart.

import { randomUUID } from "node:crypto";
import type {
  CaseInput,
  Decision,
  EvaluationRecord,
  EvaluationResult,
  Execution,
  Job,
} from "@tinker/checker/api";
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

export class InMemoryReviewStore implements ReviewStore {
  readonly evaluations: EvaluationRecord[] = [];
  readonly jobs: Job[] = [];
  readonly decisions: Decision[] = [];
  readonly executions: Execution[] = [];
  readonly customCases = new Map<string, CaseInput>();
  private last = 0;

  /** Strictly increasing timestamps, so "newest" is well defined in fast tests. */
  private now(): string {
    this.last = Math.max(Date.now(), this.last + 1);
    return new Date(this.last).toISOString();
  }

  async insertEvaluation(result: EvaluationResult): Promise<EvaluationRecord> {
    const row = evaluationRow(result);
    const record: EvaluationRecord = {
      ...structuredClone(row),
      id: randomUUID(),
      tier: row.tier ?? null,
      createdAt: this.now(),
      statusUpdatedAt: null,
    };
    this.evaluations.push(record);
    return structuredClone(record);
  }

  async getEvaluation(id: string) {
    const r = this.evaluations.find((x) => x.id === id);
    return r ? structuredClone(r) : null;
  }

  async listEvaluations({ limit, offset, caseId }: ListOptions) {
    const all = this.evaluations
      .filter((r) => !caseId || r.caseId === caseId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return { items: all.slice(offset, offset + limit).map(toSummary), total: all.length };
  }

  async createJob(caseId: string): Promise<Job> {
    const job: Job = {
      id: randomUUID(),
      caseId,
      status: "queued",
      evaluationId: null,
      error: null,
      createdAt: this.now(),
      startedAt: null,
      finishedAt: null,
    };
    this.jobs.push(job);
    return { ...job };
  }

  async getJob(id: string) {
    const j = this.jobs.find((x) => x.id === id);
    return j ? { ...j } : null;
  }

  async startJob(id: string) {
    const j = this.jobs.find((x) => x.id === id);
    if (!j || j.status !== "queued") return null;
    j.status = "running";
    j.startedAt = this.now();
    return { ...j };
  }

  async finishJob(id: string, evaluationId: string) {
    const j = this.jobs.find((x) => x.id === id);
    if (!j || j.status !== "running") return null;
    j.status = "succeeded";
    j.evaluationId = evaluationId;
    j.finishedAt = this.now();
    return { ...j };
  }

  async failJob(id: string, error: string) {
    const j = this.jobs.find((x) => x.id === id);
    if (!j || (j.status !== "queued" && j.status !== "running")) return null;
    j.status = "failed";
    j.error = error;
    j.finishedAt = this.now();
    return { ...j };
  }

  async decide(
    d: NewDecision,
    execution: { tool: string; actionType: Execution["actionType"] } | null,
  ): Promise<DecideResult> {
    const ev = this.evaluations.find((x) => x.id === d.evaluationId);
    if (!ev || ev.caseId !== d.caseId) return { ok: false, reason: "not_found" };
    if (ev.status !== "proposed") return { ok: false, reason: "conflict", current: ev.status };
    // Single-threaded: nothing can interleave between the check and the writes.
    const at = this.now();
    ev.status = d.decision === "approve" ? "approved" : "rejected";
    ev.statusUpdatedAt = at;
    const decision: Decision = { ...structuredClone(d), id: randomUUID(), createdAt: at };
    this.decisions.push(decision);
    let exec: Execution | null = null;
    if (execution) {
      exec = {
        id: randomUUID(),
        evaluationId: d.evaluationId,
        caseId: d.caseId,
        actionType: execution.actionType,
        status: "pending",
        tool: execution.tool,
        summary: null,
        error: null,
        createdAt: at,
        finishedAt: null,
      };
      this.executions.push(exec);
    }
    return {
      ok: true,
      decision: structuredClone(decision),
      evaluation: structuredClone(ev),
      execution: exec ? { ...exec } : null,
    };
  }

  async finishExecution(
    id: string,
    status: "succeeded" | "failed",
    result: { summary: string | null; error: string | null },
  ) {
    const e = this.executions.find((x) => x.id === id);
    if (!e || e.status !== "pending") return null;
    e.status = status;
    e.summary = result.summary;
    e.error = result.error;
    e.finishedAt = this.now();
    return { ...e };
  }

  async getDecisionForEvaluation(evaluationId: string) {
    const d = this.decisions.find((x) => x.evaluationId === evaluationId);
    return d ? structuredClone(d) : null;
  }

  async getExecutionForEvaluation(evaluationId: string) {
    const e = this.executions.find((x) => x.evaluationId === evaluationId);
    return e ? { ...e } : null;
  }

  async listDecisions(limit: number) {
    return [...this.decisions]
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, limit)
      .map((d) => structuredClone(d));
  }

  async saveCustomCase(input: CaseInput) {
    const existing = this.customCases.get(input.caseId);
    if (existing) return structuredClone(existing);
    this.customCases.set(input.caseId, structuredClone(input));
    return structuredClone(input);
  }

  async getCustomCase(id: string) {
    const c = this.customCases.get(id);
    return c ? structuredClone(c) : null;
  }

  async listCustomCases() {
    return [...this.customCases.values()].map((c) => structuredClone(c));
  }

  async caseActivity(): Promise<CaseActivity[]> {
    const ids = new Set([
      ...this.jobs.map((j) => j.caseId),
      ...this.evaluations.map((e) => e.caseId),
    ]);
    return Promise.all([...ids].map((id) => this.caseActivityFor(id)));
  }

  async caseActivityFor(caseId: string): Promise<CaseActivity> {
    const newest = <T extends { createdAt: string }>(xs: T[]) =>
      xs.reduce<T | null>((a, b) => (!a || b.createdAt > a.createdAt ? b : a), null);
    const job = newest(this.jobs.filter((j) => j.caseId === caseId));
    const ev = newest(this.evaluations.filter((e) => e.caseId === caseId));
    const dec = newest(this.decisions.filter((d) => d.caseId === caseId));
    return {
      caseId,
      latestJob: job ? { ...job } : null,
      latestEvaluation: ev ? toSummary(ev) : null,
      latestDecisionAt: dec?.createdAt ?? null,
    };
  }

  async recoverInterrupted(): Promise<RecoveryReport> {
    let failedJobs = 0;
    let interruptedExecutions = 0;
    for (const j of this.jobs) {
      if (j.status === "queued" || j.status === "running") {
        j.status = "failed";
        j.error = RESTART_JOB_ERROR;
        j.finishedAt = this.now();
        failedJobs++;
      }
    }
    for (const e of this.executions) {
      if (e.status === "pending") {
        e.status = "interrupted";
        e.error = RESTART_EXECUTION_ERROR;
        e.finishedAt = this.now();
        interruptedExecutions++;
      }
    }
    return { failedJobs, interruptedExecutions };
  }

  async ping() {}
}
