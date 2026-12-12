// Server entrypoint. Hono app + Node listener.
// Routes: /health (open), the Tinker Checker routes under /v1 (FP3 + FP4 review), which
// all require Authorization: Bearer <CHECKER_API_TOKEN>, and the reviewer page
// at / (static, open; it asks the reviewer for the token).

import { existsSync } from "node:fs";
import { serve } from "@hono/node-server";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { type TokenConfig, readTokenConfig, requireBearerToken } from "./checker/auth.js";
import { buildReviewServices } from "./review/services.js";
import type { CheckerRouteDeps } from "./routes/checker.js";
import { checkerRoutes } from "./routes/checker.js";
import { health } from "./routes/health.js";
import { BUILD_HINT, findReviewWebDir, hasReviewPage, reviewPage } from "./routes/review-page.js";
import { type ReviewRouteDeps, reviewRoutes } from "./routes/review.js";

export interface AppDeps {
  /** Called with the reviewer services once they're built (tests use it to await runs). */
  onReviewServices?: (services: ReviewRouteDeps) => void;
  /** Checker wiring; defaults to env-based production wiring. */
  checker?: CheckerRouteDeps;
  /** Extra allowed CORS origins (exact match). Extension origins are always allowed. */
  corsOrigins?: string[];
  /** Shared bearer token for /v1; defaults to CHECKER_API_TOKEN. */
  apiToken?: string | null;
  /** Built reviewer page served at /; defaults to findReviewWebDir(). null serves none. */
  reviewWebDir?: string | null;
}

const EXTENSION_ORIGIN = /^(chrome-extension|moz-extension|safari-web-extension):\/\/[a-z0-9-]+$/i;

export async function createApp(deps: AppDeps = {}): Promise<Hono> {
  const app = new Hono();
  const extraOrigins =
    deps.corsOrigins ??
    (process.env.CORS_ORIGINS ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
  app.use(
    "*",
    cors({
      origin: (origin) =>
        EXTENSION_ORIGIN.test(origin) || extraOrigins.includes(origin) ? origin : null,
      allowMethods: ["GET", "POST", "OPTIONS"],
      allowHeaders: ["Content-Type", "Authorization"],
      maxAge: 600,
    }),
  );
  app.route("/health", health);
  const token: TokenConfig = readTokenConfig(
    deps.apiToken !== undefined ? deps.apiToken : process.env.CHECKER_API_TOKEN,
  );
  app.use("/v1/*", requireBearerToken(token));
  const checker = deps.checker ?? (await import("./checker/wiring.js")).defaultCheckerDeps();
  // Boot recovery: runs live in this process, so any run or approved action
  // left in flight by the previous process can't finish. Mark them, never re-run.
  try {
    const r = await checker.store.recoverInterrupted();
    if (r.failedJobs || r.interruptedExecutions) {
      console.warn(
        `[review] restart recovery: ${r.failedJobs} run(s) marked failed, ${r.interruptedExecutions} approved action(s) marked interrupted`,
      );
    }
  } catch (err) {
    console.warn(`[review] restart recovery skipped: ${(err as Error).message}`);
  }
  const review = buildReviewServices(checker);
  deps.onReviewServices?.(review);
  app.route("/v1", checkerRoutes(checker));
  app.route("/v1", reviewRoutes(review));
  // Last, so the static page never shadows /health or /v1.
  app.route(
    "/",
    reviewPage(deps.reviewWebDir !== undefined ? deps.reviewWebDir : findReviewWebDir()),
  );
  app.onError((err, c) => {
    console.error(err);
    return c.json({ error: "Internal server error", detail: err.message }, 500);
  });
  // TODO: app.route("/v1/complete", complete);   // BackendProxyClient target.
  // TODO: app.route("/v1/mods",     mods);       // RemoteModStore target.
  // TODO: app.route("/v1/auth",     auth);       // when IAuthProvider lands.
  // TODO: app.route("/v1/usage",    usage);      // api_usage analytics.
  return app;
}

export async function startServer(): Promise<void> {
  if (existsSync(".env") && typeof process.loadEnvFile === "function") process.loadEnvFile(".env");
  if (process.env.RUN_MIGRATIONS === "true") {
    const { runMigrations } = await import("./db/migrate.js");
    await runMigrations();
  }
  const token = readTokenConfig(process.env.CHECKER_API_TOKEN);
  if (!token.ok) {
    console.warn(`[checker] ${token.problem}: every /v1 route will answer 503 until it is set.`);
  }
  const reviewWebDir = findReviewWebDir();
  const servesPage = hasReviewPage(reviewWebDir);
  if (!servesPage) {
    console.warn(
      `[review] The reviewer page isn't built, so / answers 404. Build it with: ${BUILD_HINT}`,
    );
  }
  const app = await createApp({ reviewWebDir });
  const port = Number(process.env.PORT ?? 3000);
  serve({ fetch: app.fetch, port, hostname: process.env.HOST ?? "0.0.0.0" }, ({ port: p }) => {
    console.log(
      `@tinker/server listening on http://localhost:${p}${servesPage ? " (reviewer page at /)" : ""}`,
    );
  });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  startServer().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
