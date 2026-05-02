// wrapWorker — thin Comlink wrapper that adds:
//   - typed Remote<T> return value
//   - terminate() forwarder
//
// Consumers do:
//   const worker = new Worker(new URL("./dom-analysis.worker.ts", import.meta.url),
//                              { type: "module" });
//   const rpc = wrapWorker<DomAnalysisRpc>(worker);

import * as Comlink from "comlink";

export interface WrappedWorker<T> {
  rpc: Comlink.Remote<T>;
  terminate(): void;
}

export function wrapWorker<T>(worker: Worker): WrappedWorker<T> {
  const rpc = Comlink.wrap<T>(worker);
  return {
    rpc,
    terminate: () => worker.terminate(),
  };
}
