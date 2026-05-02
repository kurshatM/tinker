// IElementClassifier — classifies every element on the page for Smart Inspect.
// Drives the green/purple tint scheme:
//   "symbol" -> green tint   (<svg>, small <img>, icon fonts, …)
//   "text"   -> purple tint  (text-bearing elements)
//   "neutral"-> no tint      (containers, layout-only)
// Nesting darkness is computed by the highlighter, not here.

export type ElementCategory = "symbol" | "text" | "neutral";

export interface ClassifiedElement {
  /** Stable selector used to bind overlay nodes back to source elements. */
  selector: string;
  category: ElementCategory;
  rect: { x: number; y: number; width: number; height: number };
  /** Depth in the categorized ancestor chain (used for tint shading). */
  nestingDepth: number;
}

export interface IElementClassifier {
  classify(root: ParentNode): Promise<ClassifiedElement[]>;
}
