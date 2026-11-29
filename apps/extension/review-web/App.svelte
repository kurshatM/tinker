<!--
  Reviewer page, standalone web build (Tinker Checker FP3 alpha). apps/server
  serves it at /, so it calls /v1 on the origin it was loaded from: no server
  URL to configure and no CORS. Same Run, History and outcome views as the
  extension's review page (entrypoints/review/App.svelte); the difference is
  that the access token is typed in here and kept in this browser's
  localStorage (src/review/web-token.ts) instead of extension storage.
-->
<script lang="ts">
  import type { PolicySummary, StatusResponse } from "@tinker/checker/api";
  import ScrollRod from "@tinker/ui/components/ScrollRod.svelte";
  import { onMount } from "svelte";
  import { CheckerApiError, CheckerClient, errorMessage } from "../src/review/api-client.js";
  import HistoryTab from "../src/review/HistoryTab.svelte";
  import RunTab from "../src/review/RunTab.svelte";
  import {
    WEB_TOKEN_KEY,
    clearWebToken,
    readWebToken,
    saveWebToken,
  } from "../src/review/web-token.js";

  /** The server that served this page; /v1 is on the same origin. */
  const serverUrl = window.location.origin;

  let token = $state<string | null>(readWebToken());
  let client = $state<CheckerClient | null>(null);
  let policy = $state<PolicySummary | null>(null);
  let status = $state<StatusResponse | null>(null);
  let statusError = $state("");
  let tab = $state<"run" | "history">("run");

  let settingsOpen = $state(false);
  let tokenDraft = $state("");
  let tokenError = $state("");
  let notStored = $state(false);

  async function connect() {
    statusError = "";
    status = null;
    policy = null;
    const c = token ? new CheckerClient(serverUrl, { token }) : null;
    client = c;
    if (!c) return;
    try {
      status = await c.status();
    } catch (err) {
      statusError = errorMessage(err);
      // A wrong or rotated token: show the field so it can be replaced.
      if (err instanceof CheckerApiError && err.status === 401) settingsOpen = true;
    }
    try {
      policy = await c.policy();
    } catch {
      // Rule titles are cosmetic; the page still works without them.
    }
  }

  function saveToken(event: SubmitEvent) {
    event.preventDefault();
    const t = tokenDraft.trim();
    if (!t) {
      tokenError = "Paste the access token.";
      return;
    }
    notStored = !saveWebToken(t);
    token = t;
    tokenDraft = "";
    tokenError = "";
    settingsOpen = false;
    void connect();
  }

  function forgetToken() {
    clearWebToken();
    token = null;
    notStored = false;
    settingsOpen = false;
    void connect();
  }

  onMount(() => {
    void connect();
    // Pick up a token saved or forgotten in another tab of this page.
    const onStorage = (e: StorageEvent) => {
      if (e.key !== null && e.key !== WEB_TOKEN_KEY) return;
      token = readWebToken();
      void connect();
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  });
</script>

<div class="shell">
  <ScrollRod side="left" />
  <main class="paper">
    <header class="row">
      <div>
        <h1>Tinker Checker <span class="muted sub">Reviewer · FP3 alpha</span></h1>
        <div class="small muted">
          Grades Tinker's generated CSS/JS against policy v{policy?.version ?? status?.policyVersion ?? "?"}.
          Evaluates T4 Security and T2 Collateral damage; T1/T3 cases come back as <em>unsupported</em>.
          Actions are proposed, never executed.
        </div>
      </div>
      <span class="spacer"></span>
      {#if token}
        <button class="secondary" aria-expanded={settingsOpen} onclick={() => (settingsOpen = !settingsOpen)}>Settings</button>
      {/if}
    </header>

    {#if !token || settingsOpen}
      <form class="card setup" onsubmit={saveToken}>
        <h3>{token ? "Settings" : "Enter the access token"}</h3>
        <p class="small">
          This page grades cases on the server it was loaded from. Every request needs the server's access
          token (its CHECKER_API_TOKEN); ask whoever runs the server for it. It's kept in this browser's
          local storage and sent only to this server.
        </p>
        <label class="field">
          <span class="label">Access token</span>
          <input
            type="password"
            bind:value={tokenDraft}
            autocomplete="off"
            spellcheck="false"
            placeholder={token ? "Paste a new token to replace the saved one" : "Paste the access token"}
          />
          {#if tokenError}<div class="field-error">{tokenError}</div>{/if}
        </label>
        <div class="row">
          <button type="submit">Save token</button>
          {#if token}
            <button type="button" class="secondary" onclick={() => (settingsOpen = false)}>Cancel</button>
            <span class="spacer"></span>
            <button type="button" class="link" onclick={forgetToken}>Forget the saved token</button>
          {/if}
        </div>
      </form>
    {/if}

    {#if client}
      <div class="row server small">
        <span class="muted">Server:</span>
        <span class="mono">{serverUrl}</span>
        {#if status}
          <span class="badge {status.ok ? 'passed' : 'violated'}">{status.ok ? "online" : "degraded"}</span>
          <span class="badge {status.database === 'ok' ? 'passed' : 'violated'}">db {status.database}</span>
          <span class="badge {status.llmConfigured ? 'passed' : 'unverified'}">{status.llmConfigured ? `LLM ${status.model}` : "LLM not configured"}</span>
          <span class="muted">{status.corpusCases} corpus cases</span>
        {:else if statusError}
          <span class="badge violated">unreachable</span>
        {/if}
        <button class="link" onclick={connect}>re-check</button>
      </div>
      {#if notStored}
        <div class="warn-box small">This browser blocked local storage, so the token is kept for this tab only.</div>
      {/if}
      {#if statusError}
        <div class="error-box">{statusError}</div>
      {:else if status && !status.llmConfigured}
        <div class="warn-box small">
          The server has no Anthropic API key, so LLM-judged rules will come back unverified (verdicts
          will be inconclusive, never a pass). Set ANTHROPIC_API_KEY on the server.
        </div>
      {:else if status && status.database !== "ok"}
        <div class="warn-box small">Database problem: {status.databaseError ?? "unknown"}. Runs and history will fail until it's fixed.</div>
      {/if}

      <div class="tabs" role="tablist">
        <button role="tab" class:active={tab === "run"} aria-selected={tab === "run"} onclick={() => (tab = "run")}>Run</button>
        <button role="tab" class:active={tab === "history"} aria-selected={tab === "history"} onclick={() => (tab = "history")}>History</button>
      </div>

      <!-- Keep RunTab mounted so an in-flight run and its result survive tab switches. -->
      <div hidden={tab !== "run"}>
        <RunTab {client} {policy} />
      </div>
      {#if tab === "history"}
        <HistoryTab {client} {policy} />
      {/if}
    {/if}
  </main>
  <ScrollRod side="right" />
</div>

<style>
  .shell {
    display: flex;
    align-items: stretch;
    max-width: 1000px;
    margin: 24px auto;
    min-height: calc(100vh - 48px);
  }
  .paper {
    flex: 1;
    min-width: 0;
    background: var(--rv-paper);
    border-top: 2px solid #ede9e2;
    border-bottom: 2px solid #ede9e2;
    padding: 24px 28px 40px;
  }
  header { align-items: flex-start; margin-bottom: 14px; }
  h1 { font-size: 26px; font-weight: 200; margin-bottom: 4px; }
  .sub { font-size: 15px; }
  .server { margin: 6px 0; }
  .setup { border-left: 4px solid var(--rv-accent); margin-bottom: 14px; }
  .setup input { font-family: var(--rv-mono); }
  .tabs { display: flex; gap: 2px; border-bottom: 2px solid var(--rv-rule); margin: 14px 0 12px; }
  .tabs button {
    background: transparent;
    color: var(--rv-ink-2);
    border-radius: 3px 3px 0 0;
    border-bottom: 3px solid transparent;
    margin-bottom: -2px;
    font-size: 14px;
  }
  .tabs button:hover:not(:disabled) { background: #f4efe8; color: var(--rv-ink); }
  .tabs button.active { color: var(--rv-ink); border-bottom-color: var(--rv-accent); }
</style>
