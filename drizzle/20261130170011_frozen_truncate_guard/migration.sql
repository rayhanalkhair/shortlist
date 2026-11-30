-- The row trigger from the previous migration does not fire on TRUNCATE, which would remove frozen
-- rows in one statement. Block it. This guards against application bugs, not against someone who
-- owns the table and can drop or disable triggers. Hand-written: drizzle-kit does not generate triggers.
CREATE FUNCTION "resume_versions_truncate_guard"() RETURNS trigger AS $$
BEGIN
	RAISE EXCEPTION 'resume_versions cannot be truncated: it holds frozen versions'
		USING ERRCODE = 'restrict_violation';
END;
$$ LANGUAGE plpgsql;--> statement-breakpoint
CREATE TRIGGER "resume_versions_truncate_guard"
BEFORE TRUNCATE ON "resume_versions"
FOR EACH STATEMENT EXECUTE FUNCTION "resume_versions_truncate_guard"();
