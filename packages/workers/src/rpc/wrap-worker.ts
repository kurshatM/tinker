// wrapWorker — thin Comlink wrapper that adds:
//   - typed Remote<T> return value
//   - terminate() forwarder
//   - automatic transfer of large args (ArrayBuffers, ImageBitmaps) when
//     present (the underlying Comlink supports this; we just hide the API).
//
// Consumers do:
//   const worker = new Worker(new URL("./dom-analysis.worker.ts", import.meta.url),
//                              { type: "module" });
//   const rpc = wrapWorker<DomAnalysisRpc>(worker);

export interface WrappedWorker<T> {
  rpc: T;
  terminate(): void;
}

export function wrapWorker<T>(_worker: Worker): WrappedWorker<T> {
  // TODO: import * as Comlink from "comlink"; const rpc = Comlink.wrap<T>(worker);
  // return { rpc, terminate: () => worker.terminate() };
  throw new Error("wrapWorker stub — paste Comlink.wrap call here.");
}
