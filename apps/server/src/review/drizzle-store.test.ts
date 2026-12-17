// The Postgres store against a real database. Skipped unless TEST_DATABASE_URL
// is set. Point it at a THROWAWAY database only: it applies the migrations and
// deletes every row in the reviewer tables and case_evaluations.
//   docker run -d --name tinker-test-pg -e POSTGRES_PASSWORD=test -p 5433:5432 postgres:16-alpine
//   TEST_DATABASE_URL=postgres://postgres:test@localhost:5433/postgres pnpm --filter @tinker/server test

import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { evaluateCase, loadCorpus, loadPolicy } from "@tinker/checker";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as schema from "../db/schema/index.js";
import { passingModel } from "../test-support.js";
import { DrizzleReviewStore } from "./drizzle-store.js";
import { RESTART_EXECUTION_ERROR, RESTART_JOB_ERROR } from "./store.js";

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("DrizzleReviewStore (Postgres)", () => {
  const pool = new Pool({ connectionString: url });
  const db = drizzle(pool, { schema });
  const store = new DrizzleReviewStore(db);
  const corpus = loadCorpus();
  const policy = loadPolicy();
  const caseInput = (id: string) => {
    const found = corpus.byId.get(id);
    if (!found) throw new Error(`no corpus case ${id}`);
    return found.input;
  };
  const evaluate = (id: string) => evaluateCase(caseInput(id), { llm: passingModel(), policy });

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

  it("decide() is atomic and one-shot; recovery fails jobs and interrupts pending executions", async () => {
    const ev = await store.insertEvaluation(await evaluate("case-112"));
    const draft = {
      caseId: ev.caseId,
      evaluationId: ev.id,
      decision: "approve" as const,
      outcome: ev.verdict,
      ruleIds: ev.citedRuleIds,
      reason: null,
      proposedVerdict: ev.verdict,
      proposedTier: ev.tier,
      proposedRuleIds: ev.citedRuleIds,
      proposedActionType: ev.proposedAction.type,
      request: ev.caseInput.request,
      site: null,
    };
    const exec = { tool: "stub", actionType: ev.proposedAction.type };
    const results = await Promise.all([store.decide(draft, exec), store.decide(draft, exec)]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.find((r) => !r.ok)).toMatchObject({ reason: "conflict", current: "approved" });
    expect(await store.getDecisionForEvaluation(ev.id)).toMatchObject({ decision: "approve" });

    const job = await store.createJob("case-075");
    await store.startJob(job.id);
    const report = await store.recoverInterrupted();
    expect(report).toEqual({ failedJobs: 1, interruptedExecutions: 1 });
    expect(await store.getJob(job.id)).toMatchObject({
      status: "failed",
      error: RESTART_JOB_ERROR,
    });
    expect(await store.getExecutionForEvaluation(ev.id)).toMatchObject({
      status: "interrupted",
      error: RESTART_EXECUTION_ERROR,
    });
  });

  it("caseActivity() returns the newest job, evaluation and decision per case", async () => {
    const older = await store.insertEvaluation(await evaluate("case-014"));
    const newer = await store.insertEvaluation(await evaluate("case-014"));
    const job = await store.createJob("case-014");
    await store.startJob(job.id);
    await store.finishJob(job.id, newer.id);
    const a = await store.caseActivityFor("case-014");
    expect(a.latestEvaluation?.id).toBe(newer.id);
    expect(a.latestEvaluation?.id).not.toBe(older.id);
    expect(a.latestEvaluation?.actionType).toBe(newer.proposedAction.type);
    expect(a.latestJob).toMatchObject({ id: job.id, status: "succeeded", evaluationId: newer.id });
    const all = await store.caseActivity();
    expect(all.map((x) => x.caseId).sort()).toEqual(["case-014", "case-075", "case-112"]);
    const list = await store.listEvaluations({ limit: 10, offset: 0, caseId: "case-014" });
    expect(list.total).toBe(2);
    expect(list.items[0]?.request).toBe(newer.caseInput.request);
  });

  it("custom cases are saved once per content id", async () => {
    const input = { ...caseInput("case-075"), caseId: "adhoc-0123456789" };
    await store.saveCustomCase(input);
    await store.saveCustomCase({ ...input, request: "changed" });
    expect((await store.getCustomCase("adhoc-0123456789"))?.request).toBe(input.request);
    expect(await store.listCustomCases()).toHaveLength(1);
  });
});
