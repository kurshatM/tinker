// Default production wiring for the checker routes, from environment:
//   DATABASE_URL       Postgres (docker-compose locally, Neon/hosted in prod)
//   ANTHROPIC_API_KEY  enables the specialists' LLM judgments; without it every
//                      LLM step fails closed (rules stay unverified)
//   CHECKER_MODEL      defaults to claude-opus-5-5
//   FP2_DIR            folder with policy.md + corpus.jsonl (defaults to repo fp2/)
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
import type { CheckerRouteDeps } from "../routes/checker.js";
import { DrizzleEvaluationRepository, type EvaluationRepository } from "./evaluation-repo.js";

/** Connects on first use, so the server starts (and /v1/status reports) even without a DB. */
class LazyRepository implements EvaluationRepository {
  private inner: DrizzleEvaluationRepository | null = null;
  private get repo(): DrizzleEvaluationRepository {
    if (!this.inner) this.inner = new DrizzleEvaluationRepository(getDb());
    return this.inner;
  }
  insert: EvaluationRepository["insert"] = (r) => this.repo.insert(r);
  list: EvaluationRepository["list"] = (o) => this.repo.list(o);
  get: EvaluationRepository["get"] = (id) => this.repo.get(id);
  updateStatus: EvaluationRepository["updateStatus"] = (id, s) => this.repo.updateStatus(id, s);
  ping: EvaluationRepository["ping"] = () => this.repo.ping();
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
    repo: new LazyRepository(),
    llm,
    llmConfigured: !!key,
    model,
    policy: loadPolicy(),
    corpus: loadCorpus(),
  };
}
