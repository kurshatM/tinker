// DomInjector — IInjector over the page DOM.
// Direct port of v1's `src/content/inject.js`. The data-* attribute name
// stays `data-pageforge-id` for backward compatibility with already-persisted
// mods that may still be in browser.storage.local from v1.
//
// A mod's JavaScript runs only through `runScript`. Store builds don't pass it
// (AMO and the Chrome Web Store ban executing remotely generated code), so they
// apply CSS only; see apps/extension/wxt.config.ts.

import type { ModRecord } from "../../mods/types.js";
import type { IInjector } from "../../ports/IInjector.js";

const DATA_ATTR = "data-pageforge-id";

export interface DomInjectorOptions {
  /**
   * Runs a mod's JavaScript in the page, e.g. `injectScriptTag`. Without it,
   * JavaScript is skipped with a console note and only the CSS is applied.
   */
  runScript?: (modId: string, js: string) => void;
}

export class DomInjector implements IInjector {
  private readonly runScript: DomInjectorOptions["runScript"];

  constructor(opts: DomInjectorOptions = {}) {
    this.runScript = opts.runScript;
  }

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
      if (this.runScript) {
        this.runScript(mod.id, mod.js);
      } else {
        console.info(
          `[Tinker] Mod ${mod.id}: its JavaScript was not run. This build applies CSS only.`,
        );
      }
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

/**
 * Runs a mod's JavaScript by appending a <script> to the page (v1 behavior).
 * Kept out of DomInjector so a build that never references it drops it.
 */
export function injectScriptTag(modId: string, js: string): void {
  const script = document.createElement("script");
  script.setAttribute(DATA_ATTR, modId);
  script.textContent = js;
  // Append to documentElement (not head) so the script runs in page
  // context even before <body> exists. Matches v1.
  document.documentElement.appendChild(script);
}
