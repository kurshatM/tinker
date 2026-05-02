// Creates and manages the in-page shadow root the toast/spinner/smart-inspect
// UI mounts into. Per STACK.md §10 Q6 default: closed in prod, open in DEV.

export interface OverlayHost {
  /** The shadow root any in-page UI should attach to. */
  root: ShadowRoot;
  /** Tear down. Idempotent. */
  destroy(): void;
}

export function createOverlayHost(): OverlayHost {
  // TODO:
  //   const host = document.createElement("div");
  //   host.setAttribute("data-tinker-overlay", "true");
  //   host.style.cssText = "all: initial; position: fixed; top: 0; left: 0; pointer-events: none; z-index: 2147483647;";
  //   document.documentElement.appendChild(host);
  //   const mode = import.meta.env.DEV ? "open" : "closed";
  //   const root = host.attachShadow({ mode });
  //   return { root, destroy: () => host.remove() };
  throw new Error("createOverlayHost stub");
}
