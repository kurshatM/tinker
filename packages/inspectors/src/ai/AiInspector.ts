// AiInspector — implements IInspector for the natural-language AI flow.
// Orchestrates the feedback loop ported from v1 src/background/main.js
// `runFeedbackLoop` (lines 74–197):
//   1. Classify -> router.pickModel
//   2. ShowFixingSpinner on the page
//   3. Generate code via client.complete + parseGeneration
//   4. Resolve mode strategy and run it
//
// Modes are strategy objects in `./modes/`. Adding a fourth mode means
// adding a class and one branch in deps.resolveMode — not editing this
// file (Open/Closed).

import {
  ContentActions,
  GENERATION_SYSTEM_PROMPT,
  JobStep,
  checkAborted,
  createJob,
  parseGeneration,
} from "@tinker/core";
import type {
  IInspector,
  IJobStore,
  IKeepalive,
  IMessageBus,
  IModelClient,
  IModelRouter,
  InspectorActivationContext,
  Job,
  LivePageReviewState,
  ModelId,
} from "@tinker/core";
import type { Mode } from "./modes/Mode.js";

const DEFAULT_LOOP_TIMEOUT_MS = 180_000;
const DEFAULT_GENERATION_MAX_TOKENS = 16_384;

export interface AiInspectorDeps {
  client: IModelClient;
  router: IModelRouter;
  bus: IMessageBus;
  jobStore: IJobStore;
  keepalive?: IKeepalive;
  /** Resolves the strategy for a given InspectorMode. */
  resolveMode: (mode: "quick" | "verified" | "perfected") => Mode;
  /** T4 security check that must pass before any mode can inject code. */
  policyGate: (input: {
    job: Job;
    request: string;
    mode: Job["modeOverride"];
    pageUrl: string;
    pageSnapshot: string;
    css: string;
    js: string;
    model: ModelId;
  }) => Promise<{ allowed: boolean; reason: string }>;
  liveTierReview?: {
    captureBaseline(job: Job): Promise<LivePageReviewState>;
    review(
      job: Job,
      baseline: LivePageReviewState,
    ): Promise<{
      requiresReviewer: boolean;
      message: string;
      summary: string;
      submitForReview?: () => Promise<{ caseId: string; runWarning?: string }>;
    }>;
  };
  /** Defaults to GENERATION_SYSTEM_PROMPT from @tinker/core. */
  generationPrompt?: string;
  /** Hard ceiling for the whole loop — v1 uses 180_000ms. */
  loopTimeoutMs?: number;
  /** Persistence hook fired between steps. */
  onPersist?: (job: Job) => void | Promise<void>;
}

export class AiInspector implements IInspector {
  readonly id = "ai" as const;
  private active = false;

  constructor(private readonly _deps: AiInspectorDeps) {}

  isActive(): boolean {
    return this.active;
  }

  async activate(ctx: InspectorActivationContext): Promise<void> {
    if (!ctx.prompt || !ctx.domSnapshot) {
      throw new Error(
        "AiInspector.activate requires prompt and domSnapshot in the context.",
      );
    }

    const job = createJob({
      tabId: ctx.tabId,
      prompt: ctx.prompt,
      scope: ctx.scope,
      url: ctx.url,
      hostname: ctx.hostname,
      storageKey: ctx.storageKey,
      existingPrompts: ctx.existingPrompts,
      modelOverride: ctx.modelOverride,
      modeOverride: ctx.modeOverride,
    });
    this._deps.jobStore.set(job);
    await this._deps.onPersist?.(job);
    this.active = true;

    const loopTimeoutMs = this._deps.loopTimeoutMs ?? DEFAULT_LOOP_TIMEOUT_MS;
    const loopTimeout = setTimeout(() => {
      const current = this._deps.jobStore.get();
      if (
        current === job &&
        !job.aborted &&
        job.step !== JobStep.AwaitingConfirm &&
        job.step !== JobStep.AwaitingReviewer
      ) {
        console.warn("[Tinker] Feedback loop timed out after", loopTimeoutMs, "ms");
        job.step = JobStep.Error;
        job.error = "Request timed out. Try a simpler change or check your connection.";
        void this._deps.onPersist?.(job);
        void this._deps.keepalive?.stop();
      }
    }, loopTimeoutMs);

    try {
      await this._deps.keepalive?.start();
      await this._runLoop(job, ctx.domSnapshot, ctx.pageHtml, ctx.pageHtmlTruncated);
    } catch (err) {
      if ((err as { message?: string })?.message === "ABORTED") {
        await this._deps.keepalive?.stop();
        return;
      }
      job.step = JobStep.Error;
      job.error = (err as { message?: string })?.message ?? "Unknown error.";
      await this._deps.onPersist?.(job);
      await this._deps.keepalive?.stop();
    } finally {
      clearTimeout(loopTimeout);
      this.active = false;
      // The mode itself has already shown ShowConfirmToast on the happy
      // path. Stopping keepalive here ensures we don't keep the worker
      // alive after a successful settle.
      await this._deps.keepalive?.stop();
    }
  }

  /** Internal loop body — exposed for tests. */
  async _runLoop(
    job: Job,
    domSnapshot: string,
    pageHtml: string | undefined,
    pageHtmlTruncated: boolean | undefined,
  ): Promise<void> {
    if (!pageHtml || pageHtmlTruncated) {
      job.step = JobStep.Error;
      job.error = pageHtmlTruncated
        ? "Security review could not run because the page HTML exceeded the capture limit. No code was injected."
        : "Security review could not run because the page HTML snapshot is missing. No code was injected.";
      await this._deps.onPersist?.(job);
      return;
    }

    // Step 0: model selection
    job.step = JobStep.Classifying;
    await this._deps.onPersist?.(job);
    checkAborted(job);

    const model = await this._deps.router.pickModel(job.prompt, job.modelOverride);
    job.model = model;

    // Tinkering toast on the page
    await this._deps.bus.sendToTab(job.tabId, {
      action: ContentActions.ShowFixingSpinner,
      message: "Tinkering...",
    });

    // Step 1: generate
    job.step = JobStep.Generating;
    await this._deps.onPersist?.(job);
    checkAborted(job);

    let userMessage = `Page URL: ${job.url}\n\nDOM Snapshot:\n${domSnapshot}`;
    if (job.existingPrompts.length > 0) {
      userMessage += "\n\nExisting modifications already applied (for context):\n";
      job.existingPrompts.forEach((p, i) => {
        userMessage += `${i + 1}. "${p}"\n`;
      });
    }
    userMessage += `\n\nUser request: ${job.prompt}`;

    const genText = await this._deps.client.complete({
      model,
      system: this._deps.generationPrompt ?? GENERATION_SYSTEM_PROMPT,
      content: userMessage,
      maxTokens: DEFAULT_GENERATION_MAX_TOKENS,
    });
    checkAborted(job);

    const genResult = parseGeneration(genText);
    if ("kind" in genResult) {
      throw new Error(
        "Could not generate code for this request. Try rephrasing or being more specific.",
      );
    }
    job.css = genResult.css;
    job.js = genResult.js;

    // Security review is deliberately ahead of every mode: Quick, Verified,
    // and Perfected all eventually inject, so none may bypass the T4 gate.
    const selectedModel = job.model;
    if (!selectedModel) throw new Error("Security review cannot run without a selected model.");
    job.step = JobStep.Reviewing;
    await this._deps.onPersist?.(job);
    checkAborted(job);
    const review = await this._deps.policyGate({
      job,
      request: job.prompt,
      mode: job.modeOverride,
      pageUrl: job.url,
      pageSnapshot: pageHtml,
      css: job.css,
      js: job.js,
      model: selectedModel,
    });
    checkAborted(job);
    if (!review.allowed) {
      job.step = JobStep.Error;
      job.error = review.reason;
      await this._deps.onPersist?.(job);
      return;
    }

    const liveReview = this._deps.liveTierReview;
    const baseline = liveReview ? await liveReview.captureBaseline(job) : undefined;

    // Step 2: dispatch to the chosen mode strategy.
    const strategy = this._deps.resolveMode(job.modeOverride);
    await strategy.run(job);

    if (liveReview && baseline) {
      job.step = JobStep.Reviewing;
      await this._deps.onPersist?.(job);

      let tierReview: Awaited<ReturnType<typeof liveReview.review>>;
      try {
        tierReview = await liveReview.review(job, baseline);
      } catch (err) {
        const removed = await this._deps.bus.sendToTab(job.tabId, {
          action: ContentActions.RemoveMod,
          modId: job.modId,
        });
        await this._deps.bus.sendToTab(job.tabId, {
          action: ContentActions.RemoveConfirmToast,
        });
        if (removed === null) {
          throw new Error(
            `${err instanceof Error ? err.message : String(err)} The candidate removal could not be confirmed; reload the page before continuing.`,
          );
        }
        throw err;
      }

      job.verificationNotes = tierReview.summary;
      if (tierReview.requiresReviewer) {
        const removed = await this._deps.bus.sendToTab(job.tabId, {
          action: ContentActions.RemoveMod,
          modId: job.modId,
        });
        await this._deps.bus.sendToTab(job.tabId, {
          action: ContentActions.RemoveConfirmToast,
        });
        if (removed !== null && tierReview.submitForReview) {
          try {
            const queued = await tierReview.submitForReview();
            job.step = JobStep.AwaitingReviewer;
            job.reviewerCaseId = queued.caseId;
            job.reviewerMessage = [
              tierReview.message,
              "The candidate was removed and will not be confirmed.",
              `Case ${queued.caseId} was sent to the reviewer queue.`,
              queued.runWarning,
            ]
              .filter((message): message is string => Boolean(message))
              .join(" ");
            job.error = null;
          } catch (err) {
            job.step = JobStep.Error;
            job.error = [
              tierReview.message,
              "The candidate was removed and will not be confirmed.",
              `Reviewer queue submission failed: ${err instanceof Error ? err.message : String(err)}`,
            ].join(" ");
          }
        } else {
          job.step = JobStep.Error;
          job.error =
            removed === null
              ? `${tierReview.message} The candidate removal could not be confirmed; reload the page before continuing.`
              : tierReview.message;
        }
        await this._deps.onPersist?.(job);
        return;
      }

      job.step = JobStep.AwaitingConfirm;
      await this._deps.onPersist?.(job);
      await this._deps.bus.sendToTab(job.tabId, {
        action: ContentActions.ShowConfirmToast,
        modId: job.modId,
        message: tierReview.summary,
      });
    }
  }

  async deactivate(): Promise<void> {
    const job = this._deps.jobStore.get();
    if (!job) {
      this.active = false;
      return;
    }
    job.aborted = true;
    await this._deps.bus.sendToTab(job.tabId, {
      action: ContentActions.RemoveMod,
      modId: job.modId,
    });
    await this._deps.bus.sendToTab(job.tabId, {
      action: ContentActions.RemoveConfirmToast,
    });
    this._deps.jobStore.clear();
    await this._deps.onPersist?.(job);
    await this._deps.keepalive?.stop();
    this.active = false;
  }
}
