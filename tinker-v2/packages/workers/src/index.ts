// Public surface of @tinker/workers — the typed RPC contract types and the
// `wrapWorker` helper. The actual worker entry files (`*.worker.ts`) are
// loaded by the bundler via the standard `new Worker(new URL(...), { type:
// "module" })` pattern; they are not imported through this barrel.

export * from "./rpc/index.js";
