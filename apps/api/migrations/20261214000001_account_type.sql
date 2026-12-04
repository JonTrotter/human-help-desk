-- SPEC-003 (CHG-032): the account type each person chooses at first sign-in (AC-003-29) and the append-only
-- record of every change (AC-003-34). Safe to replay (AC-001-18).

-- One row per account that has chosen. Only `user` or `employee` can ever be stored: no staff role (AC-003-29).
CREATE TABLE IF NOT EXISTS account_type (
    subject      TEXT        PRIMARY KEY,
    account_type TEXT        NOT NULL CHECK (account_type IN ('user', 'employee')),
    updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Every stored choice, first choices included (from_type NULL). Kept 90 days (AC-003-34).
CREATE TABLE IF NOT EXISTS account_type_change (
    id         BIGSERIAL   PRIMARY KEY,
    subject    TEXT        NOT NULL,
    from_type  TEXT        CHECK (from_type IN ('user', 'employee')),
    to_type    TEXT        NOT NULL CHECK (to_type IN ('user', 'employee')),
    changed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS account_type_change_subject_changed_at ON account_type_change (subject, changed_at);
CREATE INDEX IF NOT EXISTS account_type_change_changed_at ON account_type_change (changed_at);

-- Append-only: no UPDATE ever, and no DELETE of a row less than 90 days old (AC-003-34).
CREATE OR REPLACE FUNCTION account_type_change_append_only() RETURNS trigger AS $$
BEGIN
    IF TG_OP = 'UPDATE' THEN
        RAISE EXCEPTION 'account_type_change is append-only';
    END IF;
    IF OLD.changed_at > now() - interval '90 days' THEN
        RAISE EXCEPTION 'account_type_change rows are kept for 90 days';
    END IF;
    RETURN OLD;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS account_type_change_append_only ON account_type_change;
CREATE TRIGGER account_type_change_append_only
    BEFORE UPDATE OR DELETE ON account_type_change
    FOR EACH ROW EXECUTE FUNCTION account_type_change_append_only();
