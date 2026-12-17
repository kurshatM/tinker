// QuickMode — inject + screenshot + show toast. No verifier, no sharpener.
// Mirrors the "quick" branch of v1's runFeedbackLoop in
// src/background/main.js (lines 150–170).

import { ContentActions, JobStep, checkAborted } from "@tinker/core";
import type {
  IMessageBus,
  IScreenshotter,
  Job,
  ModRecord,
} from "@tinker/core";
import type { Mode } from "./Mode.js";

const POST_INJECT_DELAY_MS = 500;

export interface QuickModeDeps {
  bus: IMessageBus;
  screenshotter: IScreenshotter;
  deferConfirm?: boolean;
  onPersist?: (job: Job) => void | Promise<void>;
  sleep?: (ms: number) => Promise<void>;
}

const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export class QuickMode implements Mode {
  readonly id = "quick" as const;
  constructor(private readonly _deps: QuickModeDeps) {}

  async run(job: Job): Promise<void> {
    const sleep = this._deps.sleep ?? defaultSleep;

    job.step = JobStep.Injecting;
    await this._deps.onPersist?.(job);

    const mod: Pick<ModRecord, "id" | "css" | "js"> = {
      id: job.modId,
      css: job.css,
      js: job.js,
    };
    const injectResp = await this._deps.bus.sendToTab(job.tabId, {
      action: ContentActions.Inject,
      mod: mod as ModRecord,
    });
    if (injectResp === null) {
      throw new Error(
        "Could not inject into page. The tab may have been closed or navigated away.",
      );
    }
    checkAborted(job);

    await sleep(POST_INJECT_DELAY_MS);
    try {
      job.screenshot = await this._deps.screenshotter.captureVisible();
    } catch (err) {
      console.warn(
        "[Tinker] Quick mode screenshot failed:",
        (err as { message?: string })?.message,
      );
    }

    job.step = JobStep.AwaitingConfirm;
    await this._deps.onPersist?.(job);
    if (!this._deps.deferConfirm) {
      await this._deps.bus.sendToTab(job.tabId, {
        action: ContentActions.ShowConfirmToast,
        modId: job.modId,
      });
    }
  }
}
