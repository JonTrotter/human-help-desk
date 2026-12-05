-- CHG-036 (SPEC-006, AC-006-73; SPEC-010, AC-010-13): suggested fixes are the ledger's `suggest` use case. The row
-- holds no text (AC-006-77). Safe to replay (AC-001-18).
ALTER TABLE llm_usage DROP CONSTRAINT IF EXISTS llm_usage_use_case_check;
ALTER TABLE llm_usage ADD CONSTRAINT llm_usage_use_case_check CHECK (use_case IN ('chat', 'moderation', 'seed', 'suggest'));
