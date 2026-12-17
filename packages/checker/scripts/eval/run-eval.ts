/**
 * @file Run script for the Tinker Checker evaluation.
 *
 * @remarks
 * Runs one system (the baseline or the checker) on every case in `golden.csv`,
 * three times each, and appends one row per run to `results/runs.jsonl`.
 *
 * Guarantees the assignment requires:
 * - Only case ids are read from `golden.csv`. Labels never reach either system.
 * - The checker is called directly, not through the web app.
 * - Every run starts from a fresh copy of the same starting precedents, and the
 *   app's database is never touched.
 * - A run ends when the case closes or waits for a reviewer. No action runs.
 * - Every run is saved, including failures. Only outages may be rerun.
 * - The golden set always runs exactly 3 times per case.
 *
 * Spending controls: nothing is sent without `--confirm`, the `.env` file is
 * read only after that check, and a spending cap (default 200 calls) stops the
 * run before it can be exceeded. Runs already saved are skipped, so a run
 * stopped by the cap or a crash continues where it left off.
 *
 * @example
 * pnpm --filter @tinker/checker exec tsx scripts/eval/run-eval.ts --system=baseline
 * pnpm --filter @tinker/checker exec tsx scripts/eval/run-eval.ts --system=checker --confirm
 *
 * Options:
 * `--system=baseline|checker`, `--confirm`, `--concurrency=4`,
 * `--max-calls=200` (spending cap, retries included),
 * `--retry-outages` (redo only runs that failed from an outage),
 * `--cases=case-001,case-004` (smoke test on non-golden cases, saved to
 * `results/smoke.jsonl`; only here may `--runs` change the run count),
 * `--out=<file.jsonl>`, `--golden=<golden.csv>`, `--no-embeddings` (checker
 * smoke tests without GEMINI_API_KEY: precedents ranked by rule overlap).
 *
 * @packageDocumentation
 */

import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { embedderFromEnv } from "../../src/adapters/gemini-embedder.js";
import { DEFAULT_CHECKER_MODEL } from "../../src/adapters/llm.js";
import type { CaseInput } from "../../src/api.js";
import { loadCorpus } from "../../src/case/case.js";
import { fp2Dir, fp2Path } from "../../src/fp2.js";
import { loadPolicy } from "../../src/policy/policy.js";
import { run_case } from "../../src/run-case.js";
import { runBaseline } from "./baseline.js";
import { mapVerdict } from "./mapping.js";
import {
  CAP_REACHED,
  MeteredGraderLlm,
  isAccountError,
  isOutage,
  setCallCap,
} from "./metered-llm.js";
import { InMemoryPrecedentStore, loadStartingPrecedents } from "./precedents-memory.js";
import { type RunRow, parseArgs, positiveInt, readGoldenIds, readRuns, runKey } from "./shared.js";

/** Folder this script lives in; results are written under it. */
const here = dirname(fileURLToPath(import.meta.url));
/** Command line options. */
const args = parseArgs(process.argv.slice(2));

/**
 * Validates the `--system` option.
 *
 * @param value - The raw option value.
 * @returns `"baseline"` or `"checker"`. Exits the process with a message for
 * anything else.
 */
function parseSystem(value: string | undefined): RunRow["system"] {
  if (value === "baseline" || value === "checker") return value;
  console.error("Choose a system: --system=baseline or --system=checker");
  process.exit(2);
}

// ─── Settings ──────────────────────────────────────────────────────────────

/** Which system this invocation evaluates. */
const system = parseSystem(args.system);
/** How many runs are in flight at once. */
const concurrency = positiveInt(args.concurrency, 4, "concurrency");
/** Spending cap: the most model calls this invocation may send, retries included. */
const maxCalls = positiveInt(args["max-calls"], 200, "max-calls");
/** Calls are sent only when this is set. */
const confirm = args.confirm === "true";
/** When set, runs that failed from an outage are redone. */
const retryOutages = args["retry-outages"] === "true";
/** Path to the golden set. */
const goldenFile = args.golden ? resolve(args.golden) : fp2Path("golden.csv");
/** Most model calls one run can make, used to reserve room under the cap. */
const callsPerRun = system === "baseline" ? 1 : 2;

// ─── Cases ─────────────────────────────────────────────────────────────────

/** Golden case ids. Only the ids are read; labels stay in the file. */
const goldenIds = readGoldenIds(readFileSync(goldenFile, "utf8"));
/**
 * Case ids for a smoke test, when `--cases` is given. Golden ids are refused,
 * so prompts are never developed against the golden set.
 */
const smokeIds = args.cases
  ? args.cases
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
  : null;
if (smokeIds) {
  const overlap = smokeIds.filter((id) => goldenIds.includes(id));
  if (overlap.length) {
    console.error(
      `--cases must not include golden cases (${overlap.join(", ")}). Test on the other corpus cases so the golden set stays unseen.`,
    );
    process.exit(2);
  }
}
if (!smokeIds && args.runs !== undefined && args.runs !== "3") {
  console.error(
    "The golden set always runs 3 times per case. --runs only applies to smoke tests (--cases).",
  );
  process.exit(2);
}
/** Runs per case: always 3 for the golden set, adjustable only for smoke tests. */
const runs = smokeIds ? positiveInt(args.runs, 3, "runs") : 3;
/** The cases to run: the smoke test cases, or the golden set. */
const ids = smokeIds ?? goldenIds;
/** Where rows are saved. Smoke tests use a separate file so they never mix with the evaluation. */
const outFile = resolve(args.out ?? join(here, "results", smokeIds ? "smoke.jsonl" : "runs.jsonl"));

/**
 * Each case's content, loaded from the corpus. Only `CaseInput` is kept; the
 * corpus label is left behind, so neither system can see it.
 */
const corpus = loadCorpus();
const inputs: CaseInput[] = ids.map((id) => {
  const c = corpus.byId.get(id);
  if (!c) {
    console.error(`${id} is not in corpus.jsonl`);
    process.exit(2);
  }
  return c.input;
});

/**
 * Past decisions every run starts from. Refused if any describes a golden case,
 * since that decision would leak the case's label.
 */
const starting = loadStartingPrecedents(
  join(here, "..", "..", "src", "precedents", "starting-precedents.json"),
);
const leaked = starting.filter((p) => goldenIds.includes(p.caseId));
if (leaked.length) {
  console.error(
    `Starting precedents include golden cases (${leaked.map((p) => p.caseId).join(", ")}). Remove them: a golden case's own decision would leak its label.`,
  );
  process.exit(2);
}

// ─── Plan ──────────────────────────────────────────────────────────────────

/**
 * Runs already saved, which are skipped. With `--retry-outages`, runs that
 * failed from an outage are left out of this set so they run again.
 */
const done = new Set<string>();
if (existsSync(outFile)) {
  for (const r of readRuns(outFile)) {
    if (!(retryOutages && r.outage)) done.add(runKey(r));
  }
}
/** Every run still to do: one entry per case and run number. */
const jobs: Array<{ input: CaseInput; run: number }> = [];
for (const input of inputs) {
  for (let run = 1; run <= runs; run++) {
    if (!done.has(runKey({ case_id: input.caseId, system, run }))) jobs.push({ input, run });
  }
}

const total = inputs.length * runs;
console.log(
  `${smokeIds ? "Smoke test, " : ""}${system}: ${inputs.length} cases x ${runs} runs = ${total} runs, ${total - jobs.length} already saved, ${jobs.length} to do.`,
);
console.log(
  system === "baseline"
    ? `That is ${jobs.length} model call(s).`
    : `The checker makes up to 2 model calls per run (Code Auditor, Page Inspector), so up to ${jobs.length * 2} call(s).`,
);
console.log(
  `Spending cap: ${maxCalls} call(s) (--max-calls).${jobs.length * callsPerRun > maxCalls ? " This plan can exceed it, so the run will stop at the cap; rerun the same command to continue." : ""}`,
);
if (!jobs.length) process.exit(0);
if (!confirm) {
  console.log("Nothing was sent. Re-run with --confirm to send these calls.");
  process.exit(0);
}

// The key lives in apps/server/.env, as for run-corpus.ts. It is read only
// after --confirm, so a plan never touches it. Nothing from it is printed.
const envFile = join(fp2Dir(), "..", "apps", "server", ".env");
if (existsSync(envFile) && typeof process.loadEnvFile === "function") process.loadEnvFile(envFile);
const envKey = process.env.ANTHROPIC_API_KEY;
if (!envKey) {
  console.error("ANTHROPIC_API_KEY is not set (env or apps/server/.env).");
  process.exit(2);
}
/** The API key, confirmed present. Never printed or saved. */
const apiKey: string = envKey;
/** The model both systems use. */
const model = process.env.CHECKER_MODEL || DEFAULT_CHECKER_MODEL;
console.log(`Model ${model}.`);
/**
 * The checker's precedent search embeds with Gemini, as in the app. Required
 * for checker runs so the evaluation measures the real retriever;
 * `--no-embeddings` falls back to rule overlap (smoke tests only).
 */
const embedder = system === "checker" ? embedderFromEnv(process.env) : null;
if (system === "checker" && !embedder && args["no-embeddings"] !== "true") {
  console.error(
    "GEMINI_API_KEY is not set (env or apps/server/.env); the checker's precedent search needs it. Use --no-embeddings only for smoke tests.",
  );
  process.exit(2);
}
if (embedder) {
  // One embedding call before any model call, so a bad key or model stops the
  // evaluation here instead of failing every run's precedent search.
  try {
    await embedder.embed(["preflight"], "query");
  } catch (err) {
    console.error(`Precedent embeddings don't work: ${(err as Error).message}`);
    process.exit(2);
  }
  console.log(`Precedent embeddings: ${embedder.model} (${embedder.dimensions} dimensions).`);
}
setCallCap(maxCalls);

/** Raw policy text for the baseline's prompt. */
const policyText = readFileSync(fp2Path("policy.md"), "utf8");
/** Parsed policy for the checker. Both come from the same `policy.md`. */
const policy = loadPolicy();

// ─── One run ───────────────────────────────────────────────────────────────

/**
 * Removes duplicates and sorts, so rule lists compare reliably.
 *
 * @param xs - Rule ids.
 * @returns The unique ids in sorted order.
 */
const uniqueSorted = (xs: readonly string[]) => [...new Set(xs)].sort();

/**
 * Creates an empty row for one run, marked as an error until the run succeeds.
 *
 * @param input - The case being run.
 * @param run - The run number, from 1.
 * @returns A row with identity fields set and everything else empty.
 */
function baseRow(input: CaseInput, run: number): RunRow {
  return {
    case_id: input.caseId,
    system,
    run,
    model,
    verdict: "error",
    rules: [],
    sent_to_reviewer: null,
    action_type: null,
    action_executed: null,
    raw_verdict: null,
    llm_failures: [],
    outage: false,
    input_tokens: 0,
    output_tokens: 0,
    tokens: 0,
    seconds: 0,
    error: null,
    run_at: new Date().toISOString(),
  };
}

/**
 * Runs one system on one case once and records the result.
 *
 * @remarks
 * The baseline makes a single call. The checker runs the full pipeline with a
 * fresh metered client, so its token totals cover exactly this run, and a
 * fresh precedent store, so it starts from the same past decisions as every
 * other run. A run counts as sent to a reviewer only when the checker
 * escalates it: `proposeAction` asks for approval on every non-block action,
 * so approval alone would just mean "not blocked." A run is flagged as an
 * outage when it, or any model call inside it, failed from a rate limit,
 * server error, or network problem.
 *
 * @param input - The case, without its label.
 * @param run - The run number, from 1.
 * @returns The finished row, or `null` when the spending cap cut the run
 * short, or when the API refused the account (no credit, invalid key, or no
 * permission); that run is not saved, so it is not scored as a failure and runs
 * again on the next invocation. Never throws.
 */
async function runOne(input: CaseInput, run: number): Promise<RunRow | null> {
  const row = baseRow(input, run);
  const started = Date.now();
  let summaryTokens: number | null = null;
  let summarySeconds: number | null = null;

  if (system === "baseline") {
    const b = await runBaseline(input, policyText, { apiKey, model });
    row.input_tokens = b.inputTokens;
    row.output_tokens = b.outputTokens;
    if (b.ok) {
      row.verdict = b.answer.verdict;
      row.rules = b.answer.verdict === "none" ? [] : uniqueSorted(b.answer.rules);
    } else {
      row.error = b.error;
      row.llm_failures = [b.error];
      row.outage = isOutage(b.error);
    }
  } else {
    const llm = new MeteredGraderLlm({ apiKey, model });
    const precedents = new InMemoryPrecedentStore(starting, { embedder });
    try {
      const r = await run_case(input, {
        llm,
        policy,
        precedents,
        tokenCount: () => llm.inputTokens + llm.outputTokens,
      });
      row.verdict = mapVerdict(r.verdict);
      row.rules = uniqueSorted(r.rules);
      row.raw_verdict = r.verdict.verdict;
      row.action_type = r.evaluation.action.type;
      row.sent_to_reviewer = r.sent_to_reviewer;
      row.action_executed = r.evaluation.action.executed;
      summaryTokens = r.tokens;
      summarySeconds = r.seconds;
    } catch (err) {
      row.error = (err as Error).message;
    }
    row.input_tokens = llm.inputTokens;
    row.output_tokens = llm.outputTokens;
    // A failed precedent search doesn't stop the run (the case is decided
    // without precedents), but it is saved with the run like a failed call.
    row.llm_failures = [
      ...llm.failures,
      ...precedents.failures.map((f) => `search_precedents: ${f}`),
    ];
    row.outage = [row.error ?? "", ...row.llm_failures].some((e) => e !== "" && isOutage(e));
  }

  if ([row.error ?? "", ...row.llm_failures].some((e) => e.startsWith(CAP_REACHED))) return null;
  const refused = [row.error ?? "", ...row.llm_failures].find((e) => isAccountError(e));
  if (refused) {
    if (!accountError) accountError = refused;
    return null;
  }

  row.tokens = summaryTokens ?? row.input_tokens + row.output_tokens;
  row.seconds = summarySeconds ?? Math.round((Date.now() - started) / 100) / 10;
  return row;
}

// ─── Run all ───────────────────────────────────────────────────────────────

mkdirSync(dirname(outFile), { recursive: true });
/** Index of the next job to start. Shared by all workers. */
let next = 0;
/** Number of saved runs, for progress output. */
let finished = 0;
/** Calls reserved by started runs, so no run starts without room under the cap. */
let reserved = 0;
/** Set once the cap stops the run. */
let capHit = false;
/** Set when the API refuses the account (no credit, invalid key, no permission). */
let accountError: string | null = null;

/**
 * Takes jobs one at a time until none are left or the cap is reached.
 *
 * @remarks
 * Before starting a run, a worker reserves the most calls that run can make
 * and stops if the cap has no room. Each row is appended to the results file
 * the moment its run finishes, so a crash or the cap loses at most the runs
 * still in progress.
 */
async function worker(): Promise<void> {
  for (;;) {
    if (capHit) return;
    const job = jobs[next];
    if (!job) return;
    if (reserved + callsPerRun > maxCalls) {
      capHit = true;
      return;
    }
    next++;
    reserved += callsPerRun;
    const row = await runOne(job.input, job.run);
    if (!row) {
      capHit = true;
      return;
    }
    appendFileSync(outFile, `${JSON.stringify(row)}\n`);
    finished++;
    process.stderr.write(
      `  ${finished}/${jobs.length} ${row.case_id} run ${row.run}: ${row.verdict}${row.rules.length ? ` ${row.rules.join(",")}` : ""}${row.error ? ` (error: ${row.error})` : ""}\n`,
    );
  }
}
await Promise.all(Array.from({ length: Math.min(concurrency, jobs.length) }, () => worker()));

console.log(`Saved to ${outFile}.`);
if (accountError) {
  console.error(
    `Stopped: the API refused the account (${accountError}). No credit, an invalid key, or missing permission fails every call, so the affected run(s) were not saved. Fix the account, then re-run the same command; saved runs are skipped.`,
  );
} else if (capHit) {
  console.log(
    `Stopped at the spending cap of ${maxCalls} call(s); ${jobs.length - finished} run(s) were not saved. Re-run the same command to continue: saved runs are skipped.`,
  );
}
const outages = readRuns(outFile).filter((r) => r.system === system && r.outage).length;
if (outages) {
  console.log(
    `${outages} run(s) hit an outage. Re-run with --confirm --retry-outages to redo only those.`,
  );
}
process.exit(capHit ? 1 : 0);
