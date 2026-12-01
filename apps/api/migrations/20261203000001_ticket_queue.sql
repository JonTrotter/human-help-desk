-- SPEC-006 (CHG-010): the Ticket Queue. Safe to replay (AC-001-18).

-- Staff see every ticket, newest first (AC-006-12). Users use ticket_author_created_idx.
CREATE INDEX IF NOT EXISTS ticket_created_idx ON ticket (created_at);
