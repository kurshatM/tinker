// Reviewer decisions (POST /v1/cases/:id/decision).
//   approve:  evaluation proposed → approved, decision saved, then the write
//             tool runs exactly once (the store creates the execution row in
//             the same atomic step, so a second approve can't get here).
//   override: evaluation proposed → rejected, decision saved with the
//             reviewer's outcome, rules and reason. The write tool never runs.
//             The decision becomes a precedent for later similar cases.

import type { Policy } from "@tinker/checker";
import type {
  Decision,
  DecisionRequest,
  DecisionResponse,
  EvaluationRecord,
} from "@tinker/checker/api";
import type { IActionExecutor } from "./executor.js";
import type { NewDecision, ReviewStore } from "./store.js";

export type DecisionOutcome =
  | { ok: true; body: DecisionResponse }
  | { ok: false; status: 400 | 404 | 409; error: string };

export type OnDecisionSaved = (decision: Decision) => Promise<void>;

export class DecisionService {
  constructor(
    private readonly store: ReviewStore,
    private readonly executor: IActionExecutor,
    private readonly policy: Policy,
    private readonly onDecisionSaved?: OnDecisionSaved,
    private readonly log: Pick<Console, "error"> = console,
  ) {}

  async decide(caseId: string, req: DecisionRequest): Promise<DecisionOutcome> {
    const ev = await this.store.getEvaluation(req.evaluationId);
    if (!ev || ev.caseId !== caseId) {
      return {
        ok: false,
        status: 404,
        error: `No evaluation ${req.evaluationId} for case ${caseId}`,
      };
    }
    if (ev.status !== "proposed") {
      return { ok: false, status: 409, error: `This evaluation was already ${ev.status}.` };
    }
    const latest = (await this.store.caseActivityFor(caseId)).latestEvaluation;
    if (latest && latest.id !== ev.id) {
      return {
        ok: false,
        status: 409,
        error: "This isn't the case's newest evaluation; reload the case.",
      };
    }

    let draft: NewDecision;
    if (req.decision === "approve") {
      draft = this.base(ev, {
        decision: "approve",
        outcome: ev.verdict,
        ruleIds: ev.citedRuleIds,
        reason: null,
      });
    } else {
      if (!ev.proposedAction.overridable) {
        return {
          ok: false,
          status: 409,
          error: `Policy: a Block under ${ev.citedRuleIds.filter((r) => ["R4.3", "R4.4", "R4.5"].includes(r)).join(", ") || "R4.3, R4.4 or R4.5"} cannot be overridden. Approve it, or run the case again.`,
        };
      }
      const known = new Set(this.policy.rules.map((r) => r.id));
      const unknown = req.ruleIds.filter((r) => !known.has(r));
      if (unknown.length) {
        return { ok: false, status: 400, error: `Unknown rule id(s): ${unknown.join(", ")}` };
      }
      if (req.outcome === "violation" && req.ruleIds.length === 0) {
        return { ok: false, status: 400, error: "A violation needs at least one rule id." };
      }
      draft = this.base(ev, {
        decision: "override",
        outcome: req.outcome,
        ruleIds: [...new Set(req.ruleIds)].sort(),
        reason: req.reason.trim(),
      });
    }

    const result = await this.store.decide(
      draft,
      req.decision === "approve"
        ? { tool: this.executor.kind, actionType: ev.proposedAction.type }
        : null,
    );
    if (!result.ok) {
      return result.reason === "not_found"
        ? { ok: false, status: 404, error: "Evaluation not found" }
        : {
            ok: false,
            status: 409,
            error: `This evaluation was already ${result.current ?? "decided"}.`,
          };
    }

    let execution = result.execution;
    if (execution) {
      try {
        const out = await this.executor.execute({
          evaluationId: ev.id,
          caseId,
          action: ev.proposedAction,
          input: ev.caseInput,
        });
        execution =
          (await this.store.finishExecution(execution.id, out.ok ? "succeeded" : "failed", {
            summary: out.summary,
            error: out.ok ? null : out.summary,
            detail: out.detail,
          })) ?? execution;
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        execution =
          (await this.store.finishExecution(execution.id, "failed", {
            summary: null,
            error: message.slice(0, 500),
          })) ?? execution;
      }
    }

    if (this.onDecisionSaved) {
      try {
        await this.onDecisionSaved(result.decision);
      } catch (err) {
        this.log.error("[decisions] onDecisionSaved failed:", err);
      }
    }

    return {
      ok: true,
      body: { decision: result.decision, execution, evaluation: result.evaluation },
    };
  }

  private base(
    ev: EvaluationRecord,
    d: Pick<NewDecision, "decision" | "outcome" | "ruleIds" | "reason">,
  ): NewDecision {
    return {
      ...d,
      caseId: ev.caseId,
      evaluationId: ev.id,
      proposedVerdict: ev.verdict,
      proposedTier: ev.tier,
      proposedRuleIds: ev.citedRuleIds,
      proposedActionType: ev.proposedAction.type,
      request: ev.caseInput.request,
      site: ev.routing.features.pageOrigin ?? null,
    };
  }
}
