-- SPEC-001 / SPEC-009 (CHG-021): KB revisions, drafts and moderated edits (AC-001-40, AC-009-8).
-- Safe to replay (AC-001-18): every step is guarded.

CREATE TABLE IF NOT EXISTS kb_revision (
    id                    BIGINT      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    article_id            INTEGER     NOT NULL REFERENCES kb_article (id) ON DELETE CASCADE,
    revision              INTEGER     CHECK (revision IS NULL OR revision > 0),
    base_revision_id      BIGINT      REFERENCES kb_revision (id),
    author_subject        TEXT        NOT NULL,
    author_name           TEXT        NOT NULL,
    title                 TEXT        NOT NULL DEFAULT '' CHECK (char_length(title) <= 120),
    category              TEXT        REFERENCES kb_category (slug),
    summary               TEXT        NOT NULL DEFAULT '' CHECK (char_length(summary) <= 280),
    applies_to            TEXT        NOT NULL DEFAULT '' CHECK (char_length(applies_to) <= 280),
    symptoms              TEXT        NOT NULL DEFAULT '' CHECK (char_length(symptoms) <= 4000),
    cause                 TEXT        NOT NULL DEFAULT '' CHECK (char_length(cause) <= 4000),
    resolution            TEXT        NOT NULL DEFAULT '' CHECK (char_length(resolution) <= 4000),
    note                  TEXT        CHECK (note IS NULL OR char_length(note) BETWEEN 1 AND 1000),
    status                TEXT        NOT NULL DEFAULT 'draft'
                                      CHECK (status IN ('draft', 'pending', 'held', 'published', 'rejected')),
    lock_version          INTEGER     NOT NULL DEFAULT 1,
    moderation_attempts   SMALLINT    NOT NULL DEFAULT 0,
    moderation_retry_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    moderation_decided_at TIMESTAMPTZ,
    created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
    submitted_at          TIMESTAMPTZ,
    published_at          TIMESTAMPTZ,
    CHECK ((status = 'draft') = (revision IS NULL)),
    CHECK (status = 'draft' OR category IS NOT NULL)
);
CREATE UNIQUE INDEX IF NOT EXISTS kb_revision_number_idx ON kb_revision (article_id, revision);
CREATE UNIQUE INDEX IF NOT EXISTS kb_revision_one_draft_idx ON kb_revision (article_id, author_subject) WHERE status = 'draft';
CREATE INDEX IF NOT EXISTS kb_revision_due_idx ON kb_revision (moderation_retry_at) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS kb_revision_held_idx ON kb_revision (submitted_at) WHERE status = 'held';
CREATE INDEX IF NOT EXISTS kb_revision_review_cap_idx ON kb_revision (author_subject) WHERE status IN ('pending', 'held');

ALTER TABLE kb_article
    ADD COLUMN IF NOT EXISTS live_revision_id   BIGINT REFERENCES kb_revision (id),
    ADD COLUMN IF NOT EXISTS created_by_subject TEXT;

-- Backfill: every article with no revision gets revision 1, published, as its live revision. Seed copy is ours
-- (Q141), so it isn't classified.
WITH seeded AS (
    INSERT INTO kb_revision (article_id, revision, author_subject, author_name, title, category, summary, applies_to,
                             symptoms, cause, resolution, note, status, submitted_at, published_at, created_at, updated_at)
    SELECT a.id, 1, 'system:seed', 'Help desk', a.title, a.category, a.summary, a.applies_to, a.symptoms, a.cause,
           a.resolution, NULLIF(a.note, ''), 'published', a.updated_at, a.updated_at, a.created_at, a.updated_at
    FROM kb_article a
    WHERE NOT EXISTS (SELECT 1 FROM kb_revision r WHERE r.article_id = a.id)
    RETURNING id, article_id
)
UPDATE kb_article a SET live_revision_id = s.id FROM seeded s WHERE a.id = s.article_id AND a.live_revision_id IS NULL;

-- The seed inserted explicit ids, so move the sequence past them (AC-001-40).
SELECT setval(pg_get_serial_sequence('kb_article', 'id'), GREATEST((SELECT max(id) FROM kb_article), 1));

-- A third moderation kind (AC-009-8, AC-009-13).
ALTER TABLE moderation_verdict ADD COLUMN IF NOT EXISTS kb_revision_id BIGINT REFERENCES kb_revision (id) ON DELETE CASCADE;
ALTER TABLE moderation_decision ADD COLUMN IF NOT EXISTS kb_revision_id BIGINT REFERENCES kb_revision (id) ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS moderation_verdict_kb_revision_idx ON moderation_verdict (kb_revision_id);
CREATE INDEX IF NOT EXISTS moderation_decision_kb_revision_idx ON moderation_decision (kb_revision_id);

-- Replace the kind and one-reference checks. CHG-019's were unnamed, so Postgres named them `<table>_item_kind_check`
-- and `<table>_check`; ours have their own names. Dropping by name keeps this safe to replay.
DO $$
DECLARE t TEXT;
BEGIN
    FOREACH t IN ARRAY ARRAY['moderation_verdict', 'moderation_decision'] LOOP
        EXECUTE format('ALTER TABLE %I DROP CONSTRAINT IF EXISTS %I', t, t || '_item_kind_check');
        EXECUTE format('ALTER TABLE %I DROP CONSTRAINT IF EXISTS %I', t, t || '_check');
        EXECUTE format('ALTER TABLE %I DROP CONSTRAINT IF EXISTS %I', t, t || '_one_reference_check');
        EXECUTE format('ALTER TABLE %I ADD CONSTRAINT %I CHECK (item_kind IN (''ticket'', ''reply'', ''kb_revision''))',
                       t, t || '_item_kind_check');
        EXECUTE format('ALTER TABLE %I ADD CONSTRAINT %I CHECK (
              (item_kind = ''ticket'' AND ticket_number IS NOT NULL AND reply_id IS NULL AND kb_revision_id IS NULL)
           OR (item_kind = ''reply'' AND reply_id IS NOT NULL AND ticket_number IS NULL AND kb_revision_id IS NULL)
           OR (item_kind = ''kb_revision'' AND kb_revision_id IS NOT NULL AND ticket_number IS NULL AND reply_id IS NULL))',
                       t, t || '_one_reference_check');
    END LOOP;
END $$;
