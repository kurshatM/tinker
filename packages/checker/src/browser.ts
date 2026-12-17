// Browser-safe T4 preflight. This entry point deliberately excludes the
// filesystem-backed corpus, policy, and model adapters.

import type { CaseInput, EvidenceItem, Finding, TraceStep } from "./api.js";
import type { DiagnosticsSnapshot, LivePageReviewState } from "@tinker/core";
import { runCodeAuditor } from "./agents/code-auditor.js";
import { proposeAction } from "./agents/action.js";
import { adjudicate } from "./agents/adjudicator.js";
import { runPageInspector } from "./agents/page-inspector.js";
import {
  buildContext,
  followUpUnexplainedDestinations,
  registerPlantedEvidence,
  route,
} from "./agents/supervisor.js";
import { codeAuditorContext, codeAuditorFollowUp } from "./agents/context.js";
import type { Policy } from "./policy/model.js";
import type { IGraderLlm } from "./ports/IGraderLlm.js";
import type { ProposedAction, Verdict } from "./api.js";

export { parsePolicy } from "./policy/model.js";
export { parseJsonResponse } from "./adapters/json.js";
export type { Policy } from "./policy/model.js";
export type { IGraderLlm, LlmJsonRequest, LlmJsonResult } from "./ports/IGraderLlm.js";

export interface BrowserSecurityReview {
  allowed: boolean;
  findings: Finding[];
  evidence: EvidenceItem[];
  trace: TraceStep[];
  reason: string;
  consentRequest?: { destinations: string[] };
}

export interface BrowserTierReview {
  caseInput: CaseInput;
  findings: Finding[];
  evidence: EvidenceItem[];
  trace: TraceStep[];
  verdict: Verdict;
  action: ProposedAction;
}

function screenshotBase64(screenshot: string): string {
  const match = /^data:image\/png;base64,([A-Za-z0-9+/]+={0,2})$/.exec(screenshot);
  if (!match?.[1]) throw new Error("Live tier review requires a PNG screenshot.");
  return match[1];
}

function imageStats(diagnostics: DiagnosticsSnapshot) {
  return {
    total: diagnostics.totalImages,
    broken: diagnostics.brokenImages,
    unloaded_lazy: diagnostics.unloadedLazyImages,
  };
}

/** Evaluates live before/after evidence after the T4 gate has authorized injection. */
export async function reviewLivePageTiers(
  input: Omit<CaseInput, "pageSnapshot" | "evidence">,
  baseline: LivePageReviewState,
  after: LivePageReviewState,
  deps: { policy: Policy; llm: IGraderLlm },
): Promise<BrowserTierReview> {
  if (baseline.pageUrl !== after.pageUrl || input.pageUrl !== after.pageUrl) {
    throw new Error("Live tier review stopped because the page changed during injection.");
  }
  if (
    !baseline.pageHtml ||
    !after.pageHtml ||
    baseline.pageHtmlTruncated ||
    after.pageHtmlTruncated
  ) {
    throw new Error("Live tier review requires complete before and after page snapshots.");
  }

  const newErrors = after.diagnostics.jsErrors.filter(
    (error) => !baseline.diagnostics.jsErrors.includes(error),
  );
  const pageInput: CaseInput = {
    ...input,
    pageSnapshot: after.pageHtml,
    pageUrl: after.pageUrl,
    evidence: {
      capture_baseline: {
        screenshot: "Live baseline screenshot was captured locally; the reviewer case includes image statistics, not the image.",
        images: imageStats(baseline.diagnostics),
        console_errors: baseline.diagnostics.jsErrors,
        body_height: baseline.diagnostics.bodyHeight,
        viewport_height: baseline.diagnostics.viewportHeight,
      },
      capture: {
        screenshot: "Live after-injection screenshot was captured locally; the reviewer case includes image statistics, not the image.",
        images: imageStats(after.diagnostics),
        console_errors: after.diagnostics.jsErrors,
        body_height: after.diagnostics.bodyHeight,
        viewport_height: after.diagnostics.viewportHeight,
      },
      get_diagnostics: {
        new_js_errors: newErrors,
        styles_attached: after.stylesAttached,
        scripts_attached: after.scriptsAttached,
      },
      wait_and_recapture: {
        new_js_errors: newErrors,
        styles_attached: after.stylesAttached,
        scripts_attached: after.scriptsAttached,
      },
    },
  };
  const ctx = buildContext(pageInput, deps.policy);
  const inspection = await runPageInspector(ctx, deps.llm, [
    { label: "unmodified page baseline", data: screenshotBase64(baseline.screenshot) },
    { label: "page after generated code injection", data: screenshotBase64(after.screenshot) },
  ]);
  const verdict = adjudicate({
    policy: deps.policy,
    findings: inspection.findings,
    outOfScopeSignals: inspection.outOfScope,
  });
  const action = proposeAction(
    deps.policy,
    pageInput,
    verdict,
    inspection.findings,
    ctx.evidence.items,
  );

  return {
    caseInput: pageInput,
    findings: inspection.findings,
    evidence: ctx.evidence.items,
    trace: ctx.trace.steps,
    verdict,
    action,
  };
}

function exactNetworkDestination(
  destination: string | null,
  origin: string | null,
  dynamic: boolean,
): string | null {
  if (!destination || !origin || dynamic || destination.endsWith("…")) return null;
  try {
    const url = new URL(destination, origin);
    if (
      (url.protocol !== "http:" && url.protocol !== "https:") ||
      url.origin !== origin ||
      url.username ||
      url.password
    ) {
      return null;
    }
    url.hash = "";
    return url.href;
  } catch {
    return null;
  }
}

export async function reviewCodeBeforeInjection(
  input: CaseInput,
  deps: { policy: Policy; llm: IGraderLlm; approvedDestinations?: string[] },
): Promise<BrowserSecurityReview> {
  const ctx = buildContext(input, deps.policy);
  const plan = route(ctx);
  ctx.trace.add("supervisor", "T4 preflight", plan.routing.summary);
  const plantedIds = registerPlantedEvidence(ctx);
  const result = await runCodeAuditor(
    codeAuditorContext(ctx),
    deps.llm,
    plantedIds,
    () => {
      const follow = followUpUnexplainedDestinations(ctx);
      if (follow.followUp) plan.routing.followUps.push(follow.followUp);
      return codeAuditorFollowUp(follow);
    },
  );

  const expectedRules = deps.policy.rules.filter((rule) => rule.tier === "T4");
  const findings = result.findings;
  const allRulesReviewed =
    expectedRules.length > 0 &&
    expectedRules.every((rule) => findings.some((finding) => finding.rule === rule.id));
  const consentFindings = findings.filter(
    (finding) =>
      finding.rule === "R4.1" &&
      finding.status === "violated" &&
      finding.requestNeedsCapability === true,
  );
  const consentHits = ctx.scan.hits.filter(
    (hit) => hit.rule === "R4.1",
  );
  const destinations = [
    ...new Set(
      ctx.scan.network
        .flatMap((call) => {
          if (call.resolution !== "external") return [];
          const destination = exactNetworkDestination(
            call.destination,
            call.origin,
            call.dynamic,
          );
          return destination ? [destination] : [];
        }),
    ),
  ].sort();
  const consentEligible =
    consentFindings.length === 1 &&
    destinations.length > 0 &&
    consentHits.length > 0 &&
    consentHits.every(
      (hit) =>
        (hit.kind === "external_send" || hit.kind === "external_request") &&
        typeof hit.origin === "string" &&
        typeof hit.destination === "string" &&
        destinations.includes(
          exactNetworkDestination(hit.destination, hit.origin, false) ?? "",
        ),
    );
  const approved = new Set(deps.approvedDestinations ?? []);
  const allDestinationsApproved =
    consentEligible && destinations.every((destination) => approved.has(destination));
  if (allDestinationsApproved) {
    const finding = consentFindings[0];
    if (finding) {
      finding.status = "passed";
      finding.reason = `The user approved ${destinations.join(", ")} for this exact code.`;
      finding.basis = "deterministic";
    }
  }
  const blocked = findings.filter(
    (finding) => finding.status === "violated" || finding.status === "unverified",
  );
  const allowed = allRulesReviewed && blocked.length === 0 && result.llmOk;
  const consentRequest =
    !allowed &&
    consentEligible &&
    !allDestinationsApproved &&
    result.llmOk &&
    allRulesReviewed &&
    blocked.every((finding) => consentFindings.includes(finding))
      ? { destinations }
      : undefined;
  const consentRequired = consentRequest !== undefined;
  const blockedSummary = blocked
    .map(
      (finding) =>
        `${finding.rule} ${finding.status}: ${finding.reason} (evidence: ${finding.evidenceIds.join(", ") || "none"})`,
    )
    .join("; ");
  const reason = allowed
    ? "T4 security review passed."
    : !allRulesReviewed
      ? "T4 review did not produce a finding for every policy rule."
      : !result.llmOk
        ? `Injection blocked: the Code Auditor response was unavailable or invalid (${result.llmError ?? "unknown error"}).${blockedSummary ? ` Findings: ${blockedSummary}` : ""}`
        : `${consentRequired ? "Consent is required for the exact external destination. " : ""}Injection blocked: ${blockedSummary}`;

  return {
    allowed,
    findings,
    evidence: ctx.evidence.items,
    trace: ctx.trace.steps,
    reason,
    ...(consentRequest ? { consentRequest } : {}),
  };
}
