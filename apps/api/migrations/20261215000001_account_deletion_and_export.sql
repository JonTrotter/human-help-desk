-- CHG-033: account deletion and data export (SPEC-003, AC-003-39 to AC-003-48).

-- When the person last authenticated at the identity provider (the ID token's auth_time, AC-003-43).
ALTER TABLE auth_session ADD COLUMN IF NOT EXISTS authenticated_at TIMESTAMPTZ;
-- A re-authentication attempt (`GET /api/auth/login?reauth=1`, AC-003-43).
ALTER TABLE auth_login ADD COLUMN IF NOT EXISTS reauth BOOLEAN NOT NULL DEFAULT false;
CREATE INDEX IF NOT EXISTS auth_session_subject_idx ON auth_session (subject);

-- One row per export, kept an hour for the 3-an-hour limit (AC-003-40).
CREATE TABLE IF NOT EXISTS account_export (
    id         BIGSERIAL   PRIMARY KEY,
    subject    TEXT        NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS account_export_subject_created_idx ON account_export (subject, created_at);

-- One row per deletion request (AC-003-44). `subject` is cleared when an Admin completes it (AC-003-48).
CREATE TABLE IF NOT EXISTS account_deletion (
    id           BIGSERIAL   PRIMARY KEY,
    subject      TEXT,
    requested_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    completed_at TIMESTAMPTZ,
    CHECK ((completed_at IS NULL) = (subject IS NOT NULL))
);
-- At most one open request per account (AC-003-47).
CREATE UNIQUE INDEX IF NOT EXISTS account_deletion_open_once ON account_deletion (subject) WHERE completed_at IS NULL;

-- Erasure anonymizes llm_usage rows (AC-003-45); owner_sub is already nullable. kb_article.created_by_subject too.
