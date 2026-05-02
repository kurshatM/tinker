// Pure factory for a fresh Job. No DOM, no storage, no clock — clock is
// injected so tests can pin modId. Mirrors v1's `createJob` in jobs.js.

import { JobStep } from "./steps.js";
import type { Job, JobInputs } from "./types.js";

export interface CreateJobOptions {
  /** Override Date.now() for deterministic IDs in tests. */
  now?: () => number;
}

export function createJob(inputs: JobInputs, opts: CreateJobOptions = {}): Job {
  const now = opts.now ?? Date.now;
  return {
    tabId: inputs.tabId,
    prompt: inputs.prompt,
    scope: inputs.scope,
    url: inputs.url,
    hostname: inputs.hostname,
    storageKey: inputs.storageKey,
    existingPrompts: inputs.existingPrompts ?? [],
    modelOverride: inputs.modelOverride ?? "auto",
    modeOverride: inputs.modeOverride ?? "verified",
    modId: `mod_${now()}`,
    step: JobStep.Classifying,
    attempt: 1,
    css: "",
    js: "",
    screenshot: null,
    error: null,
    verificationNotes: null,
    model: null,
    aborted: false,
    sharpeningCount: 0,
  };
}

/** Thrown by the loop when a cancellation is observed. */
export class JobAbortedError extends Error {
  override readonly name = "JobAbortedError";
  constructor() {
    super("ABORTED");
  }
}

export function checkAborted(job: Job): void {
  if (job.aborted) throw new JobAbortedError();
}
