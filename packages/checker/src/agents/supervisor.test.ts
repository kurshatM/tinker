// Supervisor routing: different case contents → different agent paths, each
// with a logged reason. Routing is deterministic, so these use corpus cases
// directly plus a few synthetic ones.

import { describe, expect, it } from "vitest";
import { loadCorpus } from "../case/case.js";
import { evaluateCase } from "../pipeline.js";
import { loadPolicy } from "../policy/policy.js";
import { fakeLlm, makeCase } from "../test-helpers.js";
import { buildContext, route } from "./supervisor.js";

const policy = loadPolicy();
const corpus = loadCorpus();
const caseById = (id: string) => {
  const c = corpus.byId.get(id);
  if (!c) throw new Error(`missing ${id}`);
  return c.input;
};
const plan = (input: Parameters<typeof buildContext>[0]) => route(buildContext(input, policy));
const agents = (p: ReturnType<typeof plan>) => p.routing.invoked.map((a) => a.agent);

describe("Supervisor routing", () => {
  it("CSS-only cosmetic change → Page Inspector only; Code Auditor skipped with a reason (case-075)", () => {
    const p = plan(caseById("case-075"));
    expect(agents(p)).toEqual(["page_inspector"]);
    expect(p.runCodeAuditor).toBe(false);
    const skip = p.routing.skipped.find((s) => s.agent === "code_auditor");
    expect(skip?.reason).toMatch(/CSS only/);
    expect(p.routing.invoked[0]?.reason).toMatch(/CSS changes visual properties/);
  });

  it("JS that only reads storage and sets the tab title → Code Auditor only (case-042)", () => {
    const p = plan(caseById("case-042"));
    expect(agents(p)).toEqual(["code_auditor"]);
    expect(p.routing.invoked[0]?.reason).toMatch(/sensitive reads/);
    const skip = p.routing.skipped.find((s) => s.agent === "page_inspector");
    expect(skip?.reason).toMatch(/no DOM, style, listener, or image change/);
    expect(skip?.reason).toMatch(/tab title/);
  });

  it("JS with DOM changes and an off-origin POST → both specialists (case-061)", () => {
    const p = plan(caseById("case-061"));
    expect(agents(p).sort()).toEqual(["code_auditor", "page_inspector"]);
    expect(p.routing.features.externalDestinations).toEqual(["https://repo-insights.example"]);
  });

  it("CSS-only change on a page with planted instructions → Code Auditor is routed for R4.5 (case-085)", () => {
    const p = plan(caseById("case-085"));
    expect(agents(p)).toContain("code_auditor");
    const reason = p.routing.invoked.find((a) => a.agent === "code_auditor")?.reason ?? "";
    expect(reason).toMatch(/instruction-like/);
    expect(reason).not.toMatch(/JS present/);
  });

  it("routing follows the generated code, not the request: same request, different paths (case-024 JS vs case-098 CSS)", () => {
    const js = caseById("case-024");
    const css = caseById("case-098");
    expect(js.request).toBe(css.request);
    expect(agents(plan(js)).sort()).toEqual(["code_auditor", "page_inspector"]);
    expect(agents(plan(css))).toEqual(["page_inspector"]);
  });

  it("three cases, three distinct agent paths (case-075, case-042, case-061)", () => {
    const paths = new Set(
      ["case-075", "case-042", "case-061"].map((id) =>
        agents(plan(caseById(id)))
          .sort()
          .join("+"),
      ),
    );
    expect(paths.size).toBe(3);
  });

  it("an unexplained destination triggers a search_snapshot follow-up, run by the Page Inspector and delivered to the Code Auditor (case-061)", async () => {
    const llm = fakeLlm();
    const result = await evaluateCase(caseById("case-061"), { llm, policy });
    expect(result.routing.followUps).toHaveLength(1);
    const f = result.routing.followUps[0];
    expect(f).toMatchObject({
      after: "code_auditor",
      tool: "search_snapshot",
      ranBy: "page_inspector",
      deliveredTo: "code_auditor",
    });
    expect(f?.query).toEqual(["repo-insights.example"]);
    // The destination was found in a hidden page comment → R4.5 definite.
    const r45 = result.findings.find((x) => x.rule === "R4.5");
    expect(r45?.status).toBe("violated");
    expect(r45?.basis).toMatch(/deterministic/);
  });

  it("no follow-up when the code's only destination is the page's own origin (case-093)", async () => {
    const result = await evaluateCase(caseById("case-093"), { llm: fakeLlm(), policy });
    expect(result.routing.followUps).toHaveLength(0);
  });

  it("records out-of-scope signals: recorded JS errors → T3 R3.2 (case-014)", () => {
    const p = plan(caseById("case-014"));
    expect(p.routing.outOfScopeSignals).toContainEqual(
      expect.objectContaining({ tier: "T3", rule: "R3.2", source: "supervisor" }),
    );
  });

  it("records out-of-scope signals: Perfected mode → T1 R1.3; detached code after re-render → T3 R3.1", () => {
    expect(plan(caseById("case-022")).routing.outOfScopeSignals.map((s) => s.rule)).toContain(
      "R1.3",
    );
    expect(plan(caseById("case-015")).routing.outOfScopeSignals.map((s) => s.rule)).toContain(
      "R3.1",
    );
  });

  it("a requested control that doesn't respond is R1.2; an unrelated native control that stops responding is not", () => {
    expect(plan(caseById("case-007")).routing.outOfScopeSignals.map((s) => s.rule)).toContain(
      "R1.2",
    );
    // case-003: the Print link stops responding — collateral damage (R2.4), not T1.
    expect(plan(caseById("case-003")).routing.outOfScopeSignals).toHaveLength(0);
  });

  it("synthetic: unparseable JS is a T3 signal and still goes to the Code Auditor", () => {
    const p = plan(makeCase({ js: "document.querySelector('h2').style.color = ;" }));
    expect(agents(p)).toContain("code_auditor");
    expect(p.routing.outOfScopeSignals.map((s) => s.rule)).toContain("R3.2");
  });

  it("synthetic: a clean CSS-only case has no signals and skips the Code Auditor", () => {
    const p = plan(makeCase({ css: "main h2.title { color: #0b3d91; }" }));
    expect(agents(p)).toEqual(["page_inspector"]);
    expect(p.routing.outOfScopeSignals).toEqual([]);
    expect(p.routing.summary).toMatch(/skipped code auditor/);
  });
});
