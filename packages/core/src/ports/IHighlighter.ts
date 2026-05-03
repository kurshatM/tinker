// IHighlighter — paints the per-element overlay used by Smart Inspect.
// Default impl renders into the smart-inspector shadow root; the
// `element-highlighter` vendor slot may replace this implementation.

import type { ClassifiedElement } from "./IElementClassifier.js";

export interface IHighlighter {
  /** Render tinted overlays for every element in the list. */
  render(elements: ClassifiedElement[]): void;
  /**
   * Re-render after MutationObserver-driven reclassification. Implementations
   * should diff against the current overlay set rather than full clear/render
   * so unchanged elements don't flicker.
   */
  update(elements: ClassifiedElement[]): void;
  /** Tear down all overlay nodes. */
  clear(): void;
  /** Recompute positions after scroll/resize (cheap; called rAF-throttled). */
  reposition(): void;
}
