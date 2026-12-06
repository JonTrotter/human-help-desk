---
id: SPEC-002
title: Accessibility and end-to-end quality
status: implemented
touches: [web, api]
trust-boundary: false
decisions: [Q82, Q108, Q124, Q132, Q208, Q209, Q210, Q112, Q276, Q277, Q278, Q279]
---

# SPEC-002: Accessibility and end-to-end quality

## Why
The web unit tests run in jsdom, which can't check color contrast. The design spec requires axe on every page, in both themes, at mobile and desktop widths (design-spec §8), and Q82 makes Playwright E2E a merge gate. This spec defines a Playwright suite that runs against the real production container, so every later page gets these checks for free.

## Scope
- In: the Playwright and axe suite in `apps/web/e2e/`, the `npm run e2e` script, the mobile nav drawer's focus behavior (design-spec §4), the app shell's nav list, the catch-all Not Found route, the `/api` JSON `404` fallback, the Something went wrong page, the offline banner and the API panic handler, and fixes for real violations axe finds.
- Out: other browsers, visual regression snapshots, DAST, the CI job itself (it already exists, human-help-desk#10), a server-side `404` status for unknown SPA paths, per-page document titles, and offline caching or queued changes.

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

**Error and offline states (CHG-025)**

*The "Something went wrong" page*
- **AC-002-13**: If a routed page throws while rendering, then the app shall render the "Something went wrong" page in place of that page, inside the app shell (the nav, top bar and footer stay):
  - the mascot (decorative, `aria-hidden`), then the H1 "Something went wrong"
  - the fact: "This page stopped working because of a problem on our side. Reload the page, or go back to Home."
  - a "Reload Page" primary button, which reloads the current address (`window.location.reload()`), and a secondary "Back to Home" link to `/`
  - one dry line after the actions, in small muted text: "Turning it off and on again works on most humans, too."

  It uses the Not Found page's centered card (AC-002-8). The nav item the route marks stays current.
- **AC-002-14**: The "Something went wrong" page shall render fixed text only. It never shows the error's message, name, stack or component stack, and never repeats the requested path or query (as AC-002-8), so neither a crafted URL nor data a page received can put its words on the page. The error is reported only through React's default console logging; nothing is sent over the network.
- **AC-002-15**: When the visitor navigates to a different path (a nav link, "Back to Home", or the browser's Back and Forward), the app shall drop the error and render the new route normally. Staying on the same path keeps the error page, so a page that throws on every render can't loop.
- **AC-002-16**: If the app shell itself throws while rendering, then the app shall render the same page content (AC-002-13, AC-002-14) without the shell, inside a `main` landmark. There, "Back to Home" is a plain link to `/` that loads the page fresh, because the router may be the part that failed.

*Offline*
- **AC-002-17**: While the browser reports it's offline (`navigator.onLine` is `false` when the shell mounts, or an `offline` event fires), the app shell shall show a banner directly below the top bar, on every page, that stays visible while the page scrolls:
  - a decorative `WifiOff` icon (`aria-hidden`) and the text "You're offline. Pages won't load and changes won't save until you're back."
  - `warning-subtle` background with `foreground` text and a bottom border, using tokens only

  The banner sits inside a `role="status"` region that's always in the DOM (empty while online), so screen readers announce it politely when it appears. It doesn't block the page, retry requests, or queue changes.
- **AC-002-18**: When an `online` event fires after the banner was shown, the app shell shall replace the banner's text with "You're back online." for 5 seconds, then empty the region. A further `offline` event in those 5 seconds shows the offline text again and cancels the timer. The listeners and timer are removed when the shell unmounts.

**API**
- **AC-002-10**: If a request's path is `/api` or starts with `/api/` and matches no API route, then the API shall return `404` with the JSON error body `{ "error": "No API route matches this path. Check the path." }` and `Cache-Control: no-store`, instead of the SPA's `index.html`. Every other unknown path still gets `index.html` with `200` (AC-002-4), and the SPA shows the Not Found page.
- **AC-002-19**: If a handler panics while handling a request, then the API shall return `500` with the JSON error body `{ "error": "Something went wrong on our side. Try again in a minute." }` and `Cache-Control: no-store`, and log the panic as an error with the request's method and path. The response never includes the panic's message or a backtrace. The server keeps serving: the next request on the same router succeeds. A panic after a streamed response has started (chat's SSE) can't change its status and is out of scope.

**End to end and accessibility**
- **AC-002-11** (E2E): The Playwright suite shall, at both viewports:
  - load `/built-by-bots` and `/no-such-page/at-all` directly, get `200` from the server, and see the H1 "Page not found" with no nav item marked current
  - follow "Back to Home" and land on Home
  - check that the nav (the sidebar on desktop, the opened drawer on mobile) has a Bot Directory link and no Built by Bots link
  - request `GET /api/no-such-route` and get `404` with a JSON body that has an `error` string

  (`/bots` left the unknown-path list in CHG-018, because it's now a page.)
- **AC-002-12**: axe shall report no violations (the AC-002-2 tags, color contrast included) on `/no-such-page/at-all` in the light and dark themes, at both viewports. That's 4 tests in `apps/web/e2e/a11y.spec.ts`, times the 2 viewport projects.
- **AC-002-20** (E2E): The Playwright suite (`e2e/error-states.spec.ts`) shall, at both viewports:
  - answer `GET /api/kb/articles/KB0000001` with `200` and the JSON body `null` (by `page.route`), open `/kb/KB0000001`, and see the H1 "Something went wrong", the "Reload Page" button and the nav (the sidebar on desktop, the "Open menu" button on mobile); then follow "Back to Home" and see Home, with no error page
  - open `/kb`, wait for "Popular articles", set the browser context offline, and see the banner's offline text in a `status` region; set it online and see "You're back online."
- **AC-002-21**: axe shall report no violations (the AC-002-2 tags, color contrast included) on the "Something went wrong" page (the AC-002-20 setup) and on `/kb` with the offline banner showing, in the light and dark themes. That's 4 tests in `apps/web/e2e/a11y.spec.ts`, times the 2 viewport projects.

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
- **Error and offline states (Q277 to Q279):** Penpot has no 500 or offline board. The page follows design-spec §5 (Errors: the mascot, the fact, the next action, one dry line) in the Not Found card; the banner follows §7 (Offline). React Router's `errorElement` needs a data router and `App.tsx` uses `BrowserRouter`, so a class error boundary does the job. Pages' own inline Error states (design-spec §7) are unchanged: the full-page error is only for render errors. The banner has no joke, since it's about the reader's own connection (Q278). Out: a service worker, offline caching or queued changes, automatic retries, sending client errors anywhere (no telemetry endpoint, Q154), a server-side `500` HTML page and per-page titles.

**Implementation (CHG-003):** `apps/web/playwright.config.ts`, `apps/web/e2e/` (`a11y`, `kb`, `nav-drawer` and `suite` specs, plus a token lookup helper), `apps/web/tsconfig.e2e.json`, the `NavDrawer` in `apps/web/src/components/app/AppShell.tsx` with unit tests in `AppShell.test.tsx`. axe found one real contrast failure: the top bar's "Ctrl K" hint used the placeholder color (4.18:1) for real text. It now uses `text-muted-foreground`.

**Implementation (CHG-004):** 4 more axe tests in `apps/web/e2e/a11y.spec.ts` for `/kb/KB0000001` (2 themes, times the 2 viewport projects), and `apps/web/e2e/kb-article.spec.ts`: feedback through to the thank-you line and a reload, list-to-article navigation, deep link and Related, the rail layout either side of 1280px, and the not-found state.

**Implementation (CHG-016):** `apps/web/src/pages/NotFoundPage.tsx`. `apps/web/src/App.tsx` keeps its pages in a `ROUTES` table, each with the nav item it marks current, renders them plus a `path="*"` Not Found route, and finds the current nav item with `matchRoutes` over the same table. `AppShell` no longer defaults `active` to `/`, so no item is current without one. `NAV` in `AppShell.tsx` drops Bot Directory and Built by Bots, with their icons. In `apps/api/src/main.rs`, `api_not_found` answers `/api`, `/api/` and `/api/{*rest}` for any method. axum prefers the static and parameter routes over the catch-all, so known routes and their `405`s are unchanged. Tests: `NotFoundPage.test.tsx` (AC-002-8), `AppShell.test.tsx` (AC-002-9), the `ac_002_10_*` tests in `main.rs`, `e2e/not-found.spec.ts` (AC-002-11) and 4 more tests in `e2e/a11y.spec.ts` (AC-002-12).

**Implementation (CHG-018):** `NAV` in `AppShell.tsx` has Bot Directory (`/bots`, the `Bot` icon) after Status. `AppShell.test.tsx` checks the 6 items in order (AC-002-9), and `e2e/not-found.spec.ts` drops `/bots` from the unknown paths and checks the nav has a Bot Directory link (AC-002-11).

**Implementation (CHG-023):** The app shell has a footer with the legal links on every page (SPEC-011, AC-011-9).

**Implementation (CHG-025):** `apps/web/src/components/app/ErrorBoundary.tsx` (a class with `getDerivedStateFromError`; `getDerivedStateFromProps` drops the error when `resetKey` changes; it keeps no copy of the error) and `apps/web/src/pages/ServerErrorPage.tsx` (`standalone` adds `<main id="main">` and swaps the router `Link` for `<a href="/">`). `AppRoutes` in `App.tsx` wraps `<Routes>` in a boundary keyed on `location.pathname`; `main.tsx` wraps `<App />` in an outer one. `apps/web/src/components/app/OfflineBanner.tsx` uses `apps/web/src/lib/use-online.ts`; `AppShell` renders it right after the top bar `<header>`, as a sticky `role="status"` region (`top-14`, `xl:top-[var(--layout-topbar-height)]`). The API's panic handler is `catch_panic` in `apps/api/src/main.rs`, a `from_fn` middleware that wraps the inner future in `futures-util`'s `catch_unwind`, rather than `tower-http`'s `CatchPanicLayer`: that layer's handler gets only the panic payload, so it can't log the method and path AC-002-19 asks for, and this needs no new Cargo feature. `with_layers` applies timeout, panic, then trace. `app_with_timeout` delegates to a private `app_with_extra_routes`, which the `ac_002_19_router_installs_the_panic_layer` test uses to add one panicking route to the production router. Tests: `ServerErrorPage.test.tsx`, `ErrorBoundary.test.tsx`, `OfflineBanner.test.tsx`, `AppShell.test.tsx`, the `ac_002_19_*` tests in `main.rs`, `e2e/error-states.spec.ts` (with `e2e/break-article.ts`) and 4 more tests in `e2e/a11y.spec.ts`. `KbArticlePage.test.tsx` (AC-001-29) and `StatusPage.test.tsx` (AC-005-7) now find their loading `status` region inside `main`, since the shell's offline region is always present.

## Delta
- CHG-003 (archived in `changes/archive/CHG-003-e2e-a11y/`): added AC-002-1 to AC-002-6.
- CHG-004 (archived in `changes/archive/CHG-004-kb-article/`): added AC-002-7.
- CHG-016 (archived in `changes/archive/CHG-016-not-found-and-nav/`): added AC-002-8 to AC-002-12, and the nav list, Not Found route and `/api` fallback to the scope.
- CHG-018 (archived in `changes/archive/CHG-018-bot-directory/`): modified AC-002-9 (Bot Directory back in the nav) and AC-002-11 (`/bots` is a page, and the nav has its link).
- CHG-025 (archived in `changes/archive/CHG-025-error-and-offline-states/`): added AC-002-13 to AC-002-21, and the Something went wrong page, the offline banner and the API panic handler to the scope.

## Modified by CHG-047 (Agent access for Admins)

- **AC-002-9** (modified by CHG-047): for an Admin the nav also lists "Agent access" (`/admin/agents`, right after Moderation; SPEC-003, AC-003-60), a routed page. Test: `AppShell.test.tsx`, `AC-003-60 Agent access shows only for admin, after Moderation`.
