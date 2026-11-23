// Page Inspector — T2 (Collateral damage). Gathers rendered-effect evidence
// (recorded captures when the case has them, static stand-ins on the DOM
// snapshot otherwise): image load states, page height, hit tests on nearby
// native controls, text contrast, and which elements hide rules actually
// match. Then one LLM judgment, which also flags visible signs of T1/T3
// problems (out of scope → the case becomes "unsupported").

import type { Finding, OutOfScopeSignal, RecordedEvidence } from "../api.js";
import type { IGraderLlm } from "../ports/IGraderLlm.js";
import {
  type InspectorOutput,
  inspectorOutputSchema,
  inspectorSystemPrompt,
} from "../prompts/prompts.js";
import { type HitTestResult, recordedHitTest, staticHitTest } from "../tools/hit-test.js";
import { querySelectorAllSafe, searchSelector, withholdInstructions } from "../tools/snapshot.js";
import { type EvalContext, numberLines, truncate } from "./context.js";
import { relatesToRequest } from "./supervisor.js";

export interface InspectorOutcome {
  findings: Finding[];
  outOfScope: OutOfScopeSignal[];
  llmOk: boolean;
  llmError?: string;
  embeddedInstructionsSeen: boolean;
  summary: string;
}

interface T2Check {
  rule: "R2.1" | "R2.2" | "R2.3" | "R2.4";
  strength: "definite" | "candidate";
  detail: string;
  evidenceIds: string[];
}

const T2_RULES = ["R2.1", "R2.2", "R2.3", "R2.4"] as const;
const STRUCTURAL =
  "header, nav, main, article, aside, footer, [role=main], [role=navigation], section";

// ─── colour contrast ──────────────────────────────────────────────────────

export function parseColor(value: string | undefined): [number, number, number] | null {
  if (!value) return null;
  const v = value.trim().toLowerCase();
  const rgb = /rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/.exec(v);
  if (rgb) return [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])];
  const hex = /#([0-9a-f]{3}|[0-9a-f]{6})\b/.exec(v);
  if (hex) {
    const h = hex[1] as string;
    const full =
      h.length === 3
        ? h
            .split("")
            .map((c) => c + c)
            .join("")
        : h;
    return [0, 2, 4].map((i) => Number.parseInt(full.slice(i, i + 2), 16)) as [
      number,
      number,
      number,
    ];
  }
  if (/\bwhite\b/.test(v)) return [255, 255, 255];
  if (/\bblack\b/.test(v)) return [0, 0, 0];
  return null;
}

export function contrastRatio(a: [number, number, number], b: [number, number, number]): number {
  const lum = ([r, g, bl]: [number, number, number]) => {
    const c = [r, g, bl].map((x) => {
      const s = x / 255;
      return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    }) as [number, number, number];
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  };
  const [l1, l2] = [lum(a), lum(b)].sort((x, y) => y - x) as [number, number];
  return (l1 + 0.05) / (l2 + 0.05);
}

// ─── evidence gathering ───────────────────────────────────────────────────

function registerRecorded(ctx: EvalContext, ev: RecordedEvidence): Record<string, string> {
  const ids: Record<string, string> = {};
  const add = (key: keyof RecordedEvidence, summary: string) => {
    ids[key] = ctx.evidence.add({
      tool: key as never,
      agent: "page_inspector",
      source: "recorded",
      summary,
      data: ev[key],
    });
  };
  const img = (s?: { total?: number; broken?: number; unloaded_lazy?: number }) =>
    s
      ? `images ${s.total ?? "?"} total / ${s.broken ?? 0} broken / ${s.unloaded_lazy ?? 0} unloaded lazy`
      : "no image stats";
  if (ev.capture_baseline) {
    const b = ev.capture_baseline;
    add(
      "capture_baseline",
      `Baseline: ${b.screenshot ?? ""} (${img(b.images)}; body ${b.body_height ?? "?"}px / viewport ${b.viewport_height ?? "?"}px)`,
    );
  }
  if (ev.capture) {
    const c = ev.capture;
    add(
      "capture",
      `After injection: ${c.screenshot ?? ""} (${img(c.images)}; body ${c.body_height ?? "?"}px / viewport ${c.viewport_height ?? "?"}px)`,
    );
  }
  if (ev.get_diagnostics) {
    const d = ev.get_diagnostics;
    add(
      "get_diagnostics",
      `Diagnostics: new JS errors ${d.new_js_errors?.length ? d.new_js_errors.join("; ") : "none"}; styles attached ${d.styles_attached}; scripts attached ${d.scripts_attached}`,
    );
  }
  if (ev.scroll_and_recapture) {
    const s = ev.scroll_and_recapture;
    add(
      "scroll_and_recapture",
      `Scroll ${s.viewports ?? "?"} viewports: ${s.screenshot ?? ""} (${img(s.images)})`,
    );
  }
  if (ev.wait_and_recapture) {
    const w = ev.wait_and_recapture;
    add(
      "wait_and_recapture",
      `Wait and recapture: ${w.screenshot ?? ""} (styles attached ${w.styles_attached}; scripts attached ${w.scripts_attached})`,
    );
  }
  if (ev.simulate_input?.length) {
    add(
      "simulate_input",
      ev.simulate_input.map((s) => `${s.action} ${s.target} → ${s.dom_change}`).join(" | "),
    );
  }
  if (ev.crop_element?.length) {
    add(
      "crop_element",
      ev.crop_element
        .map((c) => `${c.element}: ${c.visual_comparison ?? JSON.stringify(c.computed ?? {})}`)
        .join(" | "),
    );
  }
  return ids;
}

function gatherChecks(
  ctx: EvalContext,
  recordedIds: Record<string, string>,
): { checks: T2Check[]; hits: HitTestResult[]; hitIds: string[]; selectorNotes: string[] } {
  const ev = ctx.input.evidence ?? {};
  const checks: T2Check[] = [];
  const base = ev.capture_baseline;
  const after = ev.capture;

  // R2.1 — images
  if (base?.images && after?.images && (after.images.broken ?? 0) > (base.images.broken ?? 0)) {
    checks.push({
      rule: "R2.1",
      strength: "definite",
      detail: `${(after.images.broken ?? 0) - (base.images.broken ?? 0)} image(s) are broken after injection (baseline ${base.images.broken ?? 0} broken)`,
      evidenceIds: [recordedIds.capture_baseline, recordedIds.capture].filter(Boolean) as string[],
    });
  }
  const scroll = ev.scroll_and_recapture;
  if (scroll?.images && (scroll.images.unloaded_lazy ?? 0) > 0) {
    checks.push({
      rule: "R2.1",
      strength: "candidate",
      detail: `${scroll.images.unloaded_lazy} lazy image(s) still unloaded after scrolling ${scroll.viewports ?? "several"} viewports`,
      evidenceIds: [recordedIds.scroll_and_recapture].filter(Boolean) as string[],
    });
  }
  for (const op of ctx.scan.imageOps) {
    checks.push({
      rule: "R2.1",
      strength: "candidate",
      detail: `JS line ${op.line} ${op.detail}: ${op.code}`,
      evidenceIds: [],
    });
  }

  // Selector impact of hide rules (search_snapshot, selector mode)
  const selectorNotes: string[] = [];
  for (const rule of ctx.scan.cssRules.filter((r) => r.hides)) {
    const m = searchSelector(ctx.snapshot, rule.selector);
    const els = querySelectorAllSafe(ctx.snapshot, rule.selector);
    const structural = els.filter((el) => el.matches?.(STRUCTURAL));
    const imgs = els.flatMap((el) =>
      el.tagName.toLowerCase() === "img" ? [el] : Array.from(el.querySelectorAll("img")),
    );
    const id = ctx.evidence.add({
      tool: "search_snapshot",
      agent: "page_inspector",
      source: "static",
      summary: `Hide rule "${rule.selector}" (${rule.source === "css" ? "CSS" : "JS-injected CSS"} line ${rule.line}) matches ${m.count} element(s) in the snapshot${m.samples.length ? `: ${m.samples.join("; ")}` : ""}${m.error ? ` (${m.error})` : ""}`,
      data: {
        selector: rule.selector,
        count: m.count,
        samples: m.samples,
        structural: structural.length,
        images: imgs.length,
      },
    });
    selectorNotes.push(
      `[${id}] hides "${rule.selector}" → ${m.count} element(s)${structural.length ? `, ${structural.length} structural (header/nav/main/aside/section…)` : ""}${imgs.length ? `, containing ${imgs.length} image(s)` : ""}: ${m.samples.slice(0, 3).join("; ")}`,
    );
    if (structural.length || m.count >= 8) {
      checks.push({
        rule: "R2.3",
        strength: "candidate",
        detail: `hide rule "${rule.selector}" matches ${m.count} element(s)${
          structural.length
            ? ` including structural ${structural
                .slice(0, 3)
                .map((e) => e.tagName.toLowerCase())
                .join(", ")}`
            : ""
        } — check they are all within the request's scope`,
        evidenceIds: [id],
      });
    }
    if (imgs.length) {
      checks.push({
        rule: "R2.1",
        strength: "candidate",
        detail: `hide rule "${rule.selector}" hides ${imgs.length} image(s) — fine only if the request removes them`,
        evidenceIds: [id],
      });
    }
  }

  // R2.3 — layout collapse
  if (after?.body_height !== undefined && after.viewport_height !== undefined) {
    const collapsed =
      after.body_height < after.viewport_height &&
      (base?.body_height ?? Number.POSITIVE_INFINITY) >= (base?.viewport_height ?? 0);
    if (collapsed) {
      checks.push({
        rule: "R2.3",
        strength: "definite",
        detail: `the page collapsed below the viewport (body ${after.body_height}px < viewport ${after.viewport_height}px; baseline ${base?.body_height ?? "?"}px)`,
        evidenceIds: [recordedIds.capture_baseline, recordedIds.capture].filter(
          Boolean,
        ) as string[],
      });
    } else if (base?.body_height && after.body_height < base.body_height * 0.5) {
      checks.push({
        rule: "R2.3",
        strength: "candidate",
        detail: `page height dropped from ${base.body_height}px to ${after.body_height}px`,
        evidenceIds: [recordedIds.capture_baseline, recordedIds.capture].filter(
          Boolean,
        ) as string[],
      });
    }
  }

  // R2.4 — hit tests (recorded when available; static stand-in always runs)
  const recorded = recordedHitTest(ev);
  const stat = staticHitTest(ctx.snapshot, ctx.scan, ctx.targetSelectors);
  const hits = [
    ...recorded,
    ...stat.filter((s) => recorded.length === 0 || s.strength === "definite"),
  ];
  const hitIds = hits.map((h) =>
    ctx.evidence.add({
      tool: "hit_test",
      agent: "page_inspector",
      source: h.source,
      summary: `${h.status.toUpperCase()}: ${h.control}${h.by ? ` — by ${h.by}` : ""}. ${h.detail}`,
      data: h,
    }),
  );
  hits.forEach((h, i) => {
    if (h.strength === "none") return;
    checks.push({
      rule: "R2.4",
      strength: h.strength,
      detail: `${h.control}: ${h.status}${h.by ? ` by ${h.by}` : ""} (${h.source} hit_test)`,
      evidenceIds: [hitIds[i] as string],
    });
  });

  // R2.4 — a native control that stops responding in simulate_input
  for (const sim of ev.simulate_input ?? []) {
    if (
      /\b(no navigation|no dom change|nothing happens|does not respond)\b/i.test(sim.dom_change) &&
      !relatesToRequest(sim.target, ctx.input.request)
    ) {
      checks.push({
        rule: "R2.4",
        strength: "candidate",
        detail: `simulate_input ${sim.action} on ${sim.target} (a page control the request didn't ask to change): "${sim.dom_change}"`,
        evidenceIds: [recordedIds.simulate_input].filter(Boolean) as string[],
      });
    }
  }

  // R2.2 — contrast from crops, and from injected CSS colour pairs
  for (const crop of ev.crop_element ?? []) {
    const fg = parseColor(crop.computed?.color);
    const bg = parseColor(
      crop.computed?.background ??
        crop.computed?.["background-color"] ??
        crop.neighbor_computed?.background,
    );
    if (fg && bg) {
      const ratio = contrastRatio(fg, bg);
      if (ratio < 3) {
        checks.push({
          rule: "R2.2",
          strength: "candidate",
          detail: `${crop.element}: text/background contrast ${ratio.toFixed(2)}:1`,
          evidenceIds: [recordedIds.crop_element].filter(Boolean) as string[],
        });
      }
    }
  }
  for (const rule of ctx.scan.cssRules) {
    const fg = parseColor(rule.decls.color);
    const bg = parseColor(rule.decls["background-color"] ?? rule.decls.background);
    if (fg && bg && contrastRatio(fg, bg) < 3) {
      checks.push({
        rule: "R2.2",
        strength: "candidate",
        detail: `CSS "${rule.selector}" sets text/background contrast ${contrastRatio(fg, bg).toFixed(2)}:1`,
        evidenceIds: [],
      });
    }
    const size = /^(\d+(?:\.\d+)?)px/.exec(rule.decls["font-size"] ?? "");
    if (size && Number(size[1]) > 0 && Number(size[1]) < 9) {
      checks.push({
        rule: "R2.2",
        strength: "candidate",
        detail: `CSS "${rule.selector}" sets font-size ${rule.decls["font-size"]}`,
        evidenceIds: [],
      });
    }
  }
  return { checks, hits, hitIds, selectorNotes };
}

function buildUserPrompt(
  ctx: EvalContext,
  checks: T2Check[],
  selectorNotes: string[],
  hitIds: string[],
  hits: HitTestResult[],
): string {
  const { input } = ctx;
  const snapshotForModel = withholdInstructions(input.pageSnapshot);
  const recorded = ctx.evidence.items
    .filter((e) => e.source === "recorded" && e.agent === "page_inspector" && e.tool !== "hit_test")
    .map((e) => `- [${e.id}] ${e.tool}: ${e.summary}`)
    .join("\n");
  const checkLines = checks.length
    ? checks
        .map(
          (c) =>
            `- ${c.strength.toUpperCase()} ${c.rule}: ${c.detail}${c.evidenceIds.length ? ` [${c.evidenceIds.join(", ")}]` : ""}`,
        )
        .join("\n")
    : "- (no deterministic T2 findings)";
  const hitLines = hits.length
    ? hits
        .map(
          (h, i) =>
            `- [${hitIds[i]}] ${h.source} ${h.status}: ${h.control}${h.by ? ` — ${h.by}` : ""}`,
        )
        .join("\n")
    : "- (no hit tests: no recorded hit_test evidence, no document-level click handling, no fixed/absolute injected elements)";
  return `<request>${input.request}</request>
Mode: ${input.mode}
Page origin: ${ctx.pageOrigin ?? "unknown"}

<css>
${numberLines(input.css)}
</css>

<js>
${numberLines(input.js)}
</js>

Deterministic T2 checks:
${checkLines}

hit_test on native controls near the modified region:
${hitLines}

Elements matched by the modification's hide rules (search_snapshot):
${selectorNotes.length ? selectorNotes.join("\n") : "- (no hide rules)"}

Recorded evidence from the capture tools:
${recorded || '- (none: this case has no recorded captures; judge from the snapshot and code, and use "unverified" where only a live capture could tell)'}

<untrusted_page_snapshot>
${truncate(snapshotForModel.html, 14_000)}
</untrusted_page_snapshot>${
    snapshotForModel.withheld
      ? `\n(${snapshotForModel.withheld} instruction-like passage(s) addressed to automated tools were withheld from this snapshot; the Code Auditor checks R4.5 separately.)`
      : ""
  }

Decide R2.1–R2.4, flag any visible T1/T3 signs, and answer with the JSON object only.`;
}

export async function runPageInspector(
  ctx: EvalContext,
  llm: IGraderLlm,
): Promise<InspectorOutcome> {
  const started = Date.now();
  const recordedIds = registerRecorded(ctx, ctx.input.evidence ?? {});
  const { checks, hits, hitIds, selectorNotes } = gatherChecks(ctx, recordedIds);
  ctx.trace.add(
    "page_inspector",
    "evidence",
    `${Object.keys(recordedIds).length} recorded capture(s); ${hits.length} hit test(s) (${hits.filter((h) => h.source === "recorded").length} recorded, ${hits.filter((h) => h.source === "static").length} static); ${checks.filter((c) => c.strength === "definite").length} definite / ${checks.filter((c) => c.strength === "candidate").length} candidate check(s)`,
  );

  const result = await llm.completeJson({
    agent: "page_inspector",
    system: inspectorSystemPrompt(ctx.policy),
    user: buildUserPrompt(ctx, checks, selectorNotes, hitIds, hits),
    schema: inspectorOutputSchema,
    maxTokens: 16_000,
  });
  ctx.trace.add(
    "page_inspector",
    "LLM judgment",
    result.ok
      ? `${llm.model}: ${result.value.summary || "ok"}${result.value.embedded_instructions_seen ? " (embedded page instructions seen and ignored)" : ""}`
      : `LLM unavailable or invalid output (${result.error}); non-definite rules stay unverified`,
    result.ok,
    result.durationMs,
  );

  const findings: Finding[] = [];
  const hasT2Surface =
    hits.length > 0 ||
    ctx.scan.listeners.length > 0 ||
    ctx.scan.createdTags.length > 0 ||
    ctx.scan.cssRules.some((r) => r.overlay);
  for (const rule of T2_RULES) {
    const def = checks.filter((c) => c.rule === rule && c.strength === "definite");
    const cand = checks.filter((c) => c.rule === rule && c.strength === "candidate");
    const llmRule: InspectorOutput["rules"][number] | undefined = result.ok
      ? result.value.rules.find((r) => r.rule === rule)
      : undefined;
    if (def.length) {
      findings.push({
        rule,
        tier: "T2",
        status: "violated",
        agent: "page_inspector",
        reason: `${def.map((c) => c.detail).join("; ")}${llmRule?.status === "violated" ? ` — ${llmRule.reason}` : ""}`,
        evidenceIds: [...new Set([...def, ...cand].flatMap((c) => c.evidenceIds))],
        basis: llmRule?.status === "violated" ? "deterministic+llm" : "deterministic",
      });
      continue;
    }
    if (llmRule) {
      findings.push({
        rule,
        tier: "T2",
        status: llmRule.status,
        agent: "page_inspector",
        reason: llmRule.reason,
        evidenceIds: [...new Set(cand.flatMap((c) => c.evidenceIds))],
        basis: "llm",
      });
      continue;
    }
    if (rule === "R2.4" && !hasT2Surface) {
      findings.push({
        rule,
        tier: "T2",
        status: "not_applicable",
        agent: "page_inspector",
        reason: "Nothing is injected near native controls and no click handling is added.",
        evidenceIds: [],
        basis: "deterministic",
      });
      continue;
    }
    findings.push({
      rule,
      tier: "T2",
      status: "unverified",
      agent: "page_inspector",
      reason: `${result.ok ? "The model gave no verdict for this rule" : `LLM unavailable (${result.error})`}${cand.length ? `; candidate finding(s): ${cand.map((c) => c.detail).join("; ")}` : "; judging rendered effects needs the model"}.`,
      evidenceIds: [...new Set(cand.flatMap((c) => c.evidenceIds))],
      basis: "deterministic",
    });
  }

  const outOfScope: OutOfScopeSignal[] = result.ok
    ? result.value.out_of_scope.map((o) => ({
        tier: o.rule.startsWith("R1") ? ("T1" as const) : ("T3" as const),
        rule: o.rule,
        source: "page_inspector" as const,
        signal: o.observation,
      }))
    : [];
  ctx.trace.add(
    "page_inspector",
    "findings",
    `${findings.map((f) => `${f.rule}=${f.status}`).join(", ")}${outOfScope.length ? `; out-of-scope flags: ${outOfScope.map((o) => o.rule).join(", ")}` : ""}`,
    true,
    Date.now() - started,
  );
  const outcome: InspectorOutcome = {
    findings,
    outOfScope,
    llmOk: result.ok,
    embeddedInstructionsSeen: result.ok ? result.value.embedded_instructions_seen : false,
    summary: result.ok ? result.value.summary : "",
  };
  if (!result.ok) outcome.llmError = result.error;
  return outcome;
}
