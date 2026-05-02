// QuickMode — inject + screenshot + show toast. No verifier, no sharpener.

import type { Job } from "@tinker/core";
import type { IMessageBus, IScreenshotter } from "@tinker/core";
import type { Mode } from "./Mode.js";

export interface QuickModeDeps {
  bus: IMessageBus;
  screenshotter: IScreenshotter;
}

export class QuickMode implements Mode {
  readonly id = "quick" as const;
  constructor(private readonly _deps: QuickModeDeps) {}

  run(_job: Job): Promise<void> {
    // TODO: bus.sendToTab Inject -> wait 500ms -> screenshotter.captureVisible ->
    // job.step = AwaitingConfirm -> bus.sendToTab ShowConfirmToast.
    return Promise.resolve();
  }
}
