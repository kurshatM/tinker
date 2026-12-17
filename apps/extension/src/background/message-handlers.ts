// Per-action handler registrations for the typed bus. Direct port of v1's
// stringly-typed switch in src/background/main.js, but with a wired graph
// captured by closure rather than module globals.

import {
  BackgroundActions,
  ContentActions,
  JobStep,
  QueueActions,
  type IBrowserAdapter,
  type IInspector,
  type IJobQueue,
  type IJobStore,
  type IMessageBus,
  type IModelClient,
  type IModStore,
  type IScreenshotter,
  type Job,
  type ModRecord,
} from "@tinker/core";
import type { FeedbackLoopRunner } from "./feedback-loop.js";

export interface RegisterBackgroundHandlersDeps {
  bus: IMessageBus;
  jobStore: IJobStore;
  queue: IJobQueue;
  modStore: IModStore;
  client: IModelClient;
  aiInspector: IInspector;
  feedbackLoop: FeedbackLoopRunner;
  reviewStoredMod: (
    mod: ModRecord,
    pageUrl: string,
    pageHtml: string,
    pageHtmlTruncated: boolean,
  ) => Promise<{ allowed: boolean; reason: string }>;
  approvePolicyConsent: (
    codeHash: string,
    destinations: string[],
  ) => Promise<{ ok: boolean; error?: string }>;
  cancelPolicyConsent?: (job: Job) => void;
  /** Used by Smart Inspect's element screenshot pipeline (content asks, bg captures). */
  screenshotter: IScreenshotter;
  /** Browser adapter — used to access chrome.* APIs that are background-only (storage, tabs.create). */
  browserAdapter: IBrowserAdapter;
}

export function registerBackgroundHandlers(deps: RegisterBackgroundHandlersDeps): void {
  const {
    bus,
    jobStore,
    queue,
    modStore,
    client,
    aiInspector,
    feedbackLoop,
    reviewStoredMod,
    approvePolicyConsent,
    cancelPolicyConsent,
    screenshotter,
    browserAdapter,
  } = deps;

  bus.on(BackgroundActions.ReviewStoredMod, async (req) => {
    if (req.pageHtmlTruncated || !req.pageHtml) {
      return {
        allowed: false,
        reason: "Saved modification blocked: a complete page snapshot is unavailable.",
      };
    }
    return reviewStoredMod(req.mod, req.pageUrl, req.pageHtml, req.pageHtmlTruncated);
  });

  bus.on(BackgroundActions.StartJob, async (req) => {
    // Fire-and-forget activation; the popup polls GetJobStatus for progress.
    void aiInspector
      .activate({
        tabId: req.tabId,
        prompt: req.prompt,
        scope: req.scope,
        url: req.url,
        hostname: req.hostname,
        storageKey: req.storageKey,
        existingPrompts: req.existingPrompts,
        modelOverride: req.modelOverride,
        modeOverride: req.modeOverride,
        domSnapshot: req.domSnapshot,
        pageHtml: req.pageHtml,
        pageHtmlTruncated: req.pageHtmlTruncated,
      })
      .then(() => feedbackLoop.drainQueue())
      .catch((err) => {
        console.error("[Tinker] StartJob activation failed:", err);
      });

    // Return a placeholder modId — the popup mostly polls for the real one.
    return { ok: true as const, modId: jobStore.get()?.modId ?? "" };
  });

  bus.on(BackgroundActions.GetJobStatus, () => {
    const job = jobStore.get();
    if (!job) return { active: false };
    return {
      active: true,
      step: job.step,
      attempt: job.attempt,
      modId: job.modId,
      screenshot: job.screenshot,
      error: job.error,
      prompt: job.prompt,
      model: job.model,
      scope: job.scope,
      sharpeningCount: job.sharpeningCount,
      ...(job.policyConsentRequest
        ? { policyConsentRequest: job.policyConsentRequest }
        : {}),
      ...(job.reviewerCaseId ? { reviewerCaseId: job.reviewerCaseId } : {}),
      ...(job.reviewerMessage ? { reviewerMessage: job.reviewerMessage } : {}),
    };
  });

  bus.on(BackgroundActions.ApprovePolicyConsent, (req) =>
    approvePolicyConsent(req.codeHash, req.destinations),
  );

  bus.on(BackgroundActions.UserConfirm, async (req) => {
    const job = jobStore.get();
    if (!job) return { ok: false, error: "No active job" };
    if (job.step !== JobStep.AwaitingConfirm) {
      return { ok: false, error: "The policy review has not finished yet." };
    }

    if (req.confirmed) {
      const mod: ModRecord = {
        id: job.modId,
        prompt: job.prompt,
        css: job.css,
        js: job.js,
        enabled: true,
        scope: job.scope,
        createdAt: Date.now(),
        screenshot: job.screenshot,
        verificationNotes: job.verificationNotes,
        attempts: job.attempt,
      };
      await modStore.save(job.scope, job.hostname, job.url, mod);
      await bus.sendToTab(job.tabId, { action: ContentActions.RemoveConfirmToast });
      job.step = JobStep.Done;
      jobStore.clear();
      void feedbackLoop.drainQueue();
      return { ok: true };
    }

    // User clicked No — leave the toast handler to render the feedback form.
    await bus.sendToTab(job.tabId, { action: ContentActions.RemoveConfirmToast });
    return { ok: true };
  });

  bus.on(BackgroundActions.RetryWithFeedback, async (req) => {
    const old = jobStore.get();
    const tabId = old?.tabId ?? req.tabId;
    if (!old) return { ok: true as const, modId: "" };

    // Abort the old job and clear any in-page mod from the previous attempt.
    old.aborted = true;
    await bus.sendToTab(tabId, {
      action: ContentActions.RemoveMod,
      modId: old.modId,
    });
    await bus.sendToTab(tabId, { action: ContentActions.RemoveConfirmToast });
    await bus.sendToTab(tabId, {
      action: ContentActions.ShowFixingSpinner,
      message: "Re-tinkering...",
    });

    // Fresh snapshot.
    const snapResp = await bus.sendToTab(tabId, {
      action: ContentActions.GetSnapshot,
    });
    const snapshot = (snapResp as { snapshot?: string } | null)?.snapshot ?? "";
    const pageHtml = (snapResp as { pageHtml?: string } | null)?.pageHtml;
    const pageHtmlTruncated = (snapResp as { pageHtmlTruncated?: boolean } | null)
      ?.pageHtmlTruncated;

    const combinedPrompt = `${old.prompt}, ${req.feedback}`;

    void aiInspector
      .activate({
        tabId,
        prompt: combinedPrompt,
        scope: old.scope,
        url: old.url,
        hostname: old.hostname,
        storageKey: old.storageKey,
        existingPrompts: old.existingPrompts,
        modelOverride: old.modelOverride,
        modeOverride: old.modeOverride,
        domSnapshot: snapshot,
        pageHtml: pageHtml ?? "",
        pageHtmlTruncated: pageHtmlTruncated ?? true,
      })
      .then(() => feedbackLoop.drainQueue())
      .catch((err) => {
        console.error("[Tinker] RetryWithFeedback activation failed:", err);
      });

    return { ok: true as const, modId: jobStore.get()?.modId ?? "" };
  });

  bus.on(BackgroundActions.CancelJob, async () => {
    const job = jobStore.get();
    if (!job) return { ok: true as const };
    cancelPolicyConsent?.(job);
    job.aborted = true;
    await bus.sendToTab(job.tabId, {
      action: ContentActions.RemoveMod,
      modId: job.modId,
    });
    await bus.sendToTab(job.tabId, { action: ContentActions.RemoveConfirmToast });
    jobStore.clear();
    return { ok: true as const };
  });

  bus.on(BackgroundActions.TestApiKey, (req) => client.testApiKey(req.key));

  bus.on(BackgroundActions.CaptureVisibleTab, async () => {
    try {
      const dataUrl = await screenshotter.captureVisible();
      return { dataUrl };
    } catch (err) {
      const message = err instanceof Error ? err.message : "captureVisibleTab failed";
      return { error: message };
    }
  });

  bus.on(BackgroundActions.OpenSmartEditor, async (req) => {
    try {
      const key = `smart-editor:${Date.now()}:${Math.random().toString(36).slice(2, 10)}`;
      const sourceTab = await browserAdapter.queryActiveTab();
      await browserAdapter.storage.local.set({
        [key]: {
          dataUrl: req.dataUrl,
          selector: req.selector,
          rect: req.rect,
          sourceTabId: sourceTab?.id ?? null,
          createdAt: Date.now(),
        },
      });
      const chromeApi = (globalThis as { chrome?: typeof chrome }).chrome;
      const browserApi = (globalThis as { browser?: typeof chrome }).browser;
      const tabsApi = chromeApi?.tabs ?? browserApi?.tabs;
      const runtimeApi = chromeApi?.runtime ?? browserApi?.runtime;
      if (!tabsApi || !runtimeApi) {
        return { error: "tabs/runtime API unavailable" };
      }
      const editorUrl = `${runtimeApi.getURL("editor.html")}?key=${encodeURIComponent(key)}`;
      await tabsApi.create({ url: editorUrl, active: true });
      return { ok: true as const, key };
    } catch (err) {
      const message = err instanceof Error ? err.message : "OpenSmartEditor failed";
      return { error: message };
    }
  });

  bus.on(BackgroundActions.Generate, async (_req) => {
    // Legacy synchronous-generate path is no longer in active use; keep a
    // typed handler so old popup messages don't crash the bus.
    return { error: "BackgroundActions.Generate is deprecated — use StartJob." };
  });

  bus.on(QueueActions.QueueJob, (req) => {
    const entry = queue.add(req);
    return { ok: true as const, queueId: entry.id };
  });
  bus.on(QueueActions.GetQueue, () => ({ queue: queue.list() }));
  bus.on(QueueActions.EditQueueItem, (req) => {
    queue.edit(req.id, req.prompt);
    return { ok: true as const };
  });
  bus.on(QueueActions.RemoveQueueItem, (req) => {
    queue.remove(req.id);
    return { ok: true as const };
  });
}
