-- CHG-028 (AC-010-13, AC-009-66): the spend ledger also records moderation calls. Safe to replay (AC-001-18).
ALTER TABLE llm_usage DROP CONSTRAINT IF EXISTS llm_usage_use_case_check;
ALTER TABLE llm_usage ADD CONSTRAINT llm_usage_use_case_check CHECK (use_case IN ('chat', 'moderation'));
