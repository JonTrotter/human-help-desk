-- CHG-044 follow-up (SPEC-006, AC-006-97): make sure `ticket_reply` in THIS schema has the never-public CHECK.
-- 20261219000001 skipped the ADD when any constraint of that name existed anywhere in the database. pg_constraint
-- is database-wide, so with one schema per test (db.rs), another test's schema could make it skip here. This
-- checks by table instead. Production has a single schema, so it already has the constraint. Safe to replay.
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'ticket_reply_internal_not_public_check'
          AND conrelid = 'ticket_reply'::regclass
    ) THEN
        ALTER TABLE ticket_reply
            ADD CONSTRAINT ticket_reply_internal_not_public_check CHECK (NOT (internal AND is_public));
    END IF;
END $$;
