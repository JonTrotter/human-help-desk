# CHG-043: Full-text search on the Knowledge Base list

- Spec: SPEC-001 (Knowledge Base), `touches: [api]`, `trust-boundary: true` (set since CHG-004; this change sits on it because it changes the SQL behind `GET /api/kb/articles`, a route that takes free text from anyone, signed in or not). Adds AC-001-69 to AC-001-71. Modifies AC-001-1, AC-001-3 and AC-001-19.
- Status: implemented. Touches no gated path (no `infra/`, no `.github/`, no IAM or secrets config, no Keycloak realm, no `compose.yaml` change), so the proposal and the build PR merge themselves once their checks pass.
- Depends on: CHG-001 (the `/kb` list and `q`), CHG-002 (Postgres), CHG-004 (the article body sections), CHG-007 (`q` from the URL and its 100-character cap, AC-001-37 and AC-001-38), CHG-021 (live content and revisions, AC-001-46) and CHG-039 (`match_terms` and the full-text query it reuses), all merged. **Independent of CHG-042's build** (PR #115, open): it edits no file that PR edits apart from the shared docs (`specs/SPEC-001-knowledge-base.md`, `docs/features.md`, `docs/discovery/decision-log.md`, `docs/build-journal.md`); PR #115 changes only `apps/web` and this change only `apps/api/src/kb.rs` and one E2E file PR #115 doesn't touch. **Independent of CHG-030** (PR #72, open), **CHG-031** (specced, waits on #72), **CHG-034** (PR #78, open) and PR #63: it needs no cloud, no Keycloak change, no LLM call, no new route, no new field, no new table, no new column and no migration.
- Decisions: Q150 (Postgres), Q439 (full-text search for matches, and the `GIN` index as the upgrade path), Q442 (full-text search for `/kb`'s own `q` left for later), and Q458 to Q462 (this change).

## Why
The `/kb` search, and Home's hero search, which lands on `/kb?q=`, still use CHG-001's rule: an article matches only if its title or summary contains the search text exactly, as one substring. So:

- **Words in a different order find nothing.** "coffee human" finds nothing, though `KB0000001` is "Human will not boot before coffee". "meeting room" works only because those two words sit next to each other in one summary.
- **Other forms of a word find nothing.** "booting" doesn't find "boot"; "snack" finds `KB0000002` only because "Snacks" happens to contain it.
- **The article body is never searched.** Applies to, Symptoms, Cause, Resolution and Note hold most of each article's text, and since CHG-021 that's where editors' changes land. "caffeine" is in `KB0000001`'s Cause and nowhere in a title or summary, so it finds nothing.

CHG-039 built full-text search for the "From the Knowledge Base" matches on Submit a Ticket (Q439) and left the same for `/kb`'s own `q` for later (Q442). Today the same Knowledge Base answers a filer's ticket summary better than a reader's search box, and the search box is the one every visitor, signed in or not, uses.

It's chosen over the other candidates (Q458). A "This fixed it" action on KB matches (Q442) has little to do without storage: the form keeps no draft, so the action is a link away from the page, and counting what fixed what needs a new table and a Privacy Policy change. An Admin page for Agent grants (Q379) closes a small gap (Agent is self-serve, Q371, and suspension already works in Keycloak) and needs its own design and a new staff route on the trust boundary. A sort menu in the queue gains little while the queue is newest first and the Show menu narrows it, and no one has asked for another order. Internal notes on tickets (Q204) need a new table, a new reader and a decision on who "staff" is now that Agent is self-serve. Cookieless analytics (Q154) has no vendor picked and no production traffic before PR #72. The CHG-042 follow-ups (Q457) wait on PR #115. This change reaches every visitor, finishes what Q442 left out, reuses a query that's already built and tested, depends only on merged work, changes one Rust file, adds no migration and adds nothing to Jon's merge queue. The "Generated" badge, the app-side `acr`/`amr` check and the infra follow-ups (#73, #75, #79, #85) wait on other work.

## What changes and what doesn't
- **Changed:** `apps/api/src/kb.rs`: `PgKbRepository::articles` (the search query), `InMemoryKbRepository::articles` (its stand-in), the `KbRepository::articles` doc comment, the repository contract tests' `search` case, and new tests; `apps/web/e2e/kb.spec.ts` (one new test).
- **Unchanged:** the route, its parameters, its response shape and its errors: `q` is still trimmed, still capped at 100 characters with the same `400` (AC-001-38), still combines with `category` (AC-001-4), and the response is still the array of AC-001-1. Without `q`, the list and its order are exactly as today. `POST /api/kb/matches` (AC-001-59 to AC-001-62): its terms, its "any term" query and its title, summary and symptoms document stay as they are. The web app: `KnowledgeBasePage.tsx`, the Home search, `lib/kb-api.ts` and their tests; the page already shows results in the API's order under "N results for “q”". Every migration; no index is added.

## Delta (ADDED: SPEC-001 Knowledge Base)

**Which articles match (Q459)**
- **AC-001-69**: When `GET /api/kb/articles` has a `q` that is non-empty after trimming, the API shall return the published articles (combined with `category` when given, AC-001-4) that match `q` in either of two ways:
  - **full text:** `q` is turned into terms by `match_terms` (AC-001-60: lowercased, split on every character that isn't a Unicode letter or digit, terms of 3 or more scalars, no repeats, the first 12), and the terms, joined by single spaces, are passed as one bound parameter to `websearch_to_tsquery('english', …)`, so an article matches when it contains **every** term after English stemming and stop words. The document is the article's `title` (weight A), `summary` (B), `symptoms` (C), and `applies_to`, `cause`, `resolution` and `note` (D, a `null` note counting as empty).
  - **substring:** the title or summary contains the trimmed `q`, ignoring case, with `%`, `_` and `\` matched literally (AC-001-3's rule, as today).

  When `q` gives no terms (every word is shorter than 3 scalars, or `q` has no letters or digits), or the terms are all stop words, only the substring rule applies. Only `kb_article`'s live content of published articles can match (AC-001-46): an unpublished article, a draft, and a `pending`, `held` or `rejected` revision never do. A search doesn't count as a view, and `q` is never logged.

**The order of results (Q460)**
- **AC-001-70**: When `q` is present, the API shall order the matching articles by: full-text matches first, by `ts_rank` of the document against the query, descending; then articles that match only by substring; within each, `views` descending, then id. Without `q` the order stays `views` descending, then id (AC-001-1).

**The suite (Q461)**
- **AC-001-71** (E2E): The Playwright suite (`e2e/kb.spec.ts`), at both viewports, shall search `/kb` for "caffeine", a word in `KB0000001`'s Cause and in no title or summary, and see `KB0000001` under "for “caffeine”"; then load `/kb?q=coffee%20human` directly and see `KB0000001` in the results (ranking is checked in the API tests, since other specs add articles).

## Delta (MODIFIED: SPEC-001 Knowledge Base)
- **AC-001-1** (modified): ordered by `views` descending when there's no `q`; with `q`, by AC-001-70.
- **AC-001-3** (modified): When the request includes `q`, the API shall return only articles that match it by AC-001-69: every word of `q` in the article's text after stemming, or `q` as a substring of the title or summary, ignoring case and leading or trailing whitespace.
- **AC-001-19** (modified): the contract's "search" case checks what both repositories share: substring matches, literal `%`, `_` and `\`, the combination with `category`, published only, and a word that both find in a title. The in-memory repository stands in for full text with a prefix match on title and summary words (as `matching_articles` does); stemming, the body sections, stop words and ranking are checked against Postgres only.

## Design

```mermaid
flowchart LR
  kb["/kb?q= (and Home's search)"] -- "GET /api/kb/articles?q= (unchanged)" --> h["list_articles: trim, 100-char cap, category check (unchanged)"]
  h --> t["match_terms(q) (CHG-039)"]
  t -- "terms joined by spaces, one bound parameter" --> fts["websearch_to_tsquery: every term, A/B/C/D document"]
  h -- "like_contains(q), bound (unchanged)" --> sub["title or summary ILIKE"]
  fts --> or["published AND (full text OR substring), category"]
  sub --> or
  or --> ord["full text first, ts_rank, views, id"]
```

- **Every term, not any term.** A list shows every hit, so "any term" would answer "coffee human" with every article that says "human", which is all of them. Matches (Q439) use "any term" because they take a sentence of ticket summary and show the best 3; a search box takes a few words and shows all hits, which is the case "every term" is for. `websearch_to_tsquery` ANDs words by default, so joining terms with spaces is enough.
- **The substring rule stays.** Everything found today is still found, so no search gets worse: a partial word ("eeting roo"), a short word ("PC"), a number with `%` ("3%") and a search made only of stop words keep working. Full-text matches sort first, so the new hits that are better than a substring hit come first.
- **The whole article, weighted.** Title, summary and symptoms keep the weights matches use (A, B, C), so a title hit still ranks first; the rest of the body is D, so a word that appears only in a Resolution still finds the article but ranks below one that names it in the title.
- **The same terms as matches.** `match_terms` already reduces any text to letters and digits, so no term can be a tsquery operator, a quote or SQL, and its tests cover that. Reusing it keeps one tokenizer for both searches.
- **No index, no migration.** The Knowledge Base has 14 seed articles and grows only through moderation. Building the document per row is cheap at this size, as Q439 judged for matches; the `GIN` expression index is the upgrade path near 1,000 articles, already tracked in issue #109.
- **API only.** The page already shows the API's order under "N results for “q”" and already treats `q` as untrusted text (AC-001-37), so it needs no change. Highlighting the matched words stays out of scope, as in SPEC-001's Scope.

## Security
`trust-boundary: true`. The route, its parameters, its response and its errors are unchanged. What changes is the query behind it: free text from an unauthenticated visitor now also reaches `websearch_to_tsquery`, and the search reads four more columns.

| STRIDE | Threat | Mitigation | Test |
|---|---|---|---|
| Tampering | `q` changes the query: tsquery operators, SQL, quotes, or a tsquery parse error that turns into a `500` | The full-text side uses only `match_terms`' letters-and-digits terms, bound as one parameter and parsed by `websearch_to_tsquery`, which never raises a syntax error; the substring side keeps `like_contains`' escaping and its own bound parameter; user text never enters SQL text (AC-001-69) | `ac_001_69_operator_and_quote_characters_in_q_are_ignored` (`& \| ! ( ) : * ' "`, `<->`, `--`, a backslash, `or` and `-coffee`, each `200`); the contract's `search` case (`%`, `_`, `\`, `'; DROP TABLE …`) |
| Information disclosure | A search reveals an unpublished article, or the text of a draft or of a `pending`, `held` or `rejected` revision, by which words find it | The query reads only `kb_article` rows with `published`, whose columns hold only approved content; revisions and drafts live in other tables (AC-001-46, AC-001-69) | `ac_001_69_search_reads_only_published_live_content` (an unpublished article and a pending revision each holding a unique word: neither is found; after approval only the approved text is) |
| Information disclosure | Search text ends up in the logs | The handler and repository add no log line; a failure logs only the repository error, which doesn't carry bound values, and the error body never echoes `q` (AC-001-38) | `ac_001_69_search_text_is_never_logged` (a captured subscriber at `TRACE` and a unique `q`) |
| Denial of service | Long or many searches make the query expensive | `q` is capped at 100 characters before any query (AC-001-38); at most 12 terms; one query per request; the document is built only for published rows; the 10 s request timeout (CHG-005) still applies; the `GIN` index is the plan near 1,000 articles (issue #109) | `ac_001_69_uses_at_most_12_terms`; the existing `ac_001_38_q_over_100_characters_is_400_with_error_body` |

Spoofing, repudiation and elevation of privilege: not applicable. The route has no identity and no write, and this change adds neither.

**Accepted:** a visitor can learn whether a word appears anywhere in a published article's body, which they could already learn by opening it.

## Test plan
- **API** (`apps/api/src/kb.rs`, the `postgres` module unless noted): which articles match, the fallbacks, the order, live content only, logging, and the term limit; the contract's `search` case updated for both repositories; the in-memory stand-in in the `in_memory` module.
- **E2E** (`e2e/kb.spec.ts`): AC-001-71.
- **Web unit tests:** none; no web code changes.

| AC | Tests |
|---|---|
| AC-001-69 | `kb.rs`: `ac_001_69_q_matches_words_in_the_body_sections` ("caffeine" finds `KB0000001` from Cause, a Resolution-only and a Note-only word each find their article), `ac_001_69_stemming_and_word_order` ("booting" and "coffee human" find `KB0000001`), `ac_001_69_every_term_must_match` ("coffee zzzqx" finds nothing), `ac_001_69_substring_still_matches` ("eeting roo", "3%"), `ac_001_69_short_or_stop_words_fall_back_to_substring` ("PC", "the and"), `ac_001_69_combines_with_category`, `ac_001_69_operator_and_quote_characters_in_q_are_ignored`, `ac_001_69_uses_at_most_12_terms`, `ac_001_69_search_reads_only_published_live_content`, `ac_001_69_a_search_is_not_a_view`, `ac_001_69_search_text_is_never_logged`, `ac_001_69_in_memory_search_matches_word_prefixes` (`in_memory`) |
| AC-001-70 | `kb.rs`: `ac_001_70_title_outranks_summary_outranks_body`, `ac_001_70_full_text_matches_come_before_substring_only_matches`, `ac_001_70_ties_order_by_views_then_id`, `ac_001_70_without_q_the_order_is_unchanged` |
| AC-001-71 | `e2e/kb.spec.ts`: `AC-001-71 a word from an article's body finds it on /kb` |
| AC-001-1 | the existing `ac_001_1_lists_published_articles_by_views_desc` and `ac_001_1_seed_is_ordered_by_views_desc`; `ac_001_70_without_q_the_order_is_unchanged` |
| AC-001-3 | the existing `ac_001_3_q_matches_title_or_summary_case_and_whitespace_insensitive`, its expected lists updated where full text adds a hit; the AC-001-69 tests |
| AC-001-19 | `ac_001_19_contract_search` (in memory and Postgres), updated as AC-001-19 says |

## Delta notes
- **SPEC-001:** a new section "Full-text search on the list (CHG-043)" at the end, after CHG-042's section, with these criteria, the security table and the test map, and a line in Delta. The Scope's "In" names full-text search on `q`; "search highlighting" stays in "Out". `touches` stays `[web, api, db]` (the spec's, not this change's); `trust-boundary` stays `true`. `decisions` adds Q458 to Q462. The "Implementation (CHG-002)" note's "`ILIKE` with escaped wildcards" gains "and, since CHG-043, full text".
- **Changed:** `apps/api/src/kb.rs`, `apps/web/e2e/kb.spec.ts`. **New:** none.
- **Copy:** none; no text a visitor sees changes.
- **`docs/features.md`:** CHG-043 moves to Shipped with the paths checked against the code. **`docs/architecture.md`:** no change. **`docs/build-journal.md`:** the milestone.

## What this leaves out (Q462)
Highlighting matched words; a `GIN` index (issue #109, near 1,000 articles); prefix, fuzzy or typo-tolerant matching beyond the substring rule; searching category names or finding an article by its number; suggestions while typing; a sort choice on `/kb`; changing `POST /api/kb/matches`; full-text search on `/bots` or the Ticket Queue; counting or storing searches; a "This fixed it" action. Each is its own change.

## Needs Jon
Nothing to build, test or merge: this proposal and its build PR touch no gated path, so they merge themselves once their checks pass. No keys, cloud or Keycloak change.

Q458 to Q462 are logged 🟡 for you to override, in particular Q458 (this change next, over "This fixed it", an Admin page for Agent grants, a sort menu and internal notes) and Q459 (every term must match, and the old substring rule stays alongside).
