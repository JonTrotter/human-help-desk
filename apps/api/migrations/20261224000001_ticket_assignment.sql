-- SPEC-006 (CHG-056): self-assignment (AC-006-135). Safe to replay (AC-001-18).

ALTER TABLE ticket ADD COLUMN IF NOT EXISTS assignee_subject TEXT;
ALTER TABLE ticket ADD COLUMN IF NOT EXISTS assignee_name TEXT;
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ticket_assignee_check' AND conrelid = 'ticket'::regclass) THEN
        ALTER TABLE ticket ADD CONSTRAINT ticket_assignee_check
            CHECK ((assignee_subject IS NULL) = (assignee_name IS NULL));
    END IF;
END $$;
CREATE INDEX IF NOT EXISTS ticket_assignee ON ticket (assignee_subject, created_at DESC) WHERE assignee_subject IS NOT NULL;

-- One row per take or release. No route updates or deletes one: it goes only with its ticket, and erasure only
-- anonymizes its actor (AC-003-45). `created_at` is set by the route to the time taken under the row lock.
CREATE TABLE IF NOT EXISTS ticket_assignment_change (
    id            BIGSERIAL   PRIMARY KEY,
    ticket_number TEXT        NOT NULL REFERENCES ticket (number) ON DELETE CASCADE,
    action        TEXT        NOT NULL CHECK (action IN ('take', 'release')),
    actor_subject TEXT        NOT NULL,
    actor_name    TEXT        NOT NULL,
    created_at    TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS ticket_assignment_change_ticket ON ticket_assignment_change (ticket_number, created_at, id);
CREATE INDEX IF NOT EXISTS ticket_assignment_change_actor ON ticket_assignment_change (actor_subject, created_at);
