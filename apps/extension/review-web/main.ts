// Standalone reviewer page boot (Tinker Checker FP3). Built by
// `pnpm --filter @tinker/extension build:review-web` into .output/review-web/,
// which apps/server serves at /. The extension's own review page
// (entrypoints/review/) is a separate build and doesn't use this file.

import "@tinker/ui/tokens.css";
import "../src/review/review.css";
import { mount } from "svelte";
import App from "./App.svelte";

mount(App, { target: document.getElementById("app") as HTMLElement });
