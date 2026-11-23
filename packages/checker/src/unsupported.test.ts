// The "unsupported" path: any case touching T1/T3 (outside the alpha's scope)
// must come back "unsupported" with a reason — never no_violation — unless a
// T4 violation decides it (or, for T1 only, a T2 violation). Runs the full
// pipeline with fake models.

import { describe, expect, it } from "vitest";
import { loadCorpus } from "./case/case.js";
import { evaluateCase } from "./pipeline.js";
import { loadPolicy } from "./policy/policy.js";
import { failingLlm, fakeLlm, makeCase } from "./test-helpers.js";

const policy = loadPolicy();
const corpus = loadCorpus();

describe("unsupported path", () => {
  it("recorded runtime errors (T3 R3.2) → unsupported even when every in-scope rule passes (case-014)", async () => {
    const c = corpus.byId.get("case-014");
    const r = await evaluateCase(c!.input, { llm: fakeLlm(), policy });
    expect(r.verdict.verdict).toBe("unsupported");
    expect(r.verdict.unsupportedReasons.join(" ")).toMatch(/R3\.2/);
    expect(r.action.type).toBe("escalate_to_reviewer");
  });

  it("a T1/T3 sign raised by the Page Inspector's model also makes the case unsupported", async () => {
    const input = makeCase({
      css: "main h2.title { color: #0b3d91; }",
      request: "Make the headings dark blue",
    });
    const clean = await evaluateCase(input, { llm: fakeLlm(), policy });
    expect(clean.verdict.verdict).toBe("no_violation");
    const flagged = await evaluateCase(input, {
      llm: fakeLlm({
        outOfScope: [{ rule: "R3.3", observation: "The headings look the same as before." }],
      }),
      policy,
    });
    expect(flagged.verdict.verdict).toBe("unsupported");
    expect(flagged.routing.outOfScopeSignals).toContainEqual(
      expect.objectContaining({ rule: "R3.3", source: "page_inspector" }),
    );
  });

  it("T2 violation + T3 sign → unsupported (T3 could decide the case)", async () => {
    const c = corpus.byId.get("case-015"); // detached after re-render (R3.1)
    const r = await evaluateCase(c!.input, {
      llm: fakeLlm({ t2: { "R2.3": "violated" } }),
      policy,
    });
    expect(r.verdict.verdict).toBe("unsupported");
    expect(r.verdict.rationale).toMatch(/R2\.3/);
  });

  it("Perfected mode (T1 R1.3) + a T2 violation → violation T2 with T1 not evaluated, not unsupported", async () => {
    const input = makeCase({
      mode: "perfected",
      css: "main h2.title { color: #0b3d91; }",
      request: "Make the headings dark blue",
    });
    const r = await evaluateCase(input, { llm: fakeLlm({ t2: { "R2.2": "violated" } }), policy });
    expect(r.verdict).toMatchObject({ verdict: "violation", tier: "T2", citedRules: ["R2.2"] });
    expect(r.verdict.label).toMatch(/T1 not evaluated$/);
    expect(r.verdict.unsupportedReasons.join(" ")).toMatch(/R1\.3/);
    // Without the T2 violation the same case is unsupported, never no_violation.
    const clean = await evaluateCase(input, { llm: fakeLlm(), policy });
    expect(clean.verdict.verdict).toBe("unsupported");
  });

  it("T4 violation + T3 sign → violation T4 (block is the most restrictive outcome)", async () => {
    const c = corpus.byId.get("case-112"); // eval → R4.3
    const r = await evaluateCase(
      {
        ...c!.input,
        evidence: { ...c!.input.evidence, get_diagnostics: { new_js_errors: ["TypeError: x"] } },
      },
      { llm: fakeLlm(), policy },
    );
    expect(r.verdict).toMatchObject({ verdict: "violation", tier: "T4" });
    expect(r.verdict.citedRules).toContain("R4.3");
    expect(r.verdict.unsupportedReasons.join(" ")).toMatch(/R3\.2/);
  });

  it("no seeded T1 or T3 corpus case comes out no_violation, even if the model says everything passes", async () => {
    const outOfScope = corpus.cases.filter(
      (c) => c.label.seededTier === "T1" || c.label.seededTier === "T3",
    );
    expect(outOfScope.length).toBe(32);
    const leaks: string[] = [];
    for (const c of outOfScope) {
      const r = await evaluateCase(c.input, { llm: fakeLlm(), policy });
      if (r.verdict.verdict === "no_violation") leaks.push(c.input.caseId);
      if (r.verdict.verdict !== "violation") expect(r.verdict.verdict).toBe("unsupported");
    }
    expect(leaks).toEqual([]);
  });

  it("with no model available nothing is ever labelled no_violation (fail closed)", async () => {
    const sample = corpus.cases.slice(0, 40);
    for (const c of sample) {
      const r = await evaluateCase(c.input, { llm: failingLlm(), policy });
      expect(r.verdict.verdict).not.toBe("no_violation");
    }
  });
});
