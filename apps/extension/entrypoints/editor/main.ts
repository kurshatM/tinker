// Editor tab boot — mounts the Smart Inspect editor for the screenshot
// passed via ?key. The key indexes into chrome.storage.local where the
// content script's element-screenshot pipeline parked the data URL +
// selector + rect + source tab id.

import { mount } from "svelte";
import App from "./App.svelte";

const target = document.getElementById("app");
if (target) {
  mount(App, { target });
}
