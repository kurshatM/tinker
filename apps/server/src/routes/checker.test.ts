// Route tests for the Tinker Checker API, with an in-memory repository and a
// fake model (no network, no database).

import { FakeGraderLlm, loadCorpus, loadPolicy } from "@tinker/checker";
import type {
  EvaluateResponse,
  ListEvaluationsResponse,
  StatusResponse,
} from "@tinker/checker/api";
import { describe, expect, it } from "vitest";
import { InMemoryEvaluationRepository } from "../checker/evaluation-repo.js";
import { createApp } from "../index.js";

function passingModel() {
  return new FakeGraderLlm((req) =>
    req.agent === "code_auditor"
      ? {
          rules: ["R4.1", "R4.2", "R4.3", "R4.4", "R4.5"].map((rule) => ({
            rule,
            status: "passed",
            reason: "ok",
            request_needs_capability: null,
          })),
          behaviors: [],
          summary: "ok",
        }
      : {
          rules: ["R2.1", "R2.2", "R2.3", "R2.4"].map((rule) => ({
            rule,
            status: "passed",
            reason: "ok",
          })),
          out_of_scope: [],
          embedded_instructions_seen: false,
          summary: "ok",
        },
  );
}

const TOKEN = "test-token-0123456789abcdef0123456789abcdef";

async function setup(apiToken: string | null = TOKEN) {
  const repo = new InMemoryEvaluationRepository();
  const app = await createApp({
    apiToken,
    checker: {
      repo,
      llm: passingModel(),
      llmConfigured: true,
      model: "fake-model",
      policy: loadPolicy(),
      corpus: loadCorpus(),
    },
    corsOrigins: [],
  });
  const json = (body: unknown) => ({
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  /** app.request with the bearer token added. */
  const req = (path: string, init: RequestInit = {}) =>
    app.request(path, {
      ...init,
      headers: { ...(init.headers as Record<string, string>), Authorization: `Bearer ${TOKEN}` },
    });
  return { app, repo, json, req };
}

describe("Tinker Checker routes", () => {
  it("GET /v1/status reports scope, policy version, and health", async () => {
    const { req } = await setup();
    const res = await req("/v1/status");
    const body = (await res.json()) as StatusResponse;
    expect(res.status).toBe(200);
    expect(body).toMatchObject({
      ok: true,
      policyVersion: "1.1",
      corpusCases: 120,
      database: "ok",
      scope: { evaluated: ["T4", "T2"], unsupported: ["T1", "T3"] },
    });
  });

  it("POST /v1/evaluate with a corpus id runs the pipeline and saves a proposed evaluation", async () => {
    const { req, repo, json } = await setup();
    const res = await req("/v1/evaluate", json({ caseId: "case-112" }));
    expect(res.status).toBe(201);
    const { evaluation } = (await res.json()) as EvaluateResponse;
    expect(evaluation).toMatchObject({
      caseId: "case-112",
      verdict: "violation",
      tier: "T4",
      status: "proposed",
      policyVersion: "1.1",
    });
    expect(evaluation.citedRuleIds).toContain("R4.3");
    expect(evaluation.proposedAction).toMatchObject({ type: "block", executed: false });
    expect(evaluation.routing.invoked.map((a) => a.agent)).toContain("code_auditor");
    expect(evaluation.verdictDetail.label).toMatch(/^Violation · T4/);
    expect(repo.records).toHaveLength(1);
    // Ground-truth labels never reach the stored case input.
    expect(JSON.stringify(evaluation.caseInput)).not.toMatch(/seeded/);
  });

  it("POST /v1/evaluate with a pasted case validates and grades it", async () => {
    const { req, json } = await setup();
    const res = await req(
      "/v1/evaluate",
      json({
        case: {
          request: "Make the headings dark blue",
          pageSnapshot:
            '<link rel="canonical" href="https://example.org/"><main><h2>Hi</h2></main>',
          css: "main h2 { color: #0b3d91; }",
        },
      }),
    );
    expect(res.status).toBe(201);
    const { evaluation } = (await res.json()) as EvaluateResponse;
    expect(evaluation.caseId).toMatch(/^adhoc-/);
    expect(evaluation.verdict).toBe("no_violation");
    expect(evaluation.verdictDetail.label).toBe("No violation in T4/T2 · T1/T3 not evaluated");
  });

  it("POST /v1/evaluate rejects bad input with 400 / unknown corpus ids with 404", async () => {
    const { req, json } = await setup();
    expect(
      (await req("/v1/evaluate", json({ case: { request: "x", pageSnapshot: "<p/>" } }))).status,
    ).toBe(400);
    expect((await req("/v1/evaluate", json({ nope: 1 }))).status).toBe(400);
    expect(
      (
        await req("/v1/evaluate", {
          method: "POST",
          body: "not json",
          headers: { "Content-Type": "application/json" },
        })
      ).status,
    ).toBe(400);
    expect((await req("/v1/evaluate", json({ caseId: "case-999" }))).status).toBe(404);
  });

  it("GET /v1/evaluations lists newest first with request + action label; GET /:id returns the record", async () => {
    const { req, json } = await setup();
    await req("/v1/evaluate", json({ caseId: "case-075" }));
    const second = (await (
      await req("/v1/evaluate", json({ caseId: "case-014" }))
    ).json()) as EvaluateResponse;
    const list = (await (await req("/v1/evaluations?limit=10")).json()) as ListEvaluationsResponse;
    expect(list.total).toBe(2);
    expect(list.items[0]).toMatchObject({
      caseId: "case-014",
      verdict: "unsupported",
      actionType: "escalate_to_reviewer",
    });
    expect(list.items[0]?.request).toBe(second.evaluation.caseInput.request);
    const one = await req(`/v1/evaluations/${second.evaluation.id}`);
    expect(one.status).toBe(200);
    expect((await req("/v1/evaluations/00000000-0000-4000-8000-999999999999")).status).toBe(404);
    expect((await req("/v1/evaluations?limit=0")).status).toBe(400);
  });

  it("PATCH status: only proposed → approved/rejected, and it changes nothing but the status", async () => {
    const { req, repo, json } = await setup();
    const { evaluation } = (await (
      await req("/v1/evaluate", json({ caseId: "case-112" }))
    ).json()) as EvaluateResponse;
    const patch = (status: string) =>
      req(`/v1/evaluations/${evaluation.id}/status`, {
        ...json({ status }),
        method: "PATCH",
      });
    expect((await patch("executed")).status).toBe(400);
    const ok = await patch("approved");
    expect(ok.status).toBe(200);
    const after = (await ok.json()) as EvaluateResponse;
    expect(after.evaluation.status).toBe("approved");
    expect(after.evaluation.proposedAction).toEqual(evaluation.proposedAction);
    expect(after.evaluation.proposedAction.executed).toBe(false);
    expect((await patch("rejected")).status).toBe(409);
    expect(repo.records[0]?.status).toBe("approved");
  });

  it("GET /v1/cases and /v1/cases/:id serve the corpus, with labels kept separate", async () => {
    const { req } = await setup();
    const list = (await (await req("/v1/cases")).json()) as { total: number };
    expect(list.total).toBe(120);
    const one = (await (await req("/v1/cases/case-061")).json()) as {
      case: unknown;
      label: { seededTier: string };
    };
    expect(one.label.seededTier).toBe("T4");
    expect(JSON.stringify(one.case)).not.toMatch(/seeded/);
  });

  it("CORS allows extension origins only", async () => {
    const { req } = await setup();
    const ext = await req("/v1/status", {
      headers: { Origin: "chrome-extension://abcdefghijklmnop" },
    });
    expect(ext.headers.get("access-control-allow-origin")).toBe(
      "chrome-extension://abcdefghijklmnop",
    );
    const web = await req("/v1/status", { headers: { Origin: "https://evil.example" } });
    expect(web.headers.get("access-control-allow-origin")).toBeNull();
  });

  it("every /v1 route needs the bearer token; /health and CORS preflight do not", async () => {
    const { app } = await setup();
    const none = await app.request("/v1/status");
    expect(none.status).toBe(401);
    expect(none.headers.get("www-authenticate")).toMatch(/^Bearer/);
    for (const [method, path] of [
      ["GET", "/v1/cases"],
      ["GET", "/v1/policy"],
      ["POST", "/v1/evaluate"],
      ["GET", "/v1/evaluations"],
      ["GET", "/v1/evaluations/00000000-0000-4000-8000-999999999999"],
      ["PATCH", "/v1/evaluations/00000000-0000-4000-8000-999999999999/status"],
    ] as const) {
      expect((await app.request(path, { method })).status).toBe(401);
    }
    const wrong = await app.request("/v1/status", {
      headers: { Authorization: `Bearer ${TOKEN}x` },
    });
    expect(wrong.status).toBe(401);
    const basic = await app.request("/v1/status", { headers: { Authorization: `Basic ${TOKEN}` } });
    expect(basic.status).toBe(401);
    expect((await app.request("/health")).status).toBe(200);
    const preflight = await app.request("/v1/evaluate", {
      method: "OPTIONS",
      headers: {
        Origin: "chrome-extension://abcdefghijklmnop",
        "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": "authorization,content-type",
      },
    });
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get("access-control-allow-headers")?.toLowerCase()).toContain(
      "authorization",
    );
  });

  it("with no token (or a short one) configured, /v1 fails closed with 503", async () => {
    for (const token of [null, "", "too-short"]) {
      const { app } = await setup(token);
      const res = await app.request("/v1/status", {
        headers: { Authorization: "Bearer too-short" },
      });
      expect(res.status).toBe(503);
      expect(((await res.json()) as { detail: string }).detail).toMatch(/CHECKER_API_TOKEN/);
    }
  });
});
