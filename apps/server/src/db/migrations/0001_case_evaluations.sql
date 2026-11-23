CREATE TYPE "public"."evaluation_status" AS ENUM('proposed', 'approved', 'rejected');--> statement-breakpoint
CREATE TYPE "public"."evaluation_verdict" AS ENUM('no_violation', 'violation', 'unsupported', 'inconclusive');--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "case_evaluations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"case_id" text NOT NULL,
	"case_input" jsonb NOT NULL,
	"routing" jsonb NOT NULL,
	"verdict" "evaluation_verdict" NOT NULL,
	"tier" text,
	"cited_rule_ids" text[] DEFAULT '{}'::text[] NOT NULL,
	"evidence" jsonb NOT NULL,
	"findings" jsonb NOT NULL,
	"verdict_detail" jsonb NOT NULL,
	"rationale" text NOT NULL,
	"proposed_action" jsonb NOT NULL,
	"status" "evaluation_status" DEFAULT 'proposed' NOT NULL,
	"policy_version" text NOT NULL,
	"model" text,
	"trace" jsonb NOT NULL,
	"duration_ms" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"status_updated_at" timestamp with time zone
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "case_evaluations_created_at_idx" ON "case_evaluations" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "case_evaluations_case_id_idx" ON "case_evaluations" USING btree ("case_id");