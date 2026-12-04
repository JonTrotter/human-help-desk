-- CHG-027 (SPEC-009, AC-009-43): moderation appeals. An author can appeal a rejected or taken-down ticket or reply
-- once. Safe to replay (AC-001-18).

CREATE TABLE IF NOT EXISTS moderation_appeal (
    id                   BIGSERIAL   PRIMARY KEY,
    item_kind            TEXT        NOT NULL CHECK (item_kind IN ('ticket', 'reply')),
    ticket_number        TEXT        REFERENCES ticket (number) ON DELETE CASCADE,
    reply_id             BIGINT      REFERENCES ticket_reply (id) ON DELETE CASCADE,
    author_subject       TEXT        NOT NULL,
    author_name          TEXT        NOT NULL,
    reason               TEXT        NOT NULL,
    reason_purged_at     TIMESTAMPTZ,
    appealed_decision_id BIGINT      REFERENCES moderation_decision (id),
    status               TEXT        NOT NULL CHECK (status IN ('open', 'upheld', 'overturned')),
    created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
    decided_at           TIMESTAMPTZ,
    decision_id          BIGINT      REFERENCES moderation_decision (id),
    CHECK ((item_kind = 'ticket' AND ticket_number IS NOT NULL AND reply_id IS NULL)
        OR (item_kind = 'reply' AND reply_id IS NOT NULL AND ticket_number IS NULL)),
    -- An empty reason exists only once purged (AC-009-47).
    CONSTRAINT moderation_appeal_reason_check
        CHECK (char_length(reason) BETWEEN 1 AND 280 OR (reason = '' AND reason_purged_at IS NOT NULL)),
    -- The outcome is set exactly when the appeal is decided.
    CONSTRAINT moderation_appeal_outcome_check
        CHECK ((status = 'open') = (decided_at IS NULL) AND (status = 'open') = (decision_id IS NULL))
);

-- Once per item, ever.
CREATE UNIQUE INDEX IF NOT EXISTS moderation_appeal_ticket_once ON moderation_appeal (ticket_number) WHERE item_kind = 'ticket';
CREATE UNIQUE INDEX IF NOT EXISTS moderation_appeal_reply_once ON moderation_appeal (reply_id) WHERE item_kind = 'reply';
-- The Appeals view's list.
CREATE INDEX IF NOT EXISTS moderation_appeal_open_idx ON moderation_appeal (created_at, id) WHERE status = 'open';

-- An open appeal sits only on rejected text that still exists, and pauses its purge.
ALTER TABLE ticket ADD COLUMN IF NOT EXISTS appeal_open BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE ticket_reply ADD COLUMN IF NOT EXISTS appeal_open BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE ticket DROP CONSTRAINT IF EXISTS ticket_appeal_open_check;
ALTER TABLE ticket ADD CONSTRAINT ticket_appeal_open_check
    CHECK (NOT appeal_open OR (moderation_status = 'rejected' AND content_purged_at IS NULL));
ALTER TABLE ticket_reply DROP CONSTRAINT IF EXISTS ticket_reply_appeal_open_check;
ALTER TABLE ticket_reply ADD CONSTRAINT ticket_reply_appeal_open_check
    CHECK (NOT appeal_open OR (moderation_status = 'rejected' AND content_purged_at IS NULL));

-- Appeal outcomes are decision rows too: eval labels like the others (AC-009-13).
ALTER TABLE moderation_decision DROP CONSTRAINT IF EXISTS moderation_decision_decision_check;
ALTER TABLE moderation_decision ADD CONSTRAINT moderation_decision_decision_check
    CHECK (decision IN ('approve', 'reject', 'make_public', 'take_down', 'appeal_overturn', 'appeal_uphold'));
