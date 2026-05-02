// Background composition root.
// Wires the full background graph: BrowserAdapter -> MessageBus, ModelClient,
// ModelRouter, JobStore, JobQueue, Keepalive, Verifier, Sharpener, Inspectors.
// Picked at extension startup by `entrypoints/background.ts`.

import {
  AnthropicDirectClient,
  AutoModelRouter,
  BackendProxyClient,
  ClaudeSharpener,
  ClaudeVerifier,
  CLASSIFIER_SYSTEM_PROMPT,
  GENERATION_SYSTEM_PROMPT,
  InMemoryJobQueue,
  InMemoryJobStore,
  Mv2BrowserAdapter,
  Mv3BrowserAdapter,
  PortKeepalive,
  SHARPENING_SYSTEM_PROMPT,
  TabsCaptureScreenshotter,
  TypedMessageBus,
  VERIFICATION_SYSTEM_PROMPT,
  type IBrowserAdapter,
  type IInspector,
  type IModelClient,
} from "@tinker/core";
import { AiInspector, PerfectedMode, QuickMode, VerifiedMode } from "@tinker/inspectors";

export interface BackgroundWiring {
  browserAdapter: IBrowserAdapter;
  client: IModelClient;
  inspectors: Map<string, IInspector>;
  start(): void;
}

export interface WireBackgroundOptions {
  /** Set by wxt at build time. */
  manifestVersion: 2 | 3;
  /** STACK.md §10 Q4 default (b): "direct" with proxy fallback. */
  modelTransport?: "direct" | "proxy";
  /** Backend base URL when modelTransport === "proxy". */
  backendBaseUrl?: string;
}

export function wireBackground(_opts: WireBackgroundOptions): BackgroundWiring {
  // TODO:
  //   const ba = manifestVersion === 3 ? new Mv3BrowserAdapter() : new Mv2BrowserAdapter();
  //   const bus = new TypedMessageBus({ browserAdapter: ba });
  //   const client = modelTransport === "proxy" ? new BackendProxyClient(...) : new AnthropicDirectClient({ getApiKey: () => ba.storage.local.get("apiKey").then(r => r.apiKey ?? null) });
  //   const router = new AutoModelRouter({ client, classifierPrompt: CLASSIFIER_SYSTEM_PROMPT });
  //   const jobStore = new InMemoryJobStore({ browserAdapter: ba });
  //   const queue = new InMemoryJobQueue({ browserAdapter: ba });
  //   const keepalive = new PortKeepalive({ browserAdapter: ba, getActiveTabId: () => jobStore.get()?.tabId ?? null });
  //   const screenshotter = new TabsCaptureScreenshotter({ browserAdapter: ba, getActiveTabId: () => jobStore.get()?.tabId ?? null });
  //   const verifier = new ClaudeVerifier({ client, screenshotter, bus, verificationPrompt: VERIFICATION_SYSTEM_PROMPT });
  //   const sharpener = new ClaudeSharpener({ client, screenshotter, bus, sharpeningPrompt: SHARPENING_SYSTEM_PROMPT });
  //   const aiInspector = new AiInspector({
  //     client, router, bus, jobStore, generationPrompt: GENERATION_SYSTEM_PROMPT,
  //     resolveMode: (id) =>
  //       id === "quick" ? new QuickMode({ bus, screenshotter })
  //       : id === "perfected" ? new PerfectedMode({ bus, verifier, sharpener })
  //       : new VerifiedMode({ bus, verifier }),
  //   });
  //   register message handlers on bus -> {handleStartJob, handleCancelJob, …}
  //   return { browserAdapter: ba, client, inspectors: new Map([["ai", aiInspector]]), start: () => bus.start() }.

  // Touch every import so ts-noUnusedLocals doesn't fire on the stub.
  void Mv2BrowserAdapter;
  void Mv3BrowserAdapter;
  void TypedMessageBus;
  void AnthropicDirectClient;
  void BackendProxyClient;
  void AutoModelRouter;
  void InMemoryJobStore;
  void InMemoryJobQueue;
  void PortKeepalive;
  void TabsCaptureScreenshotter;
  void ClaudeVerifier;
  void ClaudeSharpener;
  void AiInspector;
  void QuickMode;
  void VerifiedMode;
  void PerfectedMode;
  void GENERATION_SYSTEM_PROMPT;
  void VERIFICATION_SYSTEM_PROMPT;
  void SHARPENING_SYSTEM_PROMPT;
  void CLASSIFIER_SYSTEM_PROMPT;

  throw new Error("wireBackground stub — implement composition.");
}
