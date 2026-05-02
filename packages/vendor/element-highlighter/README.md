# Vendor Slot — `element-highlighter`

Full-page tinted overlay used by Smart Inspect: every element on the page is overlaid with a tinted block whose color reflects its category (symbol vs text), and whose darkness reflects its nesting depth inside ancestors of the same category.

## Contract

This slot must export `createElementHighlighter(host: HTMLElement | ShadowRoot): IHighlighter` from `index.ts`.

`IHighlighter` is defined in `@tinker/core/ports/IHighlighter` and has three methods:

- `render(elements: ClassifiedElement[]): void` — paint a tinted block for each element.
- `clear(): void` — remove every overlay node. Idempotent.
- `reposition(): void` — recompute positions after scroll/resize. Should be cheap; intended to run rAF-throttled.

## Color rules

| Category | Tint variable | Hex (light) |
|---|---|---|
| `symbol` (svg, small img, icon font) | `--inspect-symbol-tint` | green |
| `text` (text-bearing element) | `--inspect-text-tint` | light purple |
| `neutral` (containers/layout) | _no tint_ | — |

Nesting darkness: a category-element nested inside a same-category ancestor renders with one shade darker tint (multiply / 0.6 alpha multiplier). Stop after 2 levels of darkening — going darker indefinitely makes the overlay illegible.

## What depends on this slot

- `packages/inspectors/src/smart/SmartInspector.ts` consumes this via the `IHighlighter` port.
- The default in-tree fallback is `packages/inspectors/src/smart/Highlighter.ts`. Composition root chooses.

## Before merging vendored code

- [ ] Paste upstream MIT code into `impl.ts` (keep upstream copyright header).
- [ ] Wrap to satisfy `IHighlighter`.
- [ ] Copy upstream `LICENSE` into `./LICENSE`.
- [ ] Add upstream URL + commit + SPDX to `packages/vendor/LICENSES.md`.
- [ ] Bump the row in `LICENSES.md` to ✅.
