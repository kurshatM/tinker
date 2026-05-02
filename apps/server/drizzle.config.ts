// Drizzle Kit config — controls migration generation.

import { defineConfig } from "drizzle-kit";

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
