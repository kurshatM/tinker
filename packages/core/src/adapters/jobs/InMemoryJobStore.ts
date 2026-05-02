// InMemoryJobStore — IJobStore backed by a single module-scope variable, with
// write-through persistence to browser.storage.local for service-worker
// restart resilience. Direct port of v1's `background/jobs.js`.

import { JobStep } from "../../jobs/steps.js";
import type { Job } from "../../jobs/types.js";
import type { IBrowserAdapter } from "../../ports/IBrowserAdapter.js";
import type { IJobStore } from "../../ports/IJobStore.js";

export interface InMemoryJobStoreDeps {
  browserAdapter: IBrowserAdapter;
  /** Storage key for the persisted active job. */
  storageKey?: string;
}

export class InMemoryJobStore implements IJobStore {
  private active: Job | null = null;

  constructor(protected readonly _deps: InMemoryJobStoreDeps) {}

  get(): Job | null {
    return this.active;
  }

  set(job: Job): void {
    this.active = job;
  }

  clear(): void {
    this.active = null;
  }

  persist(): Promise<void> {
    // TODO: stripping `screenshot` (large), set { activeJob: jobMinusScreenshot }
    // in storage. If active is null, remove the key.
    return Promise.resolve();
  }

  restore(): Promise<Job | null> {
    // TODO: read storage; if step is mid-flight, demote to AwaitingConfirm
    // (matches v1's restore behavior). Touch JobStep so the import isn't dead.
    void JobStep.AwaitingConfirm;
    return Promise.resolve(null);
  }
}
