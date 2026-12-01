-- SPEC-003 (CHG-006): every login deletes expired attempts and sessions (AC-003-3, AC-003-6).
-- These indexes keep those deletes cheap. Safe to replay (AC-001-18).
CREATE INDEX IF NOT EXISTS auth_login_created_at ON auth_login (created_at);
CREATE INDEX IF NOT EXISTS auth_session_created_at ON auth_session (created_at);
CREATE INDEX IF NOT EXISTS auth_session_last_seen_at ON auth_session (last_seen_at);
