CREATE TYPE "mock_mode" AS ENUM('text', 'voice');--> statement-breakpoint
CREATE TYPE "mock_status" AS ENUM('active', 'finished', 'abandoned');--> statement-breakpoint
CREATE TYPE "mock_turn_status" AS ENUM('pending', 'answered');--> statement-breakpoint
CREATE TABLE "mock_sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"owner_id" uuid NOT NULL,
	"job_id" uuid NOT NULL,
	"question_set_id" uuid NOT NULL,
	"mode" "mock_mode" DEFAULT 'text'::"mock_mode" NOT NULL,
	"status" "mock_status" DEFAULT 'active'::"mock_status" NOT NULL,
	"summary" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "mock_turns" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"owner_id" uuid NOT NULL,
	"session_id" uuid NOT NULL,
	"seq" integer NOT NULL,
	"question" text NOT NULL,
	"is_follow_up" boolean NOT NULL,
	"status" "mock_turn_status" DEFAULT 'pending'::"mock_turn_status" NOT NULL,
	"answer" text,
	"feedback" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "mock_turns_session_seq_unique" UNIQUE("session_id","seq")
);
--> statement-breakpoint
CREATE UNIQUE INDEX "mock_sessions_one_active" ON "mock_sessions" ("owner_id","job_id") WHERE "status" = 'active';--> statement-breakpoint
CREATE INDEX "mock_sessions_job_created_idx" ON "mock_sessions" ("owner_id","job_id","created_at");--> statement-breakpoint
ALTER TABLE "mock_sessions" ADD CONSTRAINT "mock_sessions_owner_id_user_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "user"("id");--> statement-breakpoint
ALTER TABLE "mock_sessions" ADD CONSTRAINT "mock_sessions_job_id_jobs_id_fkey" FOREIGN KEY ("job_id") REFERENCES "jobs"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "mock_sessions" ADD CONSTRAINT "mock_sessions_question_set_id_interview_question_sets_id_fkey" FOREIGN KEY ("question_set_id") REFERENCES "interview_question_sets"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "mock_turns" ADD CONSTRAINT "mock_turns_owner_id_user_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "user"("id");--> statement-breakpoint
ALTER TABLE "mock_turns" ADD CONSTRAINT "mock_turns_session_id_mock_sessions_id_fkey" FOREIGN KEY ("session_id") REFERENCES "mock_sessions"("id") ON DELETE CASCADE;