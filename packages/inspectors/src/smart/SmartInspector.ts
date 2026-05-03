// SmartInspector — implements IInspector for the manual element-overlay
// mode. On activate it classifies the page, paints the tint overlay,
// attaches the hover-morph border, and listens for pointermove/click.
// Clicking an element captures a screenshot of it and opens the editor
// panel. On deactivate every observer, listener, frame, and overlay node
// is released.

import type {
  ClassifiedElement,
  CssJsEdit,
  ElementHandle,
  IEditorPanel,
  IElementClassifier,
  IElementScreenshotter,
  IHighlighter,
  IHoverMorph,
  IInjector,
  IInspector,
  IModStore,
  InspectorActivationContext,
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
  editorPanel: IEditorPanel;
  elementScreenshotter: IElementScreenshotter;
  injector: IInjector;
  modStore: IModStore;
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
    this.latestElements = await this._deps.classifier.classify(document);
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
    this._deps.editorPanel.close();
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
    const fresh = await this._deps.classifier.classify(document);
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
    let screenshot: Blob;
    try {
      screenshot = await this._deps.elementScreenshotter.capture(target);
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
    // MIT Licensed code should be implemented here.
    // Click-to-editor opening animation. The vendor `editor-panel` slot
    // wraps `open()` in a slide-in transition; the placeholder mounts
    // statically in its final position. Receives: (Blob, ElementHandle,
    // (CssJsEdit) => void). Returns: void. Side effect: mounts the panel
    // into the overlay host.
    this._deps.editorPanel.open(screenshot, handle, (edit) => this.applyEdit(edit));
  }

  private applyEdit(edit: CssJsEdit): void {
    // Placeholder behavior: log the edit so developers can confirm the seam
    // fires. When the MIT editor-panel is integrated, replace this body with
    // the real apply-and-persist logic against `_deps.injector` and
    // `_deps.modStore`. Keeping the placeholder a no-op (other than logging)
    // means the inspector never half-applies an edit it cannot persist.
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
