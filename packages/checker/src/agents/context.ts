// Per-evaluation context shared by the agents: the case, policy, scanned
// artifacts, an evidence registry with stable ids, and the trace log.

import type { AgentName, CaseInput, EvidenceItem, ToolName, TraceStep } from "../api.js";
import type { Policy } from "../policy/policy.js";
import type { Snapshot, SnapshotMatch } from "../tools/snapshot.js";
import type { StaticScan } from "../tools/static-scan.js";

const PREFIX: Record<ToolName, string> = {
  static_scan: "scan",
  search_snapshot: "snap",
  hit_test: "hit",
  capture_baseline: "cap",
  capture: "cap",
  get_diagnostics: "diag",
  scroll_and_recapture: "cap",
  wait_and_recapture: "cap",
  simulate_input: "input",
  crop_element: "crop",
  search_precedents: "prec",
};

export class EvidenceLog {
  readonly items: EvidenceItem[] = [];
  private readonly counters = new Map<string, number>();

  add(item: Omit<EvidenceItem, "id">): string {
    const prefix = PREFIX[item.tool];
    const n = (this.counters.get(prefix) ?? 0) + 1;
    this.counters.set(prefix, n);
    const id = `${prefix}-${n}`;
    this.items.push({ id, ...item });
    return id;
  }

  get(id: string): EvidenceItem | undefined {
    return this.items.find((e) => e.id === id);
  }
}

export class TraceLog {
  readonly steps: TraceStep[] = [];
  add(agent: AgentName, step: string, detail: string, ok = true, durationMs?: number): void {
    const s: TraceStep = { agent, step, detail, ok };
    if (durationMs !== undefined) s.durationMs = durationMs;
    this.steps.push(s);
  }
}

export interface EvalContext {
  input: CaseInput;
  policy: Policy;
  pageOrigin: string | null;
  scan: StaticScan;
  snapshot: Snapshot;
  /** Instruction-like page text found by search_snapshot (raw; never sent to the Code Auditor). */
  planted: SnapshotMatch[];
  /** Selectors the modification targets (generated CSS selectors + JS query strings). */
  targetSelectors: string[];
  evidence: EvidenceLog;
  trace: TraceLog;
}

/** Prefixes each line with its number, for code shown to a model. */
export function numberLines(code: string): string {
  if (!code.trim()) return "(none)";
  return code
    .split("\n")
    .map((l, i) => `${String(i + 1).padStart(3, " ")}: ${l}`)
    .join("\n");
}

export function truncate(text: string, max: number): string {
  return text.length > max
    ? `${text.slice(0, max)}\n… [truncated ${text.length - max} chars]`
    : text;
}
