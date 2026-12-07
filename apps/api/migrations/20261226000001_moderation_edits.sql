-- CHG-061 (SPEC-009, AC-009-75): Moderation edits. A Moderator can publish a held ticket or reply with parts of
-- its text replaced by [removed]; the original is kept aside for 30 days. Safe to replay (AC-001-18).

CREATE TABLE IF NOT EXISTS moderation_edit (
    id                   BIGSERIAL   PRIMARY KEY,
    item_kind            TEXT        NOT NULL CHECK (item_kind IN ('ticket', 'reply')),
    ticket_number        TEXT        REFERENCES ticket (number) ON DELETE CASCADE,
    reply_id             BIGINT      REFERENCES ticket_reply (id) ON DELETE CASCADE,
    decision_id          BIGINT      NOT NULL REFERENCES moderation_decision (id),
    moderator_subject    TEXT        NOT NULL,
    moderator_name       TEXT        NOT NULL,
    reason               TEXT        NOT NULL CHECK (reason IN ('personal_data', 'content_policy')),
    original_summary     TEXT,
    original_description TEXT,
    original_body        TEXT,
    original_sha256      TEXT        NOT NULL CHECK (original_sha256 ~ '^[0-9a-f]{64}$'),
    edited_sha256        TEXT        NOT NULL CHECK (edited_sha256 ~ '^[0-9a-f]{64}$'),
    created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
    retain_from          TIMESTAMPTZ NOT NULL,
    original_purged_at   TIMESTAMPTZ,
    restored_at          TIMESTAMPTZ,
    CONSTRAINT moderation_edit_item_check
        CHECK ((item_kind = 'ticket' AND ticket_number IS NOT NULL AND reply_id IS NULL
                AND original_summary IS NOT NULL AND original_description IS NOT NULL AND original_body IS NULL)
            OR (item_kind = 'reply' AND reply_id IS NOT NULL AND ticket_number IS NULL
                AND original_body IS NOT NULL AND original_summary IS NULL AND original_description IS NULL)),
    -- The original is non-empty until it's purged, and '' once it is.
    CONSTRAINT moderation_edit_original_check
        CHECK (CASE WHEN original_purged_at IS NULL
                    THEN coalesce(original_summary, 'x') <> '' AND coalesce(original_description, 'x') <> ''
                         AND coalesce(original_body, 'x') <> ''
                    ELSE coalesce(original_summary, '') = '' AND coalesce(original_description, '') = ''
                         AND coalesce(original_body, '') = '' END)
);

-- An item is held at most once, so it's edited at most once.
CREATE UNIQUE INDEX IF NOT EXISTS moderation_edit_ticket_once ON moderation_edit (ticket_number) WHERE item_kind = 'ticket';
CREATE UNIQUE INDEX IF NOT EXISTS moderation_edit_reply_once ON moderation_edit (reply_id) WHERE item_kind = 'reply';
-- The rate limit's count, and the purge's claim.
CREATE INDEX IF NOT EXISTS moderation_edit_moderator_idx ON moderation_edit (moderator_subject, created_at);
CREATE INDEX IF NOT EXISTS moderation_edit_retain_idx ON moderation_edit (retain_from) WHERE original_purged_at IS NULL;

ALTER TABLE ticket ADD COLUMN IF NOT EXISTS moderator_edited_at TIMESTAMPTZ;
ALTER TABLE ticket_reply ADD COLUMN IF NOT EXISTS moderator_edited_at TIMESTAMPTZ;
-- An edited item is published, or rejected after a take-down.
ALTER TABLE ticket DROP CONSTRAINT IF EXISTS ticket_moderator_edited_check;
ALTER TABLE ticket ADD CONSTRAINT ticket_moderator_edited_check
    CHECK (moderator_edited_at IS NULL OR moderation_status IN ('published', 'rejected'));
ALTER TABLE ticket_reply DROP CONSTRAINT IF EXISTS ticket_reply_moderator_edited_check;
ALTER TABLE ticket_reply ADD CONSTRAINT ticket_reply_moderator_edited_check
    CHECK (moderator_edited_at IS NULL OR moderation_status IN ('published', 'rejected'));

-- An appeal can also be open on an edited, published item (AC-009-79).
ALTER TABLE ticket DROP CONSTRAINT IF EXISTS ticket_appeal_open_check;
ALTER TABLE ticket ADD CONSTRAINT ticket_appeal_open_check
    CHECK (NOT appeal_open OR (moderation_status = 'rejected' AND content_purged_at IS NULL)
           OR (moderation_status = 'published' AND moderator_edited_at IS NOT NULL));
ALTER TABLE ticket_reply DROP CONSTRAINT IF EXISTS ticket_reply_appeal_open_check;
ALTER TABLE ticket_reply ADD CONSTRAINT ticket_reply_appeal_open_check
    CHECK (NOT appeal_open OR (moderation_status = 'rejected' AND content_purged_at IS NULL)
           OR (moderation_status = 'published' AND moderator_edited_at IS NOT NULL));

ALTER TABLE moderation_appeal ADD COLUMN IF NOT EXISTS appeal_on TEXT NOT NULL DEFAULT 'rejection';
ALTER TABLE moderation_appeal DROP CONSTRAINT IF EXISTS moderation_appeal_on_check;
ALTER TABLE moderation_appeal ADD CONSTRAINT moderation_appeal_on_check CHECK (appeal_on IN ('rejection', 'edit'));

ALTER TABLE moderation_decision DROP CONSTRAINT IF EXISTS moderation_decision_decision_check;
ALTER TABLE moderation_decision ADD CONSTRAINT moderation_decision_decision_check
    CHECK (decision IN ('approve', 'reject', 'make_public', 'take_down', 'appeal_overturn', 'appeal_uphold',
                        'edit_approve', 'appeal_restore', 'appeal_keep'));
