import "../shared/polyfill.js";
import { Actions } from "../shared/constants.js";
import { getStorageKey, getAllStorageKeys } from "../shared/storage.js";
import { createAnimatedLine } from "./animated-line.js";

document.addEventListener("DOMContentLoaded", async () => {
  // ---- Element refs ----
  const scrollContainer = document.getElementById("scroll-container");
  const scrollPaper = document.getElementById("scroll-paper");
  const frameSetup = document.getElementById("frame-setup");
  const frameMain = document.getElementById("frame-main");
  const promptInput = document.getElementById("prompt-input");
  const inputHint = document.querySelector(".input-hint");
  const defaultView = document.getElementById("default-view");
  const forgeView = document.getElementById("forge-view");
  const forgeStatus = document.getElementById("forge-status");
  const progressBarFill = document.getElementById("progress-bar-fill");
  const errorMsg = document.getElementById("error-msg");
  const modsList = document.getElementById("mods-list");
  const clearAllBtn = document.getElementById("clear-all-btn");
  const scopePage = document.getElementById("scope-page");
  const scopeDomain = document.getElementById("scope-domain");
  const cancelBtn = document.getElementById("cancel-btn");
  const changeKeyBtn = document.getElementById("change-key-btn");
  const modelRadios = document.querySelectorAll('input[name="model"]');
  const queueSection = document.getElementById("queue-section");
  const queueList = document.getElementById("queue-list");
  const retryBtn = document.getElementById("retry-btn");
  const domainBadge = document.getElementById("domain-badge");

  // Setup screen refs
  const apiKeyInput = document.getElementById("api-key-input");
  const saveKeyBtn = document.getElementById("save-key-btn");
  const testKeyBtn = document.getElementById("test-key-btn");
  const setupStatus = document.getElementById("setup-status");

  let scope = "page";
  let modelPref = "auto";
  let modePref = "verified";
  let currentTab = null;
  let currentHostname = "";
  let currentUrl = "";
  let pollInterval = null;
  let hasApiKey = false;
  let isForging = false;
  let lastPrompt = "";

  // ---- Frame switching ----
  function showSetupFrame() {
    frameSetup.classList.remove("hidden");
    frameMain.classList.add("hidden");
  }

  function showMainFrame() {
    frameSetup.classList.add("hidden");
    frameMain.classList.remove("hidden");
  }

  // ---- Trigger scroll unfurl ----
  requestAnimationFrame(() => {
    scrollContainer.classList.add("scroll-open");
  });

  // ---- Init ----
  const tabs = await browser.tabs.query({ active: true, currentWindow: true });
  currentTab = tabs[0];
  if (currentTab) {
    const url = new URL(currentTab.url);
    currentHostname = url.hostname;
    currentUrl = currentTab.url;
  }

  const { apiKey, modelPreference, modePreference, scopePreference } = await browser.storage.local.get([
    "apiKey",
    "modelPreference",
    "modePreference",
    "scopePreference",
  ]);
  hasApiKey = !!apiKey;

  if (hasApiKey) {
    showMainFrame();
  }

  if (apiKey) {
    apiKeyInput.value = apiKey;
  }

  if (modelPreference) {
    modelPref = modelPreference;
    for (const r of modelRadios) {
      r.checked = r.value === modelPref;
    }
  }

  if (modePreference) {
    modePref = modePreference;
    document.querySelectorAll(".mode-opt").forEach((el) => {
      el.classList.toggle("active", el.dataset.mode === modePref);
    });
  }

  // Restore scope from storage
  if (scopePreference && scopePreference === "domain") {
    scope = "domain";
    scopeDomain.classList.add("active");
    scopePage.classList.remove("active");
    scrollPaper.classList.add("domain-mode");
    domainBadge.classList.remove("hidden");
  }

  // ---- Enter key on API key input ----
  apiKeyInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") saveKeyBtn.click();
  });

  // ---- Mode toggle with animated underline ----
  const modeSelectEl = document.getElementById("mode-select");
  const modeLine = document.getElementById("mode-line");
  const modeAnim = createAnimatedLine(modeSelectEl, modeLine);

  document.querySelectorAll(".mode-opt").forEach((opt) => {
    opt.addEventListener("click", async (e) => {
      e.preventDefault();
      const mode = opt.dataset.mode;
      if (mode === modePref) return;
      const oldActive = modeSelectEl.querySelector(".mode-opt.active");
      modeAnim.animate(oldActive, opt);
      modePref = mode;
      document.querySelectorAll(".mode-opt").forEach((el) => {
        el.classList.toggle("active", el.dataset.mode === modePref);
      });
      await browser.storage.local.set({ modePreference: modePref });
    });
  });

  setTimeout(() => {
    const activeMode = modeSelectEl.querySelector(".mode-opt.active");
    if (activeMode) {
      modeLine.style.transition = "none";
      modeAnim.position(activeMode);
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          modeLine.style.transition = "";
        });
      });
    }
  }, 900);

  // ---- Setup screen: Save key ----
  saveKeyBtn.addEventListener("click", async () => {
    const key = apiKeyInput.value.trim();
    if (!key) {
      showSetupStatus("Enter an API key.", "error");
      return;
    }
    if (!key.startsWith("sk-ant-")) {
      showSetupStatus("API key should start with sk-ant-", "error");
      return;
    }
    await browser.storage.local.set({ apiKey: key });
    showSetupStatus("Saved.", "success");
    hasApiKey = true;
    setTimeout(() => {
      showMainFrame();
    }, 300);
  });

  // ---- Setup screen: Test key (via background) ----
  testKeyBtn.addEventListener("click", async () => {
    const key = apiKeyInput.value.trim();
    if (!key) {
      showSetupStatus("Enter an API key first.", "error");
      return;
    }
    if (!key.startsWith("sk-ant-")) {
      showSetupStatus("API key should start with sk-ant-", "error");
      return;
    }
    showSetupStatus("Testing...", "success");
    try {
      const result = await browser.runtime.sendMessage({ action: Actions.TEST_API_KEY, key });
      if (result.ok) {
        showSetupStatus("Connection successful.", "success");
      } else {
        showSetupStatus(result.error || "Could not connect.", "error");
      }
    } catch (err) {
      showSetupStatus("Could not connect. Check your internet.", "error");
    }
  });

  function showSetupStatus(msg, type) {
    setupStatus.textContent = msg;
    setupStatus.className = `setup-status ${type}`;
  }

  // ---- Change API key (switch to setup) ----
  changeKeyBtn.addEventListener("click", (e) => {
    e.preventDefault();
    if (isForging) {
      hideForge();
    }
    errorMsg.classList.add("hidden");
    showSetupFrame();
  });

  // ---- Model select ----
  for (const r of modelRadios) {
    r.addEventListener("change", async () => {
      modelPref = r.value;
      await browser.storage.local.set({ modelPreference: modelPref });
    });
  }

  // ---- Scope toggle with animated underline ----
  const scopeSelect = document.getElementById("scope-select");
  const scopeLine = document.getElementById("scope-line");
  const scopeAnim = createAnimatedLine(scopeSelect, scopeLine);

  scopePage.addEventListener("click", (e) => {
    e.preventDefault();
    if (scope === "page") return;
    scopeAnim.animate(scopeDomain, scopePage);
    scope = "page";
    scopePage.classList.add("active");
    scopeDomain.classList.remove("active");
    scrollPaper.classList.remove("domain-mode");
    domainBadge.classList.add("hidden");
    browser.storage.local.set({ scopePreference: scope });
    renderMods();
  });

  scopeDomain.addEventListener("click", (e) => {
    e.preventDefault();
    if (scope === "domain") return;
    scopeAnim.animate(scopePage, scopeDomain);
    scope = "domain";
    scopeDomain.classList.add("active");
    scopePage.classList.remove("active");
    scrollPaper.classList.add("domain-mode");
    domainBadge.classList.remove("hidden");
    browser.storage.local.set({ scopePreference: scope });
    renderMods();
  });

  setTimeout(() => {
    scopeLine.style.transition = "none";
    scopeAnim.position(scope === "domain" ? scopeDomain : scopePage);
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        scopeLine.style.transition = "";
      });
    });
  }, 900);

  // ---- Progress bar ----
  const stepProgress = {
    classifying: 5,
    generating: 15,
    injecting: 45,
    screenshotting: 55,
    reviewing: 70,
    correcting: 80,
    sharpening: 90,
    awaiting_confirm: 100,
    done: 100,
  };

  function updateProgressBar(step) {
    if (step === "awaiting_confirm" || step === "done") {
      progressBarFill.classList.remove("indeterminate");
      progressBarFill.style.width = "100%";
    } else {
      progressBarFill.classList.add("indeterminate");
    }
  }

  // ---- Step text mapping ----
  const stepLabels = {
    classifying: "Analyzing task...",
    generating: "Generating code",
    injecting: "Injecting modifications...",
    screenshotting: "Taking screenshot...",
    reviewing: "Reviewing result...",
    correcting: "Auto-correcting",
    sharpening: "Sharpening...",
    awaiting_confirm: "Done - check the page",
  };

  function getStepText(step, attempt, model, sharpeningCount) {
    let text = stepLabels[step] || step;
    if (step === "generating" && model) {
      const label = model.includes("sonnet") ? "Sonnet" : model.includes("opus") ? "Opus" : "";
      if (label) text += ` (${label})`;
      text += "...";
    } else if (step === "correcting") {
      text += ` (${attempt || 1}/3)...`;
    } else if (step === "sharpening" && sharpeningCount) {
      text = `Sharpening ${sharpeningCount} elements...`;
    }
    return text;
  }

  // ---- Show/hide forge view ----
  function showForge(statusText, scrollToForge) {
    isForging = true;
    forgeView.classList.remove("hidden");
    forgeStatus.textContent = statusText || "Analyzing task...";
    errorMsg.classList.add("hidden");
    if (scrollToForge) {
      forgeView.scrollIntoView({ behavior: "smooth", block: "start" });
    }
    inputHint.innerHTML =
      '<svg class="icon" viewBox="0 0 16 16" width="13" height="13"><path d="M2 13h12M8 3v7M5 7l3 3 3-3" stroke="currentColor" stroke-width="1.5" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg> Enter to queue';
    promptInput.disabled = false;
    promptInput.placeholder = "Queue another change...";
  }

  function hideForge() {
    isForging = false;
    forgeView.classList.add("hidden");
    defaultView.classList.remove("hidden");
    progressBarFill.classList.remove("indeterminate");
    progressBarFill.style.width = "0%";
    inputHint.innerHTML =
      '<svg class="icon" viewBox="0 0 16 16" width="13" height="13"><path d="M2 13h12M8 3v7M5 7l3 3 3-3" stroke="currentColor" stroke-width="1.5" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg> Enter to tinker';
    promptInput.disabled = false;
    promptInput.placeholder = "Describe what to change...";
    queueSection.classList.add("hidden");
  }

  // ---- Cancel ----
  cancelBtn.addEventListener("click", async (e) => {
    e.preventDefault();
    await browser.runtime.sendMessage({ action: Actions.CANCEL_JOB });
    stopPolling();
    hideForge();
    renderMods();
  });

  // ---- Retry ----
  retryBtn.addEventListener("click", () => {
    if (lastPrompt) {
      promptInput.value = lastPrompt;
      retryBtn.classList.add("hidden");
      errorMsg.classList.add("hidden");
      applyOrQueue();
    }
  });

  // ---- Queue rendering ----
  async function renderQueue() {
    try {
      const resp = await browser.runtime.sendMessage({ action: Actions.GET_QUEUE });
      const queue = resp.queue || [];

      if (queue.length === 0) {
        queueSection.classList.add("hidden");
        return;
      }

      queueSection.classList.remove("hidden");
      queueList.innerHTML = "";

      queue.forEach((item, i) => {
        const el = document.createElement("div");
        el.className = "queue-item";

        const num = document.createElement("span");
        num.className = "queue-item-num";
        num.textContent = i + 1;

        const prompt = document.createElement("input");
        prompt.type = "text";
        prompt.className = "queue-item-input";
        prompt.value = item.prompt;
        prompt.title = item.prompt;
        prompt.spellcheck = false;

        prompt.addEventListener("blur", () => {
          const newText = prompt.value.trim();
          if (newText && newText !== item.prompt) {
            browser.runtime.sendMessage({ action: Actions.EDIT_QUEUE_ITEM, id: item.id, prompt: newText });
          }
        });

        prompt.addEventListener("keydown", (e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            prompt.blur();
          }
        });

        const del = document.createElement("button");
        del.className = "queue-item-delete";
        del.textContent = "\u00d7";
        del.title = "Remove from queue";
        del.addEventListener("click", async () => {
          await browser.runtime.sendMessage({ action: Actions.REMOVE_QUEUE_ITEM, id: item.id });
          renderQueue();
        });

        el.append(num, prompt, del);
        queueList.appendChild(el);
      });
    } catch {
      // popup closing
    }
  }

  function showQueuedHint() {
    inputHint.textContent = "Added to queue";
    inputHint.classList.add("queue-added-hint", "show");
    setTimeout(() => {
      inputHint.classList.remove("show");
      setTimeout(() => {
        inputHint.classList.remove("queue-added-hint");
        inputHint.innerHTML =
          '<svg class="icon" viewBox="0 0 16 16" width="13" height="13"><path d="M2 13h12M8 3v7M5 7l3 3 3-3" stroke="currentColor" stroke-width="1.5" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg> Enter to queue';
      }, 200);
    }, 1000);
  }

  // ---- Polling ----
  function startPolling() {
    stopPolling();
    pollInterval = setInterval(pollJobStatus, 500);
  }

  function stopPolling() {
    if (pollInterval) {
      clearInterval(pollInterval);
      pollInterval = null;
    }
  }

  async function pollJobStatus() {
    try {
      const status = await browser.runtime.sendMessage({ action: Actions.GET_JOB_STATUS });

      if (!status.active) {
        stopPolling();
        hideForge();
        promptInput.value = "";
        renderMods();
        return;
      }

      if (status.step === "done") {
        stopPolling();
        hideForge();
        promptInput.value = "";
        renderMods();
        return;
      }

      // Job is waiting for user to confirm on the page toast — hide forge,
      // but keep polling so we catch the done/retry transition
      if (status.step === "awaiting_confirm") {
        hideForge();
        renderMods();
        return;
      }

      if (status.step === "error") {
        stopPolling();
        hideForge();
        const errText = status.error || "Something went wrong.";
        if (errText.includes("API key") || errText.includes("Invalid")) {
          showSetupFrame();
          showSetupStatus(errText, "error");
        } else {
          errorMsg.textContent = errText;
          errorMsg.classList.remove("hidden");
          if (lastPrompt) {
            retryBtn.classList.remove("hidden");
            if (errText.includes("Rate limited")) {
              retryBtn.disabled = true;
              retryBtn.textContent = "Retry (wait 30s)";
              let countdown = 30;
              const timer = setInterval(() => {
                countdown--;
                if (countdown <= 0) {
                  clearInterval(timer);
                  retryBtn.disabled = false;
                  retryBtn.textContent = "Retry";
                } else {
                  retryBtn.textContent = `Retry (wait ${countdown}s)`;
                }
              }, 1000);
            } else {
              retryBtn.disabled = false;
              retryBtn.textContent = "Retry";
            }
          }
        }
        return;
      }

      const text = getStepText(status.step, status.attempt, status.model, status.sharpeningCount);
      showForge(text);
      updateProgressBar(status.step);
      renderQueue();
    } catch {
      // popup closing
    }
  }

  // ---- Apply or Queue (Enter key) ----
  async function applyOrQueue() {
    const prompt = promptInput.value.trim();
    if (!prompt) return;

    const { apiKey } = await browser.storage.local.get("apiKey");
    if (!apiKey) return;

    if (isForging) {
      await browser.runtime.sendMessage({
        action: Actions.QUEUE_JOB,
        prompt,
        scope,
        storageKey: getStorageKey(scope, currentHostname, currentUrl),
        url: currentUrl,
        hostname: currentHostname,
        tabId: currentTab.id,
        modelOverride: modelPref,
        modeOverride: modePref,
      });
      promptInput.value = "";
      showQueuedHint();
      renderQueue();
      return;
    }

    // Guard: cannot modify internal browser pages
    if (/^(about:|chrome:|moz-extension:|chrome-extension:)/.test(currentTab.url)) {
      errorMsg.textContent = "Tinker cannot modify browser internal pages.";
      errorMsg.classList.remove("hidden");
      return;
    }

    lastPrompt = prompt;

    // Start a new job
    errorMsg.classList.add("hidden");
    retryBtn.classList.add("hidden");
    showForge("Analyzing task...", true);
    updateProgressBar("classifying");

    try {
      const snapshotResp = await browser.tabs.sendMessage(currentTab.id, { action: Actions.GET_SNAPSHOT });
      const domSnapshot = snapshotResp.snapshot;

      const keys = getAllStorageKeys(currentHostname, currentUrl);
      const stored = await browser.storage.local.get(keys);
      const existingPrompts = [];
      for (const key of keys) {
        for (const mod of stored[key] || []) {
          if (mod.enabled) existingPrompts.push(mod.prompt);
        }
      }

      await browser.runtime.sendMessage({
        action: Actions.START_JOB,
        tabId: currentTab.id,
        prompt,
        domSnapshot,
        url: currentUrl,
        hostname: currentHostname,
        scope,
        storageKey: getStorageKey(scope, currentHostname, currentUrl),
        existingPrompts,
        modelOverride: modelPref,
        modeOverride: modePref,
      });

      promptInput.value = "";
      startPolling();
    } catch (err) {
      hideForge();
      const errText = err.message || "Something went wrong.";
      if (errText.includes("API key") || errText.includes("Invalid")) {
        showSetupFrame();
        showSetupStatus(errText, "error");
      } else {
        errorMsg.textContent = errText;
        errorMsg.classList.remove("hidden");
      }
    }
  }

  promptInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") applyOrQueue();
  });

  // ---- Mod list ----
  async function renderMods() {
    const keys = getAllStorageKeys(currentHostname, currentUrl);
    const stored = await browser.storage.local.get(keys);
    modsList.innerHTML = "";

    let totalMods = 0;

    for (const key of keys) {
      const mods = stored[key] || [];
      for (const mod of mods) {
        totalMods++;
        const item = document.createElement("div");
        item.className = "mod-item";

        if (mod.screenshot) {
          const thumb = document.createElement("img");
          thumb.className = "mod-thumbnail";
          thumb.src = mod.screenshot;
          thumb.alt = "";
          item.appendChild(thumb);
        }

        const promptSpan = document.createElement("span");
        promptSpan.className = "mod-prompt";
        promptSpan.textContent = mod.prompt;
        promptSpan.title = mod.prompt;

        const toggle = document.createElement("button");
        toggle.className = `mod-toggle ${mod.enabled ? "on" : ""}`;
        toggle.title = mod.enabled ? "Disable" : "Enable";
        toggle.addEventListener("click", () => toggleMod(key, mod.id));

        const del = document.createElement("button");
        del.className = "mod-delete";
        del.textContent = "\u00d7";
        del.title = "Delete";
        del.addEventListener("click", () => deleteMod(key, mod.id));

        item.append(promptSpan, toggle, del);
        modsList.appendChild(item);
      }
    }

    clearAllBtn.classList.toggle("hidden", totalMods === 0);
  }

  async function toggleMod(storageKey, modId) {
    const stored = await browser.storage.local.get(storageKey);
    const mods = stored[storageKey] || [];
    const mod = mods.find((m) => m.id === modId);
    if (!mod) return;

    mod.enabled = !mod.enabled;
    await browser.storage.local.set({ [storageKey]: mods });

    if (mod.enabled) {
      await browser.tabs.sendMessage(currentTab.id, { action: Actions.INJECT, mod });
    } else {
      await browser.tabs.sendMessage(currentTab.id, { action: Actions.REMOVE_MOD, modId });
    }

    renderMods();
  }

  async function deleteMod(storageKey, modId) {
    const stored = await browser.storage.local.get(storageKey);
    let mods = stored[storageKey] || [];
    mods = mods.filter((m) => m.id !== modId);
    await browser.storage.local.set({ [storageKey]: mods });

    await browser.tabs.sendMessage(currentTab.id, { action: Actions.REMOVE_MOD, modId });
    renderMods();
  }

  clearAllBtn.addEventListener("click", async (e) => {
    e.preventDefault();
    const keys = getAllStorageKeys(currentHostname, currentUrl);
    const stored = await browser.storage.local.get(keys);

    for (const key of keys) {
      const mods = stored[key] || [];
      for (const mod of mods) {
        await browser.tabs.sendMessage(currentTab.id, { action: Actions.REMOVE_MOD, modId: mod.id });
      }
      await browser.storage.local.set({ [key]: [] });
    }

    renderMods();
  });

  // ---- On open: check for active job ----
  const status = await browser.runtime.sendMessage({ action: Actions.GET_JOB_STATUS });
  if (status.active && status.step !== "done" && status.step !== "error") {
    const text = getStepText(status.step, status.attempt, status.model, status.sharpeningCount);
    showForge(text);
    updateProgressBar(status.step);
    startPolling();
    renderQueue();
  }

  renderMods();
});
