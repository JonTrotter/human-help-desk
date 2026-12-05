-- CHG-035 (SPEC-006, AC-006-67; SPEC-010, AC-010-13): the scheduled seed generator's runs, one per 6-hour UTC slot,
-- and the ledger's `seed` use case. No column holds an account's subject. Safe to replay (AC-001-18).
CREATE TABLE IF NOT EXISTS seed_run (
    id             BIGSERIAL PRIMARY KEY,
    slot           TIMESTAMPTZ NOT NULL UNIQUE,
    status         TEXT NOT NULL CHECK (status IN ('running', 'finished')),
    outcome        TEXT CHECK (outcome IN ('generated', 'backlog', 'over_budget', 'llm_error', 'invalid_output', 'crashed', 'db_error')),
    prompt_version TEXT NOT NULL,
    ticket_number  TEXT REFERENCES ticket (number) ON DELETE SET NULL,
    usage_id       BIGINT REFERENCES llm_usage (id) ON DELETE SET NULL,
    started_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    finished_at    TIMESTAMPTZ,
    CONSTRAINT seed_run_outcome_when_finished CHECK ((status = 'running') = (outcome IS NULL)),
    CONSTRAINT seed_run_generated_has_ticket CHECK (outcome IS DISTINCT FROM 'generated' OR ticket_number IS NOT NULL)
);

ALTER TABLE llm_usage DROP CONSTRAINT IF EXISTS llm_usage_use_case_check;
ALTER TABLE llm_usage ADD CONSTRAINT llm_usage_use_case_check CHECK (use_case IN ('chat', 'moderation', 'seed'));
