// Server entrypoint. Hono app + Node listener.
// Routes are intentionally minimal — only /health is wired today, per the
// brief ("Don't implement any routes — just a routes/ folder with a health.ts
// stub and an index.ts that wires Hono.").

import { serve } from "@hono/node-server";
import { Hono } from "hono";
import { health } from "./routes/health.js";

export function createApp(): Hono {
  const app = new Hono();
  app.route("/health", health);
  // TODO: app.route("/v1/complete", complete);   // BackendProxyClient target.
  // TODO: app.route("/v1/mods",     mods);       // RemoteModStore target.
  // TODO: app.route("/v1/auth",     auth);       // when IAuthProvider lands.
  // TODO: app.route("/v1/usage",    usage);      // api_usage analytics.
  return app;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const app = createApp();
  const port = Number(process.env.PORT ?? 3000);
  serve({ fetch: app.fetch, port }, ({ port: p }) => {
    console.log(`@tinker/server listening on http://localhost:${p}`);
  });
}
