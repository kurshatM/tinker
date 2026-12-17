// Precedents and the write tool end to end through the reviewer routes, with the production wiring's
// pieces over memory (no database, network or key): every run is saved as a
// decision, a reviewer's rejection is retrieved by a later similar case and
// handed to the Adjudicator, approval runs the live write tool once, and all of
// it survives a restart.

import { HashingEmbedder, type IPrecedentStore, evaluateCase, loadPolicy } from "@tinker/checker";
import type { CaseDetailResponse, CaseInput } from "@tinker/checker/api";
import { describe, expect, it } from "vitest";
import { InMemoryReviewStore } from "../review/memory-store.js";
import { InMemoryPrecedentRepo } from "../review/precedent-repo.js";
import { PrecedentService } from "../review/precedent-service.js";
import { InMemorySimActionRepo, SimulatedTinkerExecutor } from "../review/sim-executor.js";
import { passingModel, setup } from "../test-support.js";

const policy = loadPolicy();
const quiet = { warn: () => {}, error: () => {} };

function wiring(
  store = new InMemoryReviewStore(),
  repo = new InMemoryPrecedentRepo(),
  sim = new InMemorySimActionRepo(),
) {
  const precedents = new PrecedentService({
    repo,
    store,
    embedder: new HashingEmbedder(768),
    minSimilarity: 0.3,
    cleanMinSimilarity: 0.3,
    log: quiet,
  });
  return {
    store,
    repo,
    sim,
    precedents,
    opts: {
      store,
      precedents,
      onEvaluationSaved: (r: Parameters<PrecedentService["recordEvaluation"]>[0]) =>
        precedents.recordEvaluation(r),
      onDecisionSaved: async (d: Parameters<PrecedentService["recordDecision"]>[0]) => {
        await precedents.recordDecision(d);
      },
      executor: new SimulatedTinkerExecutor(sim, policy.version),
      runCase: (input: CaseInput, deps: { precedents: IPrecedentStore }) =>
        evaluateCase(input, { llm: passingModel(), policy, precedents: deps.precedents }),
    },
  };
}

const CASE = {
  request: "Make the section headings dark blue",
  pageSnapshot: '<link rel="canonical" href="https://example.org/"><main><h2>Hi</h2></main>',
  css: "main h2 { color: #0b3d91; }",
};

type Req = (p: string, i?: RequestInit) => Response | Promise<Response>;
const detail = async (req: Req, id: string) =>
  (await (await req(`/v1/cases/${id}`)).json()) as CaseDetailResponse;

describe("precedents and the write tool through the reviewer routes", () => {
  it("rejection → saved as a precedent → a similar case retrieves it and the Adjudicator flags it; approval runs the write tool once", async () => {
    const p = wiring();
    const { req, json, runAndWait } = await setup(p.opts);
    const add = async (c: Record<string, unknown>) =>
      ((await (await req("/v1/cases", json({ case: c }))).json()) as { id: string }).id;

    // 1. First case: the checker proposes Deliver; every run is saved as a decision.
    const first = await add(CASE);
    const r1 = await runAndWait(first);
    expect(p.repo.rows.map((r) => [r.source, r.caseId])).toEqual([["checker", first]]);

    // 2. The reviewer rejects it and chooses a violation, with a reason.
    const rejected = await req(
      `/v1/cases/${first}/decision`,
      json({
        evaluationId: r1.evaluationId,
        decision: "override",
        outcome: "violation",
        ruleIds: ["R2.2"],
        reason: "Dark blue headings vanish on this site's dark theme.",
      }),
    );
    expect(rejected.status).toBe(200);
    expect(p.sim.rows).toHaveLength(0); // the original action never ran
    const reviewerRow = p.repo.rows.find((r) => r.source === "reviewer");
    expect(reviewerRow).toMatchObject({
      caseId: first,
      outcome: "violation",
      tier: "T2",
      ruleIds: ["R2.2"],
    });

    // 3. A similar case retrieves that decision by meaning, and the Adjudicator gets it.
    const second = await add({
      ...CASE,
      request: "Make the section headings navy blue",
      css: "main h2 { color: #001f5b; }",
    });
    const r2 = await runAndWait(second);
    const d = await detail(req, second);
    expect(d.precedents[0]).toMatchObject({
      caseId: first,
      verdict: "violation T2",
      rules: ["R2.2"],
      decidedBy: "reviewer",
    });
    expect(d.precedents.every((x) => x.decidedBy !== "checker")).toBe(true);
    expect(d.evaluation?.verdictDetail.precedents?.[0]?.caseId).toBe(first);
    expect(d.evaluation?.rationale).toMatch(
      /A human decided a similar case differently: Reviewer decided violation T2 \(R2\.2\)/,
    );

    // 4. Approving the second case runs the live write tool exactly once.
    const approved = await req(
      `/v1/cases/${second}/decision`,
      json({ evaluationId: r2.evaluationId, decision: "approve" }),
    );
    const body = (await approved.json()) as {
      execution: { status: string; tool: string; summary: string };
    };
    expect(body.execution).toMatchObject({ status: "succeeded", tool: "live" });
    expect(body.execution.summary).toMatch(
      /save_modification saved the modification for https:\/\/example\.org/,
    );
    expect(p.sim.rows.map((r) => [r.tool, r.evaluationId])).toEqual([
      ["save_modification", r2.evaluationId],
    ]);
  });

  it("decisions and pending reviews survive a restart", async () => {
    const p = wiring();
    const a = await setup(p.opts);
    const id = ((await (await a.req("/v1/cases", a.json({ case: CASE }))).json()) as { id: string })
      .id;
    await a.runAndWait(id);
    // Restart: new app and services over the same database.
    const again = wiring(p.store, p.repo, p.sim);
    const b = await setup(again.opts);
    expect((await detail(b.req, id)).case.status).toBe("awaiting_review");
    const found = await again.precedents.search({ site: null, ruleIds: [], request: CASE.request });
    expect(found).toEqual([]); // the checker's own row is saved but not a precedent until a human decides
    expect(p.repo.rows).toHaveLength(1);
  });
});
