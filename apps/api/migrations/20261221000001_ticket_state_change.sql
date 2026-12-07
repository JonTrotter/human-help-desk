-- SPEC-006 (CHG-050): state changes by Agents and requesters (AC-006-116). Safe to replay (AC-001-18).

-- Every existing row is `new`; the 11 states are the style guide's (Q115).
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ticket_state_check' AND conrelid = 'ticket'::regclass) THEN
        ALTER TABLE ticket ADD CONSTRAINT ticket_state_check CHECK (state IN (
            'new', 'triaged', 'in_progress', 'waiting_on_human', 'pending_budget', 'root_cause_unknown',
            'scheduled', 'reopened', 'resolved', 'resolved_disputed', 'rejected'));
    END IF;
END $$;

-- One row per change. No route updates or deletes one: it goes only with its ticket, and erasure only
-- anonymizes its actor (AC-003-45). `created_at` is set by the route to the time taken under the row lock.
CREATE TABLE IF NOT EXISTS ticket_state_change (
    id            BIGSERIAL   PRIMARY KEY,
    ticket_number TEXT        NOT NULL REFERENCES ticket (number) ON DELETE CASCADE,
    from_state    TEXT        NOT NULL CHECK (from_state IN (
        'new', 'triaged', 'in_progress', 'waiting_on_human', 'pending_budget', 'root_cause_unknown',
        'scheduled', 'reopened', 'resolved', 'resolved_disputed', 'rejected')),
    to_state      TEXT        NOT NULL CHECK (to_state IN (
        'new', 'triaged', 'in_progress', 'waiting_on_human', 'pending_budget', 'root_cause_unknown',
        'scheduled', 'reopened', 'resolved', 'resolved_disputed', 'rejected')),
    actor_subject TEXT        NOT NULL,
    actor_name    TEXT        NOT NULL,
    actor_role    TEXT        NOT NULL CHECK (actor_role IN ('agent', 'requester')),
    created_at    TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS ticket_state_change_ticket ON ticket_state_change (ticket_number, created_at, id);
CREATE INDEX IF NOT EXISTS ticket_state_change_actor ON ticket_state_change (actor_subject, created_at);
