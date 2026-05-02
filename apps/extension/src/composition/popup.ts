// Popup composition root.
// The popup talks ONLY to the background via the message bus. It owns no
// model client, no inspector — it's a thin UI over GetJobStatus, StartJob,
// QueueJob, etc.

import {
  Mv2BrowserAdapter,
  Mv3BrowserAdapter,
  TypedMessageBus,
  type IBrowserAdapter,
  type IMessageBus,
} from "@tinker/core";

export interface PopupWiring {
  browserAdapter: IBrowserAdapter;
  bus: IMessageBus;
}

export interface WirePopupOptions {
  manifestVersion: 2 | 3;
}

export function wirePopup(opts: WirePopupOptions): PopupWiring {
  const browserAdapter: IBrowserAdapter =
    opts.manifestVersion === 3 ? new Mv3BrowserAdapter() : new Mv2BrowserAdapter();
  const bus = new TypedMessageBus({ browserAdapter, logTag: "popup" });
  bus.start();
  return { browserAdapter, bus };
}
