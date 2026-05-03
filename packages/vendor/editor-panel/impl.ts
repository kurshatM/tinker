// VENDOR SLOT: editor-panel
// ──────────────────────────────────────────────────────────────────────────
// MIT Licensed code should be implemented here.
// Side editor panel: screenshot canvas + toolbar (brush, eraser, fill, line,
// crop) + 16-color palette + screenshot-to-code translation. Source: an
// MIT-licensed "screenshot to code" GitHub repo (partner integration).
//
// createEditorPanel(host): mounts the full panel and emits CssJsEdit objects
//   via the onEdit callback. Replace this throwing stub with the vendored
//   implementation; keep the upstream copyright header at the top of the
//   pasted block.
//
// createEditorPanelPlaceholder(host): minimal in-tree fallback that displays
//   the screenshot only — no tools, no edit emission. Used by wireContent
//   today so the inspector is end-to-end demoable before the vendored code
//   lands. Keep this even after vendoring, in case the partner code fails to
//   load.
// ──────────────────────────────────────────────────────────────────────────

import type { CssJsEdit, ElementHandle, IEditorPanel } from "@tinker/core";

const PANEL_ATTR = "data-tinker-editor-panel";

const ROOT_STYLE = [
  "position: fixed",
  "right: 0",
  "top: 0",
  "height: 100vh",
  "width: 50vw",
  "background: #ECECEC",
  "pointer-events: auto",
  "box-sizing: border-box",
  "padding: 24px",
  "display: flex",
  "align-items: flex-start",
  "justify-content: center",
  "overflow: auto",
  "z-index: 1",
].join(";");

const IMAGE_STYLE = [
  "max-width: 100%",
  "max-height: 100%",
  "border: 1px solid #1a1a1a",
  "background: #fff",
  "object-fit: contain",
].join(";");

/**
 * The vendored implementation goes here. Throws until the partner pastes in
 * the MIT screenshot-to-code source. `wireContent` should call
 * `createEditorPanelPlaceholder` until the row in `LICENSES.md` flips to ✅.
 */
export function createEditorPanel(_host: HTMLElement | ShadowRoot): IEditorPanel {
  throw new Error(
    "editor-panel vendor slot is empty — see packages/vendor/editor-panel/README.md",
  );
}

/**
 * Minimal placeholder. Mounts a panel showing only the screenshot, no
 * toolbar or palette. Never invokes `onEdit`. Lets the rest of Smart Inspect
 * be exercised end-to-end (activate → hover → click → screenshot displayed →
 * close) before the MIT panel is integrated.
 *
 * @param host Shadow root or element the panel mounts into. Inherits the
 *   overlay host's `pointer-events: none`; the panel re-enables pointer
 *   events on its own root.
 * @returns An `IEditorPanel` whose `close()` is idempotent and which revokes
 *   any object URLs it created.
 */
export function createEditorPanelPlaceholder(
  host: HTMLElement | ShadowRoot,
): IEditorPanel {
  let container: HTMLElement | null = null;
  let screenshotUrl: string | null = null;

  function teardown(): void {
    if (container) {
      container.remove();
      container = null;
    }
    if (screenshotUrl) {
      URL.revokeObjectURL(screenshotUrl);
      screenshotUrl = null;
    }
  }

  return {
    open(
      screenshot: Blob,
      _target: ElementHandle,
      _onEdit: (edit: CssJsEdit) => void,
    ): void {
      teardown();
      screenshotUrl = URL.createObjectURL(screenshot);
      const root = document.createElement("div");
      root.setAttribute(PANEL_ATTR, "true");
      root.style.cssText = ROOT_STYLE;
      const image = document.createElement("img");
      image.alt = "Element screenshot";
      image.src = screenshotUrl;
      image.style.cssText = IMAGE_STYLE;
      root.appendChild(image);
      host.appendChild(root);
      container = root;
    },
    close(): void {
      teardown();
    },
  };
}
