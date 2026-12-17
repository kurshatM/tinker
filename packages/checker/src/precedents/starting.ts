// The team's starting precedents: past decisions both the app and the
// evaluation begin with. Built by scripts/build-starting-precedents.ts from
// corpus cases that are NOT in the golden set (the evaluation refuses to start
// otherwise), with optional precomputed embeddings so a run needn't embed them.
//
// Bundled as a JSON import, so the server's esbuild bundle carries it.

import { z } from "zod";
import type { PrecedentDocument } from "./precedents.js";
import raw from "./starting-precedents.json" with { type: "json" };

const tier = z.enum(["T1", "T2", "T3", "T4"]);

export const startingPrecedentSchema = z.object({
  caseId: z.string().min(1),
  outcome: z.enum(["no_violation", "violation", "unsupported", "inconclusive"]),
  tier: tier.nullable(),
  rules: z.array(z.string()),
  reason: z.string().min(1),
  caseSummary: z.string().min(1),
  request: z.string(),
  site: z.string().nullable(),
  /** Unit vector of documentText(...) by `embeddingModel`. */
  embedding: z.array(z.number()).optional(),
  embeddingModel: z.string().optional(),
});

export type StartingPrecedent = z.infer<typeof startingPrecedentSchema>;

/** Validates a starting-precedents file (a JSON array). */
export function parseStartingPrecedents(data: unknown): StartingPrecedent[] {
  return z.array(startingPrecedentSchema).parse(data);
}

export function startingDocument(p: StartingPrecedent): PrecedentDocument {
  return {
    caseSummary: p.caseSummary,
    outcome: p.outcome,
    tier: p.tier,
    ruleIds: p.rules,
    reason: p.reason,
  };
}

export const STARTING_PRECEDENTS: readonly StartingPrecedent[] = parseStartingPrecedents(raw);
