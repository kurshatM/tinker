// IScreenshotter — abstract over browser.tabs.captureVisibleTab + canvas crop.
// Lets the verifier and sharpener be tested without a real browser.

import type { BoundingRect } from "../messages/types.js";

export interface IScreenshotter {
  captureVisible(): Promise<string>;
  /** Implementations forward to the content-script canvas helper for cropping. */
  crop(rect: BoundingRect, screenshotDataUrl: string): Promise<string | null>;
}
