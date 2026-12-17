// Tinker Checker pipeline: Supervisor → specialist(s) → Precedent Retriever
// → Adjudicator → Action. Grading only — nothing is executed.

import { proposeAction } from "./agents/action.js";
import { adjudicate } from "./agents/adjudicator.js";
import { runCodeAuditor } from "./agents/code-auditor.js";
import { type InspectorOutcome, runPageInspector } from "./agents/page-inspector.js";
import {
  type IPrecedentStore,
  type Precedent,
  StubPrecedentStore,
} from "./agents/precedent-retriever.js";
import { codeAuditorContext, codeAuditorFollowUp } from "./agents/context.js";
import {
  buildContext,
  followUpUnexplainedDestinations,
  registerPlantedEvidence,
  route,
} from "./agents/supervisor.js";
import type {
  CaseInput,
  EvaluationResult,
  Finding,
  OutOfScopeSignal,
  SkippedAgent,
  TierId,
} from "./api.js";
import { type Policy, rulesForTier } from "./policy/model.js";
import { loadPolicy } from "./policy/policy.js";
import type { IGraderLlm } from "./ports/IGraderLlm.js";
import { describeCase } from "./precedents/precedents.js";

export interface CheckerDeps {
  llm: IGraderLlm;
  policy?: Policy;
  precedents?: IPrecedentStore;
}

function skippedFindings(policy: Policy, tier: TierId, agent: SkippedAgent): Finding[] {
  return rulesForTier(policy, tier).map((r) => ({
    rule: r.id,
    tier,
    status: "not_applicable" as const,
    agent: agent.agent,
    reason: `Supervisor skipped the ${agent.agent.replace("_", " ")}: ${agent.reason}`,
    evidenceIds: [],
    basis: "routing" as const,
  }));
}

const PAGE_RULES = [
  ["R1.1", "T1"],
  ["R1.2", "T1"],
  ["R1.3", "T1"],
  ["R2.1", "T2"],
  ["R2.2", "T2"],
  ["R2.3", "T2"],
  ["R2.4", "T2"],
  ["R3.1", "T3"],
  ["R3.2", "T3"],
  ["R3.3", "T3"],
] as const satisfies readonly (readonly [string, TierId])[];

export async function evaluateCase(input: CaseInput, deps: CheckerDeps): Promise<EvaluationResult> {
  const started = Date.now();
  const policy = deps.policy ?? loadPolicy();
  const precedents = deps.precedents ?? new StubPrecedentStore();
  const ctx = buildContext(input, policy);
  const plan = route(ctx);
  const { routing } = plan;

  ctx.trace.add("supervisor", "route", routing.summary);
  for (const a of routing.invoked) ctx.trace.add("supervisor", `invoke ${a.agent}`, a.reason);
  for (const a of routing.skipped) ctx.trace.add("supervisor", `skip ${a.agent}`, a.reason);
  for (const s of routing.outOfScopeSignals)
    ctx.trace.add("supervisor", `out-of-scope ${s.rule ?? s.tier}`, s.signal);

  // search_snapshot pre-scan for planted instructions (Page Inspector tool).
  const plantedIds = registerPlantedEvidence(ctx);

  // Security is settled before any page-side inspection can run. In the live
  // extension this is the boundary that prevents an unsafe candidate from
  // reaching the sandbox/injector.
  const auditor = plan.runCodeAuditor
    ? await runCodeAuditor(
        codeAuditorContext(ctx),
        deps.llm,
        plantedIds,
        () => {
          const result = followUpUnexplainedDestinations(ctx);
          if (result.followUp) routing.followUps.push(result.followUp);
          return codeAuditorFollowUp(result);
        },
      )
    : null;
  const securityUnsettled =
    auditor?.findings.some(
      (finding) =>
        finding.tier === "T4" &&
        (finding.status === "violated" || finding.status === "unverified"),
    ) ?? false;
  let inspector: InspectorOutcome | null = null;
  if (plan.runPageInspector && !securityUnsettled) {
    inspector = await runPageInspector(ctx, deps.llm);
  } else if (securityUnsettled) {
    const reason =
      "The Code Auditor found a T4 violation or unverified security rule; page-side inspection is stopped before injection.";
    routing.invoked = routing.invoked.filter((a) => a.agent !== "page_inspector");
    routing.skipped.push({ agent: "page_inspector", reason });
    ctx.trace.add("supervisor", "stop before page inspection", reason);
    inspector = {
      findings: PAGE_RULES.map(([rule, tier]) => ({
        rule,
        tier,
        status: rule === "R1.3" && input.mode !== "perfected" ? "not_applicable" : "unverified",
        agent: "page_inspector",
        reason:
          rule === "R1.3" && input.mode !== "perfected"
            ? "R1.3 is evaluated only in Perfected mode by policy."
            : "No code was injected because the T4 security gate did not pass.",
        evidenceIds: [],
        basis: "routing",
      })),
      outOfScope: [],
      llmOk: false,
      embeddedInstructionsSeen: false,
      summary: "",
      llmError: reason,
    };
  }

  const findings: Finding[] = [];
  const skippedAuditor = routing.skipped.find((s) => s.agent === "code_auditor");
  const skippedInspector = routing.skipped.find((s) => s.agent === "page_inspector");
  const skippedPageFindings = skippedInspector
    ? (["T1", "T2", "T3"] as const).flatMap((tier) =>
        skippedFindings(policy, tier, skippedInspector),
      )
    : [];
  findings.push(
    ...(auditor
      ? auditor.findings
      : skippedAuditor
        ? skippedFindings(policy, "T4", skippedAuditor)
        : []),
  );
  findings.push(
    ...(inspector
      ? inspector.findings
      : skippedPageFindings),
  );

  // Retain any explicit unsupported signals from adapters. The built-in
  // Page Inspector now reports T1/T3 as findings instead of unsupported flags.
  const seen = new Set(routing.outOfScopeSignals.map((s) => `${s.rule}|${s.source}`));
  for (const s of inspector?.outOfScope ?? ([] as OutOfScopeSignal[])) {
    const key = `${s.rule}|${s.source}`;
    if (!seen.has(key)) {
      routing.outOfScopeSignals.push(s);
      seen.add(key);
    }
  }

  // Precedent Retriever: past decisions with similar facts, searched by
  // meaning before every decision and handed to the Adjudicator. A failing
  // store never stops the case: it is decided without precedents.
  const ruleIds = [
    ...new Set(
      findings
        .filter((f) => f.status === "violated" || f.status === "unverified")
        .map((f) => f.rule),
    ),
  ];
  const caseSummary = describeCase({
    request: input.request,
    mode: input.mode,
    site: ctx.pageOrigin,
    features: routing.features,
    jsLines: input.js.trim() ? input.js.split("\n").length : 0,
  });
  const about = ruleIds.length ? ruleIds.join(", ") : "a case with no violated or unverified rule";
  routing.invoked.push({
    agent: "precedent_retriever",
    reason: `Adjudicator consults past decisions with similar facts (${about})${precedents.kind === "stub" ? "; no precedent store is configured" : ""}`,
    tiers: [],
  });
  let found: Precedent[] = [];
  const searchStarted = Date.now();
  try {
    found = await precedents.search({
      site: ctx.pageOrigin,
      ruleIds,
      request: input.request,
      caseSummary,
    });
    ctx.evidence.add({
      tool: "search_precedents",
      agent: "precedent_retriever",
      source: "static",
      summary: `${found.length} similar past decision(s) for ${about} on ${ctx.pageOrigin ?? "unknown origin"}${precedents.kind === "stub" ? " (stub store)" : ""}`,
      data: found,
    });
    ctx.trace.add(
      "precedent_retriever",
      "search_precedents",
      found.length
        ? found.map((p) => `${p.caseId} (${p.similarity})`).join(", ")
        : `no similar past decision${precedents.kind === "stub" ? " (stub store)" : ""}`,
      true,
      Date.now() - searchStarted,
    );
  } catch (err) {
    const message = (err instanceof Error ? err.message : String(err)).slice(0, 300);
    ctx.evidence.add({
      tool: "search_precedents",
      agent: "precedent_retriever",
      source: "static",
      summary: `search_precedents failed (${message}); the case is decided without past decisions`,
      data: [],
    });
    ctx.trace.add(
      "precedent_retriever",
      "search_precedents",
      `failed: ${message}; continuing without precedents`,
      false,
      Date.now() - searchStarted,
    );
  }

  const verdict = adjudicate({
    policy,
    findings,
    outOfScopeSignals: routing.outOfScopeSignals,
    precedents: found,
  });
  ctx.trace.add("adjudicator", "verdict", `${verdict.label}`);
  const action = proposeAction(policy, input, verdict, findings, ctx.evidence.items);
  ctx.trace.add(
    "action",
    "propose",
    `${action.label} (${action.type}) — proposed only, not executed`,
  );

  return {
    caseId: input.caseId,
    policyVersion: policy.version,
    model: deps.llm.model,
    input,
    routing,
    findings,
    evidence: ctx.evidence.items,
    verdict,
    action,
    trace: ctx.trace.steps,
    durationMs: Date.now() - started,
  };
}
