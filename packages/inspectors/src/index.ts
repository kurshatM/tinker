// @tinker/inspectors — barrel.
// Re-exports inspector classes and AI mode strategies for composition roots.

export { AiInspector } from "./ai/AiInspector.js";
export { QuickMode } from "./ai/modes/QuickMode.js";
export { VerifiedMode } from "./ai/modes/VerifiedMode.js";
export { PerfectedMode } from "./ai/modes/PerfectedMode.js";
export type { Mode } from "./ai/modes/Mode.js";

export {
  SmartInspector,
  ElementClassifier,
  Highlighter,
  darkenForDepth,
  HoverMorphController,
  ElementScreenshotter,
  groupAncestor,
  serializeDom,
  selectorFor,
} from "./smart/index.js";
export type {
  SmartInspectorDeps,
  ElementClassifierDeps,
  HighlighterDeps,
  ElementScreenshotterDeps,
} from "./smart/index.js";
