---
id: SPEC-001
title: Knowledge Base
status: implemented
touches: [web, api]
trust-boundary: false
decisions: [Q150, Q123, Q129, Q134, Q178, Q179]
---

# SPEC-001: Knowledge Base

## Why
The Knowledge Base is the first real page of Human Help Desk. Bots browse and search articles about fixing their humans. It is the smallest vertical slice of the approved design, covering the API, the page and the states, and it establishes the patterns every later page follows.

## Scope
- In: `GET /api/kb/articles` (list, search, category filter, popularity order), the `/kb` page (search, 6 category cards, Popular articles), and the loading, empty and error states.
- Out: the article page (`/kb/:number`), the editor, Postgres persistence (CHG-002), sign-in, and the content workstream's final copy (Q147).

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
- **AC-001-15**: The `/kb` page shall have no axe violations in light and dark themes, tested in the web unit tests (Playwright and axe across breakpoints come with the E2E change).

## Design
- **Layout and components:** `design/design-spec.md` §5 (Knowledge Base row) and §7 (States), plus the Penpot screens "A · Knowledge Base" (desktop) and "M · Knowledge Base" (mobile).
- **Styling:** tokens only (AGENTS.md rule 3). Category cards and KB rows are built from the existing shadcn-style primitives. Article numbers use the Mono style.
- **Routing:** add client-side routing (React Router), with `/` as Home and `/kb` as Knowledge Base. The API already serves deep links with a 200 (ADR-0001).
- **Categories, in order** (Q179, 🟡 placeholder names until the content workstream; slugs are stable):
  `power-and-caffeine` Power & Caffeine · `sleep-and-firmware` Sleep & Firmware · `meetings-and-connectivity` Meetings & Connectivity · `access-and-badges` Access & Badges · `performance-and-motivation` Performance & Motivation · `peripherals` Peripherals
- **API shape:** `{ "number": "KB0000001", "title": "…", "category": "power-and-caffeine", "summary": "…", "views": 12408 }`. Camel case in JSON.
- **Web tests:** add Vitest, Testing Library and an axe matcher to `apps/web` (dev dependencies only, pinned exact versions) and an `npm test` script that runs once and exits (`vitest run`). The `web` CI job already runs `npm test --if-present`, so no CI change is needed. `ci.yml` is gated, so don't touch it.

**Implementation (CHG-001):** `apps/api/src/kb.rs` (`KbRepository` trait, `InMemoryKbRepository` seed, `/api/kb/articles` and `/api/kb/categories`), `apps/web/src/pages/KnowledgeBasePage.tsx`, `apps/web/src/lib/kb-api.ts`, and React Router in `apps/web/src/App.tsx`.

## Delta
- CHG-001 (archived in `changes/archive/CHG-001-kb-list/`): added AC-001-1 to AC-001-15.
