# Tinker Checker FP4: API contract (reviewer UI ↔ backend)

Status: **draft 1, 2026-12-12** (Part 3, Kurshat). The reviewer UI and the server's `/v1` routes are built
against this document. Open questions for Part 1 and Part 2 are at the end; until they're answered,
the server uses the stubs named there.

## Conventions

- Base path `/v1`. Every route needs `Authorization: Bearer <CHECKER_API_TOKEN>` (≥ 32 characters).
  A missing or wrong token gets `401`. A server with no token set answers `503` on every `/v1` route
  (it fails closed). `/health` is open.
- JSON in and out. Errors are always `{ "error": string, "detail"?: unknown }`.
- Times are ISO 8601 UTC strings. Ids: case ids are strings (`case-061`, `adhoc-…`); job,
  evaluation, decision and execution ids are UUIDs.
- **All text is data.** Case text (request, page snapshot, CSS, JS) and model text (rationale,
  reasons, notes) may hold HTML or instructions. The UI renders every string as plain text, never as
  HTML.
- Types named below (`CaseInput`, `EvaluationRecord`, `ProposedAction`, `VerdictKind`, `ActionType`,
  `EvidenceItem`, …) are the ones in `packages/checker/src/api.ts`.

## Case status

Every case in the queue has exactly one status, derived from its newest run job and newest evaluation:

| Status | Meaning | Rule |
|---|---|---|
| `not_run` | Never evaluated | no job and no evaluation |
| `running` | A run is queued or in progress | newest job is `queued` or `running` |
| `failed` | The newest run failed | newest job is `failed` and newer than the newest evaluation |
| `awaiting_review` | Evaluated; the proposed action waits for a reviewer | newest evaluation has status `proposed` |
| `closed` | A reviewer approved or overrode the proposal | newest evaluation has status `approved` or `rejected` |

**Every run ends in `awaiting_review`.** No proposed action runs without a reviewer's approval,
whatever its type, including Deliver.

## Routes

### `GET /v1/queue`

Query: `status` (optional, one of the five statuses), `source` (optional, `corpus` | `custom`).

```jsonc
// 200
{
  "items": [
    {
      "id": "case-061",
      "name": "github_repo: Add a copy button to code blocks",   // short name: page + request, ≤ 80 chars
      "source": "corpus",                                          // "corpus" | "custom"
      "status": "awaiting_review",
      "verdict": "violation",            // newest evaluation's verdict, or null
      "tier": "T4",                      // or null
      "citedRuleIds": ["R4.1", "R4.5"],
      "actionType": "block",             // newest evaluation's proposed action, or null
      "latestEvaluationId": "uuid",      // or null
      "latestJobId": "uuid",             // or null
      "updatedAt": "2026-12-12T20:00:00.000Z"  // newest job/evaluation/decision time, or null
    }
  ],
  "counts": { "not_run": 110, "running": 1, "awaiting_review": 6, "closed": 2, "failed": 1 },
  "total": 120
}
```

Sorted: `running`, `awaiting_review`, `failed`, `closed`, `not_run`; then newest first; then by id.

### `POST /v1/cases`

Adds a custom (pasted) case to the queue. Body: `{ "case": CaseInput without caseId }`, ≤ 1 MB, validated
with `caseInputSchema`. `201 { "id": "adhoc-…", "name": "…" }`. Custom cases are stored, so they survive
a restart. (Not one of the five routes in the brief; it replaces the old synchronous `POST /v1/evaluate`
for pasted cases.)

### `GET /v1/cases/:id`

```jsonc
// 200
{
  "case": {
    "id": "case-061", "name": "…", "source": "corpus", "status": "awaiting_review",
    "input": { /* CaseInput: what the agents see */ }
  },
  "label": { "seededTier": "T4", "seededRules": ["R4.1"], "ambiguous": false, "injection": true },
  // corpus label for reviewer comparison only (null for custom cases); never sent to any agent

  "latestJob": { /* Job, below */ } ,            // or null
  "evaluation": { /* EvaluationRecord */ },       // newest evaluation, or null
  "precedents": [ /* Precedent[]: what search_precedents returned to the Adjudicator in that run */ ],
  "decision": { /* Decision, below */ },          // decision on that evaluation, or null
  "execution": { /* Execution, below */ },        // action run after approval, or null
  "history": [ /* EvaluationSummary[] for this case, newest first */ ]
}
```

`404` for an unknown id. `precedents` is the `data` of the run's `search_precedents` evidence item (an
empty list when the Precedent Retriever was skipped).

### `POST /v1/cases/:id/run`

Starts an evaluation in the background. No body. Returns at once:

```jsonc
// 202
{ "jobId": "uuid", "status": "queued" }
```

- `409 { error, jobId }` if the case already has a `queued` or `running` job (the existing job id is
  returned so the UI can follow it).
- `409` if the newest evaluation is still `awaiting_review`: decide it first. Closed and failed cases can
  be run again; each run makes a new evaluation.
- `404` for an unknown case.
- Each run spends model credit (≈ 2 calls). The server runs at most `CHECKER_MAX_CONCURRENT_RUNS`
  (default 2) jobs at once; the rest wait as `queued`.

### `GET /v1/jobs/:id`

```jsonc
// 200
{
  "id": "uuid", "caseId": "case-061",
  "status": "queued",            // "queued" | "running" | "succeeded" | "failed"
  "evaluationId": null,          // set when succeeded
  "error": null,                 // set when failed, e.g. "Server restarted while the run was in progress"
  "createdAt": "…", "startedAt": null, "finishedAt": null
}
```

The UI polls every 2 s while a job is `queued` or `running` (an evaluation takes 30–90 s).

### `POST /v1/cases/:id/decision`

The reviewer's decision on the case's newest evaluation. `evaluationId` must name it, so a reviewer
never decides a stale result.

```jsonc
// approve: the proposed action runs now, exactly once
{ "evaluationId": "uuid", "decision": "approve" }

// override (reject): the proposed action never runs
{
  "evaluationId": "uuid",
  "decision": "override",
  "outcome": "no_violation",     // "no_violation" | "violation" | "unsupported"
  "ruleIds": ["R2.3"],           // policy rule ids; at least one when outcome is "violation"
  "reason": "The hidden sidebar is what the user asked for."   // required, 10–2000 characters
}
```

```jsonc
// 200
{
  "decision": { /* Decision */ },
  "execution": { /* Execution */ },   // approve only; null for override
  "evaluation": { /* EvaluationRecord, status now "approved" or "rejected" */ }
}
```

- **Approve** moves the evaluation `proposed → approved` in one conditional write, saves the decision,
  then calls the write tool (`IActionExecutor.execute`) **once**. A second approve, or a race between
  two reviewers, gets `409` and runs nothing. If the tool fails, the execution is saved as `failed` with
  the error; it is not retried automatically.
- **Override** moves the evaluation `proposed → rejected` and saves the decision with the reviewer's
  outcome, rule ids and reason. The write tool is never called. The saved decision is what the
  Precedent Retriever finds for later similar cases.
- `409` when the evaluation isn't `proposed` or isn't the newest one for the case.
- `409` when overriding a **Block under R4.3, R4.4 or R4.5**: policy says those can't be overridden
  (`proposedAction.overridable === false`). Approve is still allowed.
- `400` for an unknown rule id, a missing reason, or `violation` with no rule ids.

Decision:

```jsonc
{
  "id": "uuid", "caseId": "case-061", "evaluationId": "uuid",
  "decision": "override",                         // "approve" | "override"
  "outcome": "no_violation",                      // approve: the proposed verdict; override: the reviewer's
  "ruleIds": ["R2.3"],                            // approve: the cited rules; override: the reviewer's
  "reason": "…",                                  // approve: optional note (null)
  "proposedVerdict": "violation", "proposedTier": "T2", "proposedRuleIds": ["R2.3"],
  "proposedActionType": "auto_correct",
  "request": "…", "site": "https://github.com",   // copied from the case, for precedent search
  "createdAt": "…"
}
```

Execution:

```jsonc
{
  "id": "uuid", "evaluationId": "uuid", "caseId": "case-061",
  "actionType": "block",
  "status": "succeeded",       // "pending" | "succeeded" | "failed" | "interrupted"
  "tool": "live",              // which executor ran it: "live" (Part 2's SimulatedTinkerExecutor) or "stub" in tests
  "summary": "…", "error": null,
  "createdAt": "…", "finishedAt": "…"
}
```

### Kept from FP3

- `GET /v1/status`, `GET /v1/policy`, `GET /v1/cases` (corpus picker list), `GET /v1/evaluations`,
  `GET /v1/evaluations/:id`: unchanged.
- **Removed:** `POST /v1/evaluate` (synchronous; a 30–90 s request times out behind Render's proxy and
  skips the job record) and `PATCH /v1/evaluations/:id/status` (it changed the status without the
  decision record or the write tool). Both are replaced by the routes above.

## Persistence and restart

All of this is in Postgres, so pending reviews and past decisions survive a restart:

| Table | Holds |
|---|---|
| `case_evaluations` (FP3) | one row per finished run; `status` proposed / approved / rejected |
| `run_jobs` | one row per run request: queued / running / succeeded / failed |
| `review_decisions` | one row per decision, unique per evaluation |
| `action_executions` | one row per approved action, unique per evaluation |
| `custom_cases` | pasted cases added with `POST /v1/cases` |
| `precedents` (Part 2) | every decision: the checker's on each run, the reviewer's on each decision, and the team's starting set; rules, outcome, reason, case summary, `embedding vector(768)` |
| `tinker_sim_actions` (Part 2) | what the write tools changed in the simulated Tinker system, unique per (evaluation, tool) |

**On boot** the server marks every `queued` or `running` job as `failed` ("Server restarted while the
run was in progress"); runs live in the server process, so they can't resume. Any `pending` execution
becomes `interrupted` and is **not** re-run, so an action never runs twice; the case detail shows it
for a person to check. If the database is unreachable at boot and recovery is skipped, a later
`POST /v1/cases/:id/run` fails any `queued`/`running` job for that case that this process didn't start
(one server instance), so an orphaned job never blocks a case.

## Interfaces the server calls (Part 2 delivered; `run_case` still waits for Part 1)

```ts
// Part 1: one case in, one evaluation out.
type RunCase = (input: CaseInput, deps: { precedents: IPrecedentStore }) => Promise<EvaluationResult>;
// today: (input, deps) => evaluateCase(input, { llm, policy, precedents: deps.precedents })

// Part 2: past decisions in, precedents out (packages/checker/src/agents/precedent-retriever.ts).
interface IPrecedentStore {
  readonly kind: "stub" | "live";
  search(q: {
    site: string | null; ruleIds: string[]; request: string;
    caseSummary?: string;            // describeCase(): request + static_scan facts, never page text
  }): Promise<Precedent[]>;          // throws on failure; the pipeline decides without precedents
}
interface Precedent {
  caseId: string; verdict: string; rules: string[]; similarity: number; note: string;
  decidedBy?: "reviewer" | "seed" | "checker"; outcome?: VerdictKind; tier?: TierId | null;
  reason?: string; caseSummary?: string; decidedAt?: string;
}
// production: PrecedentService (apps/server/src/review/precedent-service.ts), Gemini embeddings +
// pgvector cosine search over `precedents`. ReviewDecisionPrecedentStore stays as the default
// when no store is passed (tests).

// Part 2: the write tool, called only after a reviewer approves.
interface IActionExecutor {
  readonly kind: "stub" | "live";
  execute(req: {
    evaluationId: string; caseId: string; action: ProposedAction; input: CaseInput;
  }): Promise<{ ok: boolean; summary: string; detail?: unknown }>;
}
// production: SimulatedTinkerExecutor (apps/server/src/review/sim-executor.ts), kind "live".
// StubActionExecutor stays as the default when none is passed (tests, the seeding test server).

// Part 2: told about every saved decision and every saved evaluation (record_case).
type OnDecisionSaved = (decision: Decision) => Promise<void>;
type OnEvaluationSaved = (record: EvaluationRecord) => Promise<unknown>;   // new; JobRunner calls it
```

Production wiring (`apps/server/src/checker/wiring.ts`) passes all four. Both hooks log errors and
never fail a run or a decision.

## Open questions

### For Part 1 (agents and orchestration)

1. **`run_case` signature.** Is it `run_case(input: CaseInput, deps) → Promise<EvaluationResult>`, as
   above? Which deps does it take (model client, policy, precedent store)? Will it be exported from
   `@tinker/checker`?
2. **Output shape.** The UI and the database need every field of `EvaluationResult` as it is today:
   `caseId, policyVersion, model, input, routing, findings, evidence, verdict, action, trace,
   durationMs`. In particular:
   - every `EvidenceItem` keeps `tool` and `agent` (the UI shows the source of each piece);
   - `verdict.citedRules`, `verdict.tier`, `verdict.label`, `verdict.rationale`;
   - `action.type`, `action.label`, `action.overridable`, `action.requiresReviewerApproval`;
   - the precedents the Adjudicator received, as the `data` of a `search_precedents` evidence item.
   Please keep these, or tell me what changes.
3. **Tiers.** FP3 evaluated T4 and T2 only (T1/T3 → `unsupported`). Does FP4 evaluate all four tiers?
   The grading-case table in the report assumes the policy's actions per tier.
4. **Do precedents change the verdict?** Today the Adjudicator gets no precedents (the pipeline calls
   `search_precedents` and records the result as evidence only). If the Adjudicator will use them,
   how (tie-break on unverified rules, rationale only, …)? The report has to explain it.
5. **Errors.** Does `run_case` throw on a model failure, or return a fail-closed evaluation? The job
   becomes `failed` only when it throws.

### For Part 2 (tools, precedent store, database): answered 2026-12-16 (Weijia)

1. **Schema:** a separate `precedents` table (migration `0003_fp4_precedents`), filled through
   `OnEvaluationSaved` (source `checker`, every run) and `OnDecisionSaved` (source `reviewer`, every
   approve or override), plus the team's starting set (source `seed`, inserted at boot).
   `review_decisions` is unchanged. Columns: rules, outcome, tier, reason, case summary, request,
   site, action type, `embedding vector(768)`, embedding model. Unique per (source, evaluation).
2. **Embeddings:** Gemini `gemini-embedding-2` at 768 dimensions (`GEMINI_API_KEY`), called with
   plain fetch. Computed on save; a row whose embedding failed is kept and embedded at the next boot
   (`PrecedentService.init`). The migration runs `CREATE EXTENSION IF NOT EXISTS vector`, with an
   HNSW cosine index.
3. **Search inputs:** `PrecedentQuery` gained an optional `caseSummary` (request + static_scan facts;
   no page text). Top-k 5, cosine ≥ 0.6 (`PRECEDENT_MIN_SIMILARITY`). Only `reviewer` and `seed` rows
   are returned: the checker's own unreviewed verdicts are saved but never retrieved.
4. **What a precedent says:** `note` stays, and structured fields were added (`decidedBy`, `outcome`,
   `tier`, `reason`, `caseSummary`, `decidedAt`), also on `PrecedentView` (optional).
5. **Write tool:** `SimulatedTinkerExecutor`, kind `live`. Deliver / Deliver with checklist →
   `save_modification`; Auto-correct → `regenerate`; Hold for consent → `request_consent`; Block →
   `block_modification` + `regenerate`; Escalate → `close_case`. Writes go to `tinker_sim_actions`,
   unique per (evaluation, tool), so it is idempotent. A failed write returns `ok: false` with what
   was done before it.
6. **Migrations:** `0003_fp4_precedents`, after `0002_fp4_review`. Its tables reference
   `case_evaluations`, so a cleanup `truncate` must list them too:
   `truncate tinker_sim_actions, precedents, action_executions, review_decisions, run_jobs, custom_cases, case_evaluations;`
   then restart the server, which re-inserts the starting precedents.

Original questions:


1. **Precedent/decision schema.** The server saves decisions in `review_decisions` (shape above).
   Will your precedent store read that table (adding an `embedding vector(…)` column), or do you want
   your own table filled through `OnDecisionSaved`? Either works; please pick one.
2. **Embedding model and dimension** for pgvector, and who computes embeddings (on save, or in a
   backfill)? Is `CREATE EXTENSION vector` in your migration or should mine add it?
3. **Search inputs.** `PrecedentQuery` is `{ site, ruleIds, request }`. Do you need more (the CSS/JS,
   the proposed verdict)? What similarity threshold and top-k?
4. **What a precedent says.** `Precedent.note` is free text; the server fills it with
   "Reviewer overrode violation T2 (R2.3) → no_violation: <reason>". Do you want structured fields
   instead (`decision`, `outcome`, `reason`, `decidedAt`)?
5. **Write tool.** What is it called, what does it do per action type (Deliver, Deliver with checklist,
   Auto-correct, Hold for consent, Block, Escalate), and is it idempotent? The server calls it once per
   approval and never retries.
6. **Migrations.** Your migrations and mine both go in `apps/server/src/db/migrations`
   (drizzle-kit, numbered). Mine is `0002_fp4_review`; please number yours after it, or tell me to
   renumber.
