/**
 * Safe wrapper for browser.tabs.sendMessage.
 * Logs a warning instead of silently swallowing errors.
 * Returns null if the message could not be delivered (e.g., tab closed).
 */
export async function sendToTab(tabId, message) {
  try {
    return await browser.tabs.sendMessage(tabId, message);
  } catch (err) {
    console.warn("[Tinker] sendToTab failed:", message.action, err?.message);
    return null;
  }
}
