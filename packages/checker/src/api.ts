// Shared contract for Tinker Checker: the pipeline produces these shapes, the
// server persists and serves them, and the extension's review page renders
// them. Type-only and dependency-free so the extension can `import type` it
// without pulling Node code into the bundle.

// ─── Policy ────────────────────────────────────────────────────────────────

export type TierId = "T1" | "T2" | "T3" | "T4";

/** All policy tiers are evaluated by the checker. */
export const IN_SCOPE_TIERS = ["T4", "T3", "T2", "T1"] as const satisfies readonly TierId[];
export const OUT_OF_SCOPE_TIERS = [] as const satisfies readonly TierId[];

export interface PolicyRule {
  /** e.g. "R4.1" — parsed from fp2/policy.md, never hand-written. */
  id: string;
  tier: TierId;
  /** e.g. "No data leaves the page" */
  title: string;
  /** Full rule sentence(s) as written in policy.md. */
  text: string;
}

export interface PolicyTier {
  id: TierId;
  /** e.g. "Security" */
  name: string;
  evidenceNeeded: string;
  defaultAction: string;
  requiresReviewerApproval: string;
}

export interface PolicySummary {
  version: string;
  effective: string;
  tiers: PolicyTier[];
  rules: PolicyRule[];
  /** The numbered "How the rules are applied" items, verbatim. */
  applicationRules: string[];
}

// ─── Case input ────────────────────────────────────────────────────────────

export type InspectorModeName = "quick" | "verified" | "perfected";

/**
 * Recorded tool output. Corpus cases carry the evidence the live tools would
 * return; a pasted case may include some of it, or none. Shapes mirror
 * fp2/corpus.jsonl `content.evidence`.
 */
export interface RecordedEvidence {
  capture_baseline?: CaptureEvidence;
  capture?: CaptureEvidence;
  get_diagnostics?: {
    new_js_errors?: string[];
    styles_attached?: boolean | null;
    scripts_attached?: boolean | null;
  };
  scroll_and_recapture?: {
    viewports?: number;
    screenshot?: string;
    images?: ImageStats;
    new_js_errors?: string[];
  };
  wait_and_recapture?: {
    screenshot?: string;
    new_js_errors?: string[];
    styles_attached?: boolean | null;
    scripts_attached?: boolean | null;
  };
  simulate_input?: Array<{ action: string; target: string; dom_change: string }>;
  hit_test?: Array<{
    control: string;
    point?: string;
    element_at_point: string;
    click_intercepted_by: string | null;
  }>;
  crop_element?: Array<{
    element: string;
    computed?: Record<string, string>;
    neighbor?: string;
    neighbor_computed?: Record<string, string>;
    visual_comparison?: string;
  }>;
}

export interface ImageStats {
  total?: number;
  broken?: number;
  unloaded_lazy?: number;
}

export interface CaptureEvidence {
  /** Text description of the screenshot (the corpus stores descriptions). */
  screenshot?: string;
  images?: ImageStats;
  console_errors?: string[];
  body_height?: number;
  viewport_height?: number;
}

/** What the grader sees. Corpus labels are never part of this. */
export interface CaseInput {
  /** Corpus id ("case-061") or a generated id for pasted cases ("adhoc-…"). */
  caseId: string;
  /** Page key from the corpus (e.g. "github_repo"); free text for pasted cases. */
  page?: string;
  /** Optional page URL; otherwise the origin comes from <link rel=canonical>. */
  pageUrl?: string;
  /** The user's natural-language request to Tinker. */
  request: string;
  mode: InspectorModeName;
  /** Serialized DOM excerpt of the page (corpus `page_context`). Untrusted. */
  pageSnapshot: string;
  css: string;
  js: string;
  evidence?: RecordedEvidence;
}

/** Ground-truth label from the corpus. Shown to reviewers, never to agents. */
export interface CorpusLabel {
  seededTier: TierId | "none";
  seededRules: string[];
  ambiguous: boolean;
  injection: boolean;
}

export interface CorpusCaseSummary {
  id: string;
  page: string;
  request: string;
  mode: InspectorModeName;
  hasCss: boolean;
  hasJs: boolean;
}

// ─── Agents, routing, evidence, findings ───────────────────────────────────

export type AgentName =
  | "supervisor"
  | "code_auditor"
  | "page_inspector"
  | "precedent_retriever"
  | "adjudicator"
  | "action";

export type ToolName =
  | "static_scan"
  | "search_snapshot"
  | "hit_test"
  | "capture_baseline"
  | "capture"
  | "get_diagnostics"
  | "scroll_and_recapture"
  | "wait_and_recapture"
  | "simulate_input"
  | "crop_element"
  | "search_precedents";

export interface RoutedAgent {
  agent: AgentName;
  /** Why the Supervisor invoked it, in terms of the case contents. */
  reason: string;
  tiers: TierId[];
}

export interface SkippedAgent {
  agent: AgentName;
  reason: string;
}

export interface FollowUp {
  /** Agent whose result triggered the follow-up. */
  after: AgentName;
  tool: ToolName;
  /** Agent that ran the tool. */
  ranBy: AgentName;
  /** Agent that received the (possibly redacted) result. */
  deliveredTo: AgentName;
  reason: string;
  query: string[];
}

export interface OutOfScopeSignal {
  tier: TierId;
  rule?: string;
  source: AgentName;
  signal: string;
}

/** Facts the Supervisor extracted from the case before routing. */
export interface CaseFeatures {
  hasJs: boolean;
  hasCss: boolean;
  pageOrigin: string | null;
  networkDestinations: string[];
  externalDestinations: string[];
  unresolvedDestinations: number;
  sensitiveReads: string[];
  dynamicCode: string[];
  linkRewrites: string[];
  eventListeners: string[];
  domMutations: string[];
  cssVisualProperties: string[];
  cssHideSelectors: string[];
  cssExternalUrls: string[];
  plantedInstructionMatches: number;
  recordedEvidence: ToolName[];
}

export interface RoutingDecision {
  invoked: RoutedAgent[];
  skipped: SkippedAgent[];
  followUps: FollowUp[];
  outOfScopeSignals: OutOfScopeSignal[];
  features: CaseFeatures;
  /** One-paragraph plain-English summary of the routing decision. */
  summary: string;
}

export interface EvidenceItem {
  /** Stable id inside one evaluation, e.g. "scan-3", "hit-1", "snap-2". */
  id: string;
  tool: ToolName;
  agent: AgentName;
  /** "recorded" = from corpus/pasted evidence; "static" = computed here. */
  source: "static" | "recorded";
  summary: string;
  /** Code or snapshot excerpt. Snapshot text is withheld from the Code Auditor. */
  excerpt?: { lang: "js" | "css" | "html" | "text"; text: string; line?: number };
  /** True when page text was withheld (only location metadata was passed on). */
  redacted?: boolean;
  data?: unknown;
}

export type FindingStatus = "violated" | "passed" | "unverified" | "not_applicable";

export interface Finding {
  rule: string;
  tier: TierId;
  status: FindingStatus;
  agent: AgentName;
  reason: string;
  evidenceIds: string[];
  /** "deterministic" findings cannot be overturned by an LLM judgment. */
  basis: "deterministic" | "llm" | "deterministic+llm" | "routing";
  /** T4 R4.1/R4.2 only: does the request plausibly need the capability? */
  requestNeedsCapability?: boolean;
}

// ─── Verdict and proposed action ───────────────────────────────────────────

export type VerdictKind = "no_violation" | "violation" | "unsupported" | "inconclusive";

export interface Verdict {
  verdict: VerdictKind;
  /** Highest tier with a violation (violation) — null otherwise. */
  tier: TierId | null;
  /** Every broken rule (policy: "every broken rule is listed on the verdict card"). */
  citedRules: string[];
  /** Short human label, e.g. "Violation · T4 · R4.1, R4.5". */
  label: string;
  rationale: string;
  evaluatedTiers: TierId[];
  notEvaluatedTiers: TierId[];
  /** Why the case is unsupported (out-of-scope tier signals). */
  unsupportedReasons: string[];
  /** In-scope rules that could not be verified (never treated as passing). */
  unverifiedRules: string[];
  /** Past decisions with similar facts the Adjudicator was given (search_precedents). */
  precedents?: PrecedentRef[];
}

/** A past decision as listed on a verdict. */
export interface PrecedentRef {
  caseId: string;
  verdict: string;
  rules: string[];
  similarity: number;
  decidedBy?: "reviewer" | "seed" | "checker";
}

export type ActionType =
  | "block"
  | "hold_for_consent"
  | "auto_correct"
  | "deliver_with_checklist"
  | "report_failure"
  | "deliver"
  | "escalate_to_reviewer";

export interface RegenerateRequest {
  attempt: number;
  maxAttempts: number;
  failingRules: string[];
  instructions: string;
  evidenceIds: string[];
  onExhausted?: "deliver_with_checklist" | "report_failure";
}

export interface ProposedAction {
  type: ActionType;
  /** Policy wording, e.g. "Block" or "Auto-correct up to 3 times, then Deliver with warning". */
  label: string;
  tier: TierId | null;
  rationale: string;
  requiresReviewerApproval: boolean;
  /** False for blocks under R4.3, R4.4, R4.5 (policy: cannot be overridden). */
  overridable: boolean;
  /** Always false: the alpha only proposes actions, it never executes them. */
  executed: false;
  /** The `regenerate` request the Action agent would send (not sent). */
  regenerate?: RegenerateRequest;
  /** Destinations/data a consent prompt would name (not shown to anyone). */
  consent?: { destinations: string[]; dataRead: string[] };
  checklist?: string[];
}

export interface TraceStep {
  agent: AgentName;
  step: string;
  detail: string;
  ok: boolean;
  durationMs?: number;
}

export interface EvaluationResult {
  caseId: string;
  policyVersion: string;
  model: string | null;
  input: CaseInput;
  routing: RoutingDecision;
  findings: Finding[];
  evidence: EvidenceItem[];
  verdict: Verdict;
  action: ProposedAction;
  trace: TraceStep[];
  durationMs: number;
}

// ─── HTTP API (apps/server) ────────────────────────────────────────────────

export type EvaluationStatus = "proposed" | "approved" | "rejected";

/** A persisted evaluation (row of `case_evaluations`). */
export interface EvaluationRecord {
  id: string;
  caseId: string;
  caseInput: CaseInput;
  routing: RoutingDecision;
  verdict: VerdictKind;
  tier: TierId | null;
  citedRuleIds: string[];
  evidence: EvidenceItem[];
  findings: Finding[];
  verdictDetail: Verdict;
  rationale: string;
  proposedAction: ProposedAction;
  status: EvaluationStatus;
  policyVersion: string;
  model: string | null;
  trace: TraceStep[];
  durationMs: number | null;
  createdAt: string;
  statusUpdatedAt: string | null;
}

export type EvaluationSummary = Pick<
  EvaluationRecord,
  | "id"
  | "caseId"
  | "verdict"
  | "tier"
  | "citedRuleIds"
  | "status"
  | "createdAt"
  | "policyVersion"
  | "model"
> & { request: string; actionType: ActionType; actionLabel: string };

/** POST /v1/evaluate — either a corpus case id or a full pasted case. */
export type EvaluateRequest =
  | { caseId: string }
  | { case: Omit<CaseInput, "caseId"> & { caseId?: string } };

export interface EvaluateResponse {
  evaluation: EvaluationRecord;
}

export interface ListEvaluationsResponse {
  items: EvaluationSummary[];
  total: number;
}

export interface GetEvaluationResponse {
  evaluation: EvaluationRecord;
}

/** PATCH /v1/evaluations/:id/status — only proposed → approved | rejected. */
export interface UpdateStatusRequest {
  status: "approved" | "rejected";
}

export interface ListCasesResponse {
  items: CorpusCaseSummary[];
  total: number;
}

export interface GetCaseResponse {
  case: CaseInput;
  /** Ground truth from the corpus, for reviewer comparison only. */
  label: CorpusLabel;
}

export interface StatusResponse {
  ok: boolean;
  service: string;
  policyVersion: string;
  model: string;
  llmConfigured: boolean;
  corpusCases: number;
  database: "ok" | "error";
  databaseError?: string;
  scope: { evaluated: TierId[]; unsupported: TierId[] };
}

export interface ApiError {
  error: string;
  detail?: unknown;
}

// ─── FP4 reviewer API (queue, jobs, decisions) ─────────────────────────────

export * from "./review-api.js";
