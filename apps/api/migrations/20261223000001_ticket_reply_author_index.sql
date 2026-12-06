-- SPEC-008 (CHG-053, AC-008-18): a persona's recent replies are read by author, newest first. Safe to replay
-- (AC-001-18). CHG-051 adds the same index under the same name with IF NOT EXISTS, so whichever runs second is a
-- no-op and the database ends with one index.
CREATE INDEX IF NOT EXISTS ticket_reply_author_created_idx ON ticket_reply (author_subject, created_at);
