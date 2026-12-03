-- CHG-024 (SPEC-006, AC-006-54): demo tickets carry the key of their entry in tickets/demo.rs, so seeding can skip
-- entries already stored. On a replay the whole clause, constraint included, is skipped.
ALTER TABLE ticket ADD COLUMN IF NOT EXISTS seed_key TEXT UNIQUE;
