// Parses the response of the verification system prompt:
//   <STATUS>success</STATUS><NOTES>…</NOTES>
// or
//   <STATUS>fix</STATUS><CSS>…</CSS><JS>…</JS><REASONING>…</REASONING>

import { extractTag } from "./parser.js";
import { ProtocolTag, VerificationStatus } from "./tags.js";
import type { ParseResult, VerificationResult } from "./types.js";

export function parseVerification(text: string): ParseResult<VerificationResult> {
  const status = (extractTag(text, ProtocolTag.Status) ?? "").trim().toLowerCase();

  if (status === VerificationStatus.Success) {
    return {
      status: VerificationStatus.Success,
      notes: extractTag(text, ProtocolTag.Notes) ?? "",
    };
  }

  if (status === VerificationStatus.Fix) {
    return {
      status: VerificationStatus.Fix,
      css: extractTag(text, ProtocolTag.Css) ?? "",
      js: extractTag(text, ProtocolTag.Js) ?? "",
      reasoning: extractTag(text, ProtocolTag.Reasoning) ?? "",
    };
  }

  return { kind: "parse-error", reason: "unknown-status", raw: text };
}
