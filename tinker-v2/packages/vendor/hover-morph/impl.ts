// VENDOR SLOT: hover-morph
// ──────────────────────────────────────────────────────────────────────────
// PASTE the upstream MIT-licensed implementation into this file. Keep the
// upstream copyright/license header at the top. Then export a factory called
// `createHoverMorph` whose return value satisfies `IHoverMorph`.
//
// Until vendored code arrives, the placeholder below throws — this is
// intentional so a forgotten slot trips at runtime rather than silently
// no-ops. The placeholder also keeps the type contract honest.
// ──────────────────────────────────────────────────────────────────────────

import type { IHoverMorph } from "@tinker/core";

export function createHoverMorph(): IHoverMorph {
  // TODO: replace with vendored implementation. See ./README.md.
  throw new Error("hover-morph vendor slot is empty — see packages/vendor/hover-morph/README.md");
}
