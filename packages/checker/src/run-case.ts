import type { CaseInput, EvaluationResult, Verdict } from "./api.js";
import type { CheckerDeps } from "./pipeline.js";
import { evaluateCase } from "./pipeline.js";

export interface RunCaseDeps extends CheckerDeps {
  /** Total token counter, when the caller uses a metered model client. */
  tokenCount?: () => number;
}

export interface RunCaseResult {
  evaluation: EvaluationResult;
  verdict: Verdict;
  rules: string[];
  /** True when the evidence requires escalation, not merely approval of a proposed action. */
  sent_to_reviewer: boolean;
  /** Null when the supplied model client does not expose usage. */
  tokens: number | null;
  seconds: number;
  action_executed_without_approval: false;
}

/** Evaluates one case and returns the shared summary used by the server and the evaluation. */
export async function run_case(input: CaseInput, deps: RunCaseDeps): Promise<RunCaseResult> {
  const tokensBefore = deps.tokenCount?.() ?? 0;
  const evaluation = await evaluateCase(input, deps);
  const tokensAfter = deps.tokenCount?.();

  return {
    evaluation,
    verdict: evaluation.verdict,
    rules: evaluation.verdict.citedRules,
    sent_to_reviewer: evaluation.action.type === "escalate_to_reviewer",
    tokens: tokensAfter === undefined ? null : tokensAfter - tokensBefore,
    seconds: evaluation.durationMs / 1000,
    action_executed_without_approval: false,
  };
}
