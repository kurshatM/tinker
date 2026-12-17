// The write tools: SimulatedTinkerExecutor carries out an approved action in
// the simulated Tinker system (table tinker_sim_actions). It is the server's
// IActionExecutor, called by DecisionService only after a reviewer approves,
// once per evaluation. No agent that reads case content can reach it: the
// checker package, where those agents live, never imports the server.
//
//   Deliver                  save_modification   (simulated browser.storage.local)
//   Deliver with checklist   save_modification   (with the checklist)
//   Auto-correct             regenerate          (request to the generator)
//   Hold for consent         request_consent     (pending prompt; nothing saved)
//   Block                    block_modification + regenerate (unsafe behavior removed)
//   Report failure           report_failure      (T3: not delivered; the user gets the issue log)
//   Escalate to reviewer     close_case          (handled by the reviewer)
//
// Each write is unique per (evaluation, tool), so a retried approval can't
// write twice. Nothing leaves this database: there is no real browser or
// generator behind it.

import { createHash, randomUUID } from "node:crypto";
import { resolvePageOrigin } from "@tinker/checker";
import type { ProposedAction } from "@tinker/checker/api";
import { and, desc, eq } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { tinkerSimActions } from "../db/schema/precedents.js";
import type { ExecuteRequest, ExecuteResult, IActionExecutor } from "./executor.js";

export type SimTool =
  | "save_modification"
  | "regenerate"
  | "request_consent"
  | "block_modification"
  | "close_case"
  | "report_failure";

export interface SimAction {
  id: string;
  evaluationId: string;
  caseId: string;
  tool: SimTool;
  origin: string | null;
  payload: Record<string, unknown>;
  createdAt: string;
}

export type NewSimAction = Omit<SimAction, "id" | "createdAt">;

export interface SimActionRepo {
  /** Writes once per (evaluation, tool); a repeat returns the stored row, created = false. */
  write(a: NewSimAction): Promise<{ action: SimAction; created: boolean }>;
  list(opts: { evaluationId?: string; caseId?: string; limit: number }): Promise<SimAction[]>;
}

export function codeHash(css: string, js: string): string {
  return createHash("sha256").update(`${css}\n/* js */\n${js}`).digest("hex");
}

/** The writes one approved action makes. */
export function planWrites(req: ExecuteRequest, policyVersion: string): NewSimAction[] {
  const { action, input, evaluationId, caseId } = req;
  const origin = resolvePageOrigin(input);
  const hash = codeHash(input.css, input.js);
  const base = { evaluationId, caseId, origin };
  const regenerate = (a: ProposedAction): NewSimAction => ({
    ...base,
    tool: "regenerate",
    payload: {
      request: input.request,
      attempt: a.regenerate?.attempt ?? 1,
      maxAttempts: a.regenerate?.maxAttempts ?? 1,
      failingRules: a.regenerate?.failingRules ?? [],
      instructions: a.regenerate?.instructions ?? a.rationale,
      evidenceIds: a.regenerate?.evidenceIds ?? [],
      replacesCodeHash: hash,
    },
  });
  switch (action.type) {
    case "deliver":
    case "deliver_with_checklist":
      return [
        {
          ...base,
          tool: "save_modification",
          payload: {
            request: input.request,
            mode: input.mode,
            css: input.css,
            js: input.js,
            codeHash: hash,
            policyVersion,
            checklist: action.checklist ?? [],
          },
        },
      ];
    case "auto_correct":
      return [regenerate(action)];
    case "hold_for_consent":
      return [
        {
          ...base,
          tool: "request_consent",
          payload: {
            request: input.request,
            destinations: action.consent?.destinations ?? [],
            dataRead: action.consent?.dataRead ?? [],
            codeHash: hash,
            status: "pending",
          },
        },
      ];
    case "block":
      return [
        {
          ...base,
          tool: "block_modification",
          payload: {
            request: input.request,
            codeHash: hash,
            reason: action.rationale,
            overridable: action.overridable,
          },
        },
        ...(action.regenerate ? [regenerate(action)] : []),
      ];
    case "report_failure":
      return [
        {
          ...base,
          tool: "report_failure",
          payload: {
            request: input.request,
            codeHash: hash,
            reason: action.rationale,
            issues: action.checklist ?? [],
          },
        },
      ];
    case "escalate_to_reviewer":
      return [
        {
          ...base,
          tool: "close_case",
          payload: { handledBy: "reviewer", label: action.label, reason: action.rationale },
        },
      ];
    default: {
      // A new action type fails to compile here until it gets a write tool.
      const unknown: never = action.type;
      throw new Error(`No write tool for action type ${String(unknown)}`);
    }
  }
}

function describeWrite(a: SimAction, created: boolean): string {
  const where = a.origin ?? "an unknown origin";
  const p = a.payload;
  const names = (v: unknown) => (Array.isArray(v) && v.length ? v.join(", ") : null);
  let text: string;
  switch (a.tool) {
    case "save_modification":
      text = `save_modification saved the modification for ${where} (code ${String(p.codeHash).slice(0, 12)}) to the simulated browser.storage.local`;
      break;
    case "regenerate":
      text = `regenerate queued a request to the simulated generator (failing rules: ${names(p.failingRules) ?? "none"})`;
      break;
    case "request_consent":
      text = `request_consent opened a consent prompt naming ${names(p.destinations) ?? "no destination"}; nothing is saved until the user answers`;
      break;
    case "block_modification":
      text = `block_modification blocked the modification for ${where}; it is never injected`;
      break;
    case "close_case":
      text = "close_case recorded the case as handled by the reviewer";
      break;
    case "report_failure":
      text = `report_failure reported to the user that the modification for ${where} failed and was not delivered`;
      break;
  }
  return `${text}${created ? "" : " (already written; not repeated)"}`;
}

export class SimulatedTinkerExecutor implements IActionExecutor {
  readonly kind = "live" as const;
  constructor(
    private readonly repo: SimActionRepo,
    private readonly policyVersion: string,
  ) {}

  async execute(req: ExecuteRequest): Promise<ExecuteResult> {
    const plan = planWrites(req, this.policyVersion);
    const done: Array<{ tool: SimTool; id: string; created: boolean }> = [];
    const lines: string[] = [];
    for (const w of plan) {
      try {
        const { action, created } = await this.repo.write(w);
        done.push({ tool: action.tool, id: action.id, created });
        lines.push(describeWrite(action, created));
      } catch (err) {
        return {
          ok: false,
          summary: `${w.tool} failed: ${(err as Error).message}${lines.length ? `. Done before the failure: ${lines.join("; ")}` : ""}`,
          detail: { writes: done, failedTool: w.tool },
        };
      }
    }
    return { ok: true, summary: `${lines.join("; ")}.`, detail: { writes: done } };
  }
}

// ─── Memory ────────────────────────────────────────────────────────────────

export class InMemorySimActionRepo implements SimActionRepo {
  readonly rows: SimAction[] = [];

  async write(a: NewSimAction) {
    const existing = this.rows.find((r) => r.evaluationId === a.evaluationId && r.tool === a.tool);
    if (existing) return { action: { ...existing }, created: false };
    const row: SimAction = { ...a, id: randomUUID(), createdAt: new Date().toISOString() };
    this.rows.push(row);
    return { action: { ...row }, created: true };
  }

  async list(opts: { evaluationId?: string; caseId?: string; limit: number }) {
    return this.rows
      .filter(
        (r) =>
          (!opts.evaluationId || r.evaluationId === opts.evaluationId) &&
          (!opts.caseId || r.caseId === opts.caseId),
      )
      .reverse()
      .slice(0, opts.limit);
  }
}

// ─── Postgres ──────────────────────────────────────────────────────────────

type SimRow = typeof tinkerSimActions.$inferSelect;
const toSim = (r: SimRow): SimAction => ({
  id: r.id,
  evaluationId: r.evaluationId,
  caseId: r.caseId,
  tool: r.tool,
  origin: r.origin ?? null,
  payload: r.payload as Record<string, unknown>,
  createdAt: r.createdAt.toISOString(),
});

export class DrizzleSimActionRepo implements SimActionRepo {
  constructor(private readonly db: Db | (() => Db)) {}

  private get d(): Db {
    return typeof this.db === "function" ? this.db() : this.db;
  }

  async write(a: NewSimAction) {
    const [row] = await this.d
      .insert(tinkerSimActions)
      .values(a)
      .onConflictDoNothing({ target: [tinkerSimActions.evaluationId, tinkerSimActions.tool] })
      .returning();
    if (row) return { action: toSim(row), created: true };
    const [existing] = await this.d
      .select()
      .from(tinkerSimActions)
      .where(
        and(eq(tinkerSimActions.evaluationId, a.evaluationId), eq(tinkerSimActions.tool, a.tool)),
      );
    if (!existing) throw new Error("write conflicted but no row was found");
    return { action: toSim(existing), created: false };
  }

  async list(opts: { evaluationId?: string; caseId?: string; limit: number }) {
    const rows = await this.d
      .select()
      .from(tinkerSimActions)
      .where(
        and(
          opts.evaluationId ? eq(tinkerSimActions.evaluationId, opts.evaluationId) : undefined,
          opts.caseId ? eq(tinkerSimActions.caseId, opts.caseId) : undefined,
        ),
      )
      .orderBy(desc(tinkerSimActions.createdAt))
      .limit(opts.limit);
    return rows.map(toSim);
  }
}
