// TabsCaptureScreenshotter — IScreenshotter that uses captureVisibleTab from
// the background and forwards crop requests to the active content script
// (cropping requires a canvas, which only exists in a tab context).

import { ContentActions } from "../../messages/actions.js";
import type { BoundingRect } from "../../messages/types.js";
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
    return this._deps.browserAdapter.captureVisibleTab();
  }

  async crop(rect: BoundingRect, screenshotDataUrl: string): Promise<string | null> {
    const tabId = this._deps.getActiveTabId();
    if (tabId === null) return null;
    const response = await this._deps.browserAdapter.sendToTab<{
      croppedDataUrl: string | null;
    }>(tabId, {
      action: ContentActions.CropElement,
      rect,
      screenshotDataUrl,
    });
    return response?.croppedDataUrl ?? null;
  }
}
