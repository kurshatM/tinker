// wxt config — controls manifest generation, build, and dev for both Firefox
// (MV2) and Chrome (MV3) from this single source. wxt picks the manifest
// version based on the target browser; manifest fields below merge with the
// per-target defaults.
//
// Run with `wxt` for Chrome MV3 (default), `wxt -b firefox` for Firefox MV2.

import { fileURLToPath } from "node:url";
import { defineConfig } from "wxt";

// Store builds: every `wxt zip` (pnpm zip / zip:firefox), or any build run
// with TINKER_STORE_BUILD=1. They never run model-generated JavaScript (AMO
// and the Chrome Web Store ban remote code): mods apply CSS only, and JS is
// skipped with a console note. `wxt` (dev) and plain `wxt build` keep running
// mod JS. Exposed to code as import.meta.env.TINKER_STORE_BUILD.
const storeBuild = process.argv.includes("zip") || process.env.TINKER_STORE_BUILD === "1";

// Firefox-only manifest keys. wxt 0.21 copies browser_specific_settings into
// every build and its type doesn't know data_collection_permissions yet, so
// this is added only for `-b firefox` and typed here.
//
// data_collection_permissions declares what leaves the extension, using
// Mozilla's categories (extensionworkshop.com/documentation/develop/
// firefox-builtin-data-consent/). Each generation request sends to the model:
//   websiteContent   — the page's DOM snapshot, plus screenshots for verification
//   browsingActivity — the page URL ("Page URL: …" in the request)
// The user's own prompt goes out with them; Mozilla has no category for text
// typed into the extension itself (websiteActivity is typing on websites).
// Firefox shows this consent from 140 (desktop) / 142 (Android); the minimum
// versions below are Mozilla's recommended way to cover older releases.
const firefoxSettings: {
  gecko: {
    id: string;
    strict_min_version: string;
    data_collection_permissions: { required: string[]; optional?: string[] };
  };
  gecko_android: { strict_min_version: string };
} = {
  gecko: {
    id: "tinker@kurshatm.dev",
    strict_min_version: "140.0",
    data_collection_permissions: {
      required: ["websiteContent", "browsingActivity"],
    },
  },
  gecko_android: { strict_min_version: "142.0" },
};

export default defineConfig({
  modules: ["@wxt-dev/module-svelte"],
  // Disable wxt's auto-imports — they false-match common identifiers like
  // `storage` inside cross-package source. We use explicit imports
  // throughout the workspace. The `vite/utils/storage` alias below keeps
  // wxt's residual rewrites resolvable.
  imports: false,
  vite: () => ({
    define: {
      "import.meta.env.TINKER_STORE_BUILD": JSON.stringify(storeBuild),
    },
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
  manifest: ({ browser }) => ({
    name: "Tinker",
    description: "Tinker — modify any webpage with natural language, powered by Claude.",
    version: "2.0.0",
    permissions: ["activeTab", "storage", "tabs"],
    web_accessible_resources: [
      {
        resources: ["editor.html"],
        matches: ["<all_urls>"],
      },
    ],
    host_permissions: ["<all_urls>"],
    commands: {
      _execute_action: {
        suggested_key: { default: "Alt+Shift+T" },
        description: "Open Tinker",
      },
    },
    icons: {
      48: "icons/logo-48.png",
      96: "icons/logo-96.png",
    },
    action: {
      default_title: "Tinker",
      // default_icon is set on the popup (entrypoints/popup/index.html), so it
      // reaches Firefox's MV2 browser_action too.
    },
    ...(browser === "firefox" ? { browser_specific_settings: firefoxSettings } : {}),
  }),
  webExt: {
    startUrls: ["https://example.com"],
  },
});
