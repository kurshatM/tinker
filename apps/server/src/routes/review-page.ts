// The reviewer page at / (FP3): a static build of the review UI
// (apps/extension/review-web, `pnpm --filter @tinker/extension build:review-web`).
// Served from the same origin as /v1, so the page needs no server URL and no
// CORS. The page itself is public; every /v1 call it makes still needs the
// bearer token, which the reviewer types into the page.

import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { serveStatic } from "@hono/node-server/serve-static";
import { Hono } from "hono";

export const BUILD_HINT = "pnpm --filter @tinker/extension build:review-web";

/**
 * The page keeps the access token in localStorage, so lock down what can run
 * next to it: scripts only from this origin, API calls only to this origin,
 * no framing (Approve/Reject can't be clickjacked). Styles allow inline (Svelte
 * sets style attributes) and Google Fonts, which the page's typography uses.
 */
export const REVIEW_PAGE_CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com",
  "img-src 'self' data:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join("; ");

/**
 * Where the built page is: REVIEW_WEB_DIR (the Docker image sets it), else the
 * extension's build output in this checkout. null when it hasn't been built.
 */
export function findReviewWebDir(env: NodeJS.ProcessEnv = process.env): string | null {
  const configured = env.REVIEW_WEB_DIR?.trim();
  if (configured) return resolve(configured);
  const here = dirname(fileURLToPath(import.meta.url));
  // here is apps/server/src/routes under tsx, apps/server/dist when bundled.
  for (const up of [
    ["..", "..", ".."],
    ["..", ".."],
  ]) {
    const candidate = join(here, ...up, "extension", ".output", "review-web");
    if (existsSync(join(candidate, "index.html"))) return candidate;
  }
  return null;
}

export function hasReviewPage(dir: string | null): dir is string {
  return !!dir && existsSync(join(dir, "index.html"));
}

/** GET / and its assets. Mount last, after /health and /v1, so it never shadows them. */
export function reviewPage(dir: string | null): Hono {
  const page = new Hono();
  if (!hasReviewPage(dir)) {
    page.get("/", (c) =>
      c.text(`The reviewer page isn't built into this server. Build it with: ${BUILD_HINT}`, 404),
    );
    return page;
  }
  page.use("*", async (c, next) => {
    await next();
    if (!c.res.ok) return;
    c.header("X-Content-Type-Options", "nosniff");
    if (c.res.headers.get("Content-Type")?.startsWith("text/html")) {
      c.header("Content-Security-Policy", REVIEW_PAGE_CSP);
      c.header("Referrer-Policy", "no-referrer");
      c.header("Cache-Control", "no-cache");
    } else if (c.req.path.startsWith("/assets/")) {
      // Vite puts a content hash in every /assets/ file name.
      c.header("Cache-Control", "public, max-age=31536000, immutable");
    }
  });
  page.get("*", serveStatic({ root: dir }));
  return page;
}
