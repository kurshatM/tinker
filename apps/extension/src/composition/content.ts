// Content-script composition root.
// Wires the content-side graph: BrowserAdapter -> MessageBus, Injector,
// ModStore, Persistence, Diagnostics, ToastHost, KeepalivePort, Smart
// Inspect, then registers the message router. Smart Inspect classification
// and screenshot cropping run on the main thread (no Web Workers) — the
// page sizes the feature targets are well below where threading would help,
// and shipping zero extra worker chunks dodges a class of MV3 bundling
// hazards.

import {
  BackgroundActions,
  DomDiagnostics,
  DomInjector,
  LocalStorageModStore,
  Mv2BrowserAdapter,
  Mv3BrowserAdapter,
  ReinjectOnLoad,
  TypedMessageBus,
  injectScriptTag,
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
import { classifyJson } from "@tinker/workers";
import { createContentKeepalivePort } from "../content/keepalive-port.js";
import { cropElement } from "../content/crop-element.js";
import {
  MAX_POLICY_PAGE_HTML_CHARS,
  registerContentHandlers,
} from "../content/message-handlers.js";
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
  // Store builds (`wxt zip`) never run model-generated JavaScript: AMO and the
  // Chrome Web Store ban remote code. TINKER_STORE_BUILD is a build-time
  // constant, so in a store build injectScriptTag is unreferenced and the
  // bundler leaves the <script> path out of content.js entirely.
  const injector = new DomInjector(
    import.meta.env.TINKER_STORE_BUILD ? {} : { runScript: injectScriptTag },
  );
  const modStore = new LocalStorageModStore({ browserAdapter });
  const persistence = new ReinjectOnLoad({
    modStore,
    injector,
    getLocation: () => ({ hostname: location.hostname, href: location.href }),
    authorizeMod: async (mod) => {
      const pageUrl = location.href;
      const pageHtml = document.documentElement?.outerHTML ?? "";
      const response =
        (await bus.sendToBackground({
          action: BackgroundActions.ReviewStoredMod,
          mod,
          pageUrl,
          pageHtml: pageHtml.slice(0, MAX_POLICY_PAGE_HTML_CHARS),
          pageHtmlTruncated: pageHtml.length > MAX_POLICY_PAGE_HTML_CHARS,
        })) ?? {
          allowed: false,
          reason: "The background policy reviewer did not respond.",
        };
      if (
        response.allowed &&
        (location.href !== pageUrl || document.documentElement?.outerHTML !== pageHtml)
      ) {
        return {
          allowed: false,
          reason: "The page changed while its security review was running.",
        };
      }
      return response;
    },
  });

  // Diagnostics needs the runtime-error array — install a global listener
  // here and feed it back via deps.getCapturedErrors.
  const capturedErrors: string[] = [];
  window.addEventListener("error", (e) => {
    capturedErrors.push(`${e.message} at ${e.filename}:${e.lineno}`);
  });
  const diagnostics = new DomDiagnostics({ getCapturedErrors: () => capturedErrors });

  const overlayHost = createOverlayHost();

  const classifier = new ElementClassifier({
    classifyRemote: async (serialized) => classifyJson(serialized),
    serialize: serializeDom,
  });
  const highlighter = new Highlighter({ host: overlayHost.root });
  const hoverMorph = new HoverMorphController();
  const elementScreenshotter = new ElementScreenshotter({
    bus,
    cropRemote: async (args) => cropElement(args.rect, args.dataUrl),
  });
  const smartInspector = new SmartInspector({
    classifier,
    highlighter,
    hoverMorph,
    elementScreenshotter,
    injector,
    modStore,
    bus,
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
