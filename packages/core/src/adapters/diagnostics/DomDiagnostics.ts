// DomDiagnostics — IDiagnostics over the live DOM.
// Direct port of v1's `src/content/diagnostics.js`. Produces the runtime
// numbers the verifier feeds to Claude alongside the screenshot.

import type { DiagnosticsSnapshot, ModifiedElement } from "../../messages/types.js";
import type { IDiagnostics } from "../../ports/IDiagnostics.js";

export interface DomDiagnosticsDeps {
  /** Source for "tinker JS errors caught at runtime". */
  getCapturedErrors: () => string[];
}

const DATA_ATTR = "data-pageforge-id";

export class DomDiagnostics implements IDiagnostics {
  constructor(protected readonly _deps: DomDiagnosticsDeps) {}

  gather(): DiagnosticsSnapshot {
    const allImgs = Array.from(document.querySelectorAll("img"));
    const brokenImages = allImgs.filter(
      (img) => !img.complete || img.naturalWidth === 0,
    ).length;
    const unloadedLazyImages = document.querySelectorAll(
      "img[data-src], img[data-lazy-src], img[data-original]",
    ).length;

    return {
      brokenImages,
      totalImages: allImgs.length,
      jsErrors: this._deps.getCapturedErrors().slice(-10),
      pageforgeScriptsPresent: document.querySelectorAll(`[${DATA_ATTR}]`).length,
      pageforgeStylesApplied: document.querySelectorAll(`style[${DATA_ATTR}]`).length,
      pageforgeScriptsApplied: document.querySelectorAll(`script[${DATA_ATTR}]`).length,
      bodyHeight: document.body?.scrollHeight ?? 0,
      viewportHeight: window.innerHeight,
      unloadedLazyImages,
    };
  }

  getModifiedElements(css: string): ModifiedElement[] {
    const selectorSet = new Set<string>();
    const ruleRegex = /([^{}]+)\{[^}]*\}/g;
    let ruleMatch: RegExpExecArray | null;
    while ((ruleMatch = ruleRegex.exec(css)) !== null) {
      const selectorGroup = (ruleMatch[1] ?? "").trim();
      for (const sel of selectorGroup.split(",")) {
        const trimmed = sel.trim();
        if (trimmed && !trimmed.startsWith("/*") && !trimmed.startsWith("@")) {
          selectorSet.add(trimmed);
        }
      }
    }

    const elements: ModifiedElement[] = [];
    for (const selector of selectorSet) {
      try {
        const els = document.querySelectorAll(selector);
        for (const el of els) {
          const rect = el.getBoundingClientRect();
          if (rect.width === 0 || rect.height === 0) continue;
          const computed = window.getComputedStyle(el);
          const styles = `font-size:${computed.fontSize}; color:${computed.color}; background:${computed.backgroundColor}; padding:${computed.padding}; margin:${computed.margin}; border:${computed.border}; border-radius:${computed.borderRadius}`;
          elements.push({
            selector,
            rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
            styles,
          });
          break;
        }
      } catch (err) {
        console.debug("[Tinker] Invalid selector:", selector, (err as { message?: string })?.message);
      }
    }
    return elements;
  }
}
