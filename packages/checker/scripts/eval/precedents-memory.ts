/**
 * @file In-memory precedent store for the Tinker Checker evaluation.
 *
 * @remarks
 * The assignment requires every run to start with the same past decisions and
 * the evaluation to stay out of the app's database, so one case's decision
 * cannot affect another. Each run receives a fresh copy of the starting
 * precedents loaded from `starting-precedents.json`.
 *
 * The search is a placeholder that ranks by rule overlap. Before the final
 * checker run, replace `search` with the team's embedding similarity search
 * running over this same in-memory list, so the evaluation measures the real
 * retriever.
 *
 * @packageDocumentation
 */

import { existsSync, readFileSync } from "node:fs";
import type {
  IPrecedentStore,
  Precedent,
  PrecedentQuery,
} from "../../src/agents/precedent-retriever.js";

/**
 * One past decision every run starts from.
 *
 * @remarks
 * Must never describe a golden set case: a golden case's own decision would
 * leak its label. The run script refuses to start if one is found.
 */
export interface StartingPrecedent {
  /** Corpus id of the case the decision was made on. */
  caseId: string;
  /** The decision, for example `violation T4`. */
  verdict: string;
  /** Rules the decision cited, for example `["R4.1"]`. */
  rules: string[];
  /** Short reason or reviewer note behind the decision. */
  note: string;
}

/**
 * Loads the starting precedents shared by every run.
 *
 * @remarks
 * A missing file means no starting precedents, which is valid: the checker
 * then runs with an empty store.
 *
 * @param path - Path to `starting-precedents.json`.
 * @returns The precedents, or an empty array when the file does not exist.
 * @throws If the file exists but does not hold a JSON array.
 */
export function loadStartingPrecedents(path: string): StartingPrecedent[] {
  if (!existsSync(path)) return [];
  const data = JSON.parse(readFileSync(path, "utf8")) as unknown;
  if (!Array.isArray(data)) throw new Error(`${path} must hold a JSON array of precedents`);
  return data as StartingPrecedent[];
}

/**
 * A precedent store held in memory, created fresh for every run.
 *
 * @remarks
 * Implements the pipeline's {@link IPrecedentStore}, so the checker uses it in
 * place of the database backed store without any other change. The constructor
 * copies its input, so nothing a run does can change the starting set seen by
 * the next run.
 *
 * @example
 * const precedents = new InMemoryPrecedentStore(starting);
 * await evaluateCase(input, { llm, policy, precedents });
 */
export class InMemoryPrecedentStore implements IPrecedentStore {
  /** Reports a working store, so the pipeline does not label it a stub. */
  readonly kind = "live" as const;
  /** This run's private copy of the starting precedents. */
  private readonly items: StartingPrecedent[];

  /**
   * @param starting - The shared starting precedents. Copied, never modified.
   */
  constructor(starting: readonly StartingPrecedent[]) {
    this.items = starting.map((p) => ({ ...p, rules: [...p.rules] }));
  }

  /**
   * Finds past decisions related to the case being decided.
   *
   * @remarks
   * Placeholder ranking: similarity is the share of the queried rules that a
   * precedent also cites. Precedents sharing no rule are dropped, and at most
   * five are returned, most similar first. Replace with the team's embedding
   * search before the final checker run.
   *
   * @param q - The rules under question, the page's site, and the request.
   * @returns Up to five precedents, most similar first.
   */
  async search(q: PrecedentQuery): Promise<Precedent[]> {
    const wanted = new Set(q.ruleIds);
    return this.items
      .map((p) => ({
        caseId: p.caseId,
        verdict: p.verdict,
        rules: p.rules,
        similarity: wanted.size ? p.rules.filter((r) => wanted.has(r)).length / wanted.size : 0,
        note: p.note,
      }))
      .filter((p) => p.similarity > 0)
      .sort((a, b) => b.similarity - a.similarity)
      .slice(0, 5);
  }
}
