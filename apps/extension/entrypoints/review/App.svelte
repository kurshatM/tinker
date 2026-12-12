<!--
  Reviewer page — Tinker Checker FP4.
  Run a corpus or custom case through the grading pipeline on the configured
  server, inspect the outcome (verdict, routing, evidence, proposed action),
  and browse past evaluations. Approve/Reject only records a status.
-->
<script lang="ts">
  import type { PolicySummary, StatusResponse } from "@tinker/checker/api";
  import ScrollRod from "@tinker/ui/components/ScrollRod.svelte";
  import type { PopupWiring } from "../../src/composition/popup.ts";
  import QueueTab from "../../src/review/QueueTab.svelte";
  import { CheckerClient, errorMessage } from "../../src/review/api-client.js";
  import {
    SERVER_TOKEN_KEY,
    SERVER_URL_KEY,
    openOptionsPage,
    readServerToken,
    readServerUrl,
  } from "../../src/review/runtime.js";

  let { wiring }: { wiring: PopupWiring } = $props();

  let ready = $state(false);
  let serverUrl = $state<string | null>(null);
  let hasToken = $state(false);
  let client = $state<CheckerClient | null>(null);
  let policy = $state<PolicySummary | null>(null);
  let status = $state<StatusResponse | null>(null);
  let statusError = $state("");

  async function connect() {
    ready = false;
    statusError = "";
    status = null;
    policy = null;
    serverUrl = await readServerUrl(wiring.browserAdapter.storage.local);
    const token = await readServerToken(wiring.browserAdapter.storage.local);
    hasToken = !!token;
    client = serverUrl && token ? new CheckerClient(serverUrl, { token }) : null;
    ready = true;
    if (!client) return;
    const c = client;
    try {
      status = await c.status();
    } catch (err) {
      statusError = errorMessage(err);
    }
    try {
      policy = await c.policy();
    } catch {
      // Rule titles are cosmetic; the page still works without them.
    }
  }

  $effect(() => {
    void connect();
  });

  // Re-connect if the URL or token is changed in the options page while this tab is open.
  $effect(() => {
    const g = globalThis as { chrome?: typeof chrome; browser?: typeof chrome };
    const storageApi = g.browser?.storage ?? g.chrome?.storage;
    if (!storageApi?.onChanged) return;
    const listener = (changes: Record<string, unknown>, area: string) => {
      if (area === "local" && (SERVER_URL_KEY in changes || SERVER_TOKEN_KEY in changes)) {
        void connect();
      }
    };
    storageApi.onChanged.addListener(listener);
    return () => storageApi.onChanged.removeListener(listener);
  });
</script>

<div class="shell">
  <ScrollRod side="left" />
  <main class="paper">
    <header class="row">
      <div>
        <h1>Tinker Checker <span class="muted sub">Reviewer · FP4</span></h1>
        <div class="small muted">
          Grades Tinker's generated CSS/JS against policy v{policy?.version ?? status?.policyVersion ?? "?"}.
          {#if status}Evaluates {status.scope.evaluated.join(" and ")}{#if status.scope.unsupported.length}; {status.scope.unsupported.join("/")} cases come back as <em>unsupported</em>{/if}.{/if}
          Every proposed action waits for a reviewer: it runs only when you approve it.
        </div>
      </div>
      <span class="spacer"></span>
      <button class="secondary" onclick={openOptionsPage}>Settings</button>
    </header>

    {#if !ready}
      <p class="muted">Loading settings…</p>
    {:else if !serverUrl || !client}
      <div class="card setup">
        <h3>{serverUrl && !hasToken ? "Set the access token in Settings" : "Set the grader server in Settings"}</h3>
        <p>
          The reviewer talks to the Tinker Checker server (apps/server). Open Settings, enter the
          server's base URL (for example your local server or your deployed Render URL) and its
          access token (the server's CHECKER_API_TOKEN), and come back.
        </p>
        <div class="row">
          <button onclick={openOptionsPage}>Open Settings</button>
          <button class="secondary" onclick={connect}>I've set it — reload</button>
        </div>
      </div>
    {:else}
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

      <QueueTab {client} {policy} />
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
  .setup { border-left: 4px solid var(--rv-accent); }
</style>
