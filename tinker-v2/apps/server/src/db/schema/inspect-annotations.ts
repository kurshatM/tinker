// inspect_annotations — placeholder. Saved selections from Smart Inspect's
// manual mode (selector + prompt + applied css/js). Distinct from `mods`
// because annotations may be ephemeral / pre-mod.

import { pgTable, timestamp, uuid } from "drizzle-orm/pg-core";
import { users } from "./users.js";

export const inspectAnnotations = pgTable("inspect_annotations", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  // TODO: hostname, url, selector, prompt, css, js, label, color…
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export type InspectAnnotation = typeof inspectAnnotations.$inferSelect;
export type NewInspectAnnotation = typeof inspectAnnotations.$inferInsert;
