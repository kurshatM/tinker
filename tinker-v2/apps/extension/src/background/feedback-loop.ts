// Glue between the AiInspector loop and the queue. Runs the inspector for
// the current job, then drains the queue. Direct port of v1's
// `runFeedbackLoop` + `processNextInQueue` interplay, but DI-friendly.

import type { IInspector, IJobQueue, IJobStore } from "@tinker/core";

export interface FeedbackLoopDeps {
  inspector: IInspector;
  jobStore: IJobStore;
  queue: IJobQueue;
}

export function createFeedbackLoopRunner(_deps: FeedbackLoopDeps) {
  return {
    async runForCurrent(): Promise<void> {
      // TODO: deps.inspector.activate(<derived ctx>); on resolution, drain queue.
    },
    async drainQueue(): Promise<void> {
      // TODO: while queue.shift() && !jobStore.get(): start a new job.
    },
  };
}
