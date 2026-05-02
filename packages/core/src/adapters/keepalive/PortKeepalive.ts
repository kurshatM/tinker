// PortKeepalive — IKeepalive that opens a long-lived `runtime.connect` port
// from the content script back to the background. Required on Chrome MV3
// because setInterval alone won't keep the service worker alive — only an
// open port does.
// On MV2 (Firefox), background pages are persistent; this class still works
// but is effectively a no-op there.

import { ContentActions } from "../../messages/actions.js";
import type { IBrowserAdapter, PortLike } from "../../ports/IBrowserAdapter.js";
import type { IKeepalive } from "../../ports/IKeepalive.js";

export interface PortKeepaliveDeps {
  browserAdapter: IBrowserAdapter;
  /** Tab to ask for the port. */
  getActiveTabId: () => number | null;
  /** Port name (must match in content script). Default "tinker-keepalive". */
  portName?: string;
}

export class PortKeepalive implements IKeepalive {
  private port: PortLike | null = null;
  private interval: ReturnType<typeof setInterval> | null = null;

  constructor(protected readonly _deps: PortKeepaliveDeps) {}

  start(): Promise<void> {
    // TODO: send ContentActions.OpenKeepalive to active tab. Set a 20s heartbeat
    // interval that bails when there's no active job.
    void ContentActions.OpenKeepalive;
    void this.port;
    void this.interval;
    return Promise.resolve();
  }

  stop(): Promise<void> {
    // TODO: clearInterval, port?.disconnect(), send ContentActions.CloseKeepalive.
    return Promise.resolve();
  }
}
