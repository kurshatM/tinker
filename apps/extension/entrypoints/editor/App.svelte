<script lang="ts">
  import { onMount } from "svelte";

  type StoredScreenshot = {
    dataUrl: string;
    selector: string;
    rect: { x: number; y: number; width: number; height: number };
    sourceTabId: number | null;
    createdAt: number;
  };

  type Tool = "brush" | "eraser" | "fill" | "line" | "crop";

  const PALETTE = [
    "#000000", "#FFFFFF", "#E53935", "#43A047",
    "#1E88E5", "#FDD835", "#00BCD4", "#D81B60",
    "#BDBDBD", "#616161", "#8B0000", "#827717",
    "#1B5E20", "#6A1B9A", "#00695C", "#0D47A1",
  ];

  let screenshot = $state<StoredScreenshot | null>(null);
  let loadError = $state<string>("");
  let tool = $state<Tool>("brush");
  let color = $state<string>("#000000");

  function readKey(): string | null {
    const params = new URLSearchParams(window.location.search);
    return params.get("key");
  }

  function getStorageApi() {
    const chromeApi = (globalThis as { chrome?: typeof chrome }).chrome;
    const browserApi = (globalThis as { browser?: typeof chrome }).browser;
    return chromeApi?.storage?.local ?? browserApi?.storage?.local ?? null;
  }

  async function loadScreenshot() {
    const key = readKey();
    if (!key) {
      loadError = "Missing screenshot key in URL.";
      return;
    }
    const storage = getStorageApi();
    if (!storage) {
      loadError = "chrome.storage.local is unavailable.";
      return;
    }
    const stored = (await storage.get(key)) as Record<string, StoredScreenshot | undefined>;
    const entry = stored[key];
    if (!entry) {
      loadError = "Screenshot not found — the original tab may have been closed.";
      return;
    }
    screenshot = entry;
  }

  function closeTab() {
    window.close();
  }

  onMount(() => {
    void loadScreenshot();
  });
</script>

<main class="editor">
  <header class="header">
    <h1>Smart Inspect</h1>
    {#if screenshot}
      <code class="selector">{screenshot.selector}</code>
    {/if}
    <button type="button" class="close-btn" onclick={closeTab} aria-label="Close editor">×</button>
  </header>

  <section class="canvas-area">
    {#if loadError}
      <div class="error-message">{loadError}</div>
    {:else if screenshot}
      <div class="canvas-frame">
        <img class="screenshot" src={screenshot.dataUrl} alt="Element screenshot" />
      </div>
    {:else}
      <div class="loading">Loading screenshot…</div>
    {/if}
  </section>

  <section class="toolbar-area">
    <div class="toolbar" role="toolbar" aria-label="Drawing tools">
      <button
        type="button"
        class="tool-btn"
        class:active={tool === "brush"}
        onclick={() => (tool = "brush")}
        aria-label="Brush"
        title="Brush"
      >
        <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
          <path d="M14 4l6 6-9 9-6 1 1-6 8-10z" />
          <path d="M14 4l6 6" />
        </svg>
      </button>
      <button
        type="button"
        class="tool-btn"
        class:active={tool === "eraser"}
        onclick={() => (tool = "eraser")}
        aria-label="Eraser"
        title="Eraser"
      >
        <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
          <path d="M3 17l8-8 7 7-5 5H6l-3-4z" />
          <path d="M9 11l7 7" />
        </svg>
      </button>
      <button
        type="button"
        class="tool-btn"
        class:active={tool === "fill"}
        onclick={() => (tool = "fill")}
        aria-label="Fill bucket"
        title="Fill bucket"
      >
        <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
          <path d="M5 12L12 5l7 7-7 7-7-7z" />
          <path d="M5 14c-1 1-1 3 0 4 1 1 3 1 4 0" />
        </svg>
      </button>
      <button
        type="button"
        class="tool-btn"
        class:active={tool === "line"}
        onclick={() => (tool = "line")}
        aria-label="Line"
        title="Line"
      >
        <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round">
          <line x1="4" y1="12" x2="20" y2="12" />
        </svg>
      </button>
      <button
        type="button"
        class="tool-btn"
        class:active={tool === "crop"}
        onclick={() => (tool = "crop")}
        aria-label="Crop"
        title="Crop"
      >
        <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
          <path d="M6 3v15h15" />
          <path d="M3 6h15v15" />
        </svg>
      </button>
    </div>

    <div class="palette" role="radiogroup" aria-label="Color palette">
      {#each PALETTE as swatch (swatch)}
        <button
          type="button"
          class="swatch"
          class:active={color === swatch}
          style:background={swatch}
          style:border-color={swatch === "#FFFFFF" ? "#888" : "transparent"}
          onclick={() => (color = swatch)}
          aria-label={`Pick color ${swatch}`}
          title={swatch}
        ></button>
      {/each}
    </div>
  </section>
</main>

<style>
  :global(html, body) {
    margin: 0;
    padding: 0;
    height: 100%;
    background: #ECECEC;
    font-family: Newsreader, Georgia, serif;
    color: #1a1816;
  }
  :global(*) {
    box-sizing: border-box;
  }

  .editor {
    min-height: 100vh;
    display: flex;
    flex-direction: column;
  }

  .header {
    display: flex;
    align-items: center;
    gap: 14px;
    padding: 14px 24px;
    background: #fff;
    border-bottom: 1px solid #d9d4cd;
  }
  .header h1 {
    margin: 0;
    font-size: 18px;
    font-weight: 500;
    letter-spacing: 0.3px;
  }
  .selector {
    flex: 1;
    font-family: ui-monospace, "SF Mono", Menlo, monospace;
    font-size: 12px;
    color: #6b635b;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    padding: 4px 8px;
    background: #f6f3ed;
    border-radius: 3px;
  }
  .close-btn {
    width: 28px;
    height: 28px;
    border: 1px solid #c9c2ba;
    border-radius: 4px;
    background: transparent;
    font-size: 22px;
    line-height: 1;
    color: #1a1816;
    cursor: pointer;
    transition: background 0.15s, color 0.15s;
  }
  .close-btn:hover {
    background: #d44b2c;
    color: #fff;
    border-color: #d44b2c;
  }

  .canvas-area {
    flex: 1;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 32px;
    overflow: auto;
  }
  .canvas-frame {
    max-width: 100%;
    background: #fff;
    border: 1px solid #1a1a1a;
    box-shadow: 0 4px 18px rgba(0, 0, 0, 0.12);
  }
  .screenshot {
    display: block;
    max-width: 80vw;
    max-height: 70vh;
    width: auto;
    height: auto;
  }
  .loading,
  .error-message {
    padding: 40px;
    color: #6b635b;
    font-size: 14px;
  }
  .error-message {
    color: #a63d2f;
  }

  .toolbar-area {
    background: #fff;
    border-top: 1px solid #d9d4cd;
    padding: 14px 24px 18px;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 14px;
  }

  .toolbar {
    display: flex;
    gap: 8px;
    background: #ECECEC;
    padding: 6px;
    border-radius: 8px;
  }
  .tool-btn {
    width: 44px;
    height: 36px;
    border: none;
    border-radius: 6px;
    background: transparent;
    color: #1a1816;
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: center;
    transition: background 0.15s;
  }
  .tool-btn:hover {
    background: rgba(0, 0, 0, 0.06);
  }
  .tool-btn.active {
    background: #fff;
    box-shadow: 0 1px 2px rgba(0, 0, 0, 0.08);
  }

  .palette {
    display: flex;
    gap: 8px;
    flex-wrap: wrap;
    justify-content: center;
  }
  .swatch {
    width: 22px;
    height: 22px;
    border-radius: 50%;
    border: 1px solid transparent;
    cursor: pointer;
    padding: 0;
    transition: transform 0.12s, box-shadow 0.12s;
  }
  .swatch:hover {
    transform: scale(1.12);
  }
  .swatch.active {
    box-shadow: 0 0 0 2px #1a1816;
  }
</style>
