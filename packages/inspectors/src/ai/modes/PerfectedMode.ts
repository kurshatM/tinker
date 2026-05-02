// PerfectedMode — VerifiedMode followed by the element-level sharpening pass.

import type { Job } from "@tinker/core";
import type { IMessageBus, ISharpener, IVerifier } from "@tinker/core";
import type { Mode } from "./Mode.js";

export interface PerfectedModeDeps {
  bus: IMessageBus;
  verifier: IVerifier;
  sharpener: ISharpener;
}

export class PerfectedMode implements Mode {
  readonly id = "perfected" as const;
  constructor(private readonly _deps: PerfectedModeDeps) {}

  run(_job: Job): Promise<void> {
    // TODO: verifier.injectAndVerify(job) -> bus REMOVE_CONFIRM_TOAST ->
    // sharpener.run(job) -> bus SHOW_CONFIRM_TOAST.
    return Promise.resolve();
  }
}
