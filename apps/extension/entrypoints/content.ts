// wxt content-script entrypoint.
// Matches `<all_urls>` at `document_idle` (same as v1). The composition root
// builds the graph; this file is the seam wxt's manifest generator looks at.

import { defineContentScript } from "wxt/sandbox";
import { wireContent } from "../src/composition/index.js";

export default defineContentScript({
  matches: ["<all_urls>"],
  runAt: "document_idle",
  main(_ctx) {
    // TODO: skip on internal browser URLs (about:, chrome:, moz-extension:, chrome-extension:).
    const wiring = wireContent({
      manifestVersion: (import.meta.env.MANIFEST_VERSION ?? 3) as 2 | 3,
      preferVendorSlots: true,
    });
    void wiring.persistence.loadAndInject();
    wiring.start();
  },
});
