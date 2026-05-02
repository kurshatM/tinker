// Public surface of @tinker/workers — the typed RPC contract types, the
// `wrapWorker` helper, and the pure snapshot-builder.
//
// Note: the actual worker entry files (`*.worker.ts`) are loaded by the
// bundler via the standard `new Worker(new URL(...), { type: "module" })`
// pattern; they are not imported through this barrel.

export * from "./rpc/index.js";
export { buildSnapshot } from "./dom-snapshot/build-snapshot.js";
