// Glue between the AiInspector loop and the queue. After a job completes,
// pulls the next queued entry, fetches its DOM snapshot, and re-activates
// the inspector. Direct port of v1's processNextInQueue / runFeedbackLoop
// interplay from src/background/{queue,main}.js.

import {
  ContentActions,
  type IInspector,
  type IJobQueue,
  type IJobStore,
  type IMessageBus,
  type IModStore,
  type QueueEntry,
} from "@tinker/core";

export interface FeedbackLoopDeps {
  inspector: IInspector;
  jobStore: IJobStore;
  queue: IJobQueue;
  bus: IMessageBus;
  modStore: IModStore;
}

export interface FeedbackLoopRunner {
  drainQueue(): Promise<void>;
}

export function createFeedbackLoopRunner(deps: FeedbackLoopDeps): FeedbackLoopRunner {
  async function startQueued(entry: QueueEntry): Promise<void> {
    // Fresh DOM snapshot for the queued job.
    const snapResp = await deps.bus.sendToTab(entry.tabId, {
      action: ContentActions.GetSnapshot,
    });
    const snapshot = (snapResp as { snapshot?: string } | null)?.snapshot;
    const pageHtml = (snapResp as { pageHtml?: string } | null)?.pageHtml;
    const pageHtmlTruncated = (snapResp as { pageHtmlTruncated?: boolean } | null)
      ?.pageHtmlTruncated;
    if (!snapshot) {
      console.log("[Tinker] Could not get snapshot for queued job; skipping.");
      return;
    }

    // Existing prompts at the queue's location, used as model context.
    const existingMods = await deps.modStore.list(entry.hostname, entry.url);
    const existingPrompts = existingMods.filter((m) => m.enabled).map((m) => m.prompt);

    await deps.inspector.activate({
      tabId: entry.tabId,
      prompt: entry.prompt,
      scope: entry.scope,
      url: entry.url,
      hostname: entry.hostname,
      storageKey: entry.storageKey,
      existingPrompts,
      modelOverride: entry.modelOverride,
      modeOverride: entry.modeOverride,
      domSnapshot: snapshot,
      pageHtml: pageHtml ?? "",
      pageHtmlTruncated: pageHtmlTruncated ?? true,
    });
  }

  return {
    async drainQueue() {
      while (!deps.jobStore.get()) {
        const next = deps.queue.shift();
        if (!next) return;
        try {
          await startQueued(next);
        } catch (err) {
          console.error("[Tinker] Queued job failed:", err);
        }
      }
    },
  };
}
