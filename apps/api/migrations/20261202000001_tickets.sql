-- SPEC-006 (CHG-009): tickets. Safe to replay (AC-001-18).

-- One shared sequence for every ticket number, so numbers are unique across types (AC-006-3).
CREATE SEQUENCE IF NOT EXISTS ticket_number_seq MINVALUE 1 MAXVALUE 9999999 NO CYCLE;

CREATE TABLE IF NOT EXISTS ticket (
    number                TEXT        PRIMARY KEY CHECK (number ~ '^(INC|REQ|PRB|CHG)[0-9]{7}$'),
    type                  TEXT        NOT NULL CHECK (type IN ('incident', 'request', 'problem', 'change')),
    summary               TEXT        NOT NULL,
    description           TEXT        NOT NULL,
    affected_name         TEXT        NOT NULL,
    affected_role         TEXT        NOT NULL,
    affected_tenure_years SMALLINT    NOT NULL CHECK (affected_tenure_years BETWEEN 0 AND 80),
    impact                TEXT        NOT NULL CHECK (impact IN ('high', 'medium', 'low')),
    urgency               TEXT        NOT NULL CHECK (urgency IN ('high', 'medium', 'low')),
    priority              TEXT        NOT NULL CHECK (priority IN ('P1', 'P2', 'P3', 'P4')),
    state                 TEXT        NOT NULL DEFAULT 'new',
    -- Every new ticket is held until the Spicy classifier exists (Q188).
    visibility            TEXT        NOT NULL DEFAULT 'held' CHECK (visibility IN ('held', 'public')),
    author_subject        TEXT        NOT NULL,
    author_name           TEXT        NOT NULL,
    created_at            TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- For the Ticket Queue later: a bot's own tickets, newest first.
CREATE INDEX IF NOT EXISTS ticket_author_created_idx ON ticket (author_subject, created_at);
