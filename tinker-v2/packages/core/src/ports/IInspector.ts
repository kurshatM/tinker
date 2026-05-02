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
