// Pure factory for a fresh Job. No DOM, no storage, no clock — clock is
// injected so tests can pin modId. Mirrors v1's `createJob` in jobs.js.

import { JobStep } from "./steps.js";
import type { Job, JobInputs } from "./types.js";

export interface CreateJobOptions {
  /** Override Date.now() for deterministic IDs in tests. */
  now?: () => number;
}

export function createJob(_inputs: JobInputs, _opts: CreateJobOptions = {}): Job {
  // TODO: build a Job with `modId: "mod_" + now()`, step=Classifying, attempt=1,
  // empty css/js/screenshot/error/verificationNotes, model=null, aborted=false.
  return {
    tabId: 0,
    prompt: "",
    scope: "page",
    url: "",
    hostname: "",
    storageKey: "",
    existingPrompts: [],
    modelOverride: "auto",
    modeOverride: "verified",
    modId: "",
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

export function checkAborted(_job: Job): void {
  // TODO: if (job.aborted) throw new JobAbortedError();
}
