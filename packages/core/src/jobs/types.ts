// Job state held by the background. The full Job is internal; the popup only
// ever sees JobStatusSnapshot via GetJobStatus.

import type { ModelId } from "../models/ids.js";
import type { InspectorMode, ModelOverride } from "../models/types.js";
import type { JobStep } from "./steps.js";

export interface JobInputs {
  tabId: number;
  prompt: string;
  scope: "page" | "domain";
  url: string;
  hostname: string;
  storageKey: string;
  existingPrompts: string[];
  modelOverride: ModelOverride;
  modeOverride: InspectorMode;
}

export interface PolicyConsentRequest {
  codeHash: string;
  pageOrigin: string;
  destinations: string[];
  request: string;
}

export interface Job extends JobInputs {
  modId: string;
  step: JobStep;
  attempt: number;
  css: string;
  js: string;
  /** Captured PNG dataURL — large; intentionally NOT persisted. */
  screenshot: string | null;
  error: string | null;
  verificationNotes: string | null;
  model: ModelId | null;
  aborted: boolean;
  sharpeningCount: number;
  policyConsentRequest?: PolicyConsentRequest | undefined;
  reviewerCaseId?: string | undefined;
  reviewerMessage?: string | undefined;
}

/** Slim, popup-facing view. Everything else stays in the background. */
export interface JobStatusSnapshot {
  active: boolean;
  step?: JobStep;
  attempt?: number;
  modId?: string;
  screenshot?: string | null;
  error?: string | null;
  prompt?: string;
  model?: ModelId | null;
  scope?: "page" | "domain";
  sharpeningCount?: number;
  policyConsentRequest?: PolicyConsentRequest;
  reviewerCaseId?: string;
  reviewerMessage?: string;
}
