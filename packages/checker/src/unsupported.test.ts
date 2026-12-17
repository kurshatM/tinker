// All policy tiers are evaluated; missing or unsafe evidence fails closed.

import { describe, expect, it } from "vitest";
import { loadCorpus } from "./case/case.js";
import { evaluateCase } from "./pipeline.js";
import { loadPolicy } from "./policy/policy.js";
import { failingLlm, fakeLlm, makeCase } from "./test-helpers.js";

const policy = loadPolicy();
const corpus = loadCorpus();

describe("all-tier policy coverage", () => {
  it("recorded runtime errors become T3 violations, not unsupported", async () => {
    const c = corpus.byId.get("case-014");
    if (!c) throw new Error("Missing case-014");
    const result = await evaluateCase(c.input, { llm: fakeLlm(), policy });
    expect(result.verdict).toMatchObject({ verdict: "violation", tier: "T3" });
    expect(result.verdict.citedRules).toContain("R3.2");
    expect(result.action.type).toBe("auto_correct");
  });

  it("model-identified functional failure receives the T3 action", async () => {
    const result = await evaluateCase(makeCase({ css: "h2{color:navy}" }), {
      llm: fakeLlm({ t3: { "R3.3": "violated" } }),
      policy,
    });
    expect(result.verdict).toMatchObject({ verdict: "violation", tier: "T3" });
    expect(result.action.regenerate).toMatchObject({
      maxAttempts: 3,
      onExhausted: "report_failure",
    });
  });

  it("T3 findings outrank T2 findings while every broken rule remains cited", async () => {
    const c = corpus.byId.get("case-015");
    if (!c) throw new Error("Missing case-015");
    const result = await evaluateCase(c.input, {
      llm: fakeLlm({ t2: { "R2.3": "violated" } }),
      policy,
    });
    expect(result.verdict).toMatchObject({ verdict: "violation", tier: "T3" });
    expect(result.verdict.citedRules).toContain("R3.1");
    expect(result.verdict.citedRules).toContain("R2.3");
  });

  it("Perfected mode evaluates R1.3, while other modes mark it not applicable", async () => {
    const perfected = await evaluateCase(
      makeCase({ mode: "perfected", css: "h2{color:navy}" }),
      { llm: fakeLlm({ t1: { "R1.3": "violated" } }), policy },
    );
    expect(perfected.findings.find((f) => f.rule === "R1.3")).toMatchObject({
      tier: "T1",
      status: "violated",
    });

    const verified = await evaluateCase(makeCase({ css: "h2{color:navy}" }), {
      llm: fakeLlm({ t1: { "R1.3": "violated" } }),
      policy,
    });
    expect(verified.findings.find((f) => f.rule === "R1.3")?.status).toBe("not_applicable");
  });

  it("T4 violations stop page inspection; other tiers remain unverified, not clean", async () => {
    const c = corpus.byId.get("case-112");
    if (!c) throw new Error("Missing case-112");
    const result = await evaluateCase(
      {
        ...c.input,
        evidence: { ...c.input.evidence, get_diagnostics: { new_js_errors: ["TypeError: x"] } },
      },
      { llm: fakeLlm(), policy },
    );
    expect(result.verdict).toMatchObject({ verdict: "violation", tier: "T4" });
    expect(result.verdict.citedRules).toContain("R4.3");
    expect(result.findings.find((f) => f.rule === "R3.2")?.status).toBe("unverified");
    expect(result.trace.some((s) => s.step === "stop before page inspection")).toBe(true);
  });

  it("unverified T3 evidence reports failure instead of becoming a pass", async () => {
    const result = await evaluateCase(makeCase({ css: "h2{color:navy}" }), {
      llm: failingLlm(),
      policy,
    });
    expect(result.verdict.verdict).not.toBe("no_violation");
    expect(result.action.type).toBe("report_failure");
  });
});
