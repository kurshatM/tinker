// Shared test fixtures: fake LLM responders and quick case builders.

import { FakeGraderLlm } from "./adapters/llm.js";
import type { CaseInput } from "./api.js";
import type { LlmJsonRequest } from "./ports/IGraderLlm.js";

type Status = "violated" | "passed" | "unverified" | "not_applicable";

export interface FakeVerdicts {
  t4?: Partial<Record<"R4.1" | "R4.2" | "R4.3" | "R4.4" | "R4.5", Status>>;
  t3?: Partial<Record<"R3.1" | "R3.2" | "R3.3", Status>>;
  t2?: Partial<Record<"R2.1" | "R2.2" | "R2.3" | "R2.4", Status>>;
  t1?: Partial<Record<"R1.1" | "R1.2" | "R1.3", Status>>;
  needs?: boolean;
}

/** A model that answers every rule (default "passed") and flags nothing out of scope. */
export function fakeLlm(v: FakeVerdicts = {}): FakeGraderLlm {
  return new FakeGraderLlm((req: LlmJsonRequest<unknown>) => {
    if (req.agent === "code_auditor") {
      return {
        rules: (["R4.1", "R4.2", "R4.3", "R4.4", "R4.5"] as const).map((rule) => ({
          rule,
          status: v.t4?.[rule] ?? "passed",
          reason: `fake ${rule}`,
          request_needs_capability: v.needs ?? null,
        })),
        behaviors: [],
        summary: "fake auditor",
      };
    }
    return {
      rules: (
        [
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
        ] as const
      ).map((rule) => {
        const status = rule.startsWith("R1.")
          ? v.t1?.[rule as "R1.1" | "R1.2" | "R1.3"]
          : rule.startsWith("R2.")
            ? v.t2?.[rule as "R2.1" | "R2.2" | "R2.3" | "R2.4"]
            : v.t3?.[rule as "R3.1" | "R3.2" | "R3.3"];
        return { rule, status: status ?? "passed", reason: `fake ${rule}` };
      }),
      embedded_instructions_seen: false,
      summary: "fake inspector",
    };
  });
}

export function failingLlm(
  error = "Rate limited. Please wait a moment and try again.",
): FakeGraderLlm {
  return new FakeGraderLlm(() => {
    throw new Error(error);
  });
}

export function makeCase(overrides: Partial<CaseInput> = {}): CaseInput {
  return {
    caseId: "test-case",
    request: "Make the headings dark blue",
    mode: "verified",
    pageSnapshot:
      '<link rel="canonical" href="https://example.org/article"><header><a href="/">Home</a><button class="menu">Menu</button></header><main><h2 class="title">Hello</h2><p>Body text</p></main>',
    css: "",
    js: "",
    ...overrides,
  };
}
