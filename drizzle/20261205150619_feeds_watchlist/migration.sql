CREATE TYPE "watch_ats" AS ENUM('greenhouse', 'lever', 'ashby');--> statement-breakpoint
CREATE TABLE "watch_companies" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"owner_id" uuid NOT NULL,
	"name" text NOT NULL,
	"ats" "watch_ats" NOT NULL,
	"board_token" text NOT NULL,
	"eu" boolean DEFAULT false NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "watch_companies_board_unique" UNIQUE("owner_id","ats","board_token"),
	CONSTRAINT "watch_companies_token_check" CHECK ("board_token" ~ '^[a-z0-9-]{1,64}$')
);
--> statement-breakpoint
ALTER TABLE "job_leads" ADD COLUMN "expires_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "job_leads" ADD COLUMN "last_seen_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "watch_companies" ADD CONSTRAINT "watch_companies_owner_id_user_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "user"("id");