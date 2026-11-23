// CLI entry for the app migrator: `pnpm --filter @tinker/server db:migrate:app`.
// Kept separate from migrate.ts so bundling the server (one shared
// import.meta.url) never runs it as a side effect.

import { existsSync } from "node:fs";
import { runMigrations } from "./migrate.js";

if (existsSync(".env") && typeof process.loadEnvFile === "function") process.loadEnvFile(".env");
runMigrations()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
