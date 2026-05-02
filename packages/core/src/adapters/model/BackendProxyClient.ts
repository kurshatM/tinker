// BackendProxyClient — IModelClient that proxies through apps/server.
// Selected when the user does NOT bring their own Anthropic key (per
// STACK.md §10 Q4 default). Server-side prompt caching, request signing,
// and api_usage logging live there.
//
// Until apps/server ships /v1/complete, complete() throws a typed error so
// composition roots that select this impl fail loudly. testApiKey is a no-op
// success since proxy mode owns the key on the server side.

import type { CompleteOptions, IModelClient } from "../../ports/IModelClient.js";

export class BackendProxyClientNotConfiguredError extends Error {
  override readonly name = "BackendProxyClientNotConfiguredError";
  constructor() {
    super(
      "BackendProxyClient is not yet wired — apps/server has no /v1/complete route. " +
        "Use AnthropicDirectClient until the backend ships.",
    );
  }
}

export interface BackendProxyClientDeps {
  baseUrl: string;
  /** Bearer token from IAuthProvider, if signed in; null for anonymous. */
  getAuthToken: () => Promise<string | null>;
  fetch?: typeof fetch;
}

export class BackendProxyClient implements IModelClient {
  constructor(protected readonly _deps: BackendProxyClientDeps) {}

  complete(_opts: CompleteOptions): Promise<string> {
    return Promise.reject(new BackendProxyClientNotConfiguredError());
  }

  testApiKey(_key: string): Promise<{ ok: true } | { ok: false; error: string }> {
    return Promise.resolve({ ok: true });
  }
}
