CREATE TYPE "public"."action_execution_status" AS ENUM('pending', 'succeeded', 'failed', 'interrupted');--> statement-breakpoint
CREATE TYPE "public"."review_decision_kind" AS ENUM('approve', 'override');--> statement-breakpoint
CREATE TYPE "public"."run_job_status" AS ENUM('queued', 'running', 'succeeded', 'failed');--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "action_executions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"evaluation_id" uuid NOT NULL,
	"case_id" text NOT NULL,
	"action_type" text NOT NULL,
	"status" "action_execution_status" DEFAULT 'pending' NOT NULL,
	"tool" text NOT NULL,
	"summary" text,
	"error" text,
	"detail" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	CONSTRAINT "action_executions_evaluation_id_unique" UNIQUE("evaluation_id")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "custom_cases" (
	"id" text PRIMARY KEY NOT NULL,
	"case_input" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "review_decisions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"case_id" text NOT NULL,
	"evaluation_id" uuid NOT NULL,
	"decision" "review_decision_kind" NOT NULL,
	"outcome" text NOT NULL,
	"rule_ids" text[] DEFAULT '{}'::text[] NOT NULL,
	"reason" text,
	"proposed_verdict" text NOT NULL,
	"proposed_tier" text,
	"proposed_rule_ids" text[] DEFAULT '{}'::text[] NOT NULL,
	"proposed_action_type" text NOT NULL,
	"request" text NOT NULL,
	"site" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "review_decisions_evaluation_id_unique" UNIQUE("evaluation_id")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "run_jobs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"case_id" text NOT NULL,
	"status" "run_job_status" DEFAULT 'queued' NOT NULL,
	"evaluation_id" uuid,
	"error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"started_at" timestamp with time zone,
	"finished_at" timestamp with time zone
);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "action_executions" ADD CONSTRAINT "action_executions_evaluation_id_case_evaluations_id_fk" FOREIGN KEY ("evaluation_id") REFERENCES "public"."case_evaluations"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "review_decisions" ADD CONSTRAINT "review_decisions_evaluation_id_case_evaluations_id_fk" FOREIGN KEY ("evaluation_id") REFERENCES "public"."case_evaluations"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "run_jobs" ADD CONSTRAINT "run_jobs_evaluation_id_case_evaluations_id_fk" FOREIGN KEY ("evaluation_id") REFERENCES "public"."case_evaluations"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "review_decisions_case_id_idx" ON "review_decisions" USING btree ("case_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "run_jobs_case_id_idx" ON "run_jobs" USING btree ("case_id","created_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "run_jobs_status_idx" ON "run_jobs" USING btree ("status");