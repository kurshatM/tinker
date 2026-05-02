<!--
  Options page — API key entry + test. Direct port of v1's options.html
  + options.js. Inline CSS preserved verbatim.
-->
<script lang="ts">
  import { BackgroundActions } from "@tinker/core";
  import type { PopupWiring } from "../../src/composition/popup.ts";

  let { wiring } = $props<{ wiring: PopupWiring }>();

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
