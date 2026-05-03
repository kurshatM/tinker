// Content-script composition root.
// Wires the content-side graph: BrowserAdapter -> MessageBus, Injector,
// ModStore, Persistence, Diagnostics, ToastHost, KeepalivePort, Smart
// Inspect, then registers the message router. The Smart Inspect graph is
// wired with concrete adapters and an editor-panel placeholder; the
// vendored MIT panel replaces only the placeholder factory in
// `packages/vendor/editor-panel/`.

import {
  DomDiagnostics,
  DomInjector,
  LocalStorageModStore,
  Mv2BrowserAdapter,
  Mv3BrowserAdapter,
  ReinjectOnLoad,
  TypedMessageBus,
  type IBrowserAdapter,
  type IInjector,
  type IInspector,
  type IPersistence,
} from "@tinker/core";
import {
  ElementClassifier,
  ElementScreenshotter,
  Highlighter,
  HoverMorphController,
  SmartInspector,
  serializeDom,
} from "@tinker/inspectors";
import { createEditorPanelPlaceholder } from "@tinker/vendor-editor-panel";
import {
  type DomAnalysisRpc,
  type ScreenshotPostprocessRpc,
  wrapWorker,
} from "@tinker/workers";
import { createContentKeepalivePort } from "../content/keepalive-port.js";
import { registerContentHandlers } from "../content/message-handlers.js";
import { createOverlayHost } from "../content/overlay-host.js";
import { createToastHost } from "../content/toast-host.js";

export interface ContentWiring {
  injector: IInjector;
  persistence: IPersistence;
  smartInspector: IInspector;
  /** Wires the runtime.onMessage listener. Idempotent. */
  start(): void;
}

export interface WireContentOptions {
  manifestVersion: 2 | 3;
  /** Reserved — when true, prefer vendor slots over in-tree fallbacks. */
  preferVendorSlots?: boolean;
}

export function wireContent(opts: WireContentOptions): ContentWiring {
  const browserAdapter: IBrowserAdapter =
    opts.manifestVersion === 3 ? new Mv3BrowserAdapter() : new Mv2BrowserAdapter();

  const bus = new TypedMessageBus({ browserAdapter, logTag: "content" });
  const injector = new DomInjector();
  const modStore = new LocalStorageModStore({ browserAdapter });
  const persistence = new ReinjectOnLoad({
    modStore,
    injector,
    getLocation: () => ({ hostname: location.hostname, href: location.href }),
  });

  // Diagnostics needs the runtime-error array — install a global listener
  // here and feed it back via deps.getCapturedErrors.
  const capturedErrors: string[] = [];
  window.addEventListener("error", (e) => {
    capturedErrors.push(`${e.message} at ${e.filename}:${e.lineno}`);
  });
  const diagnostics = new DomDiagnostics({ getCapturedErrors: () => capturedErrors });

  const overlayHost = createOverlayHost();

  const domAnalysisWorker = new Worker(
    new URL("@tinker/workers/dom-analysis.worker", import.meta.url),
    { type: "module" },
  );
  const domAnalysis = wrapWorker<DomAnalysisRpc>(domAnalysisWorker);

  const screenshotWorker = new Worker(
    new URL("@tinker/workers/screenshot-postprocess.worker", import.meta.url),
    { type: "module" },
  );
  const screenshotPostprocess = wrapWorker<ScreenshotPostprocessRpc>(screenshotWorker);

  const classifier = new ElementClassifier({
    classifyRemote: (serialized) => domAnalysis.rpc.classify(serialized),
    serialize: serializeDom,
  });
  const highlighter = new Highlighter({ host: overlayHost.root });
  const hoverMorph = new HoverMorphController();
  const editorPanel = createEditorPanelPlaceholder(overlayHost.root);
  const elementScreenshotter = new ElementScreenshotter({
    bus,
    cropRemote: (args) => screenshotPostprocess.rpc.crop(args),
  });
  const smartInspector = new SmartInspector({
    classifier,
    highlighter,
    hoverMorph,
    editorPanel,
    elementScreenshotter,
    injector,
    modStore,
    getOverlayHost: () => overlayHost.root,
  });

  const toastHost = createToastHost({ root: overlayHost.root, bus });
  const keepalive = createContentKeepalivePort(browserAdapter);

  registerContentHandlers({
    bus,
    injector,
    diagnostics,
    smartInspector,
    toastHost,
    keepalive,
  });

  return {
    injector,
    persistence,
    smartInspector,
    start: () => bus.start(),
  };
}
