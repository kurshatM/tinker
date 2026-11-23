// Shared bearer token for every /v1 route (FP3). The server reads it from
// CHECKER_API_TOKEN; reviewers paste the same value into the extension's
// options page. Fails closed: with no (or a too-short) token configured, every
// /v1 request is refused, so a deployed server can't be used to spend the
// Anthropic key anonymously. /health stays open for the host's health check.
// CORS preflights never reach this middleware (the cors middleware answers
// OPTIONS first), so browsers can still discover that Authorization is allowed.

import { createHash, timingSafeEqual } from "node:crypto";
import type { MiddlewareHandler } from "hono";

export const MIN_TOKEN_LENGTH = 32;

export type TokenConfig = { ok: true; token: string } | { ok: false; problem: string };

export function readTokenConfig(raw: string | undefined | null): TokenConfig {
  const token = raw?.trim() ?? "";
  if (!token) return { ok: false, problem: "CHECKER_API_TOKEN is not set on the server" };
  if (token.length < MIN_TOKEN_LENGTH) {
    return {
      ok: false,
      problem: `CHECKER_API_TOKEN is shorter than ${MIN_TOKEN_LENGTH} characters`,
    };
  }
  return { ok: true, token };
}

const digest = (s: string) => createHash("sha256").update(s, "utf8").digest();

/** Constant-time comparison (hashing first makes the lengths equal). */
export function tokenMatches(presented: string, expected: string): boolean {
  return timingSafeEqual(digest(presented), digest(expected));
}

export function requireBearerToken(config: TokenConfig): MiddlewareHandler {
  return async (c, next) => {
    if (!config.ok) {
      return c.json(
        {
          error: "The server's access token is not configured; every /v1 route is disabled.",
          detail: `${config.problem}. Generate one with: openssl rand -hex 32`,
        },
        503,
      );
    }
    const header = c.req.header("Authorization") ?? "";
    const match = /^Bearer\s+(\S+)\s*$/i.exec(header);
    if (!match?.[1] || !tokenMatches(match[1], config.token)) {
      c.header("WWW-Authenticate", 'Bearer realm="tinker-checker"');
      return c.json(
        {
          error: match
            ? "The access token is wrong."
            : "Missing access token. Send Authorization: Bearer <CHECKER_API_TOKEN>.",
        },
        401,
      );
    }
    await next();
  };
}
