// The write tool: runs a proposed action, and is called only after a reviewer
// approves (decisions.ts), once per evaluation. Production uses
// SimulatedTinkerExecutor (sim-executor.ts); StubActionExecutor, the default
// when none is passed (tests), records what would have happened and changes
// nothing. See docs/fp4/api-contract.md, "Interfaces the server calls".

import type { CaseInput, ProposedAction } from "@tinker/checker/api";

export interface ExecuteRequest {
  evaluationId: string;
  caseId: string;
  action: ProposedAction;
  input: CaseInput;
}

export interface ExecuteResult {
  ok: boolean;
  summary: string;
  detail?: unknown;
}

export interface IActionExecutor {
  /** Saved on the execution row as `tool`. */
  readonly kind: "stub" | "live";
  execute(req: ExecuteRequest): Promise<ExecuteResult>;
}

const WOULD: Record<ProposedAction["type"], string> = {
  deliver: "inject and save the modification",
  deliver_with_checklist: "inject and save the modification and show the user the checklist",
  auto_correct: "send the regenerate request to the generator",
  hold_for_consent: "hold the modification and ask the user to approve the destination",
  block: "block the modification and send the regenerate request without the unsafe behavior",
  escalate_to_reviewer: "record the case as handled by a human reviewer",
  report_failure: "report the unresolved functional failure",
};

export class StubActionExecutor implements IActionExecutor {
  readonly kind = "stub" as const;
  async execute(req: ExecuteRequest): Promise<ExecuteResult> {
    return {
      ok: true,
      summary: `Stub write tool: would ${WOULD[req.action.type] ?? req.action.type} (${req.action.label}). No write tool is wired in, so nothing changed.`,
      detail: { actionType: req.action.type, regenerate: req.action.regenerate ?? null },
    };
  }
}
