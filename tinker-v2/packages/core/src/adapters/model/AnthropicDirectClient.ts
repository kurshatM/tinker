// AnthropicDirectClient — IModelClient that hits api.anthropic.com directly
// from the extension using the dangerous-direct-browser-access header.
// Direct port of v1's `background/api.js`.
//
// The API key lives in browser.storage.local under "apiKey". This client takes
// the key via constructor injection — it does NOT reach for storage globals.

import type { CompleteOptions, IModelClient } from "../../ports/IModelClient.js";

export interface AnthropicDirectClientDeps {
  /** Resolves the current API key on every call (so key rotation Just Works). */
  getApiKey: () => Promise<string | null>;
  /** Override for tests. */
  fetch?: typeof fetch;
}

export class AnthropicDirectClient implements IModelClient {
  constructor(protected readonly _deps: AnthropicDirectClientDeps) {}

  complete(_opts: CompleteOptions): Promise<string> {
    // TODO: POST /v1/messages with x-api-key + anthropic-version + dangerous-direct-browser-access.
    // Map status codes -> friendly Errors per v1's table.
    // Throw on stop_reason === "max_tokens".
    return Promise.resolve("");
  }

  testApiKey(_key: string): Promise<{ ok: true } | { ok: false; error: string }> {
    // TODO: low-token call ("Say hi"); 401 -> "Invalid API key.", others -> generic.
    return Promise.resolve({ ok: true });
  }
}
