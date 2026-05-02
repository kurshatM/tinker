# Vendor Slot — `hover-morph`

The smooth magenta-border animation that follows the cursor across DOM elements (the "framer-style" inspector animation in the brief).

## Contract

This slot must export `createHoverMorph(): IHoverMorph` from `index.ts`.

`IHoverMorph` is defined in `@tinker/core/ports/IHoverMorph` and has three methods:

- `attach(host: HTMLElement | ShadowRoot): void` — mount the border element into the given root. Should be called once per inspector activation.
- `setTarget(target: HoverTarget | null): void` — animate the border to wrap a new element's bounding rect, or hide if `null`. Animation must use CSS transitions on `transform` and size; do not animate `top`/`left` (causes layout thrash).
- `detach(): void` — remove the border element. Idempotent.

## Expected behaviour

- Animation duration: `var(--hover-morph-ms)` (180ms).
- Animation easing: `var(--hover-morph-ease)`.
- Border color: `var(--inspect-hover-border)` (`#E91E8F`).
- Border width: 2px solid.
- The border must NOT capture pointer events (`pointer-events: none`) so the user can keep clicking through it.
- Calls to `setTarget` faster than the animation duration must NOT stutter — preferred: cancel the active transition by overriding `transform` while keeping the easing.
- Coordinate space: positions are page-coordinates (i.e. `getBoundingClientRect() + scrollX/Y`). Convert if your shadow host is in a different frame of reference.

## What depends on this slot

- `packages/inspectors/src/smart/SmartInspector.ts` — receives this via DI as `IHoverMorph` and calls `setTarget` on every mousemove (rAF-throttled).
- The default in-tree fallback is `packages/inspectors/src/smart/HoverMorphController.ts`. Either implementation is wireable from the composition root.

## Before merging vendored code

- [ ] Paste the upstream MIT-licensed code into `impl.ts` (keep the upstream copyright header).
- [ ] Wrap or adapt that code so `createHoverMorph()` returns an `IHoverMorph`.
- [ ] Copy the upstream `LICENSE` text verbatim into `./LICENSE` next to this README.
- [ ] Add the upstream repo URL, commit hash, and SPDX line to `packages/vendor/LICENSES.md`.
- [ ] Bump the slot's row in `LICENSES.md` to ✅.
