// The app's precedent store: search_precedents (read, Precedent Retriever)
// and record_case (write, Action stage) over the `precedents` table.
//
//   search            embeds the case description (Gemini) and returns the
//                     nearest past decisions by cosine similarity (pgvector)
//                     among those that considered a rule in question; with no
//                     rule in question, only reviewer decisions of a
//                     near-identical situation (precedentFilter in
//                     @tinker/checker). Only decisions a human stands behind
//                     are returned: reviewer decisions and the team's
//                     starting set. The checker's own unreviewed verdicts are
//                     saved but never retrieved, so it can't reinforce its
//                     own mistakes.
//   recordEvaluation  after every run: the checker's decision (rules,
//                     outcome, reason, case description).
//   recordDecision    after every reviewer decision: the reviewer's outcome,
//                     rules and reason. An override (rejection) becomes the
//                     precedent later similar cases retrieve.
//   init              once per process: inserts missing starting precedents
//                     (with their precomputed vectors, which also fill seed
//                     rows saved earlier without one) and embeds rows saved
//                     without a vector.
//
// Gemini calls are kept to what search needs: one per search (the query) and
// one per reviewer decision. Checker rows aren't searched, so they aren't
// embedded (backfill embeds them if `sources` ever includes them), and the
// starting precedents ship with their vectors.
//
// Rows are inserted before they are embedded, so an embedding failure (quota,
// outage) never loses a decision. The missed rows are embedded at the next
// boot, or by a background backfill after the next search that reaches Gemini.
// search() throws when it can't embed: the pipeline records that and decides
// the case without precedents.

import {
  type EvaluationRecord,
  type IEmbedder,
  type IPrecedentStore,
  PRECEDENT_CLEAN_MIN_SIMILARITY,
  PRECEDENT_MIN_SIMILARITY,
  PRECEDENT_TOP_K,
  type Precedent,
  type PrecedentQuery,
  type PrecedentSource,
  type StartingPrecedent,
  describeCase,
  documentText,
  precedentFilter,
  queryText,
  toPrecedent,
} from "@tinker/checker";
import type { Decision, TierId, VerdictKind } from "@tinker/checker/api";
import { EMBEDDING_DIMENSIONS } from "../db/schema/precedents.js";
import type { NewPrecedent, PrecedentRecord, PrecedentRepo } from "./precedent-repo.js";
import type { ReviewStore } from "./store.js";

const MAX_REASON = 1200;
const BACKFILL_BATCH = 50;

export interface PrecedentServiceOptions {
  repo: PrecedentRepo;
  store: ReviewStore;
  /** null when GEMINI_API_KEY is unset: decisions are still saved, search fails safe. */
  embedder: IEmbedder | null;
  seeds?: readonly StartingPrecedent[];
  topK?: number;
  minSimilarity?: number;
  /** Floor when no rule is in question (reviewer decisions only). */
  cleanMinSimilarity?: number;
  /** Which past decisions search returns when rules are in question. Default: reviewer and seed. */
  sources?: PrecedentSource[];
  log?: Pick<Console, "warn" | "error">;
}

function clip(text: string, max: number): string {
  const t = text.replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

function union(...lists: string[][]): string[] {
  return [...new Set(lists.flat())].sort();
}

/** Highest tier among rule ids ("R4.1" → T4). */
export function tierOfRules(ruleIds: string[]): TierId | null {
  const tiers = ruleIds
    .map((r) => /^R([1-4])\./.exec(r)?.[1])
    .filter(Boolean)
    .map(Number);
  return tiers.length ? (`T${Math.max(...tiers)}` as TierId) : null;
}

function evaluationSummary(ev: EvaluationRecord): string {
  return describeCase({
    request: ev.caseInput.request,
    mode: ev.caseInput.mode,
    site: ev.routing.features.pageOrigin,
    features: ev.routing.features,
    jsLines: ev.caseInput.js.trim() ? ev.caseInput.js.split("\n").length : 0,
  });
}

export class PrecedentService implements IPrecedentStore {
  readonly kind = "live" as const;
  private readonly repo: PrecedentRepo;
  private readonly store: ReviewStore;
  private readonly embedder: IEmbedder | null;
  private readonly seeds: readonly StartingPrecedent[];
  private readonly topK: number;
  private readonly minSimilarity: number;
  private readonly cleanMinSimilarity: number;
  private readonly sources: PrecedentSource[];
  private readonly log: Pick<Console, "warn" | "error">;
  private initPromise: Promise<void> | null = null;
  /** Set when an embedding failed, so a later successful search backfills. */
  private pendingBackfill = false;
  private backfillRun: Promise<void> | null = null;

  constructor(o: PrecedentServiceOptions) {
    this.repo = o.repo;
    this.store = o.store;
    this.embedder = o.embedder;
    this.seeds = o.seeds ?? [];
    this.topK = o.topK ?? PRECEDENT_TOP_K;
    this.minSimilarity = o.minSimilarity ?? PRECEDENT_MIN_SIMILARITY;
    this.cleanMinSimilarity = o.cleanMinSimilarity ?? PRECEDENT_CLEAN_MIN_SIMILARITY;
    this.sources = o.sources ?? ["reviewer", "seed"];
    this.log = o.log ?? console;
    if (this.embedder && this.embedder.dimensions !== EMBEDDING_DIMENSIONS) {
      throw new Error(
        `The precedents table stores ${EMBEDDING_DIMENSIONS}-dimension vectors; the embedder returns ${this.embedder.dimensions}.`,
      );
    }
  }

  /** Seeds and backfills once per process. Never throws; retried after a failure. */
  init(): Promise<void> {
    if (this.initPromise) return this.initPromise;
    const p = this.seed()
      .then(() => this.backfill())
      .then(() => undefined)
      .catch((err) => {
        this.log.warn(`[precedents] init failed: ${(err as Error).message}`);
        this.initPromise = null;
      });
    this.initPromise = p;
    return p;
  }

  // ─── search_precedents ───────────────────────────────────────────────────

  async search(q: PrecedentQuery): Promise<Precedent[]> {
    if (!this.embedder) {
      throw new Error(
        "GEMINI_API_KEY is not set on the server, so precedents can't be searched by meaning",
      );
    }
    await this.init();
    const [query] = await this.embedder.embed([queryText(q)], "query");
    // Gemini answered, so rows it missed earlier can be embedded now.
    this.scheduleBackfill();
    const filter = precedentFilter(q.ruleIds, {
      sources: this.sources,
      minSimilarity: this.minSimilarity,
      cleanMinSimilarity: this.cleanMinSimilarity,
    });
    const found = await this.repo.nearest(query as number[], {
      model: this.embedder.model,
      topK: this.topK,
      ...filter,
    });
    return found.map(({ record, similarity }) =>
      toPrecedent(
        {
          caseId: record.caseId,
          source: record.source,
          caseSummary: record.caseSummary,
          outcome: record.outcome,
          tier: record.tier,
          ruleIds: record.ruleIds,
          reason: record.reason,
          decidedAt: record.createdAt,
        },
        similarity,
      ),
    );
  }

  // ─── record_case ─────────────────────────────────────────────────────────

  /** The checker's decision on one run. Never throws. */
  async recordEvaluation(ev: EvaluationRecord): Promise<PrecedentRecord | null> {
    return this.record({
      source: "checker",
      caseId: ev.caseId,
      evaluationId: ev.id,
      decisionId: null,
      outcome: ev.verdict,
      tier: ev.tier,
      ruleIds: ev.citedRuleIds,
      consideredRuleIds: union(ev.citedRuleIds, ev.verdictDetail.unverifiedRules ?? []),
      reason: clip(`${ev.verdictDetail.label}. ${ev.rationale}`, MAX_REASON),
      caseSummary: evaluationSummary(ev),
      request: ev.caseInput.request,
      site: ev.routing.features.pageOrigin,
      actionType: ev.proposedAction.type,
    });
  }

  /** A reviewer's approval or override. Never throws. */
  async recordDecision(d: Decision): Promise<PrecedentRecord | null> {
    let ev: EvaluationRecord | null = null;
    try {
      ev = await this.store.getEvaluation(d.evaluationId);
    } catch (err) {
      this.log.warn(
        `[precedents] evaluation ${d.evaluationId} unavailable: ${(err as Error).message}`,
      );
    }
    const override = d.decision === "override";
    const outcome: VerdictKind = d.outcome;
    const reason = override
      ? `Reviewer rejected the proposed ${d.proposedVerdict}${d.proposedRuleIds.length ? ` (${d.proposedRuleIds.join(", ")})` : ""} and chose ${outcome}: ${d.reason ?? ""}`
      : `Reviewer approved the checker's ${d.proposedVerdict}${d.proposedRuleIds.length ? ` (${d.proposedRuleIds.join(", ")})` : ""}; the ${d.proposedActionType.replace(/_/g, " ")} action ran.${ev ? ` ${ev.rationale}` : ""}`;
    return this.record({
      source: "reviewer",
      caseId: d.caseId,
      evaluationId: d.evaluationId,
      decisionId: d.id,
      outcome,
      tier: outcome === "violation" ? (override ? tierOfRules(d.ruleIds) : d.proposedTier) : null,
      ruleIds: d.ruleIds,
      consideredRuleIds: union(
        d.ruleIds,
        d.proposedRuleIds,
        ev?.verdictDetail.unverifiedRules ?? [],
      ),
      reason: clip(reason, MAX_REASON),
      caseSummary: ev
        ? evaluationSummary(ev)
        : describeCase({
            request: d.request,
            mode: "unknown",
            site: d.site,
            features: EMPTY_FEATURES,
          }),
      request: d.request,
      site: d.site,
      actionType: override ? null : d.proposedActionType,
    });
  }

  private async record(p: NewPrecedent): Promise<PrecedentRecord | null> {
    let row: PrecedentRecord | null;
    try {
      row = await this.repo.insert(p);
    } catch (err) {
      this.log.error(`[precedents] could not save the ${p.source} decision for ${p.caseId}:`, err);
      return null;
    }
    // Only searchable rows are embedded now; the rest never use the quota.
    if (row && this.sources.includes(row.source)) await this.embedRows([row]);
    return row;
  }

  /** Starts one background backfill when an earlier embedding failed. */
  private scheduleBackfill(): void {
    if (!this.pendingBackfill || this.backfillRun) return;
    this.backfillRun = this.backfill()
      .then(() => undefined)
      .catch((err) => {
        this.log.warn(`[precedents] backfill failed: ${(err as Error).message}`);
      })
      .finally(() => {
        this.backfillRun = null;
      });
  }

  /** Resolves when a background backfill started by search has finished (tests). */
  async backfillIdle(): Promise<void> {
    await this.backfillRun;
  }

  // ─── seeding and embeddings ──────────────────────────────────────────────

  private async seed(): Promise<void> {
    if (!this.seeds.length) return;
    const have = await this.repo.seededCaseIds();
    for (const s of this.seeds) {
      if (have.has(s.caseId)) continue;
      const row = await this.repo.insert({
        source: "seed",
        caseId: s.caseId,
        evaluationId: null,
        decisionId: null,
        outcome: s.outcome,
        tier: s.tier,
        ruleIds: s.rules,
        consideredRuleIds: [...s.rules],
        reason: s.reason,
        caseSummary: s.caseSummary,
        request: s.request,
        site: s.site,
        actionType: null,
      });
      const vector = this.precomputed(s);
      if (row && vector) await this.repo.setEmbedding(row.id, vector, this.embedder?.model ?? "");
    }
    // Seed rows saved earlier without a vector (e.g. during a quota outage)
    // take the shipped vector: no API call.
    if (!this.embedder) return;
    const missing = await this.repo.missingEmbeddings(this.embedder.model, 500, ["seed"]);
    for (const row of missing) {
      const s = this.seeds.find((x) => x.caseId === row.caseId);
      const vector = s ? this.precomputed(s) : null;
      if (vector) await this.repo.setEmbedding(row.id, vector, this.embedder.model);
    }
  }

  /** A seed's shipped vector, when it comes from the current embedder. */
  private precomputed(s: StartingPrecedent): number[] | null {
    const e = this.embedder;
    return e && s.embedding && s.embeddingModel === e.model && s.embedding.length === e.dimensions
      ? s.embedding
      : null;
  }

  /** Embeds rows saved without a vector (or with another model's). */
  async backfill(limit = 500): Promise<number> {
    if (!this.embedder) return 0;
    let done = 0;
    while (done < limit) {
      const rows = await this.repo.missingEmbeddings(
        this.embedder.model,
        Math.min(BACKFILL_BATCH, limit - done),
        this.sources,
      );
      if (!rows.length) {
        this.pendingBackfill = false;
        break;
      }
      const ok = await this.embedRows(rows);
      done += rows.length;
      if (!ok) break;
    }
    return done;
  }

  private async embedRows(rows: PrecedentRecord[]): Promise<boolean> {
    if (!this.embedder || !rows.length) return false;
    try {
      const vectors = await this.embedder.embed(
        rows.map((r) =>
          documentText({
            caseSummary: r.caseSummary,
            outcome: r.outcome,
            tier: r.tier,
            ruleIds: r.ruleIds,
            reason: r.reason,
          }),
        ),
        "document",
      );
      for (let i = 0; i < rows.length; i++) {
        await this.repo.setEmbedding(
          (rows[i] as PrecedentRecord).id,
          vectors[i] as number[],
          this.embedder.model,
        );
      }
      return true;
    } catch (err) {
      this.pendingBackfill = true;
      this.log.warn(
        `[precedents] embedding ${rows.length} decision(s) failed (${(err as Error).message}); saved without a vector, embedded later`,
      );
      return false;
    }
  }
}

const EMPTY_FEATURES = {
  hasJs: false,
  hasCss: false,
  pageOrigin: null,
  networkDestinations: [],
  externalDestinations: [],
  unresolvedDestinations: 0,
  sensitiveReads: [],
  dynamicCode: [],
  linkRewrites: [],
  eventListeners: [],
  domMutations: [],
  cssVisualProperties: [],
  cssHideSelectors: [],
  cssExternalUrls: [],
  plantedInstructionMatches: 0,
  recordedEvidence: [],
};
