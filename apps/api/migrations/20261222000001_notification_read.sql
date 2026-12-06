-- SPEC-014 (CHG-051): which notifications each account has read (AC-014-6). Safe to replay (AC-001-18).
-- Notifications themselves aren't stored: the feed is worked out from `ticket_state_change`, `ticket_reply` and
-- `moderation_decision` on each request (AC-014-1). A read row has no foreign key (its source is one of three
-- tables); it's pruned 30 days after `read_at` by the read routes, and deleted by erasure (AC-003-45).
CREATE TABLE IF NOT EXISTS notification_read (
    subject   TEXT        NOT NULL,
    item_kind TEXT        NOT NULL CHECK (item_kind IN ('state', 'reply', 'decision')),
    item_id   BIGINT      NOT NULL,
    read_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (subject, item_kind, item_id)
);
CREATE INDEX IF NOT EXISTS notification_read_read_at_idx ON notification_read (read_at);

-- Decisions on your replies and notes start from your own replies.
CREATE INDEX IF NOT EXISTS ticket_reply_author_created_idx ON ticket_reply (author_subject, created_at);
