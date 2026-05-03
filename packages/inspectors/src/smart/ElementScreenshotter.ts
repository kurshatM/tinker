// ElementScreenshotter — content-side IElementScreenshotter. Asks the
// background to capture the visible tab via the typed bus, then forwards
// the capture and the target's rect to the screenshot post-process worker
// for cropping. Returns the cropped PNG as a Blob ready for IEditorPanel.

import {
  BackgroundActions,
  type IElementScreenshotter,
  type IMessageBus,
} from "@tinker/core";
import type { ScreenshotPostprocessRpc } from "@tinker/workers";

export interface ElementScreenshotterDeps {
  bus: IMessageBus;
  /** Comlink-wrapped `crop` from the screenshot-postprocess worker. */
  cropRemote: ScreenshotPostprocessRpc["crop"];
}

export class ElementScreenshotter implements IElementScreenshotter {
  constructor(protected readonly _deps: ElementScreenshotterDeps) {}

  async capture(target: Element): Promise<Blob> {
    const rect = target.getBoundingClientRect();
    const response = await this._deps.bus.sendToBackground({
      action: BackgroundActions.CaptureVisibleTab,
    });
    if (!response) {
      throw new Error("CaptureVisibleTab returned no response.");
    }
    if ("error" in response) {
      throw new Error(`CaptureVisibleTab failed: ${response.error}`);
    }
    const cropped = await this._deps.cropRemote({
      dataUrl: response.dataUrl,
      rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
      devicePixelRatio: window.devicePixelRatio || 1,
    });
    if (!cropped) {
      throw new Error("Element crop returned null (rect outside captured area?).");
    }
    const fetched = await fetch(cropped);
    return await fetched.blob();
  }
}
