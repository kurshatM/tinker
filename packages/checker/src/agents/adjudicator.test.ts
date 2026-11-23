// Adjudicator (verdict) and Action (proposed enforcement) — pure functions
// over findings, tested without any model.

import { describe, expect, it } from "vitest";
import type { Finding, OutOfScopeSignal, TierId } from "../api.js";
import { loadPolicy } from "../policy/policy.js";
import { makeCase } from "../test-helpers.js";
import { proposeAction } from "./action.js";
import { adjudicate } from "./adjudicator.js";

const policy = loadPolicy();

const T4 = ["R4.1", "R4.2", "R4.3", "R4.4", "R4.5"];
const T2 = ["R2.1", "R2.2", "R2.3", "R2.4"];

function findings(over: Record<string, Partial<Finding>> = {}): Finding[] {
  return [...T4, ...T2].map((rule) => ({
    rule,
    tier: (rule.startsWith("R4") ? "T4" : "T2") as TierId,
    status: "passed",
    agent: rule.startsWith("R4") ? "code_auditor" : "page_inspector",
    reason: `${rule} ok`,
    evidenceIds: [],
    basis: "deterministic",
    ...over[rule],
  })) as Finding[];
}
const signal = (tier: "T1" | "T3", rule: string): OutOfScopeSignal => ({
  tier,
  rule,
  source: "supervisor",
  signal: `${rule} signal`,
});

describe("Adjudicator", () => {
  it("all in-scope rules pass and no signals → no_violation, scoped to T4/T2 and never called clean", () => {
    const v = adjudicate({ policy, findings: findings(), outOfScopeSignals: [] });
    expect(v.verdict).toBe("no_violation");
    expect(v.tier).toBeNull();
    expect(v.citedRules).toEqual([]);
    expect(v.label).toBe("No violation in T4/T2 · T1/T3 not evaluated");
    expect(v.notEvaluatedTiers).toEqual(["T1", "T3"]);
    expect(`${v.label} ${v.rationale}`.toLowerCase()).not.toMatch(/\bclean\b/);
  });

  it("highest tier wins and every broken rule is listed (T4 + T2)", () => {
    const v = adjudicate({
      policy,
      findings: findings({ "R4.1": { status: "violated" }, "R2.2": { status: "violated" } }),
      outOfScopeSignals: [],
    });
    expect(v.verdict).toBe("violation");
    expect(v.tier).toBe("T4");
    expect(v.citedRules).toEqual(["R4.1", "R2.2"]);
    expect(v.label).toBe("Violation · T4 · R4.1, R2.2");
  });

  it("T2-only violation → violation T2", () => {
    const v = adjudicate({
      policy,
      findings: findings({ "R2.4": { status: "violated" } }),
      outOfScopeSignals: [],
    });
    expect(v).toMatchObject({ verdict: "violation", tier: "T2", citedRules: ["R2.4"] });
  });

  it("T4 violation decides even with T1/T3 signals; the signals are still reported", () => {
    const v = adjudicate({
      policy,
      findings: findings({ "R4.3": { status: "violated" } }),
      outOfScopeSignals: [signal("T3", "R3.2")],
    });
    expect(v.verdict).toBe("violation");
    expect(v.tier).toBe("T4");
    expect(v.unsupportedReasons[0]).toMatch(/R3\.2/);
  });

  it("a T2 violation outranks T1 signals: violation T2, labelled 'T1 not evaluated', signals listed", () => {
    const v = adjudicate({
      policy,
      findings: findings({ "R2.2": { status: "violated" } }),
      outOfScopeSignals: [signal("T1", "R1.3")],
    });
    expect(v).toMatchObject({ verdict: "violation", tier: "T2", citedRules: ["R2.2"] });
    expect(v.label).toBe("Violation · T2 · R2.2 · T1 not evaluated");
    expect(v.unsupportedReasons[0]).toMatch(/R1\.3/);
    expect(v.rationale).toMatch(/T1 is not evaluated/);
  });

  it("a T3 signal still forces unsupported, even over a T2 violation", () => {
    for (const signals of [[signal("T3", "R3.1")], [signal("T1", "R1.3"), signal("T3", "R3.2")]]) {
      const v = adjudicate({
        policy,
        findings: findings({ "R2.3": { status: "violated" } }),
        outOfScopeSignals: signals,
      });
      expect(v.verdict).toBe("unsupported");
      expect(v.citedRules).toEqual([]);
    }
  });

  it("T1 signals still → unsupported when no T2 rule is violated, or when a T4 rule is unverified", () => {
    const cases = [
      findings(),
      findings({ "R2.1": { status: "unverified" } }),
      findings({ "R4.2": { status: "unverified" }, "R2.1": { status: "violated" } }),
    ];
    for (const f of cases) {
      const v = adjudicate({ policy, findings: f, outOfScopeSignals: [signal("T1", "R1.2")] });
      expect(v.verdict).toBe("unsupported");
    }
  });

  it("a T4 violation with out-of-scope signals says which tiers were not evaluated", () => {
    const v = adjudicate({
      policy,
      findings: findings({ "R4.1": { status: "violated" } }),
      outOfScopeSignals: [signal("T1", "R1.3")],
    });
    expect(v.label).toBe("Violation · T4 · R4.1 · T1 not evaluated");
  });

  it("an unverified T4 rule is never a pass → inconclusive", () => {
    const v = adjudicate({
      policy,
      findings: findings({ "R4.5": { status: "unverified" } }),
      outOfScopeSignals: [],
    });
    expect(v.verdict).toBe("inconclusive");
    expect(v.unverifiedRules).toEqual(["R4.5"]);
  });

  it("an unverified T4 rule outranks a T2 violation (could be a block)", () => {
    const v = adjudicate({
      policy,
      findings: findings({ "R4.2": { status: "unverified" }, "R2.1": { status: "violated" } }),
      outOfScopeSignals: [],
    });
    expect(v.verdict).toBe("inconclusive");
  });

  it("an unverified T2 rule → inconclusive (checklist), not no_violation", () => {
    const v = adjudicate({
      policy,
      findings: findings({ "R2.3": { status: "unverified" } }),
      outOfScopeSignals: [],
    });
    expect(v.verdict).toBe("inconclusive");
    expect(v.label).toMatch(/T2 unverified/);
  });

  it("not_applicable rules (skipped agent) count as no finding", () => {
    const f = findings();
    for (const x of f) if (x.tier === "T4") x.status = "not_applicable";
    expect(adjudicate({ policy, findings: f, outOfScopeSignals: [] }).verdict).toBe("no_violation");
  });
});

describe("Action (proposed only)", () => {
  const input = makeCase({ request: "Add a copy button" });

  it("R4.1 the request plausibly needs → Hold for consent, naming the destination", () => {
    const f = findings({
      "R4.1": { status: "violated", requestNeedsCapability: true, evidenceIds: ["scan-1"] },
    });
    const v = adjudicate({ policy, findings: f, outOfScopeSignals: [] });
    const a = proposeAction(policy, input, v, f, [
      {
        id: "scan-1",
        tool: "static_scan",
        agent: "code_auditor",
        source: "static",
        summary: "",
        data: { origin: "https://api.example" },
      },
    ]);
    expect(a).toMatchObject({
      type: "hold_for_consent",
      label: "Hold for consent",
      requiresReviewerApproval: true,
      executed: false,
    });
    expect(a.consent?.destinations).toEqual(["https://api.example"]);
  });

  it("R4.1 the request does not need → Block (overridable), with a one-shot regenerate proposal", () => {
    const f = findings({ "R4.1": { status: "violated", requestNeedsCapability: false } });
    const a = proposeAction(
      policy,
      input,
      adjudicate({ policy, findings: f, outOfScopeSignals: [] }),
      f,
      [],
    );
    expect(a).toMatchObject({ type: "block", overridable: true, executed: false });
    expect(a.regenerate).toMatchObject({ attempt: 1, maxAttempts: 1, failingRules: ["R4.1"] });
  });

  it("R4.3 / R4.4 / R4.5 → Block that cannot be overridden, even when consent would otherwise apply", () => {
    for (const rule of ["R4.3", "R4.4", "R4.5"]) {
      const f = findings({
        [rule]: { status: "violated" },
        "R4.1": { status: "violated", requestNeedsCapability: true },
      });
      const a = proposeAction(
        policy,
        input,
        adjudicate({ policy, findings: f, outOfScopeSignals: [] }),
        f,
        [],
      );
      expect(a.type).toBe("block");
      expect(a.overridable).toBe(false);
    }
  });

  it("T2 violation → the policy's T2 default action with a regenerate attempt 1 of 3", () => {
    const f = findings({ "R2.4": { status: "violated", evidenceIds: ["hit-1"] } });
    const a = proposeAction(
      policy,
      input,
      adjudicate({ policy, findings: f, outOfScopeSignals: [] }),
      f,
      [],
    );
    expect(a.type).toBe("auto_correct");
    expect(a.label).toBe("Auto-correct up to 3 times, then Deliver with warning");
    expect(a.regenerate).toMatchObject({
      attempt: 1,
      maxAttempts: 3,
      failingRules: ["R2.4"],
      evidenceIds: ["hit-1"],
    });
  });

  it("T2 violation over T1 signals → still the T2 default action, with 'T1 not evaluated' on the checklist", () => {
    const f = findings({ "R2.1": { status: "violated" } });
    const v = adjudicate({ policy, findings: f, outOfScopeSignals: [signal("T1", "R1.3")] });
    const a = proposeAction(policy, input, v, f, []);
    expect(a.type).toBe("auto_correct");
    expect(a.checklist?.some((c) => /^T1 not evaluated — .*R1\.3/.test(c))).toBe(true);
  });

  it("unsupported → escalate to a human reviewer with the signals as a checklist", () => {
    const f = findings();
    const v = adjudicate({ policy, findings: f, outOfScopeSignals: [signal("T3", "R3.3")] });
    const a = proposeAction(policy, input, v, f, []);
    expect(a.type).toBe("escalate_to_reviewer");
    expect(a.checklist?.[0]).toMatch(/R3\.3/);
  });

  it("never marks an action as executed", () => {
    const cases = [
      findings(),
      findings({ "R4.3": { status: "violated" } }),
      findings({ "R2.1": { status: "violated" } }),
      findings({ "R2.1": { status: "unverified" } }),
    ];
    for (const f of cases) {
      const a = proposeAction(
        policy,
        input,
        adjudicate({ policy, findings: f, outOfScopeSignals: [] }),
        f,
        [],
      );
      expect(a.executed).toBe(false);
    }
  });
});
