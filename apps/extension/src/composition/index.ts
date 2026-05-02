// Composition root index — picks the right wiring for each entrypoint.
// Each entrypoint imports ONE function from here and gets a fully wired
// graph back. No module outside this directory is allowed to instantiate
// concrete adapters; doing so violates the Dependency Inversion seam.

export { wireBackground } from "./background.js";
export { wireContent } from "./content.js";
export { wirePopup } from "./popup.js";
