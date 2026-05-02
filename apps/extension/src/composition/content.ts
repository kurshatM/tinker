// Content-script composition root.
// Wires the content-side graph: BrowserAdapter -> MessageBus, Injector,
// ModStore, Persistence, Diagnostics, ToastHost, KeepalivePort, then
// registers the message router. Smart Inspect wiring stays a stub-skeleton
// per the user's deferral.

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
  Highlighter,
  HoverMorphController,
  SmartInspector,
} from "@tinker/inspectors";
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

  // Smart Inspect skeleton — bodies are stubs (deferred per user). The object
  // graph is still wired so the message router can call activate/deactivate
  // without crashing; the stubs are no-ops.
  const overlayHost = createOverlayHost();
  const classifier = new ElementClassifier({
    classifyRemote: async () => [],
    serialize: () => "",
  });
  const highlighter = new Highlighter({ host: overlayHost.root });
  const hoverMorph = new HoverMorphController();
  const smartInspector = new SmartInspector({
    classifier,
    highlighter,
    hoverMorph,
    promptOverlay: {
      open: () => undefined,
      close: () => undefined,
      onSubmit: () => undefined,
    },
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
