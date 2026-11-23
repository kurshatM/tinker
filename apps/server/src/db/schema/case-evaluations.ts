// case_evaluations — one row per Tinker Checker run (FP3). Written by
// POST /v1/evaluate; status changes only via an explicit reviewer click
// (PATCH /v1/evaluations/:id/status). Proposed actions are stored, never run.

import type {
  CaseInput,
  EvidenceItem,
  Finding,
  ProposedAction,
  RoutingDecision,
  TierId,
  TraceStep,
  Verdict,
} from "@tinker/checker/api";
import { sql } from "drizzle-orm";
import { index, integer, jsonb, pgEnum, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";

export const evaluationVerdict = pgEnum("evaluation_verdict", [
  "no_violation",
  "violation",
  "unsupported",
  "inconclusive",
]);

export const evaluationStatus = pgEnum("evaluation_status", ["proposed", "approved", "rejected"]);

export const caseEvaluations = pgTable(
  "case_evaluations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    caseId: text("case_id").notNull(),
    caseInput: jsonb("case_input").$type<CaseInput>().notNull(),
    routing: jsonb("routing").$type<RoutingDecision>().notNull(),
    verdict: evaluationVerdict("verdict").notNull(),
    /** Highest violated tier (T4 | T2) — null unless verdict = violation. */
    tier: text("tier").$type<TierId>(),
    citedRuleIds: text("cited_rule_ids").array().notNull().default(sql`'{}'::text[]`),
    evidence: jsonb("evidence").$type<EvidenceItem[]>().notNull(),
    findings: jsonb("findings").$type<Finding[]>().notNull(),
    verdictDetail: jsonb("verdict_detail").$type<Verdict>().notNull(),
    rationale: text("rationale").notNull(),
    proposedAction: jsonb("proposed_action").$type<ProposedAction>().notNull(),
    status: evaluationStatus("status").notNull().default("proposed"),
    policyVersion: text("policy_version").notNull(),
    model: text("model"),
    trace: jsonb("trace").$type<TraceStep[]>().notNull(),
    durationMs: integer("duration_ms"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    statusUpdatedAt: timestamp("status_updated_at", { withTimezone: true }),
  },
  (t) => [
    index("case_evaluations_created_at_idx").on(t.createdAt),
    index("case_evaluations_case_id_idx").on(t.caseId),
  ],
);

export type CaseEvaluationRow = typeof caseEvaluations.$inferSelect;
export type NewCaseEvaluationRow = typeof caseEvaluations.$inferInsert;
