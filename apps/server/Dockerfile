# Tinker Checker server (apps/server) — production image.
#
# Build from the REPO ROOT (pnpm workspace + fp2/ data):
#   docker build -f apps/server/Dockerfile -t tinker-checker-server .
# Run:
#   docker run -p 3000:3000 -e DATABASE_URL=postgres://… -e ANTHROPIC_API_KEY=… tinker-checker-server
#
# The server is bundled into one file with esbuild, so the runtime image needs
# no node_modules. Migrations are applied on boot (RUN_MIGRATIONS=true). The
# reviewer page (apps/extension/review-web) is built here too and served at /.

# ── build ──────────────────────────────────────────────────────────────────
FROM node:22-alpine AS build
WORKDIR /repo
RUN corepack enable && corepack prepare pnpm@9.12.0 --activate

# Lockfile first for layer caching; then the workspace sources.
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json tsconfig.base.json ./
RUN pnpm fetch
COPY . .
RUN pnpm install --offline --frozen-lockfile --filter "@tinker/server..." --filter "@tinker/extension..." \
 && pnpm --filter @tinker/server build \
 && pnpm --filter @tinker/extension build:review-web

# ── runtime ────────────────────────────────────────────────────────────────
FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production \
    PORT=3000 \
    HOST=0.0.0.0 \
    FP2_DIR=/app/fp2 \
    MIGRATIONS_DIR=/app/migrations \
    REVIEW_WEB_DIR=/app/review-web \
    RUN_MIGRATIONS=true

COPY --from=build /repo/apps/server/dist/server.mjs ./server.mjs
COPY --from=build /repo/apps/server/src/db/migrations ./migrations
COPY --from=build /repo/fp2/policy.md /repo/fp2/corpus.jsonl ./fp2/
COPY --from=build /repo/apps/extension/.output/review-web ./review-web

USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s \
  CMD wget -qO- "http://127.0.0.1:${PORT}/health" >/dev/null || exit 1
CMD ["node", "server.mjs"]
