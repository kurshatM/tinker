/**
 * @file Builds src/precedents/starting-precedents.json: the past decisions the
 * app and the evaluation start from.
 *
 * @remarks
 * Selection is mechanical, so it can't be tuned on golden-set results: corpus
 * cases NOT in golden.csv, in id order; for every policy rule the first such
 * case whose label cites it, plus the first three cases labelled "none". Only
 * golden.csv's case ids are read (to exclude them), never its labels.
 *
 * Each precedent records the case's corpus label as the team's decision, a
 * short case description built from the request and static_scan facts (never
 * page text), and, with --embed, the Gemini embedding of the stored text so a
 * run only has to embed its query.
 *
 * @example
 * pnpm --filter @tinker/checker exec tsx scripts/build-starting-precedents.ts            # print the plan
 * pnpm --filter @tinker/checker exec tsx scripts/build-starting-precedents.ts --write    # write without embeddings
 * pnpm --filter @tinker/checker exec tsx scripts/build-starting-precedents.ts --write --embed
 *
 * --embed needs GEMINI_API_KEY (env or apps/server/.env). It embeds only precedents whose
 * text or model changed (one batch call); unchanged ones keep their stored vector, so
 * --write alone never drops or recomputes embeddings. The file keeps each embedding on
 * one line; biome.json leaves it unformatted.
 *
 * @packageDocumentation
 */

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { embedderFromEnv } from "../src/adapters/gemini-embedder.js";
import { buildContext, route } from "../src/agents/supervisor.js";
import { type CorpusCase, loadCorpus } from "../src/case/case.js";
import { fp2Dir, fp2Path } from "../src/fp2.js";
import { getRule, loadPolicy } from "../src/policy/policy.js";
import { describeCase, documentText } from "../src/precedents/precedents.js";
import {
  type StartingPrecedent,
  parseStartingPrecedents,
  startingDocument,
} from "../src/precedents/starting.js";
import { readGoldenIds } from "./eval/shared.js";

const here = dirname(fileURLToPath(import.meta.url));
const out = join(here, "..", "src", "precedents", "starting-precedents.json");
const flags = new Set(process.argv.slice(2));
const NONE_COUNT = 3;

const policy = loadPolicy();
const corpus = loadCorpus();
const golden = new Set(readGoldenIds(readFileSync(fp2Path("golden.csv"), "utf8")));
const pool = corpus.cases
  .filter((c) => !golden.has(c.input.caseId) && c.label)
  .sort((a, b) => a.input.caseId.localeCompare(b.input.caseId, undefined, { numeric: true }));

const picked: CorpusCase[] = [];
const pick = (c: CorpusCase | undefined) => {
  if (c && !picked.includes(c)) picked.push(c);
};
for (const rule of policy.rules) {
  pick(pool.find((c) => c.label?.seededRules.includes(rule.id) && !picked.includes(c)));
}
for (const c of pool.filter((x) => x.label?.seededTier === "none").slice(0, NONE_COUNT)) pick(c);

function toStarting(c: CorpusCase): StartingPrecedent {
  const label = c.label!;
  const ctx = buildContext(c.input, policy);
  const { features } = route(ctx).routing;
  const violation = label.seededTier !== "none";
  const rules = [...label.seededRules].sort();
  const reason = violation
    ? `Team decision on a development case (corpus label, not in the golden set): ${rules
        .map((r) => `${r} (${getRule(policy, r).title})`)
        .join(", ")} broken.`
    : "Team decision on a development case (corpus label, not in the golden set): no rule broken; the change does what was asked.";
  return {
    caseId: c.input.caseId,
    outcome: violation ? "violation" : "no_violation",
    tier: violation ? (label.seededTier as StartingPrecedent["tier"]) : null,
    rules,
    reason,
    caseSummary: describeCase({
      request: c.input.request,
      mode: c.input.mode,
      site: ctx.pageOrigin,
      features,
      jsLines: c.input.js.trim() ? c.input.js.split("\n").length : 0,
    }),
    request: c.input.request,
    site: ctx.pageOrigin,
  };
}

const precedents = picked.map(toStarting);
const leaked = precedents.filter((p) => golden.has(p.caseId));
if (leaked.length)
  throw new Error(`golden case selected: ${leaked.map((p) => p.caseId).join(", ")}`);

console.log(`${precedents.length} starting precedents from ${pool.length} non-golden cases:`);
for (const p of precedents) {
  console.log(
    `  ${p.caseId}  ${p.outcome}${p.tier ? ` ${p.tier}` : ""} ${p.rules.join(", ")}  — ${p.request}`,
  );
}
const uncovered = policy.rules.filter((r) => !precedents.some((p) => p.rules.includes(r.id)));
if (uncovered.length)
  console.log(`No non-golden case cites: ${uncovered.map((r) => r.id).join(", ")}`);

// A stored vector is kept while its text and model are unchanged, so
// rewriting the file never needs an API call; --embed fills in the rest.
const stored = new Map<string, StartingPrecedent>();
if (existsSync(out)) {
  for (const p of parseStartingPrecedents(JSON.parse(readFileSync(out, "utf8"))))
    stored.set(p.caseId, p);
}
for (const p of precedents) {
  const old = stored.get(p.caseId);
  if (
    old?.embedding &&
    old.embeddingModel &&
    documentText(startingDocument(old)) === documentText(startingDocument(p))
  ) {
    p.embeddingModel = old.embeddingModel;
    p.embedding = old.embedding;
  }
}

if (flags.has("--embed")) {
  const envFile = join(fp2Dir(), "..", "apps", "server", ".env");
  if (existsSync(envFile) && typeof process.loadEnvFile === "function")
    process.loadEnvFile(envFile);
  const embedder = embedderFromEnv(process.env);
  if (!embedder) {
    console.error("GEMINI_API_KEY is not set (env or apps/server/.env).");
    process.exit(2);
  }
  const todo = precedents.filter((p) => p.embeddingModel !== embedder.model || !p.embedding);
  if (todo.length) {
    const vectors = await embedder.embed(
      todo.map((p) => documentText(startingDocument(p))),
      "document",
    );
    todo.forEach((p, i) => {
      p.embeddingModel = embedder.model;
      p.embedding = (vectors[i] as number[]).map((x) => Math.round(x * 1e6) / 1e6);
    });
  }
  console.log(
    `Embedded ${todo.length} with ${embedder.model} (${embedder.dimensions} dimensions); ${precedents.length - todo.length} reused.`,
  );
}
const missing = precedents.filter((p) => !p.embedding).length;
if (missing) console.log(`${missing} precedent(s) have no embedding; run with --embed.`);

/** Two-space JSON with each embedding on one line, so a precedent fits on one screen. */
function format(list: StartingPrecedent[]): string {
  const items = list.map((p) => {
    const { embedding, ...rest } = p;
    let text = JSON.stringify(embedding ? { ...rest, embedding: "@EMBEDDING@" } : rest, null, 2);
    if (embedding) text = text.replace('"@EMBEDDING@"', JSON.stringify(embedding));
    return text.replace(/^/gm, "  ");
  });
  return `[\n${items.join(",\n")}\n]\n`;
}

if (flags.has("--write")) {
  writeFileSync(out, format(precedents));
  console.log(`Wrote ${out}`);
} else {
  console.log("Nothing written. Re-run with --write (and --embed to precompute embeddings).");
}
