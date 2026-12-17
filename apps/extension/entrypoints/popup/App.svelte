<!--
  App.svelte — popup root.
  Direct port of v1's popup.html + popup.js state machine. CSS comes from
  popup.css (verbatim from v1, imported via main.ts).

  State machine — gotchas honored from the v1 port:
  - Animated line: nested requestAnimationFrame on initial position so the
    initial layout pass doesn't trigger a transition (v1 lines 137–148).
  - isForging gates Enter behavior; checked synchronously before the DOM read.
  - Polling continues during awaiting_confirm so we catch the done/error
    transition even though the forge view is hidden.
  - Retry-countdown setInterval cleared on cancel/dismiss/component teardown.
-->
<script lang="ts">
  import {
    BackgroundActions,
    ContentActions,
    QueueActions,
    type InspectorMode,
    type JobStatusSnapshot,
    type ModelOverride,
    type ModRecord,
    type QueueEntry,
    getAllStorageKeys,
    getStorageKey,
  } from "@tinker/core";
  import { onDestroy, onMount, tick } from "svelte";
  import type { PopupWiring } from "../../src/composition/popup.ts";
  import { openReviewer } from "../../src/review/runtime.js";

  let { wiring } = $props<{ wiring: PopupWiring }>();

  // ---- Runtime state ----
  let view = $state<"setup" | "main">("setup");
  let apiKey = $state("");
  let setupStatus = $state("");
  let setupStatusKind = $state<"success" | "error" | "">("");

  let modelPref = $state<ModelOverride>("auto");
  let modePref = $state<InspectorMode>("verified");
  let scope = $state<"page" | "domain">("page");

  let prompt = $state("");
  let isForging = $state(false);
  let forgeStatusText = $state("Analyzing task...");
  let forgeProgressIndeterminate = $state(true);
  let policyConsentRequest = $state<JobStatusSnapshot["policyConsentRequest"]>();
  let policyConsentStatus = $state("");
  let approvingPolicyConsent = $state(false);
  let reviewerCaseId = $state<string>();
  let reviewerMessage = $state("");
  let errorMessage = $state("");
  let retryVisible = $state(false);
  let retryCountdown = $state(0);
  let lastPrompt = $state("");

  let mods = $state<ModRecord[]>([]);
  let queue = $state<QueueEntry[]>([]);
  let queuedHintVisible = $state(false);
  let smartActive = $state(false);

  let currentTab: { id: number; url: string } | null = null;
  let currentHostname = "";
  let currentUrl = "";

  let pollTimer: ReturnType<typeof setInterval> | null = null;
  let countdownTimer: ReturnType<typeof setInterval> | null = null;

  // ---- Refs (used by the animated-line implementations) ----
  let scrollContainer: HTMLDivElement | undefined = $state();
  let scopeSelectEl: HTMLDivElement | undefined = $state();
  let scopeLineEl: HTMLDivElement | undefined = $state();
  let modeSelectEl: HTMLDivElement | undefined = $state();
  let modeLineEl: HTMLDivElement | undefined = $state();

  // ---- Animated underline helpers (port of v1 animated-line.js) ----
  function positionLine(line: HTMLDivElement | undefined, target: Element | null | undefined) {
    if (!line || !target) return;
    const parent = line.parentElement;
    if (!parent) return;
    const parentRect = parent.getBoundingClientRect();
    const rect = target.getBoundingClientRect();
    line.style.width = `${rect.width}px`;
    line.style.transform = `translateX(${rect.left - parentRect.left}px)`;
  }
  function animateLine(line: HTMLDivElement | undefined, from: Element | null, to: Element | null) {
    positionLine(line, from ?? to);
    requestAnimationFrame(() => positionLine(line, to));
  }

  function syncScopeLine() {
    if (!scopeSelectEl || !scopeLineEl) return;
    const target = scopeSelectEl.querySelector(".scope-opt.active");
    positionLine(scopeLineEl, target);
  }
  function syncModeLine() {
    if (!modeSelectEl || !modeLineEl) return;
    const target = modeSelectEl.querySelector(".mode-opt.active");
    positionLine(modeLineEl, target);
  }

  // ---- Polling ----
  function startPolling() {
    stopPolling();
    pollTimer = setInterval(pollJobStatus, 500);
  }
  function stopPolling() {
    if (pollTimer) clearInterval(pollTimer);
    pollTimer = null;
  }

  const STEP_LABELS: Record<string, string> = {
    classifying: "Analyzing task...",
    generating: "Generating code",
    injecting: "Injecting modifications...",
    screenshotting: "Taking screenshot...",
    reviewing: "Reviewing result...",
    correcting: "Auto-correcting",
    sharpening: "Sharpening...",
    awaiting_confirm: "Done — check the page",
    awaiting_policy_consent: "Waiting for destination approval",
    awaiting_reviewer: "Sent to reviewer queue",
  };

  function stepText(s: JobStatusSnapshot): string {
    const base = STEP_LABELS[s.step ?? ""] ?? s.step ?? "";
    if (s.step === "generating" && s.model) {
      const label = s.model.includes("sonnet")
        ? "Sonnet"
        : s.model.includes("opus")
          ? "Opus"
          : s.model.includes("haiku")
            ? "Haiku"
            : "";
      return label ? `${base} (${label})...` : `${base}...`;
    }
    if (s.step === "correcting") return `${base} (${s.attempt ?? 1}/3)...`;
    if (s.step === "sharpening" && s.sharpeningCount) {
      return `Sharpening ${s.sharpeningCount} elements...`;
    }
    if (s.step === "awaiting_reviewer" && s.reviewerCaseId) {
      return `Sent to reviewer queue, case ${s.reviewerCaseId}`;
    }
    return base;
  }

  async function pollJobStatus() {
    try {
      const status = await wiring.bus.sendToBackground({
        action: BackgroundActions.GetJobStatus,
      });

      if (status.step === "awaiting_reviewer") {
        stopPolling();
        hideForge();
        policyConsentRequest = undefined;
        reviewerCaseId = status.reviewerCaseId;
        reviewerMessage = status.reviewerMessage ?? "The case was sent to the reviewer queue.";
        errorMessage = "";
        retryVisible = false;
        return;
      }
      if (!status.active) {
        stopPolling();
        hideForge();
        policyConsentRequest = undefined;
        prompt = "";
        await refreshMods();
        return;
      }
      if (status.step === "done") {
        stopPolling();
        hideForge();
        policyConsentRequest = undefined;
        prompt = "";
        await refreshMods();
        return;
      }
      if (status.step === "awaiting_confirm") {
        // Hide forge but keep polling; the page is showing the toast and
        // the next transition (done/error/retry) will land via this poller.
        hideForge();
        await refreshMods();
        return;
      }
      if (status.step === "awaiting_policy_consent") {
        policyConsentRequest = status.policyConsentRequest;
        forgeStatusText = stepText(status);
        forgeProgressIndeterminate = false;
        isForging = true;
        await refreshQueue();
        return;
      }
      if (status.step === "error") {
        stopPolling();
        hideForge();
        policyConsentRequest = undefined;
        const err = status.error || "Something went wrong.";
        if (err.includes("API key") || err.includes("Invalid")) {
          showSetup(err, "error");
        } else {
          errorMessage = err;
          if (lastPrompt) {
            retryVisible = true;
            if (err.includes("Rate limited")) {
              startCountdown(30);
            } else {
              clearCountdown();
            }
          }
        }
        return;
      }

      forgeStatusText = stepText(status);
      forgeProgressIndeterminate = status.step !== "awaiting_confirm" && status.step !== "done";
      isForging = true;
      await refreshQueue();
    } catch {
      // popup likely closing — ignore
    }
  }

  function startCountdown(sec: number) {
    clearCountdown();
    retryCountdown = sec;
    countdownTimer = setInterval(() => {
      retryCountdown -= 1;
      if (retryCountdown <= 0) clearCountdown();
    }, 1000);
  }
  function clearCountdown() {
    if (countdownTimer) clearInterval(countdownTimer);
    countdownTimer = null;
    retryCountdown = 0;
  }

  function hideForge() {
    isForging = false;
    forgeProgressIndeterminate = false;
  }

  function showSetup(message?: string, kind: "success" | "error" = "success") {
    view = "setup";
    if (message) {
      setupStatus = message;
      setupStatusKind = kind;
    }
  }

  // ---- API-key actions ----
  async function saveKey() {
    const key = apiKey.trim();
    if (!key) return setStatus("Enter an API key.", "error");
    if (!key.startsWith("sk-ant-")) return setStatus("API key should start with sk-ant-", "error");
    await wiring.browserAdapter.storage.local.set({ apiKey: key });
    setStatus("Saved.", "success");
    setTimeout(() => {
      view = "main";
    }, 300);
  }
  async function testKey() {
    const key = apiKey.trim();
    if (!key) return setStatus("Enter an API key first.", "error");
    if (!key.startsWith("sk-ant-")) return setStatus("API key should start with sk-ant-", "error");
    setStatus("Testing...", "success");
    try {
      const result = await wiring.bus.sendToBackground({
        action: BackgroundActions.TestApiKey,
        key,
      });
      if (result.ok) setStatus("Connection successful.", "success");
      else setStatus(result.error || "Could not connect.", "error");
    } catch {
      setStatus("Could not connect. Check your internet.", "error");
    }
  }
  function setStatus(message: string, kind: "success" | "error") {
    setupStatus = message;
    setupStatusKind = kind;
  }

  // ---- Apply or queue ----
  async function applyOrQueue() {
    const value = prompt.trim();
    if (!value) return;
    const stored = await wiring.browserAdapter.storage.local.get<string>("apiKey");
    if (!stored["apiKey"]) return;
    if (!currentTab) return;

    if (isForging) {
      await wiring.bus.sendToBackground({
        action: QueueActions.QueueJob,
        prompt: value,
        scope,
        storageKey: getStorageKey(scope, currentHostname, currentUrl),
        url: currentUrl,
        hostname: currentHostname,
        tabId: currentTab.id,
        modelOverride: modelPref,
        modeOverride: modePref,
      });
      prompt = "";
      queuedHintVisible = true;
      setTimeout(() => (queuedHintVisible = false), 1200);
      await refreshQueue();
      return;
    }

    if (/^(about:|chrome:|moz-extension:|chrome-extension:)/.test(currentTab.url)) {
      errorMessage = "Tinker cannot modify browser internal pages.";
      return;
    }

    lastPrompt = value;
    errorMessage = "";
    reviewerCaseId = undefined;
    reviewerMessage = "";
    retryVisible = false;
    isForging = true;
    forgeStatusText = "Analyzing task...";
    forgeProgressIndeterminate = true;

    try {
      // Fresh DOM snapshot from the active tab.
      const snapResp = await wiring.browserAdapter.sendToTab<{
        snapshot: string;
        pageHtml: string;
        pageHtmlTruncated: boolean;
      }>(currentTab.id, {
        action: "getSnapshot",
      });
      const domSnapshot = snapResp?.snapshot ?? "";
      const pageHtml = snapResp?.pageHtml ?? "";
      const pageHtmlTruncated = snapResp?.pageHtmlTruncated ?? true;

      const keys = getAllStorageKeys(currentHostname, currentUrl);
      const storedMods =
        await wiring.browserAdapter.storage.local.get<ModRecord[]>(keys as unknown as string[]);
      const existingPrompts: string[] = [];
      for (const key of keys) {
        const list = storedMods[key];
        if (Array.isArray(list)) {
          for (const m of list) if (m.enabled) existingPrompts.push(m.prompt);
        }
      }

      await wiring.bus.sendToBackground({
        action: BackgroundActions.StartJob,
        tabId: currentTab.id,
        prompt: value,
        domSnapshot,
        pageHtml,
        pageHtmlTruncated,
        url: currentUrl,
        hostname: currentHostname,
        scope,
        storageKey: getStorageKey(scope, currentHostname, currentUrl),
        existingPrompts,
        modelOverride: modelPref,
        modeOverride: modePref,
      });

      prompt = "";
      startPolling();
    } catch (err) {
      hideForge();
      const message = (err as { message?: string })?.message ?? "Something went wrong.";
      if (message.includes("API key") || message.includes("Invalid")) {
        showSetup(message, "error");
      } else {
        errorMessage = message;
      }
    }
  }

  async function cancelJob() {
    await wiring.bus.sendToBackground({ action: BackgroundActions.CancelJob });
    stopPolling();
    hideForge();
    policyConsentRequest = undefined;
    await refreshMods();
  }

  async function approvePolicyConsent() {
    const request = policyConsentRequest;
    if (!request || approvingPolicyConsent) return;
    approvingPolicyConsent = true;
    policyConsentStatus = "";
    try {
      const result = await wiring.bus.sendToBackground({
        action: BackgroundActions.ApprovePolicyConsent,
        codeHash: request.codeHash,
        destinations: request.destinations,
      });
      if (!result.ok) {
        policyConsentStatus = result.error ?? "Could not save this approval.";
        return;
      }
      policyConsentStatus = "Approval saved. Rechecking the code before injection…";
    } catch (err) {
      policyConsentStatus =
        err instanceof Error ? err.message : "Could not save this approval.";
    } finally {
      approvingPolicyConsent = false;
    }
  }

  async function toggleSmartInspect() {
    if (!currentTab) return;
    if (smartActive) {
      await wiring.browserAdapter.sendToTab(currentTab.id, {
        action: ContentActions.DeactivateSmartInspect,
      });
      smartActive = false;
    } else {
      await wiring.browserAdapter.sendToTab(currentTab.id, {
        action: ContentActions.ActivateSmartInspect,
      });
      smartActive = true;
    }
  }

  function clickRetry() {
    if (!lastPrompt || retryCountdown > 0) return;
    prompt = lastPrompt;
    retryVisible = false;
    errorMessage = "";
    void applyOrQueue();
  }

  // ---- Mods rendering ----
  async function refreshMods() {
    const keys = getAllStorageKeys(currentHostname, currentUrl);
    const stored = await wiring.browserAdapter.storage.local.get<ModRecord[]>(
      keys as unknown as string[],
    );
    const out: ModRecord[] = [];
    for (const key of keys) {
      const list = stored[key];
      if (Array.isArray(list)) out.push(...list);
    }
    mods = out;
  }

  async function toggleMod(mod: ModRecord) {
    if (!currentTab) return;
    const key = getStorageKey(mod.scope, currentHostname, currentUrl);
    const stored = await wiring.browserAdapter.storage.local.get<ModRecord[]>(key);
    const list = (stored[key] as ModRecord[] | undefined) ?? [];
    const target = list.find((m) => m.id === mod.id);
    if (!target) return;
    target.enabled = !target.enabled;
    await wiring.browserAdapter.storage.local.set({ [key]: list });
    if (target.enabled) {
      await wiring.browserAdapter.sendToTab(currentTab.id, {
        action: "inject",
        mod: target,
      });
    } else {
      await wiring.browserAdapter.sendToTab(currentTab.id, {
        action: "removeMod",
        modId: mod.id,
      });
    }
    await refreshMods();
  }

  async function deleteMod(mod: ModRecord) {
    if (!currentTab) return;
    const key = getStorageKey(mod.scope, currentHostname, currentUrl);
    const stored = await wiring.browserAdapter.storage.local.get<ModRecord[]>(key);
    const list = ((stored[key] as ModRecord[] | undefined) ?? []).filter(
      (m) => m.id !== mod.id,
    );
    await wiring.browserAdapter.storage.local.set({ [key]: list });
    await wiring.browserAdapter.sendToTab(currentTab.id, {
      action: "removeMod",
      modId: mod.id,
    });
    await refreshMods();
  }

  async function clearAllMods() {
    if (!currentTab) return;
    const keys = getAllStorageKeys(currentHostname, currentUrl);
    const stored = await wiring.browserAdapter.storage.local.get<ModRecord[]>(
      keys as unknown as string[],
    );
    for (const key of keys) {
      const list = (stored[key] as ModRecord[] | undefined) ?? [];
      for (const mod of list) {
        await wiring.browserAdapter.sendToTab(currentTab.id, {
          action: "removeMod",
          modId: mod.id,
        });
      }
      await wiring.browserAdapter.storage.local.set({ [key]: [] });
    }
    await refreshMods();
  }

  // ---- Queue rendering ----
  async function refreshQueue() {
    try {
      const resp = await wiring.bus.sendToBackground({ action: QueueActions.GetQueue });
      queue = resp.queue ?? [];
    } catch {
      // popup closing
    }
  }
  async function editQueueItem(id: string, value: string) {
    await wiring.bus.sendToBackground({
      action: QueueActions.EditQueueItem,
      id,
      prompt: value,
    });
  }
  async function removeQueueItem(id: string) {
    await wiring.bus.sendToBackground({ action: QueueActions.RemoveQueueItem, id });
    await refreshQueue();
  }

  // ---- Preference setters ----
  async function setScope(next: "page" | "domain") {
    if (scope === next) return;
    const oldEl = scopeSelectEl?.querySelector(".scope-opt.active") ?? null;
    scope = next;
    await wiring.browserAdapter.storage.local.set({ scopePreference: next });
    await tick();
    const newEl = scopeSelectEl?.querySelector(".scope-opt.active") ?? null;
    animateLine(scopeLineEl, oldEl, newEl);
    await refreshMods();
  }
  async function setMode(next: InspectorMode) {
    if (modePref === next) return;
    const oldEl = modeSelectEl?.querySelector(".mode-opt.active") ?? null;
    modePref = next;
    await wiring.browserAdapter.storage.local.set({ modePreference: next });
    await tick();
    const newEl = modeSelectEl?.querySelector(".mode-opt.active") ?? null;
    animateLine(modeLineEl, oldEl, newEl);
  }
  async function setModel(next: ModelOverride) {
    modelPref = next;
    await wiring.browserAdapter.storage.local.set({ modelPreference: next });
  }

  // ---- Mount ----
  onMount(async () => {
    // Trigger scroll unfurl on next frame.
    requestAnimationFrame(() => scrollContainer?.classList.add("scroll-open"));

    // Active tab info.
    const tab = await wiring.browserAdapter.queryActiveTab();
    if (tab) {
      currentTab = { id: tab.id, url: tab.url };
      try {
        const url = new URL(tab.url);
        currentHostname = url.hostname;
        currentUrl = tab.url;
      } catch {
        // invalid URL — ignore
      }
    }

    // Restore preferences + key.
    const stored = await wiring.browserAdapter.storage.local.get<unknown>([
      "apiKey",
      "modelPreference",
      "modePreference",
      "scopePreference",
    ]);
    const k = stored["apiKey"] as string | undefined;
    if (k) {
      apiKey = k;
      view = "main";
    } else {
      view = "setup";
    }
    const mp = stored["modelPreference"] as ModelOverride | undefined;
    if (mp) modelPref = mp;
    const md = stored["modePreference"] as InspectorMode | undefined;
    if (md) modePref = md;
    const sp = stored["scopePreference"] as "page" | "domain" | undefined;
    if (sp) scope = sp;

    // Initial paint of the underlines (double-rAF: clear transition, paint,
    // restore transition — same dance v1 does at lines 137–148 / 247–255).
    await tick();
    if (scopeLineEl) scopeLineEl.style.transition = "none";
    if (modeLineEl) modeLineEl.style.transition = "none";
    syncScopeLine();
    syncModeLine();
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        if (scopeLineEl) scopeLineEl.style.transition = "";
        if (modeLineEl) modeLineEl.style.transition = "";
      });
    });

    await refreshMods();

    // Resume polling if a job is in flight.
    const status = await wiring.bus.sendToBackground({
      action: BackgroundActions.GetJobStatus,
    });
    if (status.step === "awaiting_reviewer") {
      reviewerCaseId = status.reviewerCaseId;
      reviewerMessage = status.reviewerMessage ?? "The case was sent to the reviewer queue.";
    } else if (status.active && status.step !== "done" && status.step !== "error") {
      policyConsentRequest = status.policyConsentRequest;
      forgeStatusText = stepText(status);
      forgeProgressIndeterminate = status.step !== "awaiting_confirm";
      isForging = true;
      startPolling();
      await refreshQueue();
    }
  });

  onDestroy(() => {
    stopPolling();
    clearCountdown();
  });

  function onPromptKeydown(e: KeyboardEvent) {
    if (e.key === "Enter") void applyOrQueue();
  }
</script>

<style>
  :global(.brand-strip) {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
  }
  .smart-inspect-chip {
    flex-shrink: 0;
    padding: 4px 10px;
    font-family: Newsreader, Georgia, serif;
    font-size: 11px;
    font-weight: 500;
    color: var(--vermillion, #d44b2c);
    background: transparent;
    border: 1px solid var(--vermillion, #d44b2c);
    border-radius: 12px;
    cursor: pointer;
    line-height: 1.4;
    transition: background 0.15s, color 0.15s;
  }
  .smart-inspect-chip:hover,
  .smart-inspect-chip.active {
    background: var(--vermillion, #d44b2c);
    color: #fff;
  }
  .policy-consent {
    margin-top: 12px;
    padding: 10px;
    border: 1px solid var(--vermillion, #d44b2c);
    border-radius: 6px;
    overflow-wrap: anywhere;
  }
  .reviewer-notice {
    display: grid;
    gap: 8px;
    margin-top: 12px;
    padding: 10px;
    border: 1px solid var(--vermillion, #d44b2c);
    border-radius: 6px;
    overflow-wrap: anywhere;
  }
  .policy-consent p {
    margin: 0 0 8px;
  }
  .policy-consent ul {
    margin: 0 0 8px;
    padding-left: 18px;
  }
</style>

<div bind:this={scrollContainer} class="scroll-container" id="scroll-container">
  <div class="scroll-rod rod-left">
    <div class="rod-cap"></div>
    <div class="rod-bar"></div>
    <div class="rod-cap"></div>
  </div>

  <div class="scroll-paper" class:domain-mode={scope === "domain"}>
    <div class="brand-strip">
      <div class="brand">
        <img src="/icons/logo.png" alt="Tinker" class="brand-logo" />
        <span class="brand-name">Tinker</span>
      </div>
      <button
        type="button"
        class="smart-inspect-chip"
        class:active={smartActive}
        onclick={() => void toggleSmartInspect()}
        title="Smart Inspect: hover and click any element on the page to edit it visually"
      >
        {smartActive ? "Stop Inspect" : "Smart Inspect"}
      </button>
    </div>

    {#if view === "setup"}
      <div class="app-frame">
        <div class="paper-content">
          <p class="welcome-msg">Modify any webpage with natural language.</p>
          <div class="setup-form">
            <label class="setup-label">API Key</label>
            <div class="input-area">
              <input
                type="password"
                bind:value={apiKey}
                placeholder="sk-ant-..."
                autocomplete="off"
                onkeydown={(e) => {
                  if (e.key === "Enter") void saveKey();
                }}
              />
            </div>
            <div class="setup-actions">
              <button class="setup-btn" onclick={saveKey}>Save</button>
              <button class="setup-btn-secondary" onclick={testKey}>Test</button>
            </div>
            {#if setupStatus}
              <div class="setup-status {setupStatusKind}">{setupStatus}</div>
            {/if}
          </div>
        </div>
      </div>
    {:else}
      <div class="app-frame">
        <div class="paper-content">
          <div class="scope-bar">
            <div bind:this={scopeSelectEl} class="scope-select">
              <a
                href="#"
                class="scope-opt"
                class:active={scope === "page"}
                onclick={(e) => {
                  e.preventDefault();
                  void setScope("page");
                }}
              >this page</a>
              <span class="scope-sep">|</span>
              <a
                href="#"
                class="scope-opt"
                class:active={scope === "domain"}
                onclick={(e) => {
                  e.preventDefault();
                  void setScope("domain");
                }}
              >entire domain</a>
              <div bind:this={scopeLineEl} class="scope-line"></div>
            </div>
          </div>

          {#if !isForging}
            <div id="default-view">
              <div class="input-area">
                <input
                  type="text"
                  bind:value={prompt}
                  placeholder="Describe what to change..."
                  autocomplete="off"
                  onkeydown={onPromptKeydown}
                />
                <div class="input-hint" class:queue-added-hint={queuedHintVisible}>
                  {#if queuedHintVisible}
                    Added to queue
                  {:else}
                    Enter to {isForging ? "queue" : "tinker"}
                  {/if}
                </div>
              </div>

              <div class="model-select">
                {#each [{ id: "auto", label: "Auto" }, { id: "opus", label: "Smart" }, { id: "sonnet", label: "Fast" }] as opt (opt.id)}
                  <label class="model-option">
                    <input
                      type="radio"
                      name="model"
                      value={opt.id}
                      checked={modelPref === opt.id}
                      onchange={() => void setModel(opt.id as ModelOverride)}
                    />
                    <span class="model-text">{opt.label}</span>
                  </label>
                {/each}
              </div>

              <div bind:this={modeSelectEl} class="mode-select">
                <span class="mode-label">Mode:</span>
                {#each [{ id: "quick", label: "Quick" }, { id: "verified", label: "Verified" }, { id: "perfected", label: "Perfected" }] as opt, i (opt.id)}
                  {#if i > 0}<span class="mode-sep">|</span>{/if}
                  <a
                    href="#"
                    class="mode-opt"
                    class:active={modePref === opt.id}
                    onclick={(e) => {
                      e.preventDefault();
                      void setMode(opt.id as InspectorMode);
                    }}
                  >{opt.label}</a>
                {/each}
                <div bind:this={modeLineEl} class="mode-line"></div>
              </div>

              {#if errorMessage}
                <div class="error-msg">{errorMessage}</div>
              {/if}
              {#if reviewerCaseId}
                <section class="reviewer-notice">
                  <div>{reviewerMessage}</div>
                  <button type="button" class="retry-btn" onclick={openReviewer}>
                    Open reviewer queue
                  </button>
                </section>
              {/if}
              {#if retryVisible}
                <button class="retry-btn" disabled={retryCountdown > 0} onclick={clickRetry}>
                  {retryCountdown > 0 ? `Retry (wait ${retryCountdown}s)` : "Retry"}
                </button>
              {/if}

              <div class="mods-list">
                {#each mods as mod (mod.id)}
                  <div class="mod-item">
                    {#if mod.screenshot}
                      <img class="mod-thumbnail" src={mod.screenshot} alt="" />
                    {/if}
                    <span class="mod-prompt" title={mod.prompt}>{mod.prompt}</span>
                    <button
                      class="mod-toggle"
                      class:on={mod.enabled}
                      title={mod.enabled ? "Disable" : "Enable"}
                      onclick={() => void toggleMod(mod)}
                    ></button>
                    <button class="mod-delete" title="Delete" onclick={() => void deleteMod(mod)}
                      >&times;</button>
                  </div>
                {/each}
              </div>

              {#if mods.length > 0}
                <a
                  href="#"
                  class="clear-all-link"
                  onclick={(e) => {
                    e.preventDefault();
                    void clearAllMods();
                  }}
                >Clear all</a>
              {/if}
              <a
                href="#"
                class="change-key-link"
                onclick={(e) => {
                  e.preventDefault();
                  if (isForging) hideForge();
                  errorMessage = "";
                  view = "setup";
                }}
              >Change API key</a>
            </div>
          {/if}

          {#if isForging}
            <div class="forge-view">
              <div class="forge-animation">
                <img src="/icons/forge-frame1.png" alt="" class="forge-frame forge-frame1" />
                <img src="/icons/forge-frame2.png" alt="" class="forge-frame forge-frame2" />
              </div>
              <div class="progress-bar-track">
                <div
                  class="progress-bar-fill"
                  class:indeterminate={forgeProgressIndeterminate}
                  style:width={forgeProgressIndeterminate ? "" : "100%"}
                ></div>
              </div>
              <div class="forge-status">{forgeStatusText}</div>
              {#if policyConsentRequest}
                <section class="policy-consent">
                  <p>
                    This code requests access to the following destinations from
                    <strong>{policyConsentRequest.pageOrigin}</strong>:
                  </p>
                  <ul>
                    {#each policyConsentRequest.destinations as destination (destination)}
                      <li><code>{destination}</code></li>
                    {/each}
                  </ul>
                  <p>
                    Approval is limited to this exact code (SHA-256
                    <code>{policyConsentRequest.codeHash.slice(0, 16)}…</code>)
                    on this page origin. Any code or destination change requires approval again.
                  </p>
                  {#if policyConsentStatus}
                    <div class="forge-status">{policyConsentStatus}</div>
                  {/if}
                  <button
                    type="button"
                    class="retry-btn"
                    disabled={approvingPolicyConsent}
                    onclick={() => void approvePolicyConsent()}
                  >
                    {approvingPolicyConsent ? "Saving approval…" : "Approve these destinations"}
                  </button>
                </section>
              {/if}
              <a
                href="#"
                class="cancel-link"
                onclick={(e) => {
                  e.preventDefault();
                  void cancelJob();
                }}
              >{policyConsentRequest ? "Decline consent" : "Cancel"}</a>
              {#if queue.length > 0}
                <div class="queue-section">
                  <div class="queue-header">Queued</div>
                  <div class="queue-list">
                    {#each queue as item, i (item.id)}
                      <div class="queue-item">
                        <span class="queue-item-num">{i + 1}</span>
                        <input
                          type="text"
                          class="queue-item-input"
                          value={item.prompt}
                          onblur={(e) => {
                            const newText = (e.currentTarget as HTMLInputElement).value.trim();
                            if (newText && newText !== item.prompt)
                              void editQueueItem(item.id, newText);
                          }}
                          onkeydown={(e) => {
                            if (e.key === "Enter") (e.currentTarget as HTMLInputElement).blur();
                          }}
                        />
                        <button
                          class="queue-item-delete"
                          title="Remove from queue"
                          onclick={() => void removeQueueItem(item.id)}>×</button>
                      </div>
                    {/each}
                  </div>
                </div>
              {/if}
            </div>
          {/if}
        </div>
      </div>
    {/if}
  </div>

  <div class="scroll-rod rod-right">
    <div class="rod-cap"></div>
    <div class="rod-bar"></div>
    <div class="rod-cap"></div>
  </div>
</div>
