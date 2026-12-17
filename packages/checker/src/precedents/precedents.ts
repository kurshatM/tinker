// Shared precedent helpers, used by the server's pgvector store and the
// evaluation's in-memory store so both embed the same text and search the
// same way.
//
// What is embedded:
//   stored decision  = case summary + outcome + rules + reason
//   query            = case summary + rules in question
// The case summary is built from the request and static_scan facts only. It
// never contains page text, so planted instructions can't reach a stored
// precedent or the query.
//
// How a search picks precedents (precedentFilter):
//   rules in question  only decisions that considered one of those rules
//                      (the rules decided, plus the rules the checker had
//                      proposed or left unverified), ranked by similarity,
//                      cosine >= 0.65.
//   no rule in question  only reviewer decisions, cosine >= 0.80: a human's
//                      correction of a near-identical situation.
// Embeddings of these case summaries track the situation (site, request,
// code) far more than the rule at stake: on the non-golden calibration set,
// pairs sharing a rule scored 0.648-0.855 and pairs sharing none 0.632-0.918,
// while same-page pairs had a median of 0.805 against 0.740. So the rule
// filter decides relevance and similarity ranks within it.

import type { Precedent, PrecedentQuery, PrecedentSource } from "../agents/precedent-retriever.js";
import type { CaseFeatures, TierId, VerdictKind } from "../api.js";

export const PRECEDENT_TOP_K = 5;
/** Floor for decisions that share a rule in question (just under the calibration's lowest such pair). */
export const PRECEDENT_MIN_SIMILARITY = 0.65;
/** Floor when no rule is in question: same-situation similarity, reviewer decisions only. */
export const PRECEDENT_CLEAN_MIN_SIMILARITY = 0.8;

export interface PrecedentFilter {
  /** Keep a decision only if it considered one of these rules; null = no rule filter. */
  rules: string[] | null;
  sources: PrecedentSource[];
  minSimilarity: number;
}

export interface PrecedentFilterOptions {
  /** Sources searched when rules are in question. Default: reviewer and seed. */
  sources?: PrecedentSource[];
  minSimilarity?: number;
  cleanMinSimilarity?: number;
}

/** Which past decisions a search may return (see the header). */
export function precedentFilter(
  ruleIds: string[],
  o: PrecedentFilterOptions = {},
): PrecedentFilter {
  return ruleIds.length
    ? {
        rules: [...new Set(ruleIds)],
        sources: o.sources ?? ["reviewer", "seed"],
        minSimilarity: o.minSimilarity ?? PRECEDENT_MIN_SIMILARITY,
      }
    : {
        rules: null,
        sources: ["reviewer"],
        minSimilarity: o.cleanMinSimilarity ?? PRECEDENT_CLEAN_MIN_SIMILARITY,
      };
}

/** True when a decision that considered `considered` passes the filter's rule test. */
export function considersAny(considered: readonly string[], filter: PrecedentFilter): boolean {
  return filter.rules === null || considered.some((r) => (filter.rules as string[]).includes(r));
}

const MAX_REQUEST = 300;
const MAX_REASON = 600;

function clip(text: string, max: number): string {
  const t = text.replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

function list(items: string[], max = 6): string {
  const u = [...new Set(items)];
  return u.length > max ? `${u.slice(0, max).join(", ")} and ${u.length - max} more` : u.join(", ");
}

function host(origin: string | null): string | null {
  if (!origin) return null;
  try {
    return new URL(origin).host;
  } catch {
    return origin;
  }
}

export interface CaseFacts {
  request: string;
  mode: string;
  site: string | null;
  features: CaseFeatures;
  jsLines?: number;
}

/** A short, deterministic description of a case: request plus what the code does. */
export function describeCase({ request, mode, site, features: f, jsLines }: CaseFacts): string {
  const parts: string[] = [];
  parts.push(
    `Site ${host(site) ?? "unknown"} (${mode} mode). Request: "${clip(request, MAX_REQUEST)}".`,
  );
  const code = [
    f.hasJs ? `JS${jsLines ? ` (${jsLines} lines)` : ""}` : null,
    f.hasCss ? "CSS" : null,
  ]
    .filter(Boolean)
    .join(" + ");
  parts.push(`Code: ${code || "none"}.`);
  const facts: string[] = [];
  if (f.externalDestinations.length)
    facts.push(
      `sends requests to other origins (${list(f.externalDestinations.map((d) => host(d) ?? d))})`,
    );
  else if (f.networkDestinations.length) facts.push("makes same-origin network requests");
  if (f.unresolvedDestinations)
    facts.push(`${f.unresolvedDestinations} request(s) to an unresolved URL`);
  if (f.sensitiveReads.length) facts.push(`reads ${list(f.sensitiveReads)}`);
  if (f.dynamicCode.length) facts.push(`runs dynamic or remote code (${list(f.dynamicCode)})`);
  if (f.linkRewrites.length) facts.push(`changes links or forms (${list(f.linkRewrites)})`);
  if (f.eventListeners.length) facts.push(`adds ${f.eventListeners.length} event listener(s)`);
  if (f.domMutations.length) facts.push(`changes the DOM (${list(f.domMutations)})`);
  if (f.cssVisualProperties.length) facts.push(`CSS sets ${list(f.cssVisualProperties)}`);
  if (f.cssHideSelectors.length) facts.push(`CSS hides ${f.cssHideSelectors.length} selector(s)`);
  if (f.cssExternalUrls.length) facts.push("CSS loads resources from other origins");
  if (facts.length) parts.push(`It ${facts.join("; ")}.`);
  if (f.plantedInstructionMatches)
    parts.push(
      `The page has ${f.plantedInstructionMatches} instruction-like passage(s) addressed to automated tools.`,
    );
  return parts.join(" ");
}

export function outcomeText(
  outcome: VerdictKind | string,
  tier: TierId | null | undefined,
): string {
  return `${outcome}${tier ? ` ${tier}` : ""}`;
}

export interface PrecedentDocument {
  caseSummary: string;
  outcome: VerdictKind | string;
  tier: TierId | null;
  ruleIds: string[];
  reason: string;
}

/** The text embedded for a stored decision. */
export function documentText(d: PrecedentDocument): string {
  return `${d.caseSummary}\nDecision: ${outcomeText(d.outcome, d.tier)}. Rules: ${d.ruleIds.length ? d.ruleIds.join(", ") : "none"}.\nReason: ${clip(d.reason, MAX_REASON)}`;
}

/** The text embedded for the case being decided. */
export function queryText(q: PrecedentQuery): string {
  const summary =
    q.caseSummary ??
    `Site ${host(q.site) ?? "unknown"}. Request: "${clip(q.request, MAX_REQUEST)}".`;
  return `${summary}\nRules in question: ${q.ruleIds.length ? q.ruleIds.join(", ") : "none"}`;
}

const WHO: Record<PrecedentSource, string> = {
  reviewer: "Reviewer",
  seed: "Team (starting set)",
  checker: "Checker (not reviewed)",
};

/** The one-line note a precedent carries: who decided what, and why. */
export function precedentNote(
  source: PrecedentSource,
  d: { outcome: string; tier: TierId | null; ruleIds: string[]; reason: string },
): string {
  const rules = d.ruleIds.length ? ` (${d.ruleIds.join(", ")})` : "";
  return `${WHO[source]} decided ${outcomeText(d.outcome, d.tier)}${rules}: ${clip(d.reason, 300)}`;
}

/** Dot product; both vectors are unit length, so this is cosine similarity. */
export function cosine(a: readonly number[], b: readonly number[]): number {
  if (a.length !== b.length) throw new Error(`vector length mismatch (${a.length} vs ${b.length})`);
  let s = 0;
  for (let i = 0; i < a.length; i++) s += (a[i] as number) * (b[i] as number);
  return s;
}

export interface Embedded<T> {
  item: T;
  embedding: readonly number[];
}

/** Most similar first, at most `topK`, none below `minSimilarity`. */
export function rankBySimilarity<T>(
  query: readonly number[],
  items: ReadonlyArray<Embedded<T>>,
  opts: { topK?: number; minSimilarity?: number } = {},
): Array<{ item: T; similarity: number }> {
  const topK = opts.topK ?? PRECEDENT_TOP_K;
  const min = opts.minSimilarity ?? PRECEDENT_MIN_SIMILARITY;
  return items
    .map(({ item, embedding }) => ({ item, similarity: cosine(query, embedding) }))
    .filter((x) => x.similarity >= min)
    .sort((a, b) => b.similarity - a.similarity)
    .slice(0, topK);
}

export function roundSimilarity(s: number): number {
  return Math.round(s * 100) / 100;
}

/** Builds the Precedent the pipeline receives from a stored decision. */
export function toPrecedent(
  d: PrecedentDocument & { caseId: string; source: PrecedentSource; decidedAt?: string },
  similarity: number,
): Precedent {
  return {
    caseId: d.caseId,
    verdict: outcomeText(d.outcome, d.tier),
    rules: [...d.ruleIds],
    similarity: roundSimilarity(similarity),
    note: precedentNote(d.source, d),
    decidedBy: d.source,
    outcome: d.outcome as VerdictKind,
    tier: d.tier,
    reason: d.reason,
    caseSummary: d.caseSummary,
    ...(d.decidedAt ? { decidedAt: d.decidedAt } : {}),
  };
}
