import { Steps, Actions } from "../shared/constants.js";
import { sendToTab } from "../shared/messages.js";

let activeJob = null;

export function getActiveJob() {
  return activeJob;
}

export function setActiveJob(job) {
  activeJob = job;
}

export function clearActiveJob() {
  activeJob = null;
}

/**
 * Create a new job with defaults. Eliminates the 3x duplicated 20-field literal.
 */
export function createJob(params) {
  return {
    tabId: params.tabId,
    prompt: params.prompt,
    scope: params.scope,
    url: params.url,
    hostname: params.hostname,
    storageKey: params.storageKey,
    modId: `mod_${Date.now()}`,
    step: Steps.CLASSIFYING,
    attempt: 1,
    css: "",
    js: "",
    screenshot: null,
    error: null,
    verificationNotes: null,
    existingPrompts: params.existingPrompts || [],
    model: null,
    aborted: false,
    modelOverride: params.modelOverride || "auto",
    modeOverride: params.modeOverride || "verified",
    sharpeningCount: 0,
  };
}

export async function persistJobState() {
  if (!activeJob) {
    await browser.storage.local.remove("activeJob");
    return;
  }
  const { screenshot, ...jobWithoutScreenshot } = activeJob;
  await browser.storage.local.set({ activeJob: jobWithoutScreenshot });
}

export async function restoreJobState() {
  const { activeJob: saved } = await browser.storage.local.get("activeJob");
  if (saved && saved.step && saved.step !== Steps.DONE && saved.step !== Steps.ERROR) {
    saved.screenshot = null;
    saved.aborted = false;
    if (
      saved.step === Steps.GENERATING ||
      saved.step === Steps.INJECTING ||
      saved.step === Steps.SCREENSHOTTING ||
      saved.step === Steps.REVIEWING ||
      saved.step === Steps.CORRECTING
    ) {
      saved.step = Steps.AWAITING_CONFIRM;
    }
    activeJob = saved;
    await sendToTab(saved.tabId, { action: Actions.SHOW_CONFIRM_TOAST, modId: saved.modId });
  } else {
    await browser.storage.local.remove("activeJob");
  }
}

export function checkAborted(job) {
  if (job.aborted) {
    throw new Error("ABORTED");
  }
}
