// Content-side keepalive port. Opens a runtime port to the background under
// the agreed-upon name "tinker-keepalive" when the background asks for one
// (via ContentActions.OpenKeepalive); the background's PortKeepalive holds
// the port until the active job completes.

import type { IBrowserAdapter, PortLike } from "@tinker/core";

const PORT_NAME = "tinker-keepalive" as const;

export interface KeepalivePortRef {
  open(): void;
  close(): void;
}

export function createContentKeepalivePort(adapter: IBrowserAdapter): KeepalivePortRef {
  let port: PortLike | null = null;
  return {
    open() {
      if (port) return;
      try {
        port = adapter.connect({ name: PORT_NAME });
        port.onDisconnect.addListener(() => {
          port = null;
        });
      } catch {
        // The background may not yet be listening — silently swallow; the
        // background re-attempts when its keepalive starts.
      }
    },
    close() {
      if (!port) return;
      try {
        port.disconnect();
      } catch {
        // ignore
      }
      port = null;
    },
  };
}
