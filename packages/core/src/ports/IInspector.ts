// IInspector — the contract both AiInspector and SmartInspector implement.
// Future inspectors (e.g. RecordingInspector) plug in by satisfying this.
// Call sites (popup, message router) depend only on IInspector — never on the
// concrete classes. This is the Open/Closed seam from the brief.

import type { InspectorMode, ModelOverride } from "../models/types.js";

export interface InspectorActivationContext {
  tabId: number;
  url: string;
  hostname: string;
  scope: "page" | "domain";
  storageKey: string;
  existingPrompts: string[];
  modelOverride: ModelOverride;
  modeOverride: InspectorMode;

  /**
   * The user's natural-language ask. Required for AiInspector; SmartInspector
   * ignores it (the prompt is captured later via the anchored popup).
   */
  prompt: string;

  /**
   * Pre-fetched DOM snapshot (the JSON string the model is fed). Required for
   * AiInspector; SmartInspector ignores it. Optional so callers that don't
   * have a snapshot at activation time (e.g. SmartInspector wiring) don't
   * have to fabricate one.
   */
  domSnapshot?: string;
  /** Raw page HTML for policy review before injection. */
  pageHtml?: string;
  /** True when pageHtml was capped; security review must fail closed. */
  pageHtmlTruncated?: boolean;
}

export interface IInspector {
  /** Stable id so the popup can pick which inspector to launch. */
  readonly id: "ai" | "smart" | (string & {});

  /** Begin an inspection session. Implementations decide what "begin" means. */
  activate(ctx: InspectorActivationContext): Promise<void>;

  /** Tear down — remove overlays, abort jobs, close popups. */
  deactivate(): Promise<void>;

  /** Allow the popup to know whether this inspector is currently running. */
  isActive(): boolean;
}
