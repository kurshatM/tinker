// Single source of truth for the XML tag names used in the Claude protocol.
// Renaming a tag means changing it here and (if needed) in the prompt strings;
// nothing else should hard-code a tag literal.

export const ProtocolTag = {
  Css: "CSS",
  Js: "JS",
  Status: "STATUS",
  Notes: "NOTES",
  Reasoning: "REASONING",
  Issues: "ISSUES",
  Issue: "ISSUE",
  Fix: "FIX",
  Reason: "REASON",
} as const;

export type ProtocolTag = (typeof ProtocolTag)[keyof typeof ProtocolTag];

export const VerificationStatus = {
  Success: "success",
  Fix: "fix",
} as const;

export type VerificationStatus = (typeof VerificationStatus)[keyof typeof VerificationStatus];

export const SharpeningSeverity = {
  Minor: "minor",
  Moderate: "moderate",
  Major: "major",
} as const;

export type SharpeningSeverity = (typeof SharpeningSeverity)[keyof typeof SharpeningSeverity];
