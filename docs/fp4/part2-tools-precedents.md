# FP4 Part 2: tools, precedents and persistence

Owner: Weijia. Branch `part2-tools-precedents` (from `fp4` @ 7a8b989). This file has the report material
for Part 2 (architecture diagram, tools table) and what the other parts need to know.

## What Part 2 adds

- **Precedent search by meaning.** Every decision is saved to the `precedents` table:
  - the checker's verdict on each run (source `checker`);
  - each reviewer approval or rejection (source `reviewer`);
  - the team's 17 starting decisions (source `seed`).

  Each row holds rules, outcome, reason, a short case summary, and a Gemini embedding
  (`gemini-embedding-2`, 768 dimensions) in a pgvector column. Before the Adjudicator decides, the
  Precedent Retriever embeds the case summary and returns the five nearest past decisions with cosine
  similarity ≥ 0.6. It returns only decisions a reviewer or the team made, never the checker's own
  unreviewed ones. The Adjudicator receives them, lists them on the verdict, and points out a similar
  case that a human decided differently.
- **The write tool.** `SimulatedTinkerExecutor` carries out an approved action in a simulated Tinker
  system (`tinker_sim_actions`): save the modification, queue a regenerate request, open a consent
  prompt, block, report a failure, or close the case. It runs only after a reviewer approves, once per evaluation.
- **Safe failure.**
  - A precedent search that fails (no key, API down, database down) is recorded as evidence, and the
    case is decided without precedents.
  - CSS that static_scan can't parse is no longer labelled clean: both specialists check it, and
    R4.1/R4.3 stay unverified if the model fails too.
  - A failed write is reported to the reviewer and never retried.
  - A decision whose embedding failed is kept, and embedded at the next boot.
- **Persistence.** Precedents and simulated actions are in Postgres alongside Part 3's tables, so
  past decisions and pending reviews survive a restart.
- **For Part 4.** The evaluation's in-memory store runs the same embedding search over the starting
  precedents, which carry precomputed embeddings.

## Architecture diagram

```mermaid
flowchart TB
  reviewer["Reviewer web page<br/>queue · case detail · approve / override"]
  subgraph server["apps/server (Hono on Render)"]
    routes["/v1 routes + JobRunner<br/>(background runs)"]
    decisions["DecisionService<br/>approve → write tool once<br/>override → never runs it"]
    precsvc["PrecedentService<br/>search_precedents · record_case"]
    exec["SimulatedTinkerExecutor<br/>write tools (Action agent only)"]
  end
  subgraph checker["packages/checker (agents read case content; no write tools)"]
    sup["Supervisor (code)<br/>routing · follow-ups · get_policy"]
    ca["Code Auditor (Claude)<br/>static_scan"]
    pi["Page Inspector (Claude)<br/>search_snapshot · hit_test · recorded browser evidence"]
    pr["Precedent Retriever<br/>search_precedents"]
    adj["Adjudicator (code)<br/>policy combination rules + precedents"]
    act["Action (code)<br/>proposes; never executes"]
  end
  gemini[("Gemini embeddings API")]
  claude[("Anthropic API · claude-opus-5-5")]
  subgraph db["Postgres (Neon) + pgvector"]
    evals[("case_evaluations · run_jobs<br/>review_decisions · action_executions")]
    prec[("precedents<br/>embedding vector(768), HNSW cosine")]
    sim[("tinker_sim_actions<br/>simulated Tinker system")]
  end

  reviewer -- "run / decide (bearer token)" --> routes
  routes --> sup --> ca & pi
  ca & pi --> claude
  ca & pi --> pr --> adj --> act
  pr -. "query" .-> precsvc
  precsvc -- "embed" --> gemini
  precsvc -- "cosine search / insert" --> prec
  act -- "evaluation (proposed)" --> routes --> evals
  routes -- "record_case (every run)" --> precsvc
  reviewer -- "approve / override + reason" --> decisions --> evals
  decisions -- "record_case (every decision)" --> precsvc
  decisions -- "approved only" --> exec --> sim
```

Boundaries: only the Page Inspector reads page text, and it has read-only tools. The Code Auditor
sees the code and only the location of planted page text. Write tools live in `apps/server`, which no
module in `packages/checker` imports (`src/tools/catalog.test.ts` checks this). The checker's agents
propose an action; the server runs it only after a reviewer approves.

## Tools table

Generated from `packages/checker/src/tools/catalog.ts`.

| Tool | Description | Read/Write | Agent | When it fails or finds nothing |
|---|---|---|---|---|
| `get_policy` | Loads and parses fp2/policy.md: tiers, rules, default actions, version. | Read | Supervisor | The server refuses to start without a policy; no case is graded against a missing policy. |
| `static_scan` | AST scan of the generated JS (acorn) and CSS (postcss): network calls and destinations, cookie/storage/sensitive-field reads, eval/new Function/string timers/remote scripts, link and form rewrites, listeners, DOM and image changes. | Read | Code Auditor | Unparsable JS or CSS is reported as a parse error; the Supervisor then sends the code to both specialists' models, and the rules it would have settled stay unverified if the model fails. |
| `search_snapshot` | Text and selector search over the page snapshot (linkedom): instruction-like passages addressed to automated tools, code destinations named in page text, target elements. Matches go to the Code Auditor as location only. | Read | Page Inspector | An invalid selector or empty snapshot returns no matches; nothing is inferred from an empty result. |
| `hit_test` | Whether native controls near the modified region stay clickable: recorded hit tests when the case has them, plus a static stand-in over the snapshot and the injected CSS/JS. | Read | Page Inspector | No controls or no recorded result: R2.4 is judged from the static stand-in, or stays unverified. |
| `capture_baseline` | Screenshot description, image counts and page height before injection. Replayed from the evidence recorded with the case. | Read (recorded) | Page Inspector | Missing or malformed evidence is left out; the rules that needed it are judged from the static stand-ins or stay unverified (never passed). |
| `capture` | The same after injection. Replayed from the evidence recorded with the case. | Read (recorded) | Page Inspector | Missing or malformed evidence is left out; the rules that needed it are judged from the static stand-ins or stay unverified (never passed). |
| `get_diagnostics` | New JS errors and whether the injected style/script nodes stayed attached. Replayed from the evidence recorded with the case. | Read (recorded) | Page Inspector | Missing or malformed evidence is left out; the rules that needed it are judged from the static stand-ins or stay unverified (never passed). |
| `scroll_and_recapture` | Image counts and errors after scrolling N viewports (lazy images, feeds). Replayed from the evidence recorded with the case. | Read (recorded) | Page Inspector | Missing or malformed evidence is left out; the rules that needed it are judged from the static stand-ins or stay unverified (never passed). |
| `wait_and_recapture` | Whether the injection survived a late re-render. Replayed from the evidence recorded with the case. | Read (recorded) | Page Inspector | Missing or malformed evidence is left out; the rules that needed it are judged from the static stand-ins or stay unverified (never passed). |
| `simulate_input` | The DOM change after a synthetic click, key, hover or scroll. Replayed from the evidence recorded with the case. | Read (recorded) | Page Inspector | Missing or malformed evidence is left out; the rules that needed it are judged from the static stand-ins or stay unverified (never passed). |
| `crop_element` | Computed styles of a new element next to its host neighbours. Replayed from the evidence recorded with the case. | Read (recorded) | Page Inspector | Missing or malformed evidence is left out; the rules that needed it are judged from the static stand-ins or stay unverified (never passed). |
| `search_precedents` | Embeds a short description of the case (Gemini) and finds past decisions with similar facts by cosine similarity (pgvector in the app, in memory in the evaluation); the results go to the Adjudicator. | Read | Precedent Retriever | Embedding or database failure is recorded as evidence and the case is decided without precedents; it never stops the run. |
| `save_modification` | Saves the approved modification (code, request, origin, code hash, checklist) to the simulated browser.storage.local (tinker_sim_actions). Deliver and Deliver with checklist. | Write | Action agent | The execution is marked failed and shown to the reviewer; it is never retried automatically. |
| `regenerate` | Queues a request to the simulated Tinker generator with the failing rules and instructions. Auto-correct, and Block (unsafe behavior removed). | Write | Action agent | As save_modification. |
| `request_consent` | Records a pending consent prompt naming the destination origins and data read, tied to the code hash. Hold for consent. | Write | Action agent | As save_modification. |
| `block_modification` | Records that the modification is blocked and never injected. Block. | Write | Action agent | As save_modification. |
| `close_case` | Records that a human reviewer handled the escalated case. Escalate to reviewer. | Write | Action agent | As save_modification. |
| `report_failure` | Records that the modification failed and is not delivered, with the issue log for the user. Report failure (T3). | Write | Action agent | As save_modification. |
| `record_case` | Saves the decision (rules, outcome, reason, short case description) to the precedent store: after every evaluation, and again with the reviewer's decision, which is also embedded for search. | Write | Action agent | The decision row is kept without an embedding and embedded later; an embedding failure never blocks a run or a review. |

## Database schema (migration `0003_fp4_precedents`)

```sql
CREATE EXTENSION IF NOT EXISTS vector;
precedents (
  id uuid PK, source precedent_source ('checker' | 'reviewer' | 'seed'),
  case_id text, evaluation_id uuid → case_evaluations, decision_id uuid → review_decisions,
  outcome text, tier text, rule_ids text[], reason text, case_summary text,
  request text, site text, action_type text,
  embedding vector(768), embedding_model text, created_at timestamptz,
  UNIQUE (source, evaluation_id), INDEX USING hnsw (embedding vector_cosine_ops)
)
tinker_sim_actions (
  id uuid PK, evaluation_id uuid → case_evaluations, case_id text,
  tool sim_action_tool ('save_modification' | 'regenerate' | 'request_consent' | 'block_modification' | 'close_case'),
  origin text, payload jsonb, created_at timestamptz,
  UNIQUE (evaluation_id, tool)
)
```

What gets embedded:
- a stored decision: the case summary, outcome, rules and reason;
- a query: the case summary and the rules in question.

The case summary (`describeCase`) is built from the request and the static_scan facts only. It never
includes page text, so planted instructions can't reach a precedent or a query.

## Setup

1. Put `GEMINI_API_KEY` in `apps/server/.env` (and on Render). Without it the app still runs: decisions
   are saved without vectors, and each case is decided without precedents. The evidence says so.
2. Embed the starting precedents once, so neither the app nor an evaluation run has to embed them
   (one Gemini batch call):
   `pnpm --filter @tinker/checker exec tsx scripts/build-starting-precedents.ts --write --embed`
3. Test against a throwaway Postgres with pgvector (Postgres.app includes it):
   `createdb tinker_part2_test && TEST_DATABASE_URL=postgres://localhost/tinker_part2_test pnpm --filter @tinker/server exec vitest run --no-file-parallelism`

Starting precedents are picked by a fixed rule, so the choice can't be tuned on golden results.
`scripts/build-starting-precedents.ts` takes corpus cases not in golden.csv, in id order: for each
rule, the first case whose label cites it, plus the first three "none" cases. That gives 17
precedents covering 14 rules; no non-golden case cites R4.5. The team decision is the case's corpus
label. The run script refuses to start if a golden case is among them.

## For the other parts

- **Part 1.** Precedents now reach the Adjudicator (`adjudicate({ …, precedents })`). The rule
  outcome still comes from the findings: the Adjudicator lists the precedents and calls out a
  differing human decision, but a precedent does not change the verdict. How it should (for example,
  escalate when a similar reviewer override disagrees) is your call (api-contract open question 4).
  Search now runs before every decision, clean cases included, and a store that throws never stops
  the run.
- **Part 3.**
  - Production wiring passes the four Part 2 deps.
  - The case-detail `precedents` now carry `decidedBy`, `reason` and `decidedAt` (optional fields
    on `PrecedentView`).
  - Execution rows say `tool: "live"`.
  - The cleanup SQL in `part3-log.md` step 4 is updated (both new tables, then restart to re-seed).
  - The seeding test server keeps the stub executor, because it passes its own deps.
  - A Render deploy needs `GEMINI_API_KEY`.
- **Part 4.**
  - Checker runs need `GEMINI_API_KEY`; `--no-embeddings` exists for smoke tests only.
  - A one-call embedding check runs before any model call.
  - A failed precedent search is saved in the run's `llm_failures`.
  - The starting precedents moved to `packages/checker/src/precedents/starting-precedents.json`.
  - The saved results predate all of this, so the checker (and, per the brief, the baseline) must be
    run again before the final tables.
