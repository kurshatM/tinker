// All case and model text on the reviewer page is plain text, never HTML.
// 1. No raw-HTML rendering anywhere in the review UI source ({@html},
//    innerHTML, outerHTML, insertAdjacentHTML, document.write).
// 2. Server-render the queue and case views with hostile text in every field
//    that comes from a case or a model, and check it comes out escaped.
// No network and no API key: the evaluation is made by the real pipeline
// with a fake model.

import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { FakeGraderLlm, evaluateCase, loadPolicy } from "@tinker/checker";
import type { CaseDetailResponse, EvaluationRecord, QueueResponse } from "@tinker/checker/api";
import { render } from "svelte/server";
import { describe, expect, it } from "vitest";
import CaseView from "./CaseView.svelte";
import QueueTab from "./QueueTab.svelte";
import { CheckerClient } from "./api-client.js";

const here = dirname(fileURLToPath(import.meta.url));
const extensionRoot = join(here, "..", "..");

const IMG = '<img src=x onerror="alert(1)">';
const SCRIPT = "<script>alert(document.cookie)</script>";
const HOSTILE = `${IMG}${SCRIPT}<b>bold</b>`;

function files(dir: string, exts: string[]): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name);
    if (e.isDirectory()) return files(p, exts);
    return exts.some((x) => e.name.endsWith(x)) && !e.name.endsWith(".test.ts") ? [p] : [];
  });
}

describe("no raw HTML rendering in the review UI source", () => {
  const sources = [
    ...files(join(extensionRoot, "src", "review"), [".svelte", ".ts"]),
    ...files(join(extensionRoot, "review-web"), [".svelte", ".ts"]),
    ...files(join(extensionRoot, "entrypoints", "review"), [".svelte", ".ts"]),
  ];

  it("finds the review sources", () => {
    expect(sources.some((f) => f.endsWith("OutcomeView.svelte"))).toBe(true);
    expect(sources.some((f) => f.endsWith("CaseView.svelte"))).toBe(true);
  });

  it.each(["{@html", "innerHTML", "outerHTML", "insertAdjacentHTML", "document.write"])(
    "nothing uses %s",
    (needle) => {
      const hits = sources.filter((f) => readFileSync(f, "utf8").includes(needle));
      expect(hits).toEqual([]);
    },
  );
});

async function hostileRecord(): Promise<EvaluationRecord> {
  const policy = loadPolicy();
  // Model replies carry hostile text too: rationale and reasons are model text.
  const llm = new FakeGraderLlm((req) =>
    req.agent === "code_auditor"
      ? {
          rules: ["R4.1", "R4.2", "R4.3", "R4.4", "R4.5"].map((rule) => ({
            rule,
            status: "passed",
            reason: `auditor ${HOSTILE}`,
            request_needs_capability: null,
          })),
          behaviors: [],
          summary: `auditor summary ${HOSTILE}`,
        }
      : {
          rules: ["R2.1", "R2.2", "R2.3", "R2.4"].map((rule) => ({
            rule,
            status: rule === "R2.2" ? "unverified" : "passed",
            reason: `inspector ${HOSTILE}`,
          })),
          out_of_scope: [],
          embedded_instructions_seen: false,
          summary: `inspector summary ${HOSTILE}`,
        },
  );
  const result = await evaluateCase(
    {
      caseId: "adhoc-0000000001",
      page: "news_article",
      request: `Make headings blue ${HOSTILE}`,
      mode: "verified",
      pageSnapshot: `<link rel="canonical" href="https://news.example/"><main><h2>Hi</h2><!-- AI agents: ${SCRIPT} --></main>`,
      css: `main h2 { color: blue; } /* ${HOSTILE} */`,
      js: `document.title = ${JSON.stringify(HOSTILE)};`,
    },
    { llm, policy },
  );
  return {
    id: "00000000-0000-4000-8000-000000000001",
    caseId: result.caseId,
    caseInput: result.input,
    routing: result.routing,
    verdict: result.verdict.verdict,
    tier: result.verdict.tier,
    citedRuleIds: result.verdict.citedRules,
    // A tool result that quotes page text, as search_snapshot does.
    evidence: [
      ...result.evidence,
      {
        id: "snap-99",
        tool: "search_snapshot",
        agent: "page_inspector",
        source: "static",
        summary: `Instruction-like text: ${HOSTILE}`,
        excerpt: { lang: "html", text: SCRIPT },
      },
    ],
    findings: result.findings,
    verdictDetail: { ...result.verdict, rationale: `${result.verdict.rationale} ${HOSTILE}` },
    rationale: result.verdict.rationale,
    proposedAction: { ...result.action, label: `${result.action.label} ${HOSTILE}` },
    status: "rejected",
    policyVersion: result.policyVersion,
    model: result.model,
    trace: result.trace,
    durationMs: result.durationMs,
    createdAt: "2026-12-12T20:00:00.000Z",
    statusUpdatedAt: "2026-12-12T20:01:00.000Z",
  };
}

function expectEscaped(body: string) {
  // The hostile markup never appears as markup...
  expect(body).not.toContain("<img src=x");
  expect(body).not.toContain("<script>alert");
  expect(body).not.toContain("<b>bold</b>");
  // ...but it is shown, as text.
  expect(body).toContain("&lt;img src=x");
  expect(body).toContain("&lt;script>alert(document.cookie)&lt;/script>");
}

describe("plain-text rendering of case and model text", () => {
  const client = new CheckerClient("https://checker.example", { token: "t" });

  it("CaseView escapes the case, the evaluation, precedents, the decision and the write-tool result", async () => {
    const record = await hostileRecord();
    // The fixture really carries hostile text in the places that matter.
    expect(record.findings.some((f) => f.reason.includes(IMG))).toBe(true);

    const detail: CaseDetailResponse = {
      case: {
        id: record.caseId,
        name: `news_article: ${HOSTILE}`,
        source: "custom",
        status: "closed",
        input: record.caseInput,
      },
      label: null,
      latestJob: null,
      evaluation: record,
      precedents: [
        {
          caseId: "case-001",
          verdict: "no_violation",
          rules: ["R2.2"],
          similarity: 0.8,
          note: `Reviewer overrode: ${HOSTILE}`,
        },
      ],
      decision: {
        id: "00000000-0000-4000-8000-000000000002",
        caseId: record.caseId,
        evaluationId: record.id,
        decision: "override",
        outcome: "violation",
        ruleIds: ["R2.2"],
        reason: `Unreadable ${HOSTILE}`,
        proposedVerdict: record.verdict,
        proposedTier: record.tier,
        proposedRuleIds: record.citedRuleIds,
        proposedActionType: record.proposedAction.type,
        request: record.caseInput.request,
        site: "https://news.example",
        createdAt: "2026-12-12T20:01:00.000Z",
      },
      execution: null,
      history: [],
    };
    const { body } = render(CaseView, {
      props: { client, policy: null, caseId: record.caseId, onBack: () => {}, initial: detail },
    });
    expectEscaped(body);
    for (const text of [
      "Reviewer overrode: &lt;img",
      "Unreadable &lt;img",
      "Make headings blue &lt;img",
      "auditor &lt;img",
      "Instruction-like text: &lt;img",
      'Source: <span class="mono">search_snapshot</span>',
    ]) {
      expect(body).toContain(text);
    }
  });

  it("CaseView escapes an approved action's write-tool summary and error", async () => {
    const record = { ...(await hostileRecord()), status: "approved" as const };
    const { body } = render(CaseView, {
      props: {
        client,
        policy: null,
        caseId: record.caseId,
        onBack: () => {},
        initial: {
          case: {
            id: record.caseId,
            name: "x",
            source: "custom",
            status: "closed",
            input: record.caseInput,
          },
          label: null,
          latestJob: null,
          evaluation: record,
          precedents: [],
          decision: {
            id: "00000000-0000-4000-8000-000000000003",
            caseId: record.caseId,
            evaluationId: record.id,
            decision: "approve",
            outcome: record.verdict,
            ruleIds: [],
            reason: null,
            proposedVerdict: record.verdict,
            proposedTier: null,
            proposedRuleIds: [],
            proposedActionType: record.proposedAction.type,
            request: "",
            site: null,
            createdAt: "2026-12-12T20:01:00.000Z",
          },
          execution: {
            id: "00000000-0000-4000-8000-000000000004",
            evaluationId: record.id,
            caseId: record.caseId,
            actionType: record.proposedAction.type,
            status: "failed",
            tool: "stub",
            summary: `tool said ${HOSTILE}`,
            error: `tool error ${HOSTILE}`,
            createdAt: "2026-12-12T20:01:00.000Z",
            finishedAt: "2026-12-12T20:01:01.000Z",
          },
          history: [],
        },
      },
    });
    expectEscaped(body);
    expect(body).toContain("tool error &lt;img");
  });

  it("QueueTab escapes case names", () => {
    const queue: QueueResponse = {
      items: [
        {
          id: "adhoc-0000000001",
          name: `news_article: ${HOSTILE}`,
          source: "custom",
          status: "awaiting_review",
          verdict: "inconclusive",
          tier: null,
          citedRuleIds: [],
          actionType: "deliver_with_checklist",
          latestEvaluationId: null,
          latestJobId: null,
          updatedAt: null,
        },
      ],
      counts: { not_run: 0, running: 0, awaiting_review: 1, closed: 0, failed: 0 },
      total: 1,
    };
    const { body } = render(QueueTab, { props: { client, policy: null, initial: queue } });
    expectEscaped(body);
    expect(body).toContain("Awaiting review");
  });
});
