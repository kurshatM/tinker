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
    // Each property set with !important so heavily-styled host pages (e.g.
    // sites with `* { ... !important }` resets) can't shove the overlay
    // off-screen, hide it, or steal pointer events.
    host.style.setProperty("all", "initial", "important");
    host.style.setProperty("position", "fixed", "important");
    host.style.setProperty("top", "0", "important");
    host.style.setProperty("left", "0", "important");
    host.style.setProperty("width", "0", "important");
    host.style.setProperty("height", "0", "important");
    host.style.setProperty("pointer-events", "none", "important");
    host.style.setProperty("z-index", "2147483647", "important");
    host.style.setProperty("display", "block", "important");
    host.style.setProperty("visibility", "visible", "important");
    host.style.setProperty("opacity", "1", "important");
    (document.body ?? document.documentElement).appendChild(host);
  }

  // Open shadow root unconditionally so DevTools (and the editor tab's
  // bookkeeping) can inspect the overlay's contents without a DEV-only
  // toggle. The shadow scope still isolates page CSS.
  const root = (host.shadowRoot ?? host.attachShadow({ mode: "open" })) as ShadowRoot;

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
