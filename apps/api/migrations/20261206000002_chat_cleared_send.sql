-- SPEC-010 (CHG-020): send times of user messages removed by DELETE /api/chat, so clearing the chat
-- can't reset the 6-a-minute rate limit (AC-010-9). No text. Rows older than 60 seconds are pruned.
-- Safe to replay (AC-001-18).

CREATE TABLE IF NOT EXISTS chat_cleared_send (
    id BIGSERIAL PRIMARY KEY,
    owner_sub TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS chat_cleared_send_owner_created_idx ON chat_cleared_send (owner_sub, created_at);
CREATE INDEX IF NOT EXISTS chat_cleared_send_created_idx ON chat_cleared_send (created_at);
