// Barrel for the four system prompts. Kept as separate files because each is
// >100 lines and mixing them makes diffs noisy when one is tuned.

export { GENERATION_SYSTEM_PROMPT } from "./system.prompt.js";
export { VERIFICATION_SYSTEM_PROMPT } from "./verification.prompt.js";
export { SHARPENING_SYSTEM_PROMPT } from "./sharpening.prompt.js";
export { CLASSIFIER_SYSTEM_PROMPT } from "./classifier.prompt.js";
