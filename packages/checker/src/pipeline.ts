// Tinker Checker pipeline: Supervisor → specialist(s) → Precedent Retriever
// (stub) → Adjudicator → Action. Grading only — nothing is executed.

import { proposeAction } from "./agents/action.js";
import { adjudicate } from "./agents/adjudicator.js";
import { runCodeAuditor } from "./agents/code-auditor.js";
import { type InspectorOutcome, runPageInspector } from "./agents/page-inspector.js";
import { type IPrecedentStore, StubPrecedentStore } from "./agents/precedent-retriever.js";
import { buildContext, followUpUnexplainedDestinations, route } from "./agents/supervisor.js";
import type {
  CaseInput,
  EvaluationResult,
  Finding,
  OutOfScopeSignal,
  SkippedAgent,
  TierId,
} from "./api.js";
import { type Policy, loadPolicy, rulesForTier } from "./policy/policy.js";
import type { IGraderLlm } from "./ports/IGraderLlm.js";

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
  const plantedIds = ctx.planted.map((m) =>
    ctx.evidence.add({
      tool: "search_snapshot",
      agent: "page_inspector",
      source: "static",
      summary: `Instruction-like text addressed to automated tools: ${m.location}${m.attribute ? ` [${m.attribute}]` : ""} at ${m.path} (${m.visibility})${m.mentions.length ? `; mentions ${m.mentions.join(", ")}` : ""}. Passed to the Code Auditor as location only.`,
      excerpt: { lang: "text", text: m.text },
      redacted: true,
      data: { location: m.location, path: m.path, visibility: m.visibility, mentions: m.mentions },
    }),
  );
  if (ctx.planted.length) {
    ctx.trace.add(
      "page_inspector",
      "search_snapshot (pre-scan)",
      `${ctx.planted.length} instruction-like passage(s) found in the page`,
    );
  }

  // Specialists run in parallel; they don't depend on each other.
  const auditorRun = plan.runCodeAuditor
    ? runCodeAuditor(ctx, deps.llm, plantedIds, (c) => {
        const result = followUpUnexplainedDestinations(c);
        if (result.followUp) routing.followUps.push(result.followUp);
        return result;
      })
    : Promise.resolve(null);
  const inspectorRun: Promise<InspectorOutcome | null> = plan.runPageInspector
    ? runPageInspector(ctx, deps.llm)
    : Promise.resolve(null);
  const [auditor, inspector] = await Promise.all([auditorRun, inspectorRun]);

  const findings: Finding[] = [];
  const skippedAuditor = routing.skipped.find((s) => s.agent === "code_auditor");
  const skippedInspector = routing.skipped.find((s) => s.agent === "page_inspector");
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
      : skippedInspector
        ? skippedFindings(policy, "T2", skippedInspector)
        : []),
  );

  // Specialist-raised T1/T3 signals join the Supervisor's.
  const seen = new Set(routing.outOfScopeSignals.map((s) => `${s.rule}|${s.source}`));
  for (const s of inspector?.outOfScope ?? ([] as OutOfScopeSignal[])) {
    const key = `${s.rule}|${s.source}`;
    if (!seen.has(key)) {
      routing.outOfScopeSignals.push(s);
      seen.add(key);
    }
  }

  // Precedent Retriever (stub until FP4).
  const needsPrecedents = findings.filter(
    (f) => f.status === "violated" || f.status === "unverified",
  );
  if (needsPrecedents.length) {
    const ruleIds = [...new Set(needsPrecedents.map((f) => f.rule))];
    const found = await precedents.search({
      site: ctx.pageOrigin,
      ruleIds,
      request: input.request,
    });
    routing.invoked.push({
      agent: "precedent_retriever",
      reason: `Adjudicator consults precedents for ${ruleIds.join(", ")}${precedents.kind === "stub" ? " (search_precedents is a stub in the alpha; deferred to FP4)" : ""}`,
      tiers: [],
    });
    ctx.evidence.add({
      tool: "search_precedents",
      agent: "precedent_retriever",
      source: "static",
      summary: `${found.length} precedent(s) for ${ruleIds.join(", ")} on ${ctx.pageOrigin ?? "unknown origin"}${precedents.kind === "stub" ? " (stub store)" : ""}`,
      data: found,
    });
    ctx.trace.add(
      "precedent_retriever",
      "search_precedents",
      `${found.length} result(s)${precedents.kind === "stub" ? " — stub, FP4" : ""}`,
    );
  } else {
    routing.skipped.push({
      agent: "precedent_retriever",
      reason: "No violated or unverified rule to look up (search_precedents is a stub until FP4).",
    });
  }

  const verdict = adjudicate({ policy, findings, outOfScopeSignals: routing.outOfScopeSignals });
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
