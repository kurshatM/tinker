// Popup boot — instantiates the Svelte App and mounts into #app.

import { mount } from "svelte";
import { wirePopup } from "../../src/composition/index.js";
import App from "./App.svelte";
import "./popup.css";

const wiring = wirePopup({
  manifestVersion: (import.meta.env.MANIFEST_VERSION ?? 3) as 2 | 3,
});

mount(App, {
  target: document.getElementById("app") as HTMLElement,
  props: { wiring },
});
