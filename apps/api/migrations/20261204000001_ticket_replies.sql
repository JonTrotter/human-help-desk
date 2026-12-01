-- SPEC-006 (CHG-015): ticket replies. Safe to replay (AC-001-18).

-- Every reply is held until moderation exists (Q188, Q203). Author, role and time come from the server (AC-006-22).
CREATE TABLE IF NOT EXISTS ticket_reply (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    ticket_number TEXT NOT NULL REFERENCES ticket (number) ON DELETE CASCADE,
    body TEXT NOT NULL CHECK (char_length(body) BETWEEN 1 AND 2000),
    author_subject TEXT NOT NULL,
    author_name TEXT NOT NULL,
    author_role TEXT NOT NULL CHECK (author_role IN ('requester', 'agent')),
    visibility TEXT NOT NULL DEFAULT 'held' CHECK (visibility IN ('held', 'public')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- The ordered read on Ticket Detail and the 200-reply count (AC-006-23, AC-006-24).
CREATE INDEX IF NOT EXISTS ticket_reply_ticket_created_idx ON ticket_reply (ticket_number, created_at, id);
