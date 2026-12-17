// The precedent and write-tool stores against a real database with pgvector: the 0003
// migration, nearest-neighbour search, idempotent writes, backfill, and the
// precedent service and write tool end to end. Skipped unless
// TEST_DATABASE_URL is set. Point it at a THROWAWAY database only: it applies
// the migrations and deletes every row in the checker tables.
//   TEST_DATABASE_URL=postgres://localhost/tinker_precedents_test pnpm --filter @tinker/server test

import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { HashingEmbedder, evaluateCase, loadCorpus, loadPolicy } from "@tinker/checker";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as schema from "../db/schema/index.js";
import { passingModel } from "../test-support.js";
import { DrizzleReviewStore } from "./drizzle-store.js";
import { DrizzlePrecedentRepo } from "./precedent-repo.js";
import { PrecedentService } from "./precedent-service.js";
import { DrizzleSimActionRepo, SimulatedTinkerExecutor } from "./sim-executor.js";

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("Precedents and write tools on Postgres + pgvector", () => {
  const pool = new Pool({ connectionString: url });
  const db = drizzle(pool, { schema });
  const store = new DrizzleReviewStore(db);
  const repo = new DrizzlePrecedentRepo(db);
  const sim = new DrizzleSimActionRepo(db);
  const policy = loadPolicy();
  const corpus = loadCorpus();
  const quiet = { warn: () => {}, error: () => {} };
  const evaluate = async (id: string) =>
    store.insertEvaluation(
      await evaluateCase(corpus.byId.get(id)!.input, { llm: passingModel(), policy }),
    );
  const unit = (i: number) => Array.from({ length: 768 }, (_, j) => (j === i ? 1 : 0));

  beforeAll(async () => {
    const here = fileURLToPath(new URL(".", import.meta.url));
    await migrate(db, { migrationsFolder: join(here, "..", "db", "migrations") });
    await db.execute(
      sql`truncate tinker_sim_actions, precedents, action_executions, review_decisions, run_jobs, custom_cases, case_evaluations`,
    );
  });
  afterAll(async () => {
    await pool.end();
  });

  it("the migration created the vector column and the HNSW index", async () => {
    const col = await db.execute(
      sql`select format_type(atttypid, atttypmod) as t from pg_attribute where attrelid = 'precedents'::regclass and attname = 'embedding'`,
    );
    expect(col.rows[0]).toEqual({ t: "vector(768)" });
    const idx = await db.execute(
      sql`select indexdef from pg_indexes where indexname = 'precedents_embedding_idx'`,
    );
    expect(String(idx.rows[0]?.indexdef)).toMatch(/USING hnsw \(embedding vector_cosine_ops\)/);
  });

  it("nearest ranks by cosine similarity, filters by model, source and threshold; inserts are once per (source, evaluation)", async () => {
    const ev = await evaluate("case-112");
    const base = {
      caseId: "case-112",
      decisionId: null,
      outcome: "violation" as const,
      tier: "T4" as const,
      ruleIds: ["R4.3"],
      consideredRuleIds: ["R4.3"],
      reason: "r",
      caseSummary: "s",
      request: "q",
      site: null,
      actionType: null,
    };
    const a = await repo.insert({ ...base, source: "reviewer", evaluationId: ev.id });
    const b = await repo.insert({
      ...base,
      source: "seed",
      caseId: "case-001",
      evaluationId: null,
    });
    const c = await repo.insert({ ...base, source: "checker", evaluationId: ev.id });
    expect(await repo.insert({ ...base, source: "reviewer", evaluationId: ev.id })).toBeNull();
    await repo.setEmbedding(a!.id, unit(0), "m");
    const tilted = unit(0)
      .map((x, j) => (j === 1 ? 1 : x))
      .map((x) => x / Math.SQRT2);
    await repo.setEmbedding(b!.id, tilted, "m");
    await repo.setEmbedding(c!.id, unit(0), "m");
    const found = await repo.nearest(unit(0), {
      model: "m",
      rules: null,
      topK: 5,
      minSimilarity: 0.5,
      sources: ["reviewer", "seed"],
    });
    expect(found.map((f) => [f.record.source, Math.round(f.similarity * 100) / 100])).toEqual([
      ["reviewer", 1],
      ["seed", 0.71],
    ]);
    // The rule filter: only decisions that considered a rule in question.
    const byRule = (rules: string[]) =>
      repo.nearest(unit(0), {
        model: "m",
        rules,
        topK: 5,
        minSimilarity: 0,
        sources: ["reviewer", "seed"],
      });
    expect(await byRule(["R4.1"])).toEqual([]);
    expect((await byRule(["R2.1", "R4.3"])).map((f) => f.record.source)).toEqual([
      "reviewer",
      "seed",
    ]);
    expect(
      await repo.nearest(unit(0), {
        model: "other",
        rules: null,
        topK: 5,
        minSimilarity: 0,
        sources: ["reviewer"],
      }),
    ).toEqual([]);
    expect(
      await repo.nearest(unit(1), {
        model: "m",
        rules: null,
        topK: 5,
        minSimilarity: 0.9,
        sources: ["reviewer"],
      }),
    ).toEqual([]);
    expect(await repo.seededCaseIds()).toEqual(new Set(["case-001"]));
    expect((await repo.missingEmbeddings("m", 10)).length).toBe(0);
    expect((await repo.missingEmbeddings("new-model", 10)).length).toBe(3);
  });

  it("the precedent service and the write tool work end to end on Postgres", async () => {
    await db.execute(sql`truncate tinker_sim_actions, precedents`);
    const svc = new PrecedentService({
      repo,
      store,
      embedder: new HashingEmbedder(768),
      minSimilarity: 0.3,
      log: quiet,
    });
    const ev = await evaluate("case-095");
    await svc.recordEvaluation(ev);
    const decided = await store.decide(
      {
        caseId: ev.caseId,
        evaluationId: ev.id,
        decision: "approve",
        outcome: ev.verdict,
        ruleIds: ev.citedRuleIds,
        reason: null,
        proposedVerdict: ev.verdict,
        proposedTier: ev.tier,
        proposedRuleIds: ev.citedRuleIds,
        proposedActionType: ev.proposedAction.type,
        request: ev.caseInput.request,
        site: ev.routing.features.pageOrigin,
      },
      { tool: "live", actionType: ev.proposedAction.type },
    );
    if (!decided.ok) throw new Error("decide failed");
    await svc.recordDecision(decided.decision);
    const found = await svc.search({
      site: null,
      ruleIds: ev.citedRuleIds,
      request: ev.caseInput.request,
    });
    expect(found.map((p) => [p.caseId, p.decidedBy])).toEqual([["case-095", "reviewer"]]);

    const ex = new SimulatedTinkerExecutor(sim, policy.version);
    const run = () =>
      ex.execute({
        evaluationId: ev.id,
        caseId: ev.caseId,
        action: ev.proposedAction,
        input: ev.caseInput,
      });
    const first = await run();
    const second = await run();
    expect(first.ok).toBe(true);
    expect(second.summary).toMatch(/already written/);
    expect((await sim.list({ evaluationId: ev.id, limit: 10 })).length).toBeGreaterThan(0);
  });
});
