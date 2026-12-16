// GeminiEmbedder against a fake fetch: request shape per model, response
// parsing, normalization, and failures that throw without leaking the key.

import { describe, expect, it } from "vitest";
import { GeminiEmbedder, embedderFromEnv, parseEmbeddings } from "./gemini-embedder.js";

type Call = { url: string; init: RequestInit; body: { requests: Array<Record<string, unknown>> } };

function fakeFetch(reply: (call: Call) => { status?: number; body: unknown }) {
  const calls: Call[] = [];
  const impl = (async (url: string, init: RequestInit) => {
    const call = { url, init, body: JSON.parse(String(init.body)) } as Call;
    calls.push(call);
    const r = reply(call);
    return new Response(JSON.stringify(r.body), { status: r.status ?? 200 });
  }) as unknown as typeof fetch;
  return { impl, calls };
}

const vectors = (n: number, dims: number) => ({
  embeddings: Array.from({ length: n }, (_, i) => ({
    values: Array.from({ length: dims }, (_, j) => (j === i % dims ? 3 : 0) + 1),
  })),
});

describe("GeminiEmbedder", () => {
  it("gemini-embedding-2: batch call, task prefixes in the text, 768 dimensions, unit vectors", async () => {
    const f = fakeFetch((c) => ({ body: vectors(c.body.requests.length, 768) }));
    const e = new GeminiEmbedder({ apiKey: "k-secret", fetch: f.impl });
    const out = await e.embed(["a case", "another"], "document");
    expect(f.calls).toHaveLength(1);
    expect(f.calls[0]?.url).toBe(
      "https://generativelanguage.googleapis.com/v1beta/models/gemini-embedding-2:batchEmbedContents",
    );
    expect((f.calls[0]?.init.headers as Record<string, string>)["x-goog-api-key"]).toBe("k-secret");
    const req = f.calls[0]?.body.requests[0] as Record<string, unknown>;
    expect(req).toEqual({
      model: "models/gemini-embedding-2",
      content: { parts: [{ text: "title: none | text: a case" }] },
      outputDimensionality: 768,
    });
    expect(out).toHaveLength(2);
    for (const v of out) expect(Math.hypot(...v)).toBeCloseTo(1, 6);
    await e.embed(["q"], "query");
    expect(
      (f.calls[1]?.body.requests[0]?.content as { parts: Array<{ text: string }> }).parts[0]?.text,
    ).toBe("task: search result | query: q");
  });

  it("gemini-embedding-001 uses taskType instead of prefixes", async () => {
    const f = fakeFetch((c) => ({ body: vectors(c.body.requests.length, 8) }));
    const e = new GeminiEmbedder({
      apiKey: "k",
      model: "gemini-embedding-001",
      dimensions: 8,
      fetch: f.impl,
    });
    await e.embed(["x"], "query");
    expect(f.calls[0]?.body.requests[0]).toMatchObject({
      taskType: "RETRIEVAL_QUERY",
      content: { parts: [{ text: "x" }] },
    });
  });

  it("splits large inputs into batches and keeps the order", async () => {
    const f = fakeFetch((c) => ({ body: vectors(c.body.requests.length, 4) }));
    const e = new GeminiEmbedder({ apiKey: "k", dimensions: 4, batchSize: 2, fetch: f.impl });
    const out = await e.embed(["1", "2", "3", "4", "5"], "document");
    expect(f.calls.map((c) => c.body.requests.length)).toEqual([2, 2, 1]);
    expect(out).toHaveLength(5);
  });

  it("an HTTP error throws with the API's message and never the key", async () => {
    const f = fakeFetch(() => ({ status: 400, body: { error: { message: "API key not valid" } } }));
    const e = new GeminiEmbedder({ apiKey: "k-secret", fetch: f.impl });
    const err = await e.embed(["x"], "query").catch((x: Error) => x);
    expect(String(err)).toMatch(/HTTP 400: API key not valid/);
    expect(String(err)).not.toContain("k-secret");
  });

  it("wrong dimensions, wrong count or a zero vector throw", async () => {
    const wrongDims = new GeminiEmbedder({
      apiKey: "k",
      fetch: fakeFetch(() => ({ body: vectors(1, 10) })).impl,
    });
    await expect(wrongDims.embed(["x"], "query")).rejects.toThrow(/10 dimensions, expected 768/);
    const wrongCount = new GeminiEmbedder({
      apiKey: "k",
      dimensions: 4,
      fetch: fakeFetch(() => ({ body: vectors(1, 4) })).impl,
    });
    await expect(wrongCount.embed(["x", "y"], "query")).rejects.toThrow(/1 embeddings for 2 texts/);
    const zero = new GeminiEmbedder({
      apiKey: "k",
      dimensions: 2,
      fetch: fakeFetch(() => ({ body: { embeddings: [{ values: [0, 0] }] } })).impl,
    });
    await expect(zero.embed(["x"], "query")).rejects.toThrow(/zero or invalid norm/);
  });

  it("a network failure or timeout throws a plain message", async () => {
    const down = new GeminiEmbedder({
      apiKey: "k",
      fetch: (async () => {
        throw new TypeError("fetch failed");
      }) as unknown as typeof fetch,
    });
    await expect(down.embed(["x"], "query")).rejects.toThrow(/network error: fetch failed/);
    const slow = new GeminiEmbedder({
      apiKey: "k",
      timeoutMs: 10,
      fetch: ((_u: string, init: RequestInit) =>
        new Promise((_r, reject) =>
          init.signal?.addEventListener("abort", () =>
            reject(Object.assign(new Error("aborted"), { name: "AbortError" })),
          ),
        )) as unknown as typeof fetch,
    });
    await expect(slow.embed(["x"], "query")).rejects.toThrow(/timed out after 10 ms/);
  });

  it("parseEmbeddings reads both the batch and the single response shape", () => {
    expect(parseEmbeddings({ embeddings: [{ values: [1, 2] }] })).toEqual([[1, 2]]);
    expect(parseEmbeddings({ embedding: { values: [3] } })).toEqual([[3]]);
    expect(() => parseEmbeddings({})).toThrow();
    expect(() => parseEmbeddings({ embeddings: [{ values: ["a"] }] })).toThrow();
  });

  it("embedderFromEnv: GEMINI_API_KEY or GOOGLE_API_KEY, else null", () => {
    expect(embedderFromEnv({})).toBeNull();
    expect(embedderFromEnv({ GEMINI_API_KEY: " " })).toBeNull();
    expect(embedderFromEnv({ GOOGLE_API_KEY: "k" })?.model).toBe("gemini-embedding-2");
    expect(
      embedderFromEnv({ GEMINI_API_KEY: "k", GEMINI_EMBEDDING_MODEL: "gemini-embedding-001" })
        ?.model,
    ).toBe("gemini-embedding-001");
  });
});
