-- Issue #86, L3 (SPEC-006, AC-006-67): `seed_run.ticket_number` is `ON DELETE SET NULL`, but the old check required a
-- `generated` run to keep its ticket number, so deleting a generated ticket failed. A finished run may lose it now.
-- Safe to replay (AC-001-18).
ALTER TABLE seed_run DROP CONSTRAINT IF EXISTS seed_run_generated_has_ticket;
ALTER TABLE seed_run ADD CONSTRAINT seed_run_generated_has_ticket
    CHECK (outcome IS DISTINCT FROM 'generated' OR ticket_number IS NOT NULL OR finished_at IS NOT NULL);
