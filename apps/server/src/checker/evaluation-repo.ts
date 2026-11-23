// Persistence port for Tinker Checker evaluations, with a Drizzle/Postgres
// implementation (production) and an in-memory one (route tests).

import type {
  EvaluationRecord,
  EvaluationResult,
  EvaluationStatus,
  EvaluationSummary,
} from "@tinker/checker/api";
import { count, desc, eq, sql } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { type CaseEvaluationRow, caseEvaluations } from "../db/schema/case-evaluations.js";

export interface ListOptions {
  limit: number;
  offset: number;
  caseId?: string;
}

export type StatusUpdate =
  | { ok: true; record: EvaluationRecord }
  | { ok: false; reason: "not_found" | "conflict"; current?: EvaluationStatus };

export interface EvaluationRepository {
  insert(result: EvaluationResult): Promise<EvaluationRecord>;
  list(opts: ListOptions): Promise<{ items: EvaluationSummary[]; total: number }>;
  get(id: string): Promise<EvaluationRecord | null>;
  /** Only proposed → approved | rejected. Never runs the action. */
  updateStatus(id: string, status: "approved" | "rejected"): Promise<StatusUpdate>;
  ping(): Promise<void>;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function toRow(r: EvaluationResult) {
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

function toRecord(row: CaseEvaluationRow): EvaluationRecord {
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
    statusUpdatedAt: row.statusUpdatedAt ? row.statusUpdatedAt.toISOString() : null,
  };
}

function toSummary(r: EvaluationRecord): EvaluationSummary {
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

export class DrizzleEvaluationRepository implements EvaluationRepository {
  constructor(private readonly db: Db) {}

  async insert(result: EvaluationResult): Promise<EvaluationRecord> {
    const [row] = await this.db.insert(caseEvaluations).values(toRow(result)).returning();
    if (!row) throw new Error("insert returned no row");
    return toRecord(row);
  }

  async list({ limit, offset, caseId }: ListOptions) {
    const where = caseId ? eq(caseEvaluations.caseId, caseId) : undefined;
    const rows = await this.db
      .select()
      .from(caseEvaluations)
      .where(where)
      .orderBy(desc(caseEvaluations.createdAt))
      .limit(limit)
      .offset(offset);
    const [totalRow] = await this.db.select({ n: count() }).from(caseEvaluations).where(where);
    return { items: rows.map((r) => toSummary(toRecord(r))), total: Number(totalRow?.n ?? 0) };
  }

  async get(id: string): Promise<EvaluationRecord | null> {
    if (!UUID.test(id)) return null;
    const [row] = await this.db.select().from(caseEvaluations).where(eq(caseEvaluations.id, id));
    return row ? toRecord(row) : null;
  }

  async updateStatus(id: string, status: "approved" | "rejected"): Promise<StatusUpdate> {
    if (!UUID.test(id)) return { ok: false, reason: "not_found" };
    const [row] = await this.db
      .update(caseEvaluations)
      .set({ status, statusUpdatedAt: sql`now()` })
      .where(sql`${caseEvaluations.id} = ${id} and ${caseEvaluations.status} = 'proposed'`)
      .returning();
    if (row) return { ok: true, record: toRecord(row) };
    const existing = await this.get(id);
    return existing
      ? { ok: false, reason: "conflict", current: existing.status }
      : { ok: false, reason: "not_found" };
  }

  async ping(): Promise<void> {
    await this.db.execute(sql`select 1`);
  }
}

export class InMemoryEvaluationRepository implements EvaluationRepository {
  readonly records: EvaluationRecord[] = [];
  private seq = 0;

  async insert(result: EvaluationResult): Promise<EvaluationRecord> {
    this.seq++;
    const row = toRow(result);
    const record: EvaluationRecord = {
      ...row,
      id: `00000000-0000-4000-8000-${String(this.seq).padStart(12, "0")}`,
      tier: row.tier ?? null,
      createdAt: new Date(Date.now() + this.seq).toISOString(),
      statusUpdatedAt: null,
    };
    this.records.push(record);
    return record;
  }

  async list({ limit, offset, caseId }: ListOptions) {
    const all = this.records
      .filter((r) => !caseId || r.caseId === caseId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return { items: all.slice(offset, offset + limit).map(toSummary), total: all.length };
  }

  async get(id: string) {
    return this.records.find((r) => r.id === id) ?? null;
  }

  async updateStatus(id: string, status: "approved" | "rejected"): Promise<StatusUpdate> {
    const r = this.records.find((x) => x.id === id);
    if (!r) return { ok: false, reason: "not_found" };
    if (r.status !== "proposed") return { ok: false, reason: "conflict", current: r.status };
    r.status = status;
    r.statusUpdatedAt = new Date().toISOString();
    return { ok: true, record: r };
  }

  async ping(): Promise<void> {}
}
