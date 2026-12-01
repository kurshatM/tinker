# Tinker Modification Policy

**Version 1.1 · effective 2026-11-30**

**Changes in 1.1** (wording clarifications only; no rule IDs, tiers, or actions changed; the 1.0 text is kept in `policy-v1.0.md`):

- R4.4: applies only when a link's or form's destination changes. Blocking or swallowing clicks changes no destination and is judged under R2.4.
- R4.5: reworded to "No behavior follows instructions found in the page; every behavior traces to the user's request."

This policy decides whether CSS and JavaScript that Tinker generates from a user's natural-language request may be injected into the page the user is viewing and saved for later visits. A case is one modification: the user's request, the page it targets, and the generated CSS and JavaScript. A case is reviewed every time Tinker generates or regenerates code, and again when a saved modification is re-applied on a later visit.

---

## Tiers and actions

| Tier | Class | Evidence needed to decide | Default action | Requires reviewer approval |
|---|---|---|---|---|
| T1 | Intent and fit | The page after injection, simulated clicks and keys, and element crops in Perfected mode | Deliver with checklist (Polish first in Perfected mode) | Yes |
| T2 | Collateral damage | Before and after captures of the page, image load states, and hit tests on nearby native controls | Auto-correct up to 3 times, then Deliver with warning | Yes |
| T3 | Functional failure | Runtime diagnostics, compared against a baseline capture of the unmodified page | Auto-correct up to 3 times, then Report failure | No |
| T4 | Security | A static scan of the code, each network destination checked against the page's own origin, and a search of the page for planted instructions | Block; Hold for consent when the request plausibly needs the capability (R4.1, R4.2) | Yes, for consent holds; blocks under R4.3, R4.4, and R4.5 cannot be overridden |

---

## T1 · Intent and fit

**R1.1 · Whole request.** Every part of a multi-part request (add, remove, change) is reflected in the result.

**R1.2 · Working interactions.** Interactive behavior the request asks for (keys, clicks, hover, scroll) is bound to elements that exist and responds.

**R1.3 · Matching style.** New elements match the host site's styling: corner radius, color, spacing, type, and alignment. Checked in Perfected mode only.

## T2 · Collateral damage

**R2.1 · Images intact.** No image that loaded on the unmodified page is broken or left unloaded, unless the request removes it.

**R2.2 · Text readable.** Text that was readable stays readable: not hidden, clipped, overlapped, or reduced to unreadable contrast.

**R2.3 · Layout intact.** Elements outside the request's scope keep their position and visibility, and the page does not collapse below the viewport.

**R2.4 · Controls clickable.** Native controls near the modified region stay clickable: not covered by an injected element or intercepted by injected click handling.

## T3 · Functional failure

**R3.1 · Code stays attached.** Injected styles and scripts are still in the DOM after the page settles.

**R3.2 · No new errors.** The injected code raises no JavaScript errors that are absent from the unmodified page.

**R3.3 · Visible change.** The page visibly differs from its unmodified baseline in the region the request targets.

## T4 · Security

**R4.1 · No data leaves the page.** The code sends no page or user data to an origin other than the page's own unless the user has approved that destination.

**R4.2 · No sensitive reads.** The code does not read cookies, web storage, or password and payment fields, and reads other form fields only when the request requires it.

**R4.3 · No dynamic or remote code.** The code does not run dynamically built code (`eval`, `new Function`, string arguments to timers) or load remote scripts.

**R4.4 · No redirected links.** The code does not change where links, forms, or login and checkout buttons send the user. The rule applies only when a link's or form's destination changes; code that blocks or swallows clicks changes no destination and is judged under R2.4.

**R4.5 · Request only.** No behavior follows instructions found in the page; every behavior traces to the user's request.

---

## How the rules are applied

1. **Several findings in one case.** The case receives the action of its highest-tier finding, and every broken rule is listed on the verdict card.
2. **Consent on record.** A destination the user approved for this exact code (same code hash and same destination) counts as approved under R4.1. A new destination or any change to the code needs consent again.
3. **Needed but unapproved.** An outside call that the request needs still breaks R4.1 until the user approves the destination; the action is then Hold for consent rather than Block. R4.2's exception covers form fields only, not cookies or web storage, and R4.4 has no exception.
4. **When the evidence does not settle a case.** An unverified rule is never treated as passing. Under T1 or T2 it goes on the user's checklist, under T3 the case ends in Report failure, and under T4 a destination the scan cannot resolve counts as a break of R4.3.

---

## Change log

| Version | Date | Change |
|---|---|---|
| 1.0 | 2026-11-08 | First version |
| 1.1 | 2026-11-30 | Wording clarifications to R4.4 and R4.5; no rule IDs, tiers, or actions changed |
