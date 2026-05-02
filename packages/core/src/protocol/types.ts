// Structured payloads produced by the protocol parsers.
// These are the shapes the rest of the app consumes — never the raw text.

import type { SharpeningSeverity, VerificationStatus } from "./tags.js";

/** Output of <CSS>…</CSS><JS>…</JS> from the generation system prompt. */
export interface GenerationPayload {
  css: string;
  js: string;
}

/** A "success" verdict from the verification system prompt. */
export interface VerificationSuccess {
  status: typeof VerificationStatus.Success;
  notes: string;
}

/** A "fix" verdict — the model rewrote the code; payload is the new code. */
export interface VerificationFix {
  status: typeof VerificationStatus.Fix;
  css: string;
  js: string;
  reasoning: string;
}

export type VerificationResult = VerificationSuccess | VerificationFix;

/** A single issue inside <ISSUES>…</ISSUES> from the sharpening system prompt. */
export interface SharpeningIssue {
  severity: SharpeningSeverity;
  selector: string;
  fix: string;
  reason: string;
}

export interface SharpeningPayload {
  issues: SharpeningIssue[];
}

/**
 * A parser failure mode. Returned instead of throwing so callers can decide
 * whether to fall back, retry with feedback, or surface to the user.
 */
export interface ProtocolParseError {
  kind: "parse-error";
  reason:
    | "missing-tag"
    | "empty-payload"
    | "unknown-status"
    | "malformed-issue"
    | "unexpected-content";
  raw: string;
}

export type ParseResult<T> = T | ProtocolParseError;
