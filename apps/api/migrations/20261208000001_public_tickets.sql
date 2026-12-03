-- SPEC-009 (CHG-022): the public flag on tickets and replies, and the Make Public and Take Down decisions.
-- Safe to replay (AC-001-18, AC-009-25): every step is guarded.

ALTER TABLE ticket ADD COLUMN IF NOT EXISTS is_public BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE ticket_reply ADD COLUMN IF NOT EXISTS is_public BOOLEAN NOT NULL DEFAULT false;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'ticket'::regclass AND conname = 'ticket_is_public_published_check') THEN
        ALTER TABLE ticket ADD CONSTRAINT ticket_is_public_published_check
            CHECK (NOT is_public OR moderation_status = 'published');
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'ticket_reply'::regclass AND conname = 'ticket_reply_is_public_published_check') THEN
        ALTER TABLE ticket_reply ADD CONSTRAINT ticket_reply_is_public_published_check
            CHECK (NOT is_public OR moderation_status = 'published');
    END IF;
END $$;

-- Backfill: only Moderator-approved items become public. Every other published item was published by the
-- `fake` backend, which never makes anything public (Q257).
UPDATE ticket t SET is_public = true
WHERE t.moderation_status = 'published' AND NOT t.is_public
  AND EXISTS (SELECT 1 FROM moderation_decision d
              WHERE d.item_kind = 'ticket' AND d.ticket_number = t.number AND d.decision = 'approve');
UPDATE ticket_reply r SET is_public = true
WHERE r.moderation_status = 'published' AND NOT r.is_public
  AND EXISTS (SELECT 1 FROM moderation_decision d
              WHERE d.item_kind = 'reply' AND d.reply_id = r.id AND d.decision = 'approve');

CREATE INDEX IF NOT EXISTS ticket_public_created_idx ON ticket (created_at) WHERE is_public;
CREATE INDEX IF NOT EXISTS ticket_reply_public_idx ON ticket_reply (ticket_number, created_at, id) WHERE is_public;

-- Decision rows may record make_public and take_down (AC-009-29). Postgres named the inline check
-- moderation_decision_decision_check.
ALTER TABLE moderation_decision DROP CONSTRAINT IF EXISTS moderation_decision_decision_check;
ALTER TABLE moderation_decision ADD CONSTRAINT moderation_decision_decision_check
    CHECK (decision IN ('approve', 'reject', 'make_public', 'take_down'));
