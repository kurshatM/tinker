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
        showStatus("Connection successful! API key is valid.", "success");
      } else {
        const err = await response.text();
        showStatus(`API error (${response.status}): ${err}`, "error");
      }
    } catch (err) {
      showStatus(`Connection failed: ${err.message}`, "error");
    }
  });
});
