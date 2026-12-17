// PerfectedMode — VerifiedMode followed by the element-level sharpening pass.
// Mirrors v1's runFeedbackLoop "perfected" branch in src/background/main.js
// (lines 175–182): verifier finishes, REMOVE_CONFIRM_TOAST, sharpener runs,
// then SHOW_CONFIRM_TOAST replaces the toast over the freshly-sharpened state.

import { ContentActions, JobStep, checkAborted } from "@tinker/core";
import type { IMessageBus, ISharpener, IVerifier, Job } from "@tinker/core";
import type { Mode } from "./Mode.js";

export interface PerfectedModeDeps {
  bus: IMessageBus;
  verifier: IVerifier;
  sharpener: ISharpener;
  deferConfirm?: boolean;
  onPersist?: (job: Job) => void | Promise<void>;
}

export class PerfectedMode implements Mode {
  readonly id = "perfected" as const;
  constructor(private readonly _deps: PerfectedModeDeps) {}

  async run(job: Job): Promise<void> {
    await this._deps.verifier.injectAndVerify(job);
    checkAborted(job);

    // Replace verifier's confirm toast with the sharpening status, run
    // sharpener, then re-show confirm with the new screenshot.
    await this._deps.bus.sendToTab(job.tabId, {
      action: ContentActions.RemoveConfirmToast,
    });
    await this._deps.sharpener.run(job);

    job.step = JobStep.AwaitingConfirm;
    await this._deps.onPersist?.(job);
    if (!this._deps.deferConfirm) {
      await this._deps.bus.sendToTab(job.tabId, {
        action: ContentActions.ShowConfirmToast,
        modId: job.modId,
      });
    }
  }
}
