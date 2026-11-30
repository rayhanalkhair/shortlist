CREATE TYPE "ai_call_status" AS ENUM('pending', 'ok', 'schema_error', 'truncated', 'rate_limited', 'upstream_error', 'blocked_quota');--> statement-breakpoint
CREATE TYPE "fit_verdict" AS ENUM('strong', 'possible', 'stretch', 'skip');--> statement-breakpoint
CREATE TYPE "import_source" AS ENUM('pdf', 'text');--> statement-breakpoint
CREATE TYPE "import_status" AS ENUM('parsed', 'applied', 'discarded', 'failed');--> statement-breakpoint
CREATE TYPE "job_language" AS ENUM('en', 'id', 'other');--> statement-breakpoint
CREATE TYPE "job_quality" AS ENUM('ok', 'caution', 'avoid');--> statement-breakpoint
CREATE TYPE "job_status" AS ENUM('saved', 'applied', 'interview', 'offer', 'rejected', 'withdrawn');--> statement-breakpoint
CREATE TYPE "salary_period" AS ENUM('year', 'month', 'hour');--> statement-breakpoint
CREATE TYPE "work_mode" AS ENUM('remote', 'hybrid', 'onsite', 'unknown');--> statement-breakpoint
CREATE TYPE "item_kind" AS ENUM('experience', 'project', 'education', 'certification');--> statement-breakpoint
CREATE TYPE "version_status" AS ENUM('draft', 'frozen');--> statement-breakpoint
CREATE TABLE "ai_calls" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"owner_id" uuid NOT NULL,
	"feature" text NOT NULL,
	"target_id" uuid,
	"provider" text NOT NULL,
	"model" text NOT NULL,
	"prompt_version" text NOT NULL,
	"est_tokens" integer NOT NULL,
	"input_tokens" integer,
	"output_tokens" integer,
	"total_tokens" integer,
	"latency_ms" integer,
	"finish_reason" text,
	"status" "ai_call_status" DEFAULT 'pending'::"ai_call_status" NOT NULL,
	"error_code" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ai_calls_feature_check" CHECK ("feature" in ('import', 'parse_job', 'fit', 'tailor', 'critic', 'cover_letter'))
);
--> statement-breakpoint
CREATE TABLE "account" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"account_id" text NOT NULL,
	"provider_id" text NOT NULL,
	"user_id" uuid NOT NULL,
	"access_token" text,
	"refresh_token" text,
	"id_token" text,
	"access_token_expires_at" timestamp with time zone,
	"refresh_token_expires_at" timestamp with time zone,
	"scope" text,
	"password" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "rate_limit" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"key" text NOT NULL UNIQUE,
	"count" integer NOT NULL,
	"last_request" bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "session" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"expires_at" timestamp with time zone NOT NULL,
	"token" text NOT NULL UNIQUE,
	"ip_address" text,
	"user_agent" text,
	"user_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "user" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"name" text NOT NULL,
	"email" text NOT NULL UNIQUE,
	"email_verified" boolean DEFAULT false NOT NULL,
	"image" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "verification" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"identifier" text NOT NULL,
	"value" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "fit_assessments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"owner_id" uuid NOT NULL,
	"job_id" uuid NOT NULL,
	"score" integer NOT NULL,
	"verdict" "fit_verdict" NOT NULL,
	"requirements" jsonb NOT NULL,
	"relevant_item_ids" uuid[] NOT NULL,
	"summary" text NOT NULL,
	"profile_hash" text NOT NULL,
	"ai_call_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "fit_assessments_score_check" CHECK ("score" between 0 and 100)
);
--> statement-breakpoint
CREATE TABLE "jobs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"owner_id" uuid NOT NULL,
	"source_url" text,
	"raw_text" text NOT NULL,
	"content_hash" text NOT NULL,
	"title" text NOT NULL,
	"company" text,
	"location" text,
	"work_mode" "work_mode" DEFAULT 'unknown'::"work_mode" NOT NULL,
	"employment_type" text,
	"seniority" text,
	"salary_min" numeric,
	"salary_max" numeric,
	"salary_currency" char(3),
	"salary_period" "salary_period",
	"language" "job_language" DEFAULT 'en'::"job_language" NOT NULL,
	"must_haves" jsonb DEFAULT '[]' NOT NULL,
	"nice_to_haves" jsonb DEFAULT '[]' NOT NULL,
	"responsibilities" jsonb DEFAULT '[]' NOT NULL,
	"red_flags" jsonb DEFAULT '[]' NOT NULL,
	"quality" "job_quality" DEFAULT 'ok'::"job_quality" NOT NULL,
	"status" "job_status" DEFAULT 'saved'::"job_status" NOT NULL,
	"applied_at" timestamp with time zone,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "jobs_owner_content_hash_unique" UNIQUE("owner_id","content_hash")
);
--> statement-breakpoint
CREATE TABLE "resume_imports" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"owner_id" uuid NOT NULL,
	"source" "import_source" NOT NULL,
	"raw_text" text,
	"status" "import_status" DEFAULT 'parsed'::"import_status" NOT NULL,
	"parsed" jsonb,
	"ai_call_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"resolved_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "profile" (
	"owner_id" uuid PRIMARY KEY,
	"full_name" text NOT NULL,
	"headline" text,
	"email" text,
	"phone" text,
	"location" text,
	"links" jsonb DEFAULT '[]' NOT NULL,
	"summary" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "profile_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"owner_id" uuid NOT NULL,
	"kind" "item_kind" NOT NULL,
	"title" text NOT NULL,
	"org" text,
	"location" text,
	"start_date" date,
	"end_date" date,
	"is_current" boolean DEFAULT false NOT NULL,
	"bullets" jsonb DEFAULT '[]' NOT NULL,
	"tags" text[] DEFAULT '{}'::text[] NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "skills" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"owner_id" uuid NOT NULL,
	"name" text NOT NULL,
	"category" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "resume_versions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"owner_id" uuid NOT NULL,
	"job_id" uuid,
	"parent_id" uuid,
	"version" integer NOT NULL,
	"locale" char(2) DEFAULT 'en' NOT NULL,
	"template" text DEFAULT 'ats-en' NOT NULL,
	"content" jsonb NOT NULL,
	"warnings" jsonb DEFAULT '[]' NOT NULL,
	"status" "version_status" DEFAULT 'draft'::"version_status" NOT NULL,
	"frozen_at" timestamp with time zone,
	"idempotency_key" uuid CONSTRAINT "resume_versions_idempotency_key_unique" UNIQUE,
	"ai_call_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "resume_versions_owner_job_version_unique" UNIQUE NULLS NOT DISTINCT("owner_id","job_id","version")
);
--> statement-breakpoint
CREATE INDEX "ai_calls_model_created_idx" ON "ai_calls" ("model","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "ai_calls_pending_claim" ON "ai_calls" ("owner_id","feature","target_id") WHERE "status" = 'pending' and "target_id" is not null;--> statement-breakpoint
CREATE INDEX "fit_assessments_job_created_idx" ON "fit_assessments" ("job_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "jobs_owner_status_updated_idx" ON "jobs" ("owner_id","status","updated_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "resume_imports_owner_created_idx" ON "resume_imports" ("owner_id","created_at");--> statement-breakpoint
CREATE INDEX "profile_items_owner_kind_sort_idx" ON "profile_items" ("owner_id","kind","sort_order");--> statement-breakpoint
CREATE UNIQUE INDEX "skills_owner_name_unique" ON "skills" ("owner_id",lower("name"));--> statement-breakpoint
ALTER TABLE "ai_calls" ADD CONSTRAINT "ai_calls_owner_id_user_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "user"("id");--> statement-breakpoint
ALTER TABLE "account" ADD CONSTRAINT "account_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "session" ADD CONSTRAINT "session_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "fit_assessments" ADD CONSTRAINT "fit_assessments_owner_id_user_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "user"("id");--> statement-breakpoint
ALTER TABLE "fit_assessments" ADD CONSTRAINT "fit_assessments_job_id_jobs_id_fkey" FOREIGN KEY ("job_id") REFERENCES "jobs"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "fit_assessments" ADD CONSTRAINT "fit_assessments_ai_call_id_ai_calls_id_fkey" FOREIGN KEY ("ai_call_id") REFERENCES "ai_calls"("id");--> statement-breakpoint
ALTER TABLE "jobs" ADD CONSTRAINT "jobs_owner_id_user_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "user"("id");--> statement-breakpoint
ALTER TABLE "resume_imports" ADD CONSTRAINT "resume_imports_owner_id_user_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "user"("id");--> statement-breakpoint
ALTER TABLE "resume_imports" ADD CONSTRAINT "resume_imports_ai_call_id_ai_calls_id_fkey" FOREIGN KEY ("ai_call_id") REFERENCES "ai_calls"("id");--> statement-breakpoint
ALTER TABLE "profile" ADD CONSTRAINT "profile_owner_id_user_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "user"("id");--> statement-breakpoint
ALTER TABLE "profile_items" ADD CONSTRAINT "profile_items_owner_id_user_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "user"("id");--> statement-breakpoint
ALTER TABLE "skills" ADD CONSTRAINT "skills_owner_id_user_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "user"("id");--> statement-breakpoint
ALTER TABLE "resume_versions" ADD CONSTRAINT "resume_versions_owner_id_user_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "user"("id");--> statement-breakpoint
ALTER TABLE "resume_versions" ADD CONSTRAINT "resume_versions_job_id_jobs_id_fkey" FOREIGN KEY ("job_id") REFERENCES "jobs"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "resume_versions" ADD CONSTRAINT "resume_versions_parent_id_resume_versions_id_fkey" FOREIGN KEY ("parent_id") REFERENCES "resume_versions"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "resume_versions" ADD CONSTRAINT "resume_versions_ai_call_id_ai_calls_id_fkey" FOREIGN KEY ("ai_call_id") REFERENCES "ai_calls"("id");