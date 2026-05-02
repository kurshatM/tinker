import "../shared/polyfill.js";
import { Actions, Steps, Models } from "../shared/constants.js";
import { sendToTab } from "../shared/messages.js";
import { getAllStorageKeys } from "../shared/storage.js";
import { SYSTEM_PROMPT } from "./prompts.js";
import { callClaudeAPI, classifyComplexity, getModelForComplexity, captureScreenshot, testApiKey } from "./api.js";
import { extractGeneration } from "./extraction.js";
import {
  getActiveJob, setActiveJob, clearActiveJob,
  createJob, persistJobState, restoreJobState, checkAborted,
} from "./jobs.js";
import { injectAndVerifyLoop } from "./verification.js";
import { runSharpeningPass } from "./sharpening.js";
import {
  getQueue, addToQueue, editQueueItem, removeQueueItem,
  processNextInQueue, restoreQueue,
} from "./queue.js";

// ---- Service worker keepalive for long-running API calls ----
// In MV3, setInterval alone isn't reliable — Chrome can kill the worker anyway.
// An open runtime.connect port is the only guaranteed way to keep it alive.
// The content script opens a port when a job starts, and we track it here.
let keepAlivePort = null;
let keepAliveInterval = null;

function startKeepAlive() {
  if (keepAliveInterval) return;
  // Ping the content script to open a keepalive port
  const job = getActiveJob();
  if (job) {
    sendToTab(job.tabId, { action: Actions.OPEN_KEEPALIVE });
  }
  // Fallback: setInterval as a secondary keepalive
  keepAliveInterval = setInterval(() => {
    if (!getActiveJob()) stopKeepAlive();
  }, 20000);
}

function stopKeepAlive() {
  if (keepAliveInterval) {
    clearInterval(keepAliveInterval);
    keepAliveInterval = null;
  }
  if (keepAlivePort) {
    try { keepAlivePort.disconnect(); } catch {}
    keepAlivePort = null;
  }
  // Tell content script to close its port
  const job = getActiveJob();
  if (job) {
    sendToTab(job.tabId, { action: Actions.CLOSE_KEEPALIVE });
  }
}

// Accept keepalive port connections from content scripts
browser.runtime.onConnect.addListener((port) => {
  if (port.name === "tinker-keepalive") {
    keepAlivePort = port;
    port.onDisconnect.addListener(() => {
      if (keepAlivePort === port) keepAlivePort = null;
    });
  }
});

// ---- Startup: restore persisted state ----
restoreJobState();
restoreQueue();

// ---- Core feedback loop ----

// Safety timeout for the entire feedback loop — 3 minutes max
const FEEDBACK_LOOP_TIMEOUT_MS = 180000;

export async function runFeedbackLoop(domSnapshot) {
  const job = getActiveJob();
  if (!job) return;

  startKeepAlive();

  // Set a hard ceiling so the job never hangs forever
  const loopTimeout = setTimeout(() => {
    if (getActiveJob() === job && !job.aborted && job.step !== Steps.AWAITING_CONFIRM) {
      console.warn("[Tinker] Feedback loop timed out after 3 minutes");
      job.step = Steps.ERROR;
      job.error = "Request timed out. Try a simpler change or check your connection.";
      persistJobState();
      stopKeepAlive();
    }
  }, FEEDBACK_LOOP_TIMEOUT_MS);

  try {
    // Step 0: Determine model
    job.step = Steps.CLASSIFYING;
    persistJobState();
    checkAborted(job);

    let genModel;
    const override = job.modelOverride || "auto";
    if (override === "opus") {
      genModel = Models.OPUS;
      console.log("[Tinker] Model forced: Opus");
    } else if (override === "sonnet") {
      genModel = Models.SONNET;
      console.log("[Tinker] Model forced: Sonnet");
    } else {
      const complexity = await classifyComplexity(job.prompt);
      checkAborted(job);
      genModel = getModelForComplexity(complexity);
      console.log("[Tinker] Auto-classified:", complexity, "→", genModel);
    }

    job.model = genModel;

    // Show tinkering toast on the page
    await sendToTab(job.tabId, { action: Actions.SHOW_FIXING_SPINNER, message: "Tinkering..." });

    // Step 1: Generate code
    job.step = Steps.GENERATING;
    persistJobState();
    checkAborted(job);

    let userMessage = `Page URL: ${job.url}\n\nDOM Snapshot:\n${domSnapshot}`;
    if (job.existingPrompts.length > 0) {
      userMessage += `\n\nExisting modifications already applied (for context):\n`;
      job.existingPrompts.forEach((p, i) => {
        userMessage += `${i + 1}. "${p}"\n`;
      });
    }
    userMessage += `\n\nUser request: ${job.prompt}`;

    const genText = await callClaudeAPI(SYSTEM_PROMPT, userMessage, 16384, 0, genModel);
    checkAborted(job);

    const genResult = extractGeneration(genText);
    job.css = genResult.css;
    job.js = genResult.js;

    console.log("[Tinker] Generated CSS length:", genResult.css.length, "JS length:", genResult.js.length);
    if (genResult.css) console.log("[Tinker] CSS preview:", genResult.css.slice(0, 300));
    if (genResult.js) console.log("[Tinker] JS preview:", genResult.js.slice(0, 300));

    // If Claude returned nothing usable, error out instead of injecting empty code
    if (!genResult.css.trim() && !genResult.js.trim()) {
      console.error("[Tinker] Empty generation! Raw response:", genText.slice(0, 500));
      throw new Error("Could not generate code for this request. Try rephrasing or being more specific.");
    }

    const mode = job.modeOverride || "verified";

    if (mode === "quick") {
      // Quick mode: inject and show toast immediately
      job.step = Steps.INJECTING;
      persistJobState();
      const mod = { id: job.modId, css: job.css, js: job.js };
      const injectResp = await sendToTab(job.tabId, { action: Actions.INJECT, mod });
      if (injectResp === null) {
        throw new Error("Could not inject into page. The tab may have been closed or navigated away.");
      }
      checkAborted(job);
      await new Promise((r) => setTimeout(r, 500));
      try {
        job.screenshot = await captureScreenshot();
      } catch (err) {
        console.warn("[Tinker] Quick mode screenshot failed:", err?.message);
      }
      job.step = Steps.AWAITING_CONFIRM;
      persistJobState();
      await sendToTab(job.tabId, { action: Actions.SHOW_CONFIRM_TOAST, modId: job.modId });
      return;
    }

    // Verified and Perfected modes
    await injectAndVerifyLoop(job);

    // Perfected mode: sharpening pass
    if (mode === "perfected" && !job.aborted) {
      await sendToTab(job.tabId, { action: Actions.REMOVE_CONFIRM_TOAST });
      await runSharpeningPass(job);
      job.step = Steps.AWAITING_CONFIRM;
      persistJobState();
      await sendToTab(job.tabId, { action: Actions.SHOW_CONFIRM_TOAST, modId: job.modId });
    }
  } catch (err) {
    clearTimeout(loopTimeout);
    if (err.message === "ABORTED") {
      stopKeepAlive();
      return;
    }
    job.step = Steps.ERROR;
    job.error = err.message;
    persistJobState();
    stopKeepAlive();
    return;
  }
  clearTimeout(loopTimeout);
  stopKeepAlive();
}

// ---- Legacy generate handler ----

async function handleGenerate({ prompt, domSnapshot, url, existingPrompts }) {
  try {
    let userMessage = `Page URL: ${url}\n\nDOM Snapshot:\n${domSnapshot}`;
    if (existingPrompts && existingPrompts.length > 0) {
      userMessage += `\n\nExisting modifications already applied to this page (for context):\n`;
      existingPrompts.forEach((p, i) => {
        userMessage += `${i + 1}. "${p}"\n`;
      });
    }
    userMessage += `\n\nUser request: ${prompt}`;
    const text = await callClaudeAPI(SYSTEM_PROMPT, userMessage);
    const result = extractGeneration(text);
    return { css: result.css, js: result.js };
  } catch (err) {
    return { error: err.message };
  }
}

// ---- User confirmation ----

async function handleUserConfirm(confirmed) {
  const job = getActiveJob();
  if (!job) return { ok: false, error: "No active job" };

  if (confirmed) {
    const mod = {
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

    const storageKey = job.storageKey;
    console.log("[Tinker] Saving mod:", mod.id, "to key:", storageKey);
    const existing = await browser.storage.local.get(storageKey);
    const mods = existing[storageKey] || [];
    // Idempotent: update existing mod if present (e.g., after background restart)
    const existingIdx = mods.findIndex((m) => m.id === mod.id);
    if (existingIdx >= 0) {
      mods[existingIdx] = mod;
    } else {
      mods.push(mod);
    }
    await browser.storage.local.set({ [storageKey]: mods });
    console.log("[Tinker] Save complete");

    await sendToTab(job.tabId, { action: Actions.REMOVE_CONFIRM_TOAST });

    job.step = Steps.DONE;
    clearActiveJob();
    stopKeepAlive();
    await browser.storage.local.remove("activeJob");

    processNextInQueue();
    return { ok: true };
  } else {
    await sendToTab(job.tabId, { action: Actions.REMOVE_CONFIRM_TOAST });
    job.step = "review_requested";
    persistJobState();
    return { ok: true };
  }
}

// ---- Retry with feedback ----

async function handleRetryWithFeedback(feedback, senderTabId) {
  const oldJob = getActiveJob();
  const tabId = oldJob ? oldJob.tabId : senderTabId;
  const originalPrompt = oldJob ? oldJob.prompt : "";
  const scope = oldJob ? oldJob.scope : "page";
  const url = oldJob ? oldJob.url : "";
  const hostname = oldJob ? oldJob.hostname : "";
  const storageKey = oldJob ? oldJob.storageKey : "";
  const existingPrompts = oldJob ? oldJob.existingPrompts : [];
  const modelOverride = oldJob ? oldJob.modelOverride : "auto";
  const modeOverride = oldJob ? oldJob.modeOverride : "verified";

  // Abort and clean up old job
  if (oldJob) {
    oldJob.aborted = true;
    await sendToTab(tabId, { action: Actions.REMOVE_MOD, modId: oldJob.modId });
    await sendToTab(tabId, { action: Actions.REMOVE_CONFIRM_TOAST });
  }

  await sendToTab(tabId, { action: Actions.SHOW_FIXING_SPINNER, message: "Re-tinkering..." });

  // Get a fresh DOM snapshot
  let domSnapshot = "";
  const snapResp = await sendToTab(tabId, { action: Actions.GET_SNAPSHOT });
  if (snapResp) domSnapshot = snapResp.snapshot;

  const combinedPrompt = `${originalPrompt}, ${feedback}`;

  const job = createJob({
    tabId,
    prompt: combinedPrompt,
    scope,
    url,
    hostname,
    storageKey,
    existingPrompts,
    modelOverride,
    modeOverride,
  });

  setActiveJob(job);
  persistJobState();

  const currentJob = job;
  runFeedbackLoop(domSnapshot).catch((err) => {
    if (getActiveJob() === currentJob && !currentJob.aborted) {
      currentJob.step = Steps.ERROR;
      currentJob.error = err.message;
      persistJobState();
    }
  });

  return { ok: true, modId: job.modId };
}

// ---- Cancel job ----

async function handleCancelJob() {
  const job = getActiveJob();
  if (!job) return { ok: true };

  job.aborted = true;
  await sendToTab(job.tabId, { action: Actions.REMOVE_MOD, modId: job.modId });
  await sendToTab(job.tabId, { action: Actions.REMOVE_CONFIRM_TOAST });

  clearActiveJob();
  await browser.storage.local.remove("activeJob");
  return { ok: true };
}

// ---- Message router ----

browser.runtime.onMessage.addListener((message, sender, sendResponse) => {
  switch (message.action) {
    case Actions.GENERATE:
      handleGenerate(message).then(sendResponse);
      return true;

    case Actions.START_JOB: {
      const job = createJob({
        tabId: message.tabId,
        prompt: message.prompt,
        scope: message.scope,
        url: message.url,
        hostname: message.hostname,
        storageKey: message.storageKey,
        existingPrompts: message.existingPrompts,
        modelOverride: message.modelOverride,
        modeOverride: message.modeOverride,
      });
      setActiveJob(job);
      persistJobState();
      const currentJob = job;
      runFeedbackLoop(message.domSnapshot).catch((err) => {
        if (getActiveJob() === currentJob && !currentJob.aborted) {
          currentJob.step = Steps.ERROR;
          currentJob.error = err.message;
          persistJobState();
        }
      });
      sendResponse({ ok: true, modId: job.modId });
      return;
    }

    case Actions.GET_JOB_STATUS: {
      const activeJob = getActiveJob();
      if (!activeJob) {
        sendResponse({ active: false });
      } else {
        sendResponse({
          active: true,
          step: activeJob.step,
          attempt: activeJob.attempt,
          modId: activeJob.modId,
          screenshot: activeJob.screenshot,
          error: activeJob.error,
          prompt: activeJob.prompt,
          model: activeJob.model,
          scope: activeJob.scope,
          sharpeningCount: activeJob.sharpeningCount || 0,
        });
      }
      return;
    }

    case Actions.USER_CONFIRM:
      handleUserConfirm(message.confirmed).then(sendResponse);
      return true;

    case Actions.RETRY_WITH_FEEDBACK:
      handleRetryWithFeedback(message.feedback, message.tabId).then(sendResponse);
      return true;

    case Actions.CANCEL_JOB:
      handleCancelJob().then(sendResponse);
      return true;

    case Actions.TEST_API_KEY:
      testApiKey(message.key).then(sendResponse);
      return true;

    // Queue handlers
    case Actions.QUEUE_JOB: {
      const entry = addToQueue(message);
      sendResponse({ ok: true, queueId: entry.id });
      return;
    }

    case Actions.GET_QUEUE:
      sendResponse({ queue: getQueue() });
      return;

    case Actions.EDIT_QUEUE_ITEM:
      editQueueItem(message.id, message.prompt);
      sendResponse({ ok: true });
      return;

    case Actions.REMOVE_QUEUE_ITEM:
      removeQueueItem(message.id);
      sendResponse({ ok: true });
      return;
  }
});
