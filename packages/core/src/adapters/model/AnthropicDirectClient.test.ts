import { describe, expect, it, vi } from "vitest";
import { ModelId } from "../../models/ids.js";
import { AnthropicDirectClient } from "./AnthropicDirectClient.js";

function makeResponse(_ok: boolean, status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("AnthropicDirectClient.complete", () => {
  it("throws when no API key is configured", async () => {
    const client = new AnthropicDirectClient({
      getApiKey: async () => null,
      fetch: vi.fn(),
    });
    await expect(
      client.complete({ model: ModelId.Sonnet, system: "s", content: "u", maxTokens: 10 }),
    ).rejects.toThrow(/No API key/);
  });

  it("returns concatenated text content from a successful response", async () => {
    const fetchSpy = vi.fn<typeof fetch>(async () =>
      makeResponse(true, 200, {
        content: [{ text: "hello " }, { text: "world" }],
      }),
    );
    const client = new AnthropicDirectClient({
      getApiKey: async () => "sk-ant-xxx",
      fetch: fetchSpy as unknown as typeof fetch,
    });
    const out = await client.complete({
      model: ModelId.Opus,
      system: "sys",
      content: "user",
      maxTokens: 100,
    });
    expect(out).toBe("hello world");
    expect(fetchSpy).toHaveBeenCalledOnce();
    const [, init] = fetchSpy.mock.calls[0]!;
    const headers = (init as RequestInit).headers as Record<string, string>;
    expect(headers["x-api-key"]).toBe("sk-ant-xxx");
    expect(headers["anthropic-version"]).toBe("2023-06-01");
    expect(headers["anthropic-dangerous-direct-browser-access"]).toBe("true");
  });

  it("maps 401 to 'Invalid API key'", async () => {
    const fetchSpy = vi.fn(async () => makeResponse(false, 401, { error: "auth" }));
    const client = new AnthropicDirectClient({
      getApiKey: async () => "k",
      fetch: fetchSpy as unknown as typeof fetch,
    });
    await expect(
      client.complete({ model: ModelId.Opus, system: "s", content: "u", maxTokens: 10 }),
    ).rejects.toThrow(/Invalid API key/);
  });

  it("maps 429 to rate-limited message", async () => {
    const fetchSpy = vi.fn(async () => makeResponse(false, 429, {}));
    const client = new AnthropicDirectClient({
      getApiKey: async () => "k",
      fetch: fetchSpy as unknown as typeof fetch,
    });
    await expect(
      client.complete({ model: ModelId.Opus, system: "s", content: "u", maxTokens: 10 }),
    ).rejects.toThrow(/Rate limited/);
  });

  it("maps 5xx to 'API is temporarily unavailable'", async () => {
    const fetchSpy = vi.fn(async () => makeResponse(false, 503, {}));
    const client = new AnthropicDirectClient({
      getApiKey: async () => "k",
      fetch: fetchSpy as unknown as typeof fetch,
    });
    await expect(
      client.complete({ model: ModelId.Opus, system: "s", content: "u", maxTokens: 10 }),
    ).rejects.toThrow(/temporarily unavailable/);
  });

  it("throws on stop_reason: max_tokens", async () => {
    const fetchSpy = vi.fn(async () =>
      makeResponse(true, 200, { stop_reason: "max_tokens", content: [] }),
    );
    const client = new AnthropicDirectClient({
      getApiKey: async () => "k",
      fetch: fetchSpy as unknown as typeof fetch,
    });
    await expect(
      client.complete({ model: ModelId.Opus, system: "s", content: "u", maxTokens: 10 }),
    ).rejects.toThrow(/cut off/);
  });

  it("times out when timeoutMs elapses before the response", async () => {
    const fetchSpy = vi.fn(
      () =>
        new Promise<Response>((resolve) =>
          setTimeout(() => resolve(makeResponse(true, 200, { content: [] })), 100),
        ),
    );
    const client = new AnthropicDirectClient({
      getApiKey: async () => "k",
      fetch: fetchSpy as unknown as typeof fetch,
    });
    await expect(
      client.complete({
        model: ModelId.Opus,
        system: "s",
        content: "u",
        maxTokens: 10,
        timeoutMs: 5,
      }),
    ).rejects.toThrow(/TIMEOUT/);
  });
});

describe("AnthropicDirectClient.testApiKey", () => {
  it("returns ok:true on 200", async () => {
    const fetchSpy = vi.fn(async () => makeResponse(true, 200, { content: [{ text: "hi" }] }));
    const client = new AnthropicDirectClient({
      getApiKey: async () => null,
      fetch: fetchSpy as unknown as typeof fetch,
    });
    expect(await client.testApiKey("k")).toEqual({ ok: true });
  });

  it("returns ok:false / Invalid API key on 401", async () => {
    const fetchSpy = vi.fn(async () => makeResponse(false, 401, {}));
    const client = new AnthropicDirectClient({
      getApiKey: async () => null,
      fetch: fetchSpy as unknown as typeof fetch,
    });
    expect(await client.testApiKey("k")).toEqual({ ok: false, error: "Invalid API key." });
  });

  it("returns ok:false / generic error on other status codes", async () => {
    const fetchSpy = vi.fn(async () => makeResponse(false, 500, {}));
    const client = new AnthropicDirectClient({
      getApiKey: async () => null,
      fetch: fetchSpy as unknown as typeof fetch,
    });
    const result = await client.testApiKey("k");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/500/);
  });

  it("returns ok:false on network failure", async () => {
    const fetchSpy = vi.fn(async () => {
      throw new Error("network down");
    });
    const client = new AnthropicDirectClient({
      getApiKey: async () => null,
      fetch: fetchSpy as unknown as typeof fetch,
    });
    const result = await client.testApiKey("k");
    expect(result).toEqual({ ok: false, error: "Could not connect. Check your internet." });
  });
});
