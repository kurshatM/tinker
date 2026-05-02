// shared_mods — placeholder for the future marketplace. References both the
// originating mod and the user who published it.

import { pgTable, timestamp, uuid } from "drizzle-orm/pg-core";
import { mods } from "./mods.js";
import { users } from "./users.js";

export const sharedMods = pgTable("shared_mods", {
  id: uuid("id").primaryKey().defaultRandom(),
  modId: uuid("mod_id")
    .notNull()
    .references(() => mods.id, { onDelete: "cascade" }),
  publishedBy: uuid("published_by")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  // TODO: title, description, tags, downloadCount, isFeatured, slug, …
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export type SharedMod = typeof sharedMods.$inferSelect;
export type NewSharedMod = typeof sharedMods.$inferInsert;
