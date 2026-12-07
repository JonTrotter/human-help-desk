-- SPEC-014 (CHG-058): notifications for the assignee (AC-014-12). Safe to replay (AC-001-18).

-- For a take, who held the ticket just before it (null when it was unassigned); for a release, always null.
-- Written by the assignee route under the ticket's row lock; erasure turns it into `system:deleted`. Never serialized.
ALTER TABLE ticket_assignment_change ADD COLUMN IF NOT EXISTS from_subject TEXT;

-- Backfill: a take whose previous change on the same ticket (by created_at, then id) is a take took it from that
-- take's actor. Re-running writes the same values, and only to rows still null.
UPDATE ticket_assignment_change c SET from_subject = p.actor_subject
FROM (
    SELECT id, lag(action) OVER w AS prev_action, lag(actor_subject) OVER w AS actor_subject
    FROM ticket_assignment_change
    WINDOW w AS (PARTITION BY ticket_number ORDER BY created_at, id)
) p
WHERE p.id = c.id AND c.action = 'take' AND p.prev_action = 'take' AND c.from_subject IS NULL;

CREATE INDEX IF NOT EXISTS ticket_assignment_change_from ON ticket_assignment_change (from_subject, created_at)
    WHERE from_subject IS NOT NULL;

-- Read marks may now be on `assignment` items too.
ALTER TABLE notification_read DROP CONSTRAINT IF EXISTS notification_read_item_kind_check;
ALTER TABLE notification_read ADD CONSTRAINT notification_read_item_kind_check
    CHECK (item_kind IN ('state', 'reply', 'decision', 'assignment'));
