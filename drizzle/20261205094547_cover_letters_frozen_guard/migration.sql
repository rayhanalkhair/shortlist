-- A frozen cover letter is immutable, by the same pattern as resume_versions: the draft -> frozen
-- UPDATE is allowed because the check looks at OLD.status. Hand-written: drizzle-kit does not
-- generate triggers. These guard against application bugs, not against someone who owns the table.
CREATE FUNCTION "cover_letters_frozen_guard"() RETURNS trigger AS $$
BEGIN
	IF OLD."status" = 'frozen' THEN
		RAISE EXCEPTION 'cover letter % is frozen and cannot be changed or deleted', OLD."id"
			USING ERRCODE = 'restrict_violation';
	END IF;
	IF TG_OP = 'DELETE' THEN
		RETURN OLD;
	END IF;
	RETURN NEW;
END;
$$ LANGUAGE plpgsql;--> statement-breakpoint
CREATE TRIGGER "cover_letters_frozen_guard"
BEFORE UPDATE OR DELETE ON "cover_letters"
FOR EACH ROW EXECUTE FUNCTION "cover_letters_frozen_guard"();--> statement-breakpoint
CREATE FUNCTION "cover_letters_truncate_guard"() RETURNS trigger AS $$
BEGIN
	RAISE EXCEPTION 'cover_letters cannot be truncated: it holds frozen letters'
		USING ERRCODE = 'restrict_violation';
END;
$$ LANGUAGE plpgsql;--> statement-breakpoint
CREATE TRIGGER "cover_letters_truncate_guard"
BEFORE TRUNCATE ON "cover_letters"
FOR EACH STATEMENT EXECUTE FUNCTION "cover_letters_truncate_guard"();
