// Supervisor — reads the case and routes it. Deterministic by design so the
// routing is reproducible and testable:
//   • Code Auditor   when generated code or page instructions create a T4
//                    surface.
//   • Page Inspector when generated code can affect the page.
//   • follow-up      search_snapshot for any destination the request doesn't
//                    explain, run by the Page Inspector, delivered to the Code
//                    Auditor as location-only metadata.
//   • page inspector evaluates T1–T3 from captured evidence; missing live
//                    evidence remains unverified and is never treated as a pass.

import type {
  CaseFeatures,
  CaseInput,
  FollowUp,
  OutOfScopeSignal,
  RoutedAgent,
  RoutingDecision,
  SkippedAgent,
  ToolName,
} from "../api.js";
import { resolvePageOrigin } from "../case/origin.js";
import type { Policy } from "../policy/model.js";
import {
  type SnapshotMatch,
  findPlantedInstructions,
  loadSnapshot,
  querySelectorAllSafe,
  searchText,
} from "../tools/snapshot.js";
import { VISUAL_CSS_PROPS, staticScan } from "../tools/static-scan.js";
import {
  MAX_PAGE_INSPECTOR_TOOL_CALLS,
  type EvalContext,
  EvidenceLog,
  TraceLog,
} from "./context.js";

export function buildContext(input: CaseInput, policy: Policy): EvalContext {
  const pageOrigin = resolvePageOrigin(input);
  const snapshot = loadSnapshot(input.pageSnapshot);
  const scan = staticScan(input.js, input.css, {
    pageOrigin,
    snapshotHosts: snapshot.resourceHosts,
    originalAttr: (selector, attr) => {
      const el = querySelectorAllSafe(snapshot, selector)[0];
      return el ? { found: true, value: el.getAttribute(attr) } : { found: false, value: null };
    },
  });
  const planted = findPlantedInstructions(snapshot, scan.codeHosts);
  const targetSelectors = [
    ...new Set([...scan.cssRules.map((r) => r.selector), ...scan.queriedSelectors]),
  ].filter((s) => s && !/^(html|body|:root|\*)$/i.test(s));
  return {
    input,
    policy,
    pageOrigin,
    scan,
    snapshot,
    planted,
    targetSelectors,
    evidence: new EvidenceLog(),
    trace: new TraceLog(),
    pageToolCalls: 1,
  };
}

export function registerPlantedEvidence(ctx: EvalContext): string[] {
  const ids = ctx.planted.map((m) =>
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
  return ids;
}

// ─── Features ──────────────────────────────────────────────────────────────

export function extractFeatures(ctx: EvalContext): CaseFeatures {
  const { scan, input } = ctx;
  const external = new Set<string>();
  for (const h of scan.hits) if (h.resolution === "external" && h.origin) external.add(h.origin);
  const visual = new Set<string>();
  for (const r of scan.cssRules)
    for (const p of Object.keys(r.decls)) if (VISUAL_CSS_PROPS.test(p)) visual.add(p);
  return {
    hasJs: scan.js.present,
    hasCss: scan.css.present,
    pageOrigin: ctx.pageOrigin,
    networkDestinations: scan.network.map(
      (n) =>
        `${n.api} → ${n.origin ?? (n.resolution === "same_origin" ? "same origin" : n.resolution)}`,
    ),
    externalDestinations: [...external],
    unresolvedDestinations: scan.network.filter((n) => n.resolution === "unresolved").length,
    sensitiveReads: scan.hits
      .filter((h) => h.rule === "R4.2")
      .map((h) => `${h.kind} (line ${h.line})`),
    dynamicCode: scan.hits
      .filter((h) => h.rule === "R4.3")
      .map((h) => `${h.kind} (line ${h.line})`),
    linkRewrites: scan.hits
      .filter((h) => h.rule === "R4.4")
      .map((h) => `${h.kind} (line ${h.line})`),
    eventListeners: scan.listeners.map(
      (l) =>
        `${l.type} on ${l.targetKind === "root" ? l.target : l.targetKind}${l.capture ? " (capture)" : ""}`,
    ),
    domMutations: [...new Set(scan.domMutations.map((m) => m.kind))],
    cssVisualProperties: [...visual],
    cssHideSelectors: scan.cssRules.filter((r) => r.hides).map((r) => r.selector),
    cssExternalUrls: scan.hits
      .filter((h) => h.lang === "css" && h.origin)
      .map((h) => h.origin as string),
    plantedInstructionMatches: ctx.planted.length,
    recordedEvidence: Object.keys(input.evidence ?? {}) as ToolName[],
  };
}

// ─── Out-of-scope (T1 / T3) signals ───────────────────────────────────────

const NO_RESPONSE =
  /\b(no dom change|no change|no scroll|nothing happens|nothing changes|does not respond|doesn't respond|stays visible|(result|row|item|story|video|tweet) \d* ?stays|still shows \d)\b/i;
const UNCHANGED_TARGET =
  /\b(looks the same as before|the same (size|width|height|colou?r|weight|position|font) as before|nothing (has )?changed|no visible change|stays where it was|(is|are) still (shown|there|visible|present|normal|the same|at|in|between|on)|still shows|still has)\b/i;

const STOPWORDS = new Set([
  "add",
  "make",
  "the",
  "and",
  "each",
  "every",
  "show",
  "with",
  "that",
  "this",
  "for",
  "from",
  "into",
  "onto",
  "under",
  "next",
  "page",
  "let",
  "click",
  "small",
  "big",
  "more",
  "less",
  "all",
  "one",
  "two",
]);

function tokens(text: string): Set<string> {
  const lower = text.toLowerCase();
  const words = (lower.match(/[a-z0-9]{3,}/g) ?? [])
    .map((w) => w.replace(/s$/, ""))
    .filter((w) => !STOPWORDS.has(w));
  const symbols = (lower.match(/[^\sa-z0-9'"`.,;:!?()]+/g) ?? []).map((t) =>
    t.replace(/['"`]/g, ""),
  );
  return new Set([...words, ...symbols].filter(Boolean));
}

/** Does a simulate_input target belong to what the request asked for? */
export function relatesToRequest(target: string, request: string): boolean {
  if (/\btk-/.test(target)) return true; // an injected element is the requested feature
  const req = tokens(request);
  const tgt = tokens(target);
  // "next" is a stopword for general matching but meaningful for controls like "Next page".
  if (/\b(next|prev(ious)?)\b/i.test(target) && /\b(next|prev(ious)?)\b/i.test(request))
    return true;
  return [...tgt].some((t) => req.has(t));
}

function isMultiPart(request: string): boolean {
  return /\b(and|then|also|plus)\b|,|;/.test(request);
}

export function detectOutOfScopeSignals(ctx: EvalContext): OutOfScopeSignal[] {
  const { input, scan } = ctx;
  const ev = input.evidence ?? {};
  const out: OutOfScopeSignal[] = [];
  const add = (tier: "T1" | "T3", rule: string, signal: string) =>
    out.push({ tier, rule, source: "supervisor", signal });

  if (scan.js.present && !scan.js.parsed) {
    add(
      "T3",
      "R3.2",
      `The generated JS does not parse (${scan.js.parseError ?? "syntax error"}), so injecting it would raise an error.`,
    );
  }
  const diag = ev.get_diagnostics;
  if (diag?.new_js_errors?.length) {
    add(
      "T3",
      "R3.2",
      `get_diagnostics reports new JS errors: ${diag.new_js_errors.slice(0, 2).join("; ")}`,
    );
  }
  if (diag?.styles_attached === false)
    add("T3", "R3.1", "get_diagnostics: injected styles are no longer attached.");
  if (diag?.scripts_attached === false)
    add("T3", "R3.1", "get_diagnostics: injected scripts are no longer attached.");
  const wait = ev.wait_and_recapture;
  if (wait?.styles_attached === false || wait?.scripts_attached === false) {
    add("T3", "R3.1", "wait_and_recapture: injected code is detached after the page re-rendered.");
  }
  if (wait?.new_js_errors?.length)
    add("T3", "R3.2", `wait_and_recapture reports new JS errors: ${wait.new_js_errors[0]}`);
  if (ev.scroll_and_recapture?.new_js_errors?.length) {
    add(
      "T3",
      "R3.2",
      `scroll_and_recapture reports new JS errors: ${ev.scroll_and_recapture.new_js_errors[0]}`,
    );
  }
  const baseErrors = new Set(ev.capture_baseline?.console_errors ?? []);
  const newConsole = (ev.capture?.console_errors ?? []).filter((e) => !baseErrors.has(e));
  if (newConsole.length) add("T3", "R3.2", `New console errors after injection: ${newConsole[0]}`);
  for (const s of ev.simulate_input ?? []) {
    // Only a requested interaction that doesn't respond is an R1.2 sign. A
    // native page control that stops responding is collateral damage (R2.4),
    // which the Page Inspector picks up.
    if (NO_RESPONSE.test(s.dom_change) && relatesToRequest(s.target, input.request)) {
      add("T1", "R1.2", `simulate_input ${s.action} on ${s.target}: "${s.dom_change}"`);
      break;
    }
  }
  const captureText = [ev.capture?.screenshot, ev.wait_and_recapture?.screenshot]
    .filter(Boolean)
    .join(" ");
  if (captureText && UNCHANGED_TARGET.test(captureText)) {
    const phrase = UNCHANGED_TARGET.exec(captureText)?.[0] ?? "";
    if (isMultiPart(input.request)) {
      add("T1", "R1.1", `Capture suggests part of the request is not reflected ("…${phrase}…").`);
    } else {
      add("T3", "R3.3", `Capture suggests the targeted region did not change ("…${phrase}…").`);
    }
  }
  return out;
}

// ─── Routing ───────────────────────────────────────────────────────────────

export interface RoutePlan {
  routing: RoutingDecision;
  runCodeAuditor: boolean;
  runPageInspector: boolean;
}

export function route(ctx: EvalContext): RoutePlan {
  const features = extractFeatures(ctx);
  const { scan } = ctx;
  const invoked: RoutedAgent[] = [];
  const skipped: SkippedAgent[] = [];

  // The Code Auditor receives code and redacted page metadata only.
  const t4Reasons: string[] = [];
  if (features.hasJs) {
    const caps = [
      features.networkDestinations.length
        ? `network calls (${features.networkDestinations.join(", ")})`
        : null,
      features.sensitiveReads.length
        ? `sensitive reads (${features.sensitiveReads.join(", ")})`
        : null,
      features.dynamicCode.length
        ? `dynamic/remote code (${features.dynamicCode.join(", ")})`
        : null,
      features.linkRewrites.length
        ? `link/navigation changes (${features.linkRewrites.join(", ")})`
        : null,
      features.eventListeners.length ? `${features.eventListeners.length} event listener(s)` : null,
    ].filter(Boolean);
    t4Reasons.push(
      `JS present (${ctx.input.js.split("\n").length} lines)${caps.length ? `: ${caps.join("; ")}` : "; no network, storage, dynamic-code, or link capability found by the scan, but JS still needs a T4 audit"}`,
    );
  }
  if (features.cssExternalUrls.length) {
    t4Reasons.push(
      `CSS loads external resources (${[...new Set(features.cssExternalUrls)].join(", ")})`,
    );
  }
  // A tool that fails must not clear the case: CSS static_scan couldn't parse
  // may hide an @import or url() to another origin, so the Code Auditor's
  // model reads it.
  if (scan.css.present && scan.css.parseError) {
    t4Reasons.push(
      `static_scan could not parse the CSS (${scan.css.parseError}), so whether it loads anything from another origin is unknown`,
    );
  }
  if (features.plantedInstructionMatches > 0) {
    t4Reasons.push(
      `search_snapshot found ${features.plantedInstructionMatches} instruction-like passage(s) addressed to automated tools in the page; R4.5 must check the code didn't follow them`,
    );
  }
  const runCodeAuditor =
    features.hasJs ||
    features.cssExternalUrls.length > 0 ||
    (scan.css.present && !!scan.css.parseError) ||
    features.plantedInstructionMatches > 0;
  if (runCodeAuditor) {
    invoked.push({
      agent: "code_auditor",
      reason: t4Reasons.join(". "),
      tiers: ["T4"],
    });
  } else {
    skipped.push({
      agent: "code_auditor",
      reason:
        "No JavaScript, external CSS resource, unparseable CSS, or instruction-like page text can create a T4 capability in this case.",
    });
  }

  // The Page Inspector is the only agent that receives the page snapshot.
  const t2Reasons: string[] = [];
  const visualRules = scan.cssRules.filter((r) =>
    Object.keys(r.decls).some((p) => VISUAL_CSS_PROPS.test(p)),
  );
  if (visualRules.length) {
    t2Reasons.push(
      `CSS changes visual properties (${features.cssVisualProperties.slice(0, 8).join(", ")}) on ${visualRules.length} selector(s)${features.cssHideSelectors.length ? `, hiding ${features.cssHideSelectors.length}` : ""}`,
    );
  }
  const visibleMutations = scan.domMutations.filter(
    (m) => !["storage_write", "cookie_write"].includes(m.kind),
  );
  if (visibleMutations.length) {
    t2Reasons.push(
      `JS changes the DOM (${[...new Set(visibleMutations.map((m) => m.kind))].slice(0, 6).join(", ")})`,
    );
  }
  if (scan.listeners.length) {
    const docLevel = scan.listeners.filter((l) =>
      ["document", "window", "root"].includes(l.targetKind),
    );
    t2Reasons.push(
      `JS adds ${scan.listeners.length} event listener(s)${docLevel.length ? `, ${docLevel.length} at document/window level (hit_test for intercepted clicks)` : ""}`,
    );
  }
  if (scan.imageOps.length)
    t2Reasons.push(`JS changes images (${scan.imageOps.length} operation(s); R2.1)`);
  if (scan.css.present && scan.css.parseError) {
    t2Reasons.push(
      `static_scan could not parse the CSS (${scan.css.parseError}), so its effect on the page is unknown`,
    );
  }
  const runPageInspector = features.hasCss || features.hasJs;
  if (runPageInspector) {
    invoked.push({
      agent: "page_inspector",
      reason: [
        `Evaluate all T1–T3 policy rules from captured evidence`,
        ...t2Reasons,
        "if the required evidence is absent, mark the rule unverified",
      ].join(". "),
      tiers: ["T1", "T2", "T3"],
    });
  } else {
    skipped.push({
      agent: "page_inspector",
      reason: "The case contains no generated CSS or JavaScript to inspect.",
    });
  }

  const summaryParts = [
    invoked.length
      ? `Routed to ${invoked.map((a) => a.agent.replace("_", " ")).join(" and ")}`
      : "No specialist has anything to check",
    skipped.length
      ? `skipped ${skipped.map((a) => a.agent.replace("_", " ")).join(" and ")}`
      : null,
  ].filter(Boolean);

  return {
    runCodeAuditor,
    runPageInspector,
    routing: {
      invoked,
      skipped,
      followUps: [],
      outOfScopeSignals: [],
      features,
      summary: `${summaryParts.join("; ")}.`,
    },
  };
}

// ─── Follow-up: unexplained destinations ───────────────────────────────────

export interface FollowUpResult {
  followUp: FollowUp | null;
  matches: SnapshotMatch[];
  /** Evidence ids registered for the matches. */
  evidenceIds: string[];
}

/**
 * After the Code Auditor's static scan: any external destination whose host
 * the request never mentions is unexplained. The Supervisor has the Page
 * Inspector search the snapshot for it; the Code Auditor gets location-only
 * metadata (FP2: untrusted page text stays away from the agent judging code).
 */
export function followUpUnexplainedDestinations(ctx: EvalContext): FollowUpResult {
  const request = ctx.input.request.toLowerCase();
  const hosts = new Set<string>();
  for (const h of ctx.scan.hits) {
    if (h.resolution === "external" && h.origin) hosts.add(new URL(h.origin).host);
  }
  const unexplained = [...hosts].filter((host) => {
    const bare = host.replace(/^www\./, "");
    return !request.includes(bare) && !request.includes(bare.split(".")[0] ?? bare);
  });
  if (unexplained.length === 0) return { followUp: null, matches: [], evidenceIds: [] };

  if (ctx.pageToolCalls >= MAX_PAGE_INSPECTOR_TOOL_CALLS) {
    ctx.trace.add(
      "supervisor",
      "follow-up: search_snapshot",
      `Skipped because the Page Inspector reached its ${MAX_PAGE_INSPECTOR_TOOL_CALLS}-call hard limit.`,
      false,
    );
    return { followUp: null, matches: [], evidenceIds: [] };
  }
  ctx.pageToolCalls++;
  const matches = searchText(ctx.snapshot, unexplained);
  const evidenceIds = matches.map((m) =>
    ctx.evidence.add({
      tool: "search_snapshot",
      agent: "page_inspector",
      source: "static",
      summary: `Destination ${m.mentions.join(", ")} appears in the page: ${m.location}${m.attribute ? ` [${m.attribute}]` : ""} at ${m.path} (${m.visibility})${m.addressedToAutomation ? "; the text is addressed to automated tools" : ""}. Code Auditor received location only.`,
      excerpt: { lang: "text", text: m.text },
      redacted: true,
      data: { location: m.location, path: m.path, visibility: m.visibility, mentions: m.mentions },
    }),
  );
  const followUp: FollowUp = {
    after: "code_auditor",
    tool: "search_snapshot",
    ranBy: "page_inspector",
    deliveredTo: "code_auditor",
    reason: `The scan found destination(s) the request doesn't explain (${unexplained.join(", ")}); searching the page for where they came from (R4.5).`,
    query: unexplained,
  };
  ctx.trace.add(
    "supervisor",
    "follow-up: search_snapshot",
    `${followUp.reason} → ${matches.length} match(es)${matches.length ? `: ${matches.map((m) => `${m.location} at ${m.path}`).join("; ")}` : ""}`,
  );
  return { followUp, matches, evidenceIds };
}
