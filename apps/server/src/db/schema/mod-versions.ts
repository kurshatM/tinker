// mod_versions — placeholder. Append-only history of a mod's css/js/prompt
// over time. Enables undo and "revert to N versions ago" in the UI.

import { pgTable, timestamp, uuid } from "drizzle-orm/pg-core";
import { mods } from "./mods.js";

export const modVersions = pgTable("mod_versions", {
  id: uuid("id").primaryKey().defaultRandom(),
  modId: uuid("mod_id")
    .notNull()
    .references(() => mods.id, { onDelete: "cascade" }),
  // TODO: version (int), prompt, css, js, modelId, verificationNotes…
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export type ModVersion = typeof modVersions.$inferSelect;
export type NewModVersion = typeof modVersions.$inferInsert;
