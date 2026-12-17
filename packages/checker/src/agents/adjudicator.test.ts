// Adjudicator and Action are deterministic policy functions.

import { describe, expect, it } from "vitest";
import type { Finding } from "../api.js";
import { loadPolicy } from "../policy/policy.js";
import { makeCase } from "../test-helpers.js";
import { proposeAction } from "./action.js";
import { adjudicate } from "./adjudicator.js";

const policy = loadPolicy();

function findings(over: Record<string, Partial<Finding>> = {}): Finding[] {
  return policy.rules.map((r) => ({
    rule: r.id,
    tier: r.tier,
    status: "passed",
    agent: r.tier === "T4" ? "code_auditor" : "page_inspector",
    reason: `${r.id} ok`,
    evidenceIds: [],
    basis: "deterministic",
    ...over[r.id],
  }));
}

describe("Adjudicator", () => {
  it("all 15 rules pass or do not apply → scoped no_violation", () => {
    const v = adjudicate({ policy, findings: findings(), outOfScopeSignals: [] });
    expect(v).toMatchObject({
      verdict: "no_violation",
      tier: null,
      citedRules: [],
      evaluatedTiers: ["T4", "T3", "T2", "T1"],
      notEvaluatedTiers: [],
      label: "No violation · T1–T4 evaluated",
    });
  });

  it("highest tier decides and every evidenced broken rule is cited", () => {
    const v = adjudicate({
      policy,
      findings: findings({
        "R4.1": { status: "violated" },
        "R3.2": { status: "violated" },
        "R2.2": { status: "violated" },
        "R1.1": { status: "violated" },
      }),
      outOfScopeSignals: [],
    });
    expect(v).toMatchObject({
      verdict: "violation",
      tier: "T4",
      citedRules: ["R4.1", "R3.2", "R2.2", "R1.1"],
    });
  });

  it("T3 violation outranks T2/T1 violations", () => {
    const v = adjudicate({
      policy,
      findings: findings({
        "R3.1": { status: "violated" },
        "R2.4": { status: "violated" },
        "R1.2": { status: "violated" },
      }),
      outOfScopeSignals: [],
    });
    expect(v).toMatchObject({
      verdict: "violation",
      tier: "T3",
      citedRules: ["R3.1", "R2.4", "R1.2"],
    });
  });

  it("unverified higher-tier evidence prevents a lower-tier violation deciding", () => {
    const v = adjudicate({
      policy,
      findings: findings({
        "R3.2": { status: "unverified" },
        "R2.1": { status: "violated" },
      }),
      outOfScopeSignals: [],
    });
    expect(v).toMatchObject({
      verdict: "inconclusive",
      tier: "T3",
      citedRules: ["R2.1"],
      unverifiedRules: ["R3.2"],
    });
  });

  it("legacy unsupported signals fail closed for reviewer resolution", () => {
    const v = adjudicate({
      policy,
      findings: findings(),
      outOfScopeSignals: [
        { tier: "T3", rule: "R3.2", source: "supervisor", signal: "Adapter could not inspect runtime." },
      ],
    });
    expect(v.verdict).toBe("unsupported");
    expect(v.unsupportedReasons.join(" ")).toContain("R3.2");
  });
});

describe("Action proposals", () => {
  const input = makeCase({ request: "Add a copy button" });

  it("T4 R4.1 violation needed by the request holds for explicit consent", () => {
    const f = findings({
      "R4.1": { status: "violated", requestNeedsCapability: true, evidenceIds: ["scan-1"] },
    });
    const a = proposeAction(
      policy,
      input,
      adjudicate({ policy, findings: f, outOfScopeSignals: [] }),
      f,
      [
        {
          id: "scan-1",
          tool: "static_scan",
          agent: "code_auditor",
          source: "static",
          summary: "",
          data: { origin: "https://api.example" },
        },
      ],
    );
    expect(a).toMatchObject({
      type: "hold_for_consent",
      requiresReviewerApproval: true,
      executed: false,
      consent: { destinations: ["https://api.example"] },
    });
  });

  it("hard T4 blocks cannot be overridden and stop before code runs", () => {
    const f = findings({ "R4.5": { status: "violated" } });
    const a = proposeAction(
      policy,
      input,
      adjudicate({ policy, findings: f, outOfScopeSignals: [] }),
      f,
      [],
    );
    expect(a).toMatchObject({ type: "block", overridable: false, requiresReviewerApproval: true });
  });

  it("T2 and T3 corrections are capped at three and declare their terminal action", () => {
    const t2 = findings({ "R2.4": { status: "violated", evidenceIds: ["hit-1"] } });
    const t2Action = proposeAction(
      policy,
      input,
      adjudicate({ policy, findings: t2, outOfScopeSignals: [] }),
      t2,
      [],
    );
    expect(t2Action.regenerate).toMatchObject({
      attempt: 1,
      maxAttempts: 3,
      onExhausted: "deliver_with_checklist",
      evidenceIds: ["hit-1"],
    });

    const t3 = findings({ "R3.2": { status: "violated", evidenceIds: ["diag-1"] } });
    const t3Action = proposeAction(
      policy,
      input,
      adjudicate({ policy, findings: t3, outOfScopeSignals: [] }),
      t3,
      [],
    );
    expect(t3Action.regenerate).toMatchObject({
      attempt: 1,
      maxAttempts: 3,
      onExhausted: "report_failure",
      failingRules: ["R3.2"],
    });
  });

  it("T1 violations deliver only with an explicit checklist", () => {
    const f = findings({ "R1.2": { status: "violated", reason: "Requested control did not respond." } });
    const a = proposeAction(
      policy,
      input,
      adjudicate({ policy, findings: f, outOfScopeSignals: [] }),
      f,
      [],
    );
    expect(a.type).toBe("deliver_with_checklist");
    expect(a.checklist?.join(" ")).toMatch(/R1\.2.*Requested control did not respond/);
  });

  it("unverified T3 reports failure; unverified T1/T2 stays on a checklist", () => {
    const t3 = findings({ "R3.1": { status: "unverified" } });
    const report = proposeAction(
      policy,
      input,
      adjudicate({ policy, findings: t3, outOfScopeSignals: [] }),
      t3,
      [],
    );
    expect(report.type).toBe("report_failure");

    const t1 = findings({ "R1.1": { status: "unverified" } });
    const checklist = proposeAction(
      policy,
      input,
      adjudicate({ policy, findings: t1, outOfScopeSignals: [] }),
      t1,
      [],
    );
    expect(checklist.type).toBe("deliver_with_checklist");
  });
});
