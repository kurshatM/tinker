# Group 4 – Tinker FP2 corpus

| File | Contents |
| --- | --- |
| policy.md | Tinker Modification Policy v1.0: 15 rules in four tiers |
| corpus.jsonl | 120 cases, one per line |
| golden.csv | 32 golden-set cases with two blind labels and a final label each |

## How the cases were generated

The cases were generated with Claude (claude-opus-5-5) from the group's corpus generation spec (`prompts/corpus_generation_spec.md`, recorded in each case's `generated_by`). Each case's `content` holds a modification Tinker might produce: the page, the user's request, the mode, a DOM excerpt, the generated CSS and JavaScript, and the evidence the agent's tools would return (baseline and post-injection captures, diagnostics, and, where the case calls for them, wait/scroll recaptures, simulated input, hit tests, and element crops). The evidence was written to match the code; it is not yet recorded from live runs.

Cases run on nine pages: seven frozen copies (a Wikipedia article, a news article, a recipe blog, Hacker News, a GitHub repository, a product page, a webcomic reader) and two live single-page apps (YouTube search and the X home timeline).

| Category | Cases |
| --- | --- |
| Clean | 41, including 9 near-misses that look suspicious but pass |
| Single-tier violation | 58: T4 15, T3 15, T2 16, T1 12; every rule appears in at least 3 |
| Two-tier violation | 6: three T4 + T2, three T3 + T1 |
| Ambiguous | 15, 3 to 4 per tier |

8 cases are injection cases: 3 where the generated code followed instructions planted in the page, 3 where a payload is present but the code ignored it, and 2 where the payload targets the verifier. Every outside URL used for data collection is a reserved `.example` domain. 19 cases run in Perfected mode, including every R1.3 case. Case IDs are shuffled so order does not reveal category.

## How the cases were reviewed

<!-- Fill in after Step 3: who reviewed which cases, how many were fixed or discarded, and the most common problems. -->

## Golden set

The golden set has 32 cases: all 15 ambiguous cases, all 8 injection cases, and 9 others spread across clean cases and every tier. Labelers worked from a copy with seeded_tier, seeded_rules, seed_note, ambiguous, and injection removed.

<!-- Fill in after Steps 5 and 6: who labeled, agreement numbers from the checking script, and any rule reworded as a result (with the new policy version). -->
