// IModelClient — talks to a model provider. v2 has two impls:
//   - AnthropicDirectClient: extension → api.anthropic.com directly (today's path)
//   - BackendProxyClient:    extension → apps/server → api.anthropic.com
// Picked per `STACK.md §10 Q4` default (b): direct by default; proxy when the
// user does not bring their own key.

import type { ModelId } from "../models/ids.js";

export type ContentBlock =
  | { type: "text"; text: string }
  | { type: "image"; source: { type: "base64"; media_type: "image/png"; data: string } };

export interface CompleteOptions {
  model: ModelId;
  system: string;
  /** Either a plain string user message, or an array of typed content blocks. */
  content: string | ContentBlock[];
  maxTokens: number;
  /** 0 disables the timeout. */
  timeoutMs?: number;
  /** AbortSignal for cancellation propagation from the job loop. */
  signal?: AbortSignal;
}

export interface IModelClient {
  complete(opts: CompleteOptions): Promise<string>;
  testApiKey(key: string): Promise<{ ok: true } | { ok: false; error: string }>;
}
