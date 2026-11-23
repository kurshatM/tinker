// Drizzle Kit config — controls migration generation.

import { existsSync } from "node:fs";
import { defineConfig } from "drizzle-kit";

// Pick up DATABASE_URL from apps/server/.env when present.
if (existsSync(".env") && typeof process.loadEnvFile === "function") process.loadEnvFile(".env");

export default defineConfig({
  dialect: "postgresql",
  schema: "./src/db/schema/index.ts",
  out: "./src/db/migrations",
  dbCredentials: {
    url: process.env.DATABASE_URL ?? "postgres://tinker:tinker@localhost:5432/tinker",
  },
  verbose: true,
  strict: true,
});
