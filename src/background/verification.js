import { Steps, Actions, Models } from "../shared/constants.js";
import { sendToTab } from "../shared/messages.js";
import { callClaudeAPI, captureScreenshot } from "./api.js";
import { extractVerification } from "./extraction.js";
import { persistJobState, checkAborted } from "./jobs.js";
import { VERIFICATION_SYSTEM_PROMPT } from "./prompts.js";

const MAX_ATTEMPTS = 2;

export async function injectAndVerifyLoop(job) {
  while (job.attempt <= MAX_ATTEMPTS) {
    checkAborted(job);

    // Inject
    job.step = Steps.INJECTING;
    persistJobState();
    const mod = { id: job.modId, css: job.css, js: job.js };

    const injectResp = await sendToTab(job.tabId, { action: Actions.INJECT, mod });
    if (injectResp === null) {
      throw new Error("Could not inject into page. The tab may have been closed or navigated away.");
    }

    checkAborted(job);

    // Wait for render
    job.step = Steps.SCREENSHOTTING;
    persistJobState();
    await new Promise((r) => setTimeout(r, 1500));

    checkAborted(job);

    // Capture screenshot
    let screenshotDataUrl;
    try {
      screenshotDataUrl = await captureScreenshot();
      job.screenshot = screenshotDataUrl;
    } catch (err) {
      console.warn("[Tinker] Screenshot capture failed:", err?.message);
      job.step = Steps.AWAITING_CONFIRM;
      persistJobState();
      await sendToTab(job.tabId, { action: Actions.SHOW_CONFIRM_TOAST, modId: job.modId });
      return;
    }

    checkAborted(job);

    // Gather runtime diagnostics
    let diagnostics = {};
    const diagResp = await sendToTab(job.tabId, { action: Actions.GET_DIAGNOSTICS });
    if (diagResp) diagnostics = diagResp;

    // Always run visual verification. The user chose Verified mode — they want
    // the screenshot checked. "Code exists in the DOM" does NOT mean it worked.
    // Send to Claude for visual verification
    job.step = Steps.REVIEWING;
    persistJobState();

    const base64 = screenshotDataUrl.replace(/^data:image\/png;base64,/, "");

    const diagnosticsText = `\n\nRuntime Diagnostics:\n- Broken images: ${diagnostics.brokenImages ?? "unknown"}/${diagnostics.totalImages ?? "unknown"}\n- JS errors: ${diagnostics.jsErrors && diagnostics.jsErrors.length > 0 ? diagnostics.jsErrors.join("; ") : "none"}\n- Tinker styles injected: ${diagnostics.pageforgeStylesApplied ?? "unknown"}\n- Tinker scripts injected: ${diagnostics.pageforgeScriptsApplied ?? "unknown"}\n- Tinker elements in DOM: ${diagnostics.pageforgeScriptsPresent ?? "unknown"}\n- Body scroll height: ${diagnostics.bodyHeight ?? "unknown"}px (viewport: ${diagnostics.viewportHeight ?? "unknown"}px)\n- Unloaded lazy images: ${diagnostics.unloadedLazyImages ?? "unknown"}`;

    const verifyContent = [
      {
        type: "image",
        source: { type: "base64", media_type: "image/png", data: base64 },
      },
      {
        type: "text",
        text: `USER'S ORIGINAL REQUEST: "${job.prompt}"\n\nEvaluate the screenshot above against this request FIRST. Does the page look different from the default site? Is the requested change visible?\n\nCode that was injected:\nCSS: ${job.css}\nJS: ${job.js}\n\nAttempt ${job.attempt} of ${MAX_ATTEMPTS}.${diagnosticsText}\n\nFollow the 3-step verification framework. Only mark as "success" if the change is visible, matches intent, and nothing critical is broken.`,
      },
    ];

    let verifyResult;
    try {
      checkAborted(job);
      const verifyText = await callClaudeAPI(VERIFICATION_SYSTEM_PROMPT, verifyContent, 4096, 30000, Models.SONNET);
      checkAborted(job);
      verifyResult = extractVerification(verifyText);
    } catch (err) {
      if (err.message === "ABORTED") throw err;
      console.log("[Tinker] Verification skipped:", err.message);
      job.step = Steps.AWAITING_CONFIRM;
      persistJobState();
      await sendToTab(job.tabId, { action: Actions.SHOW_CONFIRM_TOAST, modId: job.modId });
      return;
    }

    if (verifyResult.status === "success" || job.attempt >= MAX_ATTEMPTS) {
      job.verificationNotes = verifyResult.notes || verifyResult.reasoning || null;
      job.step = Steps.AWAITING_CONFIRM;
      persistJobState();

      if (verifyResult.status === "fix" && (verifyResult.css || verifyResult.js)) {
        job.css = verifyResult.css || job.css;
        job.js = verifyResult.js || job.js;
        const fixMod = { id: job.modId, css: job.css, js: job.js };
        await sendToTab(job.tabId, { action: Actions.INJECT, mod: fixMod });
        await new Promise((r) => setTimeout(r, 1000));
        try {
          job.screenshot = await captureScreenshot();
        } catch (err) {
          console.warn("[Tinker] Final screenshot capture failed:", err?.message);
        }
      }

      await sendToTab(job.tabId, { action: Actions.SHOW_CONFIRM_TOAST, modId: job.modId });
      return;
    }

    if (verifyResult.status === "fix") {
      job.step = Steps.CORRECTING;
      job.css = verifyResult.css || job.css;
      job.js = verifyResult.js || job.js;
      job.attempt++;
      persistJobState();

      await sendToTab(job.tabId, { action: Actions.REMOVE_MOD, modId: job.modId });

      continue;
    }

    // Unknown status — treat as success
    job.step = Steps.AWAITING_CONFIRM;
    persistJobState();
    await sendToTab(job.tabId, { action: Actions.SHOW_CONFIRM_TOAST, modId: job.modId });
    return;
  }
}
