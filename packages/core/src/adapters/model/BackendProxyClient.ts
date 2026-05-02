// BackendProxyClient — IModelClient that proxies through apps/server.
// Selected when the user does NOT bring their own Anthropic key (per
// STACK.md §10 Q4 default). Server-side prompt caching, request signing,
// and api_usage logging live there.

import type { CompleteOptions, IModelClient } from "../../ports/IModelClient.js";

export interface BackendProxyClientDeps {
  baseUrl: string;
  /** Bearer token from IAuthProvider, if signed in; null for anonymous. */
  getAuthToken: () => Promise<string | null>;
  fetch?: typeof fetch;
}

export class BackendProxyClient implements IModelClient {
  constructor(protected readonly _deps: BackendProxyClientDeps) {}

  complete(_opts: CompleteOptions): Promise<string> {
    // TODO: POST `${baseUrl}/v1/complete` with bearer token + opts in body.
    return Promise.resolve("");
  }

  testApiKey(_key: string): Promise<{ ok: true } | { ok: false; error: string }> {
    // Proxy mode does not own a user-supplied key; always ok.
    return Promise.resolve({ ok: true });
  }
}
