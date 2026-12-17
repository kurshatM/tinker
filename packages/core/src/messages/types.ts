// Discriminated-union message types for the IMessageBus.
// Each Action gets a request payload and a response payload. The bus enforces
// `bus.send<A>(payload): Promise<MessageMap[A]["response"]>` so the
// background message router can never desync from the senders.

import type { InspectorMode, ModelOverride } from "../models/types.js";
import type { JobStatusSnapshot } from "../jobs/types.js";
import type { ModRecord } from "../mods/types.js";
import type { BackgroundActions, ContentActions, QueueActions } from "./actions.js";

export interface BoundingRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ModifiedElement {
  selector: string;
  rect: BoundingRect;
  /** Computed style summary string (font-size; color; …). */
  styles: string;
}

/**
 * Identifier for a live element that an inspector tool is acting on. The
 * selector is what gets persisted; the rect is what UI components use to
 * place panels, anchors, or borders.
 */
export interface ElementHandle {
  selector: string;
  rect: BoundingRect;
}

/**
 * A mutation an editor surface emits back to the inspector. The inspector
 * decides whether to apply it (via IInjector) and persist it (via IModStore).
 * Either field may be empty to support edit emissions that affect only one of
 * style or behavior.
 */
export interface CssJsEdit {
  selector: string;
  css?: string;
  js?: string;
}

export interface DiagnosticsSnapshot {
  brokenImages: number;
  totalImages: number;
  jsErrors: string[];
  pageforgeScriptsPresent: number;
  pageforgeStylesApplied: number;
  pageforgeScriptsApplied: number;
  bodyHeight: number;
  viewportHeight: number;
  unloadedLazyImages: number;
}

export interface LivePageReviewState {
  pageUrl: string;
  pageHtml: string;
  pageHtmlTruncated: boolean;
  screenshot: string;
  diagnostics: DiagnosticsSnapshot;
  stylesAttached: boolean | null;
  scriptsAttached: boolean | null;
}

export interface QueueEntry {
  id: string;
  prompt: string;
  scope: "page" | "domain";
  storageKey: string;
  url: string;
  hostname: string;
  tabId: number;
  modelOverride: ModelOverride;
  modeOverride: InspectorMode;
}

/**
 * Map every action to its request and response shapes. New actions must be
 * added here AND to `actions.ts` — the typed bus blows up at compile time
 * otherwise, which is exactly the point.
 */
export interface MessageMap {
  // ---- Content actions ----
  [ContentActions.GetSnapshot]: {
    request: {};
    response: {
      snapshot: string;
      pageUrl: string;
      pageHtml: string;
      pageHtmlTruncated: boolean;
    };
  };
  [ContentActions.GetDiagnostics]: { request: {}; response: DiagnosticsSnapshot };
  [ContentActions.Inject]: { request: { mod: ModRecord }; response: { ok: true } };
  [ContentActions.RemoveMod]: { request: { modId: string }; response: { ok: true } };
  [ContentActions.GetModifiedElements]: {
    request: { css: string };
    response: { elements: ModifiedElement[] };
  };
  [ContentActions.CropElement]: {
    request: { rect: BoundingRect; screenshotDataUrl: string };
    response: { croppedDataUrl: string | null };
  };
  [ContentActions.GetModStatus]: {
    request: { modId: string };
    response: { stylesAttached: boolean; scriptsAttached: boolean };
  };
  [ContentActions.ShowConfirmToast]: {
    request: { modId: string; message?: string };
    response: { ok: true };
  };
  [ContentActions.ShowFixingSpinner]: { request: { message: string }; response: { ok: true } };
  [ContentActions.RemoveConfirmToast]: { request: {}; response: { ok: true } };
  [ContentActions.ExecuteJs]: { request: { code: string }; response: { ok: true } };
  [ContentActions.OpenKeepalive]: { request: {}; response: { ok: true } };
  [ContentActions.CloseKeepalive]: { request: {}; response: { ok: true } };
  [ContentActions.ActivateSmartInspect]: { request: {}; response: { ok: true } };
  [ContentActions.DeactivateSmartInspect]: { request: {}; response: { ok: true } };

  // ---- Background actions ----
  [BackgroundActions.Generate]: {
    request: { prompt: string; domSnapshot: string; url: string; existingPrompts: string[] };
    response: { css: string; js: string } | { error: string };
  };
  [BackgroundActions.StartJob]: {
    request: {
      tabId: number;
      prompt: string;
      domSnapshot: string;
      pageHtml: string;
      pageHtmlTruncated: boolean;
      url: string;
      hostname: string;
      scope: "page" | "domain";
      storageKey: string;
      existingPrompts: string[];
      modelOverride: ModelOverride;
      modeOverride: InspectorMode;
    };
    response: { ok: true; modId: string };
  };
  [BackgroundActions.GetJobStatus]: {
    request: {};
    response: JobStatusSnapshot;
  };
  [BackgroundActions.UserConfirm]: {
    request: { confirmed: boolean };
    response: { ok: boolean; error?: string };
  };
  [BackgroundActions.ApprovePolicyConsent]: {
    request: { codeHash: string; destinations: string[] };
    response: { ok: boolean; error?: string };
  };
  [BackgroundActions.RetryWithFeedback]: {
    request: { feedback: string; tabId: number };
    response: { ok: true; modId: string };
  };
  [BackgroundActions.CancelJob]: { request: {}; response: { ok: true } };
  [BackgroundActions.TestApiKey]: {
    request: { key: string };
    response: { ok: true } | { ok: false; error: string };
  };
  [BackgroundActions.CaptureVisibleTab]: {
    request: {};
    response: { dataUrl: string } | { error: string };
  };
  [BackgroundActions.OpenSmartEditor]: {
    request: {
      /** PNG data URL of the cropped element screenshot. */
      dataUrl: string;
      /** Stable selector path of the target element. */
      selector: string;
      /** Page-coordinate bounding rect of the target. */
      rect: BoundingRect;
    };
    response: { ok: true; key: string } | { error: string };
  };
  [BackgroundActions.ReviewStoredMod]: {
    request: {
      mod: ModRecord;
      pageUrl: string;
      pageHtml: string;
      pageHtmlTruncated: boolean;
    };
    response: { allowed: boolean; reason: string };
  };

  // ---- Queue actions ----
  [QueueActions.QueueJob]: { request: Omit<QueueEntry, "id">; response: { ok: true; queueId: string } };
  [QueueActions.GetQueue]: { request: {}; response: { queue: QueueEntry[] } };
  [QueueActions.EditQueueItem]: { request: { id: string; prompt: string }; response: { ok: true } };
  [QueueActions.RemoveQueueItem]: { request: { id: string }; response: { ok: true } };
}

export type Request<A extends keyof MessageMap> = MessageMap[A]["request"] & { action: A };
export type Response<A extends keyof MessageMap> = MessageMap[A]["response"];
