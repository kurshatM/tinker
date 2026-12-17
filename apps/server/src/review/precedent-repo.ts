// Precedent storage (table `precedents`). Two implementations with the same
// rules: Postgres + pgvector (DrizzlePrecedentRepo) and memory (tests).
// Every evaluation and every reviewer decision is a row; rows are inserted
// first and embedded after, so an embedding failure never loses a decision.

import { randomUUID } from "node:crypto";
import type { PrecedentSource } from "@tinker/checker";
import { cosine } from "@tinker/checker";
import type { ActionType, TierId, VerdictKind } from "@tinker/checker/api";
import {
  and,
  arrayOverlaps,
  asc,
  cosineDistance,
  desc,
  eq,
  inArray,
  isNotNull,
  isNull,
  ne,
  or,
  sql,
} from "drizzle-orm";
import type { Db } from "../db/client.js";
import { type PrecedentRow, precedents } from "../db/schema/precedents.js";

export interface PrecedentRecord {
  id: string;
  source: PrecedentSource;
  caseId: string;
  evaluationId: string | null;
  decisionId: string | null;
  outcome: VerdictKind;
  tier: TierId | null;
  ruleIds: string[];
  /** Rules the decision considered: decided, proposed by the checker, or left unverified. */
  consideredRuleIds: string[];
  reason: string;
  caseSummary: string;
  request: string;
  site: string | null;
  actionType: ActionType | null;
  embedding: number[] | null;
  embeddingModel: string | null;
  createdAt: string;
}

export type NewPrecedent = Omit<
  PrecedentRecord,
  "id" | "createdAt" | "embedding" | "embeddingModel"
>;

export interface NearestOptions {
  /** Only vectors from this model are compared. */
  model: string;
  /** Only decisions whose considered rules include one of these; null = no rule filter. */
  rules: string[] | null;
  topK: number;
  minSimilarity: number;
  sources: PrecedentSource[];
}

export interface PrecedentRepo {
  /** Inserts a row; returns null when (source, evaluation) already has one. */
  insert(p: NewPrecedent): Promise<PrecedentRecord | null>;
  setEmbedding(id: string, embedding: number[], model: string): Promise<void>;
  /** Rows with no vector, or a vector from another model, from the given sources. Oldest first. */
  missingEmbeddings(
    model: string,
    limit: number,
    sources?: PrecedentSource[],
  ): Promise<PrecedentRecord[]>;
  /** Most similar first; similarity = 1 − cosine distance. */
  nearest(
    query: number[],
    opts: NearestOptions,
  ): Promise<Array<{ record: PrecedentRecord; similarity: number }>>;
  /** Case ids of the seed rows already stored. */
  seededCaseIds(): Promise<Set<string>>;
  /** Newest first (reviewer page, tests). */
  list(opts: { limit: number; source?: PrecedentSource; caseId?: string }): Promise<
    PrecedentRecord[]
  >;
}

// ─── Memory ────────────────────────────────────────────────────────────────

export class InMemoryPrecedentRepo implements PrecedentRepo {
  readonly rows: PrecedentRecord[] = [];
  private clock = 0;

  async insert(p: NewPrecedent): Promise<PrecedentRecord | null> {
    if (
      p.evaluationId &&
      this.rows.some((r) => r.source === p.source && r.evaluationId === p.evaluationId)
    )
      return null;
    const row: PrecedentRecord = {
      ...p,
      ruleIds: [...p.ruleIds],
      consideredRuleIds: [...p.consideredRuleIds],
      id: randomUUID(),
      embedding: null,
      embeddingModel: null,
      // Strictly increasing, so ordering is stable within one millisecond.
      createdAt: new Date(Date.now() + this.clock++).toISOString(),
    };
    this.rows.push(row);
    return { ...row };
  }

  async setEmbedding(id: string, embedding: number[], model: string): Promise<void> {
    const row = this.rows.find((r) => r.id === id);
    if (row) {
      row.embedding = [...embedding];
      row.embeddingModel = model;
    }
  }

  async missingEmbeddings(
    model: string,
    limit: number,
    sources?: PrecedentSource[],
  ): Promise<PrecedentRecord[]> {
    return this.rows
      .filter((r) => !r.embedding || r.embeddingModel !== model)
      .filter((r) => !sources || sources.includes(r.source))
      .slice(0, limit)
      .map((r) => ({ ...r }));
  }

  async nearest(query: number[], opts: NearestOptions) {
    return this.rows
      .filter(
        (r) =>
          r.embedding &&
          r.embeddingModel === opts.model &&
          r.embedding.length === query.length &&
          opts.sources.includes(r.source) &&
          (opts.rules === null ||
            r.consideredRuleIds.some((x) => (opts.rules as string[]).includes(x))),
      )
      .map((r) => ({ record: { ...r }, similarity: cosine(query, r.embedding as number[]) }))
      .filter((x) => x.similarity >= opts.minSimilarity)
      .sort((a, b) => b.similarity - a.similarity)
      .slice(0, opts.topK);
  }

  async seededCaseIds(): Promise<Set<string>> {
    return new Set(this.rows.filter((r) => r.source === "seed").map((r) => r.caseId));
  }

  async list(opts: { limit: number; source?: PrecedentSource; caseId?: string }) {
    return this.rows
      .filter(
        (r) =>
          (!opts.source || r.source === opts.source) && (!opts.caseId || r.caseId === opts.caseId),
      )
      .reverse()
      .slice(0, opts.limit)
      .map((r) => ({ ...r }));
  }
}

// ─── Postgres + pgvector ───────────────────────────────────────────────────

function toRecord(row: PrecedentRow): PrecedentRecord {
  return {
    id: row.id,
    source: row.source,
    caseId: row.caseId,
    evaluationId: row.evaluationId ?? null,
    decisionId: row.decisionId ?? null,
    outcome: row.outcome,
    tier: row.tier ?? null,
    ruleIds: row.ruleIds,
    consideredRuleIds: row.consideredRuleIds,
    reason: row.reason,
    caseSummary: row.caseSummary,
    request: row.request,
    site: row.site ?? null,
    actionType: row.actionType ?? null,
    embedding: row.embedding ?? null,
    embeddingModel: row.embeddingModel ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}

export class DrizzlePrecedentRepo implements PrecedentRepo {
  /** `db` may be a function so the connection opens on first use. */
  constructor(private readonly db: Db | (() => Db)) {}

  private get d(): Db {
    return typeof this.db === "function" ? this.db() : this.db;
  }

  async insert(p: NewPrecedent): Promise<PrecedentRecord | null> {
    const [row] = await this.d
      .insert(precedents)
      .values({ ...p })
      .onConflictDoNothing({ target: [precedents.source, precedents.evaluationId] })
      .returning();
    return row ? toRecord(row) : null;
  }

  async setEmbedding(id: string, embedding: number[], model: string): Promise<void> {
    await this.d
      .update(precedents)
      .set({ embedding, embeddingModel: model })
      .where(eq(precedents.id, id));
  }

  async missingEmbeddings(
    model: string,
    limit: number,
    sources?: PrecedentSource[],
  ): Promise<PrecedentRecord[]> {
    const rows = await this.d
      .select()
      .from(precedents)
      .where(
        and(
          or(
            isNull(precedents.embedding),
            isNull(precedents.embeddingModel),
            ne(precedents.embeddingModel, model),
          ),
          sources ? inArray(precedents.source, sources) : undefined,
        ),
      )
      .orderBy(asc(precedents.createdAt))
      .limit(limit);
    return rows.map(toRecord);
  }

  async nearest(query: number[], opts: NearestOptions) {
    const distance = cosineDistance(precedents.embedding, query);
    const similarity = sql<number>`1 - (${distance})`;
    const rows = await this.d
      .select({ row: precedents, similarity })
      .from(precedents)
      .where(
        and(
          isNotNull(precedents.embedding),
          eq(precedents.embeddingModel, opts.model),
          inArray(precedents.source, opts.sources),
          opts.rules ? arrayOverlaps(precedents.consideredRuleIds, opts.rules) : undefined,
          sql`${similarity} >= ${opts.minSimilarity}`,
        ),
      )
      .orderBy(distance)
      .limit(opts.topK);
    return rows.map((r) => ({ record: toRecord(r.row), similarity: Number(r.similarity) }));
  }

  async seededCaseIds(): Promise<Set<string>> {
    const rows = await this.d
      .select({ caseId: precedents.caseId })
      .from(precedents)
      .where(eq(precedents.source, "seed"));
    return new Set(rows.map((r) => r.caseId));
  }

  async list(opts: { limit: number; source?: PrecedentSource; caseId?: string }) {
    const rows = await this.d
      .select()
      .from(precedents)
      .where(
        and(
          opts.source ? eq(precedents.source, opts.source) : undefined,
          opts.caseId ? eq(precedents.caseId, opts.caseId) : undefined,
        ),
      )
      .orderBy(desc(precedents.createdAt))
      .limit(opts.limit);
    return rows.map(toRecord);
  }
}
