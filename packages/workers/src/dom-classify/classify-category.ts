// Per-element classification heuristic for Smart Inspect. Pure functions, no
// DOM access — the worker calls these against a `SerializedClassifyNode`.
// The output drives the green/purple tint scheme:
//   symbol  -> green tint   (icons, small images, svgs, icon-font glyphs)
//   text    -> light purple (any element bearing direct text)
//   neutral -> no tint      (containers, layout-only blocks)

import type { ElementCategory } from "@tinker/core";
import type { SerializedClassifyNode } from "../rpc/comlink-types.js";

/** Width and height (in CSS pixels) below which an `<img>` is treated as iconic. */
export const ICON_PIXEL_THRESHOLD = 64;

/** Tags that are presumed text-bearing when they carry direct text. */
const TEXT_TAGS = new Set([
  "P",
  "SPAN",
  "H1",
  "H2",
  "H3",
  "H4",
  "H5",
  "H6",
  "A",
  "LABEL",
  "STRONG",
  "EM",
  "B",
  "BUTTON",
  "LI",
  "TD",
  "TH",
  "SUMMARY",
  "FIGCAPTION",
  "BLOCKQUOTE",
  "Q",
  "CITE",
  "CODE",
  "PRE",
]);

/** Whole-class tokens that mark an element as an icon. */
const ICON_FONT_TOKENS = new Set([
  "fa",
  "fas",
  "far",
  "fab",
  "fal",
  "fad",
  "icon",
  "material-icons",
  "material-icons-outlined",
  "material-symbols-outlined",
  "bi",
  "glyphicon",
]);

/** Class prefixes that mark an element as an icon. */
const ICON_FONT_PREFIXES = [
  "fa-",
  "icon-",
  "mi-",
  "bi-",
  "glyphicon-",
  "material-icons-",
  "material-symbols-",
];

/**
 * Returns the classification category for one node.
 *
 * @param node Serialized node from the main thread.
 * @returns `symbol`, `text`, or `neutral`.
 */
export function classifyCategory(node: SerializedClassifyNode): ElementCategory {
  const tag = node.tag.toUpperCase();
  if (isSymbol(node, tag)) return "symbol";
  if (isText(node, tag)) return "text";
  return "neutral";
}

/**
 * True if the node should render with the symbol tint. Order matters here:
 * `<i class="fa-star">` is checked before `<i>` falls through to text, so an
 * iconified italic tag does not accidentally get a text tint.
 */
function isSymbol(node: SerializedClassifyNode, tag: string): boolean {
  if (tag === "SVG") return true;
  if (tag === "IMG" && isSmallImage(node)) return true;
  if (tag === "I" && hasIconClass(node.classes)) return true;
  if (tag === "SPAN" && hasIconClass(node.classes)) return true;
  if (isSinglePrivateUseChar(node.directText)) return true;
  return false;
}

function isSmallImage(node: SerializedClassifyNode): boolean {
  const w = node.naturalWidth;
  const h = node.naturalHeight;
  if (typeof w !== "number" || typeof h !== "number") return false;
  if (w <= 0 || h <= 0) return false;
  return w <= ICON_PIXEL_THRESHOLD && h <= ICON_PIXEL_THRESHOLD;
}

function hasIconClass(classes: readonly string[]): boolean {
  for (const cls of classes) {
    if (ICON_FONT_TOKENS.has(cls)) return true;
    for (const prefix of ICON_FONT_PREFIXES) {
      if (cls.startsWith(prefix)) return true;
    }
  }
  return false;
}

function isSinglePrivateUseChar(text: string): boolean {
  if (text.length === 0 || text.length > 2) return false;
  const cp = text.codePointAt(0);
  if (cp === undefined) return false;
  // Surrogate pairs report length 2 for one code point — only treat as icon
  // when the whole string is exactly that one code point.
  const expectedLen = cp > 0xffff ? 2 : 1;
  if (text.length !== expectedLen) return false;
  return (
    (cp >= 0xe000 && cp <= 0xf8ff) ||
    (cp >= 0xf0000 && cp <= 0xffffd) ||
    (cp >= 0x100000 && cp <= 0x10fffd)
  );
}

function isText(node: SerializedClassifyNode, tag: string): boolean {
  if (node.directText.length === 0) return false;
  if (TEXT_TAGS.has(tag)) return true;
  // Fallback: a node carrying any direct text is text-bearing even when its
  // tag is unusual (custom elements, divs used as text containers).
  return true;
}
