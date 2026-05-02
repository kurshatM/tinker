// SmartInspector — implements IInspector for the manual element-overlay mode.
// Lifecycle:
//   activate ->
//     classifier.classify(document)        (off main thread via worker)
//     highlighter.render(elements)
//     hoverMorph.attach(shadowHost) + onmousemove tracking
//     promptOverlay listens for click-on-element; opens anchored popup
//   deactivate ->
//     highlighter.clear, hoverMorph.detach, promptOverlay.close.

import type {
  IElementClassifier,
  IHighlighter,
  IHoverMorph,
  IInjector,
  IInspector,
  IModStore,
  IPromptOverlay,
  InspectorActivationContext,
} from "@tinker/core";

export interface SmartInspectorDeps {
  classifier: IElementClassifier;
  highlighter: IHighlighter;
  hoverMorph: IHoverMorph;
  promptOverlay: IPromptOverlay;
  injector: IInjector;
  modStore: IModStore;
  /** Returns the shadow root the overlay UI should render into. */
  getOverlayHost: () => ShadowRoot | HTMLElement;
}

export class SmartInspector implements IInspector {
  readonly id = "smart" as const;
  private active = false;

  constructor(protected readonly _deps: SmartInspectorDeps) {}

  async activate(_ctx: InspectorActivationContext): Promise<void> {
    // TODO:
    //   classifier.classify(document) -> highlighter.render
    //   hoverMorph.attach(host); on mousemove, find element under cursor, setTarget
    //   promptOverlay.onSubmit(({prompt, selector}) => persist + injector.inject)
    //   reposition on scroll/resize (rAF-throttled)
    void this.active;
  }

  async deactivate(): Promise<void> {
    // TODO: clear, detach, close.
  }

  isActive(): boolean {
    return this.active;
  }
}
