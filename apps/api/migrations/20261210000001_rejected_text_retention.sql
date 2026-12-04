-- CHG-026 (SPEC-009, AC-009-36): rejected text retention. Rejected tickets, replies and KB revisions have their
-- text deleted in place 30 days after the decision; `content_purged_at` records when. Safe to replay (AC-001-18).

ALTER TABLE ticket ADD COLUMN IF NOT EXISTS content_purged_at TIMESTAMPTZ;
ALTER TABLE ticket_reply ADD COLUMN IF NOT EXISTS content_purged_at TIMESTAMPTZ;
ALTER TABLE kb_revision ADD COLUMN IF NOT EXISTS content_purged_at TIMESTAMPTZ;

-- Only a rejected row can be purged, so a purge that targets anything else fails instead of deleting.
ALTER TABLE ticket DROP CONSTRAINT IF EXISTS ticket_content_purged_check;
ALTER TABLE ticket ADD CONSTRAINT ticket_content_purged_check
    CHECK (content_purged_at IS NULL OR moderation_status = 'rejected');
ALTER TABLE ticket_reply DROP CONSTRAINT IF EXISTS ticket_reply_content_purged_check;
ALTER TABLE ticket_reply ADD CONSTRAINT ticket_reply_content_purged_check
    CHECK (content_purged_at IS NULL OR moderation_status = 'rejected');
ALTER TABLE kb_revision DROP CONSTRAINT IF EXISTS kb_revision_content_purged_check;
ALTER TABLE kb_revision ADD CONSTRAINT kb_revision_content_purged_check
    CHECK (content_purged_at IS NULL OR status = 'rejected');

-- An empty reply body exists only on a purged reply.
ALTER TABLE ticket_reply DROP CONSTRAINT IF EXISTS ticket_reply_body_check;
ALTER TABLE ticket_reply ADD CONSTRAINT ticket_reply_body_check
    CHECK (char_length(body) BETWEEN 1 AND 2000 OR (content_purged_at IS NOT NULL AND body = ''));

-- The purge's claim: due rows, oldest decision first.
CREATE INDEX IF NOT EXISTS ticket_rejected_due_idx ON ticket (moderation_decided_at)
    WHERE moderation_status = 'rejected' AND content_purged_at IS NULL;
CREATE INDEX IF NOT EXISTS ticket_reply_rejected_due_idx ON ticket_reply (moderation_decided_at)
    WHERE moderation_status = 'rejected' AND content_purged_at IS NULL;
CREATE INDEX IF NOT EXISTS kb_revision_rejected_due_idx ON kb_revision (moderation_decided_at)
    WHERE status = 'rejected' AND content_purged_at IS NULL;

-- Every rejected item gets a clock. This only ever starts it late, never early.
UPDATE ticket SET moderation_decided_at = now() WHERE moderation_status = 'rejected' AND moderation_decided_at IS NULL;
UPDATE ticket_reply SET moderation_decided_at = now() WHERE moderation_status = 'rejected' AND moderation_decided_at IS NULL;
UPDATE kb_revision SET moderation_decided_at = now() WHERE status = 'rejected' AND moderation_decided_at IS NULL;
