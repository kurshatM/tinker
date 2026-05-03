// SmartInspector — implements IInspector for the manual element-overlay
// mode. On activate it classifies the page, paints the tint overlay,
// attaches the hover-morph border, and listens for pointermove/click.
// Clicking an element captures a screenshot of it and posts a
// `BackgroundActions.OpenSmartEditor` so the background can open the
// editor in a new tab. On deactivate every observer, listener, frame,
// and overlay node is released.

import {
  BackgroundActions,
  type ClassifiedElement,
  type CssJsEdit,
  type ElementHandle,
  type IElementClassifier,
  type IElementScreenshotter,
  type IHighlighter,
  type IHoverMorph,
  type IInjector,
  type IInspector,
  type IMessageBus,
  type IModStore,
  type InspectorActivationContext,
} from "@tinker/core";
import { groupAncestor } from "./group-mode.js";
import { selectorFor } from "./serialize-dom.js";

const RECLASSIFY_DEBOUNCE_MS = 150;
const POINTER_FRAME_KEY = "pointer";
const LAYOUT_FRAME_KEY = "layout";

export interface SmartInspectorDeps {
  classifier: IElementClassifier;
  highlighter: IHighlighter;
  hoverMorph: IHoverMorph;
  elementScreenshotter: IElementScreenshotter;
  injector: IInjector;
  modStore: IModStore;
  /** Typed bus used to ask the background to open the editor tab. */
  bus: IMessageBus;
  /** Returns the shadow root the overlay UI should render into. */
  getOverlayHost: () => ShadowRoot | HTMLElement;
}

interface TrackedListener {
  target: EventTarget;
  type: string;
  handler: EventListenerOrEventListenerObject;
  options: boolean | AddEventListenerOptions | undefined;
}

export class SmartInspector implements IInspector {
  readonly id = "smart" as const;

  private active = false;
  private context: InspectorActivationContext | null = null;
  private latestElements: ClassifiedElement[] = [];
  private currentHoverTarget: Element | null = null;
  private mutationObserver: MutationObserver | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private mutationDebounceTimer: ReturnType<typeof setTimeout> | null = null;
  private pendingFrames = new Map<string, number>();
  private listeners: TrackedListener[] = [];

  constructor(protected readonly _deps: SmartInspectorDeps) {}

  async activate(ctx: InspectorActivationContext): Promise<void> {
    if (this.active) return;
    this.active = true;
    this.context = ctx;
    const host = this._deps.getOverlayHost();
    try {
      this.latestElements = await this._deps.classifier.classify(document);
    } catch (err) {
      console.error("[Tinker] Smart Inspect classify failed:", err);
      this.latestElements = [];
    }
    if (!this.active) return;
    this._deps.highlighter.render(this.latestElements);
    this._deps.hoverMorph.attach(host);
    this.installPointerTracking();
    this.installClickHandler();
    this.installMutationObserver();
    this.installLayoutObservers();
  }

  async deactivate(): Promise<void> {
    if (!this.active) return;
    this.active = false;
    this.context = null;
    this.removeAllListeners();
    this.cancelAllFrames();
    if (this.mutationDebounceTimer !== null) {
      clearTimeout(this.mutationDebounceTimer);
      this.mutationDebounceTimer = null;
    }
    if (this.mutationObserver) {
      this.mutationObserver.disconnect();
      this.mutationObserver = null;
    }
    if (this.resizeObserver) {
      this.resizeObserver.disconnect();
      this.resizeObserver = null;
    }
    this._deps.hoverMorph.detach();
    this._deps.highlighter.clear();
    this.latestElements = [];
    this.currentHoverTarget = null;
  }

  isActive(): boolean {
    return this.active;
  }

  private installPointerTracking(): void {
    const handler = (event: Event) => {
      const pointer = event as PointerEvent;
      this.scheduleFrame(POINTER_FRAME_KEY, () => {
        this.updateHoverTarget(pointer.clientX, pointer.clientY);
      });
    };
    this.addListener(document, "pointermove", handler);
  }

  private installClickHandler(): void {
    const handler = (event: Event) => {
      const click = event as MouseEvent;
      const target = this.resolveTarget(click.clientX, click.clientY);
      if (!target) return;
      click.preventDefault();
      click.stopPropagation();
      void this.openEditorFor(target);
    };
    this.addListener(document, "click", handler, true);
  }

  private installMutationObserver(): void {
    this.mutationObserver = new MutationObserver(() => {
      if (this.mutationDebounceTimer !== null) {
        clearTimeout(this.mutationDebounceTimer);
      }
      this.mutationDebounceTimer = setTimeout(() => {
        this.mutationDebounceTimer = null;
        void this.reclassify();
      }, RECLASSIFY_DEBOUNCE_MS);
    });
    this.mutationObserver.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      characterData: true,
    });
  }

  private installLayoutObservers(): void {
    const onLayoutChange = () => {
      this.scheduleFrame(LAYOUT_FRAME_KEY, () => {
        this._deps.highlighter.reposition();
        this.refreshHoverBounds();
      });
    };
    this.resizeObserver = new ResizeObserver(onLayoutChange);
    this.resizeObserver.observe(document.documentElement);
    this.addListener(window, "scroll", onLayoutChange, { passive: true });
    this.addListener(window, "resize", onLayoutChange);
  }

  private async reclassify(): Promise<void> {
    if (!this.active) return;
    let fresh: ClassifiedElement[] = [];
    try {
      fresh = await this._deps.classifier.classify(document);
    } catch (err) {
      console.error("[Tinker] Smart Inspect reclassify failed:", err);
      return;
    }
    if (!this.active) return;
    this.latestElements = fresh;
    this._deps.highlighter.update(fresh);
  }

  private updateHoverTarget(clientX: number, clientY: number): void {
    const target = this.resolveTarget(clientX, clientY);
    if (target === this.currentHoverTarget) return;
    this.currentHoverTarget = target;
    if (!target) {
      this._deps.hoverMorph.setTarget(null);
      return;
    }
    const rect = target.getBoundingClientRect();
    this._deps.hoverMorph.setTarget({
      rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
    });
  }

  private refreshHoverBounds(): void {
    if (!this.currentHoverTarget) return;
    const rect = this.currentHoverTarget.getBoundingClientRect();
    this._deps.hoverMorph.setTarget({
      rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
    });
  }

  private resolveTarget(clientX: number, clientY: number): Element | null {
    const immediate = document.elementFromPoint(clientX, clientY);
    if (!immediate) return null;
    if (this.isOverlayInternal(immediate)) return null;
    return groupAncestor(immediate);
  }

  private isOverlayInternal(el: Element): boolean {
    return el.closest("[data-tinker-overlay]") !== null;
  }

  private async openEditorFor(target: Element): Promise<void> {
    let blob: Blob;
    try {
      blob = await this._deps.elementScreenshotter.capture(target);
    } catch (err) {
      console.warn("[Tinker] Smart Inspect screenshot capture failed:", err);
      return;
    }
    if (!this.active) return;
    const rect = target.getBoundingClientRect();
    const handle: ElementHandle = {
      selector: selectorFor(target),
      rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
    };
    let dataUrl: string;
    try {
      dataUrl = await blobToDataUrl(blob);
    } catch (err) {
      console.warn("[Tinker] Smart Inspect data URL conversion failed:", err);
      return;
    }
    const response = await this._deps.bus.sendToBackground({
      action: BackgroundActions.OpenSmartEditor,
      dataUrl,
      selector: handle.selector,
      rect: handle.rect,
    });
    if (response && "error" in response) {
      console.warn("[Tinker] Smart Inspect editor open failed:", response.error);
    }
  }

  applyEdit(edit: CssJsEdit): void {
    // Hook for runtime messages coming from the editor tab. Not yet wired
    // through the bus; the editor's confirm flow will land here once the
    // partner's vendored panel emits CssJsEdit objects back to this tab.
    const hostname = this.context?.hostname ?? "(unknown host)";
    console.info(`[Tinker] Smart Inspect edit emitted on ${hostname} (placeholder):`, edit);
  }

  private scheduleFrame(key: string, fn: () => void): void {
    const pending = this.pendingFrames.get(key);
    if (pending !== undefined) cancelAnimationFrame(pending);
    const handle = requestAnimationFrame(() => {
      this.pendingFrames.delete(key);
      fn();
    });
    this.pendingFrames.set(key, handle);
  }

  private cancelAllFrames(): void {
    for (const handle of this.pendingFrames.values()) cancelAnimationFrame(handle);
    this.pendingFrames.clear();
  }

  private addListener(
    target: EventTarget,
    type: string,
    handler: EventListenerOrEventListenerObject,
    options?: boolean | AddEventListenerOptions,
  ): void {
    target.addEventListener(type, handler, options);
    this.listeners.push({ target, type, handler, options });
  }

  private removeAllListeners(): void {
    for (const { target, type, handler, options } of this.listeners) {
      target.removeEventListener(type, handler, options);
    }
    this.listeners = [];
  }
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error("FileReader error"));
    reader.readAsDataURL(blob);
  });
}
