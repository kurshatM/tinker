// Unit tests for the extension's review UI (src/**/*.test.ts). The Svelte
// plugin lets tests server-render components with svelte/server (see
// src/review/review-render.test.ts); wxt's own build config isn't involved.

import { svelte, vitePreprocess } from "@sveltejs/vite-plugin-svelte";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [svelte({ configFile: false, preprocess: [vitePreprocess()] })],
  test: {
    include: ["src/**/*.test.ts"],
    environment: "node",
  },
});
