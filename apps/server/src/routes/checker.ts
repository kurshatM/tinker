// Tinker Checker routes (FP3), mounted at /v1:
//   GET   /status                    service + scope + LLM/DB health
//   GET   /policy                    parsed fp2/policy.md
//   GET   /cases                     corpus picker list
//   GET   /evaluations, /evaluations/:id
// FP4 removed POST /evaluate (synchronous) and PATCH /evaluations/:id/status
// (status change without a decision record); runs and decisions now go
// through routes/review.ts. GET /cases/:id moved there too.

import {
  type Corpus,
  type GetEvaluationResponse,
  type IGraderLlm,
  IN_SCOPE_TIERS,
  type IPrecedentStore,
  type ListCasesResponse,
  type ListEvaluationsResponse,
  OUT_OF_SCOPE_TIERS,
  type Policy,
  type StatusResponse,
  summarizeCase,
} from "@tinker/checker";
import { Hono } from "hono";
import { type ZodError, z } from "zod";
import type { OnDecisionSaved } from "../review/decisions.js";
import type { IActionExecutor } from "../review/executor.js";
import type { OnEvaluationSaved, RunCase } from "../review/jobs.js";
import type { ReviewStore } from "../review/store.js";

export interface CheckerRouteDeps {
  store: ReviewStore;
  llm: IGraderLlm;
  llmConfigured: boolean;
  model: string;
  policy: Policy;
  corpus: Corpus;
  /** Part 1's run_case; defaults to evaluateCase with `llm` and `policy`. */
  runCase?: RunCase;
  /** Part 2's write tool; defaults to StubActionExecutor. */
  executor?: IActionExecutor;
  /** Part 2's precedent store; defaults to ReviewDecisionPrecedentStore over `store`. */
  precedents?: IPrecedentStore;
  /** Part 2's hook on every saved decision (e.g. to embed it). */
  onDecisionSaved?: OnDecisionSaved;
  /** Part 2's hook on every saved evaluation (saved as the checker's precedent row). */
  onEvaluationSaved?: OnEvaluationSaved;
  /** Background runs at once; default 2 (CHECKER_MAX_CONCURRENT_RUNS). */
  maxConcurrentRuns?: number;
}

const listQuery = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
  caseId: z.string().max(64).optional(),
});

function zodDetail(err: ZodError) {
  return err.issues.map((i) => ({ path: i.path.join("."), message: i.message }));
}

export function checkerRoutes(deps: CheckerRouteDeps): Hono {
  const app = new Hono();

  app.get("/status", async (c) => {
    let database: StatusResponse["database"] = "ok";
    let databaseError: string | undefined;
    try {
      await deps.store.ping();
    } catch (err) {
      database = "error";
      databaseError = (err as Error).message;
    }
    const body: StatusResponse = {
      ok: database === "ok",
      service: "@tinker/server · Tinker Checker",
      policyVersion: deps.policy.version,
      model: deps.model,
      llmConfigured: deps.llmConfigured,
      corpusCases: deps.corpus.cases.length,
      database,
      scope: { evaluated: [...IN_SCOPE_TIERS], unsupported: [...OUT_OF_SCOPE_TIERS] },
    };
    if (databaseError) body.databaseError = databaseError;
    return c.json(body);
  });

  app.get("/policy", (c) => c.json(deps.policy));

  app.get("/cases", (c) => {
    const body: ListCasesResponse = {
      items: deps.corpus.cases.map((x) => summarizeCase(x.input)),
      total: deps.corpus.cases.length,
    };
    return c.json(body);
  });

  app.get("/evaluations", async (c) => {
    const q = listQuery.safeParse(c.req.query());
    if (!q.success) return c.json({ error: "Invalid query", detail: zodDetail(q.error) }, 400);
    const opts = {
      limit: q.data.limit,
      offset: q.data.offset,
      ...(q.data.caseId ? { caseId: q.data.caseId } : {}),
    };
    const body: ListEvaluationsResponse = await deps.store.listEvaluations(opts);
    return c.json(body);
  });

  app.get("/evaluations/:id", async (c) => {
    const record = await deps.store.getEvaluation(c.req.param("id"));
    if (!record) return c.json({ error: "Evaluation not found" }, 404);
    const body: GetEvaluationResponse = { evaluation: record };
    return c.json(body);
  });

  return app;
}
