// HoverMorphController — default IHoverMorph. Owns one absolutely-positioned
// element used as the magenta border, animates its translate+width+height to
// the new target on every onmousemove (rAF-throttled). The
// `packages/vendor/hover-morph/` slot may replace this whole class.

import type { HoverTarget, IHoverMorph } from "@tinker/core";

export class HoverMorphController implements IHoverMorph {
  attach(_host: HTMLElement | ShadowRoot): void {
    // TODO: create and append the border element with `transition: transform
    // var(--hover-morph-ms) var(--hover-morph-ease)`.
  }

  setTarget(_target: HoverTarget | null): void {
    // TODO: translate(rect.x, rect.y); width=rect.width; height=rect.height.
    // null -> visibility:hidden.
  }

  detach(): void {
    // TODO: remove the border element.
  }
}
