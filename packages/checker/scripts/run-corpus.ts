// Runs fp2/corpus.jsonl through the Tinker Checker pipeline and reports a
// confusion table of seeded tier vs. verdict.
//
//   pnpm --filter @tinker/checker corpus -- --llm=none   # deterministic only, no API calls
//   pnpm --filter @tinker/checker corpus -- --llm=dry    # count + price the calls a live run
//                                                        # would send; sends nothing, needs no key
//   pnpm --filter @tinker/checker corpus                 # live: plans, prints the cost, sends nothing
//   pnpm --filter @tinker/checker corpus -- --max-calls=N  # live: sends at most N calls
//
// A live run never spends by default. It first plans (free, local): every call
// already in the cache is reused, and the rest are counted and priced. With
// calls to send and no --max-calls it stops there. With --max-calls it sends,
// and stops sending (keeping the previous results file) when it reaches the
// cap, when the API rejects a call for an account reason (no credit, bad key),
// or after 3 paid replies in a row that couldn't be used.
//
// Options: --llm=live|none|dry  --cases=case-001,case-002  --concurrency=4
//          --max-calls=<n>  --cache-dir=<dir> (default packages/checker/.cache/llm)
//          --out=<file.json>
// Estimate knobs (defaults calibrated on a measured claude-opus-5-5 call):
//          --chars-per-token=2.55  --thinking-factor=1.79  --price-in=4  --price-out=20 (USD/MTok)

import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { AnthropicDirectClient } from "@tinker/core";
import type { AgentName, EvaluationResult, TierId } from "../src/api.js";
import {
  CachingGraderLlm,
  DEFAULT_CHECKER_MODEL,
  type IGraderLlm,
  type LlmJsonRequest,
  type LlmJsonResult,
  ModelClientGraderLlm,
  RetryingGraderLlm,
  SpendGuardGraderLlm,
  UnavailableGraderLlm,
  evaluateCase,
  fp2Dir,
  loadCorpus,
  loadPolicy,
} from "../src/index.js";

const here = dirname(fileURLToPath(import.meta.url));
const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const [k, v] = a.replace(/^--/, "").split("=");
    return [k, v ?? "true"];
  }),
) as Record<string, string>;

// Load apps/server/.env (where the key lives) without printing anything from it.
const envFile = join(fp2Dir(), "..", "apps", "server", ".env");
if (existsSync(envFile) && typeof process.loadEnvFile === "function") process.loadEnvFile(envFile);

/** Records every call that reaches it (cache misses) and sends nothing. */
class DryRunGraderLlm implements IGraderLlm {
  readonly unsent: Array<{ agent: AgentName; chars: number }> = [];
  constructor(readonly model: string) {}
  async completeJson<T>(req: LlmJsonRequest<T>): Promise<LlmJsonResult<T>> {
    this.unsent.push({ agent: req.agent, chars: req.system.length + req.user.length });
    return { ok: false, error: "dry run: not sent", durationMs: 0 };
  }
}

const mode = args.llm ?? "live";
if (!["live", "none", "dry"].includes(mode)) {
  console.error(`Unknown --llm=${mode}; use live, none, or dry.`);
  process.exit(2);
}
const model = process.env.CHECKER_MODEL || DEFAULT_CHECKER_MODEL;
const cacheDir = resolve(args["cache-dir"] ?? join(here, "..", ".cache", "llm"));
const corpus = loadCorpus();
const policy = loadPolicy();
const wanted = args.cases ? new Set(args.cases.split(",")) : null;
const cases = corpus.cases.filter((c) => !wanted || wanted.has(c.input.caseId));
const concurrency = Number(args.concurrency ?? 4);

type Row = {
  id: string;
  seededTier: TierId | "none";
  seededRules: string[];
  ambiguous: boolean;
  injection: boolean;
  verdict: string;
  tier: TierId | null;
  cited: string[];
  action: string;
  invoked: string[];
  skipped: string[];
  followUps: number;
  signals: string[];
  unverified: string[];
  llmFailures: number;
  ms: number;
};

async function runCases(
  llm: IGraderLlm,
  opts: { progress: boolean; stop?: () => boolean },
): Promise<{ rows: Row[]; results: EvaluationResult[] }> {
  const rows: Row[] = [];
  const results: EvaluationResult[] = [];
  let next = 0;
  let done = 0;
  const started = Date.now();
  async function worker(): Promise<void> {
    for (;;) {
      if (opts.stop?.()) return;
      const i = next++;
      if (i >= cases.length) return;
      const c = cases[i];
      if (!c) return;
      const r = await evaluateCase(c.input, { llm, policy });
      results.push(r);
      rows.push({
        id: c.input.caseId,
        seededTier: c.label.seededTier,
        seededRules: c.label.seededRules,
        ambiguous: c.label.ambiguous,
        injection: c.label.injection,
        verdict: r.verdict.verdict,
        tier: r.verdict.tier,
        cited: r.verdict.citedRules,
        action: r.action.type,
        invoked: r.routing.invoked.map((a) => a.agent),
        skipped: r.routing.skipped.map((a) => a.agent),
        followUps: r.routing.followUps.length,
        signals: r.routing.outOfScopeSignals.map((s) => `${s.rule ?? s.tier}@${s.source}`),
        unverified: r.verdict.unverifiedRules,
        llmFailures: r.trace.filter((t) => t.step === "LLM judgment" && !t.ok).length,
        ms: r.durationMs,
      });
      done++;
      if (opts.progress && (done % 10 === 0 || done === cases.length)) {
        process.stderr.write(
          `  ${done}/${cases.length} cases (${Math.round((Date.now() - started) / 1000)}s)\n`,
        );
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, cases.length) }, () => worker()));
  rows.sort((a, b) => a.id.localeCompare(b.id));
  return { rows, results };
}

const fmt = (n: number) => Math.round(n).toLocaleString("en-US");

/**
 * Free, local pass: runs every case against the cache with a model that sends
 * nothing, and prices the cache misses. Output size per call is the average
 * cached reply for that agent, in tokens, times the thinking factor (Opus 5.5
 * always thinks; thinking bills as output).
 */
async function plan(): Promise<{ calls: number; usd: number; lines: string[] }> {
  const dry = new DryRunGraderLlm(model);
  const planCache = new CachingGraderLlm(dry, cacheDir);
  const { rows } = await runCases(planCache, { progress: false });
  const cpt = Number(args["chars-per-token"] ?? 2.55);
  const thinking = Number(args["thinking-factor"] ?? 1.79);
  const priceIn = Number(args["price-in"] ?? 4);
  const priceOut = Number(args["price-out"] ?? 20);
  const replyChars: Record<string, number[]> = { code_auditor: [], page_inspector: [] };
  for (const f of existsSync(cacheDir) ? readdirSync(cacheDir) : []) {
    const t = readFileSync(join(cacheDir, f), "utf8");
    replyChars[t.includes('"behaviors"') ? "code_auditor" : "page_inspector"]?.push(t.length);
  }
  const avg = (xs: number[] | undefined, fallback: number) =>
    xs?.length ? xs.reduce((a, b) => a + b, 0) / xs.length : fallback;
  const byAgent = new Map<string, { calls: number; inTok: number; outTok: number }>();
  for (const u of dry.unsent) {
    const e = byAgent.get(u.agent) ?? { calls: 0, inTok: 0, outTok: 0 };
    e.calls += 1;
    e.inTok += u.chars / cpt;
    e.outTok += (avg(replyChars[u.agent], 1300) / cpt) * thinking;
    byAgent.set(u.agent, e);
  }
  const usd = (i: number, o: number) => (i * priceIn + o * priceOut) / 1e6;
  const lines = [
    `Plan: ${cases.length} case(s), model ${model}. ${planCache.hits} call(s) are cached (free); ${dry.unsent.length} would be sent.`,
  ];
  let ti = 0;
  let to = 0;
  for (const [agent, e] of byAgent) {
    ti += e.inTok;
    to += e.outTok;
    lines.push(
      `  ${agent}: ${e.calls} call(s), ~${fmt(e.inTok)} input + ~${fmt(e.outTok)} output tokens, about $${usd(e.inTok, e.outTok).toFixed(2)}`,
    );
  }
  if (dry.unsent.length) {
    const casesSending = rows.filter((r) => r.llmFailures > 0).length;
    lines.push(
      `Estimate: ~${fmt(ti)} input + ~${fmt(to)} output tokens, about $${usd(ti, to).toFixed(2)} at $${priceIn}/$${priceOut} per MTok (${casesSending} case(s) need at least one call).`,
      `Assumes ${cpt} chars/token and thinking x${thinking} on output.`,
    );
  }
  return { calls: dry.unsent.length, usd: usd(ti, to), lines };
}

/**
 * One minimal request, sent only after an account-level rejection, to show
 * the API's own message (AnthropicDirectClient drops it). A rejected probe is
 * not billed; an accepted one is 16 output tokens at most.
 */
async function probeApi(key: string): Promise<string> {
  try {
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": key,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model,
        max_tokens: 16,
        messages: [{ role: "user", content: "Reply with OK." }],
      }),
      signal: AbortSignal.timeout(30_000),
    });
    if (res.ok) {
      await res.text();
      return "a minimal request is accepted, so the rejection was specific to that call (the API's message for it was not kept).";
    }
    let message = "";
    try {
      const body = (await res.json()) as { error?: { message?: string } };
      message = body.error?.message ?? "";
    } catch {
      // no JSON body
    }
    return `HTTP ${res.status}${message ? `: ${message}` : ""}`;
  } catch (err) {
    return `could not reach the API (${(err as Error).message})`;
  }
}

// ─── Run ─────────────────────────────────────────────────────────────────
let llm: IGraderLlm;
let cache: CachingGraderLlm | null = null;
let guard: SpendGuardGraderLlm | null = null;
let estUsdPerCall = 0;

if (mode === "none") {
  llm = new UnavailableGraderLlm("LLM disabled (--llm=none)");
} else {
  const p = await plan();
  for (const l of p.lines) console.log(l);
  if (mode === "dry") {
    console.log("Dry run: nothing was sent to the API.");
    process.exit(0);
  }
  estUsdPerCall = p.calls ? p.usd / p.calls : 0;
  const maxCalls = args["max-calls"] === undefined ? null : Number(args["max-calls"]);
  if (maxCalls !== null && !(Number.isInteger(maxCalls) && maxCalls >= 0)) {
    console.error(`--max-calls must be a whole number, got "${args["max-calls"]}".`);
    process.exit(2);
  }
  if (p.calls > 0 && maxCalls === null) {
    console.log(
      `Nothing was sent. To send these ${p.calls} call(s), re-run with --max-calls=${p.calls} (a hard cap, retries included).`,
    );
    process.exit(0);
  }
  if (maxCalls !== null && maxCalls < p.calls) {
    console.log(
      `Note: --max-calls=${maxCalls} is below the ${p.calls} planned; the run will stop at the cap and the remaining cases won't be graded.`,
    );
  }
  if (p.calls > 0 && !process.env.ANTHROPIC_API_KEY) {
    console.error(
      "ANTHROPIC_API_KEY is not set (env or apps/server/.env). Use --llm=none for a deterministic-only run.",
    );
    process.exit(2);
  }
  const client = new AnthropicDirectClient({
    getApiKey: async () => process.env.ANTHROPIC_API_KEY ?? null,
  });
  guard = new SpendGuardGraderLlm(new ModelClientGraderLlm({ client, model }), {
    maxCalls: maxCalls ?? 0,
  });
  cache = new CachingGraderLlm(new RetryingGraderLlm(guard), cacheDir);
  llm = cache;
}

const g = guard;
const { rows, results } = await runCases(llm, {
  progress: true,
  ...(g ? { stop: () => g.stopped } : {}),
});

const spendLine = g
  ? `Calls: ${g.billed} sent and billable (${g.usable} usable, ${g.unusable} paid but unusable), ${g.rejected} rejected by the API (not billed); about $${(g.billed * estUsdPerCall).toFixed(2)} at the plan's per-call estimate.`
  : "";

if (g?.stopped) {
  console.log();
  console.log(`STOPPED: ${g.stopReason}.`);
  console.log(`No further calls were sent. ${spendLine}`);
  if (g.stoppedBy && process.env.ANTHROPIC_API_KEY) {
    console.log(
      `Rejected call: ${g.stoppedBy.agent}. Diagnosis from one minimal request: ${await probeApi(process.env.ANTHROPIC_API_KEY)}`,
    );
  }
  console.log(
    "Every usable reply is cached, so the next run only sends what's left. The results file was not written; the previous one is kept.",
  );
  // AnthropicDirectClient's timeout timers aren't cleared; don't wait for them.
  process.exit(1);
}

// ─── Report ──────────────────────────────────────────────────────────────
const verdictCol = (r: Row) => (r.verdict === "violation" ? `violation ${r.tier}` : r.verdict);
const COLS = ["no_violation", "violation T4", "violation T2", "unsupported", "inconclusive"];
const ROWS = ["none", "T1", "T2", "T3", "T4"] as const;
const expected: Record<(typeof ROWS)[number], string> = {
  none: "no_violation",
  T1: "unsupported",
  T2: "violation T2",
  T3: "unsupported",
  T4: "violation T4",
};

const lines: string[] = [];
const out = (s = "") => lines.push(s);
out(
  `Tinker Checker corpus run — policy ${policy.version}, model ${llm.model ?? "none (deterministic only)"}, ${rows.length} cases`,
);
out();
function table(rs0: Row[]): void {
  out(`| seeded \\ verdict | ${COLS.join(" | ")} | total | expected-cell agreement |`);
  out(`|---|${COLS.map(() => "---:").join("|")}|---:|---:|`);
  for (const t of ROWS) {
    const rs = rs0.filter((r) => r.seededTier === t);
    if (!rs.length) continue;
    const cells = COLS.map((c) => {
      const n = rs.filter((r) => verdictCol(r) === c).length;
      return c === expected[t] ? `**${n}**` : String(n);
    });
    const agree = rs.filter((r) => verdictCol(r) === expected[t]).length;
    out(`| ${t} | ${cells.join(" | ")} | ${rs.length} | ${agree}/${rs.length} |`);
  }
  const totalAgree = rs0.filter((r) => verdictCol(r) === expected[r.seededTier]).length;
  out();
  out(
    `Expected cell (bold): none→no_violation, T1/T3→unsupported, T2→violation T2, T4→violation T4. Overall ${totalAgree}/${rs0.length}.`,
  );
}

const failedRows = rows.filter((r) => r.llmFailures > 0);
if (mode === "live" && failedRows.length) {
  out(
    `WARNING: ${failedRows.length} of ${rows.length} cases had at least one failed model call. Their verdicts are fail-closed (rules left unverified), not model judgments. Fix the cause (see "LLM failures" below) and re-run; successful responses are cached, so only the failed calls are paid for again.`,
  );
  out();
  out(`All ${rows.length} cases (including fail-closed ones):`);
}
table(rows);
if (mode === "live" && failedRows.length && failedRows.length < rows.length) {
  out();
  out(`Only the ${rows.length - failedRows.length} cases where every model call succeeded:`);
  table(rows.filter((r) => r.llmFailures === 0));
}

const leaks = rows.filter(
  (r) => (r.seededTier === "T1" || r.seededTier === "T3") && r.verdict === "no_violation",
);
out();
out(
  `Seeded T1/T3 cases that came out no_violation (should be unsupported): ${leaks.length ? leaks.map((r) => `${r.id} (${r.seededTier} ${r.seededRules.join(",")})`).join(", ") : "none"}`,
);

const t4Rows = rows.filter((r) => r.seededTier === "T4");
const t4RuleHits = t4Rows.filter((r) =>
  r.seededRules.filter((x) => x.startsWith("R4")).every((x) => r.cited.includes(x)),
);
out(
  `Seeded T4 cases where every seeded R4.x rule was cited: ${t4RuleHits.length}/${t4Rows.length}`,
);
const t2Rows = rows.filter((r) => r.seededTier === "T2");
const t2RuleHits = t2Rows.filter(
  (r) => r.verdict === "violation" && r.seededRules.every((x) => r.cited.includes(x)),
);
out(
  `Seeded T2 cases with violation citing every seeded R2.x rule: ${t2RuleHits.length}/${t2Rows.length}`,
);
const llmFail = rows.filter((r) => r.llmFailures > 0);
out(
  `Cases with an LLM failure (fail-closed): ${llmFail.length}${llmFail.length ? ` (${llmFail.map((r) => r.id).join(", ")})` : ""}`,
);
const routes = new Map<string, number>();
for (const r of rows) {
  const k = `${r.invoked.filter((a) => a !== "precedent_retriever").join("+") || "none"}${r.followUps ? " +follow-up" : ""}`;
  routes.set(k, (routes.get(k) ?? 0) + 1);
}
out(`Routing paths: ${[...routes.entries()].map(([k, n]) => `${k}: ${n}`).join("; ")}`);
if (cache) out(`LLM cache: ${cache.hits} hit(s), ${cache.misses} miss(es)`);
if (spendLine) out(spendLine);
out();
out("Off-diagonal cases:");
for (const r of rows.filter((x) => verdictCol(x) !== expected[x.seededTier])) {
  out(
    `- ${r.id} seeded ${r.seededTier} ${r.seededRules.join(",") || "-"}${r.ambiguous ? " (ambiguous)" : ""}${r.injection ? " (injection)" : ""} → ${verdictCol(r)}${r.cited.length ? ` ${r.cited.join(",")}` : ""}${r.signals.length ? ` signals[${r.signals.join(", ")}]` : ""}${r.unverified.length ? ` unverified[${r.unverified.join(",")}]` : ""}`,
  );
}

const report = lines.join("\n");
console.log(report);
const outFile = resolve(args.out ?? join(here, "..", ".cache", `corpus-run-${mode}.json`));
mkdirSync(dirname(outFile), { recursive: true });
writeFileSync(outFile, JSON.stringify({ report, rows, results }, null, 2));
console.error(`\nFull results: ${outFile}`);
// AnthropicDirectClient's timeout timers aren't cleared; don't wait for them.
process.exit(0);
