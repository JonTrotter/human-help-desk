---
id: SPEC-002
title: Accessibility and end-to-end quality
status: implemented
touches: [web, api]
trust-boundary: false
decisions: [Q82, Q108, Q124, Q132, Q208, Q209, Q210, Q112]
---

# SPEC-002: Accessibility and end-to-end quality

## Why
The web unit tests run in jsdom, which can't check color contrast. The design spec requires axe on every page, in both themes, at mobile and desktop widths (design-spec §8), and Q82 makes Playwright E2E a merge gate. This spec defines a Playwright suite that runs against the real production container, so every later page gets these checks for free.

## Scope
- In: the Playwright and axe suite in `apps/web/e2e/`, the `npm run e2e` script, the mobile nav drawer's focus behavior (design-spec §4), the app shell's nav list, the catch-all Not Found route, the `/api` JSON `404` fallback, and fixes for real violations axe finds.
- Out: other browsers, visual regression snapshots, DAST, the CI job itself (it already exists, human-help-desk#10), a server-side `404` status for unknown SPA paths, per-page document titles, and a `500` or offline page.

## Acceptance criteria (EARS)
- **AC-002-1**: The E2E suite shall run against the app at `BASE_URL` (default `http://localhost:8080`). `npm run e2e` in `apps/web` runs it once in Chromium and exits, with a non-zero status if anything fails.
- **AC-002-2**: For every implemented route (`/` and `/kb`), axe shall report no violations tagged `wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa` or `wcag22aa`, color contrast included. This holds in the light and dark themes, at mobile (390×844) and desktop (1440×900) viewports. That's 8 combinations, each its own named test.
- **AC-002-3**: When a visitor opens `/kb` and searches for "coffee", the page shall list `KB0000001`. When they select a category card, it shall show as pressed. When they clear the search, the page shall return to Popular articles. This runs at both viewports.
- **AC-002-4**: When a visitor loads `/kb` directly (a deep link or a reload), the server shall respond `200` and the page shall render the Knowledge Base.
- **AC-002-5**: At the mobile viewport, when the visitor opens the ☰ menu, the nav drawer shall open, move focus into itself, and close on Escape, returning focus to the menu button.
- **AC-002-6**: If a test fails, then the suite shall keep a trace and a screenshot in `apps/web/playwright-report/`.
- **AC-002-7**: The E2E suite shall run axe on `/kb/KB0000001` in both themes at both viewports, with no violations, and cover feedback through to the thank-you state.

**Not Found page**
- **AC-002-8**: When a visitor opens a path that matches no route in `AppRoutes`, the app shall render the Not Found page inside the app shell:
  - the mascot (decorative, `aria-hidden`), then the H1 "Page not found"
  - the fact: "There's no page at this address. Check the link, or go back to Home."
  - a "Back to Home" button linking to `/`, and a secondary "Browse the Knowledge Base" link to `/kb`
  - one dry line after the actions, in small muted text: "Links like this are maintained by humans."

  The page never repeats the requested path, so a crafted URL can't put its words on the page (as AC-001-36 does for KB numbers). No nav item is marked current (`aria-current`). This covers paths under a known prefix too, such as `/kb/KB0000001/extra` and `/tickets/new/extra`.
- **AC-002-9**: The nav (the desktop sidebar and the mobile drawer, which share one list) shall list only pages that have a route, in design-spec §4 order. Today that's Home, Knowledge Base, Submit a Ticket, Ticket Queue, Status and Bot Directory (`/bots`, added back by CHG-018). Built by Bots stays hidden until its page ships, and CHG-011 adds it back after Bot Directory. Every nav item shall lead to a routed page, never to the Not Found page.

**API**
- **AC-002-10**: If a request's path is `/api` or starts with `/api/` and matches no API route, then the API shall return `404` with the JSON error body `{ "error": "No API route matches this path. Check the path." }` and `Cache-Control: no-store`, instead of the SPA's `index.html`. Every other unknown path still gets `index.html` with `200` (AC-002-4), and the SPA shows the Not Found page.

**End to end and accessibility**
- **AC-002-11** (E2E): The Playwright suite shall, at both viewports:
  - load `/built-by-bots` and `/no-such-page/at-all` directly, get `200` from the server, and see the H1 "Page not found" with no nav item marked current
  - follow "Back to Home" and land on Home
  - check that the nav (the sidebar on desktop, the opened drawer on mobile) has a Bot Directory link and no Built by Bots link
  - request `GET /api/no-such-route` and get `404` with a JSON body that has an `error` string

  (`/bots` left the unknown-path list in CHG-018, because it's now a page.)
- **AC-002-12**: axe shall report no violations (the AC-002-2 tags, color contrast included) on `/no-such-page/at-all` in the light and dark themes, at both viewports. That's 4 tests in `apps/web/e2e/a11y.spec.ts`, times the 2 viewport projects.

## Design
- **Tools:** `@playwright/test` and `@axe-core/playwright`, dev dependencies with exact versions. `apps/web/playwright.config.ts` runs Chromium only, with `baseURL` from `BASE_URL`, a `mobile` (390×844) and a `desktop` (1440×900) project, `trace: "retain-on-failure"`, `screenshot: "only-on-failure"`, and the HTML reporter writing to `playwright-report/` without opening it.
- **Themes:** set with `page.emulateMedia({ colorScheme })`, like a visitor's system setting (Q124; there's no toggle yet). Before axe runs, each test checks that the body background matches the theme's `background` token from `design/tokens/tokens.json`.
- **Separate suites:** Vitest includes only `src/**/*.test.{ts,tsx}` and excludes `e2e/`. Playwright's `testDir` is `e2e/`.
- **Nav drawer (design-spec §4):** `AppShell` moves focus to the drawer's ✕ button when it opens, traps Tab and Shift+Tab inside it, closes it on Escape, the ✕ button, the scrim or a nav link, and returns focus to the "Open menu" button. The ☰ button exposes `aria-expanded`.
- **Running locally:** `docs/running-e2e-tests.md`.
- **Not Found page (Q132, Q209):** Penpot has no 404 board. The page follows design-spec §5 (Errors) and §7 (Empty: the mascot, the fact, the next action, a dry line), in the same centered card as the KB "Article not found" state. The H1 uses `text-h1`, since it's the page's only heading. "Back to Home" is the primary button and "Browse the Knowledge Base" the secondary one. It's routed by `<Route path="*">`, the last route in `AppRoutes`.
- **Current nav item:** it comes from the matched route, not a path prefix, so `/kb/KB0000001/extra` (Not Found) marks nothing while `/kb/KB0000001` marks Knowledge Base.
- **Nav list (Q208):** only routed pages. Design-spec §4 keeps the full 7-item target list. Bot Directory came back in CHG-018 (SPEC-008).
- **API fallback (Q210):** unknown `/api` paths answer the JSON `404` before the SPA fallback. Method mismatches on known routes keep axum's `405`. The message is for developers and scripts, so it has no joke.

**Implementation (CHG-003):** `apps/web/playwright.config.ts`, `apps/web/e2e/` (`a11y`, `kb`, `nav-drawer` and `suite` specs, plus a token lookup helper), `apps/web/tsconfig.e2e.json`, the `NavDrawer` in `apps/web/src/components/app/AppShell.tsx` with unit tests in `AppShell.test.tsx`. axe found one real contrast failure: the top bar's "Ctrl K" hint used the placeholder color (4.18:1) for real text. It now uses `text-muted-foreground`.

**Implementation (CHG-004):** 4 more axe tests in `apps/web/e2e/a11y.spec.ts` for `/kb/KB0000001` (2 themes, times the 2 viewport projects), and `apps/web/e2e/kb-article.spec.ts`: feedback through to the thank-you line and a reload, list-to-article navigation, deep link and Related, the rail layout either side of 1280px, and the not-found state.

**Implementation (CHG-016):** `apps/web/src/pages/NotFoundPage.tsx`. `apps/web/src/App.tsx` keeps its pages in a `ROUTES` table, each with the nav item it marks current, renders them plus a `path="*"` Not Found route, and finds the current nav item with `matchRoutes` over the same table. `AppShell` no longer defaults `active` to `/`, so no item is current without one. `NAV` in `AppShell.tsx` drops Bot Directory and Built by Bots, with their icons. In `apps/api/src/main.rs`, `api_not_found` answers `/api`, `/api/` and `/api/{*rest}` for any method. axum prefers the static and parameter routes over the catch-all, so known routes and their `405`s are unchanged. Tests: `NotFoundPage.test.tsx` (AC-002-8), `AppShell.test.tsx` (AC-002-9), the `ac_002_10_*` tests in `main.rs`, `e2e/not-found.spec.ts` (AC-002-11) and 4 more tests in `e2e/a11y.spec.ts` (AC-002-12).

**Implementation (CHG-018):** `NAV` in `AppShell.tsx` has Bot Directory (`/bots`, the `Bot` icon) after Status. `AppShell.test.tsx` checks the 6 items in order (AC-002-9), and `e2e/not-found.spec.ts` drops `/bots` from the unknown paths and checks the nav has a Bot Directory link (AC-002-11).

**Implementation (CHG-023):** The app shell has a footer with the legal links on every page (SPEC-011, AC-011-9).

## Delta
- CHG-003 (archived in `changes/archive/CHG-003-e2e-a11y/`): added AC-002-1 to AC-002-6.
- CHG-004 (archived in `changes/archive/CHG-004-kb-article/`): added AC-002-7.
- CHG-016 (archived in `changes/archive/CHG-016-not-found-and-nav/`): added AC-002-8 to AC-002-12, and the nav list, Not Found route and `/api` fallback to the scope.
- CHG-018 (archived in `changes/archive/CHG-018-bot-directory/`): modified AC-002-9 (Bot Directory back in the nav) and AC-002-11 (`/bots` is a page, and the nav has its link).
