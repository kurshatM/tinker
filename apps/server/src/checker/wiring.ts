// Default production wiring for the checker routes, from environment:
//   DATABASE_URL       Postgres (docker-compose locally, Neon/hosted in prod)
//   ANTHROPIC_API_KEY  enables the specialists' LLM judgments; without it every
//                      LLM step fails closed (rules stay unverified)
//   CHECKER_MODEL      defaults to claude-opus-5-5
//   FP2_DIR            folder with policy.md + corpus.jsonl (defaults to repo fp2/)
//   CHECKER_MAX_CONCURRENT_RUNS  background runs at once (default 2)
//   GEMINI_API_KEY     embeds precedents for search by meaning; without
//                      it decisions are still saved, and precedent search fails
//                      safe (each case is decided without precedents)
//   GEMINI_EMBEDDING_MODEL       defaults to gemini-embedding-2 (768 dimensions)
//   PRECEDENT_MIN_SIMILARITY     cosine floor for a past decision sharing a rule in question (default 0.65)
// (CHECKER_API_TOKEN, the shared bearer token for /v1, is read in src/index.ts.)

import {
  DEFAULT_CHECKER_MODEL,
  ModelClientGraderLlm,
  RetryingGraderLlm,
  STARTING_PRECEDENTS,
  UnavailableGraderLlm,
  embedderFromEnv,
  loadCorpus,
  loadPolicy,
} from "@tinker/checker";
import { AnthropicDirectClient } from "@tinker/core";
import { getDb } from "../db/client.js";
import { DrizzleReviewStore } from "../review/drizzle-store.js";
import { DrizzlePrecedentRepo } from "../review/precedent-repo.js";
import { PrecedentService } from "../review/precedent-service.js";
import { DrizzleSimActionRepo, SimulatedTinkerExecutor } from "../review/sim-executor.js";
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
  const store = lazyStore();
  const policy = loadPolicy();
  const minSimilarity = Number(env.PRECEDENT_MIN_SIMILARITY);
  const precedents = new PrecedentService({
    repo: new DrizzlePrecedentRepo(() => getDb()),
    store,
    embedder: embedderFromEnv(env),
    seeds: STARTING_PRECEDENTS,
    ...(minSimilarity > 0 && minSimilarity < 1 ? { minSimilarity } : {}),
  });
  // Seeds the starting precedents and embeds rows saved without a vector.
  // Never throws; a database that isn't up yet is retried on first search.
  void precedents.init();
  return {
    store,
    llm,
    llmConfigured: !!key,
    model,
    policy,
    corpus: loadCorpus(),
    maxConcurrentRuns: Math.max(1, Number(env.CHECKER_MAX_CONCURRENT_RUNS) || 2),
    precedents,
    onEvaluationSaved: (record) => precedents.recordEvaluation(record),
    onDecisionSaved: async (decision) => {
      await precedents.recordDecision(decision);
    },
    executor: new SimulatedTinkerExecutor(new DrizzleSimActionRepo(() => getDb()), policy.version),
  };
}
