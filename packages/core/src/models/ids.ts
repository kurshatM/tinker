// Anthropic model identifiers used across the extension.
// Per STACK.md §10 question 11 (default applied): upgraded from v1's
//   { OPUS: "claude-opus-4-6", SONNET: "claude-sonnet-4-20250514" }
// to the current Anthropic lineup. Constants are commented so a single edit
// reverts the entire codebase to the previous IDs.

export const ModelId = {
  // Smart tier — Opus 4.7 (1M context). Used for COMPLEX tasks.
  Opus: "claude-opus-4-7",
  // Fast tier — Sonnet 4.6. Used for SIMPLE tasks, classifier, verifier, sharpener.
  Sonnet: "claude-sonnet-4-6",
  // Cheapest tier — Haiku 4.5. Reserved for high-volume utility calls.
  Haiku: "claude-haiku-4-5-20251001",
} as const;

export type ModelId = (typeof ModelId)[keyof typeof ModelId];

/** Human-friendly label shown in the popup ("Opus" / "Sonnet" / "Haiku"). */
export function modelLabel(_model: ModelId): string {
  // TODO: switch on model -> "Opus" | "Sonnet" | "Haiku".
  return "";
}
