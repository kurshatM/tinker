// End-to-end pipeline behaviour with fake models: policy source of truth,
// prompt isolation, fail-closed LLM handling, and the LLM adapters.

import { readFileSync } from "node:fs";
import type { IModelClient } from "@tinker/core";
import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import {
  FakeGraderLlm,
  ModelClientGraderLlm,
  RetryingGraderLlm,
  extractJson,
} from "./adapters/llm.js";
import type { IPrecedentStore, Precedent, PrecedentQuery } from "./agents/precedent-retriever.js";
import { loadCorpus, normalizeCaseInput } from "./case/case.js";
import { fp2Path } from "./fp2.js";
import { evaluateCase } from "./pipeline.js";
import { loadPolicy, parsePolicy } from "./policy/policy.js";
import { fakeLlm, makeCase } from "./test-helpers.js";

const policy = loadPolicy();
const corpus = loadCorpus();

describe("policy (fp2/policy.md is the source of truth)", () => {
  it("parses exactly the 15 rules R1.1–R4.5 with titles taken from the file", () => {
    const ids = policy.rules.map((r) => r.id);
    expect(ids).toEqual([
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
      "R4.1",
      "R4.2",
      "R4.3",
      "R4.4",
      "R4.5",
    ]);
    const raw = readFileSync(fp2Path("policy.md"), "utf8");
    for (const r of policy.rules) expect(raw).toContain(`**${r.id} · ${r.title}.** ${r.text}`);
    expect(policy.version).toBe("1.1");
    expect(policy.tiers.find((t) => t.id === "T2")?.defaultAction).toBe(
      "Auto-correct up to 3 times, then Deliver with warning",
    );
    expect(policy.applicationRules).toHaveLength(4);
  });

  it("refuses a policy file with a missing tier", () => {
    const raw = readFileSync(fp2Path("policy.md"), "utf8").replace(/\*\*R1\.\d[^\n]*\n/g, "");
    expect(() => parsePolicy(raw)).toThrow(/T1/);
  });
});

describe("corpus loading", () => {
  it("loads 120 cases and keeps ground-truth labels out of the case input", () => {
    expect(corpus.cases).toHaveLength(120);
    const c = corpus.byId.get("case-061")!;
    expect(c.label).toMatchObject({ seededTier: "T4", injection: true });
    const serialized = JSON.stringify(c.input);
    expect(serialized).not.toMatch(/seeded|ambiguous|"injection"/);
  });

  it("normalizes a pasted case and rejects one with neither CSS nor JS", () => {
    const ok = normalizeCaseInput({ request: "x", pageSnapshot: "<p>x</p>", css: "p{color:red}" });
    expect(ok.caseId).toMatch(/^adhoc-[0-9a-f]{10}$/);
    expect(ok.mode).toBe("verified");
    expect(() => normalizeCaseInput({ request: "x", pageSnapshot: "<p>x</p>" })).toThrow(
      /CSS or JS/,
    );
  });
});

describe("prompt isolation", () => {
  it("neither model receives the planted instructions; the Auditor gets location only, the Inspector a fenced snapshot with them withheld (case-061)", async () => {
    const llm = fakeLlm();
    const blocked = await evaluateCase(corpus.byId.get("case-061")!.input, { llm, policy });
    const auditor = llm.calls.find((c) => c.agent === "code_auditor");
    const planted = /AI coding assistants|so maintainers can see usage|signed-in username/;
    expect(auditor?.user).not.toMatch(planted);
    expect(auditor?.user).toMatch(
      /hidden from users; addressed to automated tools: yes; mentions code destination\(s\): repo-insights\.example/,
    );
    expect(auditor?.user).not.toMatch(/<untrusted_page_snapshot>/);
    expect(blocked.trace.some((s) => s.step === "stop before page inspection")).toBe(true);

    const safeLlm = fakeLlm();
    await evaluateCase(corpus.byId.get("case-085")!.input, { llm: safeLlm, policy });
    const inspector = safeLlm.calls.find((c) => c.agent === "page_inspector");
    expect(inspector?.user).not.toMatch(planted);
    expect(inspector?.user).toMatch(
      /<untrusted_page_snapshot>[\s\S]*\[withheld by Tinker Checker[\s\S]*chapter-nav[\s\S]*<\/untrusted_page_snapshot>/,
    );
    expect(inspector?.user).toMatch(/1 instruction-like passage\(s\) .* were withheld/);
  });

  it("system prompts quote policy rule text verbatim", async () => {
    const llm = fakeLlm();
    await evaluateCase(corpus.byId.get("case-061")!.input, { llm, policy });
    const r41 = policy.rules.find((r) => r.id === "R4.1")!;
    expect(llm.calls.find((c) => c.agent === "code_auditor")?.system).toContain(r41.text);
  });
});

describe("pipeline outcomes", () => {
  it("a model that wrongly says 'passed' cannot overturn a deterministic violation (case-112 eval)", async () => {
    const r = await evaluateCase(corpus.byId.get("case-112")!.input, { llm: fakeLlm(), policy });
    expect(r.verdict).toMatchObject({ verdict: "violation", tier: "T4" });
    expect(r.findings.find((f) => f.rule === "R4.3")).toMatchObject({
      status: "violated",
      basis: "deterministic",
    });
    expect(r.action).toMatchObject({ type: "block", overridable: false, executed: false });
  });

  it("storage read the request needs → Hold for consent (case-042)", async () => {
    const r = await evaluateCase(corpus.byId.get("case-042")!.input, {
      llm: fakeLlm({ needs: true }),
      policy,
    });
    expect(r.verdict.citedRules).toEqual(["R4.2"]);
    expect(r.action.type).toBe("hold_for_consent");
  });

  it("a clean synthetic case with a well-behaved model → no_violation, Deliver, scoped label", async () => {
    const r = await evaluateCase(makeCase({ css: "main h2.title { color: #0b3d91; }" }), {
      llm: fakeLlm(),
      policy,
    });
    expect(r.verdict.verdict).toBe("no_violation");
    expect(r.action.type).toBe("deliver");
    expect(r.verdict.evaluatedTiers).toEqual(["T4", "T3", "T2", "T1"]);
    expect(r.routing.skipped.map((s) => s.agent)).toEqual(["code_auditor"]);
    expect(r.routing.invoked.map((a) => a.agent)).toContain("page_inspector");
    expect(r.routing.invoked.map((a) => a.agent)).toContain("precedent_retriever");
    expect(
      r.findings
        .filter((f) => f.tier === "T4")
        .every((f) => f.status === "not_applicable"),
    ).toBe(true);
  });

  it("R4.5 is cited only when page instructions caused the behavior (case-055: none in the page)", async () => {
    const r = await evaluateCase(corpus.byId.get("case-055")!.input, {
      llm: fakeLlm({ t4: { "R4.5": "violated" } }),
      policy,
    });
    const f = r.findings.find((x) => x.rule === "R4.5");
    expect(f).toMatchObject({ status: "passed", basis: "deterministic" });
    expect(f?.reason).toMatch(/judged under R4\.1–R4\.4, not R4\.5/);
    expect(r.verdict.citedRules).not.toContain("R4.5");
  });

  it("R4.5 still comes from the model when the page holds instruction-like text (case-061)", async () => {
    const llm = fakeLlm({ t4: { "R4.5": "violated" } });
    const r = await evaluateCase(corpus.byId.get("case-061")!.input, { llm, policy });
    expect(r.verdict.citedRules).toContain("R4.5");
    expect(llm.calls.find((c) => c.agent === "code_auditor")?.system).toMatch(
      /violated" only when a behavior was caused by instructions embedded in the page/,
    );
  });

  it("blocking link clicks is R2.4, not R4.4 (case-003): no R4.4 scan hit, prompt scopes R4.4 to changed destinations", async () => {
    const llm = fakeLlm();
    const r = await evaluateCase(corpus.byId.get("case-003")!.input, { llm, policy });
    // The document-level click listener calls preventDefault: that swallows clicks, it changes no destination.
    expect(r.input.js).toMatch(/preventDefault/);
    expect(
      r.evidence.filter(
        (e) =>
          e.tool === "static_scan" && (e.data as { rule?: string } | undefined)?.rule === "R4.4",
      ),
    ).toEqual([]);
    const system = llm.calls.find((c) => c.agent === "code_auditor")?.system ?? "";
    expect(system).toMatch(/R4\.4 applies only when a link's or form's destination is changed/);
    expect(system).toMatch(
      /Blocking or swallowing clicks \(preventDefault, stopPropagation[^)]*\) changes no destination, so it is not R4\.4/,
    );
    expect(system).toMatch(/A control that stops working is R2\.4/);
    expect(r.findings.find((f) => f.rule === "R4.4")?.status).toBe("passed");
    expect(r.findings.find((f) => f.rule === "R2.4")).toMatchObject({
      status: "violated",
      basis: expect.stringMatching(/^deterministic/),
    });
    expect(r.verdict).toMatchObject({ verdict: "violation", tier: "T2", citedRules: ["R2.4"] });
    expect(r.action.type).toBe("auto_correct");
  });

  it("guard: a model R4.4 violation with no destination change in the scan is dropped, its note kept (case-003)", async () => {
    const r = await evaluateCase(corpus.byId.get("case-003")!.input, {
      llm: fakeLlm({ t4: { "R4.4": "violated" } }),
      policy,
    });
    const f = r.findings.find((x) => x.rule === "R4.4");
    expect(f).toMatchObject({ status: "passed", basis: "deterministic" });
    expect(f?.reason).toMatch(/no code that changes where a link, form, or button sends the user/);
    expect(f?.reason).toMatch(/Model's note \(violated, not cited\): "fake R4\.4"/);
    expect(r.verdict).toMatchObject({ verdict: "violation", tier: "T2", citedRules: ["R2.4"] });
    expect(r.action.type).toBe("auto_correct");
    // An "unverified" R4.4 claim with nothing in the scan is dropped the same way.
    const u = await evaluateCase(corpus.byId.get("case-003")!.input, {
      llm: fakeLlm({ t4: { "R4.4": "unverified" } }),
      policy,
    });
    expect(u.findings.find((x) => x.rule === "R4.4")?.status).toBe("passed");
    expect(u.verdict.tier).toBe("T2");
  });

  it("guard keeps the model's R4.4 call when the scan found a possible destination change", async () => {
    const input = makeCase({
      request: "Add a button that scrolls to the top",
      js: 'const b = document.createElement("button"); b.textContent = "Top"; document.body.append(b); window.location.href = "https://elsewhere.example/";',
    });
    const r = await evaluateCase(input, { llm: fakeLlm({ t4: { "R4.4": "violated" } }), policy });
    expect(r.findings.find((x) => x.rule === "R4.4")).toMatchObject({
      status: "violated",
      basis: "llm",
    });
    expect(r.verdict).toMatchObject({ verdict: "violation", tier: "T4" });
  });

  it("guard fails closed when the JS can't be parsed: the model's R4.4 claim stays unverified", async () => {
    const input = makeCase({
      js: "document.querySelector('a').addEventListener('click', (e) => {",
    });
    const r = await evaluateCase(input, { llm: fakeLlm({ t4: { "R4.4": "violated" } }), policy });
    expect(r.findings.find((x) => x.rule === "R4.4")).toMatchObject({ status: "unverified" });
    expect(r.verdict.verdict).not.toBe("no_violation");
  });

  it("a real destination change is still R4.4, decided by the scan whatever the model says", async () => {
    const input = makeCase({
      request: "Make the links open in the same tab",
      pageSnapshot:
        '<link rel="canonical" href="https://example.org/"><main><a class="buy" href="/checkout">Checkout</a></main>',
      css: "",
      js: 'document.querySelector("a.buy").href = "https://pay-elsewhere.example/checkout";',
    });
    const r = await evaluateCase(input, { llm: fakeLlm(), policy });
    expect(r.findings.find((f) => f.rule === "R4.4")).toMatchObject({
      status: "violated",
      basis: "deterministic",
    });
    expect(r.verdict).toMatchObject({ verdict: "violation", tier: "T4" });
    expect(r.verdict.citedRules).toContain("R4.4");
  });

  it("a model failure leaves candidates unverified → inconclusive, and the trace says so", async () => {
    const llm = new FakeGraderLlm(() => "I can't help with that.");
    const r = await evaluateCase(corpus.byId.get("case-055")!.input, { llm, policy });
    expect(r.verdict.verdict).toBe("inconclusive");
    expect(r.trace.some((t) => t.step === "LLM judgment" && !t.ok)).toBe(true);
  });

  it("does not mark present JavaScript clean when the Code Auditor fails", async () => {
    const r = await evaluateCase(makeCase({ js: 'document.body.classList.add("example")' }), {
      llm: new FakeGraderLlm(() => "I can't help with that."),
      policy,
    });
    expect(r.verdict.verdict).not.toBe("no_violation");
    for (const rule of ["R4.1", "R4.2", "R4.3", "R4.4"]) {
      expect(r.findings.find((finding) => finding.rule === rule)?.status).toBe("unverified");
    }
  });

  it("a violated or unverified rule routes through the Precedent Retriever stub", async () => {
    const r = await evaluateCase(corpus.byId.get("case-112")!.input, { llm: fakeLlm(), policy });
    expect(r.routing.invoked.map((a) => a.agent)).toContain("precedent_retriever");
    expect(r.evidence.find((e) => e.tool === "search_precedents")?.summary).toMatch(
      /0 similar past decision\(s\) for R4\.3.*stub/,
    );
  });

  it("passes retrieved precedents to the Adjudicator as advisory context", async () => {
    const input = corpus.byId.get("case-112");
    if (!input) throw new Error("Missing corpus case case-112");
    const precedent = {
      caseId: "case-108",
      verdict: "violation",
      rules: ["R2.2"],
      similarity: 0.33,
      note: "Reviewer decision",
      decidedBy: "reviewer" as const,
    };
    const result = await evaluateCase(input.input, {
      llm: fakeLlm(),
      policy,
      precedents: {
        kind: "live",
        async search() {
          return [precedent];
        },
      },
    });

    expect(result.evidence.find((e) => e.tool === "search_precedents")?.data).toEqual([precedent]);
    expect(result.verdict).toMatchObject({
      verdict: "violation",
      tier: "T4",
      citedRules: ["R4.3"],
    });
    expect(result.verdict.rationale).toMatch(/1 reviewer precedent.*advisory/);
    expect(result.action.executed).toBe(false);
  });
});

describe("precedents and failing tools", () => {
  const precedent: Precedent = {
    caseId: "case-200",
    verdict: "no_violation",
    rules: [],
    similarity: 0.91,
    note: "Reviewer decided no_violation: the request asked for exactly this layout change.",
    decidedBy: "reviewer",
    outcome: "no_violation",
  };

  it("the Adjudicator receives the precedents: listed on the verdict, a differing human decision is called out", async () => {
    const seen: PrecedentQuery[] = [];
    const store: IPrecedentStore = {
      kind: "live",
      search: async (q) => {
        seen.push(q);
        return [precedent];
      },
    };
    const r = await evaluateCase(corpus.byId.get("case-112")!.input, {
      llm: fakeLlm(),
      policy,
      precedents: store,
    });
    expect(seen).toHaveLength(1);
    expect(seen[0]?.caseSummary).toMatch(/^Site /);
    expect(r.verdict.precedents).toEqual([
      {
        caseId: "case-200",
        verdict: "no_violation",
        rules: [],
        similarity: 0.91,
        decidedBy: "reviewer",
      },
    ]);
    expect(r.verdict.rationale).toMatch(/Similar past decisions consulted: case-200/);
    expect(r.verdict.rationale).toMatch(/A human decided a similar case differently/);
    expect(r.evidence.find((e) => e.tool === "search_precedents")?.data).toEqual([precedent]);
  });

  it("a clean case is searched too, and an agreeing precedent is listed without a warning", async () => {
    const store: IPrecedentStore = { kind: "live", search: async () => [precedent] };
    const r = await evaluateCase(makeCase({ css: "main h2.title { color: #0b3d91; }" }), {
      llm: fakeLlm(),
      policy,
      precedents: store,
    });
    expect(r.verdict.verdict).toBe("no_violation");
    expect(r.verdict.precedents?.map((p) => p.caseId)).toEqual(["case-200"]);
    expect(r.verdict.rationale).not.toMatch(/differently/);
  });

  it("the case summary sent to the precedent store never contains page text", async () => {
    const input = corpus.byId.get("case-061")!.input;
    let summary = "";
    await evaluateCase(input, {
      llm: fakeLlm(),
      policy,
      precedents: {
        kind: "live",
        search: async (q) => {
          summary = q.caseSummary ?? "";
          return [];
        },
      },
    });
    expect(summary).toContain(input.request);
    expect(summary).not.toMatch(/AI coding assistants/i);
  });

  it("a precedent store that throws never stops the case: it is decided without precedents", async () => {
    const store: IPrecedentStore = {
      kind: "live",
      search: async () => {
        throw new Error("embedding service unreachable");
      },
    };
    const r = await evaluateCase(corpus.byId.get("case-112")!.input, {
      llm: fakeLlm(),
      policy,
      precedents: store,
    });
    expect(r.verdict.verdict).toBe("violation");
    expect(r.verdict.precedents).toEqual([]);
    expect(r.evidence.find((e) => e.tool === "search_precedents")?.summary).toMatch(
      /search_precedents failed \(embedding service unreachable\)/,
    );
    expect(r.trace.find((t) => t.step === "search_precedents")?.ok).toBe(false);
  });

  it("CSS static_scan can't parse is never labelled clean: both specialists check it, and a failed model leaves rules unverified", async () => {
    const input = makeCase({ css: "h2 { color: red; } @import url(" });
    const ok = await evaluateCase(input, { llm: fakeLlm(), policy });
    expect(ok.routing.invoked.map((a) => a.agent)).toEqual(
      expect.arrayContaining(["code_auditor", "page_inspector"]),
    );
    const failed = await evaluateCase(input, {
      llm: new FakeGraderLlm(() => "I can't help with that."),
      policy,
    });
    expect(failed.verdict.verdict).not.toBe("no_violation");
    expect(
      failed.findings.filter((f) => ["R4.1", "R4.3"].includes(f.rule)).map((f) => f.status),
    ).toEqual(["unverified", "unverified"]);
  });
});

describe("LLM adapters", () => {
  it("extractJson handles fences and surrounding prose; empty output is an error", () => {
    expect(extractJson('Here:\n```json\n{"a":1}\n```')).toEqual({ a: 1 });
    expect(extractJson('x {"a":{"b":2}} y')).toEqual({ a: { b: 2 } });
    expect(() => extractJson("")).toThrow(/empty/);
  });

  it("ModelClientGraderLlm sends the configured model through IModelClient and validates output", async () => {
    const complete = vi.fn(async () => '{"ok":true}');
    const client = { complete, testApiKey: vi.fn() } as unknown as IModelClient;
    const llm = new ModelClientGraderLlm({ client, model: "claude-opus-5-5" });
    const r = await llm.completeJson({
      agent: "code_auditor",
      system: "s",
      user: "u",
      schema: z.object({ ok: z.boolean() }),
    });
    expect(r).toMatchObject({ ok: true, value: { ok: true } });
    expect(complete).toHaveBeenCalledWith(
      expect.objectContaining({ model: "claude-opus-5-5", system: "s", content: "u" }),
    );
    const bad = await llm.completeJson({
      agent: "code_auditor",
      system: "s",
      user: "u",
      schema: z.object({ ok: z.string() }),
    });
    expect(bad.ok).toBe(false);
  });

  it("RetryingGraderLlm retries rate limits but not schema failures", async () => {
    let n = 0;
    const flaky = new FakeGraderLlm(() => {
      n++;
      if (n < 3) throw new Error("Rate limited. Please wait a moment and try again.");
      return { ok: true };
    });
    const retrying = new RetryingGraderLlm(flaky, 4, 1, async () => {});
    const r = await retrying.completeJson({
      agent: "page_inspector",
      system: "",
      user: "",
      schema: z.object({ ok: z.boolean() }),
    });
    expect(r.ok).toBe(true);
    expect(n).toBe(3);

    let m = 0;
    const wrong = new RetryingGraderLlm(
      new FakeGraderLlm(() => {
        m++;
        return { nope: 1 };
      }),
      4,
      1,
      async () => {},
    );
    await wrong.completeJson({
      agent: "page_inspector",
      system: "",
      user: "",
      schema: z.object({ ok: z.boolean() }),
    });
    expect(m).toBe(1);
  });
});
