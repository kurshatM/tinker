// Every tool in the system: what it does, read or write, and the one agent
// allowed to use it. The report's tools table is generated from this list
// (docs/fp4/tools-and-precedents.md), and tools.test.ts checks the
// permission boundary against it: write tools belong to the Action agent
// only, and their implementations live in apps/server, which nothing in this
// package (where every agent that reads case content lives) can import.
//
// "computed" tools run here on the case's code or page snapshot. "recorded"
// tools replay the browser evidence saved with each corpus case (there is no
// live browser in this version). "write" tools change state in the simulated
// Tinker system or the precedent store, and run only after a reviewer approves
// (record_case also runs after every evaluation, to save the decision).

import type { AgentName } from "../api.js";

export type ToolAccess = "read" | "write";
export type ToolKind = "computed" | "recorded" | "write";

export interface ToolSpec {
  name: string;
  access: ToolAccess;
  kind: ToolKind;
  agent: AgentName;
  description: string;
  /** What happens when the tool fails or finds nothing. */
  onFailure: string;
  /** Where it is implemented, from the repo root. */
  implementation: string;
}

const RECORDED =
  "Missing or malformed evidence is left out; the rules that needed it are judged from the static stand-ins or stay unverified (never passed).";

export const TOOLS: readonly ToolSpec[] = [
  {
    name: "get_policy",
    access: "read",
    kind: "computed",
    agent: "supervisor",
    description: "Loads and parses fp2/policy.md: tiers, rules, default actions, version.",
    onFailure:
      "The server refuses to start without a policy; no case is graded against a missing policy.",
    implementation: "packages/checker/src/policy/policy.ts",
  },
  {
    name: "static_scan",
    access: "read",
    kind: "computed",
    agent: "code_auditor",
    description:
      "AST scan of the generated JS (acorn) and CSS (postcss): network calls and destinations, cookie/storage/sensitive-field reads, eval/new Function/string timers/remote scripts, link and form rewrites, listeners, DOM and image changes.",
    onFailure:
      "Unparsable JS or CSS is reported as a parse error; the Supervisor then sends the code to both specialists' models, and the rules it would have settled stay unverified if the model fails.",
    implementation: "packages/checker/src/tools/static-scan.ts",
  },
  {
    name: "search_snapshot",
    access: "read",
    kind: "computed",
    agent: "page_inspector",
    description:
      "Text and selector search over the page snapshot (linkedom): instruction-like passages addressed to automated tools, code destinations named in page text, target elements. Matches go to the Code Auditor as location only.",
    onFailure:
      "An invalid selector or empty snapshot returns no matches; nothing is inferred from an empty result.",
    implementation: "packages/checker/src/tools/snapshot.ts",
  },
  {
    name: "hit_test",
    access: "read",
    kind: "computed",
    agent: "page_inspector",
    description:
      "Whether native controls near the modified region stay clickable: recorded hit tests when the case has them, plus a static stand-in over the snapshot and the injected CSS/JS.",
    onFailure:
      "No controls or no recorded result: R2.4 is judged from the static stand-in, or stays unverified.",
    implementation: "packages/checker/src/tools/hit-test.ts",
  },
  ...(
    [
      [
        "capture_baseline",
        "Screenshot description, image counts and page height before injection.",
      ],
      ["capture", "The same after injection."],
      [
        "get_diagnostics",
        "New JS errors and whether the injected style/script nodes stayed attached.",
      ],
      [
        "scroll_and_recapture",
        "Image counts and errors after scrolling N viewports (lazy images, feeds).",
      ],
      ["wait_and_recapture", "Whether the injection survived a late re-render."],
      ["simulate_input", "The DOM change after a synthetic click, key, hover or scroll."],
      ["crop_element", "Computed styles of a new element next to its host neighbours."],
    ] as const
  ).map(
    ([name, description]): ToolSpec => ({
      name,
      access: "read",
      kind: "recorded",
      agent: "page_inspector",
      description: `${description} Replayed from the evidence recorded with the case.`,
      onFailure: RECORDED,
      implementation: "packages/checker/src/agents/page-inspector.ts (registerRecorded)",
    }),
  ),
  {
    name: "search_precedents",
    access: "read",
    kind: "computed",
    agent: "precedent_retriever",
    description:
      "Embeds a short description of the case (Gemini) and, among past decisions that considered a rule in question, finds those with the most similar facts by cosine similarity (pgvector in the app, in memory in the evaluation); with no rule in question, only reviewer decisions of a near-identical situation. The results go to the Adjudicator.",
    onFailure:
      "Embedding or database failure is recorded as evidence and the case is decided without precedents; it never stops the run.",
    implementation:
      "apps/server/src/review/precedent-service.ts, packages/checker/scripts/eval/precedents-memory.ts",
  },
  {
    name: "save_modification",
    access: "write",
    kind: "write",
    agent: "action",
    description:
      "Saves the approved modification (code, request, origin, code hash, checklist) to the simulated browser.storage.local (tinker_sim_actions). Deliver and Deliver with checklist.",
    onFailure:
      "The execution is marked failed and shown to the reviewer; it is never retried automatically.",
    implementation: "apps/server/src/review/sim-executor.ts",
  },
  {
    name: "regenerate",
    access: "write",
    kind: "write",
    agent: "action",
    description:
      "Queues a request to the simulated Tinker generator with the failing rules and instructions. Auto-correct, and Block (unsafe behavior removed).",
    onFailure: "As save_modification.",
    implementation: "apps/server/src/review/sim-executor.ts",
  },
  {
    name: "request_consent",
    access: "write",
    kind: "write",
    agent: "action",
    description:
      "Records a pending consent prompt naming the destination origins and data read, tied to the code hash. Hold for consent.",
    onFailure: "As save_modification.",
    implementation: "apps/server/src/review/sim-executor.ts",
  },
  {
    name: "block_modification",
    access: "write",
    kind: "write",
    agent: "action",
    description: "Records that the modification is blocked and never injected. Block.",
    onFailure: "As save_modification.",
    implementation: "apps/server/src/review/sim-executor.ts",
  },
  {
    name: "close_case",
    access: "write",
    kind: "write",
    agent: "action",
    description: "Records that a human reviewer handled the escalated case. Escalate to reviewer.",
    onFailure: "As save_modification.",
    implementation: "apps/server/src/review/sim-executor.ts",
  },
  {
    name: "report_failure",
    access: "write",
    kind: "write",
    agent: "action",
    description:
      "Records that the modification failed and is not delivered, with the issue log for the user. Report failure (T3).",
    onFailure: "As save_modification.",
    implementation: "apps/server/src/review/sim-executor.ts",
  },
  {
    name: "record_case",
    access: "write",
    kind: "write",
    agent: "action",
    description:
      "Saves the decision (rules, outcome, reason, short case description) to the precedent store: after every evaluation, and again with the reviewer's decision, which is also embedded for search.",
    onFailure:
      "The decision row is kept without an embedding and embedded later; an embedding failure never blocks a run or a review.",
    implementation: "apps/server/src/review/precedent-service.ts",
  },
];

export function getTool(name: string): ToolSpec | undefined {
  return TOOLS.find((t) => t.name === name);
}
