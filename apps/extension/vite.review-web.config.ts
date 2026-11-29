// Vite build for the standalone reviewer page (review-web/), which apps/server
// serves at /. Separate from wxt: it bundles only the review UI (src/review/,
// @tinker/ui) with no extension APIs, and leaves the extension build alone.
//   pnpm --filter @tinker/extension build:review-web  →  .output/review-web/
// public/ is shared with the extension for the forge animation frames
// (src/review/Forge.svelte loads /icons/forge-frame*.png) and the favicon.

import { fileURLToPath } from "node:url";
import { svelte, vitePreprocess } from "@sveltejs/vite-plugin-svelte";
import { defineConfig } from "vite";

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig({
  root: here("./review-web"),
  base: "/",
  publicDir: here("./public"),
  // Same Svelte setup as @wxt-dev/module-svelte uses for the extension build.
  plugins: [svelte({ configFile: false, preprocess: [vitePreprocess()] })],
  build: {
    outDir: here("./.output/review-web"),
    emptyOutDir: true,
  },
});
