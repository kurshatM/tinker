// ISharpener — the element-level QA pass run by Perfected mode after the
// verifier finishes. Ports v1's `sharpening.js` behind an interface.

import type { Job } from "../jobs/types.js";

export interface ISharpener {
  /** Crop changed elements, batch them, ask Claude for moderate/major fixes, append to job.css. */
  run(job: Job): Promise<void>;
}
