// Background composition root.
// Wires the full background graph: BrowserAdapter -> MessageBus, ModelClient,
// ModelRouter, JobStore, JobQueue, Keepalive, Verifier, Sharpener, Inspectors.
// Picked at extension startup by `entrypoints/background.ts`.

import {
  AnthropicDirectClient,
  AutoModelRouter,
  BackendProxyClient,
  CLASSIFIER_SYSTEM_PROMPT,
  ClaudeSharpener,
  ClaudeVerifier,
  GENERATION_SYSTEM_PROMPT,
  InMemoryJobQueue,
  InMemoryJobStore,
  LocalStorageModStore,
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
import {
  AiInspector,
  PerfectedMode,
  QuickMode,
  VerifiedMode,
} from "@tinker/inspectors";
import { createFeedbackLoopRunner } from "../background/feedback-loop.js";
import { registerBackgroundHandlers } from "../background/message-handlers.js";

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

export function wireBackground(opts: WireBackgroundOptions): BackgroundWiring {
  const browserAdapter: IBrowserAdapter =
    opts.manifestVersion === 3 ? new Mv3BrowserAdapter() : new Mv2BrowserAdapter();

  const bus = new TypedMessageBus({ browserAdapter, logTag: "background" });

  const client: IModelClient =
    opts.modelTransport === "proxy"
      ? new BackendProxyClient({
          baseUrl: opts.backendBaseUrl ?? "",
          getAuthToken: async () => null,
        })
      : new AnthropicDirectClient({
          getApiKey: async () => {
            const stored = await browserAdapter.storage.local.get<string>("apiKey");
            return (stored["apiKey"] as string | undefined) ?? null;
          },
        });

  const router = new AutoModelRouter({
    client,
    classifierPrompt: CLASSIFIER_SYSTEM_PROMPT,
  });

  const jobStore = new InMemoryJobStore({ browserAdapter });
  const queue = new InMemoryJobQueue({ browserAdapter });
  const modStore = new LocalStorageModStore({ browserAdapter });

  const screenshotter = new TabsCaptureScreenshotter({
    browserAdapter,
    getActiveTabId: () => jobStore.get()?.tabId ?? null,
  });

  const keepalive = new PortKeepalive({
    browserAdapter,
    getActiveTabId: () => jobStore.get()?.tabId ?? null,
    hasActiveJob: () => jobStore.get() !== null,
  });

  const persistJob = () => jobStore.persist();

  const verifier = new ClaudeVerifier({
    client,
    screenshotter,
    bus,
    verificationPrompt: VERIFICATION_SYSTEM_PROMPT,
    onPersist: persistJob,
  });

  const sharpener = new ClaudeSharpener({
    client,
    screenshotter,
    bus,
    sharpeningPrompt: SHARPENING_SYSTEM_PROMPT,
    onPersist: persistJob,
  });

  const aiInspector = new AiInspector({
    client,
    router,
    bus,
    jobStore,
    keepalive,
    generationPrompt: GENERATION_SYSTEM_PROMPT,
    onPersist: persistJob,
    resolveMode: (id) =>
      id === "quick"
        ? new QuickMode({ bus, screenshotter, onPersist: persistJob })
        : id === "perfected"
          ? new PerfectedMode({ bus, verifier, sharpener, onPersist: persistJob })
          : new VerifiedMode({ bus, verifier }),
  });

  const feedbackLoop = createFeedbackLoopRunner({
    inspector: aiInspector,
    jobStore,
    queue,
    bus,
    modStore,
  });

  registerBackgroundHandlers({
    bus,
    jobStore,
    queue,
    modStore,
    client,
    aiInspector,
    feedbackLoop,
    screenshotter,
    browserAdapter,
  });

  return {
    browserAdapter,
    client,
    inspectors: new Map<string, IInspector>([["ai", aiInspector]]),
    start: () => {
      bus.start();
      void jobStore.restore();
      void queue.restore();
    },
  };
}
