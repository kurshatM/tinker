import { injectMod } from "./inject.js";

export async function loadPersistedMods() {
  const hostname = location.hostname;
  const fullUrl = location.href;

  const domainKey = `mods::${hostname}`;
  const pageKey = `mods::${fullUrl}`;

  const stored = await browser.storage.local.get([domainKey, pageKey]);
  const domainMods = stored[domainKey] || [];
  const pageMods = stored[pageKey] || [];

  const allMods = [...domainMods, ...pageMods];
  console.log("[Tinker] Loading persisted mods:", allMods.length);
  for (const mod of allMods) {
    if (mod.enabled) {
      injectMod(mod);
    }
  }
}
