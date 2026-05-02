// The IHoverMorph contract this slot must satisfy. Re-exported here for the
// vendored code's convenience — the canonical definition is in @tinker/core.
//
// If the vendored code's API is wider than IHoverMorph, narrow it via a thin
// adapter in `impl.ts`. Do NOT widen IHoverMorph just because a vendored API
// has more methods.

export type { IHoverMorph, HoverTarget } from "@tinker/core";
