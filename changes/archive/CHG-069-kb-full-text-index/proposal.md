# CHG-069: The Knowledge Base full-text index

- Spec: SPEC-001 (Knowledge Base), `touches: [web, api, db]` (unchanged; this change touches `api` and `db` only), `trust-boundary: true` (as SPEC-001 has always been: `GET /api/kb/articles?q=` and `POST /api/kb/matches` take free text from anyone, signed in or not). This change stays inside that boundary: it adds no route, no parameter, no response field, no input and no outside call. It adds two stored, generated `tsvector` columns, three partial indexes and the `pg_trgm` extension, and it rewrites the two full-text statements to read the stored columns, with the same results in the same order (Q618). Adds AC-001-76 to AC-001-78, after CHG-045's AC-001-73 to AC-001-75. Modifies AC-001-60 and AC-001-69 (where the document is read from, not what it holds).
- Status: implemented. Touches no gated path (no `infra/`, no `.github/`, no IAM or secrets config, no Keycloak realm, no `compose.yaml` change), so the proposal and the build PR merge themselves once their checks pass. One new migration (`apps/api/migrations/20261227000001_kb_full_text_index.sql`), no new route, no `Cargo.toml` or `package.json` change. `pg_trgm` ships with the `postgres:17.6-bookworm` image that CI, `compose.yaml` and PR #72's stack all use, and it's a trusted extension, so the database owner can create it.
- Depends on: CHG-039 (`POST /api/kb/matches`, `match_terms` and `matching_articles`, AC-001-59 and AC-001-60), CHG-043 (`SEARCH_SQL` and `LIST_SQL`, AC-001-69 and AC-001-70), the #109 follow-up that split `LIST_SQL` out (PR #123) and CHG-067 (`GET /api/chat`'s matches, which call `matching_articles`), all merged. **Independent of CHG-061** (PR #203): that build edits `moderation*`, `tickets.rs`, `tickets/replies.rs`, `account/*`, `notifications/tests/mod.rs`, `tickets/tests/mod.rs`, the migrations `20261226000001_moderation_edits.sql` and `20261226000002_edit_appeal_slot.sql`, `moderation-api.ts`, `notifications-api.ts`, `tickets-api.ts`, `legal-content.ts`, the Moderation, Notifications, Ticket Detail and Submit a Ticket pages and tests, `pages/moderation/*`, `pages/ticket/*`, `e2e/moderation-edit.spec.ts`, `design/design-spec.md`, `docs/architecture.md` and SPEC-003, -009, -011 and -014; this build edits none of them. Its migration is numbered after PR #203's two (Q618), and touches only `kb_article`, which PR #203 doesn't. The new columns aren't subject columns, so `account/registry.rs`'s schema test and the export and erasure don't change. **Independent of CHG-068** (issue #223's build: `site-search.ts`, `SearchPalette.tsx`, `AppShell.tsx`, their tests, SPEC-002 and SPEC-010's AC-010-18), **CHG-063** (`changes/CHG-063-loading-line/`, web pages only) and **issue #218** (`moderation/edits.rs` and the web redaction check). **Independent of CHG-030** (PR #72), **CHG-031**, **CHG-034** (PR #78), PR #63, PR #116 and the infra issues: it needs no cloud, no keys and no Keycloak change. The build can start from `main` now.
- Resolves: issue #109's index item. The build PR closes #109: its two other open items have moved out (Q620): the edge rate limit for `/api/kb/matches` to #85 and the Bot Profile activity index to #225.
- Decisions: Q150 (the KB on Postgres), Q439 and Q461 (no index until about 1,000 articles, #109), Q459 and Q460 (what matches and in what order), Q602 (the chat's matches call `matching_articles`), and Q617 to Q621 (this change).

## Why
Every Knowledge Base search and every match lookup builds the full-text document of every published article from scratch. There's no index: the planner reads every published row, runs `to_tsvector` on up to seven text columns, tests the query, then runs `to_tsvector` again on each matching row to rank it. Three callers pay that cost on each request:

- `POST /api/kb/matches` (Submit a Ticket, AC-001-59): no session, no rate limit until the AWS edge exists (#85), asked again 600 ms after the summary stops changing.
- `GET /api/chat` (CHG-067, AC-010-50): every time the chat panel loads, through `matching_articles`. PR #221's Security review accepted this as a Low "pending issue #109's index".
- `GET /api/kb/articles?q=` (CHG-043, AC-001-69): every `/kb` search and Home's hero search, signed in or not.

The cost grows with the Knowledge Base, one article at a time. Measured for this proposal on `postgres:17.6-bookworm` (the image CI and PR #72 use), with today's statements against synthetic published articles of realistic length (about 1,300 characters each, drawn from the seed's words and 20,000 rarer ones; 9 in 10 published). "Indexed" is the custom plan; the generic plan measured the same. On the same inputs, the indexed statements returned exactly the same rows in the same order as today's:

| Articles | Match lookup today | KB search today | Match lookup, indexed | KB search, indexed |
|---|---|---|---|---|
| 14 (the seed) | 1.6 to 2.0 ms | 1.4 to 1.9 ms | not measured (at 14 rows the planner rightly scans) | not measured |
| 1,000 | 42 to 44 ms | 98 to 105 ms | 0.19 to 0.25 ms | 0.04 to 0.22 ms |
| 10,000 | 258 to 265 ms | 619 to 634 ms | 0.96 to 1.05 ms | 0.04 to 0.25 ms |

So today each request costs about 0.03 to 0.05 ms of database CPU per published article to match and 0.06 to 0.1 ms per article to search, growing linearly; indexed, the cost grows only with the number of articles that actually match. Issue #109 deferred the index "at about 1,000 articles". It's worth doing now, before that, for four reasons:

- **The trigger won't announce itself.** Articles arrive through the editor and moderation. Nothing measures the KB's size in production, and the first sign would be slow searches on a public endpoint. At 1,000 articles a burst of 10 anonymous match requests holds a database core for about half a second.
- **It's cheapest before production has data.** PR #72's stack isn't live yet. Added now, the migration rewrites a 14-row table in CI and locally; added later, it takes an `ACCESS EXCLUSIVE` lock on a live table while it fills two columns and builds three indexes.
- **#109's plan wouldn't have worked as written.** The planned "`GIN` expression index" can't be built over the search document: it uses `concat_ws`, which Postgres marks `STABLE`, not `IMMUTABLE`, so neither an index expression nor a generated column may contain it (checked: `pg_proc.provolatile = 's'`). The statements also need rewriting before any index can serve them: `SEARCH_SQL` wraps its full-text test in `coalesce(…)` and ORs it with a substring test that has no index, so even a perfect `tsvector` index would go unused. Finding that during an incident would be worse than now.
- **It closes two accepted Lows** (CHG-039's DoS row and PR #221's) and lets #109 close (Q620).

**It's chosen over the other candidates (Q617).** Pruning `status_check` (SPEC-005's Out list) is the other buildable runner-up, but the table grows by about 5,800 small rows a day and every read uses the primary key's 90-day range, so nothing slows as it grows, and no review has flagged it. The "/" shortcut still needs a Privacy Policy line in `legal-content.ts` (PR #203); code splitting waits on CHG-063; the Admin area (Q485) needs `account/erase.rs` (PR #203); KB page features land in CHG-063's pages; account and profile gaps land in `account/*` or `legal-content.ts` (PR #203); request IDs and logs belong with PR #78; "sign out everywhere" gains little with 8-hour sessions. Excluded as before: the app-side `acr`/`amr` check, anything needing PR #72, the infra issues, the "Generated" badge, assigning tickets to others, and streamed Agent replies.

## What changes and what doesn't
- **Changed:** a new migration `apps/api/migrations/20261227000001_kb_full_text_index.sql`; `apps/api/src/kb.rs` (`PgKbRepository::matching_articles`' statement, moved to a `MATCH_SQL` constant, and `SEARCH_SQL`, both reading the stored columns; new tests in its `postgres` module; `ac_001_1_without_terms_the_list_skips_full_text_and_keeps_the_order` binds a pattern instead of `NULL`, below); SPEC-001.
- **Unchanged:** every route, parameter, status code, header, error, response field and log line of `GET /api/kb/articles`, `POST /api/kb/matches` and `GET /api/chat`; which articles match and their order (AC-001-60, AC-001-69, AC-001-70); `match_terms`, `like_contains`, `LIST_SQL` and the no-`q` list; `InMemoryKbRepository`; `chat.rs` (it calls `matching_articles`, whose signature doesn't change); the editor, revisions, approval and restore (Postgres keeps the generated columns current on every write that changes their inputs); the view count and feedback updates (they don't touch the columns' inputs, so Postgres doesn't recompute them: measured, an `UPDATE … SET views = views + 1` over 5,000 rows of 2,000-character text took 4 to 6 ms with the generated column, no slower than the same table without it, where recomputing would have meant 5,000 `to_tsvector` calls); the export and erasure; every web file and every E2E file, which pass as they are.

## Delta (ADDED: SPEC-001 Knowledge Base)

**The stored documents and their indexes (Q618)**
- **AC-001-76**: A migration (`20261227000001_kb_full_text_index.sql`), safe to replay (AC-001-18), shall add to `kb_article`:
  - `match_doc tsvector GENERATED ALWAYS AS (setweight(to_tsvector('english', title), 'A') || setweight(to_tsvector('english', summary), 'B') || setweight(to_tsvector('english', symptoms), 'C')) STORED`: AC-001-60's document
  - `search_doc tsvector GENERATED ALWAYS AS (…the same three… || setweight(to_tsvector('english', applies_to || ' ' || cause || ' ' || resolution || ' ' || coalesce(note, '')), 'D')) STORED`: AC-001-69's document. `concat_ws` can't be used (it's `STABLE`); the `||` form gives the same `tsvector` on every row, because `to_tsvector` ignores the extra space a `NULL` note leaves.
  - `kb_article_match_doc`, a `GIN` index on `match_doc`, and `kb_article_search_doc`, a `GIN` index on `search_doc`, both `WHERE published`
  - `CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA public`, and `kb_article_title_summary_trgm`, one `GIN` index on `(title public.gin_trgm_ops, summary public.gin_trgm_ops) WHERE published`, so the substring test can use an index too. The extension lives in `public` and the operator class is schema-qualified, so the per-test schemas (which `DROP SCHEMA … CASCADE` after each test) neither create nor drop it; sqlx's migration lock already runs migrations one at a time per database.

  On every row, `match_doc` and `search_doc` equal the documents today's statements build. Every insert or update of a text column keeps them current (the editor's create, approval and restore, and the seed); the migration and `kb_article`'s other columns, constraints and indexes are otherwise unchanged.

**The statements (Q618)**
- **AC-001-77**: The API shall read the stored documents and never build one per request:
  - `matching_articles` (used by `POST /api/kb/matches` and `GET /api/chat`): `WHERE a.published AND a.match_doc @@ q.query ORDER BY ts_rank(a.match_doc, q.query) DESC, a.views DESC, a.id LIMIT $2`, as a `MATCH_SQL` constant, with the terms still joined by " or " and bound as one parameter
  - `SEARCH_SQL` (`GET /api/kb/articles` with full-text terms): the full-text test is a plain arm of one `OR` with the two `ILIKE` tests, `(a.search_doc @@ q.query OR a.title ILIKE $2 ESCAPE '\' OR a.summary ILIKE $2 ESCAPE '\')`, with no `coalesce` around it and no `$2::text IS NULL OR` before it (`SEARCH_SQL` runs only when `q` gives terms, so `$2` is always bound); the order is AC-001-70's, read from `search_doc`: `ORDER BY m.full_text DESC, CASE WHEN m.full_text THEN ts_rank(a.search_doc, q.query) ELSE 0 END DESC, a.views DESC, a.id`, where `m.full_text` is `coalesce(a.search_doc @@ q.query, false)` (the `coalesce` stays here, in the sort key, where it keeps a stop-words-only query's `NULL` sorting as `false`; only the `WHERE` drops it)
  - neither statement nor its plan contains `to_tsvector`

  Results and their order are exactly those of today's statements for every input (AC-001-60, AC-001-69, AC-001-70 unchanged). `LIST_SQL` is unchanged.

**The plans (Q619)**
- **AC-001-78**: With 2,000 synthetic published articles (and 200 unpublished) in a test's own schema, after `ANALYZE`, the plan of each statement the code runs shall use the indexes, both as a custom plan (`EXPLAIN (FORMAT JSON)` of the constant with bound values) and as a generic plan (`EXPLAIN (GENERIC_PLAN, FORMAT JSON)` of the constant with its `$n` placeholders unbound, sent with `sqlx::raw_sql`), the plan a prepared statement can switch to after five runs (checked for this proposal: at 2,020 published articles all four plans use the indexes):
  - `MATCH_SQL`, for a terms string from `match_terms` of a coffee summary: a `Bitmap Index Scan` on `kb_article_match_doc`
  - `SEARCH_SQL`, for "coffee human": a `BitmapOr` of `kb_article_search_doc` and `kb_article_title_summary_trgm`
  - neither has a `Seq Scan` on `kb_article`, and neither plan's text contains `to_tsvector`

## Delta (MODIFIED: SPEC-001 Knowledge Base)
- **AC-001-60** (modified): the document is read from the stored `match_doc` (AC-001-76); what it holds, the query, the limit and the order are unchanged.
- **AC-001-69** (modified): the full-text document is read from the stored `search_doc` (AC-001-76); what matches is unchanged.

## Design

The evidence (1,000 articles, custom plans; the generic plans are the same shape):

```text
Today, POST /api/kb/matches                          Indexed (AC-001-77)
Limit                                                 Limit
  Sort  ts_rank(setweight(to_tsvector(...)) ...)        Sort  ts_rank(a.match_doc, ...)
    Bitmap Heap Scan on kb_article  rows=28               Bitmap Heap Scan on kb_article  rows=28
      Filter: (setweight(to_tsvector(title) ...) @@ q)      Recheck Cond: (match_doc @@ q) AND published
      Rows Removed by Filter: 874                           Bitmap Index Scan on kb_article_match_doc
      Bitmap Index Scan on kb_article_published_views
Execution Time: 43.978 ms                             Execution Time: 0.194 ms

Today, GET /api/kb/articles?q=coffee human           Indexed (AC-001-77)
Sort                                                  Sort
  Bitmap Heap Scan on kb_article  rows=3                Bitmap Heap Scan on kb_article  rows=3
    Filter: coalesce(...to_tsvector x4... @@ q)           BitmapOr
            OR title ~~* ... OR summary ~~* ...             Bitmap Index Scan on kb_article_search_doc
    Rows Removed by Filter: 899                            Bitmap Index Scan on kb_article_title_summary_trgm (title)
    Bitmap Index Scan on kb_article_published_views        Bitmap Index Scan on kb_article_title_summary_trgm (summary)
Execution Time: 105.169 ms                            Execution Time: 0.142 ms
```

- **Stored generated columns, not expression indexes (Q618).** An expression index would need the whole weighted expression repeated, character for character, in the index and in each statement, and `ts_rank` would still rebuild the document for every matching row (today's plan builds it twice: once to filter, once to sort). A stored column is written once per edit, read by both the filter and the rank, and keeps the statements short. Its cost is storage (at 10,000 articles the match, search and trigram indexes were 4.7 MB, 9.5 MB and 7.9 MB, of a 78 MB table) and a one-time table rewrite (189 ms at 1,000 rows, 2.3 s at 10,000, plus about 1.6 s for the three indexes). Postgres recomputes a stored generated column only when a column it reads changes, so the view count and feedback updates stay as cheap as they are.
- **Two documents, two columns.** Matches use title, summary and symptoms (AC-001-60); search adds the four D sections (AC-001-69). One document for both would change which articles match and how they rank, so this change keeps both exactly.
- **Partial indexes, `WHERE published`.** Every statement already filters on `published`, so the planner uses them; drafts and unpublished articles stay out of the indexes.
- **The trigram index.** `SEARCH_SQL` matches by full text *or* by substring (AC-001-69). Postgres can combine indexes for an `OR` only if every arm has one; without a trigram index the substring arms force a scan of every published row, and the `tsvector` index goes unused. `pg_trgm` is a trusted contrib extension in the image every environment runs, and one two-column `GIN` index serves both `ILIKE` arms. `SEARCH_SQL`'s pattern always has at least 3 characters (it runs only when `q` gives a term of 3 or more), so the trigram index always has trigrams to use.
- **The `OR` is rewritten so an index can serve it.** `coalesce(doc @@ q, false) OR …` becomes `doc @@ q OR …`: in a `WHERE` clause `NULL` and `false` both exclude a row, so the result is the same, and a plain operator is what an index matches. `$2::text IS NULL OR …` goes because it is never true in `SEARCH_SQL` and it blocks the `BitmapOr` in a generic plan. The one test that runs `SEARCH_SQL` with no `q` (`ac_001_1_without_terms_the_list_skips_full_text_and_keeps_the_order`, which checks `LIST_SQL` against it) binds `like_contains("")` (`%%`, which matches every title) instead of `NULL`, which keeps what it compares the same.
- **Migration number.** `20261227000001`, after PR #203's `20261226000001` and `20261226000002`. If PR #203 or issue #218's fix adds a later migration first, whichever merges second renumbers its own file; sqlx applies pending migrations in version order, so either order works once both are on `main`.

## Security
`trust-boundary: true` (SPEC-001's). No route, input, field, outside call or stored personal data is added: the new columns derive from article text that's already in the row, and the export and erasure don't read them.

| STRIDE | Threat | Mitigation | Test |
|---|---|---|---|
| Denial of service | Anonymous `POST /api/kb/matches`, `GET /api/kb/articles?q=` and every `GET /api/chat` each build the document of every published article, so their cost grows with the KB (CHG-039's and PR #221's accepted Lows) | Stored documents and partial `GIN` indexes; each statement reads only the index entries that match (AC-001-76 to AC-001-78). The existing bounds stay: 120-scalar text and 12 terms (AC-001-60), 100-character `q` (AC-001-38), `LIMIT 3`, the 10 s request timeout | `ac_001_78_match_plan_uses_the_match_index`, `ac_001_78_search_plan_uses_the_search_and_trigram_indexes` (custom and generic); `ac_001_77_no_statement_builds_a_document` |
| Information disclosure | An index or plan change lets an unpublished article, a draft or a revision's text match | The statements keep `a.published`; the indexes are `WHERE published`; revisions stay in `kb_revision`; the generated columns derive only from `kb_article`'s live text | the existing `ac_001_60_matches_only_published_live_content`, `ac_001_69_search_reads_only_published_live_content`, `ac_010_49_only_published_articles_match`, unchanged and passing; `ac_001_76_documents_follow_approval_and_restore` |
| Tampering | A stale stored document: an approved edit isn't searchable, or removed text still matches | `GENERATED ALWAYS … STORED`: Postgres recomputes on every write to `title`, `summary`, `symptoms`, `applies_to`, `cause`, `resolution` or `note`, and no code can write the columns | `ac_001_76_documents_follow_approval_and_restore`; `ac_001_76_documents_equal_todays_expressions` |
| Tampering | The rewritten statements match or order differently | Today's two statements are kept in the test module as oracles, and every input in a fixed set returns the same rows in the same order | `ac_001_77_indexed_statements_return_what_the_old_ones_did` |
| Elevation of privilege | The new extension widens what a database role can do | `pg_trgm` adds only functions, operators and operator classes, as a trusted extension; it grants nothing. The checker role still can't read `kb_article` | the existing `ac_005_1_checker_role_can_only_insert_check_results`, unchanged and passing |
| Spoofing, Repudiation | None: no identity, action or log line changes | No change | None needed |

## Test plan
- **API** (in `apps/api/src/kb.rs`'s `postgres` module, against Postgres): the migration's columns equal today's expressions (with `concat_ws`) on every seed row and on synthetic rows with and without a note; running the migration's SQL a second time changes nothing (AC-001-18); an approved revision's new word matches and its removed word doesn't, and a restored revision likewise; the two indexed statements return exactly what the old ones (kept as test-only constants) return, in order, for a fixed set of inputs (coffee, stemming, stop words only, operators and quotes, 12 terms, category, substring only, no match, an unpublished article); neither statement's text or plan holds `to_tsvector`; and, with 2,000 synthetic published articles and 200 unpublished in the test's schema after `ANALYZE`, the custom and generic plans of `MATCH_SQL` and `SEARCH_SQL` use the indexes and have no `Seq Scan` on `kb_article`. The synthetic rows are inserted in one statement from `generate_series` and the seed's words, so the test takes about a second.
- **Unchanged and passing:** every `ac_001_60_*`, `ac_001_69_*`, `ac_001_70_*` and `ac_001_19_contract_*` test, `chat/tests/kb_matches.rs`, `e2e/kb.spec.ts`, `e2e/kb-matches.spec.ts` and `e2e/chat-kb-matches.spec.ts`. They're the behavioral check: they run against the migrated schema.
- **No web unit test, no new E2E and no axe run:** no page, response or copy changes (Q619).

| AC | Tests |
|---|---|
| AC-001-76 | `kb.rs`: `ac_001_76_documents_equal_todays_expressions`, `ac_001_76_the_migration_replays_cleanly`, `ac_001_76_documents_follow_approval_and_restore`, `ac_001_76_indexes_are_partial_on_published` (reads `pg_indexes`) |
| AC-001-77 | `kb.rs`: `ac_001_77_indexed_statements_return_what_the_old_ones_did`, `ac_001_77_no_statement_builds_a_document`; the existing `ac_001_60_*` and `ac_001_69_*` tests, unchanged and passing |
| AC-001-78 | `kb.rs`: `ac_001_78_match_plan_uses_the_match_index`, `ac_001_78_search_plan_uses_the_search_and_trigram_indexes` (each checks the custom and the generic plan) |
| AC-001-60 | the existing `ac_001_60_*` tests, unchanged and passing; `chat/tests/kb_matches.rs`, unchanged and passing |
| AC-001-69 | the existing `ac_001_69_*` and `ac_001_70_*` tests, unchanged and passing; `ac_001_1_without_terms_the_list_skips_full_text_and_keeps_the_order`, binding `like_contains("")` for its no-`q` cases |

## Delta notes
- **SPEC-001:** a new section "The full-text index (CHG-069)" with AC-001-76 to AC-001-78, the modified notes on AC-001-60 and AC-001-69, the design notes, the security table, the test map and an "Implementation (CHG-069)" line. CHG-039's and CHG-043's DoS rows gain "indexed since CHG-069". `decisions` adds Q617 to Q621. SPEC-010 isn't edited (CHG-068's build edits it); its CHG-067 DoS row already points at #109.
- **New:** `apps/api/migrations/20261227000001_kb_full_text_index.sql`. **Changed:** `apps/api/src/kb.rs`.
- **`docs/features.md`:** CHG-069 moves to Shipped with paths checked against the code; CHG-039's and CHG-043's "Data" lines drop "no index". **`docs/architecture.md`:** none needed, unless the build finds a line that lists the KB's indexes. **`docs/build-journal.md`:** the milestone.
- **Issue #109:** its last two items have moved to #85 and #225 (Q620), so the build PR says "Closes #109".
- **Expected conflicts:** none in code with PR #203, CHG-068's build, CHG-063's build or issue #218. Shared docs only: `docs/features.md`, the decision log and `docs/build-journal.md` (keep every change's status). SPEC-001 isn't in any open PR. A migration number collision is possible only if another PR adds `20261227000001` first; whichever merges second renumbers.

## What this leaves out (Q621)
A trigram index on `LIST_SQL`'s substring-only search (a `q` with no term of 3 or more, whose generic plan keeps `$2 IS NULL OR`; it builds no document and reads only title and summary); `CREATE INDEX CONCURRENTLY` (sqlx runs each migration in a transaction, and the table is small now); a different ranking (`ts_rank_cd`, normalization), `unaccent`, other languages, prefix matching or fuzzy search; one document for both callers; the edge rate limit for `/api/kb/matches` (#85); the Bot Profile activity index (#225, Q620); a read rate limit on `GET /api/chat`; a load test or timing assertion in CI. Each is its own change.

## Needs Jon
Nothing to build, test or merge: this proposal and its build PR touch no gated path, so they merge themselves once their checks pass. No keys, cloud or Keycloak change. The build waits on no other PR.

Q617 to Q621 are logged 🟡 for you to override, in particular Q617 (the index now, before #109's "about 1,000 articles", over status-check pruning) and Q618 (stored generated columns plus a `pg_trgm` index, rather than #109's expression index, which `concat_ws` rules out).
