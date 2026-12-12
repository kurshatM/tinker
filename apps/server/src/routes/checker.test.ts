// Route tests for the FP3 Tinker Checker routes that FP4 kept (status,
// policy, corpus list, evaluations), plus auth and CORS, with an in-memory
// store and a fake model (no network, no database, no API key). The FP4
// reviewer routes are tested in review.test.ts.

import type { ListEvaluationsResponse, StatusResponse } from "@tinker/checker/api";
import { describe, expect, it } from "vitest";
import { TOKEN, setup as setupApp } from "../test-support.js";

const setup = (apiToken: string | null = TOKEN) => setupApp({ apiToken });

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

  it("GET /v1/evaluations lists newest first with request + action label; GET /:id returns the record", async () => {
    const { req, runAndWait } = await setup();
    await runAndWait("case-075");
    const second = await runAndWait("case-014");
    const list = (await (await req("/v1/evaluations?limit=10")).json()) as ListEvaluationsResponse;
    expect(list.total).toBe(2);
    expect(list.items[0]).toMatchObject({
      id: second.evaluationId,
      caseId: "case-014",
      verdict: "unsupported",
      actionType: "escalate_to_reviewer",
    });
    const one = await req(`/v1/evaluations/${second.evaluationId}`);
    expect(one.status).toBe(200);
    expect((await req("/v1/evaluations/00000000-0000-4000-8000-999999999999")).status).toBe(404);
    expect((await req("/v1/evaluations?limit=0")).status).toBe(400);
  });

  it("the removed FP3 routes are gone: POST /v1/evaluate and PATCH .../status", async () => {
    const { req, json } = await setup();
    expect((await req("/v1/evaluate", json({ caseId: "case-112" }))).status).toBe(404);
    expect(
      (
        await req("/v1/evaluations/00000000-0000-4000-8000-000000000001/status", {
          ...json({ status: "approved" }),
          method: "PATCH",
        })
      ).status,
    ).toBe(404);
  });

  it("GET /v1/cases and /v1/cases/:id serve the corpus, with labels kept separate", async () => {
    const { req } = await setup();
    const list = (await (await req("/v1/cases")).json()) as { total: number };
    expect(list.total).toBe(120);
    const one = (await (await req("/v1/cases/case-061")).json()) as {
      case: { input: unknown };
      label: { seededTier: string };
    };
    expect(one.label.seededTier).toBe("T4");
    expect(JSON.stringify(one.case.input)).not.toMatch(/seeded/);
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
      ["GET", "/v1/evaluations"],
      ["GET", "/v1/evaluations/00000000-0000-4000-8000-999999999999"],
      ["GET", "/v1/queue"],
      ["POST", "/v1/cases"],
      ["GET", "/v1/cases/case-061"],
      ["POST", "/v1/cases/case-061/run"],
      ["GET", "/v1/jobs/00000000-0000-4000-8000-999999999999"],
      ["POST", "/v1/cases/case-061/decision"],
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
    const preflight = await app.request("/v1/cases/case-061/run", {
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
