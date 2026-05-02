// Web Worker entry — screenshot post-processing.
// Hosts: cropping (used by Sharpening) and downscaling.
//
// OffscreenCanvas is required. Workers in MV3 service-worker contexts cannot
// host OffscreenCanvas — this worker is spawned from the *content script*,
// not the background, and Comlink-bridged to the background by the smart
// inspector / sharpening adapter when needed.

import * as Comlink from "comlink";
import type { ScreenshotPostprocessRpc } from "./rpc/comlink-types.js";

async function dataUrlToBitmap(dataUrl: string): Promise<ImageBitmap | null> {
  if (!dataUrl.startsWith("data:image/")) return null;
  const response = await fetch(dataUrl);
  const blob = await response.blob();
  return createImageBitmap(blob);
}

async function bitmapToPngDataUrl(bitmap: ImageBitmap): Promise<string> {
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("OffscreenCanvas 2D context unavailable.");
  ctx.drawImage(bitmap, 0, 0);
  const blob = await canvas.convertToBlob({ type: "image/png" });
  return blobToDataUrl(blob);
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error("FileReader error"));
    reader.readAsDataURL(blob);
  });
}

const api: ScreenshotPostprocessRpc = {
  async crop({ dataUrl, rect, devicePixelRatio }) {
    const bitmap = await dataUrlToBitmap(dataUrl);
    if (!bitmap) return null;
    const dpr = devicePixelRatio || 1;
    const cropX = Math.round(rect.x * dpr);
    const cropY = Math.round(rect.y * dpr);
    const cropW = Math.round(rect.width * dpr);
    const cropH = Math.round(rect.height * dpr);
    if (cropW <= 0 || cropH <= 0) {
      bitmap.close();
      return null;
    }
    const canvas = new OffscreenCanvas(cropW, cropH);
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      bitmap.close();
      return null;
    }
    ctx.drawImage(bitmap, cropX, cropY, cropW, cropH, 0, 0, cropW, cropH);
    bitmap.close();
    const blob = await canvas.convertToBlob({ type: "image/png" });
    return blobToDataUrl(blob);
  },

  async downscale({ dataUrl, maxEdge }) {
    const bitmap = await dataUrlToBitmap(dataUrl);
    if (!bitmap) return dataUrl;
    const longest = Math.max(bitmap.width, bitmap.height);
    if (longest <= maxEdge) {
      const out = await bitmapToPngDataUrl(bitmap);
      bitmap.close();
      return out;
    }
    const scale = maxEdge / longest;
    const w = Math.round(bitmap.width * scale);
    const h = Math.round(bitmap.height * scale);
    const canvas = new OffscreenCanvas(w, h);
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      bitmap.close();
      return dataUrl;
    }
    ctx.drawImage(bitmap, 0, 0, w, h);
    bitmap.close();
    const blob = await canvas.convertToBlob({ type: "image/png" });
    return blobToDataUrl(blob);
  },
};

Comlink.expose(api);
