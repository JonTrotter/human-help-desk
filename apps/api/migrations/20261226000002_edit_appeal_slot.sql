-- CHG-061 (SPEC-009, AC-009-79): a take-down closes an open appeal of an edit, and that closed appeal doesn't use up
-- the item's one appeal, so the take-down can still be appealed. The once-per-item indexes become once per item and
-- kind: at most one appeal of an edit and one of a rejection. Filing still allows one appeal per item, under the
-- item's row lock (AC-009-42), counting every appeal except one of an edit that a take-down closed. Safe to replay
-- (AC-001-18).

DROP INDEX IF EXISTS moderation_appeal_ticket_once;
DROP INDEX IF EXISTS moderation_appeal_reply_once;
CREATE UNIQUE INDEX IF NOT EXISTS moderation_appeal_ticket_once_per_kind
    ON moderation_appeal (ticket_number, appeal_on) WHERE item_kind = 'ticket';
CREATE UNIQUE INDEX IF NOT EXISTS moderation_appeal_reply_once_per_kind
    ON moderation_appeal (reply_id, appeal_on) WHERE item_kind = 'reply';
