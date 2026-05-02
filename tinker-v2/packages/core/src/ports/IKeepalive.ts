// IKeepalive — keeps the MV3 service worker alive while a job is running.
// Today's implementation opens a long-lived runtime.connect port from the
// content script; the interface lets MV2 use a no-op impl.

export interface IKeepalive {
  start(): Promise<void>;
  stop(): Promise<void>;
}
