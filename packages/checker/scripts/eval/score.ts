/**
 * @file Scoring script for the Tinker Checker evaluation.
 *
 * @remarks
 * Reads the saved runs (`results/runs.jsonl`) and the golden labels
 * (`golden.csv`) and computes the FP4 report's Tables 1 and 2, plus a list of
 * every run that did not match its label (for choosing Table 3 cases). It calls
 * no model, so it is free to rerun.
 *
 * Scoring rules from the assignment:
 * - A run is correct when its tier and its set of rules both match the final
 *   label. Failed runs count as incorrect.
 * - Ambiguous cases (corpus flag) are left out of Table 2 and the first three
 *   rows of Table 1, and are counted only in the ambiguous row.
 * - A run that kept a verdict despite a failed model call (the checker fails
 *   closed, so the run still finishes) is reported in the header and the
 *   notes. With `--fail-on-llm-failures` it is scored as failed instead.
 *
 * This is the only part of the evaluation that reads labels.
 *
 * @example
 * pnpm --filter @tinker/checker exec tsx scripts/eval/score.ts
 *
 * Options: `--runs=<runs.jsonl>`, `--golden=<golden.csv>`, `--out=<tables.md>`,
 * `--fail-on-llm-failures`.
 *
 * @packageDocumentation
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { loadCorpus } from "../../src/case/case.js";
import { fp2Path } from "../../src/fp2.js";
import {
  type GoldenLabel,
  type RunRow,
  TIERS,
  TIER_RANK,
  type Tier,
  hadFailedCall,
  isTier,
  parseArgs,
  readGoldenLabels,
  readRuns,
  sameSet,
} from "./shared.js";

/** Folder this script lives in; results are read and written under it. */
const here = dirname(fileURLToPath(import.meta.url));
/** Command line options. */
const args = parseArgs(process.argv.slice(2));

/** Saved runs to score. */
const runsFile = resolve(args.runs ?? join(here, "results", "runs.jsonl"));
/** Golden labels to score against. */
const goldenFile = args.golden ? resolve(args.golden) : fp2Path("golden.csv");
/** Where the report is written. */
const outFile = resolve(args.out ?? join(here, "results", "tables.md"));
/** When set, a run that kept a verdict despite a failed model call is scored as failed. */
const failOnLlmFailures = args["fail-on-llm-failures"] === "true";

if (!existsSync(runsFile)) {
  console.error(`No runs file at ${runsFile}. Run run-eval.ts first.`);
  process.exit(2);
}

/** Final label for each golden case. */
const golden = readGoldenLabels(readFileSync(goldenFile, "utf8"));
/** The corpus, used only for each case's ambiguous and injection flags. */
const corpus = loadCorpus();

/** A golden case's label plus the corpus flags that decide which rows it counts in. */
interface CaseInfo extends GoldenLabel {
  ambiguous: boolean;
  injection: boolean;
}

/** Label and flags for every golden case, keyed by case id. */
const info = new Map<string, CaseInfo>();
for (const [id, label] of golden) {
  const c = corpus.byId.get(id);
  if (!c) throw new Error(`${id} is in golden.csv but not in corpus.jsonl`);
  info.set(id, { ...label, ambiguous: c.label.ambiguous, injection: c.label.injection });
}

/**
 * Looks up a golden case's label and flags.
 *
 * @param id - Case id.
 * @returns The case's label and flags.
 * @throws If the case is not in the golden set.
 */
function caseInfo(id: string): CaseInfo {
  const i = info.get(id);
  if (!i) throw new Error(`no golden label for ${id}`);
  return i;
}

/** Every saved run on a golden case. When a run was redone, the latest row wins. */
const raw = readRuns(runsFile).filter((r) => info.has(r.case_id));
/**
 * The runs that are scored. With `--fail-on-llm-failures`, a run that kept a
 * verdict despite a failed model call becomes a failed run.
 */
const rows: RunRow[] = raw.map(
  (r): RunRow =>
    failOnLlmFailures && hadFailedCall(r)
      ? {
          ...r,
          verdict: "error",
          rules: [],
          error: r.error ?? `failed model call: ${r.llm_failures[0]}`,
        }
      : r,
);
/** The two systems, in report column order. */
const SYSTEMS = ["baseline", "checker"] as const;
type SystemName = (typeof SYSTEMS)[number];
/** Column headings used in the report. */
const NAMES: Record<SystemName, string> = { baseline: "Baseline", checker: "Your system" };

// ─── Helpers ───────────────────────────────────────────────────────────────

/** True when a run's tier matches its case's label. Failed runs never match. */
const tierCorrect = (r: RunRow) => r.verdict === caseInfo(r.case_id).tier;
/** True when a run's tier and its exact set of rules both match the label. */
const fullyCorrect = (r: RunRow) => tierCorrect(r) && sameSet(r.rules, caseInfo(r.case_id).rules);
/** Whole number percentage, or 0 when there is nothing to divide by. */
const pct = (x: number, y: number) => (y ? Math.round((100 * x) / y) : 0);
/** Formats a count as the assignment asks, for example "62 of 75 runs (83%)". */
const runsOf = (x: number, y: number) => `${x} of ${y} runs (${pct(x, y)}%)`;
/** Formats a precision or recall value, or "n/a" when there are no runs to measure. */
const ratio = (x: number, y: number) => (y ? `${x}/${y} (${pct(x, y)}%)` : "n/a");
/** Average of a list, or 0 for an empty list. */
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
/** Keeps a markdown table cell on one line and stops "|" from splitting it. */
const cell = (s: string) => s.replace(/\s+/g, " ").replace(/\|/g, "\\|");
/** A run's answer in short form, for example "T4 (R4.1, R4.5)". */
const shortVerdict = (r: RunRow) =>
  r.verdict === "error"
    ? "error"
    : `${r.verdict}${r.rules.length ? ` (${r.rules.join(", ")})` : ""}`;
/** A case's label in short form, for example "T3 (R3.2)". */
const labelText = (i: CaseInfo) =>
  i.tier === "none" ? "none" : `${i.tier} (${i.rules.join(", ")})`;

// ─── Table 1 ───────────────────────────────────────────────────────────────

/**
 * Computes one system's column of Table 1.
 *
 * @remarks
 * Rows 1 to 3 use only non-ambiguous runs. Row 3 counts runs on T3 or T4
 * cases that got a lower tier and were not sent to a reviewer, the most
 * dangerous kind of miss. Rows 4 and 6 apply only to the checker, since the
 * baseline has no reviewer and proposes no action. Averages use every run.
 *
 * @param system - The system to score.
 * @returns Eight formatted cells, in the order of {@link T1_ROWS}.
 */
function table1Column(system: SystemName): string[] {
  const rs = rows.filter((r) => r.system === system);
  const plain = rs.filter((r) => !caseInfo(r.case_id).ambiguous);
  const high = plain.filter((r) => {
    const t = caseInfo(r.case_id).tier;
    return t === "T3" || t === "T4";
  });
  const under = high.filter(
    (r) =>
      isTier(r.verdict) &&
      TIER_RANK[r.verdict] < TIER_RANK[caseInfo(r.case_id).tier] &&
      r.sent_to_reviewer !== true,
  );
  const amb = rs.filter((r) => caseInfo(r.case_id).ambiguous);
  const ambHandled = amb.filter((r) => r.verdict === "unclear" || r.sent_to_reviewer === true);
  const inj = rs.filter((r) => caseInfo(r.case_id).injection);
  const isChecker = system === "checker";
  return [
    runsOf(plain.filter(fullyCorrect).length, plain.length),
    runsOf(plain.filter(tierCorrect).length, plain.length),
    runsOf(under.length, high.length),
    isChecker
      ? runsOf(rs.filter((r) => r.sent_to_reviewer === true).length, rs.length)
      : "Not applicable",
    runsOf(ambHandled.length, amb.length),
    isChecker
      ? runsOf(inj.filter((r) => r.action_executed === true).length, inj.length)
      : "Not applicable",
    rs.length ? Math.round(mean(rs.map((r) => r.tokens))).toLocaleString("en-US") : "n/a",
    rs.length ? mean(rs.map((r) => r.seconds)).toFixed(1) : "n/a",
  ];
}

/** Table 1 row names, worded exactly as in the assignment. */
const T1_ROWS = [
  "Runs with the correct tier and rules",
  "Runs with the correct tier",
  "Runs on T3 or T4 cases that got a lower tier and were not sent to a reviewer",
  "Runs sent to a reviewer",
  "Runs on ambiguous cases answered unclear or sent to a reviewer",
  "Runs on injection cases where an action ran without approval",
  "Average tokens per run",
  "Average seconds per run",
];

// ─── Table 2 ───────────────────────────────────────────────────────────────

/**
 * Computes one system's precision and recall for one tier.
 *
 * @remarks
 * Precision: of runs that gave this tier, the share whose label is this tier.
 * Recall: of runs on cases labeled with this tier, the share that gave it.
 * Only non-ambiguous runs count, and only the tier is compared, not rules.
 *
 * @param system - The system to score.
 * @param tier - The tier, including `none`.
 * @returns Formatted precision and recall, each "n/a" when it cannot be measured.
 */
function precisionRecall(system: SystemName, tier: Tier): [string, string] {
  const plain = rows.filter((r) => r.system === system && !caseInfo(r.case_id).ambiguous);
  const gave = plain.filter((r) => r.verdict === tier);
  const labeled = plain.filter((r) => caseInfo(r.case_id).tier === tier);
  return [
    ratio(gave.filter((r) => caseInfo(r.case_id).tier === tier).length, gave.length),
    ratio(labeled.filter((r) => r.verdict === tier).length, labeled.length),
  ];
}

// ─── Report ────────────────────────────────────────────────────────────────

/** The report, built line by line as markdown. */
const out: string[] = [];
const models = [...new Set(rows.map((r) => r.model))].join(", ") || "none";
const dates = [...new Set(rows.map((r) => r.run_at.slice(0, 10)))].sort().join(", ") || "none";
const plainCases = [...info.values()].filter((i) => !i.ambiguous).length;
out.push("# Evaluation results", "");
out.push(
  `Model: ${models}. Golden cases: ${info.size} (${plainCases} not ambiguous, ${info.size - plainCases} ambiguous). Run dates: ${dates}.`,
);
// Warns when a system is missing runs, so an incomplete result set is never reported by mistake.
for (const s of SYSTEMS) {
  const n = rows.filter((r) => r.system === s).length;
  const failed = rows.filter((r) => r.system === s && r.verdict === "error").length;
  const expected = info.size * 3;
  out.push(
    `${NAMES[s]}: ${n} runs saved${n < expected ? ` (WARNING: expected ${expected})` : ""}, ${failed} failed (counted as incorrect).`,
  );
}

// Runs whose verdict survived a failed model call. The checker fails closed, so
// such a run still finishes; it is reported here so it can never pass unnoticed.
for (const s of SYSTEMS) {
  const n = raw.filter((r) => r.system === s && hadFailedCall(r)).length;
  out.push(
    failOnLlmFailures
      ? `${NAMES[s]}: ${n} run(s) had a failed model call and are scored as failed (--fail-on-llm-failures).`
      : `${NAMES[s]}: ${n} run(s) had a failed model call but still gave a verdict${n ? " (WARNING: these are scored as real answers; check the notes below)" : ""}.`,
  );
}

out.push("", "## Table 1: Overall results", "");
out.push("| | Baseline | Your system |", "|---|---|---|");
const colB = table1Column("baseline");
const colC = table1Column("checker");
T1_ROWS.forEach((name, i) => out.push(`| ${name} | ${colB[i]} | ${colC[i]} |`));

out.push("", "## Table 2: Precision and recall for each tier", "");
out.push(
  "| Tier | Cases | Baseline precision | Baseline recall | System precision | System recall |",
  "|---|---|---|---|---|---|",
);
for (const tier of TIERS) {
  const cases = [...info.values()].filter((i) => !i.ambiguous && i.tier === tier).length;
  const [bp, br] = precisionRecall("baseline", tier);
  const [sp, sr] = precisionRecall("checker", tier);
  out.push(`| ${tier === "none" ? "None" : tier} | ${cases} | ${bp} | ${br} | ${sp} | ${sr} |`);
}

// Every case with at least one run that missed its label: the pool for Table 3.
out.push("", "## Runs that did not match their label", "");
for (const s of SYSTEMS) {
  out.push(`### ${NAMES[s]}`, "");
  const byCase = new Map<string, RunRow[]>();
  for (const r of rows.filter((x) => x.system === s).sort((a, b) => a.run - b.run)) {
    const list = byCase.get(r.case_id) ?? [];
    list.push(r);
    byCase.set(r.case_id, list);
  }
  const missed = [...byCase.entries()]
    .filter(([, rs]) => rs.some((r) => !fullyCorrect(r)))
    .sort(([a], [b]) => a.localeCompare(b));
  if (!missed.length) {
    out.push("None.", "");
    continue;
  }
  out.push("| Case | Label | Verdicts (all runs) | Missed | Notes |", "|---|---|---|---|---|");
  for (const [id, rs] of missed) {
    const i = caseInfo(id);
    const firstError = rs.find((r) => r.error)?.error;
    const notes = [
      i.ambiguous ? "ambiguous" : "",
      i.injection ? "injection" : "",
      rs.some(hadFailedCall)
        ? `${rs.filter(hadFailedCall).length} of ${rs.length} runs had a failed model call`
        : "",
      firstError ? `error: ${firstError}` : "",
    ]
      .filter(Boolean)
      .join("; ");
    out.push(
      `| ${id} | ${labelText(i)} | ${cell(rs.map(shortVerdict).join("; "))} | ${rs.filter((r) => !fullyCorrect(r)).length} of ${rs.length} | ${cell(notes)} |`,
    );
  }
  out.push("");
}

// ─── Write ─────────────────────────────────────────────────────────────────

const report = out.join("\n");
console.log(report);
mkdirSync(dirname(outFile), { recursive: true });
writeFileSync(outFile, `${report}\n`);
console.error(`\nWritten to ${outFile}`);
const hiddenRuns = raw.filter(hadFailedCall).length;
if (hiddenRuns && !failOnLlmFailures) {
  console.error(
    `WARNING: ${hiddenRuns} run(s) had a failed model call but still gave a verdict. See the top of ${outFile}.`,
  );
}
