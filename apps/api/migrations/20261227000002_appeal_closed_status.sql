-- CHG-061 (SPEC-009, AC-009-79): an appeal of an edit that a take-down closes is `closed`, not decided on its
-- merits. It doesn't use up the item's one appeal, and it reopens if an appeal of the take-down publishes the item
-- again. A new file, so no applied migration changes. Safe to replay (AC-001-18).

ALTER TABLE moderation_appeal DROP CONSTRAINT IF EXISTS moderation_appeal_status_check;
ALTER TABLE moderation_appeal ADD CONSTRAINT moderation_appeal_status_check
    CHECK (status IN ('open', 'upheld', 'overturned', 'closed'));
