// @tinker/checker — grades Tinker-generated CSS/JS against all tiers of
// fp2/policy.md; never generates or executes anything.

export * from "./api.js";
export { evaluateCase, type CheckerDeps } from "./pipeline.js";
export { run_case, type RunCaseDeps, type RunCaseResult } from "./run-case.js";
export {
  loadPolicy,
  parsePolicy,
  getRule,
  getTier,
  rulesForTier,
  type Policy,
} from "./policy/policy.js";
export {
  loadCorpus,
  parseCorpus,
  normalizeCaseInput,
  caseInputSchema,
  summarizeCase,
  resolvePageOrigin,
  type Corpus,
  type CorpusCase,
} from "./case/case.js";
export { fp2Dir, fp2Path } from "./fp2.js";
export type { IGraderLlm, LlmJsonRequest, LlmJsonResult } from "./ports/IGraderLlm.js";
export {
  ModelClientGraderLlm,
  UnavailableGraderLlm,
  CachingGraderLlm,
  FakeGraderLlm,
  RetryingGraderLlm,
  SpendGuardGraderLlm,
  type SpendGuardOptions,
  NOT_SENT,
  classifyFailure,
  DEFAULT_CHECKER_MODEL,
  extractJson,
} from "./adapters/llm.js";
export {
  StubPrecedentStore,
  type IPrecedentStore,
  type Precedent,
  type PrecedentQuery,
  type PrecedentSource,
} from "./agents/precedent-retriever.js";
export type { IEmbedder, EmbedKind } from "./ports/IEmbedder.js";
export {
  GeminiEmbedder,
  type GeminiEmbedderOptions,
  embedderFromEnv,
  DEFAULT_EMBEDDING_MODEL,
  DEFAULT_EMBEDDING_DIMENSIONS,
} from "./adapters/gemini-embedder.js";
export {
  describeCase,
  documentText,
  queryText,
  precedentNote,
  outcomeText,
  cosine,
  rankBySimilarity,
  roundSimilarity,
  toPrecedent,
  PRECEDENT_TOP_K,
  PRECEDENT_MIN_SIMILARITY,
  PRECEDENT_CLEAN_MIN_SIMILARITY,
  precedentFilter,
  considersAny,
  type PrecedentFilter,
  type PrecedentFilterOptions,
  type CaseFacts,
  type PrecedentDocument,
} from "./precedents/precedents.js";
export { HashingEmbedder } from "./precedents/hashing-embedder.js";
export {
  STARTING_PRECEDENTS,
  parseStartingPrecedents,
  startingDocument,
  type StartingPrecedent,
} from "./precedents/starting.js";
export { TOOLS, getTool, type ToolSpec, type ToolAccess, type ToolKind } from "./tools/catalog.js";
export { adjudicate } from "./agents/adjudicator.js";
export { proposeAction } from "./agents/action.js";
export {
  buildContext,
  route,
  detectOutOfScopeSignals,
  extractFeatures,
} from "./agents/supervisor.js";
export { staticScan } from "./tools/static-scan.js";
