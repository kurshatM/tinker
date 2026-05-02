// Highlighter — default IHighlighter. Renders absolutely-positioned tinted
// blocks for every classified element. Nesting depth darkens the shade so
// nested green-on-green / purple-on-purple is visible.
// Vendor slot `packages/vendor/element-highlighter/` may replace this impl.

import type { ClassifiedElement, IHighlighter } from "@tinker/core";

export interface HighlighterDeps {
  /** Element/shadow root to render overlay nodes into. */
  host: HTMLElement | ShadowRoot;
}

export class Highlighter implements IHighlighter {
  constructor(protected readonly _deps: HighlighterDeps) {}

  render(_elements: ClassifiedElement[]): void {
    // TODO: for each element, create an absolutely-positioned <div> sized to
    // its rect, with background var(--inspect-text-tint) | --inspect-symbol-tint,
    // shaded by nestingDepth.
  }

  clear(): void {
    // TODO: remove every overlay node.
  }

  reposition(): void {
    // TODO: re-read getBoundingClientRect for each tracked element.
  }
}
