/**
 * @file Metered model access for the Tinker Checker evaluation.
 *
 * @remarks
 * The production adapter (`ModelClientGraderLlm` over `AnthropicDirectClient`)
 * returns only reply text, so token usage is lost. The evaluation must report
 * average tokens per run, so this module calls the Anthropic Messages API
 * directly with the same request shape as production (model, system prompt,
 * one user message, `max_tokens`) and reads `usage` from every reply.
 *
 * No response cache is used: every call is real and billed, which keeps the
 * three runs of each case independent. A process wide spending cap refuses any
 * request past a set number of calls, retries included.
 *
 * @packageDocumentation
 */

import { extractJson } from "../../src/adapters/llm.js";
import type { IGraderLlm, LlmJsonRequest, LlmJsonResult } from "../../src/ports/IGraderLlm.js";

/** Anthropic Messages API endpoint. */
const API_URL = "https://api.anthropic.com/v1/messages";

/**
 * Pauses for the given time. Used for exponential backoff between retries.
 *
 * @param ms - Delay in milliseconds.
 * @returns A promise that resolves after the delay.
 */
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ─── Spending cap ──────────────────────────────────────────────────────────

/** Prefix of the error returned for a request refused by the spending cap. */
export const CAP_REACHED = "not sent: spending cap reached";

/** Requests sent in this process so far, retries included. */
let callsSent = 0;
/** Most requests this process may send. Unlimited until {@link setCallCap} is called. */
let callCap = Number.POSITIVE_INFINITY;

/**
 * Sets the most requests this process may send.
 *
 * @remarks
 * Every attempt counts, including retries, so the cap is a hard ceiling on
 * spend. Once reached, {@link callMessages} returns a failure starting with
 * {@link CAP_REACHED} without contacting the API.
 *
 * @param n - The cap, for example 200.
 */
export function setCallCap(n: number): void {
  callCap = n;
}

/**
 * Decides whether the API refused the account itself rather than one request.
 *
 * @remarks
 * No credit (HTTP 400 "credit balance is too low"), an invalid key (HTTP 401),
 * or missing permission (HTTP 403) fails every call until a person fixes the
 * account, and retrying cannot help. Such a failure says nothing about the
 * system under test, so the run script stops without saving the run, the same
 * way the spending cap does, and the next invocation runs it again.
 *
 * @param error - Error message from a call or a run.
 * @returns `true` for account level refusals; `false` for everything else,
 * including outages and bad model output.
 */
export function isAccountError(error: string): boolean {
  return /\bHTTP 40[13]\b|credit balance is too low/i.test(error);
}

/**
 * Decides whether a failure was caused by an outage rather than by the system
 * under test.
 *
 * @remarks
 * The assignment allows rerunning a failed run only when an outage caused it.
 * This is the single definition of "outage" behind the run script's
 * `--retry-outages` option. A spending cap refusal is not an outage.
 *
 * @param error - Error message from a call or a run.
 * @returns `true` for rate limits (HTTP 429), server errors (HTTP 5xx), and
 * network failures; `false` for everything else, including bad model output.
 */
export function isOutage(error: string): boolean {
  return /rate limited|temporarily unavailable|network error|HTTP 429|HTTP 5\d\d/i.test(error);
}

/**
 * Connection and retry settings for a Messages API call.
 *
 * @remarks
 * Shared by the baseline and the checker so both call the model with identical
 * settings. Only `apiKey` and `model` are required.
 */
export interface MessagesCallOptions {
  /** Anthropic API key. Read from the environment; never logged or saved. */
  apiKey: string;
  /** Model id. Must be the same for both systems. */
  model: string;
  /** Default reply token cap. Defaults to 16,000, matching production. */
  maxTokens?: number;
  /** Per attempt timeout in milliseconds. Defaults to 180,000. */
  timeoutMs?: number;
  /** Attempts for rate limits, 5xx, and network errors (default 4). */
  attempts?: number;
}

/**
 * Outcome of one Messages API call.
 *
 * @remarks
 * Token counts are included on failure as well as success, because a reply
 * that arrives but cannot be used (for example, cut off at the token cap) is
 * still billed.
 */
export type CallResult =
  | { ok: true; text: string; inputTokens: number; outputTokens: number }
  | { ok: false; error: string; inputTokens: number; outputTokens: number };

/**
 * The parts of the Messages API response body this module reads. Every field
 * is optional so a missing field falls back to a default instead of crashing.
 *
 * @internal
 */
interface MessagesResponse {
  content?: Array<{ type: string; text?: string }>;
  stop_reason?: string;
  usage?: {
    input_tokens?: number;
    output_tokens?: number;
    cache_creation_input_tokens?: number;
    cache_read_input_tokens?: number;
  };
  error?: { message?: string };
}

/**
 * Sends one request to the Messages API, retrying outages, and returns the
 * reply text with its token usage.
 *
 * @remarks
 * Every attempt first checks the spending cap; a refused attempt returns a
 * failure without contacting the API. Rate limits, server errors, and network
 * failures are retried with exponential backoff (2 s, 4 s, 8 s). Other errors,
 * such as a bad key or no credit, return immediately because retrying cannot
 * fix them. Only text blocks are kept from the reply, and input tokens include
 * any prompt cache reads and writes. A reply cut off at the token cap counts
 * as a failure.
 *
 * @param opts - Connection and retry settings.
 * @param system - System prompt.
 * @param user - Content of the single user message.
 * @param maxTokens - Reply token cap for this call; overrides `opts.maxTokens`.
 * @returns The reply text and usage, or an error and any billed usage. Never
 * throws.
 */
export async function callMessages(
  opts: MessagesCallOptions,
  system: string,
  user: string,
  maxTokens?: number,
): Promise<CallResult> {
  const attempts = opts.attempts ?? 4;
  let lastError = "no attempt made";
  for (let i = 0; i < attempts; i++) {
    if (callsSent >= callCap) {
      return {
        ok: false,
        error: `${CAP_REACHED} (${callCap} calls)`,
        inputTokens: 0,
        outputTokens: 0,
      };
    }
    callsSent++;
    const last = i === attempts - 1;
    let res: Response;
    try {
      res = await fetch(API_URL, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-api-key": opts.apiKey,
          "anthropic-version": "2023-06-01",
        },
        body: JSON.stringify({
          model: opts.model,
          max_tokens: maxTokens ?? opts.maxTokens ?? 16_000,
          system,
          messages: [{ role: "user", content: user }],
        }),
        signal: AbortSignal.timeout(opts.timeoutMs ?? 180_000),
      });
    } catch (err) {
      lastError = `network error: ${(err as Error).message}`;
      if (!last) await sleep(2_000 * 2 ** i);
      continue;
    }
    if (res.status === 429 || res.status >= 500) {
      lastError = `HTTP ${res.status} (rate limited or temporarily unavailable)`;
      await res.text().catch(() => "");
      if (!last) await sleep(2_000 * 2 ** i);
      continue;
    }
    const body = (await res.json().catch(() => null)) as MessagesResponse | null;
    if (!res.ok || !body) {
      return {
        ok: false,
        error: `HTTP ${res.status}: ${body?.error?.message ?? "unreadable response"}`,
        inputTokens: 0,
        outputTokens: 0,
      };
    }
    const u = body.usage ?? {};
    const inputTokens =
      (u.input_tokens ?? 0) +
      (u.cache_creation_input_tokens ?? 0) +
      (u.cache_read_input_tokens ?? 0);
    const outputTokens = u.output_tokens ?? 0;
    const text = (body.content ?? [])
      .filter((b) => b.type === "text")
      .map((b) => b.text ?? "")
      .join("");
    if (body.stop_reason === "max_tokens") {
      return { ok: false, error: "reply was cut off at max_tokens", inputTokens, outputTokens };
    }
    return { ok: true, text, inputTokens, outputTokens };
  }
  return { ok: false, error: lastError, inputTokens: 0, outputTokens: 0 };
}

/**
 * A metered model client the checker uses during the evaluation in place of
 * the production client.
 *
 * @remarks
 * Implements {@link IGraderLlm}, so the checker pipeline runs unchanged; only
 * token counting is added. Create one instance per run: its counters total
 * every model call the pipeline makes in that run (Code Auditor and Page
 * Inspector). Replies are parsed and validated exactly as in production, and
 * any unusable reply is returned as a failure, which the pipeline treats as
 * unverified and never as a pass.
 */
export class MeteredGraderLlm implements IGraderLlm {
  /** Model id sent with every call. */
  readonly model: string;
  /** Input tokens billed across this run's calls. */
  inputTokens = 0;
  /** Output tokens billed across this run's calls. */
  outputTokens = 0;
  /** Number of model calls made in this run. */
  calls = 0;
  /** Errors from calls that failed or returned unusable output. */
  readonly failures: string[] = [];

  /**
   * @param opts - Connection and retry settings shared by every call in the run.
   */
  constructor(private readonly opts: MessagesCallOptions) {
    this.model = opts.model;
  }

  /**
   * Sends one agent's request and returns its validated JSON.
   *
   * @remarks
   * Tokens are counted before any check, so failed calls are included. The
   * reply must pass three checks: the call succeeded, the reply contains JSON,
   * and the JSON matches the agent's schema. A failure at any step is recorded
   * in {@link MeteredGraderLlm.failures} and returned.
   *
   * @typeParam T - Shape of the JSON the agent expects, defined by `req.schema`.
   * @param req - The agent's prompts, schema, and optional token cap.
   * @returns `{ ok: true, value }` with validated JSON, or `{ ok: false, error }`.
   * Never throws.
   */
  async completeJson<T>(req: LlmJsonRequest<T>): Promise<LlmJsonResult<T>> {
    const started = Date.now();
    const r = await callMessages(this.opts, req.system, req.user, req.maxTokens);
    this.calls++;
    this.inputTokens += r.inputTokens;
    this.outputTokens += r.outputTokens;
    if (!r.ok) {
      this.failures.push(r.error);
      return { ok: false, error: r.error, durationMs: Date.now() - started };
    }
    let json: unknown;
    try {
      json = extractJson(r.text);
    } catch (err) {
      const error = (err as Error).message;
      this.failures.push(error);
      return { ok: false, error, raw: r.text, durationMs: Date.now() - started };
    }
    const parsed = req.schema.safeParse(json);
    if (!parsed.success) {
      const error = `model output failed schema validation: ${parsed.error.issues
        .slice(0, 3)
        .map((i) => `${i.path.join(".")}: ${i.message}`)
        .join("; ")}`;
      this.failures.push(error);
      return { ok: false, error, raw: r.text, durationMs: Date.now() - started };
    }
    return { ok: true, value: parsed.data, raw: r.text, durationMs: Date.now() - started };
  }
}
