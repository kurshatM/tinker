// VerifiedMode — runs the verifier feedback loop, then shows the toast.

import type { Job } from "@tinker/core";
import type { IMessageBus, IVerifier } from "@tinker/core";
import type { Mode } from "./Mode.js";

export interface VerifiedModeDeps {
  bus: IMessageBus;
  verifier: IVerifier;
}

export class VerifiedMode implements Mode {
  readonly id = "verified" as const;
  constructor(private readonly _deps: VerifiedModeDeps) {}

  run(_job: Job): Promise<void> {
    // TODO: deps.verifier.injectAndVerify(job).
    return Promise.resolve();
  }
}
