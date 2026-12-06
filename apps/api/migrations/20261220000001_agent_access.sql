-- SPEC-003 (CHG-047): Agent access for Admins (AC-003-55). An opaque `id` on `account_type`, the revocation an
-- Admin makes, and the append-only 90-day record of each revoke and restore. Safe to replay (AC-001-18).

-- The only way the Admin routes name an account: no route sends a subject (AC-003-57).
ALTER TABLE account_type ADD COLUMN IF NOT EXISTS id BIGINT GENERATED ALWAYS AS IDENTITY UNIQUE;

-- A row means an Admin turned Agent off for that account (AC-003-56).
CREATE TABLE IF NOT EXISTS agent_revocation (
    subject            TEXT        PRIMARY KEY,
    reason             TEXT        NOT NULL CHECK (char_length(reason) BETWEEN 1 AND 500),
    revoked_by_subject TEXT        NOT NULL,
    revoked_by_name    TEXT        NOT NULL,
    revoked_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS agent_revocation_revoked_by_subject ON agent_revocation (revoked_by_subject);

-- Every revoke and restore, kept 90 days (AC-003-55), exactly as account_type_change is (AC-003-34).
CREATE TABLE IF NOT EXISTS agent_access_change (
    id            BIGSERIAL   PRIMARY KEY,
    subject       TEXT        NOT NULL,
    action        TEXT        NOT NULL CHECK (action IN ('revoke', 'restore')),
    admin_subject TEXT        NOT NULL,
    reason        TEXT,
    changed_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS agent_access_change_subject ON agent_access_change (subject, changed_at);
CREATE INDEX IF NOT EXISTS agent_access_change_admin_subject ON agent_access_change (admin_subject, changed_at);
CREATE INDEX IF NOT EXISTS agent_access_change_changed_at ON agent_access_change (changed_at);

CREATE OR REPLACE FUNCTION agent_access_change_append_only() RETURNS trigger AS $$
BEGIN
    IF TG_OP = 'UPDATE' THEN
        RAISE EXCEPTION 'agent_access_change is append-only';
    END IF;
    IF OLD.changed_at > now() - interval '90 days' THEN
        RAISE EXCEPTION 'agent_access_change rows are kept for 90 days';
    END IF;
    RETURN OLD;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS agent_access_change_append_only ON agent_access_change;
CREATE TRIGGER agent_access_change_append_only
    BEFORE UPDATE OR DELETE ON agent_access_change
    FOR EACH ROW EXECUTE FUNCTION agent_access_change_append_only();
