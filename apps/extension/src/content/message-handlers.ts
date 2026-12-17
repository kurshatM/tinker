// Content-script message handler registrations.
// Wires every ContentActions verb to the resolved adapters from wireContent.
// Mirrors v1 src/content/main.js's onMessage switch, but typed via the bus.

import {
  ContentActions,
  type IDiagnostics,
  type IInjector,
  type IInspector,
  type IMessageBus,
  type ModRecord,
} from "@tinker/core";
import { buildSnapshot } from "@tinker/workers";
import { buildSerializedDom } from "./build-serialized-dom.js";
import { cropElement } from "./crop-element.js";

export const MAX_POLICY_PAGE_HTML_CHARS = 200_000;

export interface ToastHost {
  showConfirm(modId: string, message?: string): void;
  showSpinner(message: string): void;
  remove(): void;
}

export interface ContentKeepalive {
  open(): void;
  close(): void;
}

export interface RegisterContentHandlersDeps {
  bus: IMessageBus;
  injector: IInjector;
  diagnostics: IDiagnostics;
  smartInspector: IInspector;
  /** Show/hide the in-page toast components (mounted into a shadow root). */
  toastHost: ToastHost;
  keepalive: ContentKeepalive;
}

export function registerContentHandlers(deps: RegisterContentHandlersDeps): void {
  const { bus, injector, diagnostics, smartInspector, toastHost, keepalive } = deps;

  // Snapshot — main-thread DOM walk + pure heuristic.
  bus.on(ContentActions.GetSnapshot, () => {
    const serialized = buildSerializedDom();
    const snapshot = buildSnapshot(serialized);
    const html = document.documentElement?.outerHTML ?? "";
    return {
      snapshot: JSON.stringify(snapshot),
      pageUrl: location.href,
      pageHtml: html.slice(0, MAX_POLICY_PAGE_HTML_CHARS),
      pageHtmlTruncated: html.length > MAX_POLICY_PAGE_HTML_CHARS,
    };
  });

  bus.on(ContentActions.GetDiagnostics, () => diagnostics.gather());

  bus.on(ContentActions.GetModStatus, (req) => {
    const tagged = Array.from(document.querySelectorAll("[data-pageforge-id]")).filter(
      (element) => element.getAttribute("data-pageforge-id") === req.modId,
    );
    return {
      stylesAttached: tagged.some((element) => element.tagName.toLowerCase() === "style"),
      scriptsAttached: tagged.some((element) => element.tagName.toLowerCase() === "script"),
    };
  });

  bus.on(ContentActions.Inject, (req) => {
    injector.inject(req.mod as Pick<ModRecord, "id" | "css" | "js">);
    return { ok: true as const };
  });

  bus.on(ContentActions.RemoveMod, (req) => {
    injector.remove(req.modId);
    return { ok: true as const };
  });

  bus.on(ContentActions.GetModifiedElements, (req) => ({
    elements: diagnostics.getModifiedElements(req.css),
  }));

  bus.on(ContentActions.CropElement, async (req) => ({
    croppedDataUrl: await cropElement(req.rect, req.screenshotDataUrl),
  }));

  bus.on(ContentActions.ShowConfirmToast, (req) => {
    toastHost.showConfirm(req.modId, req.message);
    return { ok: true as const };
  });

  bus.on(ContentActions.ShowFixingSpinner, (req) => {
    toastHost.showSpinner(req.message);
    return { ok: true as const };
  });

  bus.on(ContentActions.RemoveConfirmToast, () => {
    toastHost.remove();
    return { ok: true as const };
  });

  bus.on(ContentActions.OpenKeepalive, () => {
    keepalive.open();
    return { ok: true as const };
  });

  bus.on(ContentActions.CloseKeepalive, () => {
    keepalive.close();
    return { ok: true as const };
  });

  bus.on(ContentActions.ActivateSmartInspect, async () => {
    await smartInspector.activate({
      tabId: 0,
      url: location.href,
      hostname: location.hostname,
      scope: "page",
      storageKey: "",
      existingPrompts: [],
      modelOverride: "auto",
      modeOverride: "verified",
      prompt: "",
    });
    return { ok: true as const };
  });

  bus.on(ContentActions.DeactivateSmartInspect, async () => {
    await smartInspector.deactivate();
    return { ok: true as const };
  });
}
