// Builds the reviewer services from the checker deps, filling in the
// defaults (and stubs) for whatever Part 1 and Part 2 haven't supplied yet.

import { run_case } from "@tinker/checker";
import type { CheckerRouteDeps } from "../routes/checker.js";
import type { ReviewRouteDeps } from "../routes/review.js";
import { DecisionService } from "./decisions.js";
import { StubActionExecutor } from "./executor.js";
import { JobRunner, type RunCase } from "./jobs.js";
import { ReviewDecisionPrecedentStore } from "./precedents.js";

export function buildReviewServices(deps: CheckerRouteDeps): ReviewRouteDeps {
  const runCase: RunCase =
    deps.runCase ??
    (async (input, { precedents }) =>
      (await run_case(input, { llm: deps.llm, policy: deps.policy, precedents })).evaluation);
  const precedents = deps.precedents ?? new ReviewDecisionPrecedentStore(deps.store);
  const executor = deps.executor ?? new StubActionExecutor();
  return {
    store: deps.store,
    corpus: deps.corpus,
    runner: new JobRunner(
      deps.store,
      runCase,
      precedents,
      deps.maxConcurrentRuns ?? 2,
      console,
      deps.onEvaluationSaved,
    ),
    decisions: new DecisionService(deps.store, executor, deps.policy, deps.onDecisionSaved),
  };
}
