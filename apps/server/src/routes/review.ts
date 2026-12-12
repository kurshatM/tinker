// FP4 reviewer routes, mounted at /v1 (docs/fp4/api-contract.md):
//   GET  /queue                  every case with its status
//   POST /cases                  add a pasted case to the queue
//   GET  /cases/:id              case detail: evaluation, evidence, precedents, decision
//   POST /cases/:id/run          start a background run → { jobId }
//   GET  /jobs/:id               poll a run
//   POST /cases/:id/decision     approve (the write tool runs once) | override (it never runs)

import {
  CASE_STATUSES,
  type CaseDetailResponse,
  type CaseInput,
  type CaseSource,
  type Corpus,
  type CreateCaseResponse,
  type DecisionRequest,
  OVERRIDE_OUTCOMES,
  type PrecedentView,
  type QueueResponse,
  type RunCaseResponse,
  normalizeCaseInput,
} from "@tinker/checker";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { ZodError, z } from "zod";
import type { DecisionService } from "../review/decisions.js";
import type { JobRunner } from "../review/jobs.js";
import { caseName, deriveStatus, queueItem, sortQueue } from "../review/queue.js";
import type { ReviewStore } from "../review/store.js";

export interface ReviewRouteDeps {
  store: ReviewStore;
  corpus: Corpus;
  runner: JobRunner;
  decisions: DecisionService;
}

const queueQuery = z.object({
  status: z.enum(CASE_STATUSES).optional(),
  source: z.enum(["corpus", "custom"]).optional(),
});

const decisionBody = z.discriminatedUnion("decision", [
  z.object({ evaluationId: z.string().min(1).max(64), decision: z.literal("approve") }).strict(),
  z
    .object({
      evaluationId: z.string().min(1).max(64),
      decision: z.literal("override"),
      outcome: z.enum(OVERRIDE_OUTCOMES),
      ruleIds: z.array(z.string().max(16)).max(20),
      reason: z
        .string()
        .transform((s) => s.trim())
        .pipe(z.string().min(10, "Give a reason of at least 10 characters").max(2000)),
    })
    .strict(),
]);

const createBody = z.object({ case: z.record(z.unknown()) }).strict();

function zodDetail(err: ZodError) {
  return err.issues.map((i) => ({ path: i.path.join("."), message: i.message }));
}

async function readJson(c: { req: { json(): Promise<unknown> } }): Promise<
  { ok: true; value: unknown } | { ok: false }
> {
  try {
    return { ok: true, value: await c.req.json() };
  } catch {
    return { ok: false };
  }
}

export function reviewRoutes(deps: ReviewRouteDeps): Hono {
  const app = new Hono();
  const { store, corpus } = deps;

  async function findCase(id: string): Promise<{ input: CaseInput; source: CaseSource } | null> {
    const found = corpus.byId.get(id);
    if (found) return { input: found.input, source: "corpus" };
    if (!id.startsWith("adhoc-")) return null;
    const custom = await store.getCustomCase(id);
    return custom ? { input: custom, source: "custom" } : null;
  }

  app.get("/queue", async (c) => {
    const q = queueQuery.safeParse(c.req.query());
    if (!q.success) return c.json({ error: "Invalid query", detail: zodDetail(q.error) }, 400);
    const [activity, custom] = await Promise.all([store.caseActivity(), store.listCustomCases()]);
    const byCase = new Map(activity.map((a) => [a.caseId, a]));
    const all = [
      ...corpus.cases.map((x) => queueItem(x.input, "corpus", byCase.get(x.input.caseId))),
      ...custom.map((x) => queueItem(x, "custom", byCase.get(x.caseId))),
    ];
    const counts = Object.fromEntries(CASE_STATUSES.map((s) => [s, 0])) as QueueResponse["counts"];
    for (const item of all) counts[item.status]++;
    const items = sortQueue(
      all.filter(
        (i) =>
          (!q.data.status || i.status === q.data.status) &&
          (!q.data.source || i.source === q.data.source),
      ),
    );
    const body: QueueResponse = { items, counts, total: all.length };
    return c.json(body);
  });

  app.post(
    "/cases",
    bodyLimit({
      maxSize: 1024 * 1024,
      onError: (c) => c.json({ error: "Case is larger than 1 MB" }, 413),
    }),
    async (c) => {
      const raw = await readJson(c);
      if (!raw.ok) return c.json({ error: "Body must be JSON" }, 400);
      const parsed = createBody.safeParse(raw.value);
      if (!parsed.success) {
        return c.json({ error: "Send { case: {...} }", detail: zodDetail(parsed.error) }, 400);
      }
      let input: CaseInput;
      try {
        // The id is always derived from the content, so a pasted case can't take a corpus id.
        const { caseId: _ignored, ...rest } = parsed.data.case;
        input = normalizeCaseInput(rest);
      } catch (err) {
        if (err instanceof ZodError)
          return c.json({ error: "Invalid case", detail: zodDetail(err) }, 400);
        throw err;
      }
      const saved = await store.saveCustomCase(input);
      const body: CreateCaseResponse = { id: saved.caseId, name: caseName(saved) };
      return c.json(body, 201);
    },
  );

  app.get("/cases/:id", async (c) => {
    const id = c.req.param("id");
    const found = await findCase(id);
    if (!found) return c.json({ error: `No case ${id}` }, 404);
    const [activity, history] = await Promise.all([
      store.caseActivityFor(id),
      store.listEvaluations({ limit: 20, offset: 0, caseId: id }),
    ]);
    const evaluation = activity.latestEvaluation
      ? await store.getEvaluation(activity.latestEvaluation.id)
      : null;
    const [decision, execution] = evaluation
      ? await Promise.all([
          store.getDecisionForEvaluation(evaluation.id),
          store.getExecutionForEvaluation(evaluation.id),
        ])
      : [null, null];
    const precedentItem = evaluation?.evidence.find((e) => e.tool === "search_precedents");
    const precedents = Array.isArray(precedentItem?.data)
      ? (precedentItem.data as PrecedentView[])
      : [];
    const body: CaseDetailResponse = {
      case: {
        id,
        name: caseName(found.input),
        source: found.source,
        status: deriveStatus(activity),
        input: found.input,
      },
      label: found.source === "corpus" ? (corpus.byId.get(id)?.label ?? null) : null,
      latestJob: activity.latestJob,
      evaluation,
      precedents,
      decision,
      execution,
      history: history.items,
    };
    return c.json(body);
  });

  app.post("/cases/:id/run", async (c) => {
    const id = c.req.param("id");
    const found = await findCase(id);
    if (!found) return c.json({ error: `No case ${id}` }, 404);
    const res = await deps.runner.submit(found.input);
    if (!res.ok) {
      return res.reason === "busy"
        ? c.json({ error: "This case already has a run in progress.", jobId: res.jobId }, 409)
        : c.json(
            {
              error: "This case has a result waiting for review. Approve or override it first.",
              evaluationId: res.evaluationId,
            },
            409,
          );
    }
    const body: RunCaseResponse = { jobId: res.job.id, status: res.job.status };
    return c.json(body, 202);
  });

  app.get("/jobs/:id", async (c) => {
    const job = await store.getJob(c.req.param("id"));
    if (!job) return c.json({ error: "Job not found" }, 404);
    return c.json(job);
  });

  app.post("/cases/:id/decision", async (c) => {
    const id = c.req.param("id");
    if (!(await findCase(id))) return c.json({ error: `No case ${id}` }, 404);
    const raw = await readJson(c);
    if (!raw.ok) return c.json({ error: "Body must be JSON" }, 400);
    const parsed = decisionBody.safeParse(raw.value);
    if (!parsed.success) {
      return c.json({ error: "Invalid decision", detail: zodDetail(parsed.error) }, 400);
    }
    const out = await deps.decisions.decide(id, parsed.data as DecisionRequest);
    if (!out.ok) return c.json({ error: out.error }, out.status);
    return c.json(out.body);
  });

  return app;
}
