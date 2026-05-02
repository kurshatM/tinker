// AnthropicDirectClient — IModelClient that hits api.anthropic.com directly
// from the extension using the dangerous-direct-browser-access header.
// Direct port of v1's `src/background/api.js`.
//
// The API key lives in browser.storage.local under "apiKey". This client
// takes the key via constructor injection — it does NOT reach for storage
// globals.

import { ModelId } from "../../models/ids.js";
import type { CompleteOptions, IModelClient } from "../../ports/IModelClient.js";

const ENDPOINT = "https://api.anthropic.com/v1/messages";
const ANTHROPIC_VERSION = "2023-06-01";

interface MessagesResponse {
  stop_reason?: string;
  content?: Array<{ text?: string }>;
}

export interface AnthropicDirectClientDeps {
  /** Resolves the current API key on every call (so key rotation Just Works). */
  getApiKey: () => Promise<string | null>;
  /** Override for tests. */
  fetch?: typeof fetch;
}

export class AnthropicDirectClient implements IModelClient {
  constructor(protected readonly _deps: AnthropicDirectClientDeps) {}

  async complete(opts: CompleteOptions): Promise<string> {
    const apiKey = await this._deps.getApiKey();
    if (!apiKey) {
      throw new Error("No API key detected. Please add your key.");
    }

    const messages = [
      {
        role: "user" as const,
        content: opts.content,
      },
    ];

    const body = {
      model: opts.model,
      max_tokens: opts.maxTokens,
      system: opts.system,
      messages,
    };

    const fetchImpl = this._deps.fetch ?? fetch;
    const init: RequestInit = {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": ANTHROPIC_VERSION,
        "anthropic-dangerous-direct-browser-access": "true",
      },
      body: JSON.stringify(body),
    };
    if (opts.signal) init.signal = opts.signal;

    let response: Response;
    if (opts.timeoutMs && opts.timeoutMs > 0) {
      const timeoutPromise = new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error("TIMEOUT")), opts.timeoutMs),
      );
      response = await Promise.race([fetchImpl(ENDPOINT, init), timeoutPromise]);
    } else {
      response = await fetchImpl(ENDPOINT, init);
    }

    if (!response.ok) {
      // Drain the body so the connection can be reused; ignore the text.
      try {
        await response.text();
      } catch {
        // ignore
      }
      if (response.status === 401) {
        throw new Error("Invalid API key. Please check your key.");
      }
      if (response.status === 429) {
        throw new Error("Rate limited. Please wait a moment and try again.");
      }
      if (response.status >= 500) {
        throw new Error("API is temporarily unavailable. Try again shortly.");
      }
      throw new Error("Something went wrong. Please try again.");
    }

    const data = (await response.json()) as MessagesResponse;
    if (data.stop_reason === "max_tokens") {
      throw new Error(
        "Claude's response was too long and got cut off. Try a simpler or more specific request.",
      );
    }

    return (data.content ?? [])
      .map((item) => item.text ?? "")
      .join("");
  }

  async testApiKey(key: string): Promise<{ ok: true } | { ok: false; error: string }> {
    const fetchImpl = this._deps.fetch ?? fetch;
    let response: Response;
    try {
      response = await fetchImpl(ENDPOINT, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": key,
          "anthropic-version": ANTHROPIC_VERSION,
          "anthropic-dangerous-direct-browser-access": "true",
        },
        body: JSON.stringify({
          model: ModelId.Sonnet,
          max_tokens: 5,
          messages: [{ role: "user", content: "Say hi" }],
        }),
      });
    } catch {
      return { ok: false, error: "Could not connect. Check your internet." };
    }

    if (response.ok) return { ok: true };
    if (response.status === 401) return { ok: false, error: "Invalid API key." };
    return { ok: false, error: `Could not connect (${response.status}). Try again.` };
  }
}
