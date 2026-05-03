// Off-main-thread classification pass for Smart Inspect.
// Decodes a serialized DOM tree, applies the per-element category heuristic,
// and computes nesting depth (the count of same-category ancestors, capped).
// The result feeds the highlighter, which uses category to pick a tint and
// depth to darken it.

import type { ClassifiedElement, ElementCategory } from "@tinker/core";
import type { SerializedClassifyNode } from "../rpc/comlink-types.js";
import { classifyCategory } from "./classify-category.js";

/**
 * Hard cap on tint nesting darkness. Going darker indefinitely makes the
 * overlay illegible, so deeper same-category ancestors don't add more shade
 * once this cap is reached.
 */
export const MAX_TINT_DEPTH = 3;

/**
 * Walk a parsed `SerializedClassifyNode` tree and return one
 * `ClassifiedElement` per node, in document order.
 *
 * @param root The root of the serialized tree (from the main thread).
 * @returns An array suitable for `IHighlighter.render`.
 */
export function classifyTree(root: SerializedClassifyNode): ClassifiedElement[] {
  const out: ClassifiedElement[] = [];
  const ancestorCategories: ElementCategory[] = [];
  visit(root, ancestorCategories, out);
  return out;
}

/**
 * Decode a JSON-serialized tree and run `classifyTree`. Returns an empty
 * array on parse failure rather than throwing — a malformed input shouldn't
 * crash the worker thread.
 */
export function classifyJson(serialized: string): ClassifiedElement[] {
  let parsed: SerializedClassifyNode | null = null;
  try {
    parsed = JSON.parse(serialized) as SerializedClassifyNode;
  } catch {
    return [];
  }
  if (!parsed || typeof parsed !== "object" || !Array.isArray(parsed.children)) {
    return [];
  }
  return classifyTree(parsed);
}

function visit(
  node: SerializedClassifyNode,
  ancestorCategories: ElementCategory[],
  out: ClassifiedElement[],
): void {
  const category = classifyCategory(node);
  const nestingDepth =
    category === "neutral" ? 0 : countSameCategory(ancestorCategories, category);
  out.push({
    selector: node.selector,
    category,
    rect: node.rect,
    nestingDepth,
  });
  ancestorCategories.push(category);
  for (const child of node.children) {
    visit(child, ancestorCategories, out);
  }
  ancestorCategories.pop();
}

function countSameCategory(
  ancestorCategories: readonly ElementCategory[],
  target: ElementCategory,
): number {
  let count = 0;
  for (const ancestor of ancestorCategories) {
    if (ancestor === target) count++;
  }
  return count > MAX_TINT_DEPTH ? MAX_TINT_DEPTH : count;
}
