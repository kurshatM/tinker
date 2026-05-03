// Barrel for every interface seam (a.k.a. "port" in hexagonal-architecture
// parlance). Adapters in `../adapters/` implement these; the composition root
// in apps/extension/src/composition/ wires concrete impls behind them.

export type { IBrowserAdapter, PortLike, StorageArea } from "./IBrowserAdapter.js";
export type { IModelClient, CompleteOptions, ContentBlock } from "./IModelClient.js";
export type { IModelRouter } from "./IModelRouter.js";
export type { IScreenshotter } from "./IScreenshotter.js";
export type { IElementScreenshotter } from "./IElementScreenshotter.js";
export type { IDomScanner, DomSnapshot } from "./IDomScanner.js";
export type {
  IElementClassifier,
  ElementCategory,
  ClassifiedElement,
} from "./IElementClassifier.js";
export type { IHighlighter } from "./IHighlighter.js";
export type { IHoverMorph, HoverTarget } from "./IHoverMorph.js";
export type { IEditorPanel } from "./IEditorPanel.js";
export type { IInspector, InspectorActivationContext } from "./IInspector.js";
export type { IInjector } from "./IInjector.js";
export type { IModStore } from "./IModStore.js";
export type { IPersistence } from "./IPersistence.js";
export type { IDiagnostics } from "./IDiagnostics.js";
export type { IJobStore } from "./IJobStore.js";
export type { IJobQueue } from "./IJobQueue.js";
export type { IKeepalive } from "./IKeepalive.js";
export type { IVerifier } from "./IVerifier.js";
export type { ISharpener } from "./ISharpener.js";
export type { IMessageBus, MessageHandler } from "./IMessageBus.js";
export type { IAuthProvider } from "./IAuthProvider.js";
