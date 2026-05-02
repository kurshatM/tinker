// IJobStore — single active-job slot held by the background.
// v1 only ever has one in-flight job at a time (queue is separate). Kept as
// an interface so persistence backend (memory vs. browser.storage) can swap.

import type { Job } from "../jobs/types.js";

export interface IJobStore {
  get(): Job | null;
  set(job: Job): void;
  clear(): void;
  persist(): Promise<void>;
  restore(): Promise<Job | null>;
}
