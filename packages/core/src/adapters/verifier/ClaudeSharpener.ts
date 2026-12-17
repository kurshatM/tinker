// ClaudeSharpener — ISharpener for Perfected mode. Crops modified elements,
// batches them (BATCH_SIZE=4, MAX_CALLS=3 per v1), asks Claude for
// moderate/major polish issues, appends fix CSS rules to job.css, re-injects.
// Direct port of v1's `src/background/sharpening.js`.

import { checkAborted } from "../../jobs/create-job.js";
import { JobStep } from "../../jobs/steps.js";
import type { Job } from "../../jobs/types.js";
import { ContentActions } from "../../messages/actions.js";
import type { ModifiedElement } from "../../messages/types.js";
import { ModelId } from "../../models/ids.js";
import type { ModRecord } from "../../mods/types.js";
import { parseSharpening } from "../../protocol/sharpening.parser.js";
import type { ContentBlock } from "../../ports/IModelClient.js";
import type { IMessageBus } from "../../ports/IMessageBus.js";
import type { IModelClient } from "../../ports/IModelClient.js";
import type { IScreenshotter } from "../../ports/IScreenshotter.js";
import type { ISharpener } from "../../ports/ISharpener.js";

const DEFAULT_BATCH_SIZE = 4;
const DEFAULT_MAX_CALLS = 3;
const DEFAULT_SHARPEN_MAX_TOKENS = 4096;
const DEFAULT_SHARPEN_TIMEOUT_MS = 30_000;
const DEFAULT_FINAL_RENDER_DELAY_MS = 1000;

export interface ClaudeSharpenerDeps {
  client: IModelClient;
  screenshotter: IScreenshotter;
  bus: IMessageBus;
  sharpeningPrompt: string;
  batchSize?: number;
  maxCalls?: number;
  /** Optional persistence hook. */
  onPersist?: (job: Job) => void | Promise<void>;
  /** Sleep — injectable for tests. */
  sleep?: (ms: number) => Promise<void>;
}

const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export class ClaudeSharpener implements ISharpener {
  constructor(protected readonly _deps: ClaudeSharpenerDeps) {}

  async run(job: Job): Promise<void> {
    const batchSize = this._deps.batchSize ?? DEFAULT_BATCH_SIZE;
    const maxCalls = this._deps.maxCalls ?? DEFAULT_MAX_CALLS;
    const sleep = this._deps.sleep ?? defaultSleep;

    try {
      job.step = JobStep.Sharpening;
      await this._deps.onPersist?.(job);
      checkAborted(job);

      // Get modified elements from content script
      const elemResp = await this._deps.bus.sendToTab(job.tabId, {
        action: ContentActions.GetModifiedElements,
        css: job.css,
      });
      const elements: ModifiedElement[] =
        (elemResp as { elements?: ModifiedElement[] } | null)?.elements ?? [];
      if (elements.length === 0) return;

      job.sharpeningCount = elements.length;
      await this._deps.onPersist?.(job);
      checkAborted(job);

      // Take full screenshot
      let fullScreenshot: string;
      try {
        fullScreenshot = await this._deps.screenshotter.captureVisible();
      } catch (err) {
        console.warn(
          "[Tinker] Could not capture screenshot for sharpening:",
          (err as { message?: string })?.message,
        );
        return;
      }

      // Crop element screenshots via the screenshotter (which forwards to
      // the content-script canvas)
      const crops: Array<{ selector: string; styles: string; croppedDataUrl: string }> = [];
      for (const el of elements) {
        checkAborted(job);
        const cropped = await this._deps.screenshotter.crop(el.rect, fullScreenshot);
        if (cropped) {
          crops.push({
            selector: el.selector,
            styles: el.styles,
            croppedDataUrl: cropped,
          });
        }
      }

      if (crops.length === 0) return;

      const allIssues: Array<{ severity: string; selector: string; fix: string; reason: string }> =
        [];

      for (let i = 0; i < crops.length && i < batchSize * maxCalls; i += batchSize) {
        checkAborted(job);
        const batch = crops.slice(i, i + batchSize);

        const content: ContentBlock[] = [];
        for (const crop of batch) {
          const base64 = crop.croppedDataUrl.replace(/^data:image\/png;base64,/, "");
          content.push({
            type: "image",
            source: { type: "base64", media_type: "image/png", data: base64 },
          });
          content.push({
            type: "text",
            text: `Element: ${crop.selector}\nComputed styles: ${crop.styles}`,
          });
        }
        content.push({
          type: "text",
          text: `Original request: "${job.prompt}"\nReview these ${batch.length} element(s) for visual polish issues.`,
        });

        try {
          const respText = await this._deps.client.complete({
            model: ModelId.Sonnet,
            system: this._deps.sharpeningPrompt,
            content,
            maxTokens: DEFAULT_SHARPEN_MAX_TOKENS,
            timeoutMs: DEFAULT_SHARPEN_TIMEOUT_MS,
          });
          checkAborted(job);

          const parsed = parseSharpening(respText);
          if (!("kind" in parsed)) {
            for (const issue of parsed.issues) allIssues.push(issue);
          }
        } catch (err) {
          if ((err as { message?: string })?.message === "ABORTED") throw err;
          console.log(
            "[Tinker] Sharpening API call failed:",
            (err as { message?: string })?.message,
          );
        }
      }

      const fixes = allIssues.filter(
        (i) => i.severity === "moderate" || i.severity === "major",
      );

      if (fixes.length > 0) {
        let fixCSS = "\n/* Tinker sharpening fixes */\n";
        for (const fix of fixes) {
          fixCSS += `${fix.selector} { ${fix.fix} }\n`;
        }
        job.css += fixCSS;

        await this._deps.bus.sendToTab(job.tabId, {
          action: ContentActions.Inject,
          mod: { id: job.modId, css: job.css, js: job.js } as ModRecord,
        });
        await sleep(DEFAULT_FINAL_RENDER_DELAY_MS);
        try {
          job.screenshot = await this._deps.screenshotter.captureVisible();
        } catch (err) {
          console.warn(
            "[Tinker] Final sharpening screenshot failed:",
            (err as { message?: string })?.message,
          );
        }
      }

      console.log("[Tinker] Sharpening complete:", fixes.length, "fixes applied");
    } catch (err) {
      if ((err as { message?: string })?.message === "ABORTED") throw err;
      job.step = JobStep.Error;
      job.error = (err as { message?: string })?.message ?? "The sharpening pass failed.";
      await this._deps.onPersist?.(job);
      throw err;
    }

    job.step = JobStep.SharpeningDone;
  }
}
