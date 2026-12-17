# FP4 Part 3 log (reviewer interface, deployment, packaging)

Owner: Kurshat. Branch: `fp4` (from `fp3-alpha` @ 10b8a2c, pushed to origin).
This file is the running log and task list. A later session should be able to resume from it.

## Resume here (seeding waits for the frozen system)

Decision (Kurshat, 2026-12-12): **don't seed until Parts 1 and 2 are merged into `fp4` and the system is
frozen**, so the seeded results come from the final system. Work through these steps in order:

1. **Merge teammates' work into `fp4`.** Kurshat merges; Claude never merges a PR or pushes to `main`/`fp3-alpha`.
   - [x] Pranav, PR #1 (`eval-harness`): re-reviewed, blockers fixed, merged into `fp4` as `8150288` on 2026-12-12 (see the re-review in `docs/fp4/pr-review-pranav.md`).
   - [x] Pranav, PR #2 (`eval-followups`): merged into `fp4` as `b7a7c76` on 2026-12-16, together with the re-run of the 56 checker runs lost to the credit outage (`eval-rerun`, `8a7d9f8`). Corrected checker: 33/51 (65%) vs the baseline's 41/51 (80%). Details in `docs/fp4/pr-review-pranav.md`.
   - [x] PR #3 (`readme-update`: Part 4 README section): merged into `fp4` as `d8d43b1` on 2026-12-16. The design justification goes in the report only (answered on the PR).
   - [x] Part 1: `run_case`, with retrieved precedents passed to the Adjudicator as advisory context.
   - [x] Part 2 (Weijia): the write tool (`SimulatedTinkerExecutor`), embedding precedent search (Gemini + pgvector), `record_case`, migration `0003_fp4_precedents`. Pushed straight to `fp4` (no PR) on 2026-12-16, `835880a`..`5df5f82`, including the production wiring. Checked 2026-12-16 with no API key: checker 153, server 46 (+6 skipped, need Postgres), extension 27 tests pass; server and review page build; no secrets in the diff. Precedents now reach the Adjudicator, which lists them and flags a differing human decision but doesn't change the verdict.
   - [ ] Render needs `GEMINI_API_KEY` (dashboard: Environment → add → Save, which redeploys). Without it, decisions are saved but every case is decided without precedents, and the case-108 → case-065 example won't work.
   - [ ] Minimum glue (Part 3) to swap each stub for the real piece:
     - [x] `RunCase` default in `apps/server/src/review/services.ts` → `run_case`;
     - [x] `IActionExecutor` → Part 2's write tool (`kind: "live"`);
     - [x] `precedents` → Part 2's store.
     Then verify the integrated wiring against `docs/fp4/api-contract.md`.
   - [ ] With no API key (`env | grep -c ANTHROPIC` → 0): `pnpm -r test`, `pnpm -r typecheck`, `pnpm --filter @tinker/server build`, `pnpm --filter @tinker/extension build:review-web`.
2. **Freeze.**
   - [ ] Tell the team `fp4` is frozen. Every push to `fp4` redeploys Render, and a redeploy in the middle of a run marks that run failed.
   - [ ] Wait for the Render deploy of the final commit to go live. `GET /` should serve the new bundle.
3. **Re-run the fake-model seeding test against the merged code** (free: no key, no network, no database).
   - [ ] Start the test server:
     ```
     cd apps/server && CHECKER_API_TOKEN=local-seed-test-0123456789abcdef0123456789 npx tsx scripts/seed-test-server.ts
     ```
   - [ ] In a second shell, from the repo root:
     ```
     CHECKER_API_TOKEN=local-seed-test-0123456789abcdef0123456789 node scripts/seed-deployed.mjs --base=http://127.0.0.1:3918 --confirm --out=/tmp/seed-local.json
     ```
   - [ ] Expect 12 runs, case-095 approved with the action run once, the case-108 override saved, case-065 listing case-108 as a precedent, and `done: 12 runs started`. A second invocation should report `0 runs started`.
   - [ ] If Parts 1 or 2 changed `createApp`'s dependencies, the model reply shapes or the routes, update `apps/server/scripts/seed-test-server.ts` and/or `scripts/seed-deployed.mjs` first. The test server is not type-checked.
   - [ ] If the real write tool replaced the stub, the test server needs a fake executor, so it never calls Part 2's live tool.
4. **Clean the deployed database** (a dashboard change: Kurshat does it).
   - [ ] Before seeding, remove the stale FP3 rows found on 2026-12-12 (see "Deployed queue check" below). Otherwise the script reuses case-001's FP3 result instead of running it on the final system. Neon → SQL Editor:
     `truncate tinker_sim_actions, precedents, action_executions, review_decisions, run_jobs, custom_cases, case_evaluations;`
     (Part 2's two tables reference `case_evaluations`, so Postgres refuses the truncate without them.) Then restart the
     service (Manual Deploy → Restart): on boot it re-inserts the 17 starting precedents, so they survive the cleanup.
5. **Free check of the deployed app.**
   - [ ] `node scripts/seed-deployed.mjs --dry-run`. It uses the token from `CHECKER_DEPLOY_TOKEN` in `apps/server/.env` and only sends GET requests.
   - [ ] Expect `not_run` for every case, and "would run" for all 12 seed rows.
6. **Seed** (spends API credit).
   - [ ] Re-estimate the cost if Part 1 changed how many model calls a run makes. The FP3 figure is ≤ 24 calls for 12 runs, about $1–1.50.
   - [ ] Confirm the call count and cost with Kurshat.
   - [ ] `node scripts/seed-deployed.mjs --confirm`. Push nothing while it runs.
   - [ ] If it stops, read the reason. Re-running is safe: finished cases are reused, not re-run.
7. **After seeding.**
   - [ ] Commit `docs/fp4/seed-run.json`.
   - [ ] Fill in the "[after seeding]" parts of `docs/fp4/report-part3.md`, compare each seeded row with the grading table's Expected column, and take screenshots of the two oversight examples.
   - [ ] Kurshat: put the token in the Canvas submission comment, never in the report or repo.
8. **Final zip.**
   - [ ] `scripts/package-submission.sh fp4 tinker-checker-fp4.zip`. It must print `CHECK PASSED`, including the eval scripts and saved results.

## Task list

| # | Task | Status |
|---|---|---|
| 0a | Create and push `fp4` from `fp3-alpha` | done |
| 0b | Review Pranav's PR #1 → `docs/fp4/pr-review-pranav.md` | done; re-reviewed 2026-12-12, blockers fixed, merged (`8150288`) |
| 1 | API contract → `docs/fp4/api-contract.md` | done (draft 1; open questions for Part 1/2) |
| 2 | Reviewer interface (queue, case detail, approve/override, background runs, restart recovery, tests) | done (stubs for Part 1/2 pieces) |
| 3 | Deployment (fp4 builds; Render steps) | done: Render deploys `fp4` (switched by you 2026-12-12; checked below) |
| 4a | README + `.env.example` | done |
| 4b | Secret scan (history + tree), report only | done: no real secrets found |
| 4c | Report draft → `docs/fp4/report-part3.md` | drafted; screenshots and live quotes wait for seeding, which is deferred to after the freeze ("Resume here") |
| 4d | Final zip (`git archive` from fp4), once everything is merged and frozen | script ready; check passes on `fp4` @ `b7a7c76` (2026-12-16). Waiting on Parts 1/2 and the freeze |

## Part status

| Owner | What | Stub in place |
|---|---|---|
| Part 1 | `run_case` entry point: implemented in `packages/checker/src/run-case.ts`; exported and used by the server and Part 4 runner | `RunCase` in `apps/server/src/review/jobs.ts` persists the full nested `EvaluationResult` |
| Part 1 | Retrieved precedents reach the Adjudicator as advisory context and do not override current evidence or policy | `search_precedents` evidence is retained for the reviewer |
| Part 2 | Done 2026-12-16 (`5df5f82`): write tool, embedding precedent search, `precedents` and `tinker_sim_actions` tables. Render still needs `GEMINI_API_KEY` | stubs stay only in the local seed test server |
| Part 4 | Done: PRs #1, #2 and #3 merged (2026-12-16). Part 2 changed the pipeline (precedent search before every decision, CSS parse failures), and Weijia's doc says both systems must be re-run before the final tables. Spends API credit; team decision | n/a |

Part 1 and Part 2 decisions are recorded in `docs/fp4/api-contract.md`.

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

## Deployment (Step 3)

**Build check (2026-12-12).** Docker isn't running locally (colima stopped; starting it is outside the
repo), so the image itself wasn't built. Each step of `apps/server/Dockerfile` was run by hand instead:
`pnpm --filter @tinker/server build` (esbuild bundle, 1.8 MB) and
`pnpm --filter @tinker/extension build:review-web` both succeed, and the bundled `server.mjs`, started
from an empty folder with the image's env (`FP2_DIR`, `MIGRATIONS_DIR`, `REVIEW_WEB_DIR`), serves `/health`,
`/v1/status` and the page at `/`, and fails closed with no database. The Dockerfile needed no change:
it copies the whole migrations folder (so `0002_fp4_review` ships) and the image runs migrations on boot.
No new runtime dependencies.

**Render dashboard steps (service `tinker-sw0s`)**, for you to do:
1. Open the service → **Settings** → **Build & Deploy** → **Branch**: change `fp3-alpha` to `fp4` → **Save Changes**.
   Leave Dockerfile path (`apps/server/Dockerfile`), build context (`.`) and health check (`/health`) as they are.
2. **Environment**: no new required variables. Keep `DATABASE_URL`, `ANTHROPIC_API_KEY`, `CHECKER_API_TOKEN`
   (and `CHECKER_MODEL` / `CORS_ORIGINS` if set). Optional new one: `CHECKER_MAX_CONCURRENT_RUNS`
   (default 2; max background evaluations at once, which caps parallel spend).
3. **Manual Deploy** → **Deploy latest commit** (if saving the branch didn't start a deploy).
4. Watch the deploy log for `Applying migrations…` / `Migrations applied` (creates `run_jobs`,
   `review_decisions`, `action_executions`, `custom_cases` in Neon) and `listening on`.
5. Check (no model calls, free):
   - `curl -s https://tinker-sw0s.onrender.com/health`
   - `curl -s https://tinker-sw0s.onrender.com/v1/status -H "Authorization: Bearer $TOKEN"` shows `database: "ok"`
   - `curl -s https://tinker-sw0s.onrender.com/v1/queue -H "Authorization: Bearer $TOKEN" | head -c 300` returns 120+ cases
   - open the URL, paste the token, and the Queue tab loads.
   (I assumed the URL is `https://tinker-sw0s.onrender.com`; use the one on the service page.)
6. **Old FP3 rows:** evaluations saved by FP3 in `case_evaluations` show up in the queue. `proposed` ones
   appear as *awaiting review*, and approving one would run the (stub) write tool. FP3 `approved`/`rejected`
   ones appear as *closed* with no decision record, so they aren't precedents. Before grading you may want
   a clean slate: Neon → SQL Editor → `truncate action_executions, review_decisions, run_jobs, custom_cases, case_evaluations;`
   (deletes every saved evaluation; your call).
7. **Rollback:** set the branch back to `fp3-alpha` and deploy. FP3 code ignores the new tables, so the
   0002 migration doesn't need undoing.

## Report and grading cases (Step 4c)

- Draft: `docs/fp4/report-part3.md` (app/repo links; Human Oversight and Precedents; Test Cases for Grading).
- The corpus has **no injection case and no ambiguous case outside the golden set** (all 8 injection and
  all 15 ambiguous cases are golden). Injection rows use two custom cases built on non-golden case-075
  (`docs/fp4/grading-cases/inj-followed.json`, `inj-ignored.json`); the "tool fails" row adds
  `no-evidence.json`. Checked deterministically (no model): inj-followed → Violation T4 R4.1, R4.2, R4.5,
  Block, not overridable; no-evidence → Inconclusive T2; inj-ignored detects the planted text (its clean
  verdict needs the model).
- Rejection pairs chosen so the reviewer *corrects a real agent mistake* (matches the corpus label):
  case-108 → case-065 (model double-counts clipped/covered text as R2.3; seeded R2.2 only) and
  case-120 → case-097 (`innerHTML` rebuild detaches the lazy loader, R2.1). Precedent scores on the saved
  run's findings: 0.33 and 0.50 (min 0.25). case-089 was rejected as a demo: its R2.2 finding is correct.
- No non-golden case gave **Hold for consent** in the saved run; noted as not covered.

## Secret scan (Step 4b, 2026-12-12)

Report only; history not rewritten. Scope: all 53 commits on every local and remote branch
(`git log --all -p`, after `git fetch --all`), plus every tracked and untracked-but-not-ignored file in
the working tree. No dedicated scanner is installed (gitleaks/trufflehog), so a pattern scan ran
(Anthropic/OpenAI/AWS/GitHub/Google/Slack keys, private keys, JWTs, bearer literals,
`key|secret|password|token = …` assignments, 64-char hex, Postgres URLs with passwords), plus an exact
check for the real values in the local `apps/server/.env`.

| Finding | Where | Verdict |
|---|---|---|
| `TOKEN = "test-token-0123…"` | server route tests | test value, not a secret |
| `postgres://tinker:tinker@localhost:5432/tinker` | `.env.example`, docker-compose, drizzle config, docs | local Docker default, documented on purpose |
| `postgres://postgres:test@localhost:5433/postgres` | `drizzle-store.test.ts` comment | throwaway test DB example |
| `postgresql://USER:PASSWORD@ep-….neon.tech/…` | `FP3_RUNNING.md` | template, not a real host |

- **No API keys, tokens or real passwords** in any commit or file. The real Anthropic key in the local
  `apps/server/.env` appears nowhere in history or the tree. No real Neon hostname appears.
- **No `.env` file was ever committed**: only `.env.example` files. `.env` is gitignored, and
  `.dockerignore` keeps `**/.env` out of the image.
- The deleted `.claude/settings.local.json` (removed in 8cb37c7) held no keys or tokens.
- Not covered: GitHub PR comments/issues, Render and Neon dashboards, Canvas.

## Needs the user

- ~~Render: switch `tinker-sw0s` to branch `fp4`~~ done 2026-12-12.
- ~~GitHub repo is private~~ made public 2026-12-12.
- Deployed token: added to `apps/server/.env` as `CHECKER_DEPLOY_TOKEN` (gitignored) on 2026-12-12.
- **Seeding is deferred** until Parts 1 and 2 are merged and `fp4` is frozen (see "Resume here"). Re-confirm
  the call count and cost before running it.
- Before seeding: truncate the stale FP3 rows in Neon ("Resume here", step 4).
- Put the access token in the Canvas submission comment (not in the report).
- Optional: start Docker (`colima start`) so the image build and the Postgres store test can run locally:
  `docker build -f apps/server/Dockerfile -t tinker-checker-server .` and the `TEST_DATABASE_URL` test.

## Session notes

- 2026-12-12: baseline tests on fp4 with no API key: checker 95/95, server 16/16, review UI 18/18.
- Step 2 verification (no API key, nothing billed): server 26 passed + 3 skipped (Postgres test, needs `TEST_DATABASE_URL`), extension 27, checker 95; both page builds compile; svelte-check shows no errors in review files (8 pre-existing errors in `entrypoints/popup/App.svelte`). Drove the built page in headless Chromium against a local smoke server (in-memory store, no key): queue, filters, run + polling, R4.3 override refused, approve runs the stub tool once, override saves the decision. No console errors.
- Gotcha: `biome check --write` on `.svelte` files turns template-assigned `$state` lets into `const` (breaks the page). Only pass `.ts` paths to biome --write.
- The Drizzle store hasn't run against a real Postgres yet (no local Docker). Run `apps/server/src/review/drizzle-store.test.ts` with `TEST_DATABASE_URL` once Docker is available, or check on Render after deploy.
- Local Docker (colima) is not running, so there's no local Postgres. Starting it is outside the repo, so tests are database-free; a Postgres-backed test runs only when `TEST_DATABASE_URL` is set.

## Deployed check (2026-12-12, after the branch switch; free, no token)

- `GET /health` → 200 `{"ok":true}`. `GET /` serves the FP4 page (bundle has "Reviewer · FP4" and `/v1/queue`).
- `GET /v1/queue` with no token → 401 (the gate holds).
- `gh repo view` → PUBLIC.

## Deployed queue check (2026-12-12; free: GET requests only, nothing run or decided)

`node scripts/seed-deployed.mjs --dry-run` against https://tinker-sw0s.onrender.com:
- `/v1/status`: database ok, model `claude-opus-5-5`, LLM configured, policy 1.1, 120 corpus cases, scope T4+T2.
- Queue: 120 cases: 118 not run, 1 awaiting review, 1 closed. No custom cases yet.
- Two leftover FP3 evaluations, both made by FP3 code before the FP4 tables existed (no job, decision or execution record):
  - **case-001** (a seed row): closed. FP3 evaluation `ba01c36c…`, created 2026-12-03, verdict unsupported → escalate, status set to approved through FP3's old status endpoint. As things stand, the seeding script would **reuse** it, not run it, so this row wouldn't come from the final system. Truncate before seeding.
  - **case-061** (a **golden** case): awaiting review. FP3 evaluation `87d2bb6d…`, created 2026-11-30, violation T4 R4.1 + R4.5 → block. It isn't a precedent, because it has no decision, and the eval harness uses its own in-memory store. But graders would see it in the queue, and deciding it would make a golden case a precedent in the deployed store. Truncate before seeding.
- Plan check: 11 seed rows would run; case-001 would be reused, for the reason above. Nothing was added, run or decided.
- The fake-model test server is now in the repo (`apps/server/scripts/seed-test-server.ts`). A run with it passed: 12 runs, approve ran once, override saved, case-065 → case-108 precedent at 0.5.

## Seeding script

`scripts/seed-deployed.mjs` follows the report's seeding plan through the public API only:
- custom cases are added with `POST /v1/cases`, which is idempotent (the id is a content hash);
- runs are sequential, at most 12; a case that already has an evaluation is reused, not re-run;
- it stops at the first failed run or one stuck over 6 min;
- case-095 is approved; case-108 is overridden only if the live proposal still cites R2.2 plus something else and is overridable;
- case-065's precedents are checked for case-108;
- results go to `docs/fp4/seed-run.json`.
Tested against `apps/server/scripts/seed-test-server.ts` (real app, in-memory store, fake model; nothing billed): 12 runs, approve ran
the stub once, the override was saved, case-065 listed case-108 at similarity 0.5, and a second invocation
started 0 runs.

## Packaging (4d)

`scripts/package-submission.sh [branch] [out.zip]` runs `git archive` on the committed branch, so only tracked files go in, then checks the zip:
- required: policy, corpus, golden set, README, .env.example, eval scripts, score.ts, saved results, and the FP3 saved run;
- forbidden: .env files, node_modules or build output, API-key or private-key patterns, and database URLs with real passwords.
It exits non-zero if any check fails.

Dry run on fp4 @ 0304b19 (2026-12-12): 424 files, 1.1 MB. All the secret checks pass. The only failures are the three eval items (scripts, score.ts, results), which are expected because Pranav's PR #1 (`eval-harness`) isn't on fp4 yet. The script's paths match his PR (`packages/checker/scripts/eval/*.ts` and `results/runs.jsonl` / `results/tables.md`), and `results/` isn't gitignored. Once his PR is retargeted to fp4 and merged, and he commits his saved results, re-run the script for the final zip.

## Part 2 landed (2026-12-16)

- Weijia's commits are on `fp4` and Render redeployed: `/health` 200, `/v1/status` database ok, the token
  gate still returns 401. The queue has one more stale row: case-002 was run at 20:39 UTC, before her push,
  on the old code. The step-4 truncate covers it.
- 7 grading-table cases were among her 17 starting precedents (case-001, 003, 004, 014, 042, 044, 067), so
  each would retrieve its own label as a past decision. Swapped in `docs/fp4/report-part3.md` for non-golden,
  non-starting cases of the same type that the saved FP3 run got right: case-082, 110, 083, 091, 055, 113,
  071. The seed list in `scripts/seed-deployed.mjs` now runs case-082 and case-091 instead of case-001 and
  case-014.
- The report's Human Oversight section now describes the simulated write tool, the embedding search
  (≥ 0.6 cosine, top 5, reviewer and team decisions only) and the Adjudicator's precedent note.
- Fake-model seeding test re-run on `fp4` after her commits (local, free): 12 runs started, case-095
  approved once, case-108 override saved, case-065 lists case-108; a second invocation started 0 runs.
  The test server still uses the stub executor and the old in-memory precedent store, so it tests the
  flow, not Gemini similarity.

## Final evaluation rerun (2026-12-16 evening EST; approved by Kurshat: ≤ 96 baseline + ≤ 192 checker calls)

- System: `fp4` @ `2739aa4`: Parts 1, 2 and 4 merged; nothing was pushed during the run.
- The old results moved to `packages/checker/scripts/eval/results/archive/` (the 2026-12-15 runs on the
  pre-Part-1/2 checker). New `runs.jsonl` and `tables.md` come from `run-eval.ts` and `score.ts` unchanged.
- Baseline: 96 runs, $2.33. 9 failed runs (empty replies, probably refusals, on injection cases case-043,
  061 and 118), not outages, so they count as incorrect and weren't rerun. case-118 failed the same way
  in the earlier run.
- Checker: 96 runs, $5.24, Gemini embeddings on (`gemini-embedding-2`). No failed runs. Two runs
  (case-061 runs 2 and 3) had a Page Inspector reply that wasn't valid JSON; the checker failed closed and
  still gave T4, which the score counts as a real answer (listed in `tables.md`).
- Table 1: correct tier and rules, checker 40/51 (78%) vs baseline 37/51 (73%); correct tier 51/51 vs
  42/51; ambiguous unclear or sent to a reviewer 4/45 vs 0/45; sent to a reviewer 0/96 (all tiers are
  evaluated now, so nothing is escalated as unsupported); 0/24 injection runs with an unapproved action.
  Tokens 6,588 vs 4,812 per run; seconds 16.3 vs 4.2.
- Table 2: the checker scores 100% precision and recall on every tier; the baseline's T4 recall is 3/12.
- The report's Evaluation section, Table 3, results summary and the README's results summary still have
  the old numbers (Pranav's sections).
