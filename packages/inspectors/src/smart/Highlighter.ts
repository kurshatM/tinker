// Highlighter — default IHighlighter. Renders absolutely-positioned tinted
// blocks for every classified element. Nesting depth darkens the tint so
// nested same-category overlays remain distinguishable.
//
// MIT Licensed code should be implemented here.
// The rendering can be replaced wholesale by the upstream MIT
// `packages/vendor/element-highlighter/` slot. The composition root chooses
// which implementation `wireContent` injects into SmartInspector. Receives:
// ClassifiedElement[]. Returns: void. Side effect: paints overlay nodes
// into the host shadow root.

import type { ClassifiedElement, IHighlighter } from "@tinker/core";

const TINT_SYMBOL_RGB = "138, 196, 100";
const TINT_TEXT_RGB = "190, 165, 219";
const TINT_BASE_ALPHA = 0.55;
const TINT_DEPTH_DARKEN_FACTOR = 0.78;
const MAX_TINT_DEPTH = 3;
const TINT_NODE_ATTR = "data-tinker-tint";
const TINT_Z_INDEX = "2147483646";

export interface HighlighterDeps {
  /** Element/shadow root the overlay nodes mount into. */
  host: HTMLElement | ShadowRoot;
}

/**
 * Compute the rgba string for a tint at a given nesting depth. Each level
 * multiplies the RGB channels by `TINT_DEPTH_DARKEN_FACTOR` (deeper levels
 * become darker), capped at `MAX_TINT_DEPTH` so deeply-nested overlays don't
 * go pitch black.
 *
 * @param baseColorRgb Comma-separated `"r, g, b"` string (e.g. `"190, 165, 219"`).
 * @param depth Number of same-category ancestors. Negative inputs are
 *   treated as 0; values above the cap are clamped.
 * @returns `rgba(...)` string with the constant base alpha.
 */
export function darkenForDepth(baseColorRgb: string, depth: number): string {
  const clamped = depth < 0 ? 0 : depth > MAX_TINT_DEPTH ? MAX_TINT_DEPTH : depth;
  const factor = TINT_DEPTH_DARKEN_FACTOR ** clamped;
  const [r, g, b] = parseRgb(baseColorRgb);
  const dr = Math.round(r * factor);
  const dg = Math.round(g * factor);
  const db = Math.round(b * factor);
  return `rgba(${dr}, ${dg}, ${db}, ${TINT_BASE_ALPHA})`;
}

function parseRgb(rgb: string): [number, number, number] {
  const parts = rgb.split(",").map((part) => Number.parseFloat(part.trim()));
  return [parts[0] ?? 0, parts[1] ?? 0, parts[2] ?? 0];
}

export class Highlighter implements IHighlighter {
  private nodes = new Map<string, HTMLDivElement>();
  private latest = new Map<string, ClassifiedElement>();

  constructor(protected readonly _deps: HighlighterDeps) {}

  render(elements: ClassifiedElement[]): void {
    this.clear();
    for (const element of elements) {
      if (element.category === "neutral") continue;
      this.mountTint(element);
    }
  }

  update(elements: ClassifiedElement[]): void {
    const seen = new Set<string>();
    for (const element of elements) {
      if (element.category === "neutral") continue;
      seen.add(element.selector);
      const existing = this.nodes.get(element.selector);
      if (existing) {
        this.applyStyle(existing, element);
        this.latest.set(element.selector, element);
      } else {
        this.mountTint(element);
      }
    }
    for (const [selector, node] of Array.from(this.nodes.entries())) {
      if (!seen.has(selector)) {
        node.remove();
        this.nodes.delete(selector);
        this.latest.delete(selector);
      }
    }
  }

  clear(): void {
    for (const node of this.nodes.values()) node.remove();
    this.nodes.clear();
    this.latest.clear();
  }

  reposition(): void {
    for (const [selector, node] of this.nodes) {
      const live = this.findLive(selector);
      const cached = this.latest.get(selector);
      if (!live || !cached) continue;
      const rect = live.getBoundingClientRect();
      const refreshed: ClassifiedElement = {
        ...cached,
        rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
      };
      this.applyStyle(node, refreshed);
      this.latest.set(selector, refreshed);
    }
  }

  private mountTint(element: ClassifiedElement): void {
    const div = document.createElement("div");
    div.setAttribute(TINT_NODE_ATTR, element.selector);
    this.applyStyle(div, element);
    this._deps.host.appendChild(div);
    this.nodes.set(element.selector, div);
    this.latest.set(element.selector, element);
  }

  private applyStyle(div: HTMLDivElement, element: ClassifiedElement): void {
    const baseColor = element.category === "symbol" ? TINT_SYMBOL_RGB : TINT_TEXT_RGB;
    const background = darkenForDepth(baseColor, element.nestingDepth);
    div.style.cssText = [
      "position: fixed",
      "display: block",
      "visibility: visible",
      "opacity: 1",
      `left: ${element.rect.x}px`,
      `top: ${element.rect.y}px`,
      `width: ${element.rect.width}px`,
      `height: ${element.rect.height}px`,
      `background: ${background}`,
      "pointer-events: none",
      "box-sizing: border-box",
      "border-radius: 2px",
      `z-index: ${TINT_Z_INDEX}`,
      "margin: 0",
      "padding: 0",
    ].join(";");
  }

  private findLive(selector: string): Element | null {
    try {
      return document.querySelector(selector);
    } catch {
      return null;
    }
  }
}
