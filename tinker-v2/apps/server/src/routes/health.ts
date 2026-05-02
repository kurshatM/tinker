// /health — minimal liveness probe. Returns 200 always; future enhancement
// could ping the DB (`SELECT 1`) and return 503 on failure.

import { Hono } from "hono";

export const health = new Hono();

health.get("/", (c) => c.json({ ok: true, service: "@tinker/server" }));
