// VerifiedMode — runs the verifier feedback loop, then shows the toast.
// The verifier itself sends the ShowConfirmToast at its terminal; this mode
// is just a thin pass-through. Kept as a class so the strategy seam is
// uniform with QuickMode and PerfectedMode.

import type { IMessageBus, IVerifier, Job } from "@tinker/core";
import type { Mode } from "./Mode.js";

export interface VerifiedModeDeps {
  bus: IMessageBus;
  verifier: IVerifier;
}

export class VerifiedMode implements Mode {
  readonly id = "verified" as const;
  constructor(private readonly _deps: VerifiedModeDeps) {}

  async run(job: Job): Promise<void> {
    await this._deps.verifier.injectAndVerify(job);
  }
}
