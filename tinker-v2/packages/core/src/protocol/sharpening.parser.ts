// Parses the response of the sharpening system prompt:
//   <ISSUES>
//     <ISSUE severity="moderate|major" selector="…">
//       <FIX>…</FIX>
//       <REASON>…</REASON>
//     </ISSUE>
//     …
//   </ISSUES>
//
// `<ISSUES></ISSUES>` (empty) is a valid response meaning "no issues".

import { extractTag } from "./parser.js";
import { ProtocolTag, SharpeningSeverity } from "./tags.js";
import type { ParseResult, SharpeningIssue, SharpeningPayload } from "./types.js";

const ISSUE_BLOCK_RE =
  /<ISSUE(\s+[^>]*)?>([\s\S]*?)<\/ISSUE>/g;
const ATTR_RE = /(\w+)="([^"]*)"/g;

function parseSeverity(value: string | undefined): SharpeningSeverity | null {
  if (value === SharpeningSeverity.Minor) return SharpeningSeverity.Minor;
  if (value === SharpeningSeverity.Moderate) return SharpeningSeverity.Moderate;
  if (value === SharpeningSeverity.Major) return SharpeningSeverity.Major;
  return null;
}

export function parseSharpening(text: string): ParseResult<SharpeningPayload> {
  const issuesBlock = extractTag(text, ProtocolTag.Issues);
  if (issuesBlock === null || issuesBlock === "") {
    // Missing outer wrapper is treated as "no issues" rather than an error;
    // sharpening is permissive and the prompt allows `<ISSUES></ISSUES>`.
    // We only return an error if the OUTER tag is malformed (e.g. unclosed),
    // which extractTag already rejects by returning "" — same outcome.
    return { issues: [] };
  }

  const issues: SharpeningIssue[] = [];

  ISSUE_BLOCK_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = ISSUE_BLOCK_RE.exec(issuesBlock)) !== null) {
    const attrString = m[1] ?? "";
    const inner = m[2] ?? "";

    const attrs: Record<string, string> = {};
    ATTR_RE.lastIndex = 0;
    let am: RegExpExecArray | null;
    while ((am = ATTR_RE.exec(attrString)) !== null) {
      const key = am[1];
      const value = am[2];
      if (key !== undefined && value !== undefined) attrs[key] = value;
    }

    const severity = parseSeverity(attrs["severity"]);
    const selector = attrs["selector"];
    // Strict mode: distinguishes "tag absent" (null, malformed) from "tag
    // present but empty" ("", legal but odd — keep the issue and let
    // downstream handle the empty fix/reason).
    const fix = extractTag(inner, ProtocolTag.Fix, { strict: true });
    const reason = extractTag(inner, ProtocolTag.Reason, { strict: true });

    if (severity === null || !selector || fix === null || reason === null) {
      // Skip malformed blocks rather than blow up the whole batch — the
      // sharpener filters by severity downstream and an unknown block here
      // would just be dropped anyway. Logging is the caller's responsibility.
      continue;
    }

    issues.push({
      severity,
      selector,
      fix: fix.trim(),
      reason: reason.trim(),
    });
  }

  return { issues };
}
