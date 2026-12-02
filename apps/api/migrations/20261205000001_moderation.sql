-- SPEC-009 (CHG-019): moderation status, verdicts and decisions. Safe to replay (AC-001-18): every step is guarded.

-- Status columns replace `visibility` on tickets and replies (AC-009-5). Backfill (AC-009-10): held -> pending,
-- public -> published, so the worker classifies every existing item oldest first.
DO $$
DECLARE t TEXT;
BEGIN
    FOREACH t IN ARRAY ARRAY['ticket', 'ticket_reply'] LOOP
        IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                       WHERE table_schema = current_schema() AND table_name = t AND column_name = 'moderation_status') THEN
            EXECUTE format('ALTER TABLE %I
                ADD COLUMN moderation_status TEXT NOT NULL DEFAULT ''pending''
                    CHECK (moderation_status IN (''pending'', ''published'', ''held'', ''rejected'')),
                ADD COLUMN moderation_attempts SMALLINT NOT NULL DEFAULT 0,
                ADD COLUMN moderation_retry_at TIMESTAMPTZ NOT NULL DEFAULT now(),
                ADD COLUMN moderation_decided_at TIMESTAMPTZ', t);
        END IF;
        IF EXISTS (SELECT 1 FROM information_schema.columns
                   WHERE table_schema = current_schema() AND table_name = t AND column_name = 'visibility') THEN
            EXECUTE format('UPDATE %I SET moderation_status = CASE visibility WHEN ''public'' THEN ''published'' ELSE ''pending'' END,
                                         moderation_attempts = 0, moderation_retry_at = now()', t);
            EXECUTE format('ALTER TABLE %I DROP COLUMN visibility', t);
        END IF;
    END LOOP;
END $$;

-- The worker's claim, the Spicy box and the Employee scope.
CREATE INDEX IF NOT EXISTS ticket_moderation_due_idx ON ticket (moderation_retry_at) WHERE moderation_status = 'pending';
CREATE INDEX IF NOT EXISTS ticket_reply_moderation_due_idx ON ticket_reply (moderation_retry_at) WHERE moderation_status = 'pending';
CREATE INDEX IF NOT EXISTS ticket_moderation_held_idx ON ticket (created_at) WHERE moderation_status = 'held';
CREATE INDEX IF NOT EXISTS ticket_reply_moderation_held_idx ON ticket_reply (created_at) WHERE moderation_status = 'held';
CREATE INDEX IF NOT EXISTS ticket_moderation_status_created_idx ON ticket (moderation_status, created_at);

-- One row per verdict (AC-009-8). Never updated or deleted by the app.
CREATE TABLE IF NOT EXISTS moderation_verdict (
    id                 BIGINT      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    item_kind          TEXT        NOT NULL CHECK (item_kind IN ('ticket', 'reply')),
    ticket_number      TEXT        REFERENCES ticket (number) ON DELETE CASCADE,
    reply_id           BIGINT      REFERENCES ticket_reply (id) ON DELETE CASCADE,
    content_sha256     TEXT        NOT NULL CHECK (content_sha256 ~ '^[0-9a-f]{64}$'),
    backend            TEXT        NOT NULL,
    model              TEXT        NOT NULL,
    rubric_version     TEXT        NOT NULL,
    scores             JSONB       NOT NULL,
    thresholds_version TEXT        NOT NULL,
    outcome            TEXT        NOT NULL CHECK (outcome IN ('publish', 'hold', 'reject')),
    reasons            JSONB       NOT NULL,
    latency_ms         INTEGER     NOT NULL CHECK (latency_ms >= 0),
    created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK ((item_kind = 'ticket' AND ticket_number IS NOT NULL AND reply_id IS NULL)
        OR (item_kind = 'reply' AND reply_id IS NOT NULL AND ticket_number IS NULL))
);
CREATE INDEX IF NOT EXISTS moderation_verdict_ticket_idx ON moderation_verdict (ticket_number);
CREATE INDEX IF NOT EXISTS moderation_verdict_reply_idx ON moderation_verdict (reply_id);
CREATE INDEX IF NOT EXISTS moderation_verdict_created_idx ON moderation_verdict (created_at);

-- One row per Moderator decision (AC-009-13): the item's human label. Never updated or deleted by the app.
CREATE TABLE IF NOT EXISTS moderation_decision (
    id                BIGINT      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    item_kind         TEXT        NOT NULL CHECK (item_kind IN ('ticket', 'reply')),
    ticket_number     TEXT        REFERENCES ticket (number) ON DELETE CASCADE,
    reply_id          BIGINT      REFERENCES ticket_reply (id) ON DELETE CASCADE,
    content_sha256    TEXT        NOT NULL CHECK (content_sha256 ~ '^[0-9a-f]{64}$'),
    verdict_id        BIGINT      REFERENCES moderation_verdict (id),
    moderator_subject TEXT        NOT NULL,
    moderator_name    TEXT        NOT NULL,
    decision          TEXT        NOT NULL CHECK (decision IN ('approve', 'reject')),
    note              TEXT        CHECK (note IS NULL OR char_length(note) BETWEEN 1 AND 280),
    created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK ((item_kind = 'ticket' AND ticket_number IS NOT NULL AND reply_id IS NULL)
        OR (item_kind = 'reply' AND reply_id IS NOT NULL AND ticket_number IS NULL))
);
CREATE INDEX IF NOT EXISTS moderation_decision_ticket_idx ON moderation_decision (ticket_number);
CREATE INDEX IF NOT EXISTS moderation_decision_reply_idx ON moderation_decision (reply_id);
CREATE INDEX IF NOT EXISTS moderation_decision_verdict_idx ON moderation_decision (verdict_id);
CREATE INDEX IF NOT EXISTS moderation_decision_created_idx ON moderation_decision (created_at);
