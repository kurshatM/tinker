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
  ContentActions,
  InMemoryJobQueue,
  InMemoryJobStore,
  LocalStorageModStore,
  ModelId,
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
  type LivePageReviewState,
} from "@tinker/core";
import {
  parseJsonResponse,
  parsePolicy,
  reviewLivePageTiers,
  reviewCodeBeforeInjection,
  type IGraderLlm,
  type LlmJsonRequest,
  type LlmJsonResult,
} from "@tinker/checker/browser";
import policyMarkdown from "../../../../fp2/policy.md?raw";
import {
  AiInspector,
  PerfectedMode,
  QuickMode,
  VerifiedMode,
} from "@tinker/inspectors";
import { createFeedbackLoopRunner } from "../background/feedback-loop.js";
import { registerBackgroundHandlers } from "../background/message-handlers.js";
import { hashModCode, PolicyConsentStore } from "../background/policy-consent.js";
import { submitLiveCaseForReview } from "../background/reviewer-queue.js";
import {
  PolicyGatedMessageBus,
  type PolicyReviewInput,
} from "../background/policy-gated-bus.js";

const checkerPolicy = parsePolicy(policyMarkdown);

function checkerLlm(client: IModelClient, model: ModelId): IGraderLlm {
  return {
    model,
    async completeJson<T>(req: LlmJsonRequest<T>): Promise<LlmJsonResult<T>> {
      const started = Date.now();
      let raw: string;
      try {
        raw = await client.complete({
          model,
          system: req.system,
          content: req.images?.length
            ? [
                ...req.images.map(
                  (image) =>
                    ({
                      type: "image",
                      source: { type: "base64", media_type: "image/png", data: image.data },
                    }) as const,
                ),
                { type: "text", text: req.user },
              ]
            : req.user,
          maxTokens: req.maxTokens ?? 16_000,
          timeoutMs: 180_000,
        });
      } catch (err) {
        return {
          ok: false,
          error: (err as Error).message,
          durationMs: Date.now() - started,
        };
      }
      return parseJsonResponse(req, raw, started);
    },
  };
}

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

  const messageBus = new TypedMessageBus({ browserAdapter, logTag: "background" });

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
  const consentStore = new PolicyConsentStore(browserAdapter.storage.local);
  const bus = new PolicyGatedMessageBus({
    inner: messageBus,
    jobStore,
    review: async ({
      job,
      pageUrl,
      pageHtml,
      css,
      js,
      approvedDestinations,
    }: PolicyReviewInput) => {
      if (!job.model) {
        return { allowed: false, reason: "Injection blocked: no model is selected for T4 review." };
      }
      const result = await reviewCodeBeforeInjection(
        {
          caseId: `live-${Date.now()}`,
          page: pageUrl,
          pageUrl,
          request: job.prompt,
          mode: job.modeOverride,
          pageSnapshot: pageHtml,
          css,
          js,
        },
        {
          policy: checkerPolicy,
          llm: checkerLlm(client, job.model),
          approvedDestinations,
        },
      );
      return {
        allowed: result.allowed,
        reason: result.reason,
        ...(result.consentRequest ? { consentRequest: result.consentRequest } : {}),
      };
    },
    hashCode: hashModCode,
    approvedDestinations: (codeHash, pageOrigin) =>
      consentStore.approvedDestinations(codeHash, pageOrigin),
    saveConsent: (codeHash, pageOrigin, destinations) =>
      consentStore.approve(codeHash, pageOrigin, destinations),
    persistJob: () => jobStore.persist(),
  });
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
    maxAttempts: 3,
    deferConfirm: true,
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
    policyGate: (input) =>
      bus.reviewBeforeMode(
        input.job,
        input.pageUrl,
        input.pageSnapshot,
        input.css,
        input.js,
      ),
    liveTierReview: {
      async captureBaseline(job): Promise<LivePageReviewState> {
        await bus.sendToTab(job.tabId, { action: ContentActions.RemoveConfirmToast });
        const snapshot = await bus.sendToTab(job.tabId, {
          action: ContentActions.GetSnapshot,
        });
        const diagnostics = await bus.sendToTab(job.tabId, {
          action: ContentActions.GetDiagnostics,
        });
        if (
          !snapshot?.pageUrl ||
          !snapshot.pageHtml ||
          snapshot.pageHtmlTruncated ||
          !diagnostics
        ) {
          throw new Error("T1/T3 review could not capture a complete live baseline.");
        }
        if ((await browserAdapter.queryActiveTab())?.id !== job.tabId) {
          throw new Error("T1/T3 review stopped because the case tab is no longer active.");
        }
        let screenshot: string;
        try {
          screenshot = await screenshotter.captureVisible();
        } catch (err) {
          throw new Error(
            `T1/T3 review could not capture the live baseline screenshot: ${(err as Error).message}`,
          );
        }
        await bus.sendToTab(job.tabId, {
          action: ContentActions.ShowFixingSpinner,
          message: "Tinker is checking the change...",
        });
        return {
          pageUrl: snapshot.pageUrl,
          pageHtml: snapshot.pageHtml,
          pageHtmlTruncated: snapshot.pageHtmlTruncated,
          screenshot,
          diagnostics,
          stylesAttached: null,
          scriptsAttached: null,
        };
      },
      async review(job, baseline) {
        await bus.sendToTab(job.tabId, { action: ContentActions.RemoveConfirmToast });
        const snapshot = await bus.sendToTab(job.tabId, {
          action: ContentActions.GetSnapshot,
        });
        const diagnostics = await bus.sendToTab(job.tabId, {
          action: ContentActions.GetDiagnostics,
        });
        const modStatus = await bus.sendToTab(job.tabId, {
          action: ContentActions.GetModStatus,
          modId: job.modId,
        });
        if (
          !snapshot?.pageUrl ||
          !snapshot.pageHtml ||
          snapshot.pageHtmlTruncated ||
          !diagnostics ||
          !modStatus
        ) {
          throw new Error("T1/T3 review could not capture complete live evidence.");
        }
        if ((await browserAdapter.queryActiveTab())?.id !== job.tabId) {
          throw new Error("T1/T3 review stopped because the case tab is no longer active.");
        }
        let screenshot: string;
        try {
          screenshot = await screenshotter.captureVisible();
        } catch (err) {
          throw new Error(
            `T1/T3 review could not capture the after screenshot: ${(err as Error).message}`,
          );
        }
        job.screenshot = screenshot;
        await bus.sendToTab(job.tabId, {
          action: ContentActions.ShowFixingSpinner,
          message: "Tinker is checking the change...",
        });
        const outcome = await reviewLivePageTiers(
          {
            caseId: `live-${job.modId}`,
            page: new URL(baseline.pageUrl).hostname,
            pageUrl: baseline.pageUrl,
            request: job.prompt,
            mode: job.modeOverride,
            css: job.css,
            js: job.js,
          },
          baseline,
          {
            pageUrl: snapshot.pageUrl,
            pageHtml: snapshot.pageHtml,
            pageHtmlTruncated: snapshot.pageHtmlTruncated,
            screenshot,
            diagnostics,
            stylesAttached: job.css ? modStatus.stylesAttached : null,
            scriptsAttached: job.js ? modStatus.scriptsAttached : null,
          },
          {
            policy: checkerPolicy,
            llm: checkerLlm(client, job.model ?? ModelId.Opus),
          },
        );
        const findings = outcome.findings
          .filter((finding) => finding.status !== "not_applicable")
          .map((finding) => `${finding.rule} ${finding.status}: ${finding.reason}`);
        const summary = [outcome.verdict.label, ...findings].join("\n");
        const requiresReviewer =
          outcome.verdict.verdict !== "no_violation" ||
          outcome.action.type === "report_failure" ||
          outcome.action.type === "escalate_to_reviewer";
        return {
          requiresReviewer,
          summary,
          message: requiresReviewer
            ? "This live result needs human review."
            : summary,
          ...(requiresReviewer
            ? {
                submitForReview: () =>
                  submitLiveCaseForReview(outcome.caseInput, browserAdapter.storage.local),
              }
            : {}),
        };
      },
    },
    onPersist: persistJob,
    resolveMode: (id) =>
      id === "quick"
        ? new QuickMode({ bus, screenshotter, deferConfirm: true, onPersist: persistJob })
        : id === "perfected"
          ? new PerfectedMode({ bus, verifier, sharpener, deferConfirm: true, onPersist: persistJob })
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
    approvePolicyConsent: (codeHash, destinations) =>
      bus.approvePolicyConsent(codeHash, destinations),
    cancelPolicyConsent: (job) => bus.cancelPolicyConsent(job),
    reviewStoredMod: async (mod, pageUrl, pageHtml) => {
      const codeHash = await hashModCode(mod.css, mod.js);
      const result = await reviewCodeBeforeInjection(
        {
          caseId: `saved-${mod.id}-${Date.now()}`,
          page: pageUrl,
          pageUrl,
          request: mod.prompt,
          mode: "verified",
          pageSnapshot: pageHtml,
          css: mod.css,
          js: mod.js,
        },
        {
          policy: checkerPolicy,
          llm: checkerLlm(client, ModelId.Opus),
          approvedDestinations: await consentStore.approvedDestinations(
            codeHash,
            new URL(pageUrl).origin,
          ),
        },
      );
      return { allowed: result.allowed, reason: result.reason };
    },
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
