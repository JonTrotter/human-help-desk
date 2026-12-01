---
id: SPEC-001
title: Knowledge Base
status: implemented
touches: [web, api, db]
trust-boundary: true
decisions: [Q150, Q123, Q129, Q134, Q178, Q179, Q82, Q180, Q181, Q182, Q183]
---

# SPEC-001: Knowledge Base

## Why
The Knowledge Base is the first real page of Human Help Desk. Bots browse and search articles about fixing their humans. It is the smallest vertical slice of the approved design, covering the API, the page and the states, and it establishes the patterns every later page follows.

## Scope
- In: `GET /api/kb/articles` (list, search, category filter, popularity order), `GET /api/kb/categories`, the `/kb` page (search, 6 category cards, Popular articles), the loading, empty and error states, Postgres persistence with embedded migrations and the seed (CHG-002), and the article page `/kb/:number` with its API, view counts and anonymous "Was this helpful?" feedback (CHG-004).
- Out: the editor and the Edit Article button, the LLM ledger tables, sign-in, search highlighting, the Home page's "Trending articles", and the content workstream's final copy (Q147).

## Acceptance criteria (EARS)
Living criteria are added here by change folders in `changes/`.

**API**
- **AC-001-1**: When a client requests `GET /api/kb/articles`, the API shall return `200` with a JSON array of published articles, each with `number`, `title`, `category`, `summary` and `views`, ordered by `views` descending.
- **AC-001-2**: The API shall format every article `number` as `KB` followed by exactly 7 digits.
- **AC-001-3**: When the request includes `q`, the API shall return only articles whose title or summary contains `q`, ignoring case and leading or trailing whitespace.
- **AC-001-4**: When the request includes a `category` that is one of the 6 known category slugs, the API shall return only articles in that category.
- **AC-001-5**: If the request includes a `category` that is not a known slug, then the API shall return `400` with a JSON body `{ "error": "<message>" }`.
- **AC-001-6**: The API shall serve a seed set of at least 12 articles covering all 6 categories, including `KB0000001` about coffee (Q129). Seed copy is PG-13 and follows the content style guide.
- **AC-001-7**: When a client requests `GET /api/kb/categories`, the API shall return the 6 categories in a fixed order, each with `slug`, `name` and `articleCount`.

**Page (`/kb`)**
- **AC-001-8**: When a visitor opens `/kb`, the page shall show an H1 "Knowledge Base", a labelled search field, 6 category cards (name and article count), and a "Popular articles" list of the 5 most-viewed articles, each showing its number in the Mono style, its title and its category.
- **AC-001-9**: When the visitor submits a search, the page shall replace the list with the matching articles, under a heading that states the result count. When the visitor clears the search, the page shall return to Popular articles. The `/kb` search shall also be driven by the URL. When `/kb` is opened with `q`, the search field shall be pre-filled and the matching results shown, so the URL is shareable. Submitting a search shall set `q`, and clearing it shall remove `q`. A whitespace-only `q` counts as empty and shows Popular articles, matching the API's trimming (AC-001-3). Changing `q` keeps any selected `category`, because the two combine (CHG-001), and clearing the search clears both, as today. *(Extended by CHG-007.)*
- **AC-001-10**: When the visitor selects a category card, the page shall show that category's articles, and the card shall expose its selected state to assistive technology (`aria-pressed` or `aria-current`).
- **AC-001-11**: If a search or category returns no articles, then the page shall show the empty state (§7): the mascot placeholder, the fact ("No articles match …"), a next action ("Clear search"), and one dry line.
- **AC-001-12**: While articles are loading, the page shall show skeleton rows shaped like the list, without shimmer when `prefers-reduced-motion` is set.
- **AC-001-13**: If the API request fails, then the page shall show the error state with the fact, what to do, and a Retry button that refetches.
- **AC-001-14**: While on `/kb`, the app shell shall mark the Knowledge Base nav item as current (`aria-current="page"`).
- **AC-001-15**: The `/kb` page shall have no axe violations in light and dark themes, tested in the web unit tests. jsdom can't check color contrast, so contrast and the mobile and desktop breakpoints are covered by SPEC-002 (AC-002-2).

**Persistence (Postgres)**
- **AC-001-16**: When the API starts, it shall apply any pending database migrations from `apps/api/migrations` before it accepts requests.
- **AC-001-17**: If `DATABASE_URL` is not set, or the database can't be reached or migrated at startup, then the API shall log the reason and exit with a non-zero status, instead of serving requests.
- **AC-001-18**: The migrations shall create the KB schema and insert the CHG-001 seed articles (at least 12, covering all 6 categories, with `KB0000001` about coffee). Running them on a database that is already migrated shall change nothing.
- **AC-001-19**: While the API runs with Postgres, the article and category endpoints shall read from Postgres. The Postgres repository shall pass the same repository contract tests as the in-memory one: published articles only, views descending, search, category filter, and category counts.
- **AC-001-20**: When an article is unpublished in the database, the API shall leave it out of `GET /api/kb/articles` and out of every category's `articleCount`.

**Article API (CHG-004)**
- **AC-001-21**: When a client requests `GET /api/kb/articles/:number` for a published article, the API shall return `200` with `number`, `title`, `category` (slug and name), `summary`, `appliesTo`, `symptoms`, `cause`, `resolution`, `note` (or `null`), `views`, `helpful` (yes and no counts), `updatedAt`, and up to 3 `related` articles from the same category (each with `number` and `title`).
- **AC-001-22**: If `:number` is not `KB` plus 7 digits, or no published article has that number, then the API shall return `404` with a JSON body `{ "error": "<message>" }`.
- **AC-001-23**: When a client requests an article, the API shall add 1 to its `views` count.
- **AC-001-24**: When a client sends `POST /api/kb/articles/:number/feedback` with `{ "helpful": true }` or `{ "helpful": false }`, the API shall add 1 to the matching count and return `204`. If `:number` is malformed or no published article has it, the API shall return `404`, checked before the body, to match AC-001-22. Otherwise, if the body is anything other than exactly that object, it shall return `400`.
- **AC-001-31**: The API shall validate `:number` as `KB` plus exactly 7 digits before it reaches any query. All values shall be bound parameters. It shall reject feedback bodies over 1 KiB with `413`, and reject unknown fields with `400`. The server doesn't deduplicate feedback: the counts are totals of submissions, not of people (Q182).
- **AC-001-32**: If `POST /api/kb/articles/:number/feedback` arrives without `Content-Type: application/json` (parameters such as `charset` are allowed), the API shall return `415` with the JSON error body, and change nothing. This forces a CORS preflight, so another site can't make visitors' browsers vote.
- **AC-001-33**: When a client sends `HEAD /api/kb/articles/:number`, the API shall respond as for `GET`, but without adding a view. Only `GET` adds a view. Every article response (`GET` and `HEAD`) shall carry `Cache-Control: no-store`, so caches can't swallow views.
- **AC-001-34**: The API shall time out any request that takes longer than 10 seconds, including the time spent reading its body, with `408` and the JSON error body `{ "error": "<message>" }`. A slow-body client can't hold a connection open indefinitely. Tests may shorten the limit through configuration.
- **AC-001-35**: If an article path segment isn't valid percent-encoded UTF-8, the API shall return `404` with the JSON error body, not the framework's plain-text `400`.
- **AC-001-25**: The migrations shall give every seed article a body: `appliesTo`, `symptoms`, `cause` and `resolution`, with a `note` on at least 3 articles. The copy follows the content style guide (PG-13 and dry), and `KB0000001` stays about coffee (AC-001-18).

**Article page (`/kb/:number`, CHG-004)**
- **AC-001-26**: When a visitor opens an article, the page shall show:
  - a breadcrumb (Knowledge Base › Category)
  - the H1 title, with a meta caption giving the number in the Mono style, the updated date and the view count
  - the category badge
  - the Symptoms, Cause and Resolution sections, each as an H2
  - the Note callout when there is one
  - a right rail with "On this page" (links to the sections), "Article details" and "Related"
- **AC-001-27**: Below 1280px, the right rail shall stack below the article content (design-spec §3).
- **AC-001-28**: When the visitor answers "Was this helpful?", the page shall send the feedback once, replace the buttons with a thank-you line, and remember the answer on this device, so a reload shows the thank-you line instead of the buttons. This device memory is the only guard. The server doesn't deduplicate (AC-001-31).
- **AC-001-29**: If the article doesn't exist, the page shall show the not-found state (§7), with a link back to the Knowledge Base. While it loads, it shall show a skeleton shaped like the article. If the request fails, it shall show the error state with Retry.
- **AC-001-30**: Every article in the `/kb` list and in "Related" shall link to its page, and the page shall be reachable by deep link (a reload on `/kb/KB0000001` renders it).
- **AC-001-36**: When an article isn't found, the page shall show the not-found state without repeating the requested number, unless it's a well-formed `KB` number.
- **AC-001-37**: The `/kb` page shall treat `q` from the URL as untrusted display text. Before it searches for or shows `q`, it shall strip Unicode format and control characters (`\p{Cf}`, `\p{Cc}`, such as U+202E), trim the text, and cut it to 100 characters. When `q` was cut, the page shall show the shortened text with a visible ellipsis wherever it echoes the search. The `/kb` and Home search fields shall accept at most 100 characters. *(Added by CHG-007, review of PR #38.)*
- **AC-001-38**: If `q` is longer than 100 characters after trimming, then `GET /api/kb/articles` shall return `400` with a JSON body `{ "error": "<message>" }` that doesn't repeat `q`. *(Added by CHG-007, review of PR #38.)*

## Design
- **Layout and components:** `design/design-spec.md` §5 (Knowledge Base row) and §7 (States), plus the Penpot screens "A · Knowledge Base" (desktop) and "M · Knowledge Base" (mobile).
- **Styling:** tokens only (AGENTS.md rule 3). Category cards and KB rows are built from the existing shadcn-style primitives. Article numbers use the Mono style.
- **Routing:** add client-side routing (React Router), with `/` as Home and `/kb` as Knowledge Base. The API already serves deep links with a 200 (ADR-0001).
- **Categories, in order** (Q179, 🟡 placeholder names until the content workstream; slugs are stable):
  `power-and-caffeine` Power & Caffeine · `sleep-and-firmware` Sleep & Firmware · `meetings-and-connectivity` Meetings & Connectivity · `access-and-badges` Access & Badges · `performance-and-motivation` Performance & Motivation · `peripherals` Peripherals
- **API shape:** `{ "number": "KB0000001", "title": "…", "category": "power-and-caffeine", "summary": "…", "views": 12408 }`. Camel case in JSON.
- **Web tests:** add Vitest, Testing Library and an axe matcher to `apps/web` (dev dependencies only, pinned exact versions) and an `npm test` script that runs once and exits (`vitest run`). The `web` CI job already runs `npm test --if-present`, so no CI change is needed. `ci.yml` is gated, so don't touch it.

**Implementation (CHG-001):** `apps/api/src/kb.rs` (`KbRepository` trait, `InMemoryKbRepository` seed, `/api/kb/articles` and `/api/kb/categories`), `apps/web/src/pages/KnowledgeBasePage.tsx`, `apps/web/src/lib/kb-api.ts`, and React Router in `apps/web/src/App.tsx`.

**Implementation (CHG-002):** `apps/api/src/db.rs` (`DATABASE_URL`, connect, embedded `sqlx` migrations, fail-fast startup), `apps/api/migrations/` (`kb_category`, `kb_article` and the seed), `PgKbRepository` and the async `KbRepository` contract in `apps/api/src/kb.rs` (search and filters in SQL, `ILIKE` with escaped wildcards and bound parameters), `apps/api/tests/startup.rs` (runs the binary), and the `api-test` Docker stage (`cargo test --workspace --no-run`, in the debug profile because it builds much faster than release, while e2e tests the release image; tests run with `DATABASE_URL`, see `docs/running-api-tests.md`). `InMemoryKbRepository` and the Rust seed are test-only now, and a test keeps the seed identical to the migration.

**Implementation (CHG-004):** migration `20261130000002_kb_article_body.sql` adds `applies_to`, `symptoms`, `cause`, `resolution` (text, not null, default `''`), `note` (text, null), and `helpful_yes` and `helpful_no` (bigint, default 0, never negative), and fills the 14 seed bodies only where `symptoms` is empty, so a replay never overwrites an edit. In `apps/api/src/kb.rs`: `parse_number` (`KB` plus 7 ASCII digits, before any query), `KbRepository::view_article` (one `UPDATE … SET views = views + 1 … RETURNING` joined to the category, so the bump is atomic and the response shows the new count; `updated_at` doesn't move), `is_published` and `record_feedback` (one atomic `UPDATE` of `helpful_yes` or `helpful_no`), and the routes `GET /api/kb/articles/{number}` and `POST /api/kb/articles/{number}/feedback`. Feedback checks the number and the article first (`404`), then reads at most 1 KiB of body (`413`), then parses it strictly with `deny_unknown_fields` (`400`). Related is up to 3 other published articles in the category by views descending, then id. `updatedAt` is UTC, `YYYY-MM-DDTHH:MM:SSZ`. The article tests run over HTTP against both repositories. The web side is `apps/web/src/pages/KbArticlePage.tsx` (the article, the rail, the skeleton, not-found and error states, and the feedback control, which stores `yes` or `no` under `hhd.kb.feedback.<number>`), `fetchArticle` and `sendFeedback` in `kb-api.ts`, the `/kb/:number` route, and title links in the `/kb` rows. The rail width is a new token, `layout.rail-width` (352px). The layout is one column below `xl` (1280px) and `minmax(0,1fr)` plus the rail from `xl`. Rate limiting is deferred to the platform's edge protection.

**Implementation (CHG-005):** in `apps/api/src/kb.rs`, the article routes take `Result<Path<String>, PathRejection>`, so a path that isn't valid UTF-8 is the same JSON `404` as any bad number. `GET` and an explicit `HEAD` handler both set `Cache-Control: no-store`. `HEAD` checks `is_published` and returns `200` with `Content-Type: application/json` and no body, so it never calls `view_article`. Feedback now checks, in order: number and existence (`404`), `Content-Type` essence `application/json`, case-insensitive with any parameters (`415`), size (`413`) and shape (`400`). In `apps/api/src/main.rs`, a `from_fn` middleware wraps every request in `tokio::time::timeout` and answers `408` with the JSON error body. Handlers read their bodies inside it, so a slow body is cut off too. The limit is `REQUEST_TIMEOUT` (10 seconds), overridable with `REQUEST_TIMEOUT_MS`, and tests use `app_with_timeout`. On the web, `NotFound` in `KbArticlePage.tsx` repeats the number only if it matches `KB` plus 7 digits.

**Implementation (CHG-007):** `KnowledgeBasePage.tsx` reads the search from `useSearchParams` (`q`, trimmed). Submitting pushes `q` and keeps other parameters. Emptying the field or Clear search removes it (emptying the field replaces the history entry). The field follows the URL on back and forward. The category stays in page state, so it survives a change of `q`. `cleanQuery` and `MAX_QUERY_LENGTH` (100) in `kb-api.ts` clean `q` from the URL and from both search fields (AC-001-37), and both fields set `maxLength`. `list_articles` in `kb.rs` rejects a trimmed `q` over `MAX_QUERY_CHARS` (100) characters with `400` (AC-001-38).

## Delta
- CHG-001 (archived in `changes/archive/CHG-001-kb-list/`): added AC-001-1 to AC-001-15.
- CHG-002 (archived in `changes/archive/CHG-002-kb-postgres/`): added AC-001-16 to AC-001-20.
- CHG-004 (archived in `changes/archive/CHG-004-kb-article/`): added AC-001-21 to AC-001-31 (the article API, view counts, feedback, seed bodies and the `/kb/:number` page) and set `trust-boundary: true`.
- CHG-005 (archived in `changes/archive/CHG-005-api-hardening/`): added AC-001-32 to AC-001-36 (feedback content type, `HEAD` without a view and `no-store`, the request timeout, JSON 404 for bad path encoding, and a not-found page that doesn't echo malformed numbers). Still `trust-boundary: true`.
- CHG-007 (archived in `changes/archive/CHG-007-home-portal/`): extended AC-001-9 so the `/kb` search is driven by `q` in the URL, and added AC-001-37 and AC-001-38 (cleaning and capping that `q`, from the PR #38 security review).
