// PortKeepalive — IKeepalive that opens a long-lived `runtime.connect` port
// from the content script back to the background. Required on Chrome MV3
// because setInterval alone won't keep the service worker alive — only an
// open port does.
// On MV2 (Firefox), background pages are persistent; this class still works
// but is effectively a no-op there.
//
// Direct port of the keepalive choreography in v1's src/background/main.js
// lines 19–63 (background side) and src/content/main.js lines 22–39 (content
// side, which receives ContentActions.OpenKeepalive and opens the port).

import { ContentActions } from "../../messages/actions.js";
import type { IBrowserAdapter, PortLike } from "../../ports/IBrowserAdapter.js";
import type { IKeepalive } from "../../ports/IKeepalive.js";

const PORT_NAME = "tinker-keepalive" as const;
const HEARTBEAT_MS = 20_000;

export interface PortKeepaliveDeps {
  browserAdapter: IBrowserAdapter;
  /** Tab to ask for the port. */
  getActiveTabId: () => number | null;
  /**
   * Returns true while there's an active job that needs the worker alive.
   * The heartbeat self-cancels when this returns false.
   */
  hasActiveJob: () => boolean;
  /** Port name (must match in content script). Default "tinker-keepalive". */
  portName?: string;
}

export class PortKeepalive implements IKeepalive {
  private port: PortLike | null = null;
  private interval: ReturnType<typeof setInterval> | null = null;
  private subscribed = false;

  constructor(protected readonly _deps: PortKeepaliveDeps) {}

  async start(): Promise<void> {
    if (this.interval) return;

    if (!this.subscribed) {
      this.subscribed = true;
      // Accept the inbound port the content script opens in response to
      // OpenKeepalive. Holding a reference is the actual keepalive on MV3.
      this._deps.browserAdapter.onConnect((port) => {
        if (port.name === (this._deps.portName ?? PORT_NAME)) {
          this.port = port;
          port.onDisconnect.addListener(() => {
            if (this.port === port) this.port = null;
          });
        }
      });
    }

    const tabId = this._deps.getActiveTabId();
    if (tabId !== null) {
      await this._deps.browserAdapter.sendToTab(tabId, {
        action: ContentActions.OpenKeepalive,
      });
    }

    // Fallback heartbeat: ensures the timer fires often enough that even if
    // the port flakes, we don't completely freeze. Self-cancels when there's
    // no longer an active job.
    this.interval = setInterval(() => {
      if (!this._deps.hasActiveJob()) void this.stop();
    }, HEARTBEAT_MS);
  }

  async stop(): Promise<void> {
    if (this.interval) {
      clearInterval(this.interval);
      this.interval = null;
    }
    if (this.port) {
      try {
        this.port.disconnect();
      } catch {
        // Port already closed — ignore.
      }
      this.port = null;
    }
    const tabId = this._deps.getActiveTabId();
    if (tabId !== null) {
      await this._deps.browserAdapter.sendToTab(tabId, {
        action: ContentActions.CloseKeepalive,
      });
    }
  }
}
