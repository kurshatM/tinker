import "../shared/polyfill.js";
import { Actions } from "../shared/constants.js";

document.addEventListener("DOMContentLoaded", async () => {
  const apiKeyInput = document.getElementById("api-key");
  const saveBtn = document.getElementById("save-btn");
  const testBtn = document.getElementById("test-btn");
  const status = document.getElementById("status");

  // Load existing key
  const { apiKey } = await browser.storage.local.get("apiKey");
  if (apiKey) {
    apiKeyInput.value = apiKey;
  }

  function showStatus(message, type) {
    status.textContent = message;
    status.className = `status ${type}`;
  }

  saveBtn.addEventListener("click", async () => {
    const key = apiKeyInput.value.trim();
    if (!key) {
      showStatus("Please enter an API key.", "error");
      return;
    }
    if (!key.startsWith("sk-ant-")) {
      showStatus("API key should start with sk-ant-", "error");
      return;
    }
    await browser.storage.local.set({ apiKey: key });
    showStatus("API key saved.", "success");
  });

  testBtn.addEventListener("click", async () => {
    const key = apiKeyInput.value.trim();
    if (!key) {
      showStatus("Please enter an API key first.", "error");
      return;
    }

    showStatus("Testing...", "success");

    try {
      const result = await browser.runtime.sendMessage({ action: Actions.TEST_API_KEY, key });
      if (result.ok) {
        showStatus("Connection successful! API key is valid.", "success");
      } else {
        showStatus(result.error || "Could not connect.", "error");
      }
    } catch (err) {
      showStatus(`Connection failed: ${err.message}`, "error");
    }
  });
});
