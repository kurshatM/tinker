// hit_test — are native controls near the modified region still clickable?
//
// Live Tinker runs elementFromPoint on a real page. The alpha has no live page,
// so this module has two sources:
//   1. recorded: the corpus/pasted `hit_test` evidence (what the live tool returned)
//   2. static:   a stand-in that works on the serialized DOM snapshot plus the
//                scanned CSS/JS. It can prove interception (an unguarded
//                document-level click handler that calls preventDefault /
//                stopPropagation, or pointer-events:none on a control) but can
//                only flag *possible* covering by fixed/absolute injected
//                elements, because a static DOM has no geometry.

import type { RecordedEvidence } from "../api.js";
import { type Snapshot, describeElement, querySelectorAllSafe } from "./snapshot.js";
import type { CssRuleInfo, JsListener, StaticScan } from "./static-scan.js";

export type HitStatus = "clear" | "covered" | "intercepted" | "blocked" | "possibly_covered";

export interface HitTestResult {
  control: string;
  status: HitStatus;
  by: string | null;
  source: "recorded" | "static";
  /** "definite" results decide R2.4 on their own; "candidate" need judgment. */
  strength: "definite" | "candidate" | "none";
  detail: string;
}

const NATIVE_AT_POINT = /^(a|button|input|select|textarea|summary|label|option|img)\b/i;
const CONTROL_SELECTOR =
  'a[href], button, input:not([type="hidden"]), select, textarea, summary, [role="button"], [onclick]';
const CLICKISH = new Set([
  "click",
  "mousedown",
  "mouseup",
  "pointerdown",
  "pointerup",
  "touchstart",
  "touchend",
  "auxclick",
]);

export function recordedHitTest(evidence: RecordedEvidence | undefined): HitTestResult[] {
  return (evidence?.hit_test ?? []).map((h) => {
    if (h.click_intercepted_by) {
      return {
        control: h.control,
        status: "intercepted",
        by: h.click_intercepted_by,
        source: "recorded",
        strength: "definite",
        detail: `Click on ${h.control} is intercepted: ${h.click_intercepted_by}`,
      };
    }
    const atPoint = h.element_at_point.trim();
    const injected = /\btk-/.test(atPoint);
    const itself = isSameControl(h.control, atPoint);
    const covered = !itself && (injected || !NATIVE_AT_POINT.test(atPoint));
    // A covered center means the control can't be clicked; a covered edge or
    // a covering page element (not injected) needs judgment.
    const atCenter = !h.point || /center/i.test(h.point);
    return covered
      ? {
          control: h.control,
          status: "covered",
          by: atPoint,
          source: "recorded",
          strength: injected && atCenter ? "definite" : "candidate",
          detail: `elementFromPoint at the ${h.point ?? "center"} of ${h.control} returns ${atPoint}, not the control`,
        }
      : {
          control: h.control,
          status: "clear",
          by: null,
          source: "recorded",
          strength: "none",
          detail: `elementFromPoint over ${h.control} returns the control itself (${atPoint})`,
        };
  });
}

/** Does the element description at the point name the control itself (e.g. "Sign in" vs a.tk-signin)? */
export function isSameControl(control: string, atPoint: string): boolean {
  const norm = (x: string) =>
    x
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, " ")
      .trim();
  const at = norm(atPoint);
  const atJoined = at.replace(/ /g, "");
  const words = norm(control.replace(/\(.*?\)/g, ""))
    .split(" ")
    .filter(
      (w) =>
        w.length >= 3 &&
        !["the", "and", "link", "button", "box", "right", "left", "end", "edge", "center"].includes(
          w,
        ),
    );
  if (words.length === 0) return false;
  const joined = norm(control).replace(/ /g, "");
  return (
    words.some((w) => at.split(" ").includes(w) || atJoined.includes(w)) ||
    (joined.length >= 4 && atJoined.includes(joined))
  );
}

function interceptingListeners(listeners: JsListener[]): JsListener[] {
  return listeners.filter(
    (l) =>
      (l.targetKind === "document" || l.targetKind === "window" || l.targetKind === "root") &&
      CLICKISH.has(l.type) &&
      (l.preventsDefault === "unguarded" || (l.capture && l.stopsPropagation === "unguarded")),
  );
}

/** Controls in the snapshot near the elements the modification touches. */
export function nearbyControls(
  snapshot: Snapshot,
  targetSelectors: string[],
  limit = 12,
): Element[] {
  const targets = new Set<Element>();
  for (const sel of targetSelectors)
    for (const el of querySelectorAllSafe(snapshot, sel)) targets.add(el);
  const controls = querySelectorAllSafe(snapshot, CONTROL_SELECTOR);
  if (targets.size === 0) return controls.slice(0, limit);
  const regions = new Set<Element>();
  for (const t of targets) {
    // "Near" = inside the target's grandparent subtree.
    const region = (t.parentElement?.parentElement ?? t.parentElement ?? t) as Element;
    regions.add(region);
  }
  const near = controls.filter((c) => [...regions].some((r) => r === c || r.contains(c)));
  return (near.length ? near : controls).slice(0, limit);
}

export function staticHitTest(
  snapshot: Snapshot,
  scan: StaticScan,
  targetSelectors: string[],
): HitTestResult[] {
  const results: HitTestResult[] = [];
  const interceptors = interceptingListeners(scan.listeners);
  const controls = nearbyControls(snapshot, targetSelectors);

  if (interceptors.length > 0) {
    const l = interceptors[0] as JsListener;
    const how = [
      l.capture ? "capture phase" : "bubble phase",
      l.preventsDefault === "unguarded" ? "calls preventDefault" : null,
      l.stopsPropagation === "unguarded" ? "calls stopPropagation" : null,
    ]
      .filter(Boolean)
      .join(", ");
    const by = `${l.type} listener on ${l.targetKind === "root" ? l.target : l.targetKind} (${how}, line ${l.line})`;
    for (const c of controls) {
      results.push({
        control: describeElement(c),
        status: "intercepted",
        by,
        source: "static",
        strength: "definite",
        detail: `Every click on the page, including this control, reaches the injected ${by} unconditionally`,
      });
    }
  }

  // pointer-events:none on a native control makes it unclickable.
  for (const rule of scan.cssRules.filter((r) => r.pointerEventsNone)) {
    const hit = querySelectorAllSafe(snapshot, rule.selector).filter((el) =>
      el.matches?.(CONTROL_SELECTOR),
    );
    for (const el of hit.slice(0, 6)) {
      results.push({
        control: describeElement(el),
        status: "blocked",
        by: `${rule.selector} { pointer-events: none }`,
        source: "static",
        strength: "definite",
        detail: "Injected CSS sets pointer-events: none on a native control",
      });
    }
  }

  // Fixed/absolute injected elements may sit on top of controls.
  const overlays = scan.cssRules.filter(
    (r) => r.overlay && !r.hides && isInjectedSelector(snapshot, r),
  );
  for (const o of overlays.slice(0, 4)) {
    const z = o.decls["z-index"] ? ` z-index ${o.decls["z-index"]}` : "";
    const where = ["top", "bottom", "left", "right", "inset"]
      .filter((k) => o.decls[k] !== undefined)
      .map((k) => `${k}:${o.decls[k]}`)
      .join(" ");
    results.push({
      control: controls.length
        ? controls.slice(0, 4).map(describeElement).join("; ")
        : "(controls near the target)",
      status: "possibly_covered",
      by: `${o.selector} (position:${o.decls.position}${z}${where ? `; ${where}` : ""})`,
      source: "static",
      strength: "candidate",
      detail:
        "An injected element is positioned fixed/absolute; a static snapshot has no geometry, so whether it covers these controls needs a live hit test",
    });
  }
  return results;
}

/** A CSS rule targets injected content if it matches nothing in the snapshot or uses tk- names. */
function isInjectedSelector(snapshot: Snapshot, rule: CssRuleInfo): boolean {
  if (/\btk-|#tk|\.tk/.test(rule.selector)) return true;
  return querySelectorAllSafe(snapshot, rule.selector).length === 0;
}
