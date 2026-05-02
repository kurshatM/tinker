// wxt config — controls manifest generation, build, and dev for both Firefox
// (MV2) and Chrome (MV3) from this single source. wxt picks the manifest
// version based on the target browser; manifest fields below merge with the
// per-target defaults.
//
// Run with `wxt` for Chrome MV3 (default), `wxt -b firefox` for Firefox MV2.

import { defineConfig } from "wxt";

export default defineConfig({
  // TODO: register the Svelte module — `modules: ["@wxt-dev/module-svelte"]`.
  manifest: {
    name: "Tinker",
    description: "Tinker — modify any webpage with natural language, powered by Claude.",
    version: "2.0.0",
    permissions: ["activeTab", "storage", "tabs"],
    host_permissions: ["<all_urls>"],
    // Per-MV2 fields (Firefox) merge automatically; wxt rewrites
    // `host_permissions` -> `permissions` for MV2 builds.
    commands: {
      _execute_action: {
        suggested_key: { default: "Alt+Shift+T" },
        description: "Open Tinker",
      },
    },
    icons: {
      48: "icons/logo.png",
      96: "icons/icon-96.png",
    },
    action: {
      default_title: "Tinker",
      default_icon: { 48: "icons/logo.png" },
    },
  },
  runner: {
    startUrls: ["https://example.com"],
  },
});
