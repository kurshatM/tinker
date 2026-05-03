// serialize-dom — main-thread DOM walker that produces the JSON the worker
// classify pass consumes. The walk skips invisible nodes, the overlay host
// itself (so we don't classify our own UI), and tags that never affect the
// rendered overlay (script/style/meta/etc). The output is a tree of
// `SerializedClassifyNode`; the worker turns it into ClassifiedElement[]
// without ever touching `document`.

import type { SerializedClassifyNode } from "@tinker/workers";

const OVERLAY_ATTR = "data-tinker-overlay";
const SKIPPED_TAGS = new Set([
  "SCRIPT",
  "STYLE",
  "NOSCRIPT",
  "META",
  "LINK",
  "TITLE",
  "HEAD",
  "BR",
  "TEMPLATE",
]);

/**
 * Walk a DOM subtree and return a JSON-encoded `SerializedClassifyNode` tree
 * the worker can decode. The serializer reads the live DOM but otherwise
 * produces deterministic output: same DOM in, same string out.
 *
 * @param root Element subtree to walk. Defaults to `document.body`.
 *   Documents and other ParentNodes are normalized to their first
 *   element child.
 * @returns JSON string. Returns `"{}"` (which decodes to an empty
 *   classification list) when the input has no element children.
 */
export function serializeDom(root: ParentNode = document.body): string {
  const target = resolveRootElement(root);
  if (!target) return "{}";
  return JSON.stringify(buildNode(target));
}

/**
 * Stable selector path for a live element, in the same form the serializer
 * emits inside `SerializedClassifyNode`. Smart Inspect uses this when the
 * user clicks an element to bind the click target back to a persistable
 * selector.
 */
export function selectorFor(el: Element): string {
  const path: string[] = [];
  let cur: Element | null = el;
  while (cur && cur.nodeType === Node.ELEMENT_NODE) {
    if (cur.id) {
      path.unshift(`#${escapeIdent(cur.id)}`);
      break;
    }
    const parentEl: Element | null = cur.parentElement;
    if (!parentEl) {
      path.unshift(cur.tagName.toLowerCase());
      break;
    }
    let index = 1;
    let sibling: Element | null = cur.previousElementSibling;
    while (sibling) {
      if (sibling.tagName === cur.tagName) index++;
      sibling = sibling.previousElementSibling;
    }
    path.unshift(`${cur.tagName.toLowerCase()}:nth-of-type(${index})`);
    cur = parentEl;
  }
  return path.join(" > ");
}

function resolveRootElement(root: ParentNode): Element | null {
  if (root instanceof Element) return root;
  if (typeof Document !== "undefined" && root instanceof Document) {
    return root.body ?? root.documentElement;
  }
  return root.firstElementChild ?? null;
}

function buildNode(el: Element): SerializedClassifyNode {
  const rect = el.getBoundingClientRect();
  const node: SerializedClassifyNode = {
    tag: el.tagName,
    id: el.id,
    classes: Array.from(el.classList),
    directText: directTextOf(el),
    rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
    selector: selectorFor(el),
    children: [],
  };
  if (typeof HTMLImageElement !== "undefined" && el instanceof HTMLImageElement) {
    node.naturalWidth = el.naturalWidth;
    node.naturalHeight = el.naturalHeight;
  }
  for (const child of Array.from(el.children)) {
    if (!shouldInclude(child)) continue;
    node.children.push(buildNode(child));
  }
  return node;
}

function shouldInclude(el: Element): boolean {
  if (SKIPPED_TAGS.has(el.tagName)) return false;
  if (el.hasAttribute(OVERLAY_ATTR)) return false;
  return isLaidOut(el);
}

function isLaidOut(el: Element): boolean {
  const rect = el.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}

function directTextOf(el: Element): string {
  let combined = "";
  for (const child of Array.from(el.childNodes)) {
    if (child.nodeType === Node.TEXT_NODE) {
      combined += child.textContent ?? "";
    }
  }
  return combined.trim();
}

function escapeIdent(value: string): string {
  if (typeof CSS !== "undefined" && typeof CSS.escape === "function") {
    return CSS.escape(value);
  }
  return value.replace(/([^a-zA-Z0-9_-])/g, "\\$1");
}
