# CHG-081: Finding a Knowledge Base article by its number

- Spec: SPEC-001 (Knowledge Base), `touches: [web, api, db]` (unchanged; this change touches `api`, plus one new E2E file), `trust-boundary: true` (unchanged, Q695: no route, parameter, field, migration or stored value is added; a `q` that is a whole article number also runs one bound primary-key lookup of published articles). Adds AC-001-82 to AC-001-84, after CHG-080's AC-001-79 to AC-001-81 (reserved by its build, PR #275). Modifies AC-001-3, AC-001-19, AC-001-69, AC-001-70 (one clause each) and AC-001-78 (one bullet). SPEC-001's Scope "In" gains "finding an article by its number in the list's search (CHG-081)".
- Status: implemented. Touches no gated path (no `infra/`, no `.github/`, no `Dockerfile`, no IAM or secrets config, no Keycloak realm, no `compose.yaml` change), so the proposal and the build PR merge themselves once their checks pass. No route, no new parameter or response field, no migration, no new dependency, no web code change, no stored value and no Privacy Policy change.
- Depends on: CHG-001 (the list), CHG-043 (full-text search) and CHG-069 (its index and plan tests), all merged. **The build can start now, from `main`, beside every open build.** It edits `apps/api/src/kb.rs` (its `articles` methods, a new `NUMBER_SQL` constant and its tests), a new `apps/web/e2e/kb-search-by-number.spec.ts` and SPEC-001. **Independent of the merged CHG-076 build** (PR #268: `apps/api/src/spa.rs`, `main.rs`, `test/static-files.test.ts`, `e2e/static-caching.spec.ts`, SPEC-002), **of the CHG-079 build** (PR #272: `lib/use-leave-warning.ts`, `NewTicketPage.tsx`, `ticket/TicketActivity.tsx`, `KbEditorPage.tsx`, their tests, `e2e/unsent-text-warning.spec.ts`, SPEC-006 and a note beside SPEC-001's AC-001-51) and **of the CHG-080 build** (PR #275: `KbArticlePage.tsx`, its test, `e2e/kb-copy-link.spec.ts`, `design/design-spec.md`'s KB Article row, SPEC-001): none edits `kb.rs` or the new E2E file, and this one edits none of theirs. In SPEC-001 they meet only as text: CHG-079 adds a note beside AC-001-51, CHG-080 adds a section, a Scope clause and the AC-001-26 clause; this change adds a section after CHG-080's and edits other lines. **Independent of CHG-030** (PR #72), **CHG-031**, **CHG-034**, the infra issues, issue #218 and issue #244: it needs no cloud, no Keycloak change, no domain and no LLM call.
- Decisions: Q150 (the Knowledge Base in the database, behind a repository), Q459 to Q461 (full-text search and its order), Q618 and Q619 (the index and its plans), and Q693 to Q697 (this change).

## Why
The help desk names its articles by number. The chat's agent is told to "name it by its number, such as KB0000001", and never to send links (the chat prompt's rules 8 and 9), so a chat reply says "KB0000001 has the full fix." Seed articles cite each other the same way ("Next morning, apply KB0000001."), and an Agent can do the same in a ticket reply. The number is shown in the Mono style on every list row, the article caption and the rail so that it can be cited. But pasting a cited number into the search gets the wrong answer.

- **Searching for a number finds the articles that mention it, not the article.** `KB0000001`'s title and summary don't contain its number, so the substring rule misses it. The full-text rule finds the term `kb0000001` only where an article's text names it. On the seed data, `/kb?q=KB0000001` lists `KB0000003` and `KB0000014`, whose Resolutions cite `KB0000001`, and leaves out `KB0000001` itself. The same happens in Home's hero search (which lands on `/kb?q=`) and in the Ctrl/⌘ K palette's "Knowledge Base" group (which calls the same API). A reader who was told "see KB0000001" gets two other articles.
- **Tickets already work this way.** The Ticket Queue's search matches a ticket's number (AC-006-13), and the palette finds tickets by number through it. Articles are the only numbered thing the search can't find by number.
- **It's small, domain-free and builds now.** One API file and one new E2E file. No web code changes: `/kb`, Home and the palette already show the API's results in the API's order. It shares no file with the CHG-076, CHG-079 or CHG-080 builds.

It's chosen over the other candidates (Q693): CHG-080's leftovers (Q692: "Copy Link" on Bot Profile, revisions or the compare page would copy a pattern that isn't built yet, and its build, PR #275, is in flight; a share sheet, short links or QR codes are bigger design calls); jumping straight to the article when the search is a number (it skips the articles that cite it, and the palette and Home would behave differently from `/kb`); highlighting matched words on `/kb` (Q462; stemmed full-text matches need match positions from the API); a sort choice on `/kb` (Q462; a new parameter and a menu, a product call); CHG-079's leftovers (Q687: the warning on other forms needs the hook its build adds; asking before in-app navigation needs a data router); "Clear filter" on the moderation queue or another page (Q676, Q682; not another filter-clear button); the identity in the drawer (Q653; declined in Q650); a dropdown panel on the bell (Q515; a larger design call in the shared shell); "Load more" on Bot Profile's activity (Q525; no persona has more than 10 public items); status-check pruning and issue #225 (no measured need, Q622, Q628); the Admin area (Q485, a product call and new staff routes); palette highlighting (Q628); a keyboard-shortcuts list or another one-key shortcut (Q638); a favicon badge (Q632; the CSP's `img-src 'self'`); Settings, "Your account" or "Copy link" in the search palette (Q548, Q616; each saves a step a reader can already take, where a cited number today finds the wrong articles); "Copy link" on Ticket Detail (SPEC-006, which the CHG-079 build is changing); "sign out everywhere" (little gain with 8-hour sessions); issues #244 and #218 (fix-branch items); request IDs and logs (CHG-034, SPEC-013); "This didn't help" in the chat (Q648; a weaker signal and a design call); a `theme-color` meta tag (Q535; `index.html` and SPEC-002); CHG-075's and CHG-076's leftovers (Q666, Q671: SPEC-002, `spa.rs` or the stack); `robots.txt` or a sitemap (Q590; `spa.rs`, and a sitemap names the domain, which is about to change); saving ticket drafts on the device (Q687; stored ticket text the Privacy Policy would list); attachments on Submit a Ticket (storage, scanning and a cloud bucket). Excluded as before: the app-side `acr`/`amr` check, anything needing PR #72, the infra issues, the "Generated" badge, assigning tickets to others, streamed Agent replies.

## What changes and what doesn't
- **Changed:** `apps/api/src/kb.rs`: `PgKbRepository::articles` and `InMemoryKbRepository::articles` (the number match and its place), a new `NUMBER_SQL` constant, the `KbRepository::articles` doc comment, and new and extended tests; a new `apps/web/e2e/kb-search-by-number.spec.ts`; SPEC-001.
- **Existing tests that change:** none change what they assert. `ac_001_19_contract_search` gains number cases (in both repositories), and AC-001-78's plan tests gain one for `NUMBER_SQL`. No existing API test or E2E spec searches for an article number: `ac_001_77_indexed_statements_return_what_the_old_ones_did` runs `SEARCH_SQL` and `OLD_SEARCH_SQL` directly, not `articles`, so its oracle is untouched.
- **Unchanged:** the route `GET /api/kb/articles`, its parameters, response, errors and the 100-character cap (AC-001-38); `SEARCH_SQL`, `LIST_SQL` and `MATCH_SQL`, their indexes and plans (AC-001-76 to AC-001-78's existing bullets); the full-text and substring rules for every `q` that isn't a whole number, and their order; `POST /api/kb/matches`, the chat's Knowledge Base lookup and Submit a Ticket's matches (AC-001-60); the article page and its view count; every web file (`/kb`, Home, the palette and `kb-api.ts`'s `cleanQuery`); the Privacy Policy.

## Delta (ADDED: SPEC-001 Knowledge Base)

**The match (Q694)**
- **AC-001-82**: When `GET /api/kb/articles` has a `q` that, after trimming, is a whole article number in any letter case (`KB` and exactly 7 ASCII digits, such as `KB0000001`, `kb0000001` or `Kb0000001`), the API shall also look up the article with that number and return it when it's published (and in the requested category when `category` is given, AC-001-4). The case is folded to upper and the text is parsed by `parse_number` (AC-001-31) before any query; the lookup binds the parsed id. A `q` with anything else in it (another word, a space, hyphen or `#` inside the number, 6 or 8 digits, non-ASCII digits) gets no lookup. A number with no published article in scope (missing, unpublished, or in another category) adds nothing, so the answer is the same as for any other search and doesn't tell an unpublished article from a missing one. The full-text and substring rules (AC-001-69) still apply to the same `q`. The lookup adds no view (AC-001-23), and `q` is never logged.

**The order (Q694)**
- **AC-001-83**: When AC-001-82 finds an article, it shall come first in the results, followed by the other matches in AC-001-70's order, without that article a second time (it can also match by full text, when its own text names its number).

**The suite (Q696)**
- **AC-001-84** (E2E): The Playwright suite (`e2e/kb-search-by-number.spec.ts`), in the `mobile` and `desktop` projects, signed out, shall:
  - on `/kb`, type "KB0000001" in "Search the Knowledge Base" and press "Search"; under "for “KB0000001”", see that the first result links to `/kb/KB0000001`
  - load `/kb?q=kb0000001` directly and see that the first result links to `/kb/KB0000001`
  - open the search palette (Control+K at desktop, "Search the help desk" at mobile), type "KB0000001", see that the first option in the "Knowledge Base" group is `KB0000001`'s ("Human will not boot before coffee"), choose it and land on `/kb/KB0000001`

  Only the first place is checked: other specs add and edit articles, and the rest of the order is checked in the API tests.

## Delta (MODIFIED: SPEC-001 Knowledge Base)
- **AC-001-3** (modified): "or `q` as a substring of the title or summary" becomes "or `q` as a substring of the title or summary, or `q` as the article's whole number (AC-001-82)". The rest is unchanged.
- **AC-001-19** (modified): the contract's "search" case also checks that a number finds its article first in any letter case, and only in its own category, in both repositories.
- **AC-001-69** (modified): "the published articles … that match `q` in either of two ways" becomes "… in either of two ways, plus the article AC-001-82 finds by its number". The two ways are unchanged.
- **AC-001-70** (modified): "the API shall order the matching articles by: full-text matches first" becomes "… by: the article found by its number first (AC-001-83); then full-text matches". The rest is unchanged.
- **AC-001-78** (modified): a third bullet: "`NUMBER_SQL`, for a published synthetic article's id: an `Index Scan` on `kb_article_pkey`". The last bullet's "neither has a `Seq Scan` on `kb_article`, and neither plan's text contains `to_tsvector`" becomes "none of the three has …", so it covers `NUMBER_SQL` too.

## Design

```mermaid
flowchart LR
  q["GET /api/kb/articles?q=…"] --> trim["trim; cap 100 (AC-001-38)"]
  trim --> num{"uppercase is KB + 7 ASCII digits? (parse_number)"}
  num -- no --> search["SEARCH_SQL or LIST_SQL, as today"]
  num -- yes --> look["NUMBER_SQL: id = $1, published, category"]
  look --> search
  search --> merge["found article first, then the rest without it"]
  merge --> out["200, same JSON shape"]
```

- **Which `q` counts as a number (Q694).** The whole trimmed `q` and nothing else, in any letter case. A number is copied whole from a reply, an article or the caption, so a whole match is what a reader means. A phone keyboard may capitalize only the first letter, and the substring rule and the Ticket Queue's search both ignore case, so `kb0000001` and `Kb0000001` count too. Partial numbers ("0000001", "1") and numbers inside a longer query are left out (Q697): a zero-padded number shares its leading digits with every other one, so a partial match would mean little.
- **First, and the citing articles still listed (Q694).** The reader asked for that article, so it leads. The articles that name it stay below it, in their usual order: they're related reading, and dropping them would change the full-text rule for one kind of query. The article is listed once.
- **A separate lookup, not a change to `SEARCH_SQL` (Q695).** `NUMBER_SQL` is `SELECT a.id, a.title, a.category, a.summary, a.views, a.published FROM kb_article a WHERE a.id = $1 AND a.published AND ($2::text IS NULL OR a.category = $2)`, with the parsed id and the category bound. It runs only for a number `q`, reads one row by primary key, and returns the same row shape as the other statements. `SEARCH_SQL` and `LIST_SQL` stay byte for byte, so AC-001-77's oracle and AC-001-78's existing plans need no change; `articles` puts the row first and drops its id from the search's rows. `InMemoryKbRepository::articles` applies the same rule to its list.
- **Not a view.** The lookup never calls `view_article`, so a search for a number doesn't count as opening the article.
- **No web change.** `/kb`, Home's hero search (which lands on `/kb?q=`) and the palette's "Knowledge Base" group (its first `SEARCH_GROUP_LIMIT` results) show the API's order, so all three gain the match with no web edit. The result count under "for “…”" includes the article.

## Security
`trust-boundary: true` (SPEC-001's): `GET /api/kb/articles` takes free text from anyone, signed in or not. This change adds no route, parameter, field or stored value. A whole-number `q` also runs one bound primary-key lookup.

| STRIDE | Threat | Mitigation | Test |
|---|---|---|---|
| Tampering | `q` steers the new lookup: SQL, a different column, or a crafted number | Only a whole `q` that `parse_number` accepts after ASCII uppercasing (`KB` and exactly 7 ASCII digits) reaches it, as an integer bound to `$1`; anything else gets no lookup. User text never enters SQL text | `ac_001_82_only_a_whole_number_matches` |
| Information disclosure | A number search reveals an unpublished article, or that one exists | `NUMBER_SQL` has `a.published`; an unpublished, missing or out-of-category number adds nothing, so the answer is the one any search gives | `ac_001_82_unpublished_or_missing_numbers_add_nothing`, `ac_001_82_combines_with_category` |
| Information disclosure | Search text ends up in the logs | No new log line; a failure logs only the repository error, without bound values, and the error body never echoes `q` | `ac_001_69_search_text_is_never_logged`, extended with a number `q` |
| Tampering | Number searches inflate an article's view count | The lookup is a `SELECT`; it never calls `view_article` | `ac_001_82_a_number_search_is_not_a_view` |
| Denial of service | Number searches cost more | One extra primary-key read, only for a number `q`; the 100-character cap (AC-001-38) and the 10 s request timeout stand; the plan is checked | `ac_001_78_number_plan_uses_the_primary_key` (custom and generic) |
| Spoofing, Repudiation, Elevation of privilege | None: no identity, role, action or record changes | No change | None needed |

Accepted: anyone can learn a published article's title from its number, as they can by opening `/kb/<number>`.

## Test plan
- **API** (`apps/api/src/kb.rs`, in the `postgres` module unless noted): the contract's search case (both repositories) adds "KB0000001" and "kb0000001" (`KB0000001` first), and "KB0000001" with its own category (first) and with another (absent); on the seed, "KB0000001" returns `KB0000001` first and then `KB0000003` and `KB0000014` (which cite it) in AC-001-70's order; " kb0000001 " and "Kb0000001" match; "KB000000", "KB00000012", "KB 0000001", "KB-0000001", "#KB0000001", "KB0000001 coffee" and a number written with full-width digits get no lookup (the result equals today's); an unpublished article's number and an unused number add nothing; a number search leaves `views` unchanged; an article whose own Resolution names its number is listed once, first; the plan of `NUMBER_SQL` over AC-001-78's 2,000 synthetic articles is an `Index Scan` on `kb_article_pkey` with no `Seq Scan`, custom and generic; the never-logged test also searches for a number; the `in_memory` module checks the rule and the order over the list route.
- **E2E** (`e2e/kb-search-by-number.spec.ts`, new): AC-001-84. Every other spec passes unchanged. No new axe run: no page's markup changes.

| AC | Tests |
|---|---|
| AC-001-82 | `kb.rs`: `ac_001_82_a_number_finds_its_article_first`, `ac_001_82_any_case_and_surrounding_whitespace`, `ac_001_82_only_a_whole_number_matches`, `ac_001_82_combines_with_category`, `ac_001_82_unpublished_or_missing_numbers_add_nothing`, `ac_001_82_a_number_search_is_not_a_view`, `ac_001_82_in_memory_finds_by_number` (`in_memory`); `e2e/kb-search-by-number.spec.ts` |
| AC-001-83 | `kb.rs`: `ac_001_82_a_number_finds_its_article_first`, `ac_001_83_the_article_is_never_listed_twice` |
| AC-001-84 | `e2e/kb-search-by-number.spec.ts`: `AC-001-84 a number finds its article on /kb`, `AC-001-84 a number finds its article in the search palette` |
| AC-001-3, AC-001-69, AC-001-70 | the AC-001-82 and AC-001-83 tests; the existing `ac_001_3_*`, `ac_001_69_*` and `ac_001_70_*` tests, unchanged and passing |
| AC-001-19 | `ac_001_19_contract_search` (in memory and Postgres), with the number cases |
| AC-001-78 | `ac_001_78_number_plan_uses_the_primary_key` (custom and generic); the existing `ac_001_78_*` tests, unchanged and passing |

## Delta notes
- **SPEC-001:** a new section "Finding an article by its number (CHG-081)" after CHG-080's section (after CHG-069's if the CHG-080 build hasn't merged), with AC-001-82 to AC-001-84, "Modified" lines for AC-001-3, AC-001-19, AC-001-69, AC-001-70 and AC-001-78 (and a "Modified by CHG-081" note beside each), the design notes, the security table, the test map and a "Left out (Q697)" line; Scope "In" gains "finding an article by its number in the list's search (CHG-081)"; a CHG-081 line in its Delta list; `decisions` adds Q693 to Q697.
- **New:** `apps/web/e2e/kb-search-by-number.spec.ts`. **Changed:** `apps/api/src/kb.rs`.
- **Copy:** none. No text on any page changes.
- **`docs/features.md`:** CHG-081 moves to Shipped with the paths checked against the code; CHG-043's section notes the number match. **`docs/build-journal.md`:** the milestone.
- **Expected conflicts:** none in code. Shared docs only: `docs/features.md` (every change adds a row and a section; keep every change's status), SPEC-001 (the CHG-079 build adds a note beside AC-001-51 and the CHG-080 build a section, a Scope clause and the AC-001-26 clause; this one edits other lines and appends after them), the decision log (this adds Q693 to Q697; Q677 is taken on `chore/factory-0.6.8`, PR #263, and Q654 to Q657 on `factory/CHG-030`, PR #72; if they collide, renumber this change's) and `docs/build-journal.md`.

## What this leaves out (Q697)
Partial numbers or digits alone ("0000001", "1"); a number inside a longer query; a pasted article link (`…/kb/KB0000001`) or a ticket number in the KB search; going straight to the article when the search is a number; a "Go to KB0000001" option or a separate number group in the palette; a badge marking the number match; finding unpublished articles by number for editors; number matching in `POST /api/kb/matches`, the chat's Knowledge Base lookup or Submit a Ticket's matches; linking numbers in chat replies, ticket replies or article text; any change to the full-text or substring rules, their order or indexes, or to any web page. Each is its own change.

## Needs Jon
Nothing to build, test or merge for this proposal: it touches no gated path, so it merges itself once its checks pass. No keys, cloud, domain or Keycloak change.

The build can start as soon as this merges, beside the CHG-079 and CHG-080 builds: it shares no code file with them or with the merged CHG-076 build. The factory's build queue is one deep, so its build issue gets `factory:build` when the queue has room; the build merges itself.

Q693 to Q697 are logged 🟡 for you to override, in particular Q693 (this change next: a cited number finds its article) and Q694 (only a whole number, in any letter case, listed first with the articles that cite it still below).
