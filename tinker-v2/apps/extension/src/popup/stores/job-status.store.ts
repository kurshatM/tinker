// Reactive store wrapping the GetJobStatus poll.
// Polls every 500ms (matching v1) while the popup is open. Auto-stops on
// terminal steps (done | error | inactive).

import type { IMessageBus, JobStatusSnapshot } from "@tinker/core";

export interface JobStatusStore {
  /** Svelte $state holder. Read in templates with `$store.value`. */
  readonly value: JobStatusSnapshot;
  start(): void;
  stop(): void;
}

export function createJobStatusStore(_bus: IMessageBus): JobStatusStore {
  // TODO: $state-backed snapshot, setInterval(500) -> sendToBackground GetJobStatus.
  throw new Error("createJobStatusStore stub");
}
