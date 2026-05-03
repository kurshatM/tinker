# Tinker v2 — Proposed Stack

> **Status:** awaiting approval.
> **Hard rule from the brief:** stop here. Do **not** generate the full tree until the user approves this file (or asks for revisions).

This document proposes a final tooling stack for the Tinker v2 refactor and lists every design call I would otherwise have to make silently. Each pick is one line of reasoning. Open questions are listed at the bottom — please answer (or wave through) before I generate the directory tree.

---

## 1. Language and module system

| Concern | Pick | One-line justification |
|---|---|---|
| Language | **TypeScript (strict)** | Per the brief; the message-passing surface (popup ↔ background ↔ content ↔ worker ↔ server) is exactly where structural typing prevents the most regressions. |
| Module style | **ESM everywhere** | wxt + modern Node + Vite all assume ESM; CJS only appears in vendored snippets if forced. |
| Lint / format | **Biome** (single binary, ~10× faster than ESLint+Prettier, native TS support) | One config file, no plugin matrix to maintain across packages. Open question if you prefer ESLint+Prettier — list below. |
| Node version | **Node 20 LTS** | Required by wxt 0.20+, Drizzle, and Hono dev tooling; matches Vercel/Fly defaults. |
| Package manager | **pnpm 9** | Workspace protocol (`workspace:*`) is the cleanest way to wire `apps/extension` ↔ `packages/core` ↔ `packages/ui`. |

---

## 2. Browser extension toolchain

| Concern | Pick | One-line justification |
|---|---|---|
| Build & manifest | **wxt** | Single source builds Firefox MV2 + Chrome MV3, has first-class entry-point conventions (`entrypoints/background.ts`, `entrypoints/content.ts`, etc.), HMR, and a `defineBackground`/`defineContentScript` API that already abstracts the MV2/MV3 split. Directly enables the planned Chrome support. |
| Browser API shim | **`webextension-polyfill` typings** through a thin internal `IBrowserAdapter` | Liskov requirement from the brief — concrete `Mv2BrowserAdapter` / `Mv3BrowserAdapter` implementations sit behind the interface. |
| Content-script overlay UI | **Svelte 5 (runes)** | Small runtime (~5kb gz) is non-negotiable when injecting into every page; fine-grained reactivity is well-suited to per-element overlay bindings (the green/purple tints + magenta hover-morph border in Smart Inspect). Shadow DOM + Svelte plays cleanly. |
| Popup UI | **Svelte 5** (same as overlay) | One framework = shared `packages/ui` design tokens + components + mental model. The popup is small enough that React's ecosystem advantage doesn't pay for itself here. (Justification expanded in §6.) |
| Options page | **Svelte 5** (reuses popup components) | No reason to introduce a second framework for a 60-line options page. |
| Styling | **Vanilla CSS + CSS custom properties** in a `packages/ui` tokens module | The current project is already vanilla CSS with the film-strip aesthetic; preserving it is explicitly in the brief. No Tailwind — would fight the typographic / serif aesthetic and bloat content-script bundle. |
| Workers | **Comlink** over `new Worker(..., { type: 'module' })` | Brief asks for comlink-style RPC; Comlink is the canonical implementation, ~1kb, MV2/MV3-safe. |

---

## 3. Backend

| Concern | Pick | One-line justification |
|---|---|---|
| Runtime | **Node 20 + TypeScript** | Lowest-friction match for the rest of the monorepo; trivially portable to Bun later. |
| HTTP framework | **Hono** | Tiny, type-safe routes (`c.json<T>()`), middleware tree is plain functions, runs on Node / Bun / Vercel / Cloudflare Workers without rewrites — keeps deployment options open. |
| ORM | **Drizzle** | Brief specifies it. SQL-first, generates honest migrations, no runtime overhead, types flow into Hono handlers. |
| Database | **Postgres 16** | Brief specifies it. |
| Validation | **Zod** | One schema, three uses: HTTP body validation, Drizzle insert types, and shared client/server types via `packages/core/protocol`. |
| Auth (placeholder) | **Stub only** — `IAuthProvider` interface, no impl | Brief says scaffold tables but no routes; auth provider choice is an open question (see below). |

---

## 4. Monorepo layout (high-level — full tree comes after approval)

```
tinker-v2/
├─ apps/
│  ├─ extension/          # wxt project, MV2+MV3
│  └─ server/             # Hono + Drizzle + Postgres
├─ packages/
│  ├─ core/               # Pure TS: protocol types, parsers, IModelClient/IModelRouter, IModStore, etc.
│  ├─ ui/                 # Svelte components, design tokens (vermillion #D44B2C, paper #FAF8F5, Newsreader, sprocket-rod, scroll-unroll, forge hammer)
│  ├─ inspectors/         # AiInspector + SmartInspector implementations of `Inspector`
│  ├─ vendor/             # MIT vendor slots (hover-morph, element-highlighter, editor-panel, …) + LICENSES.md registry
│  └─ workers/            # dom-analysis.worker.ts, screenshot-postprocess.worker.ts, comlink RPC types
├─ ARCHITECTURE.md
├─ MIGRATION.md
├─ STACK.md               (this file)
├─ pnpm-workspace.yaml
├─ tsconfig.base.json
├─ biome.json
└─ package.json
```

Feature folders, not type folders. Every package has its own `package.json` + `tsconfig.json` and is independently buildable/testable.

---

## 5. Testing

| Layer | Pick | One-line justification |
|---|---|---|
| Unit / integration | **Vitest** | Fast, Vite-native, share config with wxt and the server. |
| Component (Svelte) | **Vitest + @testing-library/svelte** | Standard pairing; runs in the same Vitest process. |
| Extension E2E | **Playwright** with the `chromium --load-extension` and Firefox web-ext launcher | Brief specifies it. The same Playwright project drives both browsers. |
| Server E2E | **Vitest + Hono's `app.request()`** + a Postgres test container (`@testcontainers/postgresql`) | Hits real Postgres in CI, no SQLite-mock divergence. |
| Type-level | **`tsc --noEmit`** + **`@arethetypeswrong/cli`** for published packages | Catches `exports` map breakage before publishing `packages/core`. |

---

## 6. Why Svelte for the popup (justification, since the brief asked for one)

- **Bundle size** matters on the popup too — every `browser_action` open re-evaluates it. React + ReactDOM is ~45kb gz; Svelte 5 is ~5kb. On a 380px popup, that's measurable cold-start latency.
- **One framework across the monorepo** lets `packages/ui` host the film-strip, scroll-unroll, sprocket rods, and forge-hammer animations once, used by popup, options, and the in-page overlay (toast, confirm scroll, prompt popup). With React for popup and Svelte for content, those components would have to be authored twice.
- **Animations** in the existing popup (`animated-line.js`, scroll unfurl, indeterminate progress, mode/scope underline morph) map cleanly to Svelte's `transition:` + `tweened` stores. The smart-inspect hover-morph border is the same pattern at a larger scale.
- **The cost of choosing Svelte:** smaller library ecosystem than React. For Tinker, the popup needs ~6 components, no third-party UI library, and the only "library" we'd reach for is something like Floating UI (framework-agnostic). So the cost is near zero here.

If you'd rather have React in the popup for hiring/onboarding reasons, say so and I'll swap — but the smart-inspect overlay should still be Svelte for the bundle-size reason.

---

## 7. Vendor-slot strategy (per the brief)

`packages/vendor/<slot>/` for each MIT-licensed import. Each slot ships:

1. `package.json` (private, `workspace:*`) so consumers depend on it by name.
2. `index.ts` — re-exports from `./impl.ts`, the file you'll paste vendored code into.
3. `interface.ts` — the contract the vendor code must satisfy. Compile error if the impl drifts.
4. `README.md` — one-paragraph contract description, expected API surface, and an "**Add license attribution before merging**" checklist that links to `packages/vendor/LICENSES.md`.
5. `LICENSE` — placeholder file the user fills with the upstream MIT text.

`packages/vendor/LICENSES.md` is a registry (`| slot | upstream repo | commit | SPDX | attribution-status |`) that I'll seed with the three known slots and leave room for more.

---

## 8. Things explicitly preserved (from the brief)

- Visual identity: vermillion `#D44B2C`, paper `#FAF8F5`, Newsreader serif, sprocket-rod sides, scroll-unroll animation, forge-hammer loading. → `packages/ui/tokens/` + `packages/ui/components/`.
- XML-tagged Claude protocol (`<CSS>`, `<JS>`, `<STATUS>`, `<NOTES>`, `<REASONING>`, `<ISSUES>`/`<ISSUE>`, `<FIX>`, `<REASON>`). → `packages/core/protocol/{types,parser,prompts}.ts`. Parser stubs only — actual parser logic comes later.
- Three-mode system (Quick / Verified / Perfected). → strategy pattern under `packages/inspectors/ai/modes/`.
- Auto model classifier (Smart=Opus / Fast=Sonnet) → `IModelRouter` interface + `AutoModelRouter` stub in `packages/core/`.
- Icon assets (anvil silhouette, hammer frames, logo) → `apps/extension/public/icons/` (copied, not symlinked, so the old project keeps its copy intact).

---

## 9. Things I will scaffold per the SOLID brief (interface seams)

These are the seams that will exist as `interface I…` files with stub implementations. They're listed here so you can veto or rename before I generate the tree.

- `IBrowserAdapter` — wraps `browser.runtime`, `browser.storage`, `browser.tabs`, `browser.tabs.captureVisibleTab`, MV2/MV3 differences.
- `IModStore` — `get/list/save/remove` of mods; concrete impls: `LocalStorageModStore` (now), `RemoteModStore` (later, talks to `apps/server`).
- `IModelClient` — `complete(system, content, opts)`; concrete: `AnthropicDirectClient`, future `BackendProxyClient`.
- `IModelRouter` — `pickModel(prompt, override) → ModelId`; concrete: `AutoModelRouter`, `ForcedModelRouter`.
- `IScreenshotter` — `captureVisible() → DataURL` + `crop(rect, dataUrl) → DataURL`.
- `IDomScanner` — produces the snapshot used today by `getDomSnapshot()`; runs in worker.
- `IElementClassifier` — Smart Inspect's symbol-vs-text-vs-nested classifier.
- `IHighlighter` — paints the green/purple overlay with nesting shades.
- `IHoverMorph` — drives the magenta border morph between hovered elements (vendored).
- `IEditorPanel` — side editor panel with screenshot canvas, paint tools, and screenshot-to-code translation (vendored).
- `IElementScreenshotter` — element-level screenshot capture for the editor panel.
- `IInspector` — common surface implemented by both `AiInspector` and `SmartInspector` so they're swappable.
- `IInjector` — the existing `injectMod` / `removeMod` pair, made testable.
- `IPersistence` — the existing on-page-load mod loader, made injector-agnostic.
- `IDiagnostics` — the existing `gatherDiagnostics` payload.
- `IJobStore` / `IJobQueue` / `IKeepalive` — the existing `jobs.js` / `queue.js` / keepalive split, with explicit interfaces.
- `IVerifier` / `ISharpener` — strategy interfaces invoked by the Verified / Perfected modes.
- `IMessageBus` — typed wrapper around `runtime.sendMessage` / `tabs.sendMessage` / `runtime.onMessage`. Makes the message-router in `background/main.js` a discriminated-union switch instead of stringly-typed.

A composition root (`apps/extension/src/composition/{background,content,popup}.ts`) wires concrete impls. No module reaches for globals.

---

## 10. Open questions (please answer before I generate the tree)

> If you don't care about a given question, write **"your call"** and I'll pick the documented default.

1. **Lint/format**: Biome (my pick) or ESLint + Prettier?
2. **Postgres dev environment**: Docker Compose (`apps/server/docker-compose.yml`), Neon/Supabase serverless, or "I'll wire it later"?
3. **Auth direction**: scaffold an `IAuthProvider` interface only, or pick one now (Clerk, Auth.js, lucia, plain JWT) so the placeholder routes can be shaped accordingly?
4. **API key boundary**: today the Anthropic API key lives in `browser.storage.local` and the extension calls `api.anthropic.com` directly via the dangerous-direct-browser-access header. v2 options:
   (a) keep the current model — `AnthropicDirectClient` is the only impl;
   (b) keep direct as default, but scaffold a `BackendProxyClient` that routes through `apps/server` for users who don't bring their own key;
   (c) cut direct and proxy everything through `apps/server`.
   Default if you wave through: **(b)**.
5. **Smart Inspect classification work location**: always in `dom-analysis.worker.ts`, or on the main thread for small pages (< N elements) and worker above the threshold? Default: **always worker** for predictability.
6. **Shadow DOM mode** for the in-page overlay: `closed` (current popup toast uses closed) or `open` (better for E2E test introspection)? Default: **closed for prod, open under `import.meta.env.DEV`**.
7. **Telemetry / `api_usage` table**: write directly from the extension to the backend, or only when the proxy client is in use? Default: **only via proxy**.
8. **Extension store IDs / signing**: out of scope for v2 scaffolding — confirm.
9. **Naming**: keep `Tinker` as the public name across `package.json`, manifest, and UI strings. Confirm.
10. **Old code retention**: leave everything outside `tinker-v2/` untouched. Confirm — the brief is explicit but I want to double-check nothing ports across as a symlink.
11. **Anthropic model IDs to bake into types**: today the constants are `claude-opus-4-6` and `claude-sonnet-4-20250514`. The current Anthropic lineup includes `claude-opus-4-7` (this assistant's model) and `claude-haiku-4-5-20251001`. Should `packages/core/models.ts` enumerate Opus 4.7 + Sonnet 4.6 + Haiku 4.5 as the default identifiers, or stay on the current 4.6 / 2024-Sonnet pair until you say otherwise? Default: **upgrade to Opus 4.7 / Sonnet 4.6 / Haiku 4.5 in the types, with constants commented so you can revert in one place**.

---

## 11. Out of scope (for this scaffolding pass)

- Any feature logic. Every body is `// TODO:` per the brief.
- `apps/server` HTTP routes beyond `health.ts`.
- CI / GitHub Actions config.
- Deployment / Dockerfiles for the server.
- Telemetry collection.
- Internationalization (assumed English-only for now — flag if wrong).

---

**Next step:** approve this file (or comment with edits / answers to §10), and I will generate the full tree per §4 and §9, then write `ARCHITECTURE.md` and `MIGRATION.md`.
