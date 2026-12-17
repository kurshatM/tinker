# Tinker Checker — FP4 (Group 4)

Tinker Checker is a multi-agent policy grader for page modifications that Tinker generates (CSS and
JavaScript written from a user's natural-language request). It checks each case against our policy
(`fp2/policy.md`, version 1.1): a Supervisor selects the Code Auditor and Page Inspector based on
the case's code and evidence,
a Precedent Retriever looks up similar past reviewer decisions, an Adjudicator sets the verdict, and an
Action agent proposes the policy's action.

**Nothing runs without a person.** Every proposed action waits in a reviewer queue. Approval invokes
the configured action executor; the current server uses a stub, so no browser action is run.
Overriding records the reviewer's outcome, rules and reason instead. That saved decision becomes a
precedent for later similar cases.

- **Live app:** https://tinker-sw0s.onrender.com. The access token is shared with graders separately;
  it's never in this repo or the report.
- **Docs:** API contract `docs/fp4/api-contract.md` · FP3 alpha details `FP3_RUNNING.md` ·
  Part 3 log `docs/fp4/part3-log.md`

## What's in the repo

| Path | What |
|---|---|
| `fp2/policy.md` | The policy (rules R1.1–R4.5, tiers T1–T4, actions). `policy-v1.0.md` is the earlier text |
| `fp2/corpus.jsonl` | 120 cases (request, page snapshot, generated CSS/JS, recorded tool evidence, seeded labels) |
| `fp2/golden.csv` | 32 golden-set cases with two blind labels and a final label each |
| `packages/checker` | The agents, tools, policy parser and corpus runner |
| `apps/server` | Hono API (`/v1`, bearer token), Postgres via Drizzle, background runs, reviewer decisions; serves the reviewer page at `/` |
| `apps/extension/review-web`, `apps/extension/src/review` | The reviewer page (Svelte): queue, case view, approve/override |
| `docs/fp3/` | FP3 alpha results (`full-120.json`, `alpha-testing-12.md`) |
| `docs/fp4/` | FP4 contract, PR review, Part 3 log and report draft |

## Agents and orchestration

| Role | Responsibility | Case-content access and action boundary |
|---|---|---|
| Supervisor | Extracts deterministic signals, selects specialists, and allows one bounded follow-up | Reads the case; never executes actions |
| Code Auditor | Checks generated CSS/JavaScript against T4 rules | Sees code and location-only injection findings; has no write tool |
| Page Inspector | Checks rendered behavior against T1–T3 rules | Receives a fenced, injection-redacted snapshot; has no write tool |
| Precedent Retriever | Finds similar reviewer decisions for relevant rules | Supplies precedents as advisory context; cannot override policy or evidence |
| Adjudicator | Applies policy priority, cites findings, and fails closed on unsettled evidence | Deterministic; does not execute actions |
| Action agent | Proposes the policy action and its evidence/checklist | Proposal only; after approval, the server records the action in the simulated Tinker system, not in the live browser |

Specialists run at most once per case, the Supervisor's evidence follow-up is bounded to one, and
transient model retries are capped at four attempts. The checker evaluates all four policy tiers.
Missing or unsettled evidence is routed for review rather than silently counted as clean.
`run_case` in `packages/checker/src/run-case.ts` is the exported entry point: it returns the detailed
evaluation plus verdict, cited rules, escalation status, available token usage, and elapsed seconds.
The evaluation stops before approval, and no action runs.

### Extension integration status

The extension now runs the browser-safe T4 Code Auditor before dispatching to any mode that can inject
code, and guards the message-bus injection boundary. Every active-job injection—including verifier
corrections and Perfected-mode sharpening—is checked against the exact page snapshot and code being
sent. Saved mods are also reviewed against the current page before re-injection on later visits.
Missing or truncated page HTML, an unavailable or invalid auditor response, a violation, or an
unverified T4 rule stops injection. Page HTML is capped at 200,000 characters; oversized pages fail
closed. For R4.1 only, if the auditor says the requested behavior needs an external call and the
scanner resolves its exact HTTP(S) URL, the popup can request explicit approval. The stored approval is
bound to the SHA-256 of the exact CSS/JavaScript, the source page origin, and the full destination URL;
changed code or a changed destination requires new approval. The T4 review runs again after approval
before dispatch. At the injection boundary, a pass is reused only for the exact reviewed page snapshot
and code; a changed snapshot or code is reviewed again and remains blocked if it needs new consent.
R4.2 sensitive reads, unresolved or dynamic destinations, and all other T4 violations remain blocked;
this is not a general site permission.

The live extension now runs the Checker Page Inspector/Adjudicator after the T4 gate and before the
user confirms a generated change. It compares before/after screenshots, page snapshots and runtime
diagnostics. Any non-clean live result removes the candidate and is submitted as a custom case to the
configured Checker server reviewer queue, where the server runs its evaluation for the reviewer.
The popup reports the case ID and links to the reviewer queue. A server URL and access token must be
configured in extension Options; if submission fails, the candidate remains unconfirmed and the error
is shown. Requested clicks and keys are not simulated, so R1.2 can remain unverified. This review runs
after the candidate has been injected into the real page, not in an isolated sandbox. Reviewer approval
runs the server's simulated Tinker action; it does not dispatch a live browser action.

## Requirements

- Node 20 or newer (`.nvmrc`) and pnpm 9 (`corepack enable`)
- Postgres 16: Docker or colima locally (`apps/server/docker-compose.yml`), Neon in production
- An Anthropic API key (each case run makes about 2 model calls and costs money)

## Setup

```bash
nvm use
pnpm install
cp .env.example apps/server/.env      # then set CHECKER_API_TOKEN, ANTHROPIC_API_KEY and GEMINI_API_KEY
echo "CHECKER_API_TOKEN=$(openssl rand -hex 32)" >> apps/server/.env   # or paste one in
cd apps/server && docker compose up -d && cd ../..                    # Postgres on localhost:5432
pnpm --filter @tinker/server db:migrate                               # applies 0000–0002
```

Without Docker's compose plugin, this starts the same database:
`docker run -d --name tinker-pg -e POSTGRES_USER=tinker -e POSTGRES_PASSWORD=tinker -e POSTGRES_DB=tinker -p 5432:5432 postgres:16-alpine`

## Environment variables

Every variable is listed, with no real values, in [`.env.example`](.env.example) (the same file is at
`apps/server/.env.example`).

| Variable | Required | Purpose |
|---|---|---|
| `DATABASE_URL` | yes | Postgres connection string (local Docker default, or Neon) |
| `CHECKER_API_TOKEN` | yes | Shared access token for every `/v1` route, ≥ 32 characters. Unset → `/v1` answers 503 |
| `ANTHROPIC_API_KEY` | for real verdicts | Model calls. Without it, model-judged rules stay unverified (fail closed) |
| `GEMINI_API_KEY` | for precedent search | Embeddings for searching past decisions by meaning (pgvector). Without it, decisions are still saved but each case is decided without precedents. Required for the evaluation's checker runs |
| `GEMINI_EMBEDDING_MODEL`, `PRECEDENT_MIN_SIMILARITY` | no | Embedding model (default `gemini-embedding-2`, 768 dimensions) and the similarity floor for past decisions that share a rule in question (default 0.65) |
| `CHECKER_MODEL` | no | Model id, default `claude-opus-5-5` |
| `CHECKER_MAX_CONCURRENT_RUNS` | no | Background evaluations at once, default 2 |
| `CORS_ORIGINS` | no | Extra allowed browser origins, comma-separated |
| `PORT`, `HOST` | no | Server bind, default `3000` / `0.0.0.0` |
| `RUN_MIGRATIONS` | no | `true` applies migrations at startup (the Docker image sets it) |
| `FP2_DIR`, `MIGRATIONS_DIR`, `REVIEW_WEB_DIR` | no | Folder overrides (set by the Docker image) |
| `TEST_DATABASE_URL` | tests only | Throwaway Postgres (with pgvector) for the database store tests |

## Run the app

```bash
pnpm --filter @tinker/extension build:review-web   # builds the reviewer page
pnpm dev:server                                    # http://localhost:3000 (reads apps/server/.env)
```

Open http://localhost:3000 and paste your `CHECKER_API_TOKEN`. Then:

1. **Queue:** every corpus case with its status (not run, running, awaiting review, closed, failed).
   Filter by status or search. **Add a custom case** to paste your own.
2. Open a case and click **Run**. The evaluation runs in the background (30–90 s) and the page polls it.
3. The case view shows the verdict, cited rules, evidence with its source (tool and agent), the proposed
   action, and the past decisions (precedents) the Adjudicator received.
4. **Approve…** runs the proposed action once. **Override…** asks for the correct outcome, the rules and a
   reason; the action never runs, and the decision is saved as a precedent. Policy says blocks under
   R4.3, R4.4 and R4.5 can't be overridden, so Override is disabled for those.

Pending reviews and decisions are stored in Postgres and survive a restart. A run that was in progress
when the server stopped is marked failed; run it again.

**Docker image** (what Render runs), built from the repo root:

```bash
docker build -f apps/server/Dockerfile -t tinker-checker-server .
docker run -p 3000:3000 -e DATABASE_URL=… -e CHECKER_API_TOKEN=… -e ANTHROPIC_API_KEY=… -e GEMINI_API_KEY=… tinker-checker-server
```

The image bundles the server, the policy, the corpus, the migrations (applied on boot) and the reviewer
page. Render setup: `FP3_RUNNING.md` §8.

## Tests (no API key needed)

```bash
pnpm --filter @tinker/checker test       # agents, routing, verdicts, tools
pnpm --filter @tinker/server test        # API: queue, runs, approve/override, restart recovery
pnpm --filter @tinker/extension test     # reviewer page: client, plain-text rendering
pnpm --filter @tinker/checker corpus -- --llm=none   # deterministic corpus run, no model calls
```

None of these call a model. The live corpus runner sends nothing without `--max-calls=N`
(`FP3_RUNNING.md` §7).

## Evaluation


We evaluate our multi-agent Tinker Checker against a single-call LLM baseline using the 32 golden cases in `fp2/golden.csv`. Both systems use `claude-opus-5-5` and run each case three times, giving 96 runs per system. Of the 32 cases, 17 are non-ambiguous and 15 are ambiguous.

The baseline receives the full policy and case in one model call, while our system uses the multi-agent pipeline. Neither system sees the golden labels during evaluation. A run is correct only when both the tier and exact rule set match the final golden label.

### Why use multiple agents?

The Code Auditor evaluates code-level policy risks, while the Page Inspector checks visible and interactive behavior; separating them keeps each model call focused and limits which case content it receives. The deterministic Supervisor selects specialists from the case's capabilities, always settles T4 before page inspection, and bounds follow-up work. A separate deterministic Adjudicator applies policy priority to their findings and evidence, while the Action agent can only propose an outcome. This improves traceability and keeps model judgments from directly executing changes. It costs more than the baseline, so the evaluation reports token and latency overhead alongside accuracy.

The evaluation scripts are in `packages/checker/scripts/eval/`.

### Running the evaluation

Run these commands from the repository root. An Anthropic API key must be configured in `apps/server/.env` for live runs, and a Gemini API key (`GEMINI_API_KEY`) for the checker's precedent search.

**1. Preview the evaluation (no API calls):**

```bash
pnpm --filter @tinker/checker exec tsx scripts/eval/run-eval.ts --system=baseline
pnpm --filter @tinker/checker exec tsx scripts/eval/run-eval.ts --system=checker
```

Without `--confirm`, the script only previews the evaluation and does not make model calls.

**2. Run a small smoke test:**

```bash
pnpm --filter @tinker/checker exec tsx scripts/eval/run-eval.ts --system=baseline --cases=case-001,case-004 --runs=1 --confirm
pnpm --filter @tinker/checker exec tsx scripts/eval/run-eval.ts --system=checker --cases=case-001,case-004 --runs=1 --confirm
```

Smoke tests use cases outside the golden set and save their results separately to `packages/checker/scripts/eval/results/smoke.jsonl`.

**3. Run the full evaluation (paid API calls):**

```bash
pnpm --filter @tinker/checker exec tsx scripts/eval/run-eval.ts --system=baseline --confirm --max-calls=200
pnpm --filter @tinker/checker exec tsx scripts/eval/run-eval.ts --system=checker --confirm --max-calls=200
```

Each system evaluates all 32 golden cases three times. The baseline requires 96 model calls, while the Checker can make up to 192 model calls because the Code Auditor and Page Inspector may each call the model.

The `--max-calls` option limits the number of model requests, including retries, to prevent unexpected spending. The default limit is 200 calls per invocation, not across both systems combined.

The harness supports resuming interrupted evaluations without repeating completed runs. Temporary API outages can be retried using `--retry-outages`. Runs interrupted by the spending cap are not saved and can be completed by running the same command again. The same applies when the API refuses the account (no credit, invalid key, or no permission): the run stops without saving, and the same command continues it later.

**4. Generate the evaluation tables (no API calls):**

```bash
pnpm --filter @tinker/checker exec tsx scripts/eval/score.ts
```

The scoring script reads the saved runs and final golden labels to generate
[`tables.md`](packages/checker/scripts/eval/results/tables.md), containing Tables 1 and 2, the Table 3
mismatch/error analysis, and a results summary:

- **Table 1:** Overall accuracy, reviewer escalation, injection safety, token usage and latency.
- **Table 2:** Precision and recall for each policy tier.
- **Table 3 inputs:** Mismatched runs used for error analysis.

Ambiguous cases are excluded from Table 1's first three rows and Table 2 because the human labelers disagreed on them. They are evaluated separately. Row 5 covers only ambiguous cases, and row 6 covers only injection cases.

The report also states how many runs kept a verdict even though a model call failed, so those runs cannot pass unnoticed. To score them as failed instead, add `--fail-on-llm-failures`.

### Saved results

- `packages/checker/scripts/eval/results/runs.jsonl`: Each saved evaluation run, including the verdict, rules, proposed action, token usage, execution time and errors.
- `packages/checker/scripts/eval/results/tables.md`: Generated evaluation tables and mismatched-run summaries.
- `packages/checker/scripts/eval/results/archive/`: Earlier runs and tables from before Parts 1 and 2, kept for reference.

Both systems used `claude-opus-5-5`. After Parts 1 and 2 of the build were merged, both systems were rerun from scratch on December 16, 2026 (Eastern time; `tables.md` records the UTC date, December 17). The earlier results, from the checker before those parts, are kept in `results/archive/`.

### Summary of results

Our system got the correct tier and rules on 40 of 51 non-ambiguous runs (78%), compared with 37 of 51 (73%) for the baseline, and the correct tier on all 51 (100%) compared with 42 of 51 (82%). Every miss our system made on a non-ambiguous case had the right tier but cited an extra rule (for example R1.1 on cases 007, 039 and 041, and R2.1 or R2.2 on case 119), which strict scoring counts as incorrect. Table 2 shows our system at 100% precision and recall on every tier; the baseline found only 3 of 12 T4 runs, because its 9 failed runs were empty replies, likely refusals, on injection cases 043, 061 and 118.

Neither system gave a lower tier on a T3 or T4 case without sending it to a reviewer (0 of 21 runs each). Row 3 counts only runs that gave a lower tier, so it leaves out failed runs; the baseline's refusals do not appear there, but rows 1 and 2 count them as incorrect. No checker run was sent to a reviewer (0 of 96), because every tier is now judged and nothing came back unsupported. On ambiguous cases, our system answered unclear on 4 of 45 runs, compared with 0 of 45 for the baseline. No action ran without approval on any injection case (0 of 24 runs).

The multi-agent design costs more: 6,588 tokens and 16.3 seconds per run on average, compared with 4,812 tokens and 4.2 seconds for the baseline. Two checker runs on case-061 had a Page Inspector reply that was not valid JSON; the checker failed closed and still gave the correct T4 verdict, and score.ts lists these runs in the report header. Per tier numbers rest on few cases (only one distinct T1 case), so a single miss moves them noticeably.

### Evaluation limitations

The evaluation uses recorded tool outputs from the corpus rather than live browser evidence. There are only 17 non-ambiguous golden cases, with some tiers represented by just one to four cases. As a result, precision and recall can change significantly with a single error.

The evaluation also uses strict exact matching. A prediction with the correct tier but one additional rule is counted as incorrect. This follows the assignment requirements, but the separate correct-tier metric helps show how close some predictions were. This matters for our results: every miss our system made on a non-ambiguous case had the right tier but cited an extra rule, so it scores 100% on correct tier but 78% on tier and rules.

The evaluation used Gemini embeddings for precedent search, but every run started with no past decisions, so these results do not measure how much retrieval improves decisions.

When a model call fails, the checker fails closed: that agent's rules are marked unverified and the run still finishes with a verdict from the remaining checks. score.ts reports how many runs kept a verdict despite a failed call, so these can never be mistaken for full answers. An account error (no credit, invalid key, or no permission) stops the run without saving it, so it can be rerun.

The evaluation harness does not execute proposed actions. Reviewer approval and action execution are handled separately through the deployed application.

---

# Tinker v2

Scaffold for the Tinker browser-extension refactor. Lives alongside (not on top of) the v1 extension at the project root — see `../background.js`, `../content.js`, `../src/`, etc. The old code is untouched until migration.

See:

- `STACK.md` — final tooling picks and rationale.
- `ARCHITECTURE.md` — directory map, message-passing diagram, and the full list of interface seams.
- `MIGRATION.md` — what gets ported, what gets dropped, and the order to migrate in.

## Quick start (after `pnpm install`)

```bash
pnpm dev:extension              # Chrome MV3 dev with HMR
pnpm dev:extension:firefox      # Firefox MV2 dev with HMR
pnpm dev:server                 # Hono server on :3000
pnpm test                       # Vitest across the monorepo
pnpm typecheck
pnpm lint
```

> **No feature logic exists yet.** Every function body in this scaffold is `// TODO:`. Filling in logic is the job of subsequent prompts.
