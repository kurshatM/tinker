// AiInspector — implements IInspector for the natural-language AI flow.
// Owns the feedback loop: model routing -> generate -> mode strategy ->
// confirm/queue. Modes are strategy objects in `./modes/` so adding a
// fourth mode means adding a class, not editing this one (Open/Closed).

import type { Job } from "@tinker/core";
import { JobAbortedError, checkAborted, createJob } from "@tinker/core";
import type {
  IInspector,
  IModelClient,
  IModelRouter,
  IMessageBus,
  IJobStore,
  InspectorActivationContext,
} from "@tinker/core";
import type { Mode } from "./modes/Mode.js";

export interface AiInspectorDeps {
  client: IModelClient;
  router: IModelRouter;
  bus: IMessageBus;
  jobStore: IJobStore;
  /** Resolves the strategy for a given InspectorMode. */
  resolveMode: (mode: "quick" | "verified" | "perfected") => Mode;
  generationPrompt: string;
  /** Hard ceiling for the whole loop — v1 uses 180_000ms. */
  loopTimeoutMs?: number;
}

export class AiInspector implements IInspector {
  readonly id = "ai" as const;
  private active = false;

  constructor(private readonly _deps: AiInspectorDeps) {}

  async activate(_ctx: InspectorActivationContext): Promise<void> {
    // TODO: createJob, jobStore.set, run feedback loop guarded by:
    //   - timeout(loopTimeoutMs)
    //   - try/catch JobAbortedError -> stopKeepalive, return
    // The loop body is:
    //   1. router.pickModel(prompt, override)
    //   2. client.complete(generationPrompt, snapshot+prompt) -> parseGeneration
    //   3. resolveMode(mode).run(job)
    void _ctx;
    void createJob;
    void checkAborted;
    void JobAbortedError;
    void this.active;
  }

  async deactivate(): Promise<void> {
    // TODO: set job.aborted, clear job store, REMOVE_MOD + REMOVE_CONFIRM_TOAST.
  }

  isActive(): boolean {
    return this.active;
  }

  /** Internal loop body — exposed for tests. */
  async _runLoop(_job: Job, _domSnapshot: string): Promise<void> {
    // TODO: as above.
  }
}
