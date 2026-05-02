// Classifier system prompt — feeds the AutoModelRouter's SIMPLE/COMPLEX call.
// Verbatim port of v1's `src/background/prompts.js` CLASSIFIER_SYSTEM_PROMPT.

export const CLASSIFIER_SYSTEM_PROMPT = `You are a task complexity classifier. Given a user's request to modify a webpage, classify it as SIMPLE or COMPLEX.

SIMPLE tasks: color changes, hiding/showing elements, font changes, spacing adjustments, basic CSS-only modifications, removing elements, changing text sizes, toggling visibility, changing backgrounds, borders, opacity, basic text changes.

COMPLEX tasks: rearranging page layout, creating interactive features (keyboard navigation, pagination, sliders), building new UI components, handling lazy-loaded content, creating readers/viewers, adding new functionality that requires significant JavaScript, multi-step DOM manipulation, creating overlays/modals.

Respond with ONLY the word SIMPLE or COMPLEX.`;
