// Reviewer page boot (Tinker Checker FP3). Unlisted extension page
// (review.html) opened from the options page. Talks only to the grader server
// configured under storage key "checkerServerUrl"; never to the background.

import "@tinker/ui/tokens.css";
import "../../src/review/review.css";
import { mount } from "svelte";
import { wirePopup } from "../../src/composition/index.js";
import App from "./App.svelte";

const wiring = wirePopup({
  manifestVersion: (import.meta.env.MANIFEST_VERSION ?? 3) as 2 | 3,
});

mount(App, {
  target: document.getElementById("app") as HTMLElement,
  props: { wiring },
});
