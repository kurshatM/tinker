// ClaudeVerifier — IVerifier that screenshots, sends to Claude, and re-injects
// up to MAX_ATTEMPTS times. Direct port of v1's
// `src/background/verification.js`.
//
// Dependencies are *injected* — the verifier never reaches for globals. This
// is the SOLID/DI rework called out in the brief.

import { checkAborted } from "../../jobs/create-job.js";
import { JobStep } from "../../jobs/steps.js";
import type { Job } from "../../jobs/types.js";
import { ContentActions } from "../../messages/actions.js";
import type { DiagnosticsSnapshot } from "../../messages/types.js";
import { ModelId } from "../../models/ids.js";
import type { ModRecord } from "../../mods/types.js";
import { parseVerification } from "../../protocol/verification.parser.js";
import type { IMessageBus } from "../../ports/IMessageBus.js";
import type { IModelClient } from "../../ports/IModelClient.js";
import type { IScreenshotter } from "../../ports/IScreenshotter.js";
import type { IVerifier } from "../../ports/IVerifier.js";

const DEFAULT_MAX_ATTEMPTS = 2;
const DEFAULT_POST_INJECT_DELAY_MS = 1500;
const DEFAULT_VERIFY_MAX_TOKENS = 4096;
const DEFAULT_VERIFY_TIMEOUT_MS = 30_000;
const DEFAULT_FINAL_FIX_DELAY_MS = 1000;

export interface ClaudeVerifierDeps {
  client: IModelClient;
  screenshotter: IScreenshotter;
  bus: IMessageBus;
  verificationPrompt: string;
  /** Maximum auto-correct passes (default 2 in v1). */
  maxAttempts?: number;
  /** ms to wait after Inject before screenshotting. */
  postInjectDelayMs?: number;
  /** Optional callback fired on each persistJobState equivalent (for the bg). */
  onPersist?: (job: Job) => void | Promise<void>;
  /** Sleep — injectable for tests so we don't actually wait. */
  sleep?: (ms: number) => Promise<void>;
}

const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

function buildDiagnosticsText(d: Partial<DiagnosticsSnapshot>): string {
  const jsErrors = d.jsErrors && d.jsErrors.length > 0 ? d.jsErrors.join("; ") : "none";
  return (
    "\n\nRuntime Diagnostics:" +
    `\n- Broken images: ${d.brokenImages ?? "unknown"}/${d.totalImages ?? "unknown"}` +
    `\n- JS errors: ${jsErrors}` +
    `\n- Tinker styles injected: ${d.pageforgeStylesApplied ?? "unknown"}` +
    `\n- Tinker scripts injected: ${d.pageforgeScriptsApplied ?? "unknown"}` +
    `\n- Tinker elements in DOM: ${d.pageforgeScriptsPresent ?? "unknown"}` +
    `\n- Body scroll height: ${d.bodyHeight ?? "unknown"}px (viewport: ${
      d.viewportHeight ?? "unknown"
    }px)` +
    `\n- Unloaded lazy images: ${d.unloadedLazyImages ?? "unknown"}`
  );
}

export class ClaudeVerifier implements IVerifier {
  constructor(protected readonly _deps: ClaudeVerifierDeps) {}

  async injectAndVerify(job: Job): Promise<void> {
    const maxAttempts = this._deps.maxAttempts ?? DEFAULT_MAX_ATTEMPTS;
    const postInjectDelay = this._deps.postInjectDelayMs ?? DEFAULT_POST_INJECT_DELAY_MS;
    const sleep = this._deps.sleep ?? defaultSleep;

    while (job.attempt <= maxAttempts) {
      checkAborted(job);

      // Inject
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

      // Wait for render
      job.step = JobStep.Screenshotting;
      await this._deps.onPersist?.(job);
      await sleep(postInjectDelay);
      checkAborted(job);

      // Capture screenshot
      let screenshotDataUrl: string;
      try {
        screenshotDataUrl = await this._deps.screenshotter.captureVisible();
        job.screenshot = screenshotDataUrl;
      } catch (err) {
        console.warn(
          "[Tinker] Screenshot capture failed:",
          (err as { message?: string })?.message,
        );
        job.step = JobStep.AwaitingConfirm;
        await this._deps.onPersist?.(job);
        await this._deps.bus.sendToTab(job.tabId, {
          action: ContentActions.ShowConfirmToast,
          modId: job.modId,
        });
        return;
      }
      checkAborted(job);

      // Gather runtime diagnostics
      const diagResp = await this._deps.bus.sendToTab(job.tabId, {
        action: ContentActions.GetDiagnostics,
      });
      const diagnostics: Partial<DiagnosticsSnapshot> =
        (diagResp as Partial<DiagnosticsSnapshot> | null) ?? {};

      // Visual verification call
      job.step = JobStep.Reviewing;
      await this._deps.onPersist?.(job);

      const base64 = screenshotDataUrl.replace(/^data:image\/png;base64,/, "");

      let verifyText: string;
      try {
        checkAborted(job);
        verifyText = await this._deps.client.complete({
          model: ModelId.Sonnet,
          system: this._deps.verificationPrompt,
          maxTokens: DEFAULT_VERIFY_MAX_TOKENS,
          timeoutMs: DEFAULT_VERIFY_TIMEOUT_MS,
          content: [
            { type: "image", source: { type: "base64", media_type: "image/png", data: base64 } },
            {
              type: "text",
              text:
                `USER'S ORIGINAL REQUEST: "${job.prompt}"\n\n` +
                "Evaluate the screenshot above against this request FIRST. " +
                "Does the page look different from the default site? Is the requested change visible?\n\n" +
                `Code that was injected:\nCSS: ${job.css}\nJS: ${job.js}\n\n` +
                `Attempt ${job.attempt} of ${maxAttempts}.${buildDiagnosticsText(diagnostics)}\n\n` +
                'Follow the 3-step verification framework. Only mark as "success" if the change is visible, matches intent, and nothing critical is broken.',
            },
          ],
        });
        checkAborted(job);
      } catch (err) {
        if ((err as { message?: string })?.message === "ABORTED") throw err;
        console.log(
          "[Tinker] Verification skipped:",
          (err as { message?: string })?.message,
        );
        job.step = JobStep.AwaitingConfirm;
        await this._deps.onPersist?.(job);
        await this._deps.bus.sendToTab(job.tabId, {
          action: ContentActions.ShowConfirmToast,
          modId: job.modId,
        });
        return;
      }

      const verifyResult = parseVerification(verifyText);

      if ("kind" in verifyResult) {
        // Parser couldn't decide — treat as success (matches v1 fallthrough).
        job.step = JobStep.AwaitingConfirm;
        await this._deps.onPersist?.(job);
        await this._deps.bus.sendToTab(job.tabId, {
          action: ContentActions.ShowConfirmToast,
          modId: job.modId,
        });
        return;
      }

      if (verifyResult.status === "success" || job.attempt >= maxAttempts) {
        job.verificationNotes =
          verifyResult.status === "success" ? verifyResult.notes : verifyResult.reasoning;
        job.step = JobStep.AwaitingConfirm;
        await this._deps.onPersist?.(job);

        // If we ran out of attempts but the model still said "fix", apply the
        // last fix as the final state. Matches v1 verification.js.
        if (
          verifyResult.status === "fix" &&
          (verifyResult.css || verifyResult.js)
        ) {
          job.css = verifyResult.css || job.css;
          job.js = verifyResult.js || job.js;
          await this._deps.bus.sendToTab(job.tabId, {
            action: ContentActions.Inject,
            mod: { id: job.modId, css: job.css, js: job.js } as ModRecord,
          });
          await sleep(DEFAULT_FINAL_FIX_DELAY_MS);
          try {
            job.screenshot = await this._deps.screenshotter.captureVisible();
          } catch (err) {
            console.warn(
              "[Tinker] Final screenshot capture failed:",
              (err as { message?: string })?.message,
            );
          }
        }

        await this._deps.bus.sendToTab(job.tabId, {
          action: ContentActions.ShowConfirmToast,
          modId: job.modId,
        });
        return;
      }

      // Status === "fix" and we have attempts remaining — retry.
      job.step = JobStep.Correcting;
      job.css = verifyResult.css || job.css;
      job.js = verifyResult.js || job.js;
      job.attempt += 1;
      await this._deps.onPersist?.(job);
      await this._deps.bus.sendToTab(job.tabId, {
        action: ContentActions.RemoveMod,
        modId: job.modId,
      });
    }
  }
}
