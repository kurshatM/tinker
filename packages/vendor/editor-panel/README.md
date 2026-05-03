# Vendor Slot — `editor-panel`

The side editor panel that opens when the user clicks an element in Smart Inspect. It displays a screenshot of the clicked element, a toolbar of paint tools, and a color palette. The user paints visual changes onto the screenshot, and the panel emits CSS/JS edits back to the inspector.

## Contract

This slot must export two factories from `index.ts`:

- `createEditorPanel(host: HTMLElement | ShadowRoot): IEditorPanel` — the real, vendored implementation. Throws until the MIT source is pasted into `impl.ts`.
- `createEditorPanelPlaceholder(host: HTMLElement | ShadowRoot): IEditorPanel` — a minimal in-tree fallback that displays the screenshot only. Used by `wireContent` until the vendored implementation is integrated.

`IEditorPanel` is defined in `@tinker/core/ports/IEditorPanel`:

- `open(screenshot, target, onEdit)` — mount the panel and display the screenshot. `screenshot` is a PNG `Blob` of the clicked element; `target` is `{ selector, rect }`; `onEdit` is invoked once per emitted `CssJsEdit`. Calling `open` while already open replaces contents.
- `close()` — tear down the panel, including any DOM nodes, object URLs, and listeners. Idempotent.

## Visual conventions

The wireframe (`chess-wire-frame-example-3.png`) shows the post-click state. The panel must match these conventions:

- **Position**: right half of the viewport — `right: 0; top: 0; height: 100vh; width: 50vw` (the partner-supplied animation is responsible for the slide-in transition; the seam mounts statically in this final position).
- **Background**: `#ECECEC` light gray.
- **Pointer events**: `auto` on the panel root; the surrounding overlay is `pointer-events: none`.
- **Screenshot frame**: shown prominently in the upper portion, dark border, white background, centered, scaled to fit.
- **Toolbar** (below the screenshot, horizontal row of buttons): brush, eraser, fill bucket, line, crop. Currently-selected tool gets a white-background rounded rect highlight; others are bare icons. Icon set is the partner's choice.
- **Color palette** (below the toolbar, horizontal row of dots): 16 colors in this order — black, white, red, green, blue, yellow, cyan, magenta, light gray, gray, dark red, olive, dark green, purple, teal, navy. Selected color gets a ring border.

## Edit emission

When the user signals "done" (the partner decides the gesture — e.g., a confirm button, mouseup outside, or auto-emit on stroke), the panel diffs the painted-on screenshot against the original and translates the visual changes into a `CssJsEdit`. The selector field on the emitted edit MUST equal the `target.selector` passed into `open`. The `css` and `js` fields are the partner's translation output; either may be empty.

## What depends on this slot

- `packages/inspectors/src/smart/SmartInspector.ts` consumes this via `IEditorPanel`. The composition root (`apps/extension/src/composition/content.ts`) chooses which factory to call.
- The placeholder factory keeps Smart Inspect end-to-end demoable until the vendored implementation lands.

## Source

Partner is integrating from an existing MIT-licensed "screenshot to code" GitHub repo. Specifics will be filled in here when the row in `packages/vendor/LICENSES.md` flips to ✅.

## Before merging vendored code

- [ ] Paste upstream MIT source into `impl.ts` — replace the body of `createEditorPanel` (keep `createEditorPanelPlaceholder` as the safety fallback).
- [ ] Wrap to satisfy `IEditorPanel`.
- [ ] Copy upstream `LICENSE` into `./LICENSE` verbatim.
- [ ] Add upstream URL + commit + SPDX line to `packages/vendor/LICENSES.md`.
- [ ] Bump the row in `LICENSES.md` to ✅.
