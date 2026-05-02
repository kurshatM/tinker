// wxt background entrypoint.
// On Chrome MV3 wxt builds this as a service-worker-style module; on Firefox
// MV2 it becomes a persistent background page. The composition root handles
// the difference; this file is intentionally tiny.

import { defineBackground } from "wxt/sandbox";
import { wireBackground } from "../src/composition/index.js";

export default defineBackground(() => {
  // TODO: read import.meta.env.MANIFEST_VERSION; pass to wireBackground.
  const wiring = wireBackground({
    manifestVersion: (import.meta.env.MANIFEST_VERSION ?? 3) as 2 | 3,
    modelTransport: "direct",
  });
  wiring.start();
});
