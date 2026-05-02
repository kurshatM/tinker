# Tinker v2

Scaffold for the Tinker browser-extension refactor. Lives alongside (not on top of) the v1 extension at the project root — see `../background.js`, `../content.js`, `../src/`, etc. The old code is untouched until migration.

See:

- `STACK.md` — final tooling picks and rationale.
- `ARCHITECTURE.md` — directory map, message-passing diagram, and the full list of interface seams.
- `MIGRATION.md` — what gets ported, what gets dropped, and the order to migrate in.

## Quick start (after `pnpm install`)

```bash
pnpm dev:extension              # Chrome MV3 dev with HMR
pnpm dev:extension:firefox      # Firefox MV2 dev with HMR
pnpm dev:server                 # Hono server on :3000
pnpm test                       # Vitest across the monorepo
pnpm typecheck
pnpm lint
```

> **No feature logic exists yet.** Every function body in this scaffold is `// TODO:`. Filling in logic is the job of subsequent prompts.
