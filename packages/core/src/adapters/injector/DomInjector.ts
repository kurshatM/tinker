// DomInjector — IInjector over the page DOM.
// Direct port of v1's `src/content/inject.js`. The data-* attribute name
// stays `data-pageforge-id` for backward compatibility with already-persisted
// mods that may still be in browser.storage.local from v1.

import type { ModRecord } from "../../mods/types.js";
import type { IInjector } from "../../ports/IInjector.js";

const DATA_ATTR = "data-pageforge-id";

export class DomInjector implements IInjector {
  inject(mod: Pick<ModRecord, "id" | "css" | "js">): void {
    this.remove(mod.id);
    this.forceLazyImages();

    if (mod.css) {
      const style = document.createElement("style");
      style.setAttribute(DATA_ATTR, mod.id);
      style.textContent = mod.css;
      document.head.appendChild(style);
    }

    if (mod.js) {
      const script = document.createElement("script");
      script.setAttribute(DATA_ATTR, mod.id);
      script.textContent = mod.js;
      // Append to documentElement (not head) so the script runs in page
      // context even before <body> exists. Matches v1.
      document.documentElement.appendChild(script);
    }
  }

  remove(modId: string): void {
    document.querySelectorAll(`[${DATA_ATTR}="${modId}"]`).forEach((el) => el.remove());
  }

  forceLazyImages(): void {
    document.querySelectorAll("img").forEach((img) => {
      const lazySrc =
        img.getAttribute("data-src") ??
        img.getAttribute("data-lazy-src") ??
        img.getAttribute("data-original");
      if (lazySrc && (!img.src || img.src === "" || img.src === location.href)) {
        img.src = lazySrc;
      }
      if (img.loading === "lazy") img.loading = "eager";
    });
  }
}
