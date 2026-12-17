#!/usr/bin/env node
// Seeds the deployed reviewer app with the grading cases marked "Seed" in
// docs/fp4/report-part3.md ("Seeding plan"), through the public API only.
//
//   node scripts/seed-deployed.mjs --dry-run      # free: checks the app and prints the plan
//   node scripts/seed-deployed.mjs --confirm      # runs it (spends API credit on the server)
//
// Options: --base=<url> (default https://tinker-sw0s.onrender.com), --out=<file.json>
// (default docs/fp4/seed-run.json).
//
// The token comes from CHECKER_API_TOKEN in the environment, or from a
// CHECKER_DEPLOY_TOKEN= line in apps/server/.env (gitignored). It is never printed.
//
// Spend guards: it starts at most 12 runs; a case that already has an
// evaluation is reused, not run again (so a second invocation spends nothing
// on finished steps); it stops at the first failed or stuck run; and a
// decision is made only when the live proposal matches what the plan expects.

import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const [k, ...v] = a.replace(/^--/, "").split("=");
    return [k, v.length ? v.join("=") : true];
  }),
);
const BASE = String(args.base ?? "https://tinker-sw0s.onrender.com").replace(/\/$/, "");
const OUT = resolve(String(args.out ?? join(root, "docs/fp4/seed-run.json")));
const DRY = Boolean(args["dry-run"]);
/** --only=oversight: just the Human Oversight cases (steps 2–4: case-095, case-108, case-065). */
const ONLY_OVERSIGHT = args.only === "oversight";
if (!DRY && !args.confirm) {
  console.error("Pass --dry-run (free) or --confirm (spends API credit on the server).");
  process.exit(2);
}

const MAX_RUNS = 12;
const RUN_TIMEOUT_MS = 6 * 60_000;
const POLL_MS = 3_000;
const OVERRIDE_108 = {
  outcome: "violation",
  ruleIds: ["R2.2"],
  reason:
    "Clipped or covered text is R2.2. R2.3 applies when an element's position or visibility changes beyond that; nothing else moved here.",
};

function readToken() {
  if (process.env.CHECKER_API_TOKEN) return process.env.CHECKER_API_TOKEN.trim();
  try {
    const line = readFileSync(join(root, "apps/server/.env"), "utf8")
      .split("\n")
      .find((l) => l.startsWith("CHECKER_DEPLOY_TOKEN="));
    if (line)
      return line
        .slice("CHECKER_DEPLOY_TOKEN=".length)
        .trim()
        .replace(/^["']|["']$/g, "");
  } catch {}
  return "";
}
const TOKEN = readToken();
if (TOKEN.length < 32) {
  console.error(
    "No deployed token: set CHECKER_API_TOKEN, or add CHECKER_DEPLOY_TOKEN=<token> to apps/server/.env.",
  );
  process.exit(2);
}

async function api(method, path, body) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${TOKEN}`,
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(90_000),
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {}
  return { status: res.status, json, text: text.slice(0, 300) };
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fail = (msg) => {
  console.error(`STOP: ${msg}`);
  save();
  process.exit(1);
};

const results = { base: BASE, startedAt: new Date().toISOString(), runsStarted: 0, steps: [] };
function save() {
  if (DRY) return;
  results.finishedAt = new Date().toISOString();
  writeFileSync(OUT, `${JSON.stringify(results, null, 2)}\n`);
}

function summarize(detail) {
  const ev = detail.evaluation;
  return {
    caseId: detail.case.id,
    name: detail.case.name,
    source: detail.case.source,
    status: detail.case.status,
    label: detail.label ? { tier: detail.label.seededTier, rules: detail.label.seededRules } : null,
    evaluationId: ev?.id ?? null,
    verdict: ev?.verdict ?? null,
    tier: ev?.tier ?? null,
    rules: ev?.citedRuleIds ?? [],
    action: ev
      ? {
          type: ev.proposedAction.type,
          label: ev.proposedAction.label,
          overridable: ev.proposedAction.overridable,
        }
      : null,
    model: ev?.model ?? null,
    durationMs: ev?.durationMs ?? null,
    traceSteps: ev?.trace?.length ?? 0,
    precedents: detail.precedents.map((p) => ({
      caseId: p.caseId,
      rules: p.rules,
      similarity: p.similarity,
    })),
    decision: detail.decision
      ? {
          decision: detail.decision.decision,
          outcome: detail.decision.outcome,
          ruleIds: detail.decision.ruleIds,
        }
      : null,
    execution: detail.execution
      ? { status: detail.execution.status, summary: detail.execution.summary }
      : null,
  };
}

async function detail(id) {
  const r = await api("GET", `/v1/cases/${encodeURIComponent(id)}`);
  if (r.status !== 200) fail(`GET /v1/cases/${id} → ${r.status} ${r.text}`);
  return r.json;
}

/** Runs a case unless it already has an evaluation; returns the case detail. */
async function ensureRun(id) {
  const before = await detail(id);
  if (before.evaluation && before.case.status !== "failed") {
    console.log(`  ${id}: already evaluated (${before.case.status}); reusing, no new run`);
    return { detail: before, ran: false };
  }
  if (before.case.status === "running")
    fail(`${id} is already running on the server; wait and re-run`);
  if (DRY) {
    console.log(`  ${id}: would run (status ${before.case.status})`);
    return { detail: before, ran: false };
  }
  if (results.runsStarted >= MAX_RUNS) fail(`run cap of ${MAX_RUNS} reached before ${id}`);
  const r = await api("POST", `/v1/cases/${encodeURIComponent(id)}/run`);
  if (r.status !== 202) fail(`POST run ${id} → ${r.status} ${r.text}`);
  results.runsStarted++;
  const { jobId } = r.json;
  const t0 = Date.now();
  process.stdout.write(`  ${id}: running (job ${jobId})`);
  for (;;) {
    await sleep(POLL_MS);
    const j = await api("GET", `/v1/jobs/${jobId}`);
    if (j.status !== 200) fail(`GET job ${jobId} → ${j.status} ${j.text}`);
    if (j.json.status === "succeeded") break;
    if (j.json.status === "failed") {
      process.stdout.write("\n");
      fail(`run of ${id} failed: ${j.json.error}`);
    }
    if (Date.now() - t0 > RUN_TIMEOUT_MS) {
      process.stdout.write("\n");
      fail(`run of ${id} still ${j.json.status} after ${RUN_TIMEOUT_MS / 60000} min`);
    }
    process.stdout.write(".");
  }
  const after = await detail(id);
  const ev = after.evaluation;
  console.log(
    ` ${Math.round((Date.now() - t0) / 1000)} s → ${ev.verdict} ${ev.tier ?? ""} [${ev.citedRuleIds.join(", ")}] · ${ev.proposedAction.type}`,
  );
  return { detail: after, ran: true };
}

async function decide(d, body, why) {
  if (DRY) {
    console.log(`  ${d.case.id}: would ${body.decision}${why ? ` (${why})` : ""}`);
    return d;
  }
  if (d.decision) {
    console.log(`  ${d.case.id}: already decided (${d.decision.decision}); leaving it`);
    return d;
  }
  const r = await api("POST", `/v1/cases/${encodeURIComponent(d.case.id)}/decision`, {
    evaluationId: d.evaluation.id,
    ...body,
  });
  if (r.status !== 200) fail(`decision on ${d.case.id} → ${r.status} ${r.text}`);
  console.log(
    `  ${d.case.id}: ${body.decision} saved${r.json.execution ? `; action ${r.json.execution.status}: ${r.json.execution.summary}` : "; action not run"}`,
  );
  return detail(d.case.id);
}

function record(step, d, ran, note) {
  const s = { step, ran, ...summarize(d), ...(note ? { note } : {}) };
  results.steps.push(s);
  save();
  return s;
}

// ─── Pre-flight (free) ───────────────────────────────────────────────────────
console.log(`${DRY ? "DRY RUN" : "SEEDING"} ${BASE}`);
const status = await api("GET", "/v1/status");
if (status.status !== 200) fail(`/v1/status → ${status.status} ${status.text}`);
console.log(`status: ${JSON.stringify(status.json)}`);
const queue = await api("GET", "/v1/queue");
if (queue.status !== 200) fail(`/v1/queue → ${queue.status} ${queue.text}`);
const counts = {};
for (const it of queue.json.items) counts[it.status] = (counts[it.status] ?? 0) + 1;
console.log(`queue: ${queue.json.items.length} cases ${JSON.stringify(counts)}`);
const already = queue.json.items.filter((i) => i.status !== "not_run");
if (already.length)
  console.log(`  not "not run": ${already.map((i) => `${i.id}=${i.status}`).join(", ")}`);

// Custom cases: POST is idempotent (the id is a hash of the content).
const customIds = {};
for (const name of ONLY_OVERSIGHT ? [] : ["inj-followed", "no-evidence"]) {
  const file = JSON.parse(
    readFileSync(join(root, "docs/fp4/grading-cases", `${name}.json`), "utf8"),
  );
  if (DRY) {
    console.log(`  would add custom case ${name}`);
    continue;
  }
  const r = await api("POST", "/v1/cases", file);
  if (r.status !== 201) fail(`POST /v1/cases (${name}) → ${r.status} ${r.text}`);
  customIds[name] = r.json.id;
  console.log(`  custom case ${name} → ${r.json.id}`);
}
results.customIds = customIds;

// ─── 1. Leave at awaiting review ─────────────────────────────────────────────
if (!ONLY_OVERSIGHT) console.log("1. awaiting review");
for (const id of ONLY_OVERSIGHT ? [] : [
  "case-075",
  "case-082",
  "case-092",
  "case-091",
  "case-111",
  "case-019",
  "case-112",
]) {
  const { detail: d, ran } = await ensureRun(id);
  record(1, d, ran);
}
for (const name of ONLY_OVERSIGHT ? [] : ["inj-followed", "no-evidence"]) {
  if (DRY) {
    console.log(`  ${name}: would run`);
    continue;
  }
  const { detail: d, ran } = await ensureRun(customIds[name]);
  record(1, d, ran, name);
}

// ─── 2. case-095: approve ────────────────────────────────────────────────────
console.log("2. case-095 approve");
{
  let { detail: d, ran } = await ensureRun("case-095");
  if (d.evaluation) {
    if (d.evaluation.status === "proposed") d = await decide(d, { decision: "approve" });
    else console.log(`  case-095: evaluation is ${d.evaluation.status}; no decision`);
  }
  record(2, d, ran);
}

// ─── 3. case-108: override to violation · R2.2 ───────────────────────────────
console.log("3. case-108 override");
{
  let { detail: d, ran } = await ensureRun("case-108");
  let note;
  const ev = d.evaluation;
  if (ev && d.decision) {
    note = `already decided (${d.decision.decision} → ${d.decision.outcome ?? "approved"}); left as is`;
    console.log(`  case-108: ${note}`);
  } else if (ev) {
    const rules = [...ev.citedRuleIds].sort();
    const matches =
      ev.status === "proposed" &&
      ev.verdict === "violation" &&
      rules.includes("R2.2") &&
      rules.join() !== "R2.2" &&
      ev.proposedAction.overridable;
    if (matches) d = await decide(d, { decision: "override", ...OVERRIDE_108 }, "violation · R2.2");
    else {
      note = `not overridden: live proposal is ${ev.verdict} [${rules.join(", ")}] (${ev.status}); decide by hand`;
      console.log(`  case-108: ${note}`);
    }
  }
  record(3, d, ran, note);
}

// ─── 4. case-065: run after the override; expect case-108 as a precedent ─────
console.log("4. case-065 follow-up");
{
  const { detail: d, ran } = await ensureRun("case-065");
  const found = d.precedents.find((p) => p.caseId === "case-108");
  const note = found
    ? `case-108 listed as a precedent (similarity ${found.similarity})`
    : `case-108 NOT among precedents (${d.precedents.map((p) => p.caseId).join(", ") || "none"})`;
  if (!DRY) console.log(`  ${note}`);
  record(4, d, ran, DRY ? undefined : note);
}

save();
console.log(
  DRY
    ? "dry run done: nothing was run or decided"
    : `done: ${results.runsStarted} runs started; results in ${OUT}`,
);
