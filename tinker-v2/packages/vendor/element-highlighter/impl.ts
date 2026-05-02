// VENDOR SLOT: element-highlighter
// ──────────────────────────────────────────────────────────────────────────
// PASTE the upstream MIT-licensed implementation into this file. Wrap it so
// `createElementHighlighter(host)` returns an `IHighlighter`.
// ──────────────────────────────────────────────────────────────────────────

import type { IHighlighter } from "@tinker/core";

export function createElementHighlighter(_host: HTMLElement | ShadowRoot): IHighlighter {
  // TODO: replace with vendored implementation. See ./README.md.
  throw new Error(
    "element-highlighter vendor slot is empty — see packages/vendor/element-highlighter/README.md",
  );
}
