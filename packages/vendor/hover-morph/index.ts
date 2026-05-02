// Public surface of the hover-morph vendor slot. Re-exports the contract type
// from @tinker/core (so callers don't import directly from `impl.ts`) and the
// implementation factory from `impl.ts` (where the vendored code lives).

export type { IHoverMorph } from "@tinker/core";
export { createHoverMorph } from "./impl.js";
