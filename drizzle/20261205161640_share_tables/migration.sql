CREATE TABLE "comments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"owner_id" uuid NOT NULL,
	"review_id" uuid NOT NULL,
	"section" text NOT NULL,
	"target_ref" text,
	"text" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "comments_text_check" CHECK (char_length("text") between 1 and 2000)
);
--> statement-breakpoint
CREATE TABLE "share_links" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"owner_id" uuid NOT NULL,
	"resume_version_id" uuid NOT NULL,
	"token_hash" text NOT NULL CONSTRAINT "share_links_token_hash_unique" UNIQUE,
	"label" text NOT NULL,
	"show_contact" boolean DEFAULT false NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"revoked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"submit_window_at" timestamp with time zone,
	"submit_count" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "share_links_token_hash_check" CHECK ("token_hash" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "share_links_label_check" CHECK (char_length("label") between 1 and 80)
);
--> statement-breakpoint
ALTER TABLE "reviews" ADD COLUMN "share_link_id" uuid;--> statement-breakpoint
CREATE INDEX "reviews_share_link_idx" ON "reviews" ("share_link_id");--> statement-breakpoint
CREATE INDEX "comments_review_idx" ON "comments" ("review_id");--> statement-breakpoint
CREATE INDEX "share_links_owner_created_idx" ON "share_links" ("owner_id","created_at");--> statement-breakpoint
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_share_link_id_share_links_id_fkey" FOREIGN KEY ("share_link_id") REFERENCES "share_links"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "comments" ADD CONSTRAINT "comments_owner_id_user_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "user"("id");--> statement-breakpoint
ALTER TABLE "comments" ADD CONSTRAINT "comments_review_id_reviews_id_fkey" FOREIGN KEY ("review_id") REFERENCES "reviews"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "share_links" ADD CONSTRAINT "share_links_owner_id_user_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "user"("id");--> statement-breakpoint
ALTER TABLE "share_links" ADD CONSTRAINT "share_links_resume_version_id_resume_versions_id_fkey" FOREIGN KEY ("resume_version_id") REFERENCES "resume_versions"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_human_check" CHECK ("type" <> 'human' or ("share_link_id" is not null and "reviewer_name" is not null and char_length("reviewer_name") between 1 and 80));