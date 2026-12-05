CREATE TABLE "cover_letters" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"owner_id" uuid NOT NULL,
	"job_id" uuid NOT NULL,
	"resume_version_id" uuid,
	"version" integer NOT NULL,
	"content" jsonb NOT NULL,
	"warnings" jsonb DEFAULT '[]' NOT NULL,
	"status" "version_status" DEFAULT 'draft'::"version_status" NOT NULL,
	"frozen_at" timestamp with time zone,
	"idempotency_key" uuid CONSTRAINT "cover_letters_idempotency_key_unique" UNIQUE,
	"ai_call_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cover_letters_owner_job_version_unique" UNIQUE NULLS NOT DISTINCT("owner_id","job_id","version")
);
--> statement-breakpoint
ALTER TABLE "cover_letters" ADD CONSTRAINT "cover_letters_owner_id_user_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "user"("id");--> statement-breakpoint
ALTER TABLE "cover_letters" ADD CONSTRAINT "cover_letters_job_id_jobs_id_fkey" FOREIGN KEY ("job_id") REFERENCES "jobs"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "cover_letters" ADD CONSTRAINT "cover_letters_resume_version_id_resume_versions_id_fkey" FOREIGN KEY ("resume_version_id") REFERENCES "resume_versions"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "cover_letters" ADD CONSTRAINT "cover_letters_ai_call_id_ai_calls_id_fkey" FOREIGN KEY ("ai_call_id") REFERENCES "ai_calls"("id");