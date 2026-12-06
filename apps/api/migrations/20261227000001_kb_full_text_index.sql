-- SPEC-001 (CHG-069): the Knowledge Base full-text index (AC-001-76, Q618). Safe to replay (AC-001-18).
--
-- Two stored documents, written once per edit and read by every match and search instead of being built per
-- request. `concat_ws` is STABLE, so a generated column can't use it; `||` gives the same tsvector on every row,
-- because to_tsvector ignores the extra space a NULL note leaves. Postgres recomputes them on every write to the
-- text columns they read, and never on the view count or feedback updates.

ALTER TABLE kb_article
    ADD COLUMN IF NOT EXISTS match_doc tsvector GENERATED ALWAYS AS (
        setweight(to_tsvector('english', title), 'A')
        || setweight(to_tsvector('english', summary), 'B')
        || setweight(to_tsvector('english', symptoms), 'C')
    ) STORED,
    ADD COLUMN IF NOT EXISTS search_doc tsvector GENERATED ALWAYS AS (
        setweight(to_tsvector('english', title), 'A')
        || setweight(to_tsvector('english', summary), 'B')
        || setweight(to_tsvector('english', symptoms), 'C')
        || setweight(to_tsvector('english', applies_to || ' ' || cause || ' ' || resolution || ' ' || coalesce(note, '')), 'D')
    ) STORED;

-- Every statement filters on `published`, so the indexes hold only published articles.
CREATE INDEX IF NOT EXISTS kb_article_match_doc ON kb_article USING gin (match_doc) WHERE published;
CREATE INDEX IF NOT EXISTS kb_article_search_doc ON kb_article USING gin (search_doc) WHERE published;

-- The substring arms of the KB search (AC-001-69). The extension lives in `public` and the operator class is
-- schema-qualified, so a per-test schema neither creates nor drops it.
CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA public;
CREATE INDEX IF NOT EXISTS kb_article_title_summary_trgm
    ON kb_article USING gin (title public.gin_trgm_ops, summary public.gin_trgm_ops) WHERE published;
