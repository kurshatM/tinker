// @tinker/checker — Tinker Checker (FP3 alpha). Grades Tinker-generated CSS/JS
// against fp2/policy.md; never generates or executes anything.

export * from "./api.js";
export { evaluateCase, type CheckerDeps } from "./pipeline.js";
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
} from "./agents/precedent-retriever.js";
export { adjudicate } from "./agents/adjudicator.js";
export { proposeAction } from "./agents/action.js";
export {
  buildContext,
  route,
  detectOutOfScopeSignals,
  extractFeatures,
} from "./agents/supervisor.js";
export { staticScan } from "./tools/static-scan.js";
