// mods — placeholder. Owned-by-user record corresponding to the
// `ModRecord` shape in @tinker/core/mods/types. Future columns will mirror
// that interface (prompt, css, js, scope, hostname/url, enabled, …).

import { pgTable, timestamp, uuid } from "drizzle-orm/pg-core";
import { users } from "./users.js";

export const mods = pgTable("mods", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  // TODO: prompt, css, js, scope ("page" | "domain"), hostname, url,
  //       enabled, screenshotUrl, verificationNotes, attempts, modelId, …
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export type Mod = typeof mods.$inferSelect;
export type NewMod = typeof mods.$inferInsert;
