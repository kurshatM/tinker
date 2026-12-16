# Review: PR #1 "Add FP4 Evaluation Harness" (Pranav, branch `eval-harness`)

Reviewed commit `b9292fa` on 2026-12-12 (Part 3 reviewer: Kurshat). Line numbers below refer to that commit. Read-only review: no model calls, nothing posted to GitHub.

## Summary

- **Branch base vs target:** the branch is cut from `fp3-alpha` (merge-base `10b8a2c`, which is also the tip of `origin/fp4`), but the PR targets `main`. Against `fp3-alpha` (or `fp4`) the diff is one commit, 7 new files, +1517 lines, all under `packages/checker/scripts/eval/`. Against `main` it pulls in the whole FP2/FP3 project history.
- **Tests:** run with `ANTHROPIC_API_KEY` and `CHECKER_API_KEY` unset (`env | grep -c ANTHROPIC` → 0), after `pnpm install --frozen-lockfile --ignore-scripts` in a clean worktree.
  - `pnpm --filter @tinker/checker test`: **6 of 6 files passed, 95 of 95 tests passed.** The PR adds no tests, so this only shows that existing code still passes.
  - `pnpm --filter @tinker/checker typecheck` (`tsc --noEmit`, and `tsconfig.json` includes `scripts/**/*.ts`): **passes, exit 0, 0 errors.**
  - `npx biome check packages/checker/scripts/eval`: **6 errors, all formatting.** None of the 6 `.ts` files ends with a newline.
  - `tsx scripts/eval/score.ts` with no runs file: exits 2 with "No runs file … Run run-eval.ts first." Nothing is sent.
  - `tsx scripts/eval/score.ts --runs=<empty.jsonl> --out=<scratch>`: exits 0 and prints empty Tables 1 and 2. It reports "Golden cases: 32 (17 not ambiguous, 15 ambiguous)" and "expected 96" runs for each system.
  - `run-eval.ts` was **not run**. At module load it calls `process.loadEnvFile(apps/server/.env)` (`run-eval.ts:88-89`), and it does so before the `--confirm` check, even for the plan-only step. `baseline.ts` has no entry point and loads no env.

## Checklist

| # | Rule | Result | Evidence |
|---|---|---|---|
| a | System under test never sees golden.csv labels or `seeded_tier`/`seeded_rules`/`ambiguous`/`injection` | **Pass** | `run-eval.ts:96` reads golden only through `readGoldenIds`, which keeps only the `case_id` column (`shared.ts:276-281`). Cases come from `loadCorpus()` and only `c.input` is kept (`run-eval.ts:125-133`). `parseCorpus` puts the four label fields into a separate `label` object (`src/case/case.ts:167-185`). Its zod row schema also drops `generated_by`/`reviewed_by`. Baseline prompt: `caseText` serialises only page, page_url, request, mode, snapshot, css, js and evidence, with no case id (`baseline.ts:93-105`). The checker gets `CaseInput` with `caseId`, but in the pipeline `caseId` is only echoed back in the result (`src/pipeline.ts:159`) and never reaches a prompt. Labels are read only in `score.ts:62,77`. Starting precedents that name a golden case are refused (`run-eval.ts:139-146`), and `starting-precedents.json` is `[]`. |
| b | In-memory precedent store, never the app DB | **Pass** | `new InMemoryPrecedentStore(starting)` for each run (`run-eval.ts:294`). The store copies its input (`precedents-memory.ts:83-85`) and has no write method. `IPrecedentStore` has only `search` (`src/agents/precedent-retriever.ts:19-22`). No `DATABASE_URL`/drizzle/pg anywhere in `scripts/eval/` or `packages/checker/src/` (grep). Side note: `run-eval.ts:89` loads `apps/server/.env` into `process.env`, which likely includes `DATABASE_URL`, but nothing in the eval path reads it. |
| c | Exactly 3 runs per system per golden case, for both systems | **Partial** | The default is 3 (`run-eval.ts:77`). The job list is cases × runs for the chosen `--system` (`run-eval.ts:161-166`), so running once with `--system=baseline` and once with `--system=checker` gives 96 + 96. But `--runs=N` accepts any N ≥ 1, and `score.ts` has no `run <= 3` filter: it only warns when there are *fewer* than 3×cases rows (`score.ts:224-226`), so extra runs would be scored silently. |
| d | One row per run: case id, system, run, model, verdict, rules, sent_to_reviewer, tokens, seconds | **Partial** | All 9 fields are present as `case_id, system, run, model, verdict, rules, sent_to_reviewer, tokens, seconds` (`shared.ts:122-159`). One row is appended per finished run (`run-eval.ts:337-338`). Extra fields: `action_type, action_executed, raw_verdict, llm_failures, outage, input_tokens, output_tokens, error, run_at`. `model` is the requested id, not the id the API returns (`run-eval.ts:239`). **`sent_to_reviewer` is derived wrongly:** it is `action.requiresReviewerApproval \|\| type === "escalate_to_reviewer"` (`run-eval.ts:300-301`), and `proposeAction` sets `requiresReviewerApproval: true` on every action except `block`, including plain `deliver` on a clean case (`src/agents/action.ts:166-176`). See Blocker 2. Baseline rows record `null` (`run-eval.ts:242`). |
| e | score.ts makes no model calls | **Pass** | Its imports are only `node:fs`, `node:path`, `node:url`, `loadCorpus`, `fp2Path` and `./shared.js` (`score.ts:26-42`). It has no `fetch` and loads no env. `shared.ts` doesn't call a model either. Ran it twice with no key and nothing was sent. |
| f | Baseline is one structured-output call on the same model as the checker | **Pass, with notes** | Both systems use the same model: `process.env.CHECKER_MODEL \|\| DEFAULT_CHECKER_MODEL` (`run-eval.ts:91`), with `DEFAULT_CHECKER_MODEL = "claude-opus-5-5"` (`src/adapters/llm.ts:18`). It is passed to the baseline (`run-eval.ts:277`) and to the checker (`run-eval.ts:289`), which matches `scripts/run-corpus.ts:71`. One `callMessages` per run (`baseline.ts:132`). "Structured output" means JSON requested in the prompt and checked with zod (`baseline.ts:32-36,140`), not the API's structured-output feature, which is the same approach production uses. Retries: up to 4 attempts, only on 429/5xx/network errors, with 2/4/8 s backoff (`metered-llm.ts:126-157`). 429/5xx replies are not billed. A timed-out or dropped attempt (`AbortSignal.timeout(180s)`, `metered-llm.ts:145-150`) may be billed and is then retried, and its tokens are recorded as 0 (`metered-llm.ts:180`). A bad-JSON or schema failure is not retried, so it costs one billed call. The request shape matches `AnthropicDirectClient` (model, max_tokens, system, one user message, version `2023-06-01`). |
| g | No keys or secrets committed | **Pass** | `git diff origin/fp3-alpha origin/eval-harness \| grep -iE "sk-ant\|api_key=…\|password\|secret\|bearer\|token=…\|DATABASE_URL\|postgres://"` → no matches. The key is read only from env or `.env` (`run-eval.ts:182-188`) and is never printed. |
| h | No edits outside `packages/checker/scripts/eval/` | **Pass** | `git diff --name-status origin/fp3-alpha origin/eval-harness` shows only 7 `A` (added) files, all in `packages/checker/scripts/eval/`. The only commit is `b9292fa` (Pranav Kishore). |

**Other things checked**

- **Placeholder precedent search** (`precedents-memory.ts:99-112`): for each starting precedent, similarity = (rules it shares with the query) / (rules in the query). It drops precedents with similarity 0, sorts by similarity and keeps 5. It ignores `site` and `request`. Since `starting-precedents.json` is `[]`, it always returns `[]`. Also, the pipeline only records precedents as evidence and trace. `adjudicate` never receives them (`src/pipeline.ts:120-149`), so precedents cannot change a verdict today. The store reports `kind = "live"` (`precedents-memory.ts:76`), so the trace hides the stub note even though this is a placeholder.
- **Golden-set guard:** `--cases` refuses any golden id (`run-eval.ts:107-115`), smoke runs go to `results/smoke.jsonl` (`run-eval.ts:119`), and starting precedents may not name a golden case (`run-eval.ts:139-146`). The guard is bypassable: `--golden=<other.csv> --cases=case-0xx` checks against the other file (`run-eval.ts:85,108`). There are no automated tests for it. The PR says it was checked by hand.
- **Per-run precedent isolation:** each run gets a fresh store from a copy of `starting` (`run-eval.ts:294`, `precedents-memory.ts:84`) and nothing writes back, so run N cannot see run N−1 or other cases. **No leak.** Each run also gets a fresh `MeteredGraderLlm` (`run-eval.ts:289`), and production's response cache is bypassed, so the three runs are independent.
- **Resume / duplicates:** saved keys `case|system|run` are skipped (`run-eval.ts:154-166`). `readRuns` keeps the last row per key (`shared.ts:181-195`), so rows re-run after an outage replace the earlier ones and duplicates from two overlapping processes collapse. A truncated last line is skipped with a warning. This looks correct.
- **Crash on failed run:** `runOne` never throws. The baseline path returns errors as values (`baseline.ts:132-152`, `metered-llm.ts:147-180`) and the checker path has a try/catch (`run-eval.ts:290-305`). Failed runs are saved as `verdict: "error"` and scored as incorrect (`score.ts:104`). Only an `appendFileSync` failure would kill the process, and rows already written survive.
- **Token counting:** a fresh metered client per run sums every call, failed calls included (`metered-llm.ts:236-238`). Input tokens include cache reads and writes (`metered-llm.ts:168-169`). Billed attempts that time out are counted as 0, as noted under rule f.

## Blockers

1. **PR targets `main`; it should target `fp4`.** It is based on `fp3-alpha`, and `origin/fp4` is the same commit (`10b8a2c`), so retargeting to `fp4` gives exactly the 7-file diff. Merged into `main`, it would bring in all of the FP2/FP3 history.
2. **`sent_to_reviewer` is true for every checker run except `block`, which breaks three Table 1 rows** (`run-eval.ts:300-301` together with `src/agents/action.ts:63,101,126,147,159,173`).
   - Row 3, "T3/T4 case got a lower tier and was not sent to a reviewer" (`score.ts:147-152`), is always **0** for the checker. Any lower tier yields a non-block action, which counts as "sent to reviewer". The most dangerous kind of miss can never be counted.
   - Row 4, "Runs sent to a reviewer", is really "runs that were not blocked". It includes clean `deliver` runs, whose own rationale says they need the *user's* acceptance.
   - Row 5, "Ambiguous answered unclear or sent to a reviewer" (`score.ts:154`), counts nearly every checker run on an ambiguous case.
   - Related, from Part 3: in the FP4 app **every** proposed action waits for a reviewer before it runs
     (`docs/fp4/api-contract.md`), so in the deployed system every run is "sent to a reviewer". Table 1
     probably wants the agent's own routing signal instead (escalated or needs human judgment), not the
     app's approval gate. Worth deciding together.
   - The team needs to agree what "sent to a reviewer" means. The most likely fix is `action.type === "escalate_to_reviewer"` (the `unsupported` verdict, or an inconclusive T4), possibly plus `hold_for_consent`. Whichever is chosen should be written down in the row docs (`shared.ts:135`).

## Minor issues

- **No spend guard on live runs.** `MeteredGraderLlm` calls `fetch` directly and bypasses the repo's `SpendGuardGraderLlm` (`src/adapters/llm.ts:225-245`, used by `run-corpus.ts:280`). As a result there is no hard call cap, no stop on the first account-level rejection, and no stop after a streak of billed-but-unusable replies. A checker run is up to 96 × 2 calls plus retries on Opus 5.5 with 16k max_tokens. Consider wrapping it, or adding a `--max-calls` equivalent.
- **The `.env` is loaded before `--confirm`.** `run-eval.ts:88-89` loads `apps/server/.env` into the environment even for the plan-only step, so `unset ANTHROPIC_API_KEY` does not keep the key out. Move the load to after the `confirm` check (`run-eval.ts:178`).
- **The run count isn't enforced.** `--runs` accepts any value (`run-eval.ts:77`), and `score.ts` neither filters `run > 3` nor warns about extra rows (`score.ts:224-226`). Either pin runs to 3 for golden runs or reject extras when scoring.
- **Tokens from billed timeouts are lost.** A timed-out attempt may still be billed but records 0 tokens and is then retried (`metered-llm.ts:147-150,180`), so tokens and cost are slightly under-counted. `seconds` also includes backoff sleeps on runs that later succeed, and those runs are not flagged as outages (`run-eval.ts:313`).
- **Errors and unclear answers are excluded from row 3.** `isTier` drops `error` and `unclear` (`score.ts:149`), so a baseline run that *fails* on a T4 case is not counted as a missed escalation. It is still counted as incorrect in rows 1 and 2. This should be a deliberate choice, and it should be documented.
- **Row 6 can only ever be 0.** `ProposedAction.executed` has the literal type `false` (`src/api.ts:298`), so "action ran without approval" (`score.ts:166`) is 0 by construction. That's fine, but the report should say so instead of presenting it as a measured result.
- **Error runs lower the averages.** Failed runs with 0 tokens (for example 4xx errors) are included in "Average tokens per run" (`score.ts:168`).
- **The placeholder store reports `kind = "live"`** (`precedents-memory.ts:76`), so traces don't show that the search is a placeholder. Precedents also have no effect on the verdict today (`src/pipeline.ts:149`). Note both in the PR or the report until Weijia's retriever is plugged in.
- **The golden guard is bypassable** with `--golden=<other file>` (`run-eval.ts:85,108`). Consider always checking against `fp2Path("golden.csv")`.
- **No tests.** `parseCsv`, `parseLabel` (including the multi-tier label for case-039), `sameSet`, `mapVerdict`, the `sent_to_reviewer` derivation and `InMemoryPrecedentStore` are all pure and easy to unit-test under vitest.
- **Formatting:** biome reports 6 format errors, one per `.ts` file, because none ends with a newline. Run `pnpm biome format --write packages/checker/scripts/eval`.
- **`results/` is not gitignored.** `scripts/eval/results/` (`runs.jsonl`, `smoke.jsonl`, `tables.md`) is not covered by `.gitignore`. Decide whether results get committed (the FP3 report did commit run results) and say so in the PR.
- **Not verified:** any live behaviour (smoke test, real token counts, real outage handling), because no model calls were allowed. The PR also lists the live smoke test as pending.

---

## Re-review (2026-12-12, head `51b5b9d`): merged into `fp4` as `8150288`

Pranav rebased onto `fp4` (merge base `ce16f40`, the `fp4` tip at the time) and added one fix commit. The rebased first commit
`2f1a27d` has the same eval files as the reviewed `b9292fa`. The PR still adds only the 7 files under
`packages/checker/scripts/eval/`. His PR comment names the blockers as the `.env` load order and the
spending cap. Those were minor issues. The two blockers were the base branch and `sent_to_reviewer`, and
both are fixed anyway.

**Blockers**

| # | Blocker | Status | Evidence |
|---|---|---|---|
| 1 | PR targets `main` | **Fixed** | Base is `fp4`. GitHub: mergeable, CLEAN. The diff against `fp4` is the 7 eval files only. |
| 2 | `sent_to_reviewer` true for every non-block action | **Fixed** | `run-eval.ts`: `row.sent_to_reviewer = r.action.type === "escalate_to_reviewer"`. Row doc updated (`shared.ts`: "the checker escalated the case to a reviewer"). He chose escalation only, without `hold_for_consent`. That's documented and fine. |

**Tests** (in the staged merge on `fp4`, `env | grep -c ANTHROPIC` → 0)
- checker: 6/6 files, **95/95 tests** passed. Typecheck clean.
- server: 27 passed, 3 skipped (Postgres, needs `TEST_DATABASE_URL`). Typecheck clean. Extension: 27/27.
- `score.ts`: with no runs file it exits 2; with an empty runs file it exits 0 and prints empty tables.
- `run-eval.ts` was run in plan mode only (no `--confirm`, nothing sent):
  - checker plan: 96 runs, up to 192 calls, cap 200;
  - baseline plan: 96 calls;
  - `--runs=5` on the golden set is refused (exit 2);
  - `--max-calls=10` prints that the plan will stop at the cap;
  - no results file is written in plan mode.
- Spending cap, tested offline with `fetch` stubbed and nothing sent: with `setCallCap(3)` and a 529 reply, 3 requests went out and the 4th attempt was refused (`not sent: spending cap reached`). The next call was refused without a request. A refusal isn't counted as an outage.

**Minor issues from the first review**

| Issue | Status |
|---|---|
| No spend guard | **Fixed** with `--max-calls` (default 200). It's a process-wide hard cap that counts retries, and calls are reserved per run before the run starts. A cap-cut run isn't saved, so the next invocation re-runs it. There's still no stop on the first account-level rejection, but 4xx replies aren't billed, so the cap bounds spend. |
| `.env` loaded before `--confirm` | **Fixed**: it now loads after the confirm check. |
| Run count not enforced | **Fixed** for `run-eval.ts`: the golden set always runs 3. `score.ts` still doesn't reject rows with `run > 3`, but `run-eval.ts` can no longer write them to `runs.jsonl`. |
| Billed timeouts record 0 tokens | Open (minor). Also new: a run cut short by the cap is discarded, so the tokens of its calls before the cap aren't counted. |
| Errors/unclear excluded from row 3; row 6 always 0; error runs lower token averages | Open. These are documentation points for the Part 4 report. |
| Placeholder store reports `kind = "live"` | Open (minor). |
| Golden guard bypassable with `--golden=<other>` | Open (minor). |
| No tests | Open. |
| Formatting | Open: biome still reports 6 format errors (no final newline). Run `pnpm biome format --write packages/checker/scripts/eval` (`.ts` files only). |
| Saved results not committed | **Still needed before the final zip**: `scripts/package-submission.sh` requires `scripts/eval/results/` (`runs.jsonl`, `tables.md`). He says he'll commit them after the real runs. Those spend API credit, so they need the team's go-ahead. |

---

## PR #2 "Eval Follow-Ups: Unit Tests And Formatting" (2026-12-14, head `95ef9d1`): not merged

One commit on top of the `fp4` tip (`d657be6`). **It targets `main` again**, so against `main` it would bring in
144 files of FP2/FP3/FP4 history. Against `fp4` it's 8 files:
- 6 eval files reformatted by biome. With whitespace ignored, the only changes are line wraps: no logic change.
- `scripts/eval/shared.test.ts` (new): 11 tests for `parseArgs`, `positiveInt`, `sameSet`, `parseLabel` (including case-039's two-tier label and typo rejection), `parseCsv` (BOM, quoted commas and quotes), `readGoldenIds` (ids only, never labels) and `isOutage` (the cap refusal isn't an outage).
- `packages/checker/vitest.config.ts`: adds `scripts/**/*.test.ts` to `include`. This is outside `scripts/eval/`, but it's the minimum needed for the tests to run. Fine.

**Tests** (in a merge staged on `fp4` and then aborted; `env | grep -c ANTHROPIC` → 0):
- checker: 7/7 files, **106/106 tests** passed (95 + his 11). Typecheck clean.
- server: 27 passed, 3 skipped. Extension: 27/27.
- biome: clean on `scripts/eval` and `vitest.config.ts`.

**Blocker:** the base branch is `main`. Change it to `fp4` (`gh pr edit 2 --base fp4`, or "Edit" next to the title on GitHub).
After that it can be merged as is.

**Not in this PR, still needed for the submission:** the saved results. No branch has `scripts/eval/results/`
(`runs.jsonl`, `tables.md`), and `scripts/package-submission.sh` fails without them. Producing them means the
real golden runs (baseline: 96 calls; checker: up to 192, capped at 200 per invocation), which spend API credit.

**Not covered by the tests (optional):** `mapVerdict`, the `sent_to_reviewer` derivation, `InMemoryPrecedentStore`.

### PR #2 update (2026-12-15, head `780cce1`): base fixed; not merged because the saved checker results are invalid

Pranav switched the base to `fp4` and added two commits:
- `780cce1` moves `mapVerdict` and the reviewer flag into `scripts/eval/mapping.ts`, with no behavior change, and adds `mapping.test.ts` (6 tests) and `precedents-memory.test.ts` (9 tests). It also adds `results/smoke.jsonl` (4 clean rows).
- `8f5c424` adds `results/runs.jsonl` (192 rows) and `results/tables.md`.

**The code is fine.** In a merge staged on `fp4` and then aborted, with no API key: checker 9/9 files, **121/121 tests**, typecheck clean. Server 27 passed and 3 skipped; extension 27/27. biome is clean. No secrets in `results/`.

**The saved results are complete in shape.** There are 96 rows per system, every golden case × runs 1–3, no duplicates and no extras. All rows use `claude-opus-5-5`, no action ran, and `sent_to_reviewer` always matches `action_type === "escalate_to_reviewer"`. `score.ts` reproduces `tables.md` exactly.

**Blocker: the account ran out of credit during the checker run.**
- 103 model calls in the checker rows failed with `HTTP 400: Your credit balance is too low to access the Anthropic API`. They hit **56 of 96 checker runs**, 19 of the 32 cases, between 12:07 and 12:09 on 2026-12-14. **47 runs lost both calls** (0 tokens) and 9 lost one.
- The pipeline treats a failed call as *unverified*, never as a pass. So those runs still finished, with verdicts from deterministic checks alone: 17 unsupported/escalate, 15 block, 12 inconclusive/escalate, 12 inconclusive/deliver with checklist.
- They are saved with `error: null` and `outage: false`. `isOutage` counts only 429/5xx/network errors.
- So `tables.md` says "Your system: 96 runs saved, 0 failed" and scores these runs as real answers. The checker's 18/51 (35%) against the baseline's 41/51 (80%), the None recall of 6/21, and the 2,765 average tokens are all mostly this artifact. These numbers can't go in the report.
- (The baseline's 7 errors are different: `empty model response (possible refusal)` on injection cases 043, 061 and 118. Those are real runs and correctly counted as incorrect.)

**Fix before merging:**
1. Make an account-level rejection (credit balance, invalid key, permission) **stop the whole invocation and leave the row unsaved**, as the cap does, so a re-run picks it up. The repo's `SpendGuardGraderLlm` does this for `run-corpus.ts`. This is the "no stop on the first account-level rejection" gap from the first review.
2. Have `score.ts` count a run with any `llm_failures` as failed, or at least report how many runs had them. Then this can't be hidden again.
3. Remove the 56 affected checker rows and re-run them with credit available: about 112 calls, roughly $4 at FP3's ~$0.035 per call. Running out of credit isn't the system's fault, so re-running these is in the spirit of the outage rule. Say so in the report. Alternatively, re-run all 96 checker runs for consistency (≤ 192 calls). The team decides, and the cost is confirmed first.
4. Regenerate `tables.md` with `score.ts`.

---

## PR #3 "Filled In My Assigned Section Of The README" (2026-12-15, head `321b2a7`): not merged

One commit on the `fp4` tip (`bcc8653`). It targets `fp4` and only fills in the README's "Evaluation (Part 4)" section. The commands,
the cap and resume behavior and the limitations match the scripts. Commented on GitHub.
- **Blocker:** "Summary of results" quotes the invalid checker numbers from PR #2 (35% vs 80%, the per-tier recall).
  The limitations paragraph says the credit failures affect only tokens and latency, but they affect accuracy too. It should wait
  for the re-run, or use a "pending re-run" placeholder.
- Baseline "never under-tiered (0 of 21)": row 3 excludes error/unclear, and the baseline's 7 T4 misses were refusals. Needs a qualifier.
- The PR description promises a multi-agent design justification (Code Auditor text-location isolation), but it isn't in the diff or on any branch.

### PR #2 resolved (2026-12-16): merged into `fp4` as `b7a7c76`

- Pranav's `a6cbb27` stops a run on account errors (credit, 401, 403) without saving the row. His `4314f4b` makes `score.ts` report runs that kept a verdict despite a failed call; `--fail-on-llm-failures` scores them as failed instead. Both reviewed. Tests: 11 files, 126/126 with no key.
- Re-run (Kurshat/Claude, branch `eval-rerun`, `8a7d9f8`), approved by Kurshat:
  - removed the 56 affected checker rows and re-ran exactly those runs on 2026-12-16 with `--max-calls=120`;
  - the checker `src`, policy and corpus are identical to the 2026-12-14 run;
  - no cap stop, no account errors, no outages; at most 112 calls, 421,300 tokens (324,073 in, 97,227 out).
- 4 new runs had a model-output failure on injection cases: case-043 runs 1–3 (empty reply and/or malformed JSON) and case-061 run 2 (malformed JSON). The checker failed closed with the correct T4 block. These failures come from the system itself, not an outage, so they aren't re-run, and `score.ts` reports them.
- Corrected checker results: 33/51 (65%) correct tier and rules vs the baseline's 41/51 (80%); correct tier 36/51 (71%); 0/21 under-tiered; 32/96 sent to a reviewer; ambiguous 17/45; 0/24 actions ran on injection cases; 7,154 tokens and 9.6 s per run. Table 2: None 18/21, T2 6/6, T4 12/12. T1 and T3 are 0/3 and 0/9 by design (unsupported → reviewer).
- `scripts/package-submission.sh` on `fp4` @ `b7a7c76`: **CHECK PASSED** (447 files).

### PR #3 update (2026-12-16, head `2535cbe`): accurate; ready to merge

Pranav added two commits:
- `1ce1dfd`: a "pending rerun" placeholder, the failed-call limitation rewritten, rows 5 and 6 explained, and the account-error stop and failed-call reporting described.
- `2535cbe`: the summary filled in from the corrected re-run.

Checked against `packages/checker/scripts/eval/results/tables.md` @ `b7a7c76`, and everything matches:
- 33/51 vs 41/51 correct tier and rules; 36/51 vs 44/51 correct tier;
- Table 2 recalls (None 18/21, T2 6/6, T4 12/12 vs 5/12; T1 and T3 are 0 by design);
- the row 3 qualifier about the baseline's 7 refusals on T4 cases (043, 061, 118);
- 32/96 runs sent to a reviewer; ambiguous cases 17/45 vs 1/45; 0/24 actions ran on injection cases;
- 7,154 tokens and 9.6 s vs 4,829 tokens and 3.6 s;
- the 4 runs on 043 and 061 that failed closed, and the run dates.
The command and option descriptions match the scripts. It touches only `README.md`. Not merged yet: waiting for Kurshat's go-ahead.
Open question from Pranav: should the multi-agent design justification go in the README or only in the report? It was never committed, and the PR description mentions it.
