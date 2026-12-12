# FP4 Part 3 log (reviewer interface, deployment, packaging)

Owner: Kurshat. Branch: `fp4` (from `fp3-alpha` @ 10b8a2c, pushed to origin).
This file is the running log and task list. A later session should be able to resume from it.

## Task list

| # | Task | Status |
|---|---|---|
| 0a | Create and push `fp4` from `fp3-alpha` | done |
| 0b | Review Pranav's PR #1 → `docs/fp4/pr-review-pranav.md` | in progress |
| 1 | API contract → `docs/fp4/api-contract.md` | in progress |
| 2 | Reviewer interface (queue, case detail, approve/override, background runs, restart recovery, tests) | todo |
| 3 | Deployment (fp4 builds; Render steps) | todo |
| 4a | README + `.env.example` | todo |
| 4b | Secret scan (history + tree), report only | todo |
| 4c | Report draft → `docs/fp4/report-part3.md` | todo |
| 4d | Final zip (`git archive` from fp4), once everything is merged and frozen | blocked: waiting for merges |

## Blocked on teammates

(filled in as found)

## Decisions

(filled in as made)

## Needs the user

(filled in as found)

## Session notes

- 2026-12-12: baseline tests on fp4 with no API key: checker 95/95, server 16/16, review UI 18/18.
- Local Docker (colima) is not running, so there's no local Postgres. Starting it is outside the repo, so tests are database-free; a Postgres-backed test runs only when `TEST_DATABASE_URL` is set.
