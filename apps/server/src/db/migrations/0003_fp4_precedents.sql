-- FP4 Part 2: precedents (pgvector) and the simulated Tinker system the write tools change.
CREATE EXTENSION IF NOT EXISTS vector;--> statement-breakpoint
CREATE TYPE "public"."precedent_source" AS ENUM('checker', 'reviewer', 'seed');--> statement-breakpoint
CREATE TYPE "public"."sim_action_tool" AS ENUM('save_modification', 'regenerate', 'request_consent', 'block_modification', 'close_case');--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "precedents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"source" "precedent_source" NOT NULL,
	"case_id" text NOT NULL,
	"evaluation_id" uuid,
	"decision_id" uuid,
	"outcome" text NOT NULL,
	"tier" text,
	"rule_ids" text[] DEFAULT '{}'::text[] NOT NULL,
	"reason" text NOT NULL,
	"case_summary" text NOT NULL,
	"request" text NOT NULL,
	"site" text,
	"action_type" text,
	"embedding" vector(768),
	"embedding_model" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "tinker_sim_actions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"evaluation_id" uuid NOT NULL,
	"case_id" text NOT NULL,
	"tool" "sim_action_tool" NOT NULL,
	"origin" text,
	"payload" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "precedents" ADD CONSTRAINT "precedents_evaluation_id_case_evaluations_id_fk" FOREIGN KEY ("evaluation_id") REFERENCES "public"."case_evaluations"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "precedents" ADD CONSTRAINT "precedents_decision_id_review_decisions_id_fk" FOREIGN KEY ("decision_id") REFERENCES "public"."review_decisions"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "tinker_sim_actions" ADD CONSTRAINT "tinker_sim_actions_evaluation_id_case_evaluations_id_fk" FOREIGN KEY ("evaluation_id") REFERENCES "public"."case_evaluations"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "precedents_source_evaluation_idx" ON "precedents" USING btree ("source","evaluation_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "precedents_case_id_idx" ON "precedents" USING btree ("case_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "precedents_embedding_idx" ON "precedents" USING hnsw ("embedding" vector_cosine_ops);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "tinker_sim_actions_evaluation_tool_idx" ON "tinker_sim_actions" USING btree ("evaluation_id","tool");