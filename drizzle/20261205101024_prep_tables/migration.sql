CREATE TYPE "story_status" AS ENUM('draft', 'approved');--> statement-breakpoint
CREATE TABLE "interview_question_sets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"owner_id" uuid NOT NULL,
	"job_id" uuid NOT NULL,
	"questions" jsonb NOT NULL,
	"idempotency_key" uuid NOT NULL CONSTRAINT "interview_question_sets_idempotency_key_unique" UNIQUE,
	"ai_call_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "star_stories" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"owner_id" uuid NOT NULL,
	"title" text NOT NULL,
	"situation" text NOT NULL,
	"task" text NOT NULL,
	"action" text NOT NULL,
	"result" text NOT NULL,
	"tags" jsonb DEFAULT '[]' NOT NULL,
	"status" "story_status" DEFAULT 'draft'::"story_status" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "star_story_items" (
	"story_id" uuid,
	"item_id" uuid,
	"owner_id" uuid NOT NULL,
	CONSTRAINT "star_story_items_pkey" PRIMARY KEY("story_id","item_id")
);
--> statement-breakpoint
CREATE INDEX "interview_question_sets_job_created_idx" ON "interview_question_sets" ("owner_id","job_id","created_at");--> statement-breakpoint
CREATE INDEX "star_stories_owner_status_idx" ON "star_stories" ("owner_id","status");--> statement-breakpoint
ALTER TABLE "interview_question_sets" ADD CONSTRAINT "interview_question_sets_owner_id_user_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "user"("id");--> statement-breakpoint
ALTER TABLE "interview_question_sets" ADD CONSTRAINT "interview_question_sets_job_id_jobs_id_fkey" FOREIGN KEY ("job_id") REFERENCES "jobs"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "interview_question_sets" ADD CONSTRAINT "interview_question_sets_ai_call_id_ai_calls_id_fkey" FOREIGN KEY ("ai_call_id") REFERENCES "ai_calls"("id");--> statement-breakpoint
ALTER TABLE "star_stories" ADD CONSTRAINT "star_stories_owner_id_user_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "user"("id");--> statement-breakpoint
ALTER TABLE "star_story_items" ADD CONSTRAINT "star_story_items_story_id_star_stories_id_fkey" FOREIGN KEY ("story_id") REFERENCES "star_stories"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "star_story_items" ADD CONSTRAINT "star_story_items_item_id_profile_items_id_fkey" FOREIGN KEY ("item_id") REFERENCES "profile_items"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "star_story_items" ADD CONSTRAINT "star_story_items_owner_id_user_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "user"("id");