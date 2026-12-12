// FP4 reviewer tables (Part 3). With case_evaluations they hold everything
// the reviewer page shows, so pending reviews and past decisions survive a
// restart. See docs/fp4/api-contract.md.
//   run_jobs           one row per run request (background evaluation)
//   review_decisions   one row per reviewer decision; the precedent source
//   action_executions  one row per approved action; unique per evaluation,
//                      so the write tool can't run twice for one approval
//   custom_cases       pasted cases added to the queue

import type { ActionType, CaseInput, TierId, VerdictKind } from "@tinker/checker/api";
import { sql } from "drizzle-orm";
import { index, jsonb, pgEnum, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { caseEvaluations } from "./case-evaluations";

export const runJobStatus = pgEnum("run_job_status", ["queued", "running", "succeeded", "failed"]);

export const runJobs = pgTable(
  "run_jobs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    caseId: text("case_id").notNull(),
    status: runJobStatus("status").notNull().default("queued"),
    evaluationId: uuid("evaluation_id").references(() => caseEvaluations.id),
    error: text("error"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    startedAt: timestamp("started_at", { withTimezone: true }),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
  },
  (t) => [
    index("run_jobs_case_id_idx").on(t.caseId, t.createdAt),
    index("run_jobs_status_idx").on(t.status),
  ],
);

export const reviewDecisionKind = pgEnum("review_decision_kind", ["approve", "override"]);

export const reviewDecisions = pgTable(
  "review_decisions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    caseId: text("case_id").notNull(),
    evaluationId: uuid("evaluation_id")
      .notNull()
      .unique()
      .references(() => caseEvaluations.id),
    decision: reviewDecisionKind("decision").notNull(),
    outcome: text("outcome").$type<VerdictKind>().notNull(),
    ruleIds: text("rule_ids").array().notNull().default(sql`'{}'::text[]`),
    reason: text("reason"),
    proposedVerdict: text("proposed_verdict").$type<VerdictKind>().notNull(),
    proposedTier: text("proposed_tier").$type<TierId>(),
    proposedRuleIds: text("proposed_rule_ids").array().notNull().default(sql`'{}'::text[]`),
    proposedActionType: text("proposed_action_type").$type<ActionType>().notNull(),
    request: text("request").notNull(),
    site: text("site"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("review_decisions_case_id_idx").on(t.caseId)],
);

export const actionExecutionStatus = pgEnum("action_execution_status", [
  "pending",
  "succeeded",
  "failed",
  "interrupted",
]);

export const actionExecutions = pgTable("action_executions", {
  id: uuid("id").primaryKey().defaultRandom(),
  evaluationId: uuid("evaluation_id")
    .notNull()
    .unique()
    .references(() => caseEvaluations.id),
  caseId: text("case_id").notNull(),
  actionType: text("action_type").$type<ActionType>().notNull(),
  status: actionExecutionStatus("status").notNull().default("pending"),
  tool: text("tool").notNull(),
  summary: text("summary"),
  error: text("error"),
  detail: jsonb("detail"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  finishedAt: timestamp("finished_at", { withTimezone: true }),
});

export const customCases = pgTable("custom_cases", {
  id: text("id").primaryKey(),
  caseInput: jsonb("case_input").$type<CaseInput>().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export type RunJobRow = typeof runJobs.$inferSelect;
export type ReviewDecisionRow = typeof reviewDecisions.$inferSelect;
export type ActionExecutionRow = typeof actionExecutions.$inferSelect;
export type CustomCaseRow = typeof customCases.$inferSelect;
