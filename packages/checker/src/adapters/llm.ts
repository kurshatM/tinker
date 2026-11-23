// IGraderLlm adapters.
//
// ModelClientGraderLlm wraps @tinker/core's IModelClient (in production,
// AnthropicDirectClient). That client sends only model/system/messages/
// max_tokens, so JSON output is requested in the prompt and validated here
// with zod. An empty reply (the client returns "" on a refusal), malformed
// JSON, or a schema mismatch is a failure, which agents treat as "unverified"
// — never as a pass.

import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { IModelClient } from "@tinker/core";
import type { ModelId } from "@tinker/core/models";
import type { IGraderLlm, LlmJsonRequest, LlmJsonResult } from "../ports/IGraderLlm.js";

/** Default grading model. Override with CHECKER_MODEL. */
export const DEFAULT_CHECKER_MODEL = "claude-opus-5-5";

export function extractJson(text: string): unknown {
  const trimmed = text.trim();
  if (!trimmed) throw new Error("empty model response (possible refusal)");
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed);
  const candidate = fenced ? (fenced[1] as string) : trimmed;
  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("no JSON object in model response");
  return JSON.parse(candidate.slice(start, end + 1));
}

export interface ModelClientGraderLlmOptions {
  client: IModelClient;
  model?: string;
  timeoutMs?: number;
  defaultMaxTokens?: number;
}

export class ModelClientGraderLlm implements IGraderLlm {
  readonly model: string;
  private readonly timeoutMs: number;
  private readonly defaultMaxTokens: number;

  constructor(private readonly opts: ModelClientGraderLlmOptions) {
    this.model = opts.model ?? DEFAULT_CHECKER_MODEL;
    this.timeoutMs = opts.timeoutMs ?? 180_000;
    this.defaultMaxTokens = opts.defaultMaxTokens ?? 16_000;
  }

  async completeJson<T>(req: LlmJsonRequest<T>): Promise<LlmJsonResult<T>> {
    const started = Date.now();
    let raw = "";
    try {
      raw = await this.opts.client.complete({
        // IModelClient's ModelId union predates the checker's model; the
        // client forwards the string unchanged, so widen it here rather than
        // editing @tinker/core.
        model: this.model as ModelId,
        system: req.system,
        content: req.user,
        maxTokens: req.maxTokens ?? this.defaultMaxTokens,
        timeoutMs: this.timeoutMs,
      });
    } catch (err) {
      return { ok: false, error: (err as Error).message, durationMs: Date.now() - started };
    }
    return parseWith(req, raw, started);
  }
}

function parseWith<T>(req: LlmJsonRequest<T>, raw: string, started: number): LlmJsonResult<T> {
  let json: unknown;
  try {
    json = extractJson(raw);
  } catch (err) {
    return { ok: false, error: (err as Error).message, raw, durationMs: Date.now() - started };
  }
  const parsed = req.schema.safeParse(json);
  if (!parsed.success) {
    return {
      ok: false,
      error: `model output failed schema validation: ${parsed.error.issues
        .slice(0, 3)
        .map((i) => `${i.path.join(".")}: ${i.message}`)
        .join("; ")}`,
      raw,
      durationMs: Date.now() - started,
    };
  }
  return { ok: true, value: parsed.data, raw, durationMs: Date.now() - started };
}

/** Used when no API key is configured: every LLM step fails closed. */
export class UnavailableGraderLlm implements IGraderLlm {
  readonly model = null;
  constructor(private readonly reason: string) {}
  async completeJson<T>(_req: LlmJsonRequest<T>): Promise<LlmJsonResult<T>> {
    return { ok: false, error: this.reason, durationMs: 0 };
  }
}

/**
 * Disk cache keyed by (model, system, user). Used by the corpus runner so a
 * re-run after deterministic fixes doesn't pay for identical model calls.
 * Only successful, schema-valid responses are cached.
 */
export class CachingGraderLlm implements IGraderLlm {
  readonly model: string | null;
  hits = 0;
  misses = 0;

  constructor(
    private readonly inner: IGraderLlm,
    private readonly dir: string,
  ) {
    this.model = inner.model;
    mkdirSync(dir, { recursive: true });
  }

  async completeJson<T>(req: LlmJsonRequest<T>): Promise<LlmJsonResult<T>> {
    const key = createHash("sha256")
      .update(`${this.model}\n${req.system}\n${req.user}`)
      .digest("hex");
    const file = join(this.dir, `${key}.txt`);
    try {
      const raw = readFileSync(file, "utf8");
      const result = parseWith(req, raw, Date.now());
      if (result.ok) {
        this.hits++;
        return result;
      }
    } catch {
      // cache miss
    }
    this.misses++;
    const result = await this.inner.completeJson(req);
    if (result.ok) writeFileSync(file, result.raw);
    return result;
  }
}

type FakeResponder = (req: LlmJsonRequest<unknown>) => unknown | Promise<unknown>;

/**
 * Test double. `responder` returns the JSON the "model" would produce for a
 * request (it can switch on req.agent), or throws to simulate a failure.
 */
export class FakeGraderLlm implements IGraderLlm {
  readonly model = "fake-model";
  readonly calls: Array<LlmJsonRequest<unknown>> = [];

  constructor(private readonly responder: FakeResponder) {}

  async completeJson<T>(req: LlmJsonRequest<T>): Promise<LlmJsonResult<T>> {
    this.calls.push(req as LlmJsonRequest<unknown>);
    let raw: string;
    try {
      const value = await this.responder(req as LlmJsonRequest<unknown>);
      raw = typeof value === "string" ? value : JSON.stringify(value);
    } catch (err) {
      return { ok: false, error: (err as Error).message, durationMs: 0 };
    }
    return parseWith(req, raw, Date.now());
  }
}

/**
 * Retries transient failures (rate limits, 5xx, timeouts, network) with
 * backoff. AnthropicDirectClient has no retries of its own, and a transient
 * 429 must not turn a rule into "unverified". Schema/JSON failures and
 * refusals are not retried.
 */
export class RetryingGraderLlm implements IGraderLlm {
  readonly model: string | null;

  constructor(
    private readonly inner: IGraderLlm,
    private readonly attempts = 4,
    private readonly baseDelayMs = 2_000,
    private readonly sleep: (ms: number) => Promise<void> = (ms) =>
      new Promise((r) => setTimeout(r, ms)),
  ) {
    this.model = inner.model;
  }

  async completeJson<T>(req: LlmJsonRequest<T>): Promise<LlmJsonResult<T>> {
    let last: LlmJsonResult<T> | null = null;
    for (let i = 0; i < this.attempts; i++) {
      const result = await this.inner.completeJson(req);
      if (result.ok) return result;
      last = result;
      const transient =
        !result.error.startsWith(NOT_SENT) &&
        /rate limited|temporarily unavailable|TIMEOUT|fetch failed|ECONNRESET|socket|network/i.test(
          result.error,
        );
      if (!transient || i === this.attempts - 1) break;
      await this.sleep(this.baseDelayMs * 2 ** i);
    }
    return last as LlmJsonResult<T>;
  }
}

/** Prefix of the error a SpendGuardGraderLlm returns for a call it didn't send. */
export const NOT_SENT = "not sent:";

/** How a failed attempt bears on spend. AnthropicDirectClient's messages are the input. */
export function classifyFailure(
  result: Extract<LlmJsonResult<unknown>, { ok: false }>,
): "rejected_transient" | "rejected_account" | "billed_unusable" | "maybe_billed" {
  // A reply arrived but couldn't be used: empty/refused, not JSON, wrong schema.
  if (result.raw !== undefined) return "billed_unusable";
  const e = result.error;
  // stop_reason max_tokens: the full output budget was billed, the client threw it away.
  if (/too long and got cut off/i.test(e)) return "billed_unusable";
  // The request may have run to completion server-side before the client gave up.
  if (/TIMEOUT|fetch failed|ECONNRESET|socket|network/i.test(e)) return "maybe_billed";
  // 429 / 5xx: refused before any work, not billed, worth retrying.
  if (/rate limited|temporarily unavailable/i.test(e)) return "rejected_transient";
  // 401, other 4xx ("Something went wrong": no credit, no model access, bad
  // request), missing key: not billed, and every later call would fail the same way.
  return "rejected_account";
}

export interface SpendGuardOptions {
  /** Hard cap on attempts that may be billed, retries included. */
  maxCalls: number;
  /** Stop after this many billed-but-unusable replies in a row (default 3). */
  maxBadOutputsInARow?: number;
}

/**
 * Keeps a corpus run from paying for calls that can't help. It sits under
 * RetryingGraderLlm, so it sees every attempt, and once it stops, every later
 * call comes back "not sent" without touching the API:
 * - a hard cap on attempts that may be billed (`maxCalls`);
 * - stop on the first account-level rejection (no credit, bad key, no model
 *   access): those aren't billed, but every later call would fail the same way;
 * - stop after `maxBadOutputsInARow` billed replies in a row that couldn't be
 *   used (cut off at max_tokens, refused, malformed), which points at a prompt
 *   problem that would otherwise be paid for on every case.
 * Rate limits and 5xx aren't billed and don't count.
 */
export class SpendGuardGraderLlm implements IGraderLlm {
  readonly model: string | null;
  /** Attempts that may have been billed: usable replies, unusable replies, timeouts. */
  billed = 0;
  usable = 0;
  unusable = 0;
  /** Attempts the API refused (429/5xx/4xx): not billed. */
  rejected = 0;
  stopReason: string | null = null;
  /** The agent whose call tripped an account-level stop, for the diagnosis. */
  stoppedBy: { agent: string; error: string } | null = null;
  private inFlight = 0;
  private badInARow = 0;
  private readonly maxBadInARow: number;

  constructor(
    private readonly inner: IGraderLlm,
    private readonly opts: SpendGuardOptions,
  ) {
    this.model = inner.model;
    this.maxBadInARow = opts.maxBadOutputsInARow ?? 3;
  }

  get stopped(): boolean {
    return this.stopReason !== null;
  }

  async completeJson<T>(req: LlmJsonRequest<T>): Promise<LlmJsonResult<T>> {
    if (!this.stopReason && this.billed + this.inFlight >= this.opts.maxCalls) {
      this.stopReason = `reached the cap of ${this.opts.maxCalls} call(s) (--max-calls)`;
    }
    if (this.stopReason) {
      return { ok: false, error: `${NOT_SENT} run stopped, ${this.stopReason}`, durationMs: 0 };
    }
    this.inFlight++;
    let result: LlmJsonResult<T>;
    try {
      result = await this.inner.completeJson(req);
    } finally {
      this.inFlight--;
    }
    if (result.ok) {
      this.billed++;
      this.usable++;
      this.badInARow = 0;
      return result;
    }
    switch (classifyFailure(result)) {
      case "billed_unusable":
        this.billed++;
        this.unusable++;
        this.badInARow++;
        if (this.badInARow >= this.maxBadInARow && !this.stopReason) {
          this.stopReason = `${this.badInARow} paid replies in a row could not be used (last: ${result.error})`;
        }
        break;
      case "maybe_billed":
        this.billed++;
        break;
      case "rejected_transient":
        this.rejected++;
        break;
      case "rejected_account":
        this.rejected++;
        if (!this.stopReason) {
          this.stopReason = `the API rejected a call (${result.error})`;
          this.stoppedBy = { agent: req.agent, error: result.error };
        }
        break;
    }
    return result;
  }
}
