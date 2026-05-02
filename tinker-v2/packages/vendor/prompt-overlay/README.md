# Vendor Slot — `prompt-overlay`

Anchored prompt popup. Appears when the user clicks an element in Smart Inspect; user types a direct manipulation prompt; the inspector handles the result without invoking the AI loop.

## Contract

This slot must export `createPromptOverlay(host: HTMLElement | ShadowRoot): IPromptOverlay` from `index.ts`.

`IPromptOverlay` (defined in `@tinker/core/ports/IPromptOverlay`):

- `open(anchor, selector)` — show the popup positioned next to `anchor.rect`. The popup must auto-flip to stay on-screen.
- `close()` — hide and tear down listeners. Idempotent.
- `onSubmit(handler)` — register a single submit listener. Subsequent calls replace the prior handler.

## Visual conventions

- Use `var(--font-serif)` for body type.
- Use `var(--vermillion)` as the submit accent.
- Use `var(--scroll-paper)` as the popup background.
- Width: ~240px; the input must be the focus target on `open`.
- Should NOT capture clicks outside its own bounds; clicking outside should call `close()`.

## What depends on this slot

- `packages/inspectors/src/smart/SmartInspector.ts` consumes this via `IPromptOverlay`.
- No in-tree default fallback exists — Smart Inspect's "click an element to prompt it" feature requires this slot to be filled.

## Before merging vendored code

- [ ] Paste upstream MIT code into `impl.ts` (keep upstream copyright header).
- [ ] Wrap to satisfy `IPromptOverlay`.
- [ ] Copy upstream `LICENSE` into `./LICENSE`.
- [ ] Add upstream URL + commit + SPDX to `packages/vendor/LICENSES.md`.
- [ ] Bump the row in `LICENSES.md` to ✅.
