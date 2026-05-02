// DomDiagnostics — IDiagnostics over the live DOM.
// Direct port of v1's `content/diagnostics.js`. Produces the runtime numbers
// the verifier feeds to Claude alongside the screenshot.

import type { DiagnosticsSnapshot, ModifiedElement } from "../../messages/types.js";
import type { IDiagnostics } from "../../ports/IDiagnostics.js";

export interface DomDiagnosticsDeps {
  /** Source for "tinker JS errors caught at runtime". */
  getCapturedErrors: () => string[];
}

export class DomDiagnostics implements IDiagnostics {
  constructor(protected readonly _deps: DomDiagnosticsDeps) {}

  gather(): DiagnosticsSnapshot {
    // TODO: count broken images, gather pageforgeStylesApplied/ScriptsApplied/Present,
    // body/viewport heights, last-N JS errors, unloaded lazy images.
    return {
      brokenImages: 0,
      totalImages: 0,
      jsErrors: [],
      pageforgeScriptsPresent: 0,
      pageforgeStylesApplied: 0,
      pageforgeScriptsApplied: 0,
      bodyHeight: 0,
      viewportHeight: 0,
      unloadedLazyImages: 0,
    };
  }

  getModifiedElements(_css: string): ModifiedElement[] {
    // TODO: extract selectors from CSS rules, query, return rect+computed-style summary.
    return [];
  }
}
