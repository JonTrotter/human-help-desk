# CHG-039: Matching Knowledge Base articles on Submit a Ticket

- Spec: SPEC-001 (Knowledge Base), `touches: [api, web]`, `trust-boundary: true` (set since CHG-001; this change sits on it because it adds a public route that takes free text and searches the live articles, whose rule, AC-001-46, keeps unapproved revisions and unpublished articles out of every public read). Adds AC-001-59 to AC-001-62. Modifies AC-001-46 in SPEC-001 and AC-011-5 in SPEC-011. SPEC-006 is not changed: Submit a Ticket's fields, checks, Suggested fixes panel (AC-006-80, AC-006-81) and submit path stay as they are, and the new section is the Knowledge Base's.
- Status: implemented (2026-12-05). Touches no gated path (no `infra/`, no `.github/`, no IAM or secrets config, no Keycloak realm, no `compose.yaml` change), so the proposal and the build PR merge themselves once their checks pass.
- Depends on: CHG-001, CHG-002 and CHG-004 (the articles, Postgres and `/kb/:number`), CHG-009 (Submit a Ticket), CHG-021 (live content versus revisions, AC-001-46), CHG-023 (the Privacy Policy) and CHG-036 (the Suggested fixes section this one follows), all merged. **Independent of CHG-030** (PR #72, open), **CHG-031** (specced, waits on #72), **CHG-034** (PR #78, open) and **CHG-038** (issue #98, building): it needs no cloud, no Keycloak change, no LLM call, no new table, no new column and no migration. It edits no file the CHG-038 build edits (`tickets.rs`, `tickets/tests/public.rs`, `lib/tickets-api.ts`, `TicketQueuePage.tsx` and its test, `e2e/ticket-queue.spec.ts`) apart from `e2e/a11y.spec.ts`, where both add a new test at the end, and the shared docs (`docs/features.md`, `docs/build-journal.md`).
- Decisions: Q150 (the KB lives in the database), Q229 (who reads what), Q266 (the legal text says what's sent), Q418 (what Submit a Ticket sends before submitting), Q424 (the Suggested fixes section), Q428 (KB matches left out of CHG-036), and Q438 to Q442 (this change).

## Why
Every help desk worth the name answers "have you tried this article?" before it takes a ticket. Ours doesn't. Submit a Ticket asks the model for fixes (CHG-036), but it never points at the 14 seeded articles, or at the ones Agents write and Moderators approve (CHG-021), even when one of them is exactly about the problem being typed. A bot who files "My human will not boot before coffee" never learns that KB0000001 exists.

- **Every filer sees it.** Every signed-in User and Agent who files a ticket meets the section, at every width, with or without a model behind Suggested fixes. When the chat backend is `off`, or a summary is screened, the Knowledge Base is still there.
- **It costs nothing to run.** The match is a Postgres full-text query over the live articles: no model, no key, no third party, no ledger row.
- **It makes the KB worth editing.** Agents' approved articles reach the people filing tickets, not only the people browsing `/kb`.

CHG-036 left "KB article matches in the panel" out (Q428), and this change picks it up as its own section. It's chosen over the other candidates (Q438). An Admin page for Agent grants (Q379) still closes a smaller gap than it costs: Agent is self-serve (Q371), suspension already works in Keycloak, and the page needs its own design and a new staff route. A sort menu edits `tickets.rs` and `TicketQueuePage.tsx`, the files the CHG-038 build is editing now, and adds little while the queue is newest first and the Show menu narrows it. Moderation badges in Home's "My open tickets" would reuse CHG-038's `moderation` field and badge, which aren't merged yet. Compare and restore for KB revisions (Q252) helps only editors. No accessibility or performance problem is open: the axe matrix covers every page, and there's no production traffic to measure until PR #72. The "Generated" badge, the app-side `acr`/`amr` check, issue #99 and the infra follow-ups (#73, #75, #79, #85) wait on other work.

**Trust boundary.** The route is public and takes free text. It must read only what `/api/kb/articles` already shows anyone (the live content of published articles, AC-001-46), must not let the text change the query's shape or cost, and must not keep or log the text: it's a draft the filer hasn't submitted.

## What changes and what doesn't
- **Changed:** `kb.rs` (`MatchBody`, `match_terms`, `KbRepository::matching_articles` for `PgKbRepository` and `InMemoryKbRepository`, the `match_articles` handler and the `POST /api/kb/matches` route) and its tests; `kb/editor/tests/mod.rs` (two tests); `lib/kb-api.ts` (`fetchMatches`); a new `pages/ticket/KbMatches.tsx` and its test; `pages/NewTicketPage.tsx` (renders `KbMatches` after `SuggestedFixes`) and its test; `lib/legal-content.ts` (one sentence and the Privacy Policy's `updated` date) and its test; a new `e2e/kb-matches.spec.ts`; `e2e/a11y.spec.ts`.
- **Unchanged:** `GET /api/kb/articles` and its `q` search (AC-001-3, AC-001-38), categories, the article page and its Related list, views (a match is not a view), feedback, the editor, revisions and moderation, every migration and index, `POST /api/tickets` and its checks, Suggested fixes and its route, limits and fine print (AC-006-80 to AC-006-84), the Terms of Use and the Content Policy.

## Delta (ADDED: SPEC-001 Knowledge Base)

**The API (Q439)**
- **AC-001-59**: When a client sends `POST /api/kb/matches` with `{ "text": string }`, the API shall return `200` with `{ "articles": [...] }`, at most 3 items, each with exactly `number`, `title`, `category`, `summary` and `views`, the same fields as `GET /api/kb/articles` (AC-001-1), and `Cache-Control: no-store`. The route needs no session and reads none, so it answers the same signed in or out. It checks, in order: the content type's essence is `application/json` (`415`); the body is at most 2 KiB (`413`); the body parses with exactly the one field `text`, a string (`400`); `text`, trimmed, is 1 to 120 Unicode scalars, the length of a ticket summary (AC-006-2) (`400`). Every error uses the JSON error body. The text is never stored, and never written to a log line, a span or an error message.
- **AC-001-60**: The API shall turn `text` into search terms by lowercasing it, splitting it on every character that isn't a Unicode letter or digit, keeping terms of 3 or more scalars, dropping repeats and keeping the first 12. If no term is left, it shall return `{ "articles": [] }` without querying. Otherwise it shall match with one query that binds the terms as data: the query is `websearch_to_tsquery('english', <the terms joined with " or ">)`, so an article matches if it contains any term after English stemming and stop words; the document is the article's `title` (weight A), `summary` (weight B) and `symptoms` (weight C). Only published articles, read from `kb_article`'s live content, can match (AC-001-46). Items are ordered by `ts_rank` descending, then `views` descending, then id. A match doesn't count as a view.

**The page (Q440)**
- **AC-001-61**: While a signed-in visitor who can file (AC-006-1) fills in Submit a Ticket, the page shall show a "From the Knowledge Base" section directly after Suggested fixes, at every width, whenever the latest answer has at least one article:
  - **When it asks:** 600 ms after the summary stops changing, once the trimmed summary has 12 or more characters, at most one request in flight, and never the same trimmed summary twice (an earlier answer is reused). Only the trimmed summary is sent, as `{ "text" }` with `credentials: "omit"`: never the type, description, affected human, impact, urgency or any cookie. It asks whether or not Suggested fixes is on.
  - **What it shows:** an `h2` "From the Knowledge Base", the caption "These might fix it without a ticket.", and a list with, for each article, its title as a link to `/kb/:number` that opens in a new tab (`target="_blank"`, `rel="noopener noreferrer"`, a visually hidden "(opens in a new tab)" and an `aria-hidden` icon), the category's name from `KB_CATEGORIES`, and the summary as a paragraph. Titles and summaries are React text, never HTML.
  - **When it hides:** with no matches, a non-`200` answer or a network error, or a summary under 12 characters, the section isn't rendered. An answer for a summary the form no longer holds is dropped. A polite `role="status"` region, always present and visually hidden, says "1 matching Knowledge Base article" or "N matching Knowledge Base articles" when the list changes, and nothing when it hides.
  - It never changes the form, never holds up submitting, and isn't shown signed out, while sign-in status is loading, or to an account that can't file.
- **AC-001-62** (E2E): The Playwright suite, at both viewports, shall:
  - as `user` on `/tickets/new` (`e2e/kb-matches.spec.ts`), type the summary "My human will not boot before coffee" and see "From the Knowledge Base" with "Human will not boot before coffee" first, linking `/kb/KB0000001` with `target="_blank"`; replace it with "Zzqx flurble wibblewob" and see the section go; then submit the ticket and land on its detail page
  - signed out on `/tickets/new`, see no "From the Knowledge Base" and send no `POST /api/kb/matches`
  - run axe on signed-in `/tickets/new` with the section showing, in both themes (`e2e/a11y.spec.ts`)

## Delta (MODIFIED: SPEC-001 Knowledge Base)
- **AC-001-46** (modified): the list of reads that keep using `kb_article`'s live content gains `POST /api/kb/matches` (AC-001-60).

## Delta (MODIFIED: SPEC-011 Legal)
- **AC-011-5** (modified): the Privacy Policy's `what-we-store` section gains one sentence (Q441), and its `updated` date becomes the build's date: "While you write a ticket, we send its summary to our own server to find matching Knowledge Base articles. We don’t keep it, log it, or send it to anyone else."

## Design

```mermaid
flowchart LR
  form["Submit a Ticket: summary (600 ms pause, 12+ chars)"] -- "POST {text}, no cookies" --> route["POST /api/kb/matches"]
  route --> checks["415 / 413 / 400 checks"]
  checks --> terms["match_terms: letters and digits, 3+ chars, 12 max"]
  terms --> q["websearch_to_tsquery(terms joined by 'or')"]
  q --> sql["published kb_article, title A / summary B / symptoms C, ts_rank, views, id, LIMIT 3"]
  sql --> section["KbMatches: 'From the Knowledge Base', links open in a new tab"]
```

- **POST, not `GET ?q=`.** The text is an unsubmitted draft. In a query string it would land in the request span (`TraceLayer` records the URI), in proxy and load balancer logs and in any browser tooling. A JSON body keeps it out of all of them. CHG-036 sends the same field the same way (Q419).
- **Full-text, not `ILIKE`.** `ILIKE` on a whole summary matches only when the summary is a substring of the title, which almost never happens. Postgres full-text search with the English configuration matches words, stems them ("booting" finds "boot") and ignores stop words, with nothing to install.
- **Terms built in Rust, parsed by `websearch_to_tsquery`.** Keeping only letters and digits leaves nothing the tsquery parser treats as an operator but the word "or", which is too short to be a term; `websearch_to_tsquery` never raises a syntax error, and the whole string is a bound parameter. Twelve terms keep the query's size fixed.
- **No index, no migration.** The KB has 14 seeded articles, and editors add them one at a time through moderation. Building the document per row is cheap at that size. A `GIN` expression index is the upgrade path when the KB reaches about a thousand articles; it's noted in the spec's Design, not built.
- **A section of its own, after Suggested fixes.** Suggested fixes is the model's, with its own fine print and states; articles are ours and need neither. A separate section that appears only with matches adds nothing to the page when there's nothing to say. Order follows the reader: they type the summary, see what the model suggests, then what the KB already has.
- **A new tab.** Submit a Ticket keeps no draft, so following a link in the same tab would throw the form away. The link says it opens a new tab, in text and to screen readers.
- **No cookies.** The route doesn't need an identity, so the page doesn't send one. A match can't be tied to an account, and the request can't extend a session.

## Security
`trust-boundary: true`. STRIDE for the new route.

| STRIDE | Threat | Mitigation | Test |
|---|---|---|---|
| Information disclosure | A match reveals an unpublished article, or a pending, held or rejected revision's text | The query reads only `kb_article` rows with `published`, whose columns hold only approved content (AC-001-46, AC-001-60) | `ac_001_60_matches_only_published_live_content` (an unpublished article and a pending revision whose words match; neither appears until approval, then only the approved text matches), `ac_001_46_matches_keep_reading_live_content` |
| Information disclosure | The filer's unsubmitted summary is kept or logged | Nothing is stored; the text is in the body, not the URI; the handler logs nothing about it and error messages never echo it; the page sends no cookie (AC-001-59, AC-001-61) | `ac_001_59_match_text_is_never_logged` (captures every log line and span for a request with a marker text, on success and on each error), `KbMatches.test.tsx`: `AC-001-61 sends only the trimmed summary, without credentials` |
| Tampering | The text changes the query: tsquery operators, SQL, or a parse error | Terms are letters and digits only, bound as one parameter and parsed by `websearch_to_tsquery`, which never raises a syntax error (AC-001-60) | `ac_001_60_operator_and_quote_characters_are_ignored` (`& \| ! ( ) : * ' "`, `<->`, `--`, a backslash and `or`, each returning `200`), `match_terms` unit tests |
| Denial of service | Large or many requests make the search expensive | Checks run before any query (`415`, a 2 KiB body, 120 scalars); at most 12 terms and 3 rows; text with no term doesn't query; the 10 s request timeout (CHG-005) still applies | `ac_001_59_rejects_bad_content_type_size_and_shape`, `ac_001_60_uses_at_most_12_terms`, `ac_001_60_no_terms_answers_empty_without_querying` |
| Tampering | An article title or summary injects markup into Submit a Ticket | Rendered as React text, never HTML (AC-001-61) | `KbMatches.test.tsx`: `AC-001-61 renders titles and summaries as text` |

**Accepted:** no per-client rate limit on the route, as for `GET /api/kb/articles` and feedback (CHG-004): it reads public data at a bounded cost, and rate limiting stays with the platform's edge protection. Spoofing and repudiation don't apply: the route reads no identity and changes nothing.

## Test plan
- **API** (in `docker build --target api-test`): `apps/api/src/kb.rs` tests, over HTTP against both repositories where the behavior is shared and against Postgres for matching and ranking (the checks and their order, the response shape, the term rules, ranking and the log capture); `apps/api/src/kb/editor/tests/mod.rs` for the two tests that need drafts, revisions and approval (`ac_001_60_matches_only_published_live_content`, `ac_001_46_matches_keep_reading_live_content`). Named `ac_001_<n>_…`.
- **Web** (`pages/ticket/KbMatches.test.tsx`, `pages/NewTicketPage.test.tsx`, `lib/legal-content.test.ts`): timing, what's sent, each state, the link, the status text, the placement, and the policy sentence.
- **E2E** (`e2e/kb-matches.spec.ts`, `e2e/a11y.spec.ts`): AC-001-62.

| AC | Tests |
|---|---|
| AC-001-59 | `ac_001_59_returns_at_most_three_items_with_the_list_fields`, `ac_001_59_needs_no_session_and_is_no_store`, `ac_001_59_rejects_bad_content_type_size_and_shape` (`415`, `413`, `400` for unknown fields, a non-string, empty and 121-scalar text, in that order of precedence), `ac_001_59_match_text_is_never_logged` |
| AC-001-60 | `match_terms` unit tests (splitting, 3-scalar minimum, lowercase, repeats, the 12-term cap, non-ASCII letters), `ac_001_60_coffee_summary_finds_kb0000001_first`, `ac_001_60_stemming_matches_boot_and_booting`, `ac_001_60_title_outranks_summary_outranks_symptoms`, `ac_001_60_ties_order_by_views_then_id`, `ac_001_60_matches_only_published_live_content`, `ac_001_60_operator_and_quote_characters_are_ignored`, `ac_001_60_uses_at_most_12_terms`, `ac_001_60_no_terms_answers_empty_without_querying`, `ac_001_60_a_match_is_not_a_view` |
| AC-001-61 | `KbMatches.test.tsx`: `AC-001-61 asks 600 ms after the summary stops changing, from 12 characters`, `AC-001-61 one request in flight and never the same summary twice`, `AC-001-61 sends only the trimmed summary, without credentials`, `AC-001-61 shows the heading, caption and each article with a new-tab link and its category`, `AC-001-61 hides on no matches, an error or a short summary`, `AC-001-61 drops an answer for an old summary`, `AC-001-61 the status region counts the matches`, `AC-001-61 renders titles and summaries as text`, `AC-001-61 has no axe violations with matches showing` (both themes); `NewTicketPage.test.tsx`: `AC-001-61 the section follows Suggested fixes and is absent signed out or for an account that can't file` |
| AC-001-62 | `e2e/kb-matches.spec.ts`: `AC-001-62 matching articles on Submit a Ticket`, `AC-001-62 signed out sends no match request`; `e2e/a11y.spec.ts`: `AC-001-62 Submit a Ticket with matching articles` |
| AC-001-46 | `ac_001_46_matches_keep_reading_live_content`, the existing `ac_001_46_*` tests |
| AC-011-5 | `lib/legal-content.test.ts`: `AC-011-5 the Privacy Policy says what Knowledge Base matching sends` |

## Delta notes
- **SPEC-001:** a new section "Matching articles on Submit a Ticket (CHG-039)" at the end, after "Modified by CHG-032", with these criteria, the Security rows, the test map and the index note; Scope's In list adds `POST /api/kb/matches` and the section. `decisions` adds Q418, Q428 and Q438 to Q442.
- **SPEC-011:** AC-011-5 (modified) with the sentence above; `decisions` adds Q441.
- **SPEC-006:** no change.
- **New:** `apps/web/src/pages/ticket/KbMatches.tsx`, `KbMatches.test.tsx`, `apps/web/e2e/kb-matches.spec.ts`. **Changed:** `apps/api/src/kb.rs`, `apps/api/src/kb/editor/tests/mod.rs`, `apps/web/src/lib/kb-api.ts`, `pages/NewTicketPage.tsx` and its test, `lib/legal-content.ts` and its test, `e2e/a11y.spec.ts`.
- **Copy:** "From the Knowledge Base", "These might fix it without a ticket.", "(opens in a new tab)", the status lines and the policy sentence; no jokes in the policy (AC-011-8).
- **`docs/features.md`:** CHG-039 moves to Shipped. **`docs/architecture.md`:** no change (no new module or convention). **`docs/build-journal.md`:** the milestone.

## What this leaves out (Q442)
Matching on the description or the type; matches in chat, on replies or in the KB Editor; a "This fixed it" or "Close without filing" action; counting or storing which articles were shown or opened; a full-text index; changing `/kb`'s own `q` search to full text; search highlighting; matching unpublished content for editors. Each is its own change.

## Needs Jon
Nothing to build, test or merge: this proposal and its build PR touch no gated path, so they merge themselves once their checks pass. No keys, cloud or Keycloak change.

Q438 to Q442 are logged 🟡 for you to override, in particular Q438 (this change next, over an Admin page for Agent grants, a sort menu and badges in Home's "My open tickets") and Q441 (one new Privacy Policy sentence, though nothing is kept or shared).
