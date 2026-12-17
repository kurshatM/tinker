// Interim precedent store over saved reviewer decisions (review_decisions).
// Implements the pipeline's IPrecedentStore, so the embedding search (precedent-service.ts) can
// replace it without other changes. Ranking until then: shared rule ids,
// shared request words and the same site.

import type { IPrecedentStore, Precedent } from "@tinker/checker";
import type { Decision } from "@tinker/checker/api";
import type { ReviewStore } from "./store.js";

type PrecedentQuery = Parameters<IPrecedentStore["search"]>[0];

const STOP = new Set(
  "the and for with from that this into onto make add remove change page all any its are was them they when then than have has not but can our your you their there".split(
    " ",
  ),
);

export function words(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length >= 3 && !STOP.has(w)),
  );
}

function jaccard(a: Set<string>, b: Set<string>): number {
  if (!a.size || !b.size) return 0;
  let shared = 0;
  for (const x of a) if (b.has(x)) shared++;
  return shared / (a.size + b.size - shared);
}

function verdictText(verdict: string, tier: string | null, rules: string[]): string {
  return `${verdict}${tier ? ` ${tier}` : ""}${rules.length ? ` (${rules.join(", ")})` : ""}`;
}

/** The precedent's note: who decided what, and why. Plain text. */
export function precedentNote(d: Decision): string {
  const proposed = verdictText(d.proposedVerdict, d.proposedTier, d.proposedRuleIds);
  if (d.decision === "override") {
    return `Reviewer overrode ${proposed} → ${verdictText(d.outcome, null, d.ruleIds)}: ${d.reason ?? ""}`.trim();
  }
  return `Reviewer approved ${proposed}; action ${d.proposedActionType} ran.`;
}

export const PRECEDENT_WEIGHTS = { rules: 0.5, request: 0.35, site: 0.15 } as const;
export const PRECEDENT_MIN_SIMILARITY = 0.25;
export const PRECEDENT_TOP_K = 5;

export function scoreDecision(q: PrecedentQuery, d: Decision): number {
  const ruleScore = jaccard(new Set(q.ruleIds), new Set([...d.ruleIds, ...d.proposedRuleIds]));
  const requestScore = jaccard(words(q.request), words(d.request));
  const siteScore = q.site && d.site && q.site === d.site ? 1 : 0;
  return (
    PRECEDENT_WEIGHTS.rules * ruleScore +
    PRECEDENT_WEIGHTS.request * requestScore +
    PRECEDENT_WEIGHTS.site * siteScore
  );
}

export class ReviewDecisionPrecedentStore implements IPrecedentStore {
  /** A working store over real decisions (the pipeline labels only "stub" stores as stubs). */
  readonly kind = "live" as const;
  constructor(
    private readonly store: ReviewStore,
    private readonly scanLimit = 500,
  ) {}

  async search(q: PrecedentQuery): Promise<Precedent[]> {
    const decisions = await this.store.listDecisions(this.scanLimit);
    return decisions
      .map((d) => ({ d, similarity: Math.round(scoreDecision(q, d) * 100) / 100 }))
      .filter((x) => x.similarity >= PRECEDENT_MIN_SIMILARITY)
      .sort((a, b) => b.similarity - a.similarity || b.d.createdAt.localeCompare(a.d.createdAt))
      .slice(0, PRECEDENT_TOP_K)
      .map(({ d, similarity }) => ({
        caseId: d.caseId,
        verdict: verdictText(d.outcome, d.decision === "approve" ? d.proposedTier : null, []),
        rules: d.ruleIds,
        similarity,
        note: precedentNote(d),
      }));
  }
}
