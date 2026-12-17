# Orchestration and tier test results

Date: 2026-12-16

Command:

```text
corepack pnpm --filter @tinker/checker exec vitest run src/agents/supervisor.test.ts src/agents/adjudicator.test.ts src/pipeline.test.ts src/unsupported.test.ts
```

Result: 4 test files passed, 52 tests passed.

Typecheck: `corepack pnpm --filter @tinker/checker typecheck` passed.
