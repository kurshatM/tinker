// wxt config — controls manifest generation, build, and dev for both Firefox
// (MV2) and Chrome (MV3) from this single source. wxt picks the manifest
// version based on the target browser; manifest fields below merge with the
// per-target defaults.
//
// Run with `wxt` for Chrome MV3 (default), `wxt -b firefox` for Firefox MV2.

import { fileURLToPath } from "node:url";
import { defineConfig } from "wxt";

export default defineConfig({
  modules: ["@wxt-dev/module-svelte"],
  // Disable wxt's auto-imports — they false-match common identifiers like
  // `storage` inside cross-package source. We use explicit imports
  // throughout the workspace.
  //
  // KNOWN BLOCKER: even with this disabled, wxt 0.20.25's vite plugin
  // still rewrites bare `storage` references in cross-package TS to
  // `import { storage } from "wxt/utils/storage"`. Until wxt fixes that
  // or we add a workaround (e.g. install wxt as a transitive dep of
  // @tinker/core, or alias the import via vite.resolve), `wxt build`
  // fails on Mv2BrowserAdapter. Run-time behavior is unaffected because
  // typecheck and unit tests are green; this only blocks the production
  // bundle. Tracked in Layer 10's notes.
  imports: false,
  vite: () => ({
    resolve: {
      alias: [
        // Resolve `wxt/utils/storage` from any package's source. wxt's
        // vite plugin injects this import when it sees a `storage`
        // identifier even with imports:false; without the alias, rolldown
        // can't find it from packages/core/src/.
        {
          find: /^wxt\/utils\/storage$/,
          replacement: fileURLToPath(
            new URL("./node_modules/wxt/dist/utils/storage.mjs", import.meta.url),
          ),
        },
      ],
    },
  }),
  manifest: {
    name: "Tinker",
    description: "Tinker — modify any webpage with natural language, powered by Claude.",
    version: "2.0.0",
    permissions: ["activeTab", "storage", "tabs"],
    host_permissions: ["<all_urls>"],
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
  webExt: {
    startUrls: ["https://example.com"],
  },
});
