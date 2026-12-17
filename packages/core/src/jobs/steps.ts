// Job lifecycle steps — direct port of v1's Steps constants.
// The popup polls GetJobStatus and renders different UI per step, so renames
// here propagate to popup logic. Treat as a public protocol.

export const JobStep = {
  Classifying: "classifying",
  Generating: "generating",
  Injecting: "injecting",
  Screenshotting: "screenshotting",
  Reviewing: "reviewing",
  Correcting: "correcting",
  Sharpening: "sharpening",
  SharpeningDone: "sharpening_done",
  AwaitingPolicyConsent: "awaiting_policy_consent",
  AwaitingConfirm: "awaiting_confirm",
  AwaitingReviewer: "awaiting_reviewer",
  Done: "done",
  Error: "error",
} as const;

export type JobStep = (typeof JobStep)[keyof typeof JobStep];
