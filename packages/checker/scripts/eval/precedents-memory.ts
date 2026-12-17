/**
 * @file In-memory precedent store for the Tinker Checker evaluation.
 *
 * @remarks
 * The assignment requires every run to start with the same past decisions and
 * the evaluation to stay out of the app's database, so one case's decision
 * cannot affect another. Each run receives a fresh store over the starting
 * precedents (`src/precedents/starting-precedents.json`).
 *
 * Search is the same search the app runs over pgvector: the shared helpers in
 * `src/precedents/precedents.ts` give the query and stored texts and the
 * filter (decisions that considered a rule in question; none when no rule is
 * in question, since the app then searches reviewer decisions only), and
 * ranking is cosine similarity with the same top-k and floor. Starting precedents carry precomputed embeddings,
 * so a run only embeds its query. Without an embedder (offline tests, or
 * `--no-embeddings`) the store falls back to rule overlap and says so in each
 * precedent's note.
 *
 * @packageDocumentation
 */

import { existsSync, readFileSync } from "node:fs";
import type {
  IPrecedentStore,
  Precedent,
  PrecedentQuery,
} from "../../src/agents/precedent-retriever.js";
import type { IEmbedder } from "../../src/ports/IEmbedder.js";
import {
  PRECEDENT_MIN_SIMILARITY,
  PRECEDENT_TOP_K,
  considersAny,
  documentText,
  precedentFilter,
  queryText,
  rankBySimilarity,
  toPrecedent,
} from "../../src/precedents/precedents.js";
import {
  type StartingPrecedent,
  parseStartingPrecedents,
  startingDocument,
} from "../../src/precedents/starting.js";

export type { StartingPrecedent };

/**
 * Loads starting precedents from a file.
 *
 * @remarks
 * A missing file means no starting precedents, which is valid: the checker
 * then runs with an empty store.
 *
 * @param path - Path to a starting-precedents JSON file.
 * @returns The precedents, or an empty array when the file does not exist.
 * @throws If the file exists but does not hold a valid JSON array of precedents.
 */
export function loadStartingPrecedents(path: string): StartingPrecedent[] {
  if (!existsSync(path)) return [];
  const data = JSON.parse(readFileSync(path, "utf8")) as unknown;
  if (!Array.isArray(data)) throw new Error(`${path} must hold a JSON array of precedents`);
  return parseStartingPrecedents(data);
}

/** Settings for one store. */
export interface InMemoryPrecedentStoreOptions {
  /** Embeds queries (and any precedent without a matching precomputed vector). */
  embedder?: IEmbedder | null;
  topK?: number;
  minSimilarity?: number;
}

/**
 * A precedent store held in memory, created fresh for every run.
 *
 * @remarks
 * Implements the pipeline's {@link IPrecedentStore}, so the checker uses it in
 * place of the database-backed store without any other change. The constructor
 * copies its input, so nothing a run does can change the starting set seen by
 * the next run. Search failures are thrown to the pipeline (which decides the
 * case without precedents) and also kept in {@link failures}, so the run
 * script can save them with the run.
 *
 * @example
 * const precedents = new InMemoryPrecedentStore(starting, { embedder });
 * await evaluateCase(input, { llm, policy, precedents });
 */
export class InMemoryPrecedentStore implements IPrecedentStore {
  /** Reports a working store, so the pipeline does not label it a stub. */
  readonly kind = "live" as const;
  /** Messages of searches that failed in this run. */
  readonly failures: string[] = [];
  /** This run's private copy of the starting precedents. */
  private readonly items: StartingPrecedent[];
  private readonly embedder: IEmbedder | null;
  private readonly topK: number;
  private readonly minSimilarity: number;
  /** Vectors of the starting precedents, by index; filled on first search. */
  private vectors: number[][] | null = null;

  /**
   * @param starting - The shared starting precedents. Copied, never modified.
   * @param opts - The embedder and ranking settings.
   */
  constructor(starting: readonly StartingPrecedent[], opts: InMemoryPrecedentStoreOptions = {}) {
    this.items = starting.map((p) => ({
      ...p,
      rules: [...p.rules],
      ...(p.embedding ? { embedding: [...p.embedding] } : {}),
    }));
    this.embedder = opts.embedder ?? null;
    this.topK = opts.topK ?? PRECEDENT_TOP_K;
    this.minSimilarity = opts.minSimilarity ?? PRECEDENT_MIN_SIMILARITY;
  }

  /**
   * Finds past decisions with facts similar to the case being decided.
   *
   * @param q - The case summary, rules under question, site and request.
   * @returns Up to `topK` precedents, most similar first.
   * @throws When embedding fails (the message is also kept in `failures`).
   */
  async search(q: PrecedentQuery): Promise<Precedent[]> {
    if (!this.items.length) return [];
    if (!this.embedder) return this.byRuleOverlap(q);
    // Same filter as the app: starting precedents are "seed" decisions, so a
    // query with no rule in question (reviewer decisions only) finds none,
    // and is answered without an embedding call.
    const filter = precedentFilter(q.ruleIds, { minSimilarity: this.minSimilarity });
    const candidates = this.items
      .map((item, i) => ({ item, i }))
      .filter(({ item }) => filter.sources.includes("seed") && considersAny(item.rules, filter));
    if (!candidates.length) return [];
    try {
      const embedder = this.embedder;
      const [query] = await embedder.embed([queryText(q)], "query");
      const vectors = await this.ensureVectors(embedder);
      return rankBySimilarity(
        query as number[],
        candidates.map(({ item, i }) => ({ item, embedding: vectors[i] as number[] })),
        { topK: this.topK, minSimilarity: filter.minSimilarity },
      ).map(({ item, similarity }) =>
        toPrecedent({ ...startingDocument(item), caseId: item.caseId, source: "seed" }, similarity),
      );
    } catch (err) {
      this.failures.push((err as Error).message);
      throw err;
    }
  }

  /** Precomputed vectors when they match the embedder, otherwise embeds the precedents once. */
  private async ensureVectors(embedder: IEmbedder): Promise<number[][]> {
    if (this.vectors) return this.vectors;
    const usable = (p: StartingPrecedent) =>
      p.embeddingModel === embedder.model && p.embedding?.length === embedder.dimensions;
    const missing = this.items.filter((p) => !usable(p));
    const fresh = missing.length
      ? await embedder.embed(
          missing.map((p) => documentText(startingDocument(p))),
          "document",
        )
      : [];
    let k = 0;
    this.vectors = this.items.map((p) =>
      usable(p) ? (p.embedding as number[]) : (fresh[k++] as number[]),
    );
    return this.vectors;
  }

  /**
   * Offline fallback: the share of the queried rules a precedent also cites.
   * Precedents sharing no rule are dropped.
   */
  private byRuleOverlap(q: PrecedentQuery): Precedent[] {
    const wanted = new Set(q.ruleIds);
    return this.items
      .map((p) => {
        const similarity = wanted.size
          ? p.rules.filter((r) => wanted.has(r)).length / wanted.size
          : 0;
        const prec = toPrecedent(
          { ...startingDocument(p), caseId: p.caseId, source: "seed" },
          similarity,
        );
        return { ...prec, note: `${prec.note} [rule overlap; no embedder]` };
      })
      .filter((p) => p.similarity > 0)
      .sort((a, b) => b.similarity - a.similarity)
      .slice(0, this.topK);
  }
}
