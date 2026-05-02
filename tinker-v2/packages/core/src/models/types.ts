// Shared model-related types.

export type ComplexityClass = "SIMPLE" | "COMPLEX";

/** User's model preference from the popup. "auto" delegates to IModelRouter. */
export type ModelOverride = "auto" | "opus" | "sonnet" | "haiku";

/** Inspector mode preference from the popup. */
export type InspectorMode = "quick" | "verified" | "perfected";
