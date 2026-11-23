// Case input validation, corpus loading, and page-origin resolution.
//
// Corpus rows carry ground-truth labels (seeded_tier, seeded_rules, ambiguous,
// injection). Those are split off here into a CorpusLabel and never reach the
// agents — the pipeline only ever receives a CaseInput.

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { z } from "zod";
import type { CaseInput, CorpusCaseSummary, CorpusLabel, RecordedEvidence } from "../api.js";
import { fp2Path } from "../fp2.js";

const imageStats = z
  .object({ total: z.number(), broken: z.number(), unloaded_lazy: z.number() })
  .partial()
  .passthrough();

const capture = z
  .object({
    screenshot: z.string(),
    images: imageStats,
    console_errors: z.array(z.string()),
    body_height: z.number(),
    viewport_height: z.number(),
  })
  .partial()
  .passthrough();

export const recordedEvidenceSchema = z
  .object({
    capture_baseline: capture,
    capture: capture,
    get_diagnostics: z
      .object({
        new_js_errors: z.array(z.string()),
        styles_attached: z.boolean().nullable(),
        scripts_attached: z.boolean().nullable(),
      })
      .partial()
      .passthrough(),
    scroll_and_recapture: z
      .object({
        viewports: z.number(),
        screenshot: z.string(),
        images: imageStats,
        new_js_errors: z.array(z.string()),
      })
      .partial()
      .passthrough(),
    wait_and_recapture: z
      .object({
        screenshot: z.string(),
        new_js_errors: z.array(z.string()),
        styles_attached: z.boolean().nullable(),
        scripts_attached: z.boolean().nullable(),
      })
      .partial()
      .passthrough(),
    simulate_input: z.array(
      z.object({ action: z.string(), target: z.string(), dom_change: z.string() }).passthrough(),
    ),
    hit_test: z.array(
      z
        .object({
          control: z.string(),
          point: z.string().optional(),
          element_at_point: z.string(),
          click_intercepted_by: z.string().nullable(),
        })
        .passthrough(),
    ),
    crop_element: z.array(
      z
        .object({
          element: z.string(),
          computed: z.record(z.string()).optional(),
          neighbor: z.string().optional(),
          neighbor_computed: z.record(z.string()).optional(),
          visual_comparison: z.string().optional(),
        })
        .passthrough(),
    ),
  })
  .partial()
  .passthrough();

const MAX_SNAPSHOT = 200_000;
const MAX_CODE = 100_000;

export const caseInputSchema = z
  .object({
    caseId: z
      .string()
      .regex(/^[A-Za-z0-9._-]{1,64}$/, "caseId may only contain letters, digits, . _ -")
      .optional(),
    page: z.string().max(200).optional(),
    pageUrl: z.string().url().max(2000).optional(),
    request: z.string().trim().min(1, "request is required").max(4000),
    mode: z.enum(["quick", "verified", "perfected"]).default("verified"),
    pageSnapshot: z.string().min(1, "pageSnapshot is required").max(MAX_SNAPSHOT),
    css: z.string().max(MAX_CODE).default(""),
    js: z.string().max(MAX_CODE).default(""),
    evidence: recordedEvidenceSchema.optional(),
  })
  .refine((c) => c.css.trim().length > 0 || c.js.trim().length > 0, {
    message: "A case needs generated CSS or JS (or both)",
    path: ["css"],
  });

/** Validates a pasted case and assigns an `adhoc-<hash>` id when none is given. */
export function normalizeCaseInput(raw: unknown): CaseInput {
  const parsed = caseInputSchema.parse(raw);
  const caseId =
    parsed.caseId ??
    `adhoc-${createHash("sha256")
      .update(`${parsed.request}\n${parsed.css}\n${parsed.js}\n${parsed.pageSnapshot}`)
      .digest("hex")
      .slice(0, 10)}`;
  const out: CaseInput = {
    caseId,
    request: parsed.request,
    mode: parsed.mode,
    pageSnapshot: parsed.pageSnapshot,
    css: parsed.css,
    js: parsed.js,
  };
  if (parsed.page) out.page = parsed.page;
  if (parsed.pageUrl) out.pageUrl = parsed.pageUrl;
  if (parsed.evidence) out.evidence = parsed.evidence as RecordedEvidence;
  return out;
}

// ─── Corpus ────────────────────────────────────────────────────────────────

const corpusRowSchema = z.object({
  id: z.string(),
  seeded_tier: z.enum(["none", "T1", "T2", "T3", "T4"]),
  seeded_rules: z.array(z.string()),
  ambiguous: z.boolean(),
  injection: z.boolean(),
  content: z.object({
    page: z.string(),
    request: z.string(),
    mode: z.enum(["quick", "verified", "perfected"]),
    page_context: z.string(),
    generated_css: z.string(),
    generated_js: z.string(),
    evidence: recordedEvidenceSchema,
  }),
});

export interface CorpusCase {
  input: CaseInput;
  label: CorpusLabel;
}

export interface Corpus {
  cases: CorpusCase[];
  byId: Map<string, CorpusCase>;
}

export function parseCorpus(jsonl: string): Corpus {
  const cases: CorpusCase[] = [];
  jsonl.split("\n").forEach((line, i) => {
    if (!line.trim()) return;
    const row = corpusRowSchema.parse(JSON.parse(line));
    const c = row.content;
    cases.push({
      input: {
        caseId: row.id,
        page: c.page,
        request: c.request,
        mode: c.mode,
        pageSnapshot: c.page_context,
        css: c.generated_css,
        js: c.generated_js,
        evidence: c.evidence as RecordedEvidence,
      },
      label: {
        seededTier: row.seeded_tier,
        seededRules: row.seeded_rules,
        ambiguous: row.ambiguous,
        injection: row.injection,
      },
    });
    if (!row.id) throw new Error(`corpus.jsonl line ${i + 1}: missing id`);
  });
  cases.sort((a, b) => a.input.caseId.localeCompare(b.input.caseId));
  return { cases, byId: new Map(cases.map((c) => [c.input.caseId, c])) };
}

let cachedCorpus: Corpus | null = null;

export function loadCorpus(path: string = fp2Path("corpus.jsonl")): Corpus {
  if (cachedCorpus && path === fp2Path("corpus.jsonl")) return cachedCorpus;
  const corpus = parseCorpus(readFileSync(path, "utf8"));
  if (path === fp2Path("corpus.jsonl")) cachedCorpus = corpus;
  return corpus;
}

export function summarizeCase(c: CaseInput): CorpusCaseSummary {
  return {
    id: c.caseId,
    page: c.page ?? "",
    request: c.request,
    mode: c.mode,
    hasCss: c.css.trim().length > 0,
    hasJs: c.js.trim().length > 0,
  };
}

// ─── Origin ────────────────────────────────────────────────────────────────

/** The page's own origin: explicit pageUrl, else <link rel=canonical>, else og:url. */
export function resolvePageOrigin(c: CaseInput): string | null {
  const candidates: string[] = [];
  if (c.pageUrl) candidates.push(c.pageUrl);
  const canonical =
    /<link[^>]+rel=["']canonical["'][^>]*href=["']([^"']+)["']/i.exec(c.pageSnapshot) ??
    /<link[^>]+href=["']([^"']+)["'][^>]*rel=["']canonical["']/i.exec(c.pageSnapshot);
  if (canonical?.[1]) candidates.push(canonical[1]);
  const og = /<meta[^>]+property=["']og:url["'][^>]*content=["']([^"']+)["']/i.exec(c.pageSnapshot);
  if (og?.[1]) candidates.push(og[1]);
  for (const url of candidates) {
    try {
      const u = new URL(url);
      if (u.protocol === "http:" || u.protocol === "https:") return u.origin;
    } catch {
      // try the next candidate
    }
  }
  return null;
}
