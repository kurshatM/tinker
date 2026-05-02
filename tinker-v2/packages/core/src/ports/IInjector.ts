// IInjector — applies / removes a Mod's <style> + <script> in the page.
// Direct port of v1's content/inject.js, made testable via the interface.

import type { ModRecord } from "../mods/types.js";

export interface IInjector {
  inject(mod: Pick<ModRecord, "id" | "css" | "js">): void;
  remove(modId: string): void;
  /** Force-resolve lazy-loaded images before applying CSS. */
  forceLazyImages(): void;
}
