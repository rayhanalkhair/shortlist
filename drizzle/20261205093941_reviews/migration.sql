CREATE TYPE "review_type" AS ENUM('ai', 'human');--> statement-breakpoint
CREATE TABLE "reviews" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"owner_id" uuid NOT NULL,
	"resume_version_id" uuid NOT NULL,
	"type" "review_type" NOT NULL,
	"reviewer_name" text,
	"score" integer,
	"summary" text NOT NULL,
	"items" jsonb NOT NULL,
	"ai_call_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "reviews_score_check" CHECK ("score" between 0 and 100)
);
--> statement-breakpoint
CREATE INDEX "reviews_version_created_idx" ON "reviews" ("owner_id","resume_version_id","created_at");--> statement-breakpoint
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_owner_id_user_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "user"("id");--> statement-breakpoint
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_resume_version_id_resume_versions_id_fkey" FOREIGN KEY ("resume_version_id") REFERENCES "resume_versions"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_ai_call_id_ai_calls_id_fkey" FOREIGN KEY ("ai_call_id") REFERENCES "ai_calls"("id");