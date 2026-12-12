// Local target for testing scripts/seed-deployed.mjs before seeding the real app.
// Real app code, in-memory store, fake model: no API key, no network, no database.
// The fake Page Inspector reports R2.2 and R2.3 violated on every case, so case-108
// gets an overridable T2 proposal and case-065 can find its decision as a precedent.
//
//   cd apps/server && CHECKER_API_TOKEN=local-seed-test-0123456789abcdef0123456789 npx tsx scripts/seed-test-server.ts
//   CHECKER_API_TOKEN=<same> node scripts/seed-deployed.mjs --base=http://127.0.0.1:3918 --confirm --out=<scratch>.json
//
// If the merged code changes createApp's dependencies, the fake model's reply shape
// or the review routes, update this file to match (it is not type-checked by tsc).

import { serve } from "@hono/node-server";
import { FakeGraderLlm, loadCorpus, loadPolicy } from "@tinker/checker";
import { createApp } from "../src/index.js";
import { InMemoryReviewStore } from "../src/review/memory-store.js";
import { passingAuditorReply } from "../src/test-support.js";

const token = process.env.CHECKER_API_TOKEN;
if (!token || token.length < 32) {
  console.error("Set CHECKER_API_TOKEN (32+ characters, any value) for the local test server.");
  process.exit(2);
}
const violated = new Set(["R2.2", "R2.3"]);

const llm = new FakeGraderLlm(async (req) => {
  await new Promise((r) => setTimeout(r, 300));
  if (req.agent === "code_auditor") return passingAuditorReply();
  return {
    rules: ["R2.1", "R2.2", "R2.3", "R2.4"].map((rule) => ({
      rule,
      status: violated.has(rule) ? "violated" : "passed",
      reason: violated.has(rule) ? "Text is clipped by the new CSS." : "ok",
    })),
    out_of_scope: [],
    embedded_instructions_seen: false,
    summary: "fake",
  };
});

const app = await createApp({
  apiToken: token,
  corsOrigins: [],
  checker: {
    store: new InMemoryReviewStore(),
    llm,
    llmConfigured: true,
    model: "fake-model",
    policy: loadPolicy(),
    corpus: loadCorpus(),
  },
});
serve({ fetch: app.fetch, port: 3918, hostname: "127.0.0.1" }, () =>
  console.log("seed test server on http://127.0.0.1:3918 (fake model, in-memory store)"),
);
