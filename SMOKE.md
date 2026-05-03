# Manual Smoke Test — v2

After the v1 → v2 migration (commits `629a708..2607c0b` plus the Layer-10 sanity gate), drive these scenarios manually before considering the cutover validated.

## Prerequisites

```bash
cd ~/tinker
pnpm install                                # workspaces + wxt + drizzle-kit
pnpm --filter @tinker/extension build       # Chrome MV3
pnpm --filter @tinker/extension build:firefox   # Firefox MV2
```

Build artifacts land in `apps/extension/.output/{chrome-mv3,firefox-mv2}/`.

## Loading the extension

**Chrome / Edge / Brave:**
1. `chrome://extensions/`
2. Enable **Developer mode**
3. Click **Load unpacked** → choose `apps/extension/.output/chrome-mv3/`

**Firefox:**
1. `about:debugging#/runtime/this-firefox`
2. Click **Load Temporary Add-on**
3. Choose `apps/extension/.output/firefox-mv2/manifest.json`

(For HMR development: `pnpm dev:extension` / `pnpm dev:extension:firefox`.)

## Scenarios

Drive these on Chrome MV3 first, then Firefox MV2. Mark each ✅ as you confirm.

1. **Setup frame** — open extension; setup screen shows; paste a real `sk-ant-…` key; click **Test** → "Connection successful." Click **Save** → main frame appears with the prompt input.
2. **Quick mode** — select **Quick**; type "make headings red"; press Enter; in-page tinkering toast appears; "Does this look right?" toast appears; click ✓ → mod persists; reload page → mod re-applies.
3. **Verified mode** — select **Verified**; type a prompt that should auto-correct (e.g. "make the title text purple but keep links blue"); confirm at least one verifier round-trip in DevTools console; ✓ → persists.
4. **Perfected mode** — select **Perfected**; type a prompt; confirm sharpening pass runs (look for "Sharpening N elements..." status); ✓ → persists with sharpened CSS appended.
5. **Retry-with-feedback** — in Verified mode, click ✗ → feedback form; type "make it bigger"; submit; loop runs again with combined prompt.
6. **Queue** — start a job; while running, type another prompt + Enter → "Added to queue" hint; second job runs after first finishes.
7. **Cancel** — start a job; click Cancel; mod removed, popup returns to default.
8. **Scope toggle** — Page ↔ Domain; mod list re-renders; domain badge appears/disappears; scroll-paper background changes.
9. **Mod list** — toggle a mod off → injected `<style>`/`<script>` removed from page; toggle on → re-injected.
10. **Persistence** — create a mod; close popup; reload tab; mod still applied. Restart browser; mod still applied.
11. **SPA test** — YouTube or Twitter — modify dynamic content, verify the MutationObserver pattern from the system prompt is honored.
12. **Error handling** — invalidate the API key; submit; "Invalid API key" surfaces; setup frame appears.
13. **Rate limit** — if you can trigger one, the 30s countdown retry button appears.

## Known limitations (intentional, deferred)

- **Smart Inspect** is now wired end-to-end with placeholders. The popup has a toggle, the overlay paints classified tints, hover repositions the magenta border, click captures a screenshot and opens the editor-panel placeholder. Vendor slots in `packages/vendor/{hover-morph,element-highlighter,editor-panel}/` remain placeholder; replace `createEditorPanel`, the morph animation, and the highlighter rendering with MIT code to upgrade visuals.
- **Backend (`apps/server`)** ships only `/health`. `BackendProxyClient` rejects with `BackendProxyClientNotConfiguredError` until `/v1/complete` lands. Direct mode (browser → api.anthropic.com) is the default.
- **Playwright E2E** scaffolded at `apps/extension/playwright.config.ts` but no tests authored yet.

## What to file as bugs

If any scenario above fails, capture:
- Browser + version
- DevTools console errors (Background, Content, Popup tabs)
- The injected `<style>` / `<script>` content (look for `[data-pageforge-id]`)
- The active job's `step` from `BackgroundActions.GetJobStatus` (popup polls this every 500ms)
