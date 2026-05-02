// Web Worker entry — screenshot post-processing.
// Hosts: cropping (used by Sharpening) and downscaling (used to shrink
// screenshots below Anthropic's /v1/messages image-size limits).
//
// OffscreenCanvas is required. Workers in MV3 service-worker contexts cannot
// host OffscreenCanvas — this worker is spawned from the *content script*,
// not the background, and Comlink-bridged to the background by the smart
// inspector / sharpening adapter when needed.

import type { ScreenshotPostprocessRpc } from "./rpc/comlink-types.js";

const api: ScreenshotPostprocessRpc = {
  crop(_args) {
    // TODO: createImageBitmap(blob) -> drawImage on OffscreenCanvas of cropped
    // size -> convertToBlob -> base64 dataURL. Match v1's `cropElement` math
    // (rect * devicePixelRatio).
    return Promise.resolve(null);
  },
  downscale(_args) {
    // TODO: createImageBitmap -> resize via OffscreenCanvas -> base64 dataURL.
    return Promise.resolve("");
  },
};

// TODO: Comlink.expose(api);
void api;
