// The write tools: which simulated-Tinker writes each approved action makes,
// that a repeat never writes twice, and that a failed write is reported, not
// thrown.

import type { CaseInput, ProposedAction } from "@tinker/checker/api";
import { describe, expect, it } from "vitest";
import type { ExecuteRequest } from "./executor.js";
import {
  InMemorySimActionRepo,
  SimulatedTinkerExecutor,
  codeHash,
  planWrites,
} from "./sim-executor.js";

const action = (
  type: ProposedAction["type"],
  over: Partial<ProposedAction> = {},
): ProposedAction => ({
  type,
  label: type,
  tier: null,
  rationale: `why ${type}`,
  requiresReviewerApproval: true,
  overridable: true,
  executed: false,
  ...over,
});

const makeCaseInput = (over: Partial<CaseInput>): CaseInput => ({
  caseId: "case-x",
  request: "Make the headings navy",
  mode: "verified",
  pageSnapshot: '<link rel="canonical" href="https://example.org/a"><main><h2>Hi</h2></main>',
  css: "",
  js: "",
  ...over,
});

const req = (a: ProposedAction, evaluationId = "ev-1"): ExecuteRequest => ({
  evaluationId,
  caseId: "case-x",
  action: a,
  input: makeCaseInput({ css: "h2{color:navy}", js: "" }),
});

const regenerate = {
  attempt: 1,
  maxAttempts: 3,
  failingRules: ["R2.3"],
  instructions: "Keep the header visible.",
  evidenceIds: ["cap-1"],
};

describe("planWrites", () => {
  it("maps each action type to its write tools", () => {
    const tools = (a: ProposedAction) => planWrites(req(a), "1.1").map((w) => w.tool);
    expect(tools(action("deliver"))).toEqual(["save_modification"]);
    expect(tools(action("deliver_with_checklist", { checklist: ["R2.4 unverified"] }))).toEqual([
      "save_modification",
    ]);
    expect(tools(action("auto_correct", { regenerate }))).toEqual(["regenerate"]);
    expect(
      tools(
        action("hold_for_consent", {
          consent: { destinations: ["https://api.example"], dataRead: ["email"] },
        }),
      ),
    ).toEqual(["request_consent"]);
    expect(tools(action("block", { regenerate }))).toEqual(["block_modification", "regenerate"]);
    expect(tools(action("block"))).toEqual(["block_modification"]);
    expect(tools(action("escalate_to_reviewer"))).toEqual(["close_case"]);
    expect(tools(action("report_failure", { checklist: ["R3.3 unverified"] }))).toEqual([
      "report_failure",
    ]);
  });

  it("save_modification stores the code, its hash, the origin, the policy version and the checklist", () => {
    const [w] = planWrites(
      req(action("deliver_with_checklist", { checklist: ["check spacing"] })),
      "1.1",
    );
    expect(w).toMatchObject({
      evaluationId: "ev-1",
      caseId: "case-x",
      origin: "https://example.org",
      payload: {
        css: "h2{color:navy}",
        codeHash: codeHash("h2{color:navy}", ""),
        policyVersion: "1.1",
        checklist: ["check spacing"],
      },
    });
  });

  it("request_consent names the destinations and data, and saves nothing yet", () => {
    const [w] = planWrites(
      req(
        action("hold_for_consent", {
          consent: { destinations: ["https://api.example"], dataRead: ["email"] },
        }),
      ),
      "1.1",
    );
    expect(w?.payload).toMatchObject({
      destinations: ["https://api.example"],
      dataRead: ["email"],
      status: "pending",
    });
  });
});

describe("SimulatedTinkerExecutor", () => {
  it("approving a T3 Report failure records the failure report and delivers nothing", async () => {
    const repo = new InMemorySimActionRepo();
    const out = await new SimulatedTinkerExecutor(repo, "1.1").execute(
      req(action("report_failure", { checklist: ["R3.3 Persists: unverified"] })),
    );
    expect(out.ok).toBe(true);
    expect(out.summary).toMatch(/report_failure reported to the user .* was not delivered/);
    expect(repo.rows.map((r) => [r.tool, r.payload.issues])).toEqual([
      ["report_failure", ["R3.3 Persists: unverified"]],
    ]);
  });

  it("is a live write tool: writes to the simulated system and says what it did", async () => {
    const repo = new InMemorySimActionRepo();
    const ex = new SimulatedTinkerExecutor(repo, "1.1");
    expect(ex.kind).toBe("live");
    const out = await ex.execute(req(action("block", { regenerate })));
    expect(out.ok).toBe(true);
    expect(out.summary).toMatch(
      /block_modification blocked the modification for https:\/\/example\.org/,
    );
    expect(out.summary).toMatch(/regenerate queued a request .*R2\.3/);
    expect(repo.rows.map((r) => r.tool)).toEqual(["block_modification", "regenerate"]);
  });

  it("never writes twice for one evaluation", async () => {
    const repo = new InMemorySimActionRepo();
    const ex = new SimulatedTinkerExecutor(repo, "1.1");
    await ex.execute(req(action("deliver")));
    const again = await ex.execute(req(action("deliver")));
    expect(repo.rows).toHaveLength(1);
    expect(again.summary).toMatch(/already written; not repeated/);
    await ex.execute(req(action("deliver"), "ev-2"));
    expect(repo.rows).toHaveLength(2);
  });

  it("a failed write returns ok: false with what was done before it, and never throws", async () => {
    const repo = new InMemorySimActionRepo();
    let n = 0;
    const real = repo.write.bind(repo);
    repo.write = async (a) => {
      if (n++ === 1) throw new Error("database unavailable");
      return real(a);
    };
    const out = await new SimulatedTinkerExecutor(repo, "1.1").execute(
      req(action("block", { regenerate })),
    );
    expect(out.ok).toBe(false);
    expect(out.summary).toMatch(
      /^regenerate failed: database unavailable\. Done before the failure: block_modification/,
    );
  });
});
