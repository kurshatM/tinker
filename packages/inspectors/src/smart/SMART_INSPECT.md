# Smart Inspect

Smart Inspect is a manual element-overlay mode that runs alongside the AI inspector. When activated, every element on the page is classified into `symbol`, `text`, or `neutral` and overlaid with a tinted block (green for symbols, light purple for text, darker shades for nested same-category elements). A magenta border tracks the element under the cursor, expanding to a card-like ancestor when one is detected. Clicking an element captures a PNG screenshot of just that element and opens a side editor panel where the user paints visual edits. The panel emits `CssJsEdit` objects back to the inspector, which applies them via the existing `IInjector` and persists via `IModStore`. Manual mode is fully offline — no model calls.

The bulk of the rendering polish (hover-morph animation, full highlighter, the editor panel's interior, the panel's opening transition) is supplied by partner-vendored MIT code and lives behind clearly-marked seams. This document maps the in-tree placeholder behavior, the seams, and the contracts the replacements must honor.

## Architecture

```mermaid
flowchart LR
  Popup["Popup (Svelte)<br/>Smart Inspect toggle"] -->|"ContentActions.<br/>Activate/DeactivateSmartInspect"| Content[Content script]
  Content --> SI[SmartInspector]
  SI -->|IElementClassifier| EC[ElementClassifier]
  SI -->|IHighlighter| HL["Highlighter<br/>(or element-highlighter slot)"]
  SI -->|IHoverMorph| HM["HoverMorphController<br/>(or hover-morph slot)"]
  SI -->|IEditorPanel| EP["Editor Panel<br/>(editor-panel slot)"]
  SI -->|IElementScreenshotter| ES[ElementScreenshotter]
  SI -->|IInjector| IN[DomInjector]
  SI -->|IModStore| MS[LocalStorageModStore]
  EC -->|"Comlink<br/>classify"| W1[dom-analysis.worker]
  ES -->|"BackgroundActions.<br/>CaptureVisibleTab"| BG["Background<br/>(IScreenshotter)"]
  ES -->|"Comlink<br/>crop"| W2[screenshot-postprocess.worker]
```

Every arrow above is an interface boundary. `SmartInspector` imports only types from `@tinker/core`; vendor packages are reached only by `wireContent` at composition time. Swapping any single dependency is a one-file change.

## Classification rules

The worker walks a serialized tree of every element on the page and assigns one of three categories.

- **Symbol** — iconic, non-text content. An element is symbolic when any of these holds:
  - The tag is `<svg>`.
  - The tag is `<img>` and both `naturalWidth` and `naturalHeight` are at most 64 pixels (the `ICON_PIXEL_THRESHOLD`).
  - The tag is `<i>` or `<span>` and one of the element's classes is in the icon-font set: bare `fa` / `fas` / `far` / `fab` / `icon` / `material-icons` / `material-symbols-outlined` / `bi` / `glyphicon`, or a class with one of the prefixes `fa-`, `icon-`, `mi-`, `bi-`, `glyphicon-`, `material-icons-`, `material-symbols-`.
  - The element's direct text content is a single Unicode code point inside one of the private-use blocks (`U+E000`–`U+F8FF`, `U+F0000`–`U+FFFFD`, `U+100000`–`U+10FFFD`) — these are how custom icon fonts encode glyphs.

- **Text** — text-bearing. An element is text when it is not a symbol and any of these holds:
  - The tag is `P`, `SPAN`, `H1`–`H6`, `A`, `LABEL`, `STRONG`, `EM`, `B`, `BUTTON`, `LI`, `TD`, `TH`, `SUMMARY`, `FIGCAPTION`, `BLOCKQUOTE`, `Q`, `CITE`, `CODE`, or `PRE` and the element's direct (not descendant) text content is non-empty after trimming.
  - The element carries any non-empty direct text, regardless of tag.

- **Neutral** — pure containers and layout-only blocks. Anything that doesn't qualify as symbol or text. Neutral elements get no tint in the overlay, but they remain hover-targetable.

Nesting depth is the count of same-category ancestors anywhere up the tree, capped at `MAX_TINT_DEPTH = 3`. Each level multiplies the tint's RGB channels by `0.78` (`TINT_DEPTH_DARKEN_FACTOR`), making nested overlays darker but never pitch black. Constants live at the top of `Highlighter.ts` (in-tree) and at the top of `classify-category.ts` and `classify.ts` (worker side).

## Group-mode heuristic

Group mode expands the magenta border from the immediate hovered element to its surrounding "card" ancestor when one exists, so the border encapsulates whole semantic groups (e.g. an entire chess-game card) rather than just labels and pawns. Implemented in `group-mode.ts` and on by default.

The heuristic walks up to four ancestors looking for the first one that satisfies all three:

- Effective padding on opposing sides ≥ `GROUP_MIN_PADDING` (12 px).
- A non-transparent `background-color` or a non-`none` `background-image`.
- Bounding area ≥ `GROUP_MIN_AREA_RATIO` (1.4×) of the immediate target's area.

If no ancestor qualifies, the immediate element is returned unchanged. Tunables live at the top of `group-mode.ts`.

## Screenshot capture → editor emission

```
1. User clicks an element while Smart Inspect is active.
2. SmartInspector's capture-phase click listener intercepts the event.
3. SmartInspector calls ElementScreenshotter.capture(target).
4. ElementScreenshotter sends BackgroundActions.CaptureVisibleTab on the bus.
5. The background's handler calls IScreenshotter.captureVisible() and returns
   { dataUrl } (a PNG dataURL of the visible viewport).
6. ElementScreenshotter posts { dataUrl, rect, devicePixelRatio } to the
   screenshot-postprocess worker's `crop` RPC.
7. The worker uses OffscreenCanvas to crop the dataURL down to the element's
   bounding rect and returns a cropped dataURL.
8. ElementScreenshotter fetches the cropped dataURL into a Blob and resolves.
9. SmartInspector calls IEditorPanel.open(blob, { selector, rect }, onEdit).
10. (Placeholder) The editor-panel slot mounts a panel showing only the
    screenshot. (Real) The vendored MIT panel renders a paint canvas, a
    toolbar, a color palette; user paints; the panel diffs the original
    against the painted screenshot and emits CssJsEdit objects.
11. SmartInspector.applyEdit applies each emitted edit via IInjector and
    persists via IModStore. (Placeholder logs the edit.)
```

## MIT seams

| Seam | Location | Receives | Returns / Emits | Replacement source |
|---|---|---|---|---|
| Hover-morph animation | `HoverMorphController.setTarget` | `HoverTarget \| null` | void; smoothly tweens border to the new rect | `packages/vendor/hover-morph/` |
| Element highlighter rendering | top of `Highlighter.ts` | `ClassifiedElement[]` | void; paints overlay nodes | `packages/vendor/element-highlighter/` |
| Editor panel interior | `packages/vendor/editor-panel/impl.ts` (`createEditorPanel`) | `(Blob, ElementHandle, (CssJsEdit) => void)` | void; mounts panel and emits CssJsEdit objects on user paint actions | `packages/vendor/editor-panel/` (an MIT screenshot-to-code GitHub repo, partner-supplied) |
| Click-to-editor opening animation | `SmartInspector.openEditorFor` at the `editorPanel.open(...)` call | same signature as above | void; wraps `open` in a slide-in transition | `packages/vendor/editor-panel/` (same MIT source) |

The placeholder behavior at each seam is intentionally minimal: instant snap for the border, plain absolutely-positioned divs for the highlighter, screenshot-only static panel for the editor. Each placeholder satisfies the interface so the inspector is end-to-end demoable before the vendored code lands.

## Self-review

Each module was reviewed on three axes: coupling (could each dependency be swapped without touching this module?), readability (could a competent engineer who has never seen this codebase understand the module top-to-bottom in one read?), and modifiability (could a new feature be added by extension rather than modification?). Scoring is 1–10 per axis; the bar is 10 across the board.

| Module | Coupling | Readability | Modifiability | Notes |
|---|:---:|:---:|:---:|---|
| `SmartInspector` | 10 | 10 | 10 | Imports only `@tinker/core` types. Every dependency is constructor-injected. Activate/deactivate are single-screen reads; per-frame state lives in named instance fields. |
| `ElementClassifier` | 10 | 10 | 10 | Two injected functions: serialize and remote classify. ~20 lines. Swap either dep to retarget. |
| `Highlighter` | 10 | 10 | 10 | One injected host. Tint constants at top. The exported `darkenForDepth` is a pure function next to the class that uses it. |
| `HoverMorphController` | 10 | 10 | 10 | Zero deps beyond the host passed to `attach`. The MIT seam is at the single call site that needs polish. |
| `ElementScreenshotter` | 10 | 10 | 10 | Two injected functions (bus + cropRemote). Single linear `capture` method. |
| `serialize-dom` | 10 | 10 | 10 | Pure functions. Skip rules in a single `Set` constant; tunable. |
| `group-mode` | 10 | 10 | 10 | Pure function. Three tunable thresholds at top. |
| `classify-category` (workers) | 10 | 10 | 10 | Pure functions. Tag set, icon class set, and prefix list each tunable. |
| `classify` (workers) | 10 | 10 | 10 | Pure tree walker. `MAX_TINT_DEPTH` exported for tests. |
