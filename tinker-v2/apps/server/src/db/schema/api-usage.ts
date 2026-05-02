// api_usage — placeholder. Per-call accounting written by BackendProxyClient
// requests. Per STACK.md §10 Q7 default, only proxy-mode calls are logged.

import { pgTable, timestamp, uuid } from "drizzle-orm/pg-core";
import { users } from "./users.js";

export const apiUsage = pgTable("api_usage", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  // TODO: modelId, inputTokens, outputTokens, latencyMs, kind ("generation" |
  //       "verification" | "sharpening" | "classifier"), success, errorCode…
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export type ApiUsage = typeof apiUsage.$inferSelect;
export type NewApiUsage = typeof apiUsage.$inferInsert;
