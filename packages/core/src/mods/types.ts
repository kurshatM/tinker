// Persisted modification record. Stored in browser.storage.local under one of
// two scope-keyed lists ("mods::<hostname>" or "mods::<full-url>"), and (in
// the future) mirrored to the backend for cross-device sync via RemoteModStore.

export type ModScope = "page" | "domain";

export interface ModRecord {
  id: string;
  prompt: string;
  css: string;
  js: string;
  enabled: boolean;
  scope: ModScope;
  createdAt: number;
  /** PNG dataURL of the after-state. Populated only by the AI inspector path. */
  screenshot?: string | null;
  /** Last verifier notes. Populated only by Verified/Perfected mode. */
  verificationNotes?: string | null;
  /** Number of correction attempts that ran during creation. */
  attempts?: number;
}
