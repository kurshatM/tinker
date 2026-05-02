// Mode — strategy interface for the post-generation phase.
// Quick:     inject + screenshot + show toast (no verification call).
// Verified:  inject + screenshot + verifier loop + show toast.
// Perfected: Verified + sharpener pass + show toast.

import type { Job } from "@tinker/core";

export interface Mode {
  /** The InspectorMode value this strategy handles. */
  readonly id: "quick" | "verified" | "perfected";
  run(job: Job): Promise<void>;
}
