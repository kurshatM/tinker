// ClaudeVerifier — IVerifier that screenshots, sends to Claude, and re-injects
// up to MAX_ATTEMPTS times. Direct port of v1's `background/verification.js`.
//
// Dependencies are *injected* — the verifier never reaches for globals. This
// is the SOLID/DI rework called out in the brief.

import type { Job } from "../../jobs/types.js";
import type { IMessageBus } from "../../ports/IMessageBus.js";
import type { IModelClient } from "../../ports/IModelClient.js";
import type { IScreenshotter } from "../../ports/IScreenshotter.js";
import type { IVerifier } from "../../ports/IVerifier.js";

export interface ClaudeVerifierDeps {
  client: IModelClient;
  screenshotter: IScreenshotter;
  bus: IMessageBus;
  verificationPrompt: string;
  /** Maximum auto-correct passes (default 2 in v1). */
  maxAttempts?: number;
  /** ms to wait after Inject before screenshotting. */
  postInjectDelayMs?: number;
}

export class ClaudeVerifier implements IVerifier {
  constructor(protected readonly _deps: ClaudeVerifierDeps) {}

  injectAndVerify(_job: Job): Promise<void> {
    // TODO: while attempt <= MAX_ATTEMPTS:
    //   inject -> wait -> screenshot -> diagnostics ->
    //   client.complete(verificationPrompt, [image, text]) ->
    //   parseVerification -> Success? break : retry with new css/js.
    return Promise.resolve();
  }
}
