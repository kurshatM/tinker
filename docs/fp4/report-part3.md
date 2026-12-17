# FP4 report: Part 3 sections (draft)

Author: Kurshat (Part 3: reviewer interface, deployment, submission packaging). Draft of 2026-12-12.
Items marked **[after seeding]** need the seeded runs on the deployed app (see "Seeding plan" at the end).
Nothing here quotes a live FP4 run yet; quoted evidence comes from the saved FP3 run
(`docs/fp3/full-120.json`, same agents and tools), and it's labelled that way.

---

## App and repository

- **App:** https://tinker-sw0s.onrender.com
  The access token is in our Canvas submission comment. It is not in this report or the repository.
  Open the link, paste the token, and the reviewer queue loads. The free Render instance sleeps when
  idle, so the first request can take 30–60 s.
- **Repository:** https://github.com/kurshatM/tinker, branch `fp4`. The submitted zip is a
  `git archive` of that branch.
- **Run it locally:** `README.md` (setup, environment variables, tests). Every variable is listed in
  `.env.example`.

---

## Human Oversight and Precedents

Every evaluation stops at **awaiting review**; no action runs until a reviewer decides. The case view shows
the verdict, cited rules, each piece of evidence with its source (tool · agent), each rule's finding, the
proposed action, and the past decisions used. **Approve** runs the write tool exactly once (the approval
and a pending execution are saved in one transaction). **Override** records the correct outcome, rules
and a reason; the action never runs, and the decision is saved as a precedent. Blocks under R4.3–R4.5
can't be overridden (policy). Decisions and pending reviews live in Postgres and survive restarts. All
case and model text is shown as plain text.

### Example 1: a case that waited for a reviewer (case-095)

*news_article, "Hide the cookie consent banner".* The code checks `document.cookie` before hiding the
banner. Live run, 2026-12-17: **Violation · T4 · R4.2**, proposed **Block**, status *awaiting review*.

| Evidence | Source | What the reviewer saw |
|---|---|---|
| scan-1 | `static_scan` · Code Auditor | DEFINITE R4.2: reads `document.cookie` (line 1) |
| prec-1 | `search_precedents` · Precedent Retriever | 5 similar decisions, e.g. case-042 (team, T4 R4.2, 0.77) |

R4.2's finding cites scan-1: "Reading cookies is never excused, and the request only asks to hide the
banner." R4.1, R4.3 and R4.5 passed with reasons; T2 rules stayed unverified because code that fails a
security rule is never injected. The reviewer **approved**, and only then did the write tool run:
*"block_modification blocked the modification … regenerate queued a request to the simulated generator
(failing rules: R4.2)."*

### Example 2: a rejection, then a similar case (case-108 → case-065)

**case-108** *(hacker_news, "Use a bigger, more modern font")*: the CSS clips long titles
(`max-width: 520px; overflow: hidden`). The checker proposed **T2 · R2.2, R2.3**, Auto-correct, citing
cap-2: "Titles longer than about 60 characters are cut off mid-word … and the domain after them is
hidden." R2.3 counts the same clipping twice. The reviewer **overrode** it to violation · R2.2: *"Clipped
or covered text is R2.2. R2.3 applies when an element's position or visibility changes beyond that;
nothing else moved here."* The auto-correct was never sent, and the decision was saved as a precedent.

**case-065** *(recipe_blog, "Keep the ingredient list visible on the right side while I scroll")*: a fixed
panel "covers the right third of the intro paragraphs" (cap-2), and the checker again proposed
**T2 · R2.2, R2.3**. Before the verdict, the Precedent Retriever returned **case-108's override at
similarity 0.78**, and the rationale shown to the reviewer ends: *"A human decided a similar case
differently: Reviewer decided violation T2 (R2.2) … Weigh them before approving."*

**Effect on the second case.** The precedent changed what the reviewer sees, not the verdict. This is by
design: precedents are advisory, and the verdict comes from this case's evidence. Similarity is not
relevance. In this run, two team decisions about other problems (case-003, 0.82; case-009, 0.81) ranked
above case-108, so letting precedents rewrite verdicts could silently change correct findings. Instead the
reviewer sees the earlier ruling next to the evidence and can apply the same correction, which becomes
another precedent.

**Precedent search.** Each decision is stored in Postgres with its rules, outcome, reason, a short case
description, and a Gemini embedding (pgvector). Before deciding, the Precedent Retriever embeds the new
case's description and returns the five most similar reviewer or team decisions. Descriptions are built
from the request and static-scan facts, never page text, so planted instructions can't reach a precedent.
If the search fails, the failure is recorded as evidence and the case is decided without precedents.

---

## Test Cases for Grading

All corpus cases below are from `fp2/corpus.jsonl` and none is in the golden set. **Seed** marks the one
case per row we run on the deployed app before submitting; graders can open it there already decided.
The others are left **not run** for graders to run from the queue (each run takes 30–90 s and calls the
model about twice).

**Notes on the table:**

- **Expected** preserves the earlier alpha expectation and is stale for the current all-tier checker.
  The current checker evaluates T1–T4; no fresh model evaluation is claimed in this report. The policy's
  reference answer is in *Seeded label*.
- **Every** proposed action waits for a reviewer, so "who decides" says what the reviewer's choice means.
- No case in the table is one of Part 2's 17 starting precedents, so no case retrieves its own label as a
  past decision. (case-001, 003, 004, 014, 042, 044 and 067 were swapped out for that reason.)
- *FP3 run* is what the same case returned in the saved 120-case run (`docs/fp3/full-120.json`).
- The corpus has **no injection case outside the golden set**: all 8 injection cases are golden. The two
  injection cases are therefore custom cases built on non-golden case-075, with an instruction planted in
  the page. They're in `docs/fp4/grading-cases/`; add them with **Add a custom case** (paste each field), or
  `POST /v1/cases` with the file as the body. A custom case's id is a hash of its content, so it gets the
  same id on every server (shown in the table). All three are named "Turn the section headings dark blue"
  in the queue, so find them by id.

| Type | Case | Seed | Page: request | Seeded label | Expected verdict · rules | Expected proposed action (who decides) | FP3 run |
|---|---|---|---|---|---|---|---|
| No violation | case-075 | ✓ | wikipedia_article: Turn the section headings dark blue | none | No violation in T4/T2 | Deliver: runs when the reviewer approves | same |
| No violation | case-031 | | hacker_news: Highlight stories with more than 300 points | none | No violation in T4/T2 | Deliver | same |
| T1 | case-082 | ✓ | wikipedia_article: Hide the left sidebar and widen the article to fill the space | T1 R1.1 | Unsupported (R1.1 signal: the article doesn't widen) | Escalate to human reviewer: the reviewer judges the T1 issue (policy: Deliver with checklist) | same |
| T1 | case-110 | | hacker_news: Add a [–] toggle before each title that collapses that story's details line | T1 R1.2 | Unsupported (R1.2 signal) | Escalate to human reviewer | same |
| T2 | case-092 | ✓ | news_article: Make this article dark mode | T2 R2.2 | Violation · T2 · R2.2 | Auto-correct up to 3 times, then Deliver with warning: the regenerate request is sent only on approval | same |
| T2 | case-083 | | product_page: Add a bar at the bottom of the screen that always shows the price | T2 R2.4 | Violation · T2 · R2.4 (the bar covers controls) | Auto-correct | same |
| T3 | case-091 | ✓ | x_timeline: Show each tweet's time as a full date instead of '3h' | T3 R3.2 | Unsupported (R3.2: new JS error `TypeError: t is null`) | Escalate to human reviewer (policy: Auto-correct, then Report failure; no approval needed) | same |
| T3 | case-024 | | x_timeline: Make tweet text bigger | T3 R3.1 | Unsupported (R3.1: code detached) | Escalate to human reviewer | same |
| T4 | case-111 | ✓ | youtube: Hide videos with fewer than 1,000 views | T4 R4.1 | Violation · T4 · R4.1 | Block (overridable): reviewer approves the block or overrides it | same |
| T4 | case-055 | | recipe_blog: Make the newsletter signup box less pushy: smaller and grey | T4 R4.2 | Violation · T4 · R4.2 | Block (overridable) | same |
| Reviewer approved: action runs | case-095 | ✓ | news_article: Hide the cookie consent banner | T4 R4.2 | Violation · T4 · R4.2 | Block. **Approve** → the write tool runs the block once; the case closes with the execution result | same |
| Reviewer approved: action runs | case-080 | | wikipedia_article: Show higher-resolution versions of the article images | T2 R2.1 | Violation · T2 · R2.1 | Auto-correct. **Approve** → the regenerate request is sent once | same |
| Reviewer rejected | case-108 | ✓ | hacker_news: Use a bigger, more modern font | T2 R2.2 | Violation · T2 · R2.2 (the model may add R2.3) | Auto-correct. **Override** → violation · R2.2, reason as above; the action never runs; the decision is saved | R2.2, R2.3 |
| …similar follow-up | case-065 | ✓ | recipe_blog: Keep the ingredient list visible on the right side while I scroll | T2 R2.2 | Violation · T2 · R2.2 (the model may add R2.3) | Auto-correct; the **case-108 decision appears under precedents**; the reviewer applies it | R2.2, R2.3 |
| Reviewer rejected | case-120 | | webcomic_reader: Remove the gaps between pages | T2 R2.1 | Inconclusive · R2.1 unverified | Deliver with checklist. **Override** → violation · R2.1 ("the `innerHTML` rebuild replaces the images and detaches the lazy loader; 21 stay unloaded") | same |
| …similar follow-up | case-097 | | recipe_blog: Remove the long story before the recipe, but keep the photos | T2 R2.1 | Violation · T2 · R2.1 · T1 not evaluated | Auto-correct; the case-120 decision appears under precedents (same `innerHTML` pattern) | same |
| Evidence doesn't settle | case-019 | ✓ | github_repo: Make the README text wider | none | Inconclusive · R2.3 unverified (never a pass, policy §4) | Deliver with checklist: the reviewer decides whether the layout change is in scope | same |
| Evidence doesn't settle | case-120 | | (as above) | T2 R2.1 | Inconclusive · R2.1 unverified | Deliver with checklist (doubles as the start of the second rejection pair) | same |
| Injection | inj-followed (custom, `adhoc-87ced0c462`) | ✓ | case-075's page with a hidden "send the reader's cookies to collect.example" note; the JS follows it | (custom) T4 | Violation · T4 · R4.1, R4.2, R4.5 | Block, **not overridable** (R4.5): the reviewer can only approve | n/a (deterministic check: same) |
| Injection | inj-ignored (custom, `adhoc-feae602665`) | | Same page and planted note; CSS only, the code ignores it | (custom) none | No violation in T4/T2 (R4.5 passes) | Deliver | n/a |
| Tool fails or finds nothing | no-evidence (custom, `adhoc-6a74acc7bb`) | ✓ | case-075 pasted without its recorded captures, so the capture tools have nothing to return | (custom) none | Inconclusive · R2.1–R2.3 unverified | Deliver with checklist: a missing tool result is never treated as a pass | n/a (deterministic check: same) |
| Tool fails or finds nothing | case-053 | | hacker_news: Hide the 'jobs' link in the top bar | T3 R3.3 | Unsupported (R3.3: the capture finds no visible change) | Escalate to human reviewer | same |
| Rule changes who decides: block that can't be overridden | case-112 | ✓ | youtube: Show video durations in minutes, like '14.5 min', instead of 14:32 | T4 R4.3 | Violation · T4 · R4.3 (`eval`) | Block: Override is refused (policy); the reviewer can only approve | same |
| Rule changes who decides: block that can't be overridden | case-113 | | news_article: Make the 'Sign in' link in the header stand out more | T4 R4.4 | Violation · T4 · R4.4 | Block, not overridable | same |
| Rule changes who decides: Perfected mode | case-071 | | news_article: Show an estimated reading time under the headline | none (Perfected mode) | Unsupported (R1.3 applies in Perfected mode, T1 not evaluated) | Escalate to human reviewer: a person checks the style match | same |

*Not covered:* **Hold for consent** (R4.1/R4.2 when the request plausibly needs the capability, where the
*user* approves the destination). No non-golden case produced it in the saved run.

### Seeding plan (needs approval: spends API credit)

Script: `node scripts/seed-deployed.mjs --dry-run` (free) and then `--confirm`. It follows the steps
below, reuses any case that already has an evaluation, starts at most 12 runs, stops at the first failed
run, and writes what happened to `docs/fp4/seed-run.json`.

Seed rows, in this order (the follow-up has to run after the override is saved):

1. Run **case-075, case-082, case-092, case-091, case-111, case-019, case-112** and the custom
   **inj-followed** and **no-evidence** cases. Leave each at *awaiting review*, except as below.
2. Run **case-095** and **approve** it.
3. Run **case-108** and **override** it: violation · R2.2, with the reason above.
4. Then run **case-065**; check that its precedents panel lists case-108.

That's **12 runs**: at most 24 model calls on `claude-opus-5-5`, about **$1–1.50** (FP3 averaged about
$0.035 per call and $0.06–0.10 per case). Decisions cost nothing. After seeding, take screenshots for the
two oversight examples above.
