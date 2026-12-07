-- CHG-061 (SPEC-009, AC-009-79): an item gets one appeal of each kind (Q611): one of its edit and one of its
-- rejection or take-down, so a take-down that closes an open appeal of the edit can still be appealed. The
-- once-per-item indexes become once per item and kind. Filing counts only the item's appeals of the kind it's
-- filing, under the item's row lock (AC-009-42). Safe to replay (AC-001-18).

DROP INDEX IF EXISTS moderation_appeal_ticket_once;
DROP INDEX IF EXISTS moderation_appeal_reply_once;
CREATE UNIQUE INDEX IF NOT EXISTS moderation_appeal_ticket_once_per_kind
    ON moderation_appeal (ticket_number, appeal_on) WHERE item_kind = 'ticket';
CREATE UNIQUE INDEX IF NOT EXISTS moderation_appeal_reply_once_per_kind
    ON moderation_appeal (reply_id, appeal_on) WHERE item_kind = 'reply';
