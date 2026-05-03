// IEditorPanel — the side editor panel that opens when a user clicks an
// element in Smart Inspect. The panel receives a screenshot of the clicked
// element and emits CssJsEdit objects as the user paints visual changes onto
// it. The panel body (toolbar, color palette, drawing surface, screenshot-to-
// code translation) is supplied by the `packages/vendor/editor-panel/` slot
// from MIT-licensed source; the inspector talks only to this port.

import type { CssJsEdit, ElementHandle } from "../messages/types.js";

export interface IEditorPanel {
  /**
   * Mount the panel and display the screenshot. The handle identifies the
   * live target the panel is editing. `onEdit` is invoked once per emitted
   * CssJsEdit. Calling `open` while the panel is already open replaces its
   * contents.
   */
  open(
    screenshot: Blob,
    target: ElementHandle,
    onEdit: (edit: CssJsEdit) => void,
  ): void;

  /** Tear down the panel, including any DOM nodes and listeners. Idempotent. */
  close(): void;
}
