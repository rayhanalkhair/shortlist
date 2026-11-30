-- A frozen resume version is immutable. The draft -> frozen UPDATE itself is allowed because the
-- check looks at OLD.status. Hand-written: drizzle-kit does not generate triggers.
CREATE FUNCTION "resume_versions_frozen_guard"() RETURNS trigger AS $$
BEGIN
	IF OLD."status" = 'frozen' THEN
		RAISE EXCEPTION 'resume version % is frozen and cannot be changed or deleted', OLD."id"
			USING ERRCODE = 'restrict_violation';
	END IF;
	IF TG_OP = 'DELETE' THEN
		RETURN OLD;
	END IF;
	RETURN NEW;
END;
$$ LANGUAGE plpgsql;--> statement-breakpoint
CREATE TRIGGER "resume_versions_frozen_guard"
BEFORE UPDATE OR DELETE ON "resume_versions"
FOR EACH ROW EXECUTE FUNCTION "resume_versions_frozen_guard"();
