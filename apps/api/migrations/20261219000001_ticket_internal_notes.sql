-- CHG-044: internal notes on tickets (SPEC-006, AC-006-97). A note is a `ticket_reply` row with `internal = true`,
-- so moderation, appeals, retention, export and erasure all cover it. A note is never public; the CHECK is the
-- backstop, and every path that sets `is_public` also writes `AND NOT internal` (AC-006-101). Safe to replay.
ALTER TABLE ticket_reply ADD COLUMN IF NOT EXISTS internal BOOLEAN NOT NULL DEFAULT false;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ticket_reply_internal_not_public_check') THEN
        ALTER TABLE ticket_reply
            ADD CONSTRAINT ticket_reply_internal_not_public_check CHECK (NOT (internal AND is_public));
    END IF;
END $$;
