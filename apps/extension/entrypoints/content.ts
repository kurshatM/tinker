// wxt content-script entrypoint.
// Matches `<all_urls>` at `document_idle` (same as v1). The composition root
// builds the graph; this file is the seam wxt's manifest generator looks at.

import { defineContentScript } from "wxt/utils/define-content-script";
import { wireContent } from "../src/composition/index.js";

const INTERNAL_URL_RE = /^(about:|chrome:|moz-extension:|chrome-extension:)/;

export default defineContentScript({
  matches: ["<all_urls>"],
  runAt: "document_idle",
  main(_ctx) {
    if (INTERNAL_URL_RE.test(location.href)) return;

    const wiring = wireContent({
      manifestVersion: (import.meta.env.MANIFEST_VERSION ?? 3) as 2 | 3,
      preferVendorSlots: false,
    });
    wiring.start();
    void wiring.persistence.loadAndInject().catch((err) => {
      console.error("[Tinker] Saved modifications could not be reviewed:", err);
    });
  },
});
