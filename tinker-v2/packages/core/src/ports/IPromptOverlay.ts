// IPromptOverlay — the anchored prompt popup that appears when a user clicks
// an element in Smart Inspect. Default impl is the
// `packages/vendor/prompt-overlay/` slot.

export interface PromptOverlayAnchor {
  /** Page-coordinate rect to anchor against. */
  rect: { x: number; y: number; width: number; height: number };
}

export interface PromptOverlaySubmit {
  prompt: string;
  /** The selector of the element the popup was anchored to. */
  selector: string;
}

export interface IPromptOverlay {
  open(anchor: PromptOverlayAnchor, selector: string): void;
  close(): void;
  /** Fired when the user submits the prompt input. */
  onSubmit(handler: (event: PromptOverlaySubmit) => void): void;
}
