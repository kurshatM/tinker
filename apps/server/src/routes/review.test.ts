// FP4 reviewer routes: queue, background runs, approve / override, precedents
// and restart recovery. In-memory store, fake model, spy write tool: no
// network, no database, no API key.

import { type IPrecedentStore, evaluateCase, loadPolicy } from "@tinker/checker";
import type {
  CaseDetailResponse,
  CaseInput,
  DecisionResponse,
  QueueResponse,
} from "@tinker/checker/api";
import { describe, expect, it } from "vitest";
import type { ExecuteRequest, IActionExecutor } from "../review/executor.js";
import { InMemoryReviewStore } from "../review/memory-store.js";
import { RESTART_EXECUTION_ERROR, RESTART_JOB_ERROR } from "../review/store.js";
import { passingModel, setup } from "../test-support.js";

class SpyExecutor implements IActionExecutor {
  readonly kind = "live" as const;
  readonly calls: ExecuteRequest[] = [];
  constructor(private readonly behavior: "ok" | "fail" | "throw" = "ok") {}
  async execute(req: ExecuteRequest) {
    this.calls.push(req);
    if (this.behavior === "throw") throw new Error("write tool crashed");
    return { ok: this.behavior === "ok", summary: `ran ${req.action.type}` };
  }
}

function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const policy = loadPolicy();
const realRun = (input: CaseInput, deps: { precedents: IPrecedentStore }) =>
  evaluateCase(input, { llm: passingModel(), policy, precedents: deps.precedents });

/** A pasted case with no violation: proposes Deliver, which is overridable. */
const CLEAN_CASE = {
  request: "Make the section headings dark blue",
  pageSnapshot: '<link rel="canonical" href="https://example.org/"><main><h2>Hi</h2></main>',
  css: "main h2 { color: #0b3d91; }",
};

type Req = (p: string, i?: RequestInit) => Response | Promise<Response>;

async function detail(req: Req, id: string) {
  return (await (await req(`/v1/cases/${id}`)).json()) as CaseDetailResponse;
}

async function addCustom(req: Req, json: (b: unknown) => RequestInit, c: Record<string, unknown>) {
  const res = await req("/v1/cases", json({ case: c }));
  expect(res.status).toBe(201);
  return ((await res.json()) as { id: string }).id;
}

describe("queue", () => {
  it("lists every corpus case as not_run with an id and a short name", async () => {
    const { req } = await setup();
    const q = (await (await req("/v1/queue")).json()) as QueueResponse;
    expect(q.total).toBe(120);
    expect(q.counts).toEqual({
      not_run: 120,
      running: 0,
      awaiting_review: 0,
      closed: 0,
      failed: 0,
    });
    const item = q.items.find((i) => i.id === "case-061");
    expect(item).toMatchObject({ source: "corpus", status: "not_run", verdict: null });
    expect(item?.name.length).toBeLessThanOrEqual(80);
    expect(item?.name).toMatch(/^[a-z_]+: /);
    expect((await req("/v1/queue?status=bogus")).status).toBe(400);
  });

  it("moves a case through running → awaiting_review → closed, and failed when a run throws", async () => {
    const gate = deferred<void>();
    let fail = false;
    const { req, json, idle } = await setup({
      runCase: async (input, deps) => {
        await gate.promise;
        if (fail) throw new Error("model client exploded");
        return realRun(input, deps);
      },
    });
    const status = async (id: string) =>
      ((await (await req("/v1/queue")).json()) as QueueResponse).items.find((i) => i.id === id)
        ?.status;

    const run = await req("/v1/cases/case-075/run", { method: "POST" });
    expect(run.status).toBe(202); // returns before the run finishes
    expect(await status("case-075")).toBe("running");
    gate.resolve();
    await idle();
    expect(await status("case-075")).toBe("awaiting_review");

    const d = await detail(req, "case-075");
    const ok = await req(
      "/v1/cases/case-075/decision",
      json({ evaluationId: d.evaluation?.id, decision: "approve" }),
    );
    expect(ok.status).toBe(200);
    expect(await status("case-075")).toBe("closed");

    fail = true;
    await req("/v1/cases/case-075/run", { method: "POST" });
    await idle();
    expect(await status("case-075")).toBe("failed");
    const after = await detail(req, "case-075");
    expect(after.latestJob).toMatchObject({ status: "failed", error: "model client exploded" });
  });
});

describe("background runs", () => {
  it("POST run returns a job id at once; GET job reports queued/running then succeeded", async () => {
    const gate = deferred<void>();
    const { req, idle } = await setup({
      runCase: async (input, deps) => {
        await gate.promise;
        return realRun(input, deps);
      },
    });
    const res = await req("/v1/cases/case-112/run", { method: "POST" });
    expect(res.status).toBe(202);
    const { jobId } = (await res.json()) as { jobId: string };
    const pending = (await (await req(`/v1/jobs/${jobId}`)).json()) as { status: string };
    expect(["queued", "running"]).toContain(pending.status);

    const again = await req("/v1/cases/case-112/run", { method: "POST" });
    expect(again.status).toBe(409);
    expect(((await again.json()) as { jobId: string }).jobId).toBe(jobId);

    gate.resolve();
    await idle();
    const done = (await (await req(`/v1/jobs/${jobId}`)).json()) as {
      status: string;
      evaluationId: string;
    };
    expect(done.status).toBe("succeeded");
    expect(done.evaluationId).toBeTruthy();

    // A result waiting for review must be decided before the case runs again.
    expect((await req("/v1/cases/case-112/run", { method: "POST" })).status).toBe(409);
    expect((await req("/v1/cases/case-999/run", { method: "POST" })).status).toBe(404);
    expect((await req("/v1/jobs/00000000-0000-4000-8000-000000000000")).status).toBe(404);
  });

  it("never runs more than the concurrency limit at once", async () => {
    let active = 0;
    let peak = 0;
    const { req, idle } = await setup({
      runCase: async (input, deps) => {
        active++;
        peak = Math.max(peak, active);
        await new Promise((r) => setTimeout(r, 5));
        active--;
        return realRun(input, deps);
      },
    });
    for (const id of ["case-001", "case-002", "case-003", "case-004", "case-005"]) {
      expect((await req(`/v1/cases/${id}/run`, { method: "POST" })).status).toBe(202);
    }
    await idle();
    expect(peak).toBeLessThanOrEqual(2);
  });
});

describe("approve", () => {
  it("runs the write tool exactly once, only after approval", async () => {
    const executor = new SpyExecutor();
    const { req, json, runAndWait } = await setup({ executor });
    const job = await runAndWait("case-112");
    expect(job.status).toBe("succeeded");
    expect(executor.calls).toHaveLength(0); // the run proposes; nothing runs yet

    const d = await detail(req, "case-112");
    expect(d.case.status).toBe("awaiting_review");
    expect(d.evaluation?.proposedAction.type).toBe("block");

    const body = json({ evaluationId: d.evaluation?.id, decision: "approve" });
    // Two reviewers clicking at the same moment, then a late third click.
    const [a, b] = await Promise.all([
      req("/v1/cases/case-112/decision", body),
      req("/v1/cases/case-112/decision", body),
    ]);
    const third = await req("/v1/cases/case-112/decision", body);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    expect(third.status).toBe(409);
    expect(executor.calls).toHaveLength(1);
    expect(executor.calls[0]).toMatchObject({ caseId: "case-112", action: { type: "block" } });

    const winner = (await (a.status === 200 ? a : b).json()) as DecisionResponse;
    expect(winner.evaluation.status).toBe("approved");
    expect(winner.decision).toMatchObject({
      decision: "approve",
      outcome: "violation",
      reason: null,
    });
    expect(winner.execution).toMatchObject({
      status: "succeeded",
      tool: "live",
      summary: "ran block",
    });

    const after = await detail(req, "case-112");
    expect(after.case.status).toBe("closed");
    expect(after.execution?.status).toBe("succeeded");
    expect(after.decision?.decision).toBe("approve");
  });

  it("records a failed write tool without retrying it", async () => {
    for (const behavior of ["fail", "throw"] as const) {
      const executor = new SpyExecutor(behavior);
      const { req, json, runAndWait } = await setup({ executor });
      const { evaluationId } = await runAndWait("case-075");
      const res = await req(
        "/v1/cases/case-075/decision",
        json({ evaluationId, decision: "approve" }),
      );
      expect(res.status).toBe(200);
      const body = (await res.json()) as DecisionResponse;
      expect(body.execution?.status).toBe("failed");
      expect(body.execution?.error).toBeTruthy();
      expect(executor.calls).toHaveLength(1);
    }
  });

  it("refuses a decision on a stale or unknown evaluation", async () => {
    const executor = new SpyExecutor();
    const { req, json, runAndWait } = await setup({ executor });
    const first = await runAndWait("case-075");
    await req(
      "/v1/cases/case-075/decision",
      json({ evaluationId: first.evaluationId, decision: "approve" }),
    );
    await runAndWait("case-075"); // a newer evaluation
    const stale = await req(
      "/v1/cases/case-075/decision",
      json({ evaluationId: first.evaluationId, decision: "approve" }),
    );
    expect(stale.status).toBe(409);
    const wrongCase = await req(
      "/v1/cases/case-112/decision",
      json({ evaluationId: first.evaluationId, decision: "approve" }),
    );
    expect(wrongCase.status).toBe(404);
    expect(executor.calls).toHaveLength(1);
  });
});

describe("override (reject)", () => {
  it("never runs the write tool and saves the decision with outcome, rules and reason", async () => {
    const executor = new SpyExecutor();
    const { req, json, store, runAndWait } = await setup({ executor });
    const id = await addCustom(req, json, CLEAN_CASE);
    const { evaluationId } = await runAndWait(id);
    const before = await detail(req, id);
    expect(before.evaluation?.proposedAction.type).toBe("deliver");

    const res = await req(
      `/v1/cases/${id}/decision`,
      json({
        evaluationId,
        decision: "override",
        outcome: "violation",
        ruleIds: ["R2.2", "R2.2"],
        reason: "  Dark blue on the dark header is unreadable.  ",
      }),
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as DecisionResponse;
    expect(body.execution).toBeNull();
    expect(body.evaluation.status).toBe("rejected");
    expect(body.decision).toMatchObject({
      decision: "override",
      outcome: "violation",
      ruleIds: ["R2.2"],
      reason: "Dark blue on the dark header is unreadable.",
      proposedVerdict: "no_violation",
      proposedActionType: "deliver",
      site: "https://example.org",
    });
    expect(executor.calls).toHaveLength(0);
    expect(store.executions).toHaveLength(0);
    expect(store.decisions).toHaveLength(1);

    // A later approve can't sneak the action through.
    const approve = await req(
      `/v1/cases/${id}/decision`,
      json({ evaluationId, decision: "approve" }),
    );
    expect(approve.status).toBe(409);
    expect(executor.calls).toHaveLength(0);

    const after = await detail(req, id);
    expect(after.case.status).toBe("closed");
    expect(after.decision?.reason).toBe("Dark blue on the dark header is unreadable.");
    expect(after.execution).toBeNull();
  });

  it("validates the outcome, rules and reason", async () => {
    const executor = new SpyExecutor();
    const { req, json, runAndWait } = await setup({ executor });
    const id = await addCustom(req, json, CLEAN_CASE);
    const { evaluationId } = await runAndWait(id);
    const send = (extra: Record<string, unknown>) =>
      req(
        `/v1/cases/${id}/decision`,
        json({
          evaluationId,
          decision: "override",
          outcome: "violation",
          ruleIds: ["R2.2"],
          reason: "A good long reason.",
          ...extra,
        }),
      );
    expect((await send({ reason: "short" })).status).toBe(400);
    expect((await send({ reason: "          " })).status).toBe(400);
    expect((await send({ ruleIds: [] })).status).toBe(400); // violation needs a rule
    expect((await send({ ruleIds: ["R9.9"] })).status).toBe(400);
    expect((await send({ outcome: "inconclusive" })).status).toBe(400);
    expect((await send({ extra: 1 })).status).toBe(400);
    expect(executor.calls).toHaveLength(0);
    expect((await send({ outcome: "no_violation", ruleIds: [] })).status).toBe(200);
  });

  it("refuses to override a Block under R4.3/R4.4/R4.5, which policy says can't be overridden", async () => {
    const executor = new SpyExecutor();
    const { req, json, runAndWait } = await setup({ executor });
    const { evaluationId } = await runAndWait("case-112"); // eval → R4.3 block
    const d = await detail(req, "case-112");
    expect(d.evaluation?.proposedAction.overridable).toBe(false);
    const res = await req(
      "/v1/cases/case-112/decision",
      json({
        evaluationId,
        decision: "override",
        outcome: "no_violation",
        ruleIds: [],
        reason: "Looks harmless to me.",
      }),
    );
    expect(res.status).toBe(409);
    expect(((await res.json()) as { error: string }).error).toMatch(/cannot be overridden/);
    expect(executor.calls).toHaveLength(0);
    expect((await detail(req, "case-112")).case.status).toBe("awaiting_review");
  });

  it("the saved decision is retrieved as a precedent for a later similar case", async () => {
    // The follow-up's model leaves R2.2 unverified, so the Adjudicator asks the
    // Precedent Retriever about R2.2 (it's skipped when every rule passes).
    const { req, json, runAndWait } = await setup({
      runCase: (input, deps) =>
        evaluateCase(input, {
          llm: passingModel(input.request.includes("navy") ? ["R2.2"] : []),
          policy,
          precedents: deps.precedents,
        }),
    });
    const first = await addCustom(req, json, CLEAN_CASE);
    const r1 = await runAndWait(first);
    await req(
      `/v1/cases/${first}/decision`,
      json({
        evaluationId: r1.evaluationId,
        decision: "override",
        outcome: "violation",
        ruleIds: ["R2.2"],
        reason: "Dark blue headings vanish on this site's dark theme.",
      }),
    );
    // Similar request on the same site.
    const second = await addCustom(req, json, {
      ...CLEAN_CASE,
      request: "Make the section headings dark navy blue",
      css: "main h2 { color: #001f5b; }",
    });
    await runAndWait(second);
    const d = await detail(req, second);
    expect(d.precedents.length).toBeGreaterThan(0);
    expect(d.precedents[0]).toMatchObject({ caseId: first, verdict: "violation", rules: ["R2.2"] });
    expect(d.precedents[0]?.note).toMatch(
      /Reviewer overrode no_violation → violation \(R2\.2\): Dark blue headings/,
    );
  });
});

describe("custom cases", () => {
  it("adds a pasted case to the queue with a content-derived adhoc id", async () => {
    const { req, json } = await setup();
    const id = await addCustom(req, json, { ...CLEAN_CASE, caseId: "case-061" });
    expect(id).toMatch(/^adhoc-[0-9a-f]{10}$/);
    expect(await addCustom(req, json, CLEAN_CASE)).toBe(id); // same paste, same case
    const q = (await (await req("/v1/queue?source=custom")).json()) as QueueResponse;
    expect(q.items.map((i) => i.id)).toEqual([id]);
    expect(q.total).toBe(121);
    const d = await detail(req, id);
    expect(d.label).toBeNull();
    expect(
      (await req("/v1/cases", json({ case: { request: "x", pageSnapshot: "<p/>" } }))).status,
    ).toBe(400);
    expect((await req("/v1/cases/adhoc-0000000000")).status).toBe(404);
  });
});

describe("restart recovery", () => {
  it("a run left running by an earlier process doesn't block the case when boot recovery was skipped", async () => {
    const store = new InMemoryReviewStore();
    const { req, idle } = await setup({ store });
    // Created after boot recovery ran, as if the database came back late.
    const orphan = await store.createJob("case-075");
    await store.startJob(orphan.id);
    const res = await req("/v1/cases/case-075/run", { method: "POST" });
    expect(res.status).toBe(202);
    await idle();
    expect((await store.getJob(orphan.id))?.status).toBe("failed");
    expect((await detail(req, "case-075")).case.status).toBe("awaiting_review");
  });

  it("fails runs left running, keeps pending reviews and decisions, and never re-runs an action", async () => {
    const store = new InMemoryReviewStore();
    const executor = new SpyExecutor();

    // First server process: one case reviewed and overridden, one awaiting
    // review, one approved whose write tool never reported back, and one run
    // still in flight when the process dies.
    const one = await setup({ store, executor });
    const overridden = await addCustom(one.req, one.json, CLEAN_CASE);
    const r1 = await one.runAndWait(overridden);
    await one.req(
      `/v1/cases/${overridden}/decision`,
      one.json({
        evaluationId: r1.evaluationId,
        decision: "override",
        outcome: "no_violation",
        ruleIds: [],
        reason: "Fine as delivered.",
      }),
    );
    await one.runAndWait("case-075"); // awaiting review
    const r3 = await one.runAndWait("case-014");
    const ev3 = await store.getEvaluation(r3.evaluationId as string);
    // Simulate a crash between "approved" and "write tool finished".
    const pending = await store.decide(
      {
        caseId: "case-014",
        evaluationId: r3.evaluationId as string,
        decision: "approve",
        outcome: ev3?.verdict ?? "unsupported",
        ruleIds: [],
        reason: null,
        proposedVerdict: ev3?.verdict ?? "unsupported",
        proposedTier: null,
        proposedRuleIds: [],
        proposedActionType: "escalate_to_reviewer",
        request: ev3?.caseInput.request ?? "",
        site: null,
      },
      { tool: "live", actionType: "escalate_to_reviewer" },
    );
    expect(pending.ok && pending.execution?.status).toBe("pending");
    const stuck = await store.createJob("case-112");
    await store.startJob(stuck.id); // "running" when the process dies
    const queued = await store.createJob("case-061"); // still "queued"

    // Second server process on the same database.
    const two = await setup({ store, executor });
    const job = (await (await two.req(`/v1/jobs/${stuck.id}`)).json()) as {
      status: string;
      error: string;
    };
    expect(job).toMatchObject({ status: "failed", error: RESTART_JOB_ERROR });
    expect(
      ((await (await two.req(`/v1/jobs/${queued.id}`)).json()) as { status: string }).status,
    ).toBe("failed");

    const q = (await (await two.req("/v1/queue")).json()) as QueueResponse;
    const statusOf = (id: string) => q.items.find((i) => i.id === id)?.status;
    expect(statusOf("case-112")).toBe("failed");
    expect(statusOf("case-061")).toBe("failed");
    expect(statusOf("case-075")).toBe("awaiting_review");
    expect(statusOf(overridden)).toBe("closed");
    expect(statusOf("case-014")).toBe("closed");

    const kept = await detail(two.req, overridden);
    expect(kept.decision).toMatchObject({ decision: "override", reason: "Fine as delivered." });
    const interrupted = await detail(two.req, "case-014");
    expect(interrupted.execution).toMatchObject({
      status: "interrupted",
      error: RESTART_EXECUTION_ERROR,
    });
    expect(executor.calls).toHaveLength(0); // never run, before or after the restart

    // The pending review can still be decided after the restart, and a failed case can run again.
    const d = await detail(two.req, "case-075");
    const approve = await two.req(
      "/v1/cases/case-075/decision",
      two.json({ evaluationId: d.evaluation?.id, decision: "approve" }),
    );
    expect(approve.status).toBe(200);
    expect(executor.calls).toHaveLength(1);
    expect((await two.runAndWait("case-112")).status).toBe("succeeded");
  });
});
