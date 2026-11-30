# Tinker Checker — FP3 Alpha (Group 4)

Tinker Checker is a multi-agent policy enforcement system that grades AI-generated page modifications from Tinker against our FP2 policy (`fp2/policy.md`). It evaluates T4 (Security) and T2 (Collateral damage); cases needing T1 or T3 are marked unsupported and escalated. Enforcement actions are proposed, never executed.

**Live app:** https://tinker-sw0s.onrender.com (access token provided in the report)

## Requirements
- Node 20 (see `.nvmrc`) and pnpm
- Docker (or colima) for local Postgres
- An Anthropic API key

## Setup
```bash
nvm use
pnpm install
cd apps/server
cp .env.example .env    # set ANTHROPIC_API_KEY and CHECKER_API_TOKEN (generate with: openssl rand -hex 32)
docker compose up -d    # Postgres 16 on localhost:5432
cd ../..
pnpm --filter @tinker/server db:migrate
```

## Run
```bash
pnpm --filter @tinker/extension build:review-web   # builds the reviewer page
pnpm dev:server                                    # http://localhost:3000
```
Open http://localhost:3000, paste your `CHECKER_API_TOKEN`, pick a case, and click Run.

## Environment variables
| Variable | Purpose |
|---|---|
| `ANTHROPIC_API_KEY` | Model calls for the Code Auditor and Page Inspector |
| `CHECKER_API_TOKEN` | Shared access token required on every `/v1` route (≥ 32 characters) |
| `DATABASE_URL` | Postgres connection string (set automatically for local Docker; Neon in production) |

## Tests and corpus run
```bash
pnpm --filter @tinker/checker test
pnpm --filter @tinker/server test
pnpm --filter @tinker/checker corpus -- --llm=none   # deterministic run, no API calls
```

Full details (rules, routing, deployment, corpus results) are in [FP3_RUNNING.md](FP3_RUNNING.md). Alpha test results on the golden set are in [docs/fp3/alpha-testing-12.md](docs/fp3/alpha-testing-12.md).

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
