-- CHG-029 (AC-010-7, AC-010-13): two chat screen refusals, and ledger rows settled with no provider call.
-- Safe to replay (AC-001-18).
ALTER TABLE chat_message DROP CONSTRAINT IF EXISTS chat_message_refusal_check;
ALTER TABLE chat_message ADD CONSTRAINT chat_message_refusal_check
    CHECK (refusal IN ('user_daily', 'paused', 'screened', 'withheld'));
ALTER TABLE llm_usage DROP CONSTRAINT IF EXISTS llm_usage_usage_source_check;
ALTER TABLE llm_usage ADD CONSTRAINT llm_usage_usage_source_check CHECK (usage_source IN ('provider', 'reserved', 'none'));
