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

  const { apiKey, modelPreference, modePreference, scopePreference } = await browser.storage.local.get(["apiKey", "modelPreference", "modePreference", "scopePreference"]);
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
    document.querySelectorAll(".mode-opt").forEach(el => {
      el.classList.toggle("active", el.dataset.mode === modePref);
    });
  }

  // Restore scope from storage
  if (scopePreference && scopePreference === "domain") {
    scope = "domain";
    scopeDomain.classList.add("active");
    scopePage.classList.remove("active");
    scrollPaper.classList.add("domain-mode");
  }

  // ---- Enter key on API key input ----
  apiKeyInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") saveKeyBtn.click();
  });

  // ---- Mode toggle with animated underline ----
  const modeSelectEl = document.getElementById("mode-select");
  const modeLine = document.getElementById("mode-line");

  function positionModeLine(target) {
    const parentRect = modeSelectEl.getBoundingClientRect();
    const targetRect = target.getBoundingClientRect();
    modeLine.style.left = (targetRect.left - parentRect.left) + "px";
    modeLine.style.width = targetRect.width + "px";
  }

  function animateModeLine(from, to) {
    const parentRect = modeSelectEl.getBoundingClientRect();
    const fromRect = from.getBoundingClientRect();
    const toRect = to.getBoundingClientRect();
    const fromLeft = fromRect.left - parentRect.left;
    const toLeft = toRect.left - parentRect.left;

    const expandLeft = Math.min(fromLeft, toLeft);
    const expandWidth = Math.max(fromRect.right, toRect.right) - Math.min(fromRect.left, toRect.left);
    modeLine.style.left = expandLeft + "px";
    modeLine.style.width = expandWidth + "px";

    setTimeout(() => {
      modeLine.style.left = toLeft + "px";
      modeLine.style.width = toRect.width + "px";
    }, 150);
  }

  document.querySelectorAll(".mode-opt").forEach(opt => {
    opt.addEventListener("click", async (e) => {
      e.preventDefault();
      const mode = opt.dataset.mode;
      if (mode === modePref) return;
      const oldActive = modeSelectEl.querySelector(".mode-opt.active");
      animateModeLine(oldActive, opt);
      modePref = mode;
      document.querySelectorAll(".mode-opt").forEach(el => {
        el.classList.toggle("active", el.dataset.mode === modePref);
      });
      await browser.storage.local.set({ modePreference: modePref });
    });
  });

  setTimeout(() => {
    const activeMode = modeSelectEl.querySelector(".mode-opt.active");
    if (activeMode) {
      modeLine.style.transition = "none";
      positionModeLine(activeMode);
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
    await browser.storage.local.set({ apiKey: key });
    showSetupStatus("Saved.", "success");
    hasApiKey = true;
    setTimeout(() => {
      showMainFrame();
    }, 300);
  });

  // ---- Setup screen: Test key ----
  testKeyBtn.addEventListener("click", async () => {
    const key = apiKeyInput.value.trim();
    if (!key) {
      showSetupStatus("Enter an API key first.", "error");
      return;
    }
    showSetupStatus("Testing...", "success");
    try {
      const response = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": key,
          "anthropic-version": "2023-06-01",
          "anthropic-dangerous-direct-browser-access": "true"
        },
        body: JSON.stringify({
          model: "claude-sonnet-4-20250514",
          max_tokens: 5,
          messages: [{ role: "user", content: "Say hi" }]
        })
      });
      if (response.ok) {
        showSetupStatus("Connection successful.", "success");
      } else if (response.status === 401) {
        showSetupStatus("Invalid API key.", "error");
      } else {
        showSetupStatus("Could not connect. Try again.", "error");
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

  function positionScopeLine(target) {
    const parentRect = scopeSelect.getBoundingClientRect();
    const targetRect = target.getBoundingClientRect();
    scopeLine.style.left = (targetRect.left - parentRect.left) + "px";
    scopeLine.style.width = targetRect.width + "px";
  }

  function animateScopeLine(from, to) {
    const parentRect = scopeSelect.getBoundingClientRect();
    const fromRect = from.getBoundingClientRect();
    const toRect = to.getBoundingClientRect();
    const fromLeft = fromRect.left - parentRect.left;
    const toLeft = toRect.left - parentRect.left;

    const expandLeft = Math.min(fromLeft, toLeft);
    const expandWidth = Math.max(fromRect.right, toRect.right) - Math.min(fromRect.left, toRect.left);
    scopeLine.style.left = expandLeft + "px";
    scopeLine.style.width = expandWidth + "px";

    setTimeout(() => {
      scopeLine.style.left = toLeft + "px";
      scopeLine.style.width = toRect.width + "px";
    }, 150);
  }

  scopePage.addEventListener("click", (e) => {
    e.preventDefault();
    if (scope === "page") return;
    animateScopeLine(scopeDomain, scopePage);
    scope = "page";
    scopePage.classList.add("active");
    scopeDomain.classList.remove("active");
    scrollPaper.classList.remove("domain-mode");
    browser.storage.local.set({ scopePreference: scope });
    renderMods();
  });

  scopeDomain.addEventListener("click", (e) => {
    e.preventDefault();
    if (scope === "domain") return;
    animateScopeLine(scopePage, scopeDomain);
    scope = "domain";
    scopeDomain.classList.add("active");
    scopePage.classList.remove("active");
    scrollPaper.classList.add("domain-mode");
    browser.storage.local.set({ scopePreference: scope });
    renderMods();
  });

  setTimeout(() => {
    scopeLine.style.transition = "none";
    positionScopeLine(scope === "domain" ? scopeDomain : scopePage);
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        scopeLine.style.transition = "";
      });
    });
  }, 900);

  function getStorageKey() {
    return scope === "domain" ? `mods::${currentHostname}` : `mods::${currentUrl}`;
  }

  function getAllKeys() {
    return [`mods::${currentHostname}`, `mods::${currentUrl}`];
  }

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
    done: 100
  };

  function updateProgressBar(step) {
    const pct = stepProgress[step] || 0;
    progressBarFill.style.width = pct + "%";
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
    awaiting_confirm: "Done - check the page"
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
    // Don't hide defaultView — keep input visible for queuing
    forgeView.classList.remove("hidden");
    forgeStatus.textContent = statusText || "Analyzing task...";
    errorMsg.classList.add("hidden");
    if (scrollToForge) {
      forgeView.scrollIntoView({ behavior: "smooth", block: "start" });
    }
    // Change input hint to queue mode
    inputHint.innerHTML = '<svg class="icon" viewBox="0 0 16 16" width="13" height="13"><path d="M2 13h12M8 3v7M5 7l3 3 3-3" stroke="currentColor" stroke-width="1.5" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg> Enter to queue';
    promptInput.disabled = false;
    promptInput.placeholder = "Queue another change...";
  }

  function hideForge() {
    isForging = false;
    forgeView.classList.add("hidden");
    defaultView.classList.remove("hidden");
    progressBarFill.style.width = "0%";
    // Restore input hint
    inputHint.innerHTML = '<svg class="icon" viewBox="0 0 16 16" width="13" height="13"><path d="M2 13h12M8 3v7M5 7l3 3 3-3" stroke="currentColor" stroke-width="1.5" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg> Enter to tinker';
    promptInput.disabled = false;
    promptInput.placeholder = "Describe what to change...";
    queueSection.classList.add("hidden");
  }

  // ---- Cancel ----
  cancelBtn.addEventListener("click", async (e) => {
    e.preventDefault();
    await browser.runtime.sendMessage({ action: "cancelJob" });
    stopPolling();
    hideForge();
    renderMods();
  });

  // ---- Queue rendering ----
  async function renderQueue() {
    try {
      const resp = await browser.runtime.sendMessage({ action: "getQueue" });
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

        const prompt = document.createElement("span");
        prompt.className = "queue-item-prompt";
        prompt.textContent = item.prompt;
        prompt.title = item.prompt;
        prompt.setAttribute("contenteditable", "true");
        prompt.setAttribute("spellcheck", "false");

        prompt.addEventListener("blur", () => {
          const newText = prompt.textContent.trim();
          if (newText && newText !== item.prompt) {
            browser.runtime.sendMessage({ action: "editQueueItem", id: item.id, prompt: newText });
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
          await browser.runtime.sendMessage({ action: "removeQueueItem", id: item.id });
          renderQueue();
        });

        el.append(num, prompt, del);
        queueList.appendChild(el);
      });
    } catch {}
  }

  function showQueuedHint() {
    inputHint.textContent = "Added to queue";
    inputHint.classList.add("queue-added-hint", "show");
    setTimeout(() => {
      inputHint.classList.remove("show");
      setTimeout(() => {
        inputHint.classList.remove("queue-added-hint");
        inputHint.innerHTML = '<svg class="icon" viewBox="0 0 16 16" width="13" height="13"><path d="M2 13h12M8 3v7M5 7l3 3 3-3" stroke="currentColor" stroke-width="1.5" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg> Enter to queue';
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
      const status = await browser.runtime.sendMessage({ action: "getJobStatus" });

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
        }
        return;
      }

      const text = getStepText(status.step, status.attempt, status.model, status.sharpeningCount);
      showForge(text);
      updateProgressBar(status.step);
      renderQueue();
    } catch {
      // Popup might be closing
    }
  }

  // ---- Apply or Queue (Enter key) ----
  async function applyOrQueue() {
    const prompt = promptInput.value.trim();
    if (!prompt) return;

    const { apiKey } = await browser.storage.local.get("apiKey");
    if (!apiKey) return;

    if (isForging) {
      // Queue the request
      await browser.runtime.sendMessage({
        action: "queueJob",
        prompt,
        scope,
        storageKey: getStorageKey(),
        url: currentUrl,
        hostname: currentHostname,
        tabId: currentTab.id,
        modelOverride: modelPref,
        modeOverride: modePref
      });
      promptInput.value = "";
      showQueuedHint();
      renderQueue();
      return;
    }

    // Start a new job
    errorMsg.classList.add("hidden");
    showForge("Analyzing task...", true);
    updateProgressBar("classifying");

    try {
      const snapshotResp = await browser.tabs.sendMessage(currentTab.id, { action: "getSnapshot" });
      const domSnapshot = snapshotResp.snapshot;

      const keys = getAllKeys();
      const stored = await browser.storage.local.get(keys);
      const existingPrompts = [];
      for (const key of keys) {
        for (const mod of (stored[key] || [])) {
          if (mod.enabled) existingPrompts.push(mod.prompt);
        }
      }

      await browser.runtime.sendMessage({
        action: "startJob",
        tabId: currentTab.id,
        prompt,
        domSnapshot,
        url: currentUrl,
        hostname: currentHostname,
        scope,
        storageKey: getStorageKey(),
        existingPrompts,
        modelOverride: modelPref,
        modeOverride: modePref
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
    const keys = getAllKeys();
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
    const mod = mods.find(m => m.id === modId);
    if (!mod) return;

    mod.enabled = !mod.enabled;
    await browser.storage.local.set({ [storageKey]: mods });

    if (mod.enabled) {
      await browser.tabs.sendMessage(currentTab.id, { action: "inject", mod });
    } else {
      await browser.tabs.sendMessage(currentTab.id, { action: "removeMod", modId });
    }

    renderMods();
  }

  async function deleteMod(storageKey, modId) {
    const stored = await browser.storage.local.get(storageKey);
    let mods = stored[storageKey] || [];
    mods = mods.filter(m => m.id !== modId);
    await browser.storage.local.set({ [storageKey]: mods });

    await browser.tabs.sendMessage(currentTab.id, { action: "removeMod", modId });
    renderMods();
  }

  clearAllBtn.addEventListener("click", async (e) => {
    e.preventDefault();
    const keys = getAllKeys();
    const stored = await browser.storage.local.get(keys);

    for (const key of keys) {
      const mods = stored[key] || [];
      for (const mod of mods) {
        await browser.tabs.sendMessage(currentTab.id, { action: "removeMod", modId: mod.id });
      }
      await browser.storage.local.set({ [key]: [] });
    }

    renderMods();
  });

  // ---- On open: check for active job ----
  const status = await browser.runtime.sendMessage({ action: "getJobStatus" });
  if (status.active && status.step !== "done" && status.step !== "error") {
    const text = getStepText(status.step, status.attempt, status.model, status.sharpeningCount);
    showForge(text);
    updateProgressBar(status.step);
    startPolling();
    renderQueue();
  }

  renderMods();
});
