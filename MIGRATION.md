# Migration — v1 → tinker-v2

The v1 codebase (top-level `background.js`, `content.js`, `src/`, `popup/`, `options/`, `icons/`, `manifest.json`, `build.js`) is **untouched** and will remain so until you cut over. This document is the order to fill in `tinker-v2/`.

If anything below conflicts with the brief or with `STACK.md`, the brief wins — flag the conflict before proceeding.

---

## 0. Prerequisites

Run once at the repo root before step 1:

```bash
cd tinker-v2
pnpm install                     # install workspace deps + wxt + drizzle-kit
pnpm typecheck                   # baseline: scaffolds should typecheck (some stubs throw at runtime)
docker compose -f apps/server/docker-compose.yml up -d   # local Postgres
```

---

## 1. What gets ported (mechanical, low-risk)

These are direct ports — old logic, new shape. Do them first; they unblock the harder rework.

| v1 source | → | v2 destination | Notes |
|---|---|---|---|
| `src/manifest.json` | → | `apps/extension/wxt.config.ts` | Already in place; verify name/version/icons match. |
| `icons/*` | → | `apps/extension/public/icons/` | Copy, don't symlink. See the icons README. |
| `src/shared/constants.js` `Actions` | → | `packages/core/src/messages/actions.ts` | Already split into Content/Background/Queue namespaces. |
| `src/shared/constants.js` `Models` | → | `packages/core/src/models/ids.ts` | **Bump** to Opus 4.7 / Sonnet 4.6 / Haiku 4.5 per `STACK.md §10 Q11`. |
| `src/shared/constants.js` `Steps` | → | `packages/core/src/jobs/steps.ts` | Verbatim. |
| `src/shared/storage.js` | → | `packages/core/src/mods/keys.ts` | Verbatim. |
| `src/shared/messages.js` | → | absorbed by `TypedMessageBus` | The `sendToTab` swallow-and-warn behavior moves into `TypedMessageBus.sendToTab`. |
| `src/background/prompts.js` | → | `packages/core/src/protocol/prompts/*.prompt.ts` | One file per prompt. Paste verbatim. |
| `src/background/extraction.js` | → | `packages/core/src/protocol/{generation,verification}.parser.ts` + `parser.ts` | Same regex; new types. |
| `src/background/api.js` | → | `packages/core/src/adapters/model/AnthropicDirectClient.ts` | Inject the `getApiKey` callback rather than reading storage globals. |
| `src/background/jobs.js` | → | `packages/core/src/adapters/jobs/InMemoryJobStore.ts` + `core/src/jobs/create-job.ts` | Factory split out so it's pure. |
| `src/background/queue.js` | → | `packages/core/src/adapters/jobs/InMemoryJobQueue.ts` | Verbatim. |
| `src/background/verification.js` | → | `packages/core/src/adapters/verifier/ClaudeVerifier.ts` | All deps now injected. |
| `src/background/sharpening.js` | → | `packages/core/src/adapters/verifier/ClaudeSharpener.ts` | XML-issue regex moves to `protocol/sharpening.parser.ts`. |
| `src/background/main.js` | → | `apps/extension/src/composition/background.ts` (wiring) + `apps/extension/src/background/feedback-loop.ts` (loop body) + `apps/extension/src/background/message-handlers.ts` (router) | The `runFeedbackLoop` body becomes `AiInspector.activate` + a `Mode` strategy. |
| `src/content/main.js` | → | `apps/extension/entrypoints/content.ts` + `apps/extension/src/composition/content.ts` + `apps/extension/src/content/message-handlers.ts` | The early `window.error` listener becomes a deps-injected `getCapturedErrors` to `DomDiagnostics`. |
| `src/content/inject.js` | → | `packages/core/src/adapters/injector/DomInjector.ts` | Verbatim. |
| `src/content/persist.js` | → | `packages/core/src/adapters/persistence/ReinjectOnLoad.ts` | Verbatim. |
| `src/content/snapshot.js` | → | `packages/workers/src/dom-analysis.worker.ts` `buildSnapshot()` | Move OFF the main thread. The wrapper around it lives in `IDomScanner`'s impl. |
| `src/content/diagnostics.js` | → | `packages/core/src/adapters/diagnostics/DomDiagnostics.ts` | Verbatim. |
| `src/content/toast.js` | → | `packages/ui/src/components/{ConfirmToast,FixingSpinner,ScrollContainer,ScrollRod,ScrollPaper}.svelte` | Convert imperative DOM to Svelte components. CSS string moves into per-component `<style>` blocks. |
| `src/popup/popup.html` + `popup.css` | → | `apps/extension/entrypoints/popup/{index.html,App.svelte}` + `packages/ui/src/tokens/tokens.css` | Tokens already extracted. |
| `src/popup/popup.js` | → | `apps/extension/entrypoints/popup/App.svelte` + `apps/extension/src/popup/stores/*.store.ts` | Reactive stores replace the imperative state machine. |
| `src/popup/animated-line.js` | → | `packages/ui/src/components/AnimatedLine.svelte` | Same translate+width animation. |
| `src/options/{options.html,options.js}` | → | `apps/extension/entrypoints/options/{index.html,App.svelte}` | Same fields. |
| `src/shared/polyfill.js` | → | _delete_ | wxt + `webextension-polyfill` typings replace it. |
| `build.js` | → | _delete_ | wxt's pipeline supersedes it. |

---

## 2. What gets dropped

- **`src/shared/polyfill.js`** — wxt's tooling and `Mv2/Mv3BrowserAdapter` cover the `browser` vs `chrome` split.
- **`build.js`** — replaced by wxt.
- **JSON-encoded API protocol assumptions in callers** — the v1 code never used JSON for codegen, but several comments imply it may have been considered. Strip those if you encounter them.
- **`Models.SONNET = "claude-sonnet-4-20250514"`** and **`Models.OPUS = "claude-opus-4-6"`** — replaced by Opus 4.7 / Sonnet 4.6 / Haiku 4.5 in `core/models/ids.ts` (revert by editing those constants if you want the v1 IDs back).
- **`Actions.GENERATE`** legacy handler in `background/main.js` — the modern flow goes through `START_JOB` exclusively. Keep `Actions.Generate` in the action surface for one release if you want a smooth client transition; otherwise drop both action and handler.
- **The flat `background.js` / `content.js` at the repo root** — these are bundler outputs from `build.js`. Once v2 ships, delete them along with `dist/` and `node_modules/` at the repo root.

---

## 3. What stays parked for a later milestone

- **Smart Inspect** — feature is fully scaffolded (`SmartInspector`, `IElementClassifier`, `IHighlighter`, `IHoverMorph`, `IEditorPanel`, `IElementScreenshotter`, vendor slots). No behavior; fill once the AI flow is fully ported and stable.
- **Backend proxy mode** — `BackendProxyClient` exists but `apps/server` only wires `/health`. Wire `/v1/complete` and a token boundary before flipping `wireBackground({ modelTransport: "proxy" })`.
- **Marketplace** — `shared_mods` table exists with id+timestamps only. Wait until owned-mod sync (`mods` + `mod_versions`) is shipped.
- **Auth** — `IAuthProvider` is a placeholder; pick a provider before adding routes.

---

## 4. Recommended migration order

Each step ends with a green typecheck and (where relevant) a working extension. Don't start step N+1 until step N is green.

### Step 1 — Boot the new build (no behavior yet)

1. `pnpm install` at `tinker-v2/`.
2. Copy icons from `../icons/` into `apps/extension/public/icons/`.
3. `pnpm dev:extension` — wxt should boot Chrome with the placeholder popup. Confirm the manifest is generated and the empty content script loads on `https://example.com`.
4. `pnpm dev:extension:firefox` — confirm the same with web-ext.

This proves the toolchain end-to-end without any logic ported.

### Step 2 — Port the protocol module

1. Paste the four prompt strings from `src/background/prompts.js` into the four `*.prompt.ts` files.
2. Implement `extractTag` / `extractAllTags` / `extractTagAttributes` in `protocol/parser.ts` (mirror v1 regex behavior).
3. Implement `parseGeneration`, `parseVerification`, `parseSharpening`.
4. Add Vitest tests against fixtures captured from real Claude responses (XML tag soup is the load-bearing part of v1 — don't ship without coverage).

### Step 3 — Port pure data modules

`core/jobs/create-job.ts`, `core/mods/keys.ts`, `core/models/ids.ts` (with the upgraded model IDs). Trivial.

### Step 4 — Implement IBrowserAdapter

Both `Mv2BrowserAdapter` and `Mv3BrowserAdapter`. Keep behavior identical to v1's `polyfill.js` + raw `browser.*` calls. Add a tiny test that confirms `manifestVersion` is wired correctly.

### Step 5 — Implement TypedMessageBus

Once the bus exists, every other adapter has a path to talk across contexts. Register one trivial handler (`BackgroundActions.TestApiKey`) end-to-end and confirm the popup can call it.

### Step 6 — Port the storage adapters

`LocalStorageModStore`, `InMemoryJobStore`, `InMemoryJobQueue`, `ReinjectOnLoad`. `pnpm test` should now pass for the core package.

### Step 7 — Port the model client + router

`AnthropicDirectClient` + `AutoModelRouter`. Hook into the popup's "Test API key" button via `BackgroundActions.TestApiKey` for an end-to-end smoke test.

### Step 8 — Port the injector + diagnostics + screenshotter

`DomInjector`, `DomDiagnostics`, `TabsCaptureScreenshotter`. Wire `ContentActions.Inject` end-to-end.

### Step 9 — Port the verifier + sharpener

`ClaudeVerifier`, `ClaudeSharpener`. Now Verified and Perfected modes can run in v2.

### Step 10 — Port AiInspector + Mode strategies

`AiInspector` activates → router picks model → client.complete → resolveMode → strategy runs. The popup's `StartJob` flow now works fully in v2.

### Step 11 — Port the popup UI

`ScrollContainer` / `ScrollRod` / `ScrollPaper` / `ForgeHammer` / `AnimatedLine` / `PromptInput` / `ProgressBar` from v1 CSS into Svelte. Wire `App.svelte` to the three popup stores. Visual diff against v1 — pixel parity is the goal.

### Step 12 — Port the in-page toast UI

`ConfirmToast.svelte` + `FixingSpinner.svelte` mounted into `createOverlayHost()`'s shadow root.

### Step 13 — Move snapshot to a worker

Port `getDomSnapshot` from `src/content/snapshot.js` into `dom-analysis.worker.ts buildSnapshot()`. Replace the main-thread call with `wrapWorker` + `comlink`.

### Step 14 — Smoke-test full feature parity

Run the v1 acceptance scenarios: prompt → generate → confirm; queue; retry-with-feedback; cancel; mod toggle/delete/clear; persistence across reload; SPA modification (Twitter/YouTube). Anything that worked in v1 must work in v2 before moving on.

### Step 15 — Smart Inspect (NEW feature)

Vendor the three slots (`hover-morph`, `element-highlighter`, `editor-panel`) — paste upstream MIT code into each `impl.ts`, copy the LICENSE, update `LICENSES.md`. The `ElementClassifier`, hover-morph placeholder, highlighter placeholder, `ElementScreenshotter`, editor-panel placeholder, and the popup toggle are all wired in this layer; vendor work upgrades visuals only. The full feature reference lives at `packages/inspectors/src/smart/SMART_INSPECT.md`.

### Step 16 — Cut over

1. Confirm v2 passes everything in v1's manual test plan.
2. Update the top-level repo README to point at `tinker-v2/`.
3. Move the v1 sources into a `legacy/` directory or delete after one release for safety.
4. Move `apps/extension/` build outputs into the repo root if you want existing CI/store-listing flows to keep working without changes.

### Step 17 — Backend (optional, separate timeline)

`pnpm dev:server` boots Hono. Add `/v1/complete` (proxy to Anthropic with server-side prompt caching), wire `BackendProxyClient`, then add `/v1/auth` + `IAuthProvider`. Mods sync (`/v1/mods` + `RemoteModStore`) and the marketplace come after that.

---

## 5. Sanity gates

After every step, the following must pass:

```bash
pnpm typecheck                 # all packages
pnpm test                      # vitest, where tests exist
pnpm lint                      # biome
pnpm dev:extension             # popup loads, content script attaches
```

If any gate goes red, stop and fix before continuing.

---

## 6. Things to not do

- **Don't symlink v1 files into v2.** Copy. The two trees should be independently buildable.
- **Don't widen a `core/ports/I*` interface to fit a vendored API.** Adapt the vendored API to the port instead.
- **Don't reach for `chrome.*` or `browser.*` outside of `Mv2BrowserAdapter` / `Mv3BrowserAdapter`.** That's the LSP seam.
- **Don't merge a vendor slot without filling its `LICENSE` and ticking its row in `packages/vendor/LICENSES.md`.**
- **Don't delete the v1 tree** until the cut-over (step 16) succeeds in the wild for at least one release.
