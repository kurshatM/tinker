// Creates and manages the in-page shadow root the toast/spinner/smart-inspect
// UI mounts into. Per STACK.md §10 Q6 default: closed in prod, open in DEV.
//
// The host element uses `all: initial` to neutralize page-side CSS and
// position: fixed at top: 0 with `pointer-events: none` so it doesn't
// capture clicks (interactive children re-enable pointer events themselves).
// z-index uses the documented int32-max value.

export interface OverlayHost {
  /** The shadow root any in-page UI should attach to. */
  root: ShadowRoot;
  /** Tear down. Idempotent. */
  destroy(): void;
}

const HOST_ATTR = "data-tinker-overlay";

export function createOverlayHost(): OverlayHost {
  // Reuse an existing host if the content script reloaded mid-session.
  let host = document.querySelector(`[${HOST_ATTR}]`) as HTMLElement | null;
  if (!host) {
    host = document.createElement("div");
    host.setAttribute(HOST_ATTR, "true");
    host.style.cssText =
      "all: initial; position: fixed; top: 0; left: 0; pointer-events: none; z-index: 2147483647;";
    document.documentElement.appendChild(host);
  }

  // Closed by default; open under DEV so Playwright/E2E can inspect the
  // shadow tree. import.meta.env.DEV is wired by wxt + Vite.
  const mode = (import.meta as { env?: { DEV?: boolean } }).env?.DEV ? "open" : "closed";
  const root = (host.shadowRoot ?? host.attachShadow({ mode })) as ShadowRoot;

  let destroyed = false;
  return {
    root,
    destroy() {
      if (destroyed) return;
      destroyed = true;
      host?.remove();
    },
  };
}
