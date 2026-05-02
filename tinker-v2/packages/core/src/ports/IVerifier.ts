// IVerifier — runs the screenshot-feedback loop used by Verified mode and (as
// a precursor) Perfected mode.
// v1's `verification.js` is the reference implementation. The strategy
// pattern in `inspectors/ai/modes/` calls into this.

import type { Job } from "../jobs/types.js";

export interface IVerifier {
  /** Inject → screenshot → ask Claude → if "fix", re-inject. Mutates the job in place. */
  injectAndVerify(job: Job): Promise<void>;
}
