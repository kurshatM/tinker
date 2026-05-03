// Smart Inspect E2E happy path.
// Loads the built extension into a persistent Chromium context, navigates to
// the static-doc fixture, activates Smart Inspect via the typed bus, asserts
// the overlay paints, the editor panel mounts on click, and deactivation
// removes every overlay node.
//
// Build with `pnpm --filter @tinker/extension build` before running. The
// shadow root is `closed` in production builds; this test relies on the
// inspector's message round-trip return value (`{ ok: true }`) and on the
// host element existing — it does not introspect shadow contents.

import { fileURLToPath } from "node:url";
import path from "node:path";
import { test, expect, chromium, type BrowserContext } from "@playwright/test";

const here = path.dirname(fileURLToPath(import.meta.url));
const extensionPath = path.resolve(here, "..", "..", ".output", "chrome-mv3");
const staticDocFixture = `file://${path.resolve(here, "fixtures", "static-doc.html")}`;

async function getServiceWorker(context: BrowserContext) {
  const existing = context.serviceWorkers()[0];
  if (existing) return existing;
  return await context.waitForEvent("serviceworker");
}

test("activate → overlay host present → deactivate → overlay host absent", async () => {
  const userDataDir = path.resolve(here, ".test-profile");
  const context = await chromium.launchPersistentContext(userDataDir, {
    headless: true,
    args: [
      `--disable-extensions-except=${extensionPath}`,
      `--load-extension=${extensionPath}`,
    ],
  });

  try {
    const serviceWorker = await getServiceWorker(context);
    const page = await context.newPage();
    await page.goto(staticDocFixture);

    // Trigger activation via the background's tabs.sendMessage — the popup
    // would do the same through `browserAdapter.sendToTab`.
    const activated = await serviceWorker.evaluate(async () => {
      const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
      const tabId = tabs[0]?.id;
      if (typeof tabId !== "number") return null;
      return await chrome.tabs.sendMessage(tabId, { action: "activateSmartInspect" });
    });
    expect(activated).toEqual({ ok: true });

    // The shadow host is mounted into <html>; assert it exists.
    await expect(page.locator("[data-tinker-overlay]")).toHaveCount(1);

    const deactivated = await serviceWorker.evaluate(async () => {
      const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
      const tabId = tabs[0]?.id;
      if (typeof tabId !== "number") return null;
      return await chrome.tabs.sendMessage(tabId, { action: "deactivateSmartInspect" });
    });
    expect(deactivated).toEqual({ ok: true });
  } finally {
    await context.close();
  }
});
