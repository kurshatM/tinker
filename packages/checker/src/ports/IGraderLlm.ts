// IGraderLlm — the one seam through which the checker's agents reach a model.
// Production wraps @tinker/core's IModelClient (AnthropicDirectClient); tests
// use FakeGraderLlm. Agents never see raw model text — only schema-validated
// values or an explicit failure, which they turn into "unverified".

import type { z } from "zod";
import type { AgentName } from "../api.js";

export interface LlmJsonRequest<T> {
  agent: AgentName;
  /** Stable system prompt (role + policy excerpt + output contract). */
  system: string;
  /** Case-specific content. Untrusted page text must be fenced by the caller. */
  user: string;
  /** Optional PNG evidence, ordered as described in `user`. */
  images?: Array<{ label: string; data: string }>;
  /** Validates the parsed JSON; T is the schema's output type (defaults applied). */
  schema: z.ZodType<T, z.ZodTypeDef, unknown>;
  maxTokens?: number;
}

export type LlmJsonResult<T> =
  | { ok: true; value: T; raw: string; durationMs: number }
  | { ok: false; error: string; raw?: string; durationMs: number };

export interface IGraderLlm {
  /** Model id used, or null when no model is configured. */
  readonly model: string | null;
  completeJson<T>(req: LlmJsonRequest<T>): Promise<LlmJsonResult<T>>;
}
