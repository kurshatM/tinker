// @tinker/inspectors — barrel.
// Re-exports inspector classes and AI mode strategies for composition roots.

export { AiInspector } from "./ai/AiInspector.js";
export { QuickMode } from "./ai/modes/QuickMode.js";
export { VerifiedMode } from "./ai/modes/VerifiedMode.js";
export { PerfectedMode } from "./ai/modes/PerfectedMode.js";
export type { Mode } from "./ai/modes/Mode.js";

export { SmartInspector } from "./smart/SmartInspector.js";
export { ElementClassifier } from "./smart/ElementClassifier.js";
export { Highlighter } from "./smart/Highlighter.js";
export { HoverMorphController } from "./smart/HoverMorphController.js";
