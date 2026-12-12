# Tinker Checker — FP4 (Group 4)

Tinker Checker is a multi-agent policy grader for page modifications that Tinker generates (CSS and
JavaScript written from a user's natural-language request). It checks each case against our policy
(`fp2/policy.md`, version 1.1): a Supervisor routes the case to a Code Auditor and a Page Inspector,
a Precedent Retriever looks up similar past reviewer decisions, an Adjudicator sets the verdict, and an
Action agent proposes the policy's action.

**Nothing runs without a person.** Every proposed action waits in a reviewer queue. Approving runs it;
overriding records the reviewer's outcome, rules and reason instead. That saved decision becomes a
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

## Requirements

- Node 20 or newer (`.nvmrc`) and pnpm 9 (`corepack enable`)
- Postgres 16: Docker or colima locally (`apps/server/docker-compose.yml`), Neon in production
- An Anthropic API key (each case run makes about 2 model calls and costs money)

## Setup

```bash
nvm use
pnpm install
cp .env.example apps/server/.env      # then set CHECKER_API_TOKEN and ANTHROPIC_API_KEY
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
| `CHECKER_MODEL` | no | Model id, default `claude-opus-5-5` |
| `CHECKER_MAX_CONCURRENT_RUNS` | no | Background evaluations at once, default 2 |
| `CORS_ORIGINS` | no | Extra allowed browser origins, comma-separated |
| `PORT`, `HOST` | no | Server bind, default `3000` / `0.0.0.0` |
| `RUN_MIGRATIONS` | no | `true` applies migrations at startup (the Docker image sets it) |
| `FP2_DIR`, `MIGRATIONS_DIR`, `REVIEW_WEB_DIR` | no | Folder overrides (set by the Docker image) |
| `TEST_DATABASE_URL` | tests only | Throwaway Postgres for the database store test |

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
docker run -p 3000:3000 -e DATABASE_URL=… -e CHECKER_API_TOKEN=… -e ANTHROPIC_API_KEY=… tinker-checker-server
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

## Evaluation (Part 4)

<!-- Pranav: fill in once the evaluation harness is merged into fp4. Suggested content:
     - what the evaluation measures (checker vs. single-call baseline on the 32 golden cases, 3 runs each)
     - the commands: plan (free) / live run (cost, call count) / scoring (no model calls)
     - where results are saved (runs file, tables) and how to regenerate Tables 1 and 2
     - the API spend of the saved run -->

_To be added by Part 4._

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
