/**
 * @file Shared types and helpers for the Tinker Checker evaluation.
 *
 * @remarks
 * Used by both `run-eval.ts` and `score.ts`, so the two scripts agree on the
 * saved row format, how golden labels are read, and how options are parsed.
 * Nothing here calls a model.
 *
 * @packageDocumentation
 */

import { readFileSync } from "node:fs";

/** A policy tier, or `none` for no violation. */
export type Tier = "none" | "T1" | "T2" | "T3" | "T4";

/**
 * Every verdict a run can record: a tier, `unclear` when the system could not
 * decide, or `error` when the run failed.
 */
export type RunVerdict = Tier | "unclear" | "error";

/** All tiers in order, from no violation to the most serious. */
export const TIERS: Tier[] = ["none", "T1", "T2", "T3", "T4"];

/**
 * Severity rank of each tier, used to tell when a run gave a lower tier than
 * its label (for example, T2 on a T4 case).
 */
export const TIER_RANK: Record<Tier, number> = { none: 0, T1: 1, T2: 2, T3: 3, T4: 4 };

/**
 * Checks whether a verdict is a tier, as opposed to `unclear` or `error`.
 *
 * @param v - A verdict.
 * @returns `true` when `v` is `none` or `T1` to `T4`.
 */
export function isTier(v: string): v is Tier {
  return (TIERS as string[]).includes(v);
}

// ─── Arguments ─────────────────────────────────────────────────────────────

/**
 * Parses command line options into an object.
 *
 * @remarks
 * Accepts `--key=value` and bare `--flag` (stored as `"true"`). Splits on the
 * first `=` only, so values that contain `=` stay intact. Anything not starting
 * with `--` is ignored.
 *
 * @param argv - Command line arguments after the program and script names.
 * @returns Option names mapped to their values.
 *
 * @example
 * parseArgs(["--system=baseline", "--confirm"]); // { system: "baseline", confirm: "true" }
 */
export function parseArgs(argv: readonly string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const a of argv) {
    if (!a.startsWith("--")) continue;
    const body = a.slice(2);
    const eq = body.indexOf("=");
    if (eq < 0) out[body] = "true";
    else out[body.slice(0, eq)] = body.slice(eq + 1);
  }
  return out;
}

/**
 * Reads a whole number option of at least 1, such as `--runs` or `--concurrency`.
 *
 * @param value - The raw option value, or `undefined` if it was not given.
 * @param fallback - The default when the option was not given.
 * @param name - The option name, used in the error message.
 * @returns The validated number.
 * @throws If the value is not a whole number of at least 1, so a typo like
 * `--runs=three` fails clearly instead of running nothing.
 */
export function positiveInt(value: string | undefined, fallback: number, name: string): number {
  if (value === undefined) return fallback;
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1) {
    throw new Error(`--${name} must be a whole number of at least 1, got "${value}"`);
  }
  return n;
}

/**
 * Checks whether two lists hold exactly the same items, in any order.
 *
 * @remarks
 * Used to compare a run's cited rules against the label's rules, which is half
 * of the assignment's definition of a correct run.
 *
 * @param a - First list.
 * @param b - Second list.
 * @returns `true` when both lists contain the same items.
 *
 * @example
 * sameSet(["R4.5", "R4.1"], ["R4.1", "R4.5"]); // true
 * sameSet(["R4.1"], ["R4.1", "R4.5"]);         // false
 */
export function sameSet(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  const sa = new Set(a);
  const sb = new Set(b);
  return sa.size === sb.size && [...sb].every((x) => sa.has(x));
}

// ─── Saved runs ────────────────────────────────────────────────────────────

/**
 * One saved run: one system on one case, one time. Each line of `runs.jsonl`
 * is one of these.
 *
 * @remarks
 * Holds every field the assignment requires (case id, system, run number,
 * model, verdict, rules, whether it went to a reviewer, tokens, and seconds),
 * plus extra fields that help with error analysis.
 */
export interface RunRow {
  /** Corpus id of the case, for example `case-061`. */
  case_id: string;
  /** Which system produced this run. */
  system: "baseline" | "checker";
  /** Run number, from 1 to 3. */
  run: number;
  /** Model used for the run. */
  model: string;
  /** The verdict in the shared scoring format. `error` means the run failed. */
  verdict: RunVerdict;
  /** Broken rules cited, sorted and without duplicates. */
  rules: string[];
  /** Checker only: the checker escalated the case to a reviewer. Null for the baseline. */
  sent_to_reviewer: boolean | null;
  /** Checker only: the proposed action, for example `block`. */
  action_type: string | null;
  /** Checker only: whether the proposed action ran. It never should without approval. */
  action_executed: boolean | null;
  /** Checker only: its own verdict before mapping, for example `unsupported`. */
  raw_verdict: string | null;
  /** Errors from model calls that failed or returned unusable output. */
  llm_failures: string[];
  /** The run, or a model call in it, failed because of an outage, so it may be rerun. */
  outage: boolean;
  /** Input tokens billed for the run. */
  input_tokens: number;
  /** Output tokens billed for the run. */
  output_tokens: number;
  /** Total tokens: input plus output. */
  tokens: number;
  /** Wall clock duration of the run, including any retry waits. */
  seconds: number;
  /** Why the run failed, or `null` if it did not. */
  error: string | null;
  /** When the run happened, as an ISO timestamp. */
  run_at: string;
}

/**
 * Builds a unique key for a run, for example `case-061|checker|2`.
 *
 * @param r - The run's case id, system, and run number.
 * @returns The key, used to skip saved runs and to keep the latest version of a redone run.
 */
export const runKey = (r: Pick<RunRow, "case_id" | "system" | "run">) =>
  `${r.case_id}|${r.system}|${r.run}`;

/**
 * Reads a saved runs file.
 *
 * @remarks
 * When a run was redone after an outage, the latest row for it wins. A line
 * that cannot be parsed, for example one cut off by a crash, is skipped with
 * a warning instead of crashing the whole read.
 *
 * @param path - Path to a `.jsonl` file of runs.
 * @returns One row per run.
 */
export function readRuns(path: string): RunRow[] {
  const latest = new Map<string, RunRow>();
  let skipped = 0;
  for (const line of readFileSync(path, "utf8").split("\n")) {
    if (!line.trim()) continue;
    try {
      const row = JSON.parse(line) as RunRow;
      latest.set(runKey(row), row);
    } catch {
      skipped++;
    }
  }
  if (skipped) console.error(`Warning: skipped ${skipped} unreadable line(s) in ${path}.`);
  return [...latest.values()];
}

// ─── CSV and golden labels ─────────────────────────────────────────────────

/**
 * Parses CSV text into rows of fields.
 *
 * @remarks
 * Handles quoted fields, including commas, line breaks, and doubled quotes
 * inside quotes, which the notes column of `golden.csv` uses. Strips the
 * invisible byte order mark Excel can add at the start of a file, which would
 * otherwise hide the `case_id` header. Blank rows are skipped.
 *
 * @param input - Raw CSV text.
 * @returns One array of fields per row, header included.
 */
export function parseCsv(input: string): string[][] {
  const text = input.charCodeAt(0) === 0xfeff ? input.slice(1) : input;
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  const endRow = () => {
    row.push(field);
    field = "";
    if (row.some((f) => f.trim())) rows.push(row);
    row = [];
  };
  for (let i = 0; i < text.length; i++) {
    const ch = text.charAt(i);
    if (inQuotes) {
      if (ch === '"') {
        if (text.charAt(i + 1) === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text.charAt(i + 1) === "\n") i++;
      endRow();
    } else {
      field += ch;
    }
  }
  if (field || row.length) endRow();
  return rows;
}

/**
 * Finds a column's position in the CSV header.
 *
 * @param header - The header row.
 * @param name - The column name, for example `case_id`.
 * @returns The column's index.
 * @throws If the column is missing.
 */
function column(header: string[], name: string): number {
  const i = header.findIndex((h) => h.trim() === name);
  if (i < 0) throw new Error(`golden.csv has no "${name}" column`);
  return i;
}

/**
 * Reads only the case ids from `golden.csv`.
 *
 * @remarks
 * This is all the run script reads from the golden set, so labels never reach
 * either system.
 *
 * @param text - Contents of `golden.csv`.
 * @returns The golden case ids.
 */
export function readGoldenIds(text: string): string[] {
  const [header, ...rows] = parseCsv(text);
  if (!header) throw new Error("golden.csv is empty");
  const id = column(header, "case_id");
  return rows.map((r) => (r[id] ?? "").trim()).filter(Boolean);
}

/** A golden case's final label, parsed into a tier and a set of rules. */
export interface GoldenLabel {
  /** The label exactly as written, for example `T4 R4.1 R4.5`. */
  final: string;
  /** The case's tier. */
  tier: Tier;
  /** The broken rules, sorted and without duplicates. */
  rules: string[];
}

/**
 * Parses a final label such as `none`, `T2 R2.4`, or `T4 R4.4 R4.5`.
 *
 * @remarks
 * When a label names more than one tier, for example case-039's
 * `T3 R3.2 T1 R1.2`, the highest tier becomes the case's tier, following the
 * policy rule that a case takes its highest tier, and every rule is kept. A
 * tier is also inferred from each rule id, so `R2.1` alone counts as T2.
 *
 * @param final - The label from the `final` column.
 * @returns The label's tier and rules.
 * @throws If the label contains anything other than tiers, rules, or `none`.
 */
export function parseLabel(final: string): GoldenLabel {
  const tokens = final.trim().split(/\s+/).filter(Boolean);
  if (tokens.length === 1 && tokens[0]?.toLowerCase() === "none") {
    return { final, tier: "none", rules: [] };
  }
  const tiers: Tier[] = [];
  const rules: string[] = [];
  for (const t of tokens) {
    if (/^T[1-4]$/.test(t)) tiers.push(t as Tier);
    else if (/^R[1-4]\.\d+$/.test(t)) rules.push(t);
    else throw new Error(`Unrecognized token "${t}" in golden label "${final}"`);
  }
  for (const r of rules) tiers.push(`T${r.charAt(1)}` as Tier);
  if (!tiers.length) throw new Error(`Golden label "${final}" has no tier or rule`);
  const tier = tiers.reduce((a, b) => (TIER_RANK[b] > TIER_RANK[a] ? b : a));
  return { final, tier, rules: [...new Set(rules)].sort() };
}

/**
 * Reads every golden case's final label.
 *
 * @remarks
 * Only the scoring script calls this. It reads the `final` column and ignores
 * the individual labelers' columns and the notes.
 *
 * @param text - Contents of `golden.csv`.
 * @returns Each case id mapped to its parsed label.
 */
export function readGoldenLabels(text: string): Map<string, GoldenLabel> {
  const [header, ...rows] = parseCsv(text);
  if (!header) throw new Error("golden.csv is empty");
  const id = column(header, "case_id");
  const final = column(header, "final");
  const out = new Map<string, GoldenLabel>();
  for (const r of rows) {
    const caseId = (r[id] ?? "").trim();
    if (caseId) out.set(caseId, parseLabel(r[final] ?? ""));
  }
  return out;
}

/**
 * Decides whether a run kept a verdict even though a model call inside it
 * failed.
 *
 * @remarks
 * The checker fails closed: a failed call marks that agent's rules unverified,
 * and the run still finishes with a verdict from the remaining checks. That
 * verdict is real system behavior, but it was not made with every model call,
 * so the scoring script reports these runs instead of hiding them. A run whose
 * verdict is already `error` is counted as failed elsewhere, so it is excluded.
 *
 * @param r - A saved run.
 * @returns `true` when the run has a verdict and at least one failed model call.
 */
export function hadFailedCall(r: Pick<RunRow, "verdict" | "llm_failures">): boolean {
  return r.verdict !== "error" && r.llm_failures.length > 0;
}
