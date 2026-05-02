// Main-thread crop helper used by the CropElement message handler.
// Direct port of v1 src/content/diagnostics.js cropElement.
//
// The screenshot post-processing worker has an OffscreenCanvas-based crop
// too (in @tinker/workers/screenshot-postprocess.worker), but using it
// requires bundling a worker file into the content script. For v2 layer
// 8 we keep the simpler main-thread path; switch to the worker later if
// sharpening becomes hot enough to warrant it.

import type { BoundingRect } from "@tinker/core";

export function cropElement(
  rect: BoundingRect,
  screenshotDataUrl: string,
): Promise<string | null> {
  return new Promise((resolve) => {
    if (!screenshotDataUrl?.startsWith("data:image/png;base64,")) {
      resolve(null);
      return;
    }

    const dpr = window.devicePixelRatio || 1;
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement("canvas");
      const cropX = Math.round(rect.x * dpr);
      const cropY = Math.round(rect.y * dpr);
      const cropW = Math.round(rect.width * dpr);
      const cropH = Math.round(rect.height * dpr);
      if (cropW <= 0 || cropH <= 0) {
        resolve(null);
        return;
      }
      canvas.width = cropW;
      canvas.height = cropH;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        resolve(null);
        return;
      }
      ctx.drawImage(img, cropX, cropY, cropW, cropH, 0, 0, cropW, cropH);
      resolve(canvas.toDataURL("image/png"));
    };
    img.onerror = () => resolve(null);
    img.src = screenshotDataUrl;
  });
}
