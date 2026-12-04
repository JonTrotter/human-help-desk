-- CHG-029 (AC-010-37): whether an agent message's input screen passed and the provider was called, so a user
-- message is sent again as history only when it was screened. Older rows are false: their `failed` replies'
-- user messages are left out. Safe to replay (AC-001-18).
ALTER TABLE chat_message ADD COLUMN IF NOT EXISTS screen_in_passed BOOLEAN NOT NULL DEFAULT false;
