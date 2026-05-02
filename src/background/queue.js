import { Actions } from "../shared/constants.js";
import { sendToTab } from "../shared/messages.js";
import { getAllStorageKeys } from "../shared/storage.js";
import { createJob, getActiveJob, setActiveJob, persistJobState } from "./jobs.js";
import { runFeedbackLoop } from "./main.js";

let jobQueue = [];

export function getQueue() {
  return jobQueue;
}

export function addToQueue(item) {
  const entry = {
    id: "q_" + Date.now(),
    prompt: item.prompt,
    scope: item.scope,
    storageKey: item.storageKey,
    url: item.url,
    hostname: item.hostname,
    tabId: item.tabId,
    modelOverride: item.modelOverride || "auto",
    modeOverride: item.modeOverride || "verified",
  };
  jobQueue.push(entry);
  persistQueue();
  return entry;
}

export function editQueueItem(id, prompt) {
  const item = jobQueue.find((q) => q.id === id);
  if (item) {
    item.prompt = prompt;
    persistQueue();
  }
}

export function removeQueueItem(id) {
  jobQueue = jobQueue.filter((q) => q.id !== id);
  persistQueue();
}

async function persistQueue() {
  await browser.storage.local.set({ jobQueue });
}

export async function restoreQueue() {
  const { jobQueue: saved } = await browser.storage.local.get("jobQueue");
  if (saved && Array.isArray(saved)) {
    jobQueue = saved;
  }
}

export async function processNextInQueue() {
  if (jobQueue.length === 0 || getActiveJob()) return;

  const next = jobQueue.shift();
  persistQueue();
  console.log("[Tinker] Starting queued job:", next.prompt);

  // Get a fresh DOM snapshot
  let domSnapshot = "";
  const snapResp = await sendToTab(next.tabId, { action: Actions.GET_SNAPSHOT });
  if (!snapResp) {
    console.log("[Tinker] Could not get snapshot for queued job, skipping");
    processNextInQueue();
    return;
  }
  domSnapshot = snapResp.snapshot;

  // Gather existing prompts
  const keys = getAllStorageKeys(next.hostname, next.url);
  const stored = await browser.storage.local.get(keys);
  const existingPrompts = [];
  for (const key of keys) {
    for (const mod of stored[key] || []) {
      if (mod.enabled) existingPrompts.push(mod.prompt);
    }
  }

  const job = createJob({
    tabId: next.tabId,
    prompt: next.prompt,
    scope: next.scope,
    url: next.url,
    hostname: next.hostname,
    storageKey: next.storageKey,
    existingPrompts,
    modelOverride: next.modelOverride,
    modeOverride: next.modeOverride,
  });

  setActiveJob(job);
  persistJobState();

  const currentJob = job;
  runFeedbackLoop(domSnapshot).catch((err) => {
    if (getActiveJob() === currentJob && !currentJob.aborted) {
      currentJob.step = "error";
      currentJob.error = err.message;
      persistJobState();
    }
  });
}
