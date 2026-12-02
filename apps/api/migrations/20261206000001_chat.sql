-- SPEC-010 (CHG-020): private help desk chat and the LLM spend ledger. Safe to replay (AC-001-18).

CREATE TABLE IF NOT EXISTS chat_conversation (
    id BIGSERIAL PRIMARY KEY,
    owner_sub TEXT NOT NULL UNIQUE,
    persona TEXT NOT NULL CHECK (persona IN ('tessellate', 'gpt-ish-7', 'pagerette', 'backlog-bram')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    last_message_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS chat_conversation_last_message_idx ON chat_conversation (last_message_at);

CREATE TABLE IF NOT EXISTS chat_message (
    id BIGSERIAL PRIMARY KEY,
    conversation_id BIGINT NOT NULL REFERENCES chat_conversation ON DELETE CASCADE,
    owner_sub TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('user', 'agent')),
    body TEXT NOT NULL CHECK (char_length(body) <= 8000),
    status TEXT NOT NULL CHECK (status IN ('complete', 'streaming', 'stopped', 'failed', 'refused')),
    refusal TEXT CHECK (refusal IN ('user_daily', 'paused')),
    prompt_version TEXT,
    backend TEXT,
    model TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    completed_at TIMESTAMPTZ,
    CHECK ((refusal IS NULL) OR (status = 'refused'))
);
CREATE UNIQUE INDEX IF NOT EXISTS chat_message_one_stream_idx ON chat_message (owner_sub) WHERE status = 'streaming';
CREATE INDEX IF NOT EXISTS chat_message_user_rate_idx ON chat_message (owner_sub, created_at) WHERE role = 'user';
CREATE INDEX IF NOT EXISTS chat_message_conversation_idx ON chat_message (conversation_id, id);

CREATE TABLE IF NOT EXISTS llm_usage (
    id BIGSERIAL PRIMARY KEY,
    owner_sub TEXT,
    use_case TEXT NOT NULL CHECK (use_case IN ('chat')),
    backend TEXT NOT NULL,
    model TEXT NOT NULL,
    message_id BIGINT REFERENCES chat_message ON DELETE SET NULL,
    status TEXT NOT NULL CHECK (status IN ('reserved', 'settled')),
    reserved_micros BIGINT NOT NULL CHECK (reserved_micros >= 0),
    cost_micros BIGINT CHECK (cost_micros >= 0),
    tokens_in INTEGER,
    tokens_out INTEGER,
    usage_source TEXT CHECK (usage_source IN ('provider', 'reserved')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    settled_at TIMESTAMPTZ,
    CHECK (status = 'reserved' OR (cost_micros IS NOT NULL AND usage_source IS NOT NULL AND settled_at IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS llm_usage_created_idx ON llm_usage (created_at);
CREATE INDEX IF NOT EXISTS llm_usage_owner_created_idx ON llm_usage (owner_sub, created_at);
