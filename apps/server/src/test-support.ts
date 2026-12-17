// Test helpers for the server's route tests: a fake model that passes every
// rule it's asked about, an in-memory store, and an app wired with both.
// No network, no database, no API key.

import { FakeGraderLlm, loadCorpus, loadPolicy } from "@tinker/checker";
import { type AppDeps, createApp } from "./index.js";
import type { IActionExecutor } from "./review/executor.js";
import type { RunCase } from "./review/jobs.js";
import { InMemoryReviewStore } from "./review/memory-store.js";
import type { CheckerRouteDeps } from "./routes/checker.js";
import type { ReviewRouteDeps } from "./routes/review.js";

export const TOKEN = "test-token-0123456789abcdef0123456789abcdef";

/** Code Auditor reply that passes R4.1–R4.5. */
export const passingAuditorReply = () => ({
  rules: ["R4.1", "R4.2", "R4.3", "R4.4", "R4.5"].map((rule) => ({
    rule,
    status: "passed",
    reason: "ok",
    request_needs_capability: null,
  })),
  behaviors: [],
  summary: "ok",
});

/** Page Inspector reply that passes R1.1–R3.3, except the rules given in `unverified`. */
export const inspectorReply = (unverified: string[] = []) => ({
  rules: [
    "R1.1",
    "R1.2",
    "R1.3",
    "R2.1",
    "R2.2",
    "R2.3",
    "R2.4",
    "R3.1",
    "R3.2",
    "R3.3",
  ].map((rule) => ({
    rule,
    status: unverified.includes(rule) ? "unverified" : "passed",
    reason: unverified.includes(rule) ? "The capture doesn't settle it." : "ok",
  })),
  embedded_instructions_seen: false,
  summary: "ok",
});

export function passingModel(unverified: string[] = []) {
  return new FakeGraderLlm((req) =>
    req.agent === "code_auditor" ? passingAuditorReply() : inspectorReply(unverified),
  );
}

export interface SetupOptions {
  apiToken?: string | null;
  store?: InMemoryReviewStore;
  executor?: IActionExecutor;
  runCase?: RunCase;
  /** Part 2 wiring: precedent store and decision hooks. */
  precedents?: CheckerRouteDeps["precedents"];
  onDecisionSaved?: CheckerRouteDeps["onDecisionSaved"];
  onEvaluationSaved?: CheckerRouteDeps["onEvaluationSaved"];
  reviewWebDir?: AppDeps["reviewWebDir"];
}

export async function setup(opts: SetupOptions = {}) {
  const store = opts.store ?? new InMemoryReviewStore();
  let services: ReviewRouteDeps | null = null;
  const app = await createApp({
    apiToken: opts.apiToken !== undefined ? opts.apiToken : TOKEN,
    checker: {
      store,
      llm: passingModel(),
      llmConfigured: true,
      model: "fake-model",
      policy: loadPolicy(),
      corpus: loadCorpus(),
      ...(opts.executor ? { executor: opts.executor } : {}),
      ...(opts.runCase ? { runCase: opts.runCase } : {}),
      ...(opts.precedents ? { precedents: opts.precedents } : {}),
      ...(opts.onDecisionSaved ? { onDecisionSaved: opts.onDecisionSaved } : {}),
      ...(opts.onEvaluationSaved ? { onEvaluationSaved: opts.onEvaluationSaved } : {}),
    },
    corsOrigins: [],
    reviewWebDir: opts.reviewWebDir ?? null,
    onReviewServices: (s) => {
      services = s;
    },
  });
  /** JSON POST body. */
  const json = (body: unknown): RequestInit => ({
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
  /** Wait for every background run to finish. */
  const idle = async () => {
    await (services as ReviewRouteDeps | null)?.runner.idle();
  };
  /** Start a run and wait for it; returns the finished job. */
  const runAndWait = async (caseId: string) => {
    const res = await req(`/v1/cases/${caseId}/run`, { method: "POST" });
    if (res.status !== 202) throw new Error(`run ${caseId}: ${res.status} ${await res.text()}`);
    const { jobId } = (await res.json()) as { jobId: string };
    await idle();
    return (await (await req(`/v1/jobs/${jobId}`)).json()) as {
      id: string;
      status: string;
      evaluationId: string | null;
      error: string | null;
    };
  };
  return { app, store, json, req, idle, runAndWait };
}
