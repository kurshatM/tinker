// Tinker Checker routes (FP3), mounted at /v1:
//   GET   /status                    service + scope + LLM/DB health
//   GET   /policy                    parsed fp2/policy.md
//   GET   /cases, /cases/:id         corpus picker (labels returned separately)
//   POST  /evaluate                  run the pipeline on a corpus case or a pasted case, save it
//   GET   /evaluations, /evaluations/:id
//   PATCH /evaluations/:id/status    reviewer decision; only updates the row

import {
  type CaseInput,
  type Corpus,
  type EvaluateResponse,
  type GetCaseResponse,
  type GetEvaluationResponse,
  type IGraderLlm,
  IN_SCOPE_TIERS,
  type ListCasesResponse,
  type ListEvaluationsResponse,
  OUT_OF_SCOPE_TIERS,
  type Policy,
  type StatusResponse,
  evaluateCase,
  normalizeCaseInput,
  summarizeCase,
} from "@tinker/checker";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { ZodError, z } from "zod";
import type { EvaluationRepository } from "../checker/evaluation-repo.js";

export interface CheckerRouteDeps {
  repo: EvaluationRepository;
  llm: IGraderLlm;
  llmConfigured: boolean;
  model: string;
  policy: Policy;
  corpus: Corpus;
}

const evaluateBody = z.union([
  z.object({ caseId: z.string().min(1).max(64) }).strict(),
  z.object({ case: z.record(z.unknown()) }).strict(),
]);

const statusBody = z.object({ status: z.enum(["approved", "rejected"]) }).strict();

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
      await deps.repo.ping();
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

  app.get("/cases/:id", (c) => {
    const found = deps.corpus.byId.get(c.req.param("id"));
    if (!found) return c.json({ error: `No corpus case ${c.req.param("id")}` }, 404);
    const body: GetCaseResponse = { case: found.input, label: found.label };
    return c.json(body);
  });

  app.post(
    "/evaluate",
    bodyLimit({
      maxSize: 1024 * 1024,
      onError: (c) => c.json({ error: "Case is larger than 1 MB" }, 413),
    }),
    async (c) => {
      let raw: unknown;
      try {
        raw = await c.req.json();
      } catch {
        return c.json({ error: "Body must be JSON" }, 400);
      }
      const parsed = evaluateBody.safeParse(raw);
      if (!parsed.success) {
        return c.json(
          { error: "Send either { caseId } or { case: {...} }", detail: zodDetail(parsed.error) },
          400,
        );
      }
      let input: CaseInput;
      if ("caseId" in parsed.data) {
        const found = deps.corpus.byId.get(parsed.data.caseId);
        if (!found) return c.json({ error: `No corpus case ${parsed.data.caseId}` }, 404);
        input = found.input; // labels stay in the corpus; agents never see them
      } else {
        try {
          input = normalizeCaseInput(parsed.data.case);
        } catch (err) {
          if (err instanceof ZodError)
            return c.json({ error: "Invalid case", detail: zodDetail(err) }, 400);
          throw err;
        }
      }
      const result = await evaluateCase(input, { llm: deps.llm, policy: deps.policy });
      const record = await deps.repo.insert(result);
      const body: EvaluateResponse = { evaluation: record };
      return c.json(body, 201);
    },
  );

  app.get("/evaluations", async (c) => {
    const q = listQuery.safeParse(c.req.query());
    if (!q.success) return c.json({ error: "Invalid query", detail: zodDetail(q.error) }, 400);
    const opts = {
      limit: q.data.limit,
      offset: q.data.offset,
      ...(q.data.caseId ? { caseId: q.data.caseId } : {}),
    };
    const body: ListEvaluationsResponse = await deps.repo.list(opts);
    return c.json(body);
  });

  app.get("/evaluations/:id", async (c) => {
    const record = await deps.repo.get(c.req.param("id"));
    if (!record) return c.json({ error: "Evaluation not found" }, 404);
    const body: GetEvaluationResponse = { evaluation: record };
    return c.json(body);
  });

  // Reviewer decision. Records approved/rejected on the row — it does not
  // inject, save, block, or regenerate anything.
  app.patch("/evaluations/:id/status", async (c) => {
    let raw: unknown;
    try {
      raw = await c.req.json();
    } catch {
      return c.json({ error: "Body must be JSON" }, 400);
    }
    const parsed = statusBody.safeParse(raw);
    if (!parsed.success)
      return c.json(
        { error: 'status must be "approved" or "rejected"', detail: zodDetail(parsed.error) },
        400,
      );
    const result = await deps.repo.updateStatus(c.req.param("id"), parsed.data.status);
    if (!result.ok) {
      return result.reason === "not_found"
        ? c.json({ error: "Evaluation not found" }, 404)
        : c.json(
            {
              error: `Evaluation is already ${result.current}; only proposed evaluations can be approved or rejected`,
            },
            409,
          );
    }
    const body: GetEvaluationResponse = { evaluation: result.record };
    return c.json(body);
  });

  return app;
}
