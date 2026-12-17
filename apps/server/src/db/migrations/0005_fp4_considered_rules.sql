ALTER TABLE "precedents" ADD COLUMN "considered_rule_ids" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
UPDATE "precedents" SET "considered_rule_ids" = "rule_ids";--> statement-breakpoint
UPDATE "precedents" AS p SET "considered_rule_ids" = ARRAY(
  SELECT DISTINCT r FROM unnest(
    p."rule_ids" || e."cited_rule_ids" ||
    ARRAY(SELECT jsonb_array_elements_text(COALESCE(e."verdict_detail"->'unverifiedRules', '[]'::jsonb)))
  ) AS r ORDER BY r
)
FROM "case_evaluations" AS e
WHERE p."evaluation_id" = e."id";
