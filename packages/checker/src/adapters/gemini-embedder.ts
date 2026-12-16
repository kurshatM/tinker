// GeminiEmbedder — IEmbedder over Google's Gemini embeddings REST API, called
// with plain fetch (the same API LangChain's GoogleGenerativeAIEmbeddings
// wraps). Default model gemini-embedding-2 at 768 dimensions.
//
//   gemini-embedding-2 takes no taskType: the task goes in the text as a
//   prefix ("task: search result | query: …" / "title: none | text: …").
//   Older models (gemini-embedding-001) take taskType RETRIEVAL_QUERY /
//   RETRIEVAL_DOCUMENT instead.
//
// Every vector is checked (length, finite numbers) and L2-normalized here, so
// callers can compare by dot product whatever the model does. Any failure
// throws; the key never appears in an error message.

import type { EmbedKind, IEmbedder } from "../ports/IEmbedder.js";

export const DEFAULT_EMBEDDING_MODEL = "gemini-embedding-2";
export const DEFAULT_EMBEDDING_DIMENSIONS = 768;
const ENDPOINT = "https://generativelanguage.googleapis.com/v1beta/models";

export interface GeminiEmbedderOptions {
  apiKey: string;
  model?: string;
  dimensions?: number;
  timeoutMs?: number;
  /** Texts per batchEmbedContents call. */
  batchSize?: number;
  fetch?: typeof fetch;
}

/** Text prefixes replace taskType on gemini-embedding-2 and later. */
function usesPrefixes(model: string): boolean {
  return !/^(gemini-embedding-001|text-embedding-|embedding-)/.test(model);
}

export function normalize(v: number[]): number[] {
  const norm = Math.sqrt(v.reduce((s, x) => s + x * x, 0));
  if (!Number.isFinite(norm) || norm === 0) throw new Error("embedding has zero or invalid norm");
  return v.map((x) => x / norm);
}

/** Reads `embeddings[].values` (batch) or `embedding.values` (single). */
export function parseEmbeddings(body: unknown): number[][] {
  const b = body as { embeddings?: Array<{ values?: unknown }>; embedding?: { values?: unknown } };
  const list = Array.isArray(b?.embeddings) ? b.embeddings : b?.embedding ? [b.embedding] : null;
  if (!list) throw new Error("embedding response has no embeddings");
  return list.map((e, i) => {
    const values = e?.values;
    if (!Array.isArray(values) || !values.every((x) => typeof x === "number" && Number.isFinite(x)))
      throw new Error(`embedding ${i} is not a list of numbers`);
    return values as number[];
  });
}

export class GeminiEmbedder implements IEmbedder {
  readonly model: string;
  readonly dimensions: number;
  private readonly timeoutMs: number;
  private readonly batchSize: number;
  private readonly fetchImpl: typeof fetch;

  constructor(private readonly opts: GeminiEmbedderOptions) {
    this.model = opts.model ?? DEFAULT_EMBEDDING_MODEL;
    this.dimensions = opts.dimensions ?? DEFAULT_EMBEDDING_DIMENSIONS;
    this.timeoutMs = opts.timeoutMs ?? 20_000;
    this.batchSize = Math.max(1, opts.batchSize ?? 50);
    this.fetchImpl = opts.fetch ?? fetch;
  }

  async embed(texts: string[], kind: EmbedKind): Promise<number[][]> {
    const out: number[][] = [];
    for (let i = 0; i < texts.length; i += this.batchSize) {
      out.push(...(await this.batch(texts.slice(i, i + this.batchSize), kind)));
    }
    return out;
  }

  private request(text: string, kind: EmbedKind) {
    const prefixed = usesPrefixes(this.model);
    const body = prefixed
      ? kind === "query"
        ? `task: search result | query: ${text}`
        : `title: none | text: ${text}`
      : text;
    return {
      model: `models/${this.model}`,
      content: { parts: [{ text: body }] },
      outputDimensionality: this.dimensions,
      ...(prefixed
        ? {}
        : { taskType: kind === "query" ? "RETRIEVAL_QUERY" : "RETRIEVAL_DOCUMENT" }),
    };
  }

  private async batch(texts: string[], kind: EmbedKind): Promise<number[][]> {
    if (!texts.length) return [];
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    let res: Response;
    try {
      res = await this.fetchImpl(`${ENDPOINT}/${this.model}:batchEmbedContents`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-goog-api-key": this.opts.apiKey },
        body: JSON.stringify({ requests: texts.map((t) => this.request(t, kind)) }),
        signal: controller.signal,
      });
    } catch (err) {
      const aborted = (err as Error)?.name === "AbortError";
      throw new Error(
        aborted
          ? `Gemini embeddings timed out after ${this.timeoutMs} ms`
          : `Gemini embeddings network error: ${(err as Error).message}`,
      );
    } finally {
      clearTimeout(timer);
    }
    const raw = await res.text();
    if (!res.ok) {
      let message = raw.slice(0, 300);
      try {
        message = (JSON.parse(raw) as { error?: { message?: string } }).error?.message ?? message;
      } catch {
        /* not JSON */
      }
      throw new Error(`Gemini embeddings HTTP ${res.status}: ${message}`);
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      throw new Error("Gemini embeddings returned invalid JSON");
    }
    const vectors = parseEmbeddings(parsed);
    if (vectors.length !== texts.length)
      throw new Error(`Gemini returned ${vectors.length} embeddings for ${texts.length} texts`);
    return vectors.map((v) => {
      if (v.length !== this.dimensions)
        throw new Error(`Gemini returned ${v.length} dimensions, expected ${this.dimensions}`);
      return normalize(v);
    });
  }
}

/**
 * The embedder configured by the environment, or null when no key is set.
 *   GEMINI_API_KEY (or GOOGLE_API_KEY, as LangChain reads it)
 *   GEMINI_EMBEDDING_MODEL      default gemini-embedding-2
 */
export function embedderFromEnv(env: NodeJS.ProcessEnv = process.env): GeminiEmbedder | null {
  const apiKey = (env.GEMINI_API_KEY || env.GOOGLE_API_KEY)?.trim();
  if (!apiKey) return null;
  return new GeminiEmbedder({
    apiKey,
    model: env.GEMINI_EMBEDDING_MODEL?.trim() || DEFAULT_EMBEDDING_MODEL,
  });
}
