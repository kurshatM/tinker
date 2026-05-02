// DomInjector — IInjector over the page DOM.
// Direct port of v1's `content/inject.js`: removes any prior <style|script>
// nodes tagged with the same `data-pageforge-id`, force-loads lazy images,
// then inserts new <style> + <script>.

import type { ModRecord } from "../../mods/types.js";
import type { IInjector } from "../../ports/IInjector.js";

export class DomInjector implements IInjector {
  inject(_mod: Pick<ModRecord, "id" | "css" | "js">): void {
    // TODO: remove old, forceLazyImages(), append <style>, append <script> to document.documentElement.
  }

  remove(_modId: string): void {
    // TODO: querySelectorAll(`[data-pageforge-id="${modId}"]`).forEach(el => el.remove())
  }

  forceLazyImages(): void {
    // TODO: walk every <img>, copy data-src/data-lazy-src/data-original to .src,
    // demote loading="lazy" to "eager".
  }
}
