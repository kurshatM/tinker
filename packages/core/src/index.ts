// @tinker/core — barrel.
// Re-exports the public surface of the core package. Consumers should import
// from the named subpaths (e.g. "@tinker/core/ports") when possible to keep
// barrel-imports cheap.

export * from "./protocol/index.js";
export * from "./models/index.js";
export * from "./messages/index.js";
export * from "./jobs/index.js";
export * from "./mods/index.js";
export * from "./ports/index.js";

// Concrete adapter classes — imported by composition roots in apps/extension.
// Type seams stay in ./ports; class implementations live here.
export { Mv2BrowserAdapter } from "./adapters/browser/Mv2BrowserAdapter.js";
export { Mv3BrowserAdapter } from "./adapters/browser/Mv3BrowserAdapter.js";
export { TypedMessageBus } from "./adapters/message/TypedMessageBus.js";
export {
  DomInjector,
  injectScriptTag,
  type DomInjectorOptions,
} from "./adapters/injector/DomInjector.js";
export { DomDiagnostics } from "./adapters/diagnostics/DomDiagnostics.js";
export { LocalStorageModStore } from "./adapters/store/LocalStorageModStore.js";
export {
  RemoteModStore,
  RemoteModStoreNotConfiguredError,
} from "./adapters/store/RemoteModStore.js";
export { ReinjectOnLoad } from "./adapters/persistence/ReinjectOnLoad.js";
export { InMemoryJobStore } from "./adapters/jobs/InMemoryJobStore.js";
export { InMemoryJobQueue } from "./adapters/jobs/InMemoryJobQueue.js";
export { PortKeepalive } from "./adapters/keepalive/PortKeepalive.js";
export { TabsCaptureScreenshotter } from "./adapters/screenshotter/TabsCaptureScreenshotter.js";
export { AnthropicDirectClient } from "./adapters/model/AnthropicDirectClient.js";
export {
  BackendProxyClient,
  BackendProxyClientNotConfiguredError,
} from "./adapters/model/BackendProxyClient.js";
export { AutoModelRouter } from "./adapters/model/AutoModelRouter.js";
export { ClaudeVerifier } from "./adapters/verifier/ClaudeVerifier.js";
export { ClaudeSharpener } from "./adapters/verifier/ClaudeSharpener.js";
