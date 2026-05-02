// Content-script composition root.
// Wires the content-side graph: BrowserAdapter -> MessageBus, Injector,
// ModStore, ReinjectOnLoad, Diagnostics, SmartInspector + vendor slots.

import {
  DomDiagnostics,
  DomInjector,
  LocalStorageModStore,
  Mv2BrowserAdapter,
  Mv3BrowserAdapter,
  ReinjectOnLoad,
  TypedMessageBus,
  type IInjector,
  type IInspector,
  type IPersistence,
} from "@tinker/core";
import {
  ElementClassifier,
  Highlighter,
  HoverMorphController,
  SmartInspector,
} from "@tinker/inspectors";
import { createElementHighlighter } from "@tinker/vendor-element-highlighter";
import { createHoverMorph } from "@tinker/vendor-hover-morph";
import { createPromptOverlay } from "@tinker/vendor-prompt-overlay";

export interface ContentWiring {
  injector: IInjector;
  persistence: IPersistence;
  smartInspector: IInspector;
  /** Wires the runtime.onMessage listener. Idempotent. */
  start(): void;
}

export interface WireContentOptions {
  manifestVersion: 2 | 3;
  /** Use the in-tree fallback Highlighter / HoverMorph instead of the vendor slot. */
  preferVendorSlots?: boolean;
}

export function wireContent(_opts: WireContentOptions): ContentWiring {
  // TODO:
  //   const ba = manifestVersion === 3 ? new Mv3BrowserAdapter() : new Mv2BrowserAdapter();
  //   const bus = new TypedMessageBus({ browserAdapter: ba });
  //   const injector = new DomInjector();
  //   const modStore = new LocalStorageModStore({ browserAdapter: ba });
  //   const persistence = new ReinjectOnLoad({ modStore, injector,
  //     getLocation: () => ({ hostname: location.hostname, href: location.href }) });
  //   const diagnostics = new DomDiagnostics({ getCapturedErrors: () => capturedErrors });
  //   // Build the smart-inspector overlay shadow host:
  //   const host = createOverlayHost(); // closed shadow root in prod, open in dev.
  //   const classifier = new ElementClassifier({ classifyRemote, serialize });
  //   const highlighter = preferVendorSlots
  //     ? createElementHighlighter(host)
  //     : new Highlighter({ host });
  //   const hoverMorph = preferVendorSlots ? createHoverMorph() : new HoverMorphController();
  //   const promptOverlay = createPromptOverlay(host);
  //   const smartInspector = new SmartInspector({
  //     classifier, highlighter, hoverMorph, promptOverlay, injector, modStore,
  //     getOverlayHost: () => host,
  //   });
  //   register message handlers on bus -> Inject/RemoveMod/GetSnapshot/...
  //   return { injector, persistence, smartInspector, start: () => bus.start() };

  void Mv2BrowserAdapter;
  void Mv3BrowserAdapter;
  void TypedMessageBus;
  void DomInjector;
  void DomDiagnostics;
  void LocalStorageModStore;
  void ReinjectOnLoad;
  void ElementClassifier;
  void Highlighter;
  void HoverMorphController;
  void SmartInspector;
  void createElementHighlighter;
  void createHoverMorph;
  void createPromptOverlay;

  throw new Error("wireContent stub — implement composition.");
}
