// HoverMorphController — default IHoverMorph. Owns one absolutely-positioned
// border element repositioned on every hover via direct style writes (no
// transition). The MIT seam at `packages/vendor/hover-morph/` replaces this
// with a smooth-morph upstream implementation.

import type { HoverTarget, IHoverMorph } from "@tinker/core";

const BORDER_COLOR = "#E91E8F";
const BORDER_WIDTH_PX = 2;
const BORDER_NODE_ATTR = "data-tinker-hover-morph";
const BORDER_Z_INDEX = "2147483647";

export class HoverMorphController implements IHoverMorph {
  private border: HTMLDivElement | null = null;

  attach(host: HTMLElement | ShadowRoot): void {
    this.detach();
    const div = document.createElement("div");
    div.setAttribute(BORDER_NODE_ATTR, "true");
    div.style.cssText = [
      "position: fixed",
      "display: block",
      "visibility: hidden",
      "pointer-events: none",
      "box-sizing: border-box",
      `border: ${BORDER_WIDTH_PX}px solid ${BORDER_COLOR}`,
      "border-radius: 3px",
      "left: 0",
      "top: 0",
      "width: 0",
      "height: 0",
      `z-index: ${BORDER_Z_INDEX}`,
      "margin: 0",
      "padding: 0",
      "background: transparent",
    ].join(";");
    host.appendChild(div);
    this.border = div;
  }

  setTarget(target: HoverTarget | null): void {
    // MIT Licensed code should be implemented here.
    // Smooth border-morph between hover targets (translate + size animation).
    // Receives: HoverTarget | null. Returns: void. Side effect: applies a
    // CSS transition on transform/width/height to smoothly tween from the
    // previous rect to the new rect over var(--hover-morph-ms) using
    // var(--hover-morph-ease). The placeholder below performs an instant
    // snap.
    if (!this.border) return;
    if (!target) {
      this.border.style.visibility = "hidden";
      return;
    }
    const { rect } = target;
    this.border.style.visibility = "visible";
    this.border.style.left = `${rect.x}px`;
    this.border.style.top = `${rect.y}px`;
    this.border.style.width = `${rect.width}px`;
    this.border.style.height = `${rect.height}px`;
  }

  detach(): void {
    if (this.border) {
      this.border.remove();
      this.border = null;
    }
  }
}
