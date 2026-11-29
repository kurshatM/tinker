// The reviewer page at /: served from a temp folder shaped like the Vite build,
// next to the real /health and /v1 routes (fake model, in-memory repository).

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FakeGraderLlm, loadCorpus, loadPolicy } from "@tinker/checker";
import { afterAll, describe, expect, it } from "vitest";
import { InMemoryEvaluationRepository } from "../checker/evaluation-repo.js";
import { createApp } from "../index.js";
import { BUILD_HINT, REVIEW_PAGE_CSP, findReviewWebDir } from "./review-page.js";

const TOKEN = "test-token-0123456789abcdef0123456789abcdef";

const base = mkdtempSync(join(tmpdir(), "review-page-"));
const dir = join(base, "review-web");
mkdirSync(join(dir, "assets"), { recursive: true });
writeFileSync(join(dir, "index.html"), "<!doctype html><title>Reviewer</title>");
writeFileSync(join(dir, "assets", "index-abc123.js"), "console.log(1)");
writeFileSync(join(base, "secret.txt"), "outside the page folder");
afterAll(() => rmSync(base, { recursive: true, force: true }));

function app(reviewWebDir: string | null) {
  return createApp({
    apiToken: TOKEN,
    corsOrigins: [],
    reviewWebDir,
    checker: {
      repo: new InMemoryEvaluationRepository(),
      llm: new FakeGraderLlm(() => ({})),
      llmConfigured: false,
      model: "fake-model",
      policy: loadPolicy(),
      corpus: loadCorpus(),
    },
  });
}

describe("reviewer page at /", () => {
  it("serves index.html with a locked-down CSP and no caching", async () => {
    const res = await (await app(dir)).request("/");
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toMatch(/^text\/html/);
    expect(await res.text()).toContain("<title>Reviewer</title>");
    expect(res.headers.get("Content-Security-Policy")).toBe(REVIEW_PAGE_CSP);
    expect(REVIEW_PAGE_CSP).toContain("script-src 'self'");
    expect(REVIEW_PAGE_CSP).toContain("connect-src 'self'");
    expect(REVIEW_PAGE_CSP).toContain("frame-ancestors 'none'");
    expect(res.headers.get("Cache-Control")).toBe("no-cache");
    expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
  });

  it("serves hashed assets with long-lived caching", async () => {
    const res = await (await app(dir)).request("/assets/index-abc123.js");
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toMatch(/javascript/);
    expect(res.headers.get("Cache-Control")).toBe("public, max-age=31536000, immutable");
    expect(res.headers.get("Content-Security-Policy")).toBeNull();
  });

  it("never shadows /health or /v1, and /v1 still needs the token", async () => {
    const a = await app(dir);
    const health = await a.request("/health");
    expect(await health.json()).toEqual({ ok: true, service: "@tinker/server" });
    const noToken = await a.request("/v1/status");
    expect(noToken.status).toBe(401);
    expect(noToken.headers.get("Content-Type")).toMatch(/json/);
    const withToken = await a.request("/v1/status", {
      headers: { Authorization: `Bearer ${TOKEN}` },
    });
    expect(withToken.status).toBe(200);
    expect(withToken.headers.get("Content-Type")).toMatch(/json/);
  });

  it("404s unknown files and refuses paths outside the page folder", async () => {
    const a = await app(dir);
    expect((await a.request("/nope.js")).status).toBe(404);
    for (const path of ["/../secret.txt", "/%2e%2e/secret.txt", "/..%2fsecret.txt"]) {
      const res = await a.request(path);
      expect(res.status, path).toBe(404);
      expect(await res.text(), path).not.toContain("outside the page folder");
    }
  });

  it("without a build, / says how to build it and /v1 keeps working", async () => {
    const a = await app(null);
    const res = await a.request("/");
    expect(res.status).toBe(404);
    expect(await res.text()).toContain(BUILD_HINT);
    const v1 = await a.request("/v1/status", { headers: { Authorization: `Bearer ${TOKEN}` } });
    expect(v1.status).toBe(200);
  });

  it("findReviewWebDir prefers REVIEW_WEB_DIR", () => {
    expect(findReviewWebDir({ REVIEW_WEB_DIR: dir })).toBe(dir);
  });
});
