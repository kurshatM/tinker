// FP4 precedent and write-tool tables.
//   precedents          every decision: one row per evaluation (source
//                       "checker"), one per reviewer decision ("reviewer"),
//                       plus the team's starting set ("seed"). Rules, outcome,
//                       reason, the rules it considered (the search filter), a
//                       short case description, and its embedding (pgvector).
//   tinker_sim_actions  the simulated Tinker system the write tools change:
//                       saved modifications (browser.storage.local), generator
//                       requests, consent prompts, blocks, failure reports,
//                       closed cases.

import type { ActionType, TierId, VerdictKind } from "@tinker/checker/api";
import { sql } from "drizzle-orm";
import {
  index,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  vector,
} from "drizzle-orm/pg-core";
import { caseEvaluations } from "./case-evaluations";
import { reviewDecisions } from "./review";

/** Dimensions of every stored embedding (GeminiEmbedder's default). */
export const EMBEDDING_DIMENSIONS = 768;

export const precedentSource = pgEnum("precedent_source", ["checker", "reviewer", "seed"]);

export const precedents = pgTable(
  "precedents",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    source: precedentSource("source").notNull(),
    caseId: text("case_id").notNull(),
    evaluationId: uuid("evaluation_id").references(() => caseEvaluations.id),
    decisionId: uuid("decision_id").references(() => reviewDecisions.id),
    outcome: text("outcome").$type<VerdictKind>().notNull(),
    tier: text("tier").$type<TierId>(),
    ruleIds: text("rule_ids").array().notNull().default(sql`'{}'::text[]`),
    /** Rules the decision considered: decided, proposed by the checker, or left unverified. Search filters on these. */
    consideredRuleIds: text("considered_rule_ids").array().notNull().default(sql`'{}'::text[]`),
    reason: text("reason").notNull(),
    caseSummary: text("case_summary").notNull(),
    request: text("request").notNull(),
    site: text("site"),
    actionType: text("action_type").$type<ActionType>(),
    embedding: vector("embedding", { dimensions: EMBEDDING_DIMENSIONS }),
    embeddingModel: text("embedding_model"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    // One checker row and one reviewer row per evaluation at most.
    uniqueIndex("precedents_source_evaluation_idx").on(t.source, t.evaluationId),
    index("precedents_case_id_idx").on(t.caseId),
    index("precedents_embedding_idx").using("hnsw", t.embedding.op("vector_cosine_ops")),
  ],
);

export const simActionTool = pgEnum("sim_action_tool", [
  "save_modification",
  "regenerate",
  "request_consent",
  "block_modification",
  "close_case",
  "report_failure",
]);

export const tinkerSimActions = pgTable(
  "tinker_sim_actions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    evaluationId: uuid("evaluation_id")
      .notNull()
      .references(() => caseEvaluations.id),
    caseId: text("case_id").notNull(),
    tool: simActionTool("tool").notNull(),
    origin: text("origin"),
    payload: jsonb("payload").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  // A write tool runs at most once per evaluation (idempotent on retry).
  (t) => [uniqueIndex("tinker_sim_actions_evaluation_tool_idx").on(t.evaluationId, t.tool)],
);

export type PrecedentRow = typeof precedents.$inferSelect;
export type NewPrecedentRow = typeof precedents.$inferInsert;
export type TinkerSimActionRow = typeof tinkerSimActions.$inferSelect;
