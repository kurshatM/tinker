// Default production wiring for the checker routes, from environment:
//   DATABASE_URL       Postgres (docker-compose locally, Neon/hosted in prod)
//   ANTHROPIC_API_KEY  enables the specialists' LLM judgments; without it every
//                      LLM step fails closed (rules stay unverified)
//   CHECKER_MODEL      defaults to claude-opus-5-5
//   FP2_DIR            folder with policy.md + corpus.jsonl (defaults to repo fp2/)
//   CHECKER_MAX_CONCURRENT_RUNS  background runs at once (default 2)
// (CHECKER_API_TOKEN, the shared bearer token for /v1, is read in src/index.ts.)

import {
  DEFAULT_CHECKER_MODEL,
  ModelClientGraderLlm,
  RetryingGraderLlm,
  UnavailableGraderLlm,
  loadCorpus,
  loadPolicy,
} from "@tinker/checker";
import { AnthropicDirectClient } from "@tinker/core";
import { getDb } from "../db/client.js";
import { DrizzleReviewStore } from "../review/drizzle-store.js";
import type { ReviewStore } from "../review/store.js";
import type { CheckerRouteDeps } from "../routes/checker.js";

/**
 * Connects on first use, so the server starts (and /v1/status reports) even
 * without a DB. Every ReviewStore method is forwarded to the Postgres store.
 */
function lazyStore(): ReviewStore {
  let inner: DrizzleReviewStore | null = null;
  const real = () => {
    if (!inner) inner = new DrizzleReviewStore(getDb());
    return inner;
  };
  return new Proxy({} as ReviewStore, {
    get(_t, prop) {
      const store = real() as unknown as Record<PropertyKey, unknown>;
      const value = store[prop];
      return typeof value === "function" ? value.bind(store) : value;
    },
  });
}

export function defaultCheckerDeps(env: NodeJS.ProcessEnv = process.env): CheckerRouteDeps {
  const model = env.CHECKER_MODEL || DEFAULT_CHECKER_MODEL;
  const key = env.ANTHROPIC_API_KEY?.trim();
  const llm = key
    ? new RetryingGraderLlm(
        new ModelClientGraderLlm({
          client: new AnthropicDirectClient({ getApiKey: async () => key }),
          model,
        }),
      )
    : new UnavailableGraderLlm("ANTHROPIC_API_KEY is not set on the server");
  return {
    store: lazyStore(),
    llm,
    llmConfigured: !!key,
    model,
    policy: loadPolicy(),
    corpus: loadCorpus(),
    maxConcurrentRuns: Math.max(1, Number(env.CHECKER_MAX_CONCURRENT_RUNS) || 2),
  };
}
