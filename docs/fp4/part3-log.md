# FP4 Part 3 log (reviewer interface, deployment, packaging)

Owner: Kurshat. Branch: `fp4` (from `fp3-alpha` @ 10b8a2c, pushed to origin).
This file is the running log and task list. A later session should be able to resume from it.

## Task list

| # | Task | Status |
|---|---|---|
| 0a | Create and push `fp4` from `fp3-alpha` | done |
| 0b | Review Pranav's PR #1 → `docs/fp4/pr-review-pranav.md` | done (2 blockers) |
| 1 | API contract → `docs/fp4/api-contract.md` | done (draft 1; open questions for Part 1/2) |
| 2 | Reviewer interface (queue, case detail, approve/override, background runs, restart recovery, tests) | done (stubs for Part 1/2 pieces) |
| 3 | Deployment (fp4 builds; Render steps) | todo |
| 4a | README + `.env.example` | todo |
| 4b | Secret scan (history + tree), report only | todo |
| 4c | Report draft → `docs/fp4/report-part3.md` | todo |
| 4d | Final zip (`git archive` from fp4), once everything is merged and frozen | blocked: waiting for merges |

## Blocked on teammates

| Owner | What | Stub in place |
|---|---|---|
| Part 1 | `run_case` entry point: not on any branch yet | `RunCase` in `apps/server/src/review/jobs.ts`, defaulting to `evaluateCase` (FP3 pipeline) |
| Part 1 | Precedents don't reach the Adjudicator: `search_precedents` results are recorded as evidence only (`packages/checker/src/pipeline.ts`), so a precedent can't change a verdict yet | none needed; the report says so |
| Part 2 | Write tool: not on any branch yet | `StubActionExecutor` (`apps/server/src/review/executor.ts`): records what it would do, changes nothing |
| Part 2 | Embedding precedent search (pgvector) and the precedent/decision schema | `ReviewDecisionPrecedentStore` (`apps/server/src/review/precedents.ts`): rule + request-word + site overlap over `review_decisions` |
| Part 4 | PR #1 targets `main` and has the `sent_to_reviewer` blocker | n/a, see `docs/fp4/pr-review-pranav.md` |

Open questions for each are in `docs/fp4/api-contract.md`.

## Decisions

- **Every run waits for a reviewer**, whatever the proposed action (Deliver included). The brief says every consequential action waits; delivering code into a page is consequential.
- **Approve = the write tool runs once.** The evaluation's `proposed → approved` change, the decision row and a `pending` execution row are written in one atomic step, so two clicks (or two reviewers) can't run it twice; `action_executions.evaluation_id` is unique as a backstop. A failed tool call is recorded, never retried.
- **Override = reject with a correct outcome.** Outcomes: `no_violation`, `violation` (≥ 1 rule), `unsupported`; reason 10–2000 characters; rule ids checked against the policy. The write tool is never called.
- **Policy: blocks under R4.3/R4.4/R4.5 can't be overridden** (policy table, T4 row). The server refuses with 409 and the UI disables Override for them; Approve still works. Pick overridable cases for the report's rejection demo.
- **Restart:** on boot, queued/running jobs → `failed` ("Server restarted while the run was in progress"); `pending` executions → `interrupted`, not re-run (at most once beats at least once for an action). Single-instance assumption: fine on Render free (one instance); with several instances, boot recovery would fail another instance's live jobs.
- **Removed** `POST /v1/evaluate` (synchronous; a 30–90 s request risks the proxy timeout) and `PATCH /v1/evaluations/:id/status` (changed status with no decision record or tool run). Pasted cases now go through `POST /v1/cases`, then Run.
- **Shared types** for the new routes live in `packages/checker/src/review-api.ts`, re-exported by one line in `api.ts` (type-only glue in Part 1's package; nothing else there changed).
- **Corpus label** stays visible in the case view behind a "Show seeded label" toggle, as in FP3 (reviewer comparison only; never sent to agents).
- **Plain text:** there was no `{@html}` in the FP3 review UI to remove; a test now fails if `{@html}`, `innerHTML`, `outerHTML`, `insertAdjacentHTML` or `document.write` appears in any review source, and server-renders the queue and case views with hostile text in every case/model field.
- New concurrency limit `CHECKER_MAX_CONCURRENT_RUNS` (default 2) to cap parallel spend.

## Needs the user

(filled in as found)

## Session notes

- 2026-12-12: baseline tests on fp4 with no API key: checker 95/95, server 16/16, review UI 18/18.
- Step 2 verification (no API key, nothing billed): server 26 passed + 3 skipped (Postgres test, needs `TEST_DATABASE_URL`), extension 27, checker 95; both page builds compile; svelte-check shows no errors in review files (8 pre-existing errors in `entrypoints/popup/App.svelte`). Drove the built page in headless Chromium against a local smoke server (in-memory store, no key): queue, filters, run + polling, R4.3 override refused, approve runs the stub tool once, override saves the decision. No console errors.
- Gotcha: `biome check --write` on `.svelte` files turns template-assigned `$state` lets into `const` (breaks the page). Only pass `.ts` paths to biome --write.
- The Drizzle store hasn't run against a real Postgres yet (no local Docker). Run `apps/server/src/review/drizzle-store.test.ts` with `TEST_DATABASE_URL` once Docker is available, or check on Render after deploy.
- Local Docker (colima) is not running, so there's no local Postgres. Starting it is outside the repo, so tests are database-free; a Postgres-backed test runs only when `TEST_DATABASE_URL` is set.
