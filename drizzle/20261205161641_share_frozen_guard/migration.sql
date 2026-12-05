-- A share link may only point at a frozen resume version of its own owner (spec §12). A CHECK cannot
-- look at another table, so this is a trigger. A frozen version can never go back to draft (see the
-- frozen guard), so a link that passed here stays valid.
CREATE FUNCTION "share_links_frozen_only"() RETURNS trigger AS $$
BEGIN
	IF NOT EXISTS (
		SELECT 1 FROM "resume_versions"
		WHERE "id" = NEW."resume_version_id"
			AND "owner_id" = NEW."owner_id"
			AND "status" = 'frozen'
	) THEN
		RAISE EXCEPTION 'a share link needs a frozen resume version of the same owner'
			USING ERRCODE = 'restrict_violation';
	END IF;
	RETURN NEW;
END;
$$ LANGUAGE plpgsql;--> statement-breakpoint
CREATE TRIGGER "share_links_frozen_only"
BEFORE INSERT OR UPDATE OF "resume_version_id", "owner_id" ON "share_links"
FOR EACH ROW EXECUTE FUNCTION "share_links_frozen_only"();
