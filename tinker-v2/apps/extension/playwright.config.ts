// Playwright config for extension E2E. Same project drives Chromium with
// --load-extension and Firefox via web-ext launcher.

import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: false, // extension contexts share state; serialize for clarity.
  retries: 0,
  use: {
    headless: true,
    trace: "on-first-retry",
  },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
    // TODO: Firefox project via wxt's web-ext integration.
  ],
});
