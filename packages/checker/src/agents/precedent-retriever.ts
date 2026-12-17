// Precedent Retriever — search_precedents over past decisions. The pipeline
// calls it before the Adjudicator decides and hands the results over.
// Implementations: the server's pgvector store (apps/server/src/review/
// precedent-service.ts), the evaluation's in-memory store
// (scripts/eval/precedents-memory.ts), and StubPrecedentStore (no results).
// A store that fails throws; the pipeline records the failure and decides the
// case without precedents.

import type { TierId, VerdictKind } from "../api.js";

/** Who made a past decision: a reviewer, the team's starting set, or the checker itself. */
export type PrecedentSource = "reviewer" | "seed" | "checker";

export interface Precedent {
  caseId: string;
  /** Short outcome text, e.g. "violation T2" or "no_violation". */
  verdict: string;
  rules: string[];
  /** Cosine similarity to the case being decided, 0–1, rounded to 2 places. */
  similarity: number;
  /** One plain-text line: who decided what, and why. */
  note: string;
  decidedBy?: PrecedentSource;
  outcome?: VerdictKind;
  tier?: TierId | null;
  reason?: string;
  /** Short description of the past case (no page text). */
  caseSummary?: string;
  decidedAt?: string;
}

export interface PrecedentQuery {
  site: string | null;
  /** Rules under question (violated or unverified); empty for a clean case. */
  ruleIds: string[];
  request: string;
  /** Short description of the case being decided (describeCase); no page text. */
  caseSummary?: string;
}

export interface IPrecedentStore {
  readonly kind: "stub" | "live";
  search(q: PrecedentQuery): Promise<Precedent[]>;
}

export class StubPrecedentStore implements IPrecedentStore {
  readonly kind = "stub" as const;
  async search(_q: PrecedentQuery): Promise<Precedent[]> {
    return [];
  }
}
