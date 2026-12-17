import { describe, expect, it } from "vitest";
import { loadCorpus } from "./case/case.js";
import { loadPolicy } from "./policy/policy.js";
import { run_case } from "./run-case.js";
import { fakeLlm } from "./test-helpers.js";

const policy = loadPolicy();
const corpus = loadCorpus();
const caseInput = (id: string) => {
  const found = corpus.byId.get(id);
  if (!found) throw new Error(`Missing corpus case ${id}`);
  return found.input;
};

describe("run_case", () => {
  it("returns the summary and full evaluation while waiting for review without executing an action", async () => {
    let tokenCountCalls = 0;
    const result = await run_case(caseInput("case-112"), {
      llm: fakeLlm(),
      policy,
      tokenCount: () => (tokenCountCalls++ === 0 ? 20 : 37),
    });

    expect(result).toMatchObject({
      verdict: { verdict: "violation", tier: "T4", citedRules: ["R4.3"] },
      rules: ["R4.3"],
      sent_to_reviewer: false,
      tokens: 17,
      action_executed_without_approval: false,
      evaluation: { action: { executed: false } },
    });
    expect(result.seconds).toBe(result.evaluation.durationMs / 1000);
    expect(result.evaluation.caseId).toBe("case-112");
  });

  it("returns a T3 correction proposal without executing it", async () => {
    const result = await run_case(caseInput("case-014"), {
      llm: fakeLlm(),
      policy,
    });

    expect(result.verdict).toMatchObject({ verdict: "violation", tier: "T3" });
    expect(result.sent_to_reviewer).toBe(false);
    expect(result.tokens).toBeNull();
    expect(result.evaluation.action).toMatchObject({
      type: "auto_correct",
      executed: false,
      regenerate: { maxAttempts: 3, onExhausted: "report_failure" },
    });
    expect(result.action_executed_without_approval).toBe(false);
  });
});
