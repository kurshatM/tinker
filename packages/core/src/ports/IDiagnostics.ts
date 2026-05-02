// IDiagnostics — gathers runtime info the verifier feeds into the verification
// prompt: broken images, JS errors, injection counts, body height, etc.

import type { DiagnosticsSnapshot, ModifiedElement } from "../messages/types.js";

export interface IDiagnostics {
  gather(): DiagnosticsSnapshot;
  /** Pulls the elements matched by selectors in the injected CSS. */
  getModifiedElements(css: string): ModifiedElement[];
}
