import { Steps, Actions, Models } from "../shared/constants.js";
import { sendToTab } from "../shared/messages.js";
import { callClaudeAPI, captureScreenshot } from "./api.js";
import { persistJobState, checkAborted } from "./jobs.js";
import { SHARPENING_SYSTEM_PROMPT } from "./prompts.js";

export async function runSharpeningPass(job) {
  try {
    job.step = Steps.SHARPENING;
    persistJobState();
    checkAborted(job);

    // Get modified elements from content script
    let elements = [];
    const elemResp = await sendToTab(job.tabId, { action: Actions.GET_MODIFIED_ELEMENTS, css: job.css });
    if (!elemResp) {
      console.log("[Tinker] Could not get modified elements for sharpening");
      return;
    }
    elements = elemResp.elements || [];

    if (elements.length === 0) return;

    job.sharpeningCount = elements.length;
    persistJobState();
    checkAborted(job);

    // Take full screenshot
    let fullScreenshot;
    try {
      fullScreenshot = await captureScreenshot();
    } catch (err) {
      console.warn("[Tinker] Could not capture screenshot for sharpening:", err?.message);
      return;
    }

    // Crop element screenshots via content script canvas
    const crops = [];
    for (const el of elements) {
      checkAborted(job);
      const cropResp = await sendToTab(job.tabId, {
        action: Actions.CROP_ELEMENT,
        rect: el.rect,
        screenshotDataUrl: fullScreenshot,
      });
      if (cropResp?.croppedDataUrl) {
        crops.push({
          selector: el.selector,
          styles: el.styles,
          croppedDataUrl: cropResp.croppedDataUrl,
        });
      }
    }

    if (crops.length === 0) return;

    // Batch up to 4 crops per API call, max 3 calls
    const BATCH_SIZE = 4;
    const MAX_CALLS = 3;
    const allIssues = [];

    for (let i = 0; i < crops.length && i < BATCH_SIZE * MAX_CALLS; i += BATCH_SIZE) {
      checkAborted(job);
      const batch = crops.slice(i, i + BATCH_SIZE);

      const content = [];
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
        const respText = await callClaudeAPI(SHARPENING_SYSTEM_PROMPT, content, 4096, 30000, Models.SONNET);
        checkAborted(job);

        // Parse <ISSUE> tags
        const issueRegex = /<ISSUE\s+severity="(moderate|major)"\s+selector="([^"]+)">\s*<FIX>([\s\S]*?)<\/FIX>\s*<REASON>([\s\S]*?)<\/REASON>\s*<\/ISSUE>/g;
        let match;
        while ((match = issueRegex.exec(respText)) !== null) {
          allIssues.push({
            severity: match[1],
            selector: match[2],
            fix: match[3].trim(),
            reason: match[4].trim(),
          });
        }
      } catch (err) {
        if (err.message === "ABORTED") throw err;
        console.log("[Tinker] Sharpening API call failed:", err.message);
      }
    }

    // Filter moderate/major and append fix CSS
    const fixes = allIssues.filter((i) => i.severity === "moderate" || i.severity === "major");
    if (fixes.length > 0) {
      let fixCSS = "\n/* Tinker sharpening fixes */\n";
      for (const fix of fixes) {
        fixCSS += `${fix.selector} { ${fix.fix} }\n`;
      }
      job.css += fixCSS;

      // Re-inject with sharpening fixes
      const mod = { id: job.modId, css: job.css, js: job.js };
      await sendToTab(job.tabId, { action: Actions.INJECT, mod });

      // Take final screenshot
      await new Promise((r) => setTimeout(r, 1000));
      try {
        job.screenshot = await captureScreenshot();
      } catch (err) {
        console.warn("[Tinker] Final sharpening screenshot failed:", err?.message);
      }
    }

    console.log("[Tinker] Sharpening complete:", fixes.length, "fixes applied");
  } catch (err) {
    if (err.message === "ABORTED") throw err;
    console.log("[Tinker] Sharpening pass error:", err.message);
  }
  job.step = Steps.SHARPENING_DONE;
}
