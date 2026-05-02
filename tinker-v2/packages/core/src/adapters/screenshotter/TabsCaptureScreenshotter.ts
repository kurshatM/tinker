// TabsCaptureScreenshotter — IScreenshotter that uses captureVisibleTab from
// the background and forwards crop requests to the active content script
// (cropping requires a canvas, which only exists in a tab context).

import type { BoundingRect } from "../../messages/types.js";
import { ContentActions } from "../../messages/actions.js";
import type { IBrowserAdapter } from "../../ports/IBrowserAdapter.js";
import type { IScreenshotter } from "../../ports/IScreenshotter.js";

export interface TabsCaptureScreenshotterDeps {
  browserAdapter: IBrowserAdapter;
  /** The tab to forward crop requests into. */
  getActiveTabId: () => number | null;
}

export class TabsCaptureScreenshotter implements IScreenshotter {
  constructor(protected readonly _deps: TabsCaptureScreenshotterDeps) {}

  captureVisible(): Promise<string> {
    // TODO: deps.browserAdapter.captureVisibleTab().
    return Promise.resolve("");
  }

  async crop(_rect: BoundingRect, _screenshotDataUrl: string): Promise<string | null> {
    // TODO: deps.browserAdapter.sendToTab(tabId, {
    //   action: ContentActions.CropElement, rect, screenshotDataUrl,
    // }).
    void ContentActions.CropElement; // touch the import so the stub typechecks.
    return null;
  }
}
