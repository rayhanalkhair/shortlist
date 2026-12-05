CREATE TYPE "inbound_email_status" AS ENUM('received', 'extracted', 'ignored', 'failed');--> statement-breakpoint
CREATE TYPE "job_run_kind" AS ENUM('intake');--> statement-breakpoint
CREATE TYPE "job_run_status" AS ENUM('running', 'done', 'partial', 'failed');--> statement-breakpoint
CREATE TYPE "lead_source" AS ENUM('email_glints', 'email_jobstreet', 'email_linkedin', 'email_other', 'himalayas', 'remoteok', 'jobicy', 'greenhouse', 'lever', 'ashby');--> statement-breakpoint
CREATE TYPE "lead_status" AS ENUM('new', 'dismissed', 'promoted');--> statement-breakpoint
CREATE TABLE "inbound_emails" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"owner_id" uuid NOT NULL,
	"message_id" text NOT NULL,
	"from_address" text NOT NULL,
	"envelope_from" text,
	"sender_verified" boolean NOT NULL,
	"source" "lead_source" NOT NULL,
	"subject" text NOT NULL,
	"received_at" timestamp with time zone NOT NULL,
	"text" text,
	"links" jsonb,
	"status" "inbound_email_status" DEFAULT 'received'::"inbound_email_status" NOT NULL,
	"lead_count" integer DEFAULT 0 NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"next_chunk" integer DEFAULT 0 NOT NULL,
	"ai_call_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "inbound_emails_message_unique" UNIQUE("owner_id","message_id")
);
--> statement-breakpoint
CREATE TABLE "job_leads" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"owner_id" uuid NOT NULL,
	"source" "lead_source" NOT NULL,
	"external_id" text NOT NULL,
	"url" text NOT NULL,
	"title" text NOT NULL,
	"company" text,
	"location" text,
	"snippet" text,
	"description" text,
	"posted_at" timestamp with time zone,
	"triage_score" integer,
	"triage_reason" text,
	"status" "lead_status" DEFAULT 'new'::"lead_status" NOT NULL,
	"job_id" uuid,
	"inbound_email_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "job_leads_external_unique" UNIQUE("owner_id","source","external_id")
);
--> statement-breakpoint
CREATE TABLE "job_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"owner_id" uuid NOT NULL,
	"kind" "job_run_kind" NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	"status" "job_run_status" DEFAULT 'running'::"job_run_status" NOT NULL,
	"cursor" jsonb DEFAULT '{}' NOT NULL,
	"stats" jsonb DEFAULT '{}' NOT NULL
);
--> statement-breakpoint
CREATE TABLE "search_prefs" (
	"owner_id" uuid PRIMARY KEY,
	"target_titles" text[] DEFAULT '{}'::text[] NOT NULL,
	"locations" text[] DEFAULT '{}'::text[] NOT NULL,
	"remote_ok" boolean DEFAULT false NOT NULL,
	"min_salary" numeric,
	"min_salary_currency" char(3),
	"exclude_keywords" text[] DEFAULT '{}'::text[] NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "search_prefs_salary_check" CHECK (("min_salary" is null) = ("min_salary_currency" is null) and ("min_salary" is null or "min_salary" >= 0))
);
--> statement-breakpoint
CREATE INDEX "inbound_emails_status_idx" ON "inbound_emails" ("owner_id","status");--> statement-breakpoint
CREATE INDEX "job_leads_inbox_idx" ON "job_leads" ("owner_id","status","triage_score" DESC NULLS LAST);--> statement-breakpoint
CREATE UNIQUE INDEX "job_runs_one_running" ON "job_runs" ("owner_id","kind") WHERE "status" = 'running';--> statement-breakpoint
ALTER TABLE "inbound_emails" ADD CONSTRAINT "inbound_emails_owner_id_user_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "user"("id");--> statement-breakpoint
ALTER TABLE "job_leads" ADD CONSTRAINT "job_leads_owner_id_user_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "user"("id");--> statement-breakpoint
ALTER TABLE "job_leads" ADD CONSTRAINT "job_leads_job_id_jobs_id_fkey" FOREIGN KEY ("job_id") REFERENCES "jobs"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "job_leads" ADD CONSTRAINT "job_leads_inbound_email_id_inbound_emails_id_fkey" FOREIGN KEY ("inbound_email_id") REFERENCES "inbound_emails"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "job_runs" ADD CONSTRAINT "job_runs_owner_id_user_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "user"("id");--> statement-breakpoint
ALTER TABLE "search_prefs" ADD CONSTRAINT "search_prefs_owner_id_user_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "user"("id");