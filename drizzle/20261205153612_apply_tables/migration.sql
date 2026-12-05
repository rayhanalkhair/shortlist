CREATE TYPE "answer_key" AS ENUM('salary_expectation', 'notice_period', 'work_authorization', 'availability', 'links', 'custom');--> statement-breakpoint
CREATE TYPE "application_answer_key" AS ENUM('why_company', 'why_role', 'custom');--> statement-breakpoint
CREATE TYPE "application_answer_source" AS ENUM('ai', 'edited');--> statement-breakpoint
CREATE TABLE "answer_bank" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"owner_id" uuid NOT NULL,
	"key" "answer_key" NOT NULL,
	"label" text NOT NULL,
	"text" text NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "application_answers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"owner_id" uuid NOT NULL,
	"job_id" uuid NOT NULL,
	"key" "application_answer_key" NOT NULL,
	"text" text NOT NULL,
	"source" "application_answer_source" NOT NULL,
	"ai_call_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "answer_bank_owner_order_idx" ON "answer_bank" ("owner_id","sort_order");--> statement-breakpoint
CREATE UNIQUE INDEX "answer_bank_owner_key_unique" ON "answer_bank" ("owner_id","key") WHERE "key" <> 'custom';--> statement-breakpoint
CREATE UNIQUE INDEX "application_answers_job_key_unique" ON "application_answers" ("owner_id","job_id","key") WHERE "key" <> 'custom';--> statement-breakpoint
ALTER TABLE "answer_bank" ADD CONSTRAINT "answer_bank_owner_id_user_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "user"("id");--> statement-breakpoint
ALTER TABLE "application_answers" ADD CONSTRAINT "application_answers_owner_id_user_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "user"("id");--> statement-breakpoint
ALTER TABLE "application_answers" ADD CONSTRAINT "application_answers_job_id_jobs_id_fkey" FOREIGN KEY ("job_id") REFERENCES "jobs"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "application_answers" ADD CONSTRAINT "application_answers_ai_call_id_ai_calls_id_fkey" FOREIGN KEY ("ai_call_id") REFERENCES "ai_calls"("id");