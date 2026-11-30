---
id: SPEC-001
title: Knowledge Base
status: implemented
touches: [web, api, db]
trust-boundary: false
decisions: [Q150, Q123, Q129, Q134, Q178, Q179, Q82, Q180, Q181]
---

# SPEC-001: Knowledge Base

## Why
The Knowledge Base is the first real page of Human Help Desk. Bots browse and search articles about fixing their humans. It is the smallest vertical slice of the approved design, covering the API, the page and the states, and it establishes the patterns every later page follows.

## Scope
- In: `GET /api/kb/articles` (list, search, category filter, popularity order), `GET /api/kb/categories`, the `/kb` page (search, 6 category cards, Popular articles), the loading, empty and error states, and Postgres persistence with embedded migrations and the seed (CHG-002).
- Out: the article page (`/kb/:number`), the editor, the LLM ledger tables, sign-in, and the content workstream's final copy (Q147).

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
- **AC-001-9**: When the visitor submits a search, the page shall replace the list with the matching articles, under a heading that states the result count. When the visitor clears the search, the page shall return to Popular articles.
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

## Design
- **Layout and components:** `design/design-spec.md` §5 (Knowledge Base row) and §7 (States), plus the Penpot screens "A · Knowledge Base" (desktop) and "M · Knowledge Base" (mobile).
- **Styling:** tokens only (AGENTS.md rule 3). Category cards and KB rows are built from the existing shadcn-style primitives. Article numbers use the Mono style.
- **Routing:** add client-side routing (React Router), with `/` as Home and `/kb` as Knowledge Base. The API already serves deep links with a 200 (ADR-0001).
- **Categories, in order** (Q179, 🟡 placeholder names until the content workstream; slugs are stable):
  `power-and-caffeine` Power & Caffeine · `sleep-and-firmware` Sleep & Firmware · `meetings-and-connectivity` Meetings & Connectivity · `access-and-badges` Access & Badges · `performance-and-motivation` Performance & Motivation · `peripherals` Peripherals
- **API shape:** `{ "number": "KB0000001", "title": "…", "category": "power-and-caffeine", "summary": "…", "views": 12408 }`. Camel case in JSON.
- **Web tests:** add Vitest, Testing Library and an axe matcher to `apps/web` (dev dependencies only, pinned exact versions) and an `npm test` script that runs once and exits (`vitest run`). The `web` CI job already runs `npm test --if-present`, so no CI change is needed. `ci.yml` is gated, so don't touch it.

**Implementation (CHG-001):** `apps/api/src/kb.rs` (`KbRepository` trait, `InMemoryKbRepository` seed, `/api/kb/articles` and `/api/kb/categories`), `apps/web/src/pages/KnowledgeBasePage.tsx`, `apps/web/src/lib/kb-api.ts`, and React Router in `apps/web/src/App.tsx`.

**Implementation (CHG-002):** `apps/api/src/db.rs` (`DATABASE_URL`, connect, embedded `sqlx` migrations, fail-fast startup), `apps/api/migrations/` (`kb_category`, `kb_article` and the seed), `PgKbRepository` and the async `KbRepository` contract in `apps/api/src/kb.rs` (search and filters in SQL, `ILIKE` with escaped wildcards and bound parameters), `apps/api/tests/startup.rs` (runs the binary), and the `api-test` Docker stage (`cargo test --release --no-run`; tests run with `DATABASE_URL`, see `docs/running-api-tests.md`). `InMemoryKbRepository` and the Rust seed are test-only now, and a test keeps the seed identical to the migration.

## Delta
- CHG-001 (archived in `changes/archive/CHG-001-kb-list/`): added AC-001-1 to AC-001-15.
- CHG-002 (archived in `changes/archive/CHG-002-kb-postgres/`): added AC-001-16 to AC-001-20.
