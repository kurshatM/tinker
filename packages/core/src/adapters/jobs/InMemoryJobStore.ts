// InMemoryJobStore — IJobStore backed by a single module-scope variable, with
// write-through persistence to browser.storage.local for service-worker
// restart resilience. Direct port of v1's `src/background/jobs.js`.

import { JobStep } from "../../jobs/steps.js";
import type { Job } from "../../jobs/types.js";
import type { IBrowserAdapter } from "../../ports/IBrowserAdapter.js";
import type { IJobStore } from "../../ports/IJobStore.js";

const DEFAULT_KEY = "activeJob";

const MID_FLIGHT_STEPS = new Set<JobStep>([
  JobStep.Generating,
  JobStep.Injecting,
  JobStep.Screenshotting,
  JobStep.Reviewing,
  JobStep.Correcting,
]);

export interface InMemoryJobStoreDeps {
  browserAdapter: IBrowserAdapter;
  /** Storage key for the persisted active job. */
  storageKey?: string;
}

export class InMemoryJobStore implements IJobStore {
  private active: Job | null = null;
  private readonly key: string;

  constructor(protected readonly _deps: InMemoryJobStoreDeps) {
    this.key = _deps.storageKey ?? DEFAULT_KEY;
  }

  get(): Job | null {
    return this.active;
  }

  set(job: Job): void {
    this.active = job;
  }

  clear(): void {
    this.active = null;
  }

  async persist(): Promise<void> {
    if (!this.active) {
      await this._deps.browserAdapter.storage.local.remove(this.key);
      return;
    }
    // Strip screenshot (large dataURL) — it's regenerated on demand.
    const { screenshot: _screenshot, ...rest } = this.active;
    await this._deps.browserAdapter.storage.local.set({ [this.key]: rest });
  }

  async restore(): Promise<Job | null> {
    const stored = await this._deps.browserAdapter.storage.local.get<Partial<Job>>(this.key);
    const saved = stored[this.key];
    if (!saved || typeof saved !== "object") {
      this.active = null;
      return null;
    }
    if (
      saved.step === JobStep.Done ||
      saved.step === JobStep.Error ||
      saved.step === JobStep.AwaitingPolicyConsent ||
      !saved.step
    ) {
      await this._deps.browserAdapter.storage.local.remove(this.key);
      this.active = null;
      return null;
    }

    // Mid-flight steps cannot resume mid-call (the API call's promise is gone
    // after worker restart). Demote to AwaitingConfirm so the popup shows the
    // confirm toast and the user can decide. Matches v1 jobs.js restoreJobState.
    const normalized: Job = {
      tabId: saved.tabId ?? 0,
      prompt: saved.prompt ?? "",
      scope: saved.scope ?? "page",
      url: saved.url ?? "",
      hostname: saved.hostname ?? "",
      storageKey: saved.storageKey ?? "",
      existingPrompts: saved.existingPrompts ?? [],
      modelOverride: saved.modelOverride ?? "auto",
      modeOverride: saved.modeOverride ?? "verified",
      modId: saved.modId ?? "",
      step: MID_FLIGHT_STEPS.has(saved.step) ? JobStep.AwaitingConfirm : saved.step,
      attempt: saved.attempt ?? 1,
      css: saved.css ?? "",
      js: saved.js ?? "",
      screenshot: null,
      error: saved.error ?? null,
      verificationNotes: saved.verificationNotes ?? null,
      model: saved.model ?? null,
      aborted: false,
      sharpeningCount: saved.sharpeningCount ?? 0,
      reviewerCaseId: saved.reviewerCaseId,
      reviewerMessage: saved.reviewerMessage,
    };
    this.active = normalized;
    return normalized;
  }
}
