<!--
  Options page — API key entry + test. Direct port of v1's options.html
  + options.js. Inline CSS preserved verbatim.
  Tinker Checker (FP3): grader server URL + access token + test + "Open reviewer".
-->
<script lang="ts">
  import { BackgroundActions } from "@tinker/core";
  import type { PopupWiring } from "../../src/composition/popup.ts";
  import { CheckerClient, errorMessage, normalizeServerUrl } from "../../src/review/api-client.js";
  import {
    SERVER_TOKEN_KEY,
    SERVER_URL_KEY,
    openReviewer,
    readServerToken,
    readServerUrl,
  } from "../../src/review/runtime.js";

  let { wiring }: { wiring: PopupWiring } = $props();

  // ── Tinker Checker: grader server URL + shared access token ──
  let serverUrl = $state("");
  let serverToken = $state("");
  let checkerText = $state("");
  let checkerKind = $state<"success" | "error" | "">("");

  $effect(() => {
    void readServerUrl(wiring.browserAdapter.storage.local).then((url) => {
      if (url) serverUrl = url;
    });
    void readServerToken(wiring.browserAdapter.storage.local).then((token) => {
      if (token) serverToken = token;
    });
  });

  function showChecker(message: string, kind: "success" | "error") {
    checkerText = message;
    checkerKind = kind;
  }

  async function saveServerUrl(): Promise<string | null> {
    const norm = normalizeServerUrl(serverUrl);
    if (!norm.ok) {
      showChecker(norm.error, "error");
      return null;
    }
    const token = serverToken.trim();
    if (!token) {
      showChecker("Enter the access token (the server's CHECKER_API_TOKEN).", "error");
      return null;
    }
    serverUrl = norm.url;
    serverToken = token;
    await wiring.browserAdapter.storage.local.set({
      [SERVER_URL_KEY]: norm.url,
      [SERVER_TOKEN_KEY]: token,
    });
    showChecker(`Saved: ${norm.url} and access token`, "success");
    return norm.url;
  }

  async function testServer() {
    const norm = normalizeServerUrl(serverUrl);
    if (!norm.ok) return showChecker(norm.error, "error");
    showChecker("Testing...", "success");
    try {
      const s = await new CheckerClient(norm.url, { token: serverToken }).status();
      const parts = [
        s.ok ? "Server OK" : "Server degraded",
        `database ${s.database}${s.databaseError ? ` (${s.databaseError})` : ""}`,
        s.llmConfigured ? `LLM configured (${s.model})` : "LLM NOT configured (set ANTHROPIC_API_KEY on the server)",
        `policy v${s.policyVersion}`,
        `${s.corpusCases} corpus cases`,
      ];
      showChecker(parts.join(" · "), s.ok && s.database === "ok" && s.llmConfigured ? "success" : "error");
    } catch (err) {
      showChecker(errorMessage(err), "error");
    }
  }

  let apiKey = $state("");
  let statusText = $state("");
  let statusKind = $state<"success" | "error" | "">("");

  $effect(() => {
    void wiring.browserAdapter.storage.local
      .get<string>("apiKey")
      .then((stored) => {
        const k = stored["apiKey"] as string | undefined;
        if (k) apiKey = k;
      });
  });

  function show(message: string, kind: "success" | "error") {
    statusText = message;
    statusKind = kind;
  }

  async function save() {
    const key = apiKey.trim();
    if (!key) return show("Please enter an API key.", "error");
    if (!key.startsWith("sk-ant-")) return show("API key should start with sk-ant-", "error");
    await wiring.browserAdapter.storage.local.set({ apiKey: key });
    show("API key saved.", "success");
  }

  async function test() {
    const key = apiKey.trim();
    if (!key) return show("Please enter an API key first.", "error");
    show("Testing...", "success");
    try {
      const result = await wiring.bus.sendToBackground({
        action: BackgroundActions.TestApiKey,
        key,
      });
      if (result.ok) show("Connection successful! API key is valid.", "success");
      else show(result.error || "Could not connect.", "error");
    } catch (err) {
      show(`Connection failed: ${(err as { message?: string })?.message ?? "unknown"}`, "error");
    }
  }
</script>

<div class="scroll-container">
  <div class="scroll-rod rod-left">
    <div class="rod-cap"></div>
    <div class="rod-bar"></div>
    <div class="rod-cap"></div>
  </div>
  <div class="scroll-paper">
    <h1>Tinker Settings</h1>
    <label for="api-key">Anthropic API Key</label>
    <input id="api-key" type="password" bind:value={apiKey} placeholder="sk-ant-..." />
    <div class="buttons">
      <button onclick={save}>Save</button>
      <button class="secondary" onclick={test}>Test connection</button>
    </div>
    {#if statusText}
      <div class="status {statusKind}">{statusText}</div>
    {/if}

    <h2>Tinker Checker</h2>
    <p class="hint">
      The reviewer page grades generated CSS/JS on the Tinker Checker server. Enter that server's
      base URL (your local server or a deployed one) and the shared access token the server's
      operator gave you (its CHECKER_API_TOKEN). The token is stored only in this browser.
    </p>
    <label for="checker-url">Grader server URL</label>
    <input
      id="checker-url"
      type="url"
      bind:value={serverUrl}
      placeholder="e.g. http://localhost:3000"
      spellcheck="false"
      autocomplete="off"
    />
    <label for="checker-token">Access token</label>
    <input
      id="checker-token"
      type="password"
      bind:value={serverToken}
      placeholder="CHECKER_API_TOKEN from the server"
      spellcheck="false"
      autocomplete="off"
    />
    <div class="buttons">
      <button onclick={saveServerUrl}>Save</button>
      <button class="secondary" onclick={testServer}>Test server</button>
      <button class="secondary" onclick={openReviewer}>Open reviewer</button>
    </div>
    {#if checkerText}
      <div class="status {checkerKind}">{checkerText}</div>
    {/if}
  </div>
  <div class="scroll-rod rod-right">
    <div class="rod-cap"></div>
    <div class="rod-bar"></div>
    <div class="rod-cap"></div>
  </div>
</div>

<style>
  :global(body) {
    margin: 0;
    font-family: "Newsreader", Georgia, serif;
    background: #EDEAE5;
    display: flex;
    justify-content: center;
    padding: 60px 20px;
    color: #1A1816;
    font-size: 13px;
  }
  .scroll-container {
    display: flex;
    flex-direction: row;
    align-items: stretch;
    max-width: 480px;
    width: 100%;
  }
  .scroll-rod {
    display: flex;
    flex-direction: column;
    align-items: center;
    width: 18px;
    flex-shrink: 0;
  }
  .rod-bar {
    flex: 1;
    width: 14px;
    border-radius: 2px;
    background: repeating-linear-gradient(180deg, #2C2826 0px, #3D3835 3px, #2C2826 5px);
  }
  .rod-cap {
    width: 16px;
    height: 16px;
    border-radius: 50%;
    background: radial-gradient(circle at 40% 35%, #D4BFA0, #B8A088 55%, #8A7460);
    flex-shrink: 0;
  }
  .rod-left { margin-right: -2px; }
  .rod-right { margin-left: -2px; }
  .scroll-paper {
    flex: 1;
    background: #FAF8F5;
    border-top: 2px solid #EDE9E2;
    border-bottom: 2px solid #EDE9E2;
    padding: 32px 28px;
  }
  h1 {
    font-family: "Newsreader", Georgia, serif;
    font-size: 22px;
    font-weight: 200;
    margin-bottom: 24px;
  }
  label {
    display: block;
    font-size: 11px;
    color: #6B635B;
    margin-bottom: 6px;
    text-transform: uppercase;
    letter-spacing: 0.5px;
  }
  input[type="password"] {
    width: 100%;
    padding: 8px 0;
    border: none;
    border-bottom: 2px solid #B5ADA3;
    background: transparent;
    color: #1A1816;
    font: inherit;
    font-size: 14px;
    outline: none;
    margin-bottom: 20px;
    transition: border-color 0.2s;
  }
  input[type="password"]:focus { border-bottom-color: #D44B2C; }
  input[type="password"]::placeholder { color: #B5ADA3; font-style: italic; }
  input[type="url"] {
    width: 100%;
    padding: 8px 0;
    border: none;
    border-bottom: 2px solid #B5ADA3;
    background: transparent;
    color: #1A1816;
    font: inherit;
    font-size: 14px;
    outline: none;
    margin-bottom: 20px;
    transition: border-color 0.2s;
  }
  input[type="url"]:focus { border-bottom-color: #D44B2C; }
  input[type="url"]::placeholder { color: #B5ADA3; font-style: italic; }
  h2 {
    font-family: "Newsreader", Georgia, serif;
    font-size: 18px;
    font-weight: 300;
    margin: 32px 0 6px;
    padding-top: 20px;
    border-top: 1px solid #EDE9E2;
  }
  .hint { color: #6B635B; font-size: 12px; margin: 0 0 16px; }
  .buttons { flex-wrap: wrap; }
  .buttons { display: flex; gap: 10px; }
  button {
    padding: 8px 18px;
    border: none;
    border-radius: 3px;
    font: inherit;
    font-size: 12px;
    font-weight: 600;
    cursor: pointer;
    background: #D44B2C;
    color: #fff;
    transition: opacity 0.15s;
  }
  button:hover { opacity: 0.85; }
  button.secondary {
    background: transparent;
    color: #6B635B;
    border: 1px solid #B5ADA3;
  }
  button.secondary:hover { border-color: #6B635B; color: #1A1816; }
  .status { margin-top: 16px; font-size: 12px; }
  .status.success { color: #5B8C5A; }
  .status.success::before { content: "\2713 "; }
  .status.error { color: #A63D2F; }
  .status.error::before { content: "\26A0\FE0E "; }
</style>
