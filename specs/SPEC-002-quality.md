---
id: SPEC-002
title: Accessibility and end-to-end quality
status: implemented
touches: [web, api]
trust-boundary: false
decisions: [Q82, Q108, Q124, Q132, Q208, Q209, Q210, Q112, Q276, Q277, Q278, Q279, Q492, Q493, Q494, Q495, Q496, Q531, Q532, Q533, Q534, Q535, Q546, Q573, Q574, Q575, Q576, Q577, Q578, Q579, Q580, Q581, Q582, Q583, Q584, Q585, Q586, Q587, Q588, Q589, Q590, Q592, Q593, Q594, Q595, Q596, Q597, Q598, Q599, Q600, Q612, Q613, Q614, Q615, Q616, Q628, Q629, Q630, Q631, Q632, Q633, Q634, Q635, Q636, Q637, Q638, Q661, Q662, Q663, Q664, Q665, Q666, Q667, Q668, Q669, Q670, Q671]
---

# SPEC-002: Accessibility and end-to-end quality

## Why
The web unit tests run in jsdom, which can't check color contrast. The design spec requires axe on every page, in both themes, at mobile and desktop widths (design-spec §8), and Q82 makes Playwright E2E a merge gate. This spec defines a Playwright suite that runs against the real production container, so every later page gets these checks for free.

## Scope
- In: the Playwright and axe suite in `apps/web/e2e/`, the `npm run e2e` script, the mobile nav drawer's focus behavior (design-spec §4), the app shell's nav list, the catch-all Not Found route, the `/api` JSON `404` fallback, a server-side `404` status for unknown SPA paths (CHG-064), the Something went wrong page, the offline banner and the API panic handler, the top bar's global search and its Ctrl/⌘ K palette, the palette's actions (CHG-068), the "/" shortcut and its off switch (CHG-072), per-page document titles, the unread count in the title (CHG-071), and focus, scroll and an announcement when the page changes, the loading line on slow page loads (CHG-063), security headers on every response (CHG-066), loading each page's code on demand, and the build's size limit (CHG-075), cache headers for the static directory's files (CHG-076), and fixes for real violations axe finds.
- Out: other browsers, visual regression snapshots, DAST, the CI job itself (it already exists, human-help-desk#10), offline caching or queued changes, and `Strict-Transport-Security` (the TLS edge's), CSP violation reports and Trusted Types (CHG-066).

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
- **AC-002-10**: If a request's path is `/api` or starts with `/api/` and matches no API route, then the API shall return `404` with the JSON error body `{ "error": "No API route matches this path. Check the path." }` and `Cache-Control: no-store`, instead of the SPA's `index.html`. Every other path that isn't a file gets `index.html`: with `200` when it matches a route in `config/spa-routes.json` (AC-002-4, AC-002-44), and with `404` otherwise (AC-002-45); the SPA shows the Not Found page for the second. (Modified by CHG-064.)
- **AC-002-19**: If a handler panics while handling a request, then the API shall return `500` with the JSON error body `{ "error": "Something went wrong on our side. Try again in a minute." }` and `Cache-Control: no-store`, and log the panic as an error with the request's method and path. The response never includes the panic's message or a backtrace. The server keeps serving: the next request on the same router succeeds. A panic after a streamed response has started (chat's SSE) can't change its status and is out of scope.

**End to end and accessibility**
- **AC-002-11** (E2E): The Playwright suite shall, at both viewports:
  - load `/built-by-bots` and `/no-such-page/at-all` directly, get `404` from the server (modified by CHG-064), and see the H1 "Page not found" with no nav item marked current
  - follow "Back to Home" and land on Home
  - check that the nav (the sidebar on desktop, the opened drawer on mobile) has a Bot Directory link and no Built by Bots link
  - request `GET /api/no-such-route` and get `404` with a JSON body that has an `error` string

  (`/bots` left the unknown-path list in CHG-018, because it's now a page.)
- **AC-002-12**: axe shall report no violations (the AC-002-2 tags, color contrast included) on `/no-such-page/at-all` in the light and dark themes, at both viewports. That's 4 tests in `apps/web/e2e/a11y.spec.ts`, times the 2 viewport projects.
- **AC-002-20** (E2E): The Playwright suite (`e2e/error-states.spec.ts`) shall, at both viewports:
  - answer `GET /api/kb/articles/KB0000001` with `200` and the JSON body `null` (by `page.route`), open `/kb/KB0000001`, and see the H1 "Something went wrong", the "Reload Page" button and the nav (the sidebar on desktop, the "Open menu" button on mobile); then follow "Back to Home" and see Home, with no error page
  - open `/kb`, wait for "Popular articles", set the browser context offline, and see the banner's offline text in a `status` region; set it online and see "You're back online."
- **AC-002-21**: axe shall report no violations (the AC-002-2 tags, color contrast included) on the "Something went wrong" page (the AC-002-20 setup) and on `/kb` with the offline banner showing, in the light and dark themes. That's 4 tests in `apps/web/e2e/a11y.spec.ts`, times the 2 viewport projects.

**Global search (CHG-049)**

**Opening it (Q494)**
- **AC-002-22**: The app shell shall open the search palette, a modal dialog with the accessible name "Search", from every page:
  - from 1280px, by the top bar's search trigger, which replaces CHG-003's inert field in the same place and size: a `button` styled as the field, with a `Search` icon (`aria-hidden`), the muted text "Search tickets, articles and bots…", and the shortcut hint "Ctrl K" (or "⌘ K" when the platform is macOS, iOS or iPadOS); its accessible name is "Search the help desk", with `aria-haspopup="dialog"` and `aria-keyshortcuts` by AC-002-62 (`"Control+K Meta+K /"` while the "/" shortcut is on; modified by CHG-072)
  - below 1280px, by a ghost icon button with the `Search` icon and the accessible name "Search the help desk" and the same `aria-keyshortcuts`, in the top bar before the account area
  - on any page and at any width, by Ctrl+K or ⌘+K (without Alt or Shift), even while focus is in a text field; the shell calls `preventDefault` so the browser's own shortcut doesn't run. The shortcut does nothing while the nav drawer or the chat panel is open, or when the event is already `defaultPrevented` or composing. Pressing it while the palette is open closes it.
  - on any page and at any width, by "/" outside text fields and dialogs, while the "/" shortcut is on (AC-002-60, AC-002-61; added by CHG-072)
  - opening it puts focus in its search field, empty, every time.

**What it searches (Q493)**
- **AC-002-23**: The palette shall show options in up to five groups, in this order, each a `role="group"` with a visible heading:
  - **"Pages"**: the nav's own items for this reader (`navFor`, so "Moderation" and "Agent access" only for the roles that see them in the nav), each going to its page. With an empty query it lists all of them; otherwise those whose label contains the query, ignoring case.
  - **"Actions"**: "Ask an Agent", the theme switch and the "/" shortcut's switch, by AC-002-53's rule, each running its action (AC-002-54, AC-002-62). (Added by CHG-068; modified by CHG-072.)
  - **"Tickets"**: from 2 characters of query, the first 5 rows of `GET /api/tickets?tab=all&q=<query>&page=1` through `fetchTicketQueue`, in the queue's order, each showing the summary (or "Ticket text deleted" when `contentDeleted`, AC-009-38), then the number, a priority chip and the state's label with, signed in, its one badge (AC-002-47), and going to `/tickets/<number>`; then, when there were any, "See all matching tickets", going to `/tickets?tab=all&q=<query>`.
  - **"Knowledge Base"**: from 2 characters, the first 5 articles of `GET /api/kb/articles?q=<query>` through `fetchArticles`, in the API's order (best match first, AC-001-70), each showing the number and the title, and going to `/kb/<number>`; then, when there were any, "See all matching articles", going to `/kb?q=<query>`.
  - **"Bots"**: from 2 characters, the first 5 of `filterPersonas(BOT_PERSONAS, 'all', query)`, each showing the name and the role label, and going to `/bots/<handle>`. Nothing is fetched (Q218).

  A group with no options isn't shown. The query is the `text` of `cleanQuery` (imported from `lib/kb-api.ts`, not re-implemented) applied to the field (control and format characters stripped, trimmed, cut to 100 characters); its `cut` flag is ignored, since the field shows what the visitor typed. Requests start 250 ms after the query last changed; a new query or closing the palette aborts any request still running, and a response for an older query is never shown. Each query makes at most one request per group, with the session cookie, and nothing else: no new route, no prefetch, nothing on open. (Modified by CHG-065 and CHG-068.)

**Choosing an option (Q494)**
- **AC-002-24**: The palette shall follow the ARIA combobox pattern with a listbox popup:
  - the field is a `combobox` with `aria-expanded`, `aria-controls` naming the listbox, `aria-autocomplete="list"` and `aria-activedescendant` naming the active option; options are `role="option"` and aren't focusable, so focus stays in the field
  - the first option is active whenever the list changes; Down and Up move through every option across groups and wrap at the ends; the active option is scrolled into view and has `aria-selected="true"`
  - Enter, a click or a tap on an option goes to its path with the router (or, for an action, runs it, AC-002-54), closes the palette and returns focus to whatever opened it (for "Ask an Agent", once the chat panel closes) (the trigger, the icon button, or the element focused when the shortcut was pressed, if it's still in the page; otherwise the trigger for the current width) (modified by CHG-068)
  - Escape, a click on the scrim, the mobile "Close search" button, or Ctrl/⌘ K closes it with the same focus return and goes nowhere
  - Tab and Shift+Tab stay inside the dialog (the field, and below 1280px the close button), as in the nav drawer
  - a `role="status"` region inside the dialog says "Searching…" while any group's request is running, then "<n> results" (or "1 result"), where <n> counts every option except "See all" (Pages included, so it matches what the list shows), or "No matches. Try fewer words." when every group is empty; it's empty while the query is under 2 characters

**How it looks (Q494)**
- **AC-002-25**: From 1280px the palette shall be a `card` panel 640 px wide, centered, 96 px from the top, over a `black/50` scrim, with the field at the top, a `border` rule under it, and the groups below in a list at most 60 vh tall that scrolls. Below 1280px it fills the viewport, with the field and a ghost "Close search" icon button (`X`) in a header the height of the top bar.
  - a group heading is `text-caption text-muted-foreground`; an option is at least 44 px tall, with the main text `text-body` and its second text (number, state, role) `text-small text-muted-foreground`, and a ticket option's chip and badge as in AC-002-48 (modified by CHG-065); the active option has the `muted` background and a 2 px `primary` bar at its start, so the active state isn't shown by color alone
  - Pages options carry their nav icon; Actions options carry AC-002-55's (modified by CHG-068); Tickets, Knowledge Base and Bots options carry `Ticket`, `BookOpen` and `Bot`; "See all" options carry `ArrowRight`; every icon is `aria-hidden`
  - if one group's request fails, the palette shows "Couldn't search tickets." or "Couldn't search the Knowledge Base." below the list in `text-small text-destructive`, includes it in the status message, and keeps the other groups' results; the next query tries again
  - tokens only, no animation; axe reports no violations in either theme at either width

**What it keeps (Q493)**
- **AC-002-26**: The palette shall keep nothing once it closes and put nothing outside the page:
  - its query, results and errors live in the component's state only and are dropped when it closes; it writes nothing to `localStorage`, `sessionStorage`, cookies or the URL, except that the theme action stores the theme exactly as the toggle does (`hhd.theme`, AC-002-54, modified by CHG-068) and the shortcut action stores the shortcut's state exactly as Settings does (`hhd.shortcut.slash`, AC-002-61, modified by CHG-072), and has no recent searches
  - every result is React text: summaries, titles, names and the query are never rendered as markup
  - every option other than an action (modified by CHG-068) goes to a path on this site built from a fixed pattern (`/tickets/`, `/kb/`, `/bots/` or a nav `href`) with the number or handle passed through `encodeURIComponent`, and "See all" paths build their query with `URLSearchParams`; no path or URL from a response is ever followed

**The suite (Q495)**
- **AC-002-27** (E2E): The Playwright suite (`e2e/global-search.spec.ts`), at both viewports, shall:
  - signed out on `/`, open the palette (Control+K at desktop, the "Search the help desk" icon button at mobile), type "coffee", see "Human will not boot before coffee" under "Knowledge Base", choose it, land on `/kb/KB0000001`, and on reopening see an empty field
  - signed in as `user`, file a ticket with a unique summary, open the palette from the ticket page, type that summary's unique word, see the ticket's number under "Tickets", press Down until it's active and press Enter, and land on that ticket
  - press Escape with the palette open and see focus back on what opened it
  - run axe with the palette open, with results, in both themes

## Design
- **Tools:** `@playwright/test` and `@axe-core/playwright`, dev dependencies with exact versions. `apps/web/playwright.config.ts` runs Chromium only, with `baseURL` from `BASE_URL`, a `mobile` (390×844) and a `desktop` (1440×900) project, `trace: "retain-on-failure"`, `screenshot: "only-on-failure"`, and the HTML reporter writing to `playwright-report/` without opening it.
- **Themes:** set with `page.emulateMedia({ colorScheme })`, like a visitor's system setting (Q124), with no stored choice, so these tests exercise the system path; `e2e/theme.spec.ts` covers the toggle (CHG-055). Before axe runs, each test checks that the body background matches the theme's `background` token from `design/tokens/tokens.json`.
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

**Global search (CHG-049, Q492 to Q496):**

- **The existing routes, not a search API.** A `/api/search` route would have to repeat both scope rules (published-only articles, AC-001-69; `scope_for`, AC-006-40) and keep them in step. Calling the two routes the pages already call means each reader can't get anything the Knowledge Base or the Ticket Queue wouldn't show them, by construction, and the API doesn't change. The cost is two requests per query instead of one, and the ticket request returns a page of 20 of which 5 are shown; both are small next to a page load.
- **`tab=all` for tickets.** The palette is for finding a ticket, not working a queue, and a resolved ticket is still one you might look for. The queue's tabs stay the queue's.
- **2 characters, 250 ms, at most 5 per group.** One character matches nearly every article and ticket. 250 ms is long enough to skip most keystrokes and short enough to feel live. Five per group keeps the list inside one screen at 390×844 with all four groups; "See all" hands off to the page that shows the rest.
- **Pages with an empty query.** An empty palette that lists the pages is the "command" half of a command palette: Ctrl/⌘ K, two letters and Enter goes anywhere, and the list is `navFor`, so it never offers a page the nav wouldn't.
- **Bots in the browser.** The personas are static (Q218), so filtering them sends nothing. The placeholder said "humans", but nothing on the site is a searchable record of a human; it now says what it searches.
- **Hand-built, not the shadcn `Command`.** §11 names shadcn's `Command`, which wraps `cmdk` and Radix Dialog, neither of which is a dependency today. The shell already hand-builds two modal dialogs with the same focus rules (the nav drawer and the chat panel), and the combobox pattern is a field, a list and three keys. A new dependency for that adds supply-chain surface for no behavior the tests don't already pin.
- **"Search the help desk", not "Search".** The hero search on Home and the `/kb` search each have a submit button named "Search", and the E2E suite finds them by that exact name (`home.spec.ts`, `kb.spec.ts`); a second "Search" button in the top bar would make those lookups ambiguous and tell a screen-reader user nothing about which search it is.
- **Focus back to the opener.** Every way out returns focus where it came from, as the chat panel and the drawer do. After a navigation the opener is the top bar's trigger, which is still there.
- **The shortcut in text fields too.** Ctrl/⌘ K isn't a typing key in any field on the site (the KB Editor's toolbar has no link shortcut), and palettes that work from inside fields are what users of the genre expect. It's a modifier shortcut, so WCAG 2.1.4 (character key shortcuts) doesn't apply.

*Security (CHG-049):* `trust-boundary: false` for SPEC-002, and this change doesn't sit on any boundary: it adds no route, parameter, field or storage, and the API isn't touched.

| STRIDE | Threat | Mitigation | Test |
|---|---|---|---|
| Information disclosure | The palette shows a reader tickets or articles outside their view | It calls only `GET /api/tickets` (scope by `scope_for`, public-only signed out, AC-006-12, AC-006-39) and `GET /api/kb/articles` (published only, AC-001-69) with the reader's own session; it adds no request of its own (AC-002-23) | `lib/site-search.test.ts`: `AC-002-23 tickets come only from fetchTicketQueue and articles only from fetchArticles`; `SearchPalette.test.tsx`: `AC-002-23 makes one request per group per query and none on open` |
| Information disclosure | A previous query or its results show to the next person on a shared browser, or after sign-out | Query, results and errors live in component state and are dropped on close; nothing goes to storage, cookies or the URL; every open starts empty (AC-002-22, AC-002-26) | `SearchPalette.test.tsx`: `AC-002-26 keeps nothing after it closes`, `AC-002-26 writes nothing to storage or the URL` |
| Tampering | A ticket summary, article title or the query injects markup | All render as React text; the query is cleaned by `cleanQuery` before it's sent or used (AC-002-23, AC-002-26) | `SearchPalette.test.tsx`: `AC-002-26 renders summaries, titles and the query as text` |
| Spoofing | A crafted ticket number, handle or response value sends the reader off-site, or to a path they didn't choose | Paths come from fixed patterns with `encodeURIComponent` on the number or handle, and `URLSearchParams` for "See all"; nothing from a response is followed as a URL (AC-002-26) | `lib/site-search.test.ts`: `AC-002-26 every path is on this site and encodes its parts` |
| Denial of service | Typing floods the API with requests | 2-character minimum, a 250 ms debounce, the previous request aborted, one request per group per query, and the routes' own 100-character `q` limit (AC-002-23) | `SearchPalette.test.tsx`: `AC-002-23 waits 250 ms, aborts the previous request and ignores stale responses` |

Repudiation and elevation of privilege: unchanged. The "Moderation" and "Agent access" options follow the nav (`navFor`), and the API still decides those pages (AC-009-11, AC-003-57).

**Accepted:** the GET requests sit outside the edge's `POST /api/*` rate limit (Q290), as the `/kb` and `/tickets` searches already do; the debounce and abort keep one person's typing to a few requests a second.

*Tests (CHG-049):*

| AC | Tests ||---|---|
| AC-002-22 | `AppShell.test.tsx`: `AC-002-22 the desktop trigger replaces the field and opens the palette`, `AC-002-22 the mobile icon button opens the palette`, `AC-002-22 Ctrl+K and Meta+K open and close it, also from a text field`, `AC-002-22 the shortcut is ignored while the drawer or chat panel is open`, `AC-002-22 the hint says ⌘ K on Apple platforms and Ctrl K elsewhere`; `SearchPalette.test.tsx`: `AC-002-22 opens with an empty, focused field` |
| AC-002-23 | `lib/site-search.test.ts`: `AC-002-23 the query uses cleanQuery's text and needs 2 characters`, `AC-002-23 pages match the nav for each role`, `AC-002-23 tickets come only from fetchTicketQueue and articles only from fetchArticles`; `SearchPalette.test.tsx`: `AC-002-23 shows pages for an empty query`, `AC-002-23 shows up to 5 per group in order with See all`, `AC-002-23 a deleted ticket shows Ticket text deleted`, `AC-002-23 bots are filtered without a request`, `AC-002-23 makes one request per group per query and none on open`, `AC-002-23 waits 250 ms, aborts the previous request and ignores stale responses` |
| AC-002-24 | `SearchPalette.test.tsx`: `AC-002-24 is a combobox with a listbox and active descendant`, `AC-002-24 Down and Up move across groups and wrap`, `AC-002-24 Enter and click go to the option and return focus`, `AC-002-24 Escape, the scrim and Close return focus and go nowhere`, `AC-002-24 Tab stays inside the dialog`, `AC-002-24 the status says searching, the count or no matches` |
| AC-002-25 | `SearchPalette.test.tsx`: `AC-002-25 is a centered panel from 1280px and full screen below`, `AC-002-25 the active option has a bar, not only a color`, `AC-002-25 a failing group shows its message and keeps the others`, `AC-002-25 has no axe violations` (both themes, both widths, with results and with an error) |
| AC-002-26 | `SearchPalette.test.tsx`: `AC-002-26 keeps nothing after it closes`, `AC-002-26 writes nothing to storage or the URL`, `AC-002-26 renders summaries, titles and the query as text`; `lib/site-search.test.ts`: `AC-002-26 every path is on this site and encodes its parts` |
| AC-002-27 | `e2e/global-search.spec.ts`: `AC-002-27 signed out, find an article from Home`, `AC-002-27 signed in, find your own ticket by keyboard`, `AC-002-27 Escape returns focus`, with axe on the open palette in both themes at both viewports |
| AC-002-9 | the existing `AC-002-9` and `AC-003-60` nav tests in `AppShell.test.tsx`, unchanged after `NAV` and `navFor` move to `nav-items.ts` |

**Implementation (CHG-049):** `apps/web/src/components/app/nav-items.ts` holds `NAV`, the staff items and `navFor`, moved out of `AppShell.tsx` unchanged. `apps/web/src/lib/site-search.ts` has the pure parts: `searchQuery` (`cleanQuery`'s text), `searchesRecords` (2 characters, counted as code points), `matchPages`, `searchTickets` and `searchArticles` (each the first 5 from `fetchTicketQueue` or `fetchArticles`), `searchPaths`, and `isDesktopWidth` (`(min-width: 1280px)`). `apps/web/src/components/app/SearchPalette.tsx` is hand-built: one effect per query sets a 250 ms timer and one `AbortController`, and its cleanup clears both, so a stale answer is never stored. The layout follows `matchMedia`, so the mobile "Close search" button only exists below 1280px and the Tab trap cycles over what's rendered. In `AppShell.tsx`, a small `SearchHost` placed before `main` reads `useMe` for the Pages group, so opening the palette sends no request and the shell's requests keep their order; the shell's document `keydown` listener handles Ctrl/⌘ K and remembers the opener. Tests: `lib/site-search.test.ts`, `components/app/SearchPalette.test.tsx`, `components/app/AppShell.test.tsx`, `e2e/global-search.spec.ts`.

## Delta
- CHG-003 (archived in `changes/archive/CHG-003-e2e-a11y/`): added AC-002-1 to AC-002-6.
- CHG-004 (archived in `changes/archive/CHG-004-kb-article/`): added AC-002-7.
- CHG-016 (archived in `changes/archive/CHG-016-not-found-and-nav/`): added AC-002-8 to AC-002-12, and the nav list, Not Found route and `/api` fallback to the scope.
- CHG-018 (archived in `changes/archive/CHG-018-bot-directory/`): modified AC-002-9 (Bot Directory back in the nav) and AC-002-11 (`/bots` is a page, and the nav has its link).
- CHG-025 (archived in `changes/archive/CHG-025-error-and-offline-states/`): added AC-002-13 to AC-002-21, and the Something went wrong page, the offline banner and the API panic handler to the scope.
- CHG-049 (archived in `changes/archive/CHG-049-global-search/`): added AC-002-22 to AC-002-27, and the top bar's global search to the scope.
- CHG-055 (archived in `changes/archive/CHG-055-theme-toggle/`): added AC-002-28 to AC-002-32, the theme toggle.
- CHG-057 (archived in `changes/archive/CHG-057-account-menu-and-settings/`): modified AC-002-28 (`themeChoice` and `setThemeChoice`, the Settings page's three-way choice).
- CHG-062 (archived in `changes/archive/CHG-062-page-titles-and-navigation/`): added AC-002-33 to AC-002-37, page titles and page changes, and moved per-page document titles from Scope "Out" to "In".
- CHG-063 (archived in `changes/archive/CHG-063-loading-line/`): added AC-002-38 to AC-002-42, the "Contacting the human…" loading line, and added the loading line on slow page loads to the scope.
- CHG-064 (archived in `changes/archive/CHG-064-unknown-page-status/`): added AC-002-43 to AC-002-46, modified AC-002-10 and AC-002-11, and moved the server-side `404` for unknown SPA paths into the scope.
- CHG-065 (archived in `changes/archive/CHG-065-search-palette-ticket-badges/`): added AC-002-47 to AC-002-49, the priority chip and the one badge on the palette's ticket options, and modified AC-002-23 and AC-002-25.
- CHG-066 (archived in `changes/archive/CHG-066-security-headers/`): added AC-002-50 to AC-002-52, security headers on every response, and modified AC-002-45.
- CHG-068 (archived in `changes/archive/CHG-068-search-palette-actions/`): added AC-002-53 to AC-002-56, the palette's "Actions" group, modified AC-002-23 to AC-002-26, and added the palette's actions to the scope.
- CHG-071 (archived in `changes/archive/CHG-071-unread-count-in-title/`): added AC-002-57 to AC-002-59, the unread count in the browser tab's title and a hidden tab's 5-minute poll, modified AC-002-33 and AC-002-34, and added the count in the title to the scope.
- CHG-072 (archived in `changes/archive/CHG-072-slash-search-shortcut/`): added AC-002-60 to AC-002-63, the "/" shortcut for search and its off switch, modified AC-002-22, AC-002-23, AC-002-26 and AC-002-53 to AC-002-55, and added the "/" shortcut to the scope.
- CHG-075 (archived in `changes/archive/CHG-075-route-code-splitting/`): added AC-002-64 to AC-002-68, loading each page's code when it's first opened and the build's 500 kB limit, modified AC-002-39, and added both to the scope.
- CHG-076 (archived in `changes/archive/CHG-076-static-file-caching/`): added AC-002-69 to AC-002-71, a fixed `Cache-Control` on the static directory's answers (`immutable` for `/assets/`, `no-cache` for `index.html` and every other file), modified AC-002-45, and added cache headers for the static directory's files to the scope.

## Modified by CHG-047 (Agent access for Admins)

- **AC-002-9** (modified by CHG-047): for an Admin the nav also lists "Agent access" (`/admin/agents`, right after Moderation; SPEC-003, AC-003-60), a routed page. Test: `AppShell.test.tsx`, `AC-003-60 Agent access shows only for admin, after Moderation`.

## Theme toggle (CHG-055)

Q124's "Light and dark, following the system setting, with a toggle" (design-spec §2 and §4). The tokens already carry both themes, and `tokens.css` honors `data-theme` on `<html>`; this adds what sets it.

**The choice (Q532)**
- **AC-002-28** (modified by CHG-057): `lib/theme.ts` shall decide the theme in effect, on every page, signed in or out:
  1. the stored choice, when `localStorage` holds exactly `"light"` or `"dark"` under the key `hhd.theme`
  2. otherwise the system setting (`matchMedia('(prefers-color-scheme: dark)')`), and `"light"` where `matchMedia` doesn't exist

  With a stored choice, `<html>` carries `data-theme` set to that choice; with none, `<html>` has no `data-theme`, and `tokens.css`'s `prefers-color-scheme` rule applies. When the visitor chooses a theme (`setTheme`):
  - if it's the theme the system setting gives, the key is removed and so is `data-theme`, so the site follows the system again
  - otherwise the key is written and `data-theme` set

  Any other stored value is ignored (treated as no choice) and never written into the DOM: `data-theme` is only ever set to one of the two literals. If storage can't be read or written (private mode, quota, a blocked origin), the switch still applies for this page view and nothing is shown; the next load follows the system. While no choice is stored, the theme in effect follows a system change at once. A choice made or cleared in another tab applies at once (the `storage` event). Nothing is sent to the server, logged or kept anywhere else.

**Before the first paint (Q532)**
- **AC-002-29**: `apps/web/public/theme-init.js` shall run before the first paint: `index.html` loads it with a classic, blocking `<script src="/theme-init.js"></script>` in `<head>`, before the module script. It reads `hhd.theme` and sets `data-theme` to `"light"` or `"dark"` only when the stored value is exactly that; any other value, or any error (storage unavailable), leaves `<html>` alone. It writes nothing, defines no global, and is a file rather than an inline script, so a later `script-src 'self'` policy allows it. A visitor who chose dark on a light system never sees a light flash on load or reload.

**The control (Q533)**
- **AC-002-30**: `components/app/ThemeToggle.tsx` shall render a `button` named "Dark theme" with `aria-pressed` `true` when the theme in effect is dark (by choice or by the system) and `false` when it's light. It shows Lucide's `Moon` when dark is in effect and `Sun` when light is (`aria-hidden`), so the state isn't shown by color alone. Pressing it (click, Enter or Space) switches to the other theme through `setTheme` and keeps focus on the button. Tokens only, no animation, a visible focus ring, a 44 px target wherever it shows below 1280 px (the drawer, including 1024 to 1279 px), axe-clean in both themes at both widths. It sends no request.
- **AC-002-31**: The toggle shall appear in two places, signed in and signed out:
  - **from 1280 px**: in the top bar's right-hand group, after Notifications (CHG-051's bell, shown signed in) and before the account area ("Sign in", or the name, role and "Sign out"), as a ghost icon button (design-spec §4's order)
  - **below 1280 px**: not in the top bar, but in the nav drawer, after the `Main` nav at the bottom of the panel, as a ghost button with the visible text "Dark theme" beside the icon. It's inside the drawer's focus trap (AC-002-5), and pressing it doesn't close the drawer.

  The two never show at once: the top-bar one is `hidden xl:inline-flex` and the drawer is `xl:hidden`.

**The suite (Q534)**
- **AC-002-32** (E2E): The Playwright suite (`e2e/theme.spec.ts`), at both viewports, shall:
  - with the system light (`emulateMedia`), open `/`, press "Dark theme" (in the top bar at desktop, in the drawer after "Open menu" on mobile), see it pressed, `<html data-theme="dark">` and the body background equal to the dark `background` token (`tokens.ts`), then reload and see the same
  - with the system dark, press it to switch to light, see `localStorage["hhd.theme"]` be `"light"`, press it again, and see the key gone and `<html>` without `data-theme`
  - store `"dark"`, reload with every script request except `/theme-init.js` aborted, and see `<html data-theme="dark">` and the dark body background: the pre-paint script alone applied it
  - run axe (the AC-002-2 tags) on `/` with the toggle visible (the drawer open on mobile), with the theme set by the toggle, in both themes

**Design notes:** two states, not three: choosing the system's own theme clears the stored choice, so pressing twice returns to following the system. The toggle only sets one attribute; `tokens.css` and `tokens.json` are unchanged. The pre-paint script is a file in `public/`, served by the API's `ServeDir` like any asset. `hhd.theme` sits beside `hhd.kb.feedback.*` (Q182), and storage failures are swallowed the same way. A fixed name with `aria-pressed` is announced as "Dark theme, toggle button, pressed".

| AC | Tests |
|---|---|
| AC-002-28 | `lib/theme.test.ts`: `AC-002-28 follows the system setting with no stored choice`, `… a stored choice overrides the system`, `… choosing the system’s theme clears the stored choice`, `… choosing the other theme stores it`, `… any other stored value is ignored`, `… storage that throws still switches for the visit`, `… follows a system change while no choice is stored`, `… applies a choice made in another tab`, `… no matchMedia means light` |
| AC-002-29 | `lib/theme-init.test.ts`: `AC-002-29 applies a stored dark or light choice`, `… ignores a missing or unknown value`, `… survives storage that throws`, `… writes nothing`, `… index.html loads it as a classic script before the module` |
| AC-002-30 | `components/app/ThemeToggle.test.tsx`: `AC-002-30 is a toggle button named Dark theme`, `… aria-pressed and the icon follow the theme in effect`, `… pressing switches the theme and keeps focus`, `… makes no request`, `… the drawer button is a 44 px target at 390 and 1100 px`, `… has no axe violations` |
| AC-002-31 | `components/app/AppShell.test.tsx`: `AC-002-31 the toggle sits after Notifications and before the account area from 1280px`, `… it shows signed out too`, `… below 1280px it’s in the drawer after the nav, inside the focus trap`, `… pressing it in the drawer keeps the drawer open` |
| AC-002-32 | `e2e/theme.spec.ts`: `AC-002-32 switching to dark sticks after a reload`, `… switching back to the system theme clears the choice`, `… the pre-paint script applies the choice before the app runs`, `… axe with the toggle in both themes` (light and dark), at both viewports |

**Implementation (CHG-055):** `apps/web/src/lib/theme.ts` (`THEME_KEY`, `systemTheme`, `themeInEffect`, `setTheme`, `subscribeTheme`, `useTheme` over `useSyncExternalStore`). `themeInEffect` reads `<html data-theme>` first, so a switch survives storage that can't be written for the rest of the page view. `subscribeTheme` adds one `storage` listener and one `matchMedia` `change` listener while anything is subscribed. `apps/web/public/theme-init.js` is an IIFE, loaded by `apps/web/index.html` before the module script; Vite copies it to `dist/` as is and the build adds no warning. `apps/web/src/components/app/ThemeToggle.tsx` has an `icon` variant (the top bar, `hidden xl:inline-flex`, after `NotificationBell`) and a `drawer` variant (`min-h-11 w-full`, at the foot of `NavDrawer`'s panel). `KnowledgeBasePage.test.tsx`'s AC-001-8 test now counts its unpressed category cards inside `main`, since the shell's toggle is a pressed-state button too.

## Modified by CHG-057 (account menu and Settings)

Archived in `changes/archive/CHG-057-account-menu-and-settings/`.

- **AC-002-28** (modified): `lib/theme.ts` shall also offer the three-way choice the Settings page shows:
  - `themeChoice()`: `"light"` or `"dark"` when `<html>` carries that `data-theme` (the stored choice, or this page view's when storage can't be written), otherwise `"system"`; `useThemeChoice()` keeps it current through `subscribeTheme`
  - `setThemeChoice(choice)`: `"system"` removes the key and `data-theme`; `"light"` or `"dark"` writes the key and sets `data-theme` **even when it's the theme the system gives**, so a visitor who picks "Light" in Settings stays light if the system later turns dark. It notifies every subscriber, so the toggle and the Settings page agree at once.

  `setTheme`, the toggle's switch, is unchanged: choosing the system's own theme there still clears the choice, so pressing the toggle on a pinned "Light" that matches the system makes it follow the system again, which the Settings page then shows as "Match my device". The stored values, the key, the literal-only `data-theme`, the storage-failure handling, the `storage` event and the pre-paint script are unchanged. The Privacy Policy's bullet ("…until you switch back to your device's setting") stays true, so AC-011-5 is unchanged.

Tests: `lib/theme.test.ts`: the existing AC-002-28 tests, unchanged, plus `AC-002-28 themeChoice is system with no choice and the choice otherwise`, `AC-002-28 themeChoice ignores any other stored value`, `AC-002-28 setThemeChoice system clears the key and data-theme`, `AC-002-28 setThemeChoice pins a theme that matches the system`, `AC-002-28 setThemeChoice writes only the two literals`, `AC-002-28 setThemeChoice with storage that throws still applies for the visit`, `AC-002-28 setThemeChoice notifies subscribers`. The Settings page uses them (AC-003-67).

## Page titles and page changes (CHG-062)

Archived in `changes/archive/CHG-062-page-titles-and-navigation/`. Decisions Q573 to Q577 and Q584.

**Page titles (Q574)**
- **AC-002-33**: The app shall set `document.title` for every route to "<page> · Human Help Desk" (the style guide's middle dot), and to "Human Help Desk" alone on `/`. The page name is in Title Case (style guide §7) and comes from this table:

  | Route | Page name |
  |---|---|
  | `/` | Home (the title is "Human Help Desk") |
  | `/kb` | Knowledge Base |
  | `/kb/new` | New Article |
  | `/kb/:number` | Article <number> |
  | `/kb/:number/edit` | Edit Article <number> |
  | `/kb/:number/revisions/:rev` | Revision <rev> of <number> |
  | `/kb/:number/compare` | Compare Versions of <number> |
  | `/status` | System Status |
  | `/tickets` | Ticket Queue |
  | `/tickets/new` | Submit a Ticket |
  | `/tickets/:number` | Ticket <number> |
  | `/moderation` | Moderation |
  | `/admin/agents` | Agent Access |
  | `/bots` | Bot Directory |
  | `/bots/:handle` | the persona's name, from `personaByHandle` |
  | `/sign-in` | Sign In |
  | `/account-type` | Account Type |
  | `/account` | Your Account |
  | `/settings` | Settings |
  | `/notifications` | Notifications |
  | `/account/delete` | Delete Your Account |
  | `/account/deleted` | Account Deleted |
  | `/legal/privacy`, `/legal/terms`, `/legal/content-policy` | Privacy Policy, Terms of Use, Content Policy |
  | any other path (AC-002-8) | Page Not Found |

  The title depends only on the path: a change to the query string or hash (a queue filter, a page number, `?view=appeals`, a legal page's `#section`) keeps it.

  While an account is signed in with unread notifications, the title starts with the count in parentheses (AC-002-57); the page name and format after it are unchanged. (Modified by CHG-071.)

- **AC-002-34**: A title shall hold only fixed text, URL parameters that pass the page's own check and, signed in, the unread count as the bell's badge writes it (AC-002-57), and never text loaded from the API (modified by CHG-071):
  - `:number` on every `/kb/…` route (the article, Edit, revision and compare routes) appears only if it matches `^KB\d{7}$`; otherwise the page name is "Article Not Found", checked before `:rev`, so `/kb/bad/revisions/3` and `/kb/bad/compare` are "Article Not Found"
  - `:rev` appears as `canonicalRev(rev)` (1 to 9 digits, no leading zeros); otherwise, with a well-formed `:number`, the page name is "Revision Not Found"
  - `:number` on `/tickets/:number` appears only if it matches `^(INC|REQ|PRB|CHG)\d{7}$`; otherwise the page name is "Ticket Not Found"
  - `:handle` is never shown; a handle `personaByHandle` doesn't know gives "Bot Not Found"
  - no ticket summary, article or revision title, account name, reason, note or other count is ever in a title

  While the "Something went wrong" page shows in place of a page (AC-002-13), the title is "Something Went Wrong · Human Help Desk"; navigating to another path (AC-002-15) sets that path's title. The standalone page for a failed shell (AC-002-16) sets the same title.

**When the page changes (Q575)**
- **AC-002-35**: When the path changes inside the app (a link, a redirect, `navigate`, or the browser's Back or Forward), and not on the first load or when only the query string or hash changes, the shell shall, after the new page's first render:
  - **Scroll:** on a new entry or a replacement (`PUSH` or `REPLACE`) whose URL has no hash, scroll the window to the top. On Back or Forward (`POP`), or when the URL has a hash, leave scrolling to the browser and the page.
  - **Announce:** put the new page's name (AC-002-33's table, "Home" for `/`, or "Something Went Wrong") as the text of a visually hidden `aria-live="polite"` `aria-atomic="true"` region that the shell renders, empty, from the first load. It isn't `role="status"`, so the existing `getByRole('status')` queries in the shell and its tests still find one region each. It's set once per path change, never for the first load.
  - **Focus:** if focus is on `<body>` (or nothing), because the element that had it left with the old page, move it to `main` without scrolling (`focus({ preventScroll: true })`). If focus is anywhere else (a nav link, the drawer's "Open menu" button, the palette's opener, the account menu, or an element the new page focused itself on mount), leave it.

  Nothing else moves: the chat panel, the drawer and the palette keep their own focus rules (AC-002-5, AC-002-24, AC-010-18).

  Note (issue #208, Q591): the announcement is once per history entry, even when two pages in a row have the same name (`/tickets/bad1` then `/tickets/bad2`, both "Ticket Not Found"): the shell keys the region's text node by `location.key`, so each path change adds a new node a screen reader announces, where React would leave an identical text node alone. The region, its politeness, and Back, Forward, hash and query behavior are unchanged; the "Something went wrong" page now tells the shell it's showing through a context ref instead of the shell comparing `document.title`.

- **AC-002-36**: `main` (`id="main"`) shall have `tabIndex={-1}`, so the skip link and AC-002-35 can focus it, and no visible outline when focused (`focus:outline-none`): it's a landmark, not a control, and it isn't in the Tab order. The next Tab after focus lands on `main` reaches the first focusable element inside it. The skip link's own behavior is unchanged, and now moves focus as well as scroll in every browser.

**The suite (Q576)**
- **AC-002-37** (E2E): The Playwright suite (`e2e/page-changes.spec.ts`), at both viewports, shall:
  - open `/`, `/kb`, `/kb/KB0000001`, `/tickets`, `/status`, `/bots`, `/bots/<a seeded persona's handle>`, `/legal/privacy` and `/no-such-page/at-all` and see each AC-002-33 title, and `/tickets/not-a-number` and `/bots/nobody-at-all` see "Ticket Not Found · Human Help Desk" and "Bot Not Found · Human Help Desk"
  - signed out, scroll `/legal/terms` (a page taller than both viewports) to the bottom, follow the footer's "Privacy Policy" link, and see the title "Privacy Policy · Human Help Desk", the window scrolled to the top, focus on `main`, the announcement "Privacy Policy", and the next Tab on a focusable element inside `main`
  - follow a KB row on `/kb` to the article, then press Back and see the title "Knowledge Base · Human Help Desk" and the announcement "Knowledge Base"
  - at 1440, follow "Status" in the sidebar and see focus stay on that link, the title "System Status · Human Help Desk" and the announcement "System Status"; at 390, follow it from the drawer and see focus on "Open menu" (AC-002-5)
  - on `/tickets`, choose the Resolved tab (`?tab=resolved`) and see the title and the announcement unchanged and focus still on the tab (a query-only change)
  - open `/kb/KB0000001` with the article's request broken (`breakArticle`) and see "Something Went Wrong · Human Help Desk"; follow "Back to Home" and see "Human Help Desk"
  - run axe on `/kb` after a page change with `main` focused, in both themes

  Axe runs in this file, not `e2e/a11y.spec.ts` (Q451).

### Design

```mermaid
flowchart LR
  R[ROUTES entry<br/>path, nav, title] --> A[AppRoutes<br/>matchRoutes]
  A -- page name --> S[AppShell]
  S --> T[document.title]
  S -- path changed --> P{navigation type}
  P -- PUSH/REPLACE, no hash --> SC[scrollTo top]
  S -- path changed --> L[live region:<br/>page name]
  S -- path changed and focus on body --> M[focus main]
  E[ServerErrorPage] -- its own title --> T
```

- **From the route, not the page.** `ROUTES` already decides the nav item for each path (CHG-016); a `title` beside `nav` keeps one table for "what is this page". Each `title` is a function of the route's params, built in `lib/page-title.ts` so the checks are unit-testable without rendering. No page component changes, which keeps this build off CHG-061's `TicketPage.tsx`, `ModerationPage.tsx` and `NotificationsPage.tsx`.
- **Never loaded text (Q574).** A ticket summary or article title would make tabs more descriptive, but titles leave the page: they go into the browser's history (and synced history), bookmarks, the OS window switcher and screen shares, and stay there after sign-out or account deletion. A held ticket's summary, a summary later taken down or rejected, or text a Moderator edited (CHG-061) must not outlive the page in someone's history. Numbers and persona names are already in the URL or public. WCAG 2.4.2 asks for the topic or purpose, which "Ticket INC0001234" gives.
- **Parameters only when well-formed.** The pages already repeat a number only when it matches its pattern (AC-001-36), so a crafted URL can't put its words on the page; the title follows the same rule, and a persona name comes from the static list, never from the handle. The checks reuse the pages' own patterns and `canonicalRev`; the build may export the patterns from where they live or repeat them in `lib/page-title.ts` with a test that they agree.
- **The error page's title.** The boundary decides between the page and the fallback, so `ServerErrorPage` sets "Something Went Wrong" itself. The shell writes the route title in a layout effect when the page name changes, and `ServerErrorPage` writes its own in a passive effect on mount, so in the same commit the error page's title wins, and a later path change (which resets the boundary, AC-002-15) writes the new route's title. Any equivalent that passes the AC-002-34 tests is fine.
- **Focus only when it was lost (Q575).** Moving focus on every page change would take it from the sidebar link a keyboard user just pressed, from the drawer's "Open menu" button that AC-002-5 returns to, from the palette's opener (AC-002-24), and from pages that focus something on mount. Focus on `<body>` is the one case where the reader has lost their place, and `main` puts the next Tab at the new page's first control. React runs the shell's effects after the page's, so a page that focuses something on mount already has focus off `<body>` when the shell checks.
- **`main`, not the H1.** Many pages render a skeleton before their H1 exists, and some H1s change with data; `main` is always there. The live region names the page, so a screen reader hears where it is without a focused heading.
- **A live region, not `role="status"`.** The offline banner (AC-002-17) and the palette (AC-002-23) are `status` regions, and existing tests find them with `getByRole('status')`. A plain polite, atomic region avoids changing what those queries match. It's in the shell from the first load, because a live region added at the same time as its text isn't announced reliably.
- **Scroll on new entries only.** On Back or Forward the browser restores the previous position (`history.scrollRestoration` stays `auto`), which is what readers expect, and a hash means the page wants a section (the legal pages scroll to theirs). Query-only changes (filters, tabs, pages) keep scroll as today.
- **No first-load announcement.** On a full load the browser and screen reader already read the title and the page.

### Security

`trust-boundary: false`. No route, request, parameter, field, input, query or stored data is added. The title and the announcement are written with `document.title` and React text. The ones that touch the page:

| STRIDE | Threat | Mitigation | Test |
|---|---|---|---|
| Information disclosure | A ticket summary, held or later removed text, an article title or an account name ends up in browser history, bookmarks or the window switcher, and outlives a takedown, a Moderator's edit, sign-out or erasure | Titles hold only fixed text, well-formed numbers and static persona names; nothing from an API response (AC-002-34) | `lib/page-title.test.ts`: `AC-002-34 titles hold no loaded text`; `AppShell.test.tsx`: `AC-002-34 a ticket page's title is its number, not its summary` |
| Spoofing | A crafted URL (`/bots/Your-account-is-locked`, `/tickets/Call%20us`) puts its words into the tab title or the announcement | Parameters appear only when they match the page's pattern; handles never appear (AC-002-34) | `lib/page-title.test.ts`: `AC-002-34 malformed numbers, revisions and handles give the not-found names` |
| Tampering | A parameter injects markup into the live region | The announcement is React text from the same page names | `AppShell.test.tsx`: `AC-002-35 the announcement is text` |

Repudiation, denial of service and elevation of privilege: unchanged. Titles are the same for every reader of a path, so they reveal nothing about roles or access; a page the reader can't open still shows its own "You don't have access to this." under the route's title.

### Tests

| AC | Tests |
|---|---|
| AC-002-33 | `lib/page-title.test.ts`: `AC-002-33 every route has its title`, `AC-002-33 Home is the site name alone`, `AC-002-33 the legal pages use their document titles`; `AppShell.test.tsx`: `AC-002-33 sets the title for the matched route`, `AC-002-33 an unknown path is Page Not Found`, `AC-002-33 a query or hash change keeps the title` |
| AC-002-34 | `lib/page-title.test.ts`: `AC-002-34 malformed numbers, revisions and handles give the not-found names`, `AC-002-34 a malformed number on the revision and compare routes is Article Not Found`, `AC-002-34 a known handle gives the persona's name`, `AC-002-34 titles hold no loaded text`, `AC-002-34 the patterns agree with the pages'`; `AppShell.test.tsx`: `AC-002-34 a ticket page's title is its number, not its summary`; `ServerErrorPage.test.tsx`: `AC-002-34 the error page sets Something Went Wrong`, `AC-002-34 a path change after an error sets the new title`, `AC-002-34 the standalone page sets the same title` |
| AC-002-35 | `AppShell.test.tsx`: `AC-002-35 a push scrolls to the top`, `AC-002-35 a pop or a hash leaves scroll alone`, `AC-002-35 announces the new page once, and nothing on first load`, `AC-002-35 the announcement is text`, `AC-002-35 focus on body moves to main without scrolling`, `AC-002-35 focus elsewhere stays`, `AC-002-35 a page that focuses on mount keeps its focus`, `AC-002-35 query-only changes do nothing`, `AC-002-35 two pages in a row with the same name are both announced`, `AC-002-35 Back and hash links announce as before`; `ServerErrorPage.test.tsx`: `AC-002-35 a page change onto the error page announces it, and the next one the new page` (issue #208) |
| AC-002-36 | `AppShell.test.tsx`: `AC-002-36 main has tabIndex -1 and no outline class`, `AC-002-36 the skip link focuses main` |
| AC-002-37 | `e2e/page-changes.spec.ts`: `AC-002-37 each route's title`, `AC-002-37 a footer link scrolls to the top, focuses main and announces`, `AC-002-37 Back announces the previous page`, `AC-002-37 a nav link keeps focus`, `AC-002-37 a query change does nothing`, `AC-002-37 the error page's title`, `AC-002-37 axe after a page change`, at both viewports |

**Implementation (CHG-062):** `apps/web/src/lib/page-title.ts` holds `SITE_NAME`, `documentTitle`, the page names for errors and unknown paths, the `KB_NUMBER` and `TICKET_NUMBER` patterns (repeated from `KbArticlePage.tsx`, `KbComparePage.tsx` and `TicketPage.tsx`, with a `?raw` test that they agree, so no page component changed), and the title builders `fixedTitle`, `articleTitle`, `revisionTitle` (number first, then `canonicalRev`), `ticketTitle` and `botTitle` (`personaByHandle`'s name, never the handle). Each `ROUTES` entry in `App.tsx` has a `title`; `AppRoutes` passes the matched page name (or "Page Not Found") to `AppShell` as `pageName`, and keys each route's element by its path so two routes with the same component (the legal pages) remount, and a followed in-page link leaves with the old page (Q584). `AppShell`'s `usePageChange` sets `document.title` in a layout effect on the page name and path, and, in a passive effect on a path change only, scrolls to the top on `PUSH`/`REPLACE` without a hash, sets the `data-testid="page-announcement"` region's text, keyed by `location.key` (the error page's name when `ServerErrorPage` has set the shell's `ErrorPageShownContext` ref, issue #208), and focuses `main` with `preventScroll` when focus is on `<body>`. `ServerErrorPage` sets its title in a mount effect, both in the shell and standalone. The footer stays across pages, so a footer link keeps its focus (AC-002-35); the AC-002-37 E2E checks focus on `main` by following the Terms of Use page's own Privacy Policy link (Q584). `src/test/setup.ts` stubs jsdom's `window.scrollTo` and resets `document.title` after each test.

## The loading line (CHG-063)

Design-spec §7: skeletons for lists and cards, and the mascot loading line ("Contacting the human…") on a page whose main content is still loading after 1 s. The style guide (§8, "Loading") gives the two lines.

**The line (Q580)**
- **AC-002-38**: While a page has been waiting for 1 s (1000 ms) or more (AC-002-40), its waiting state shall show the loading line: the mascot (the empty states' placeholder circle at `size-6`, decorative, `aria-hidden`) followed by the text "Contacting the human…" (with the ellipsis character), in `text-body text-muted-foreground`. At 5 s (5000 ms) the text shall change, once, to "Waiting for the human to finish their thought…", and stay. The line shall:
  - render nothing at all before 1 s (no element, no reserved space), so a load under 1 s looks exactly as it does today
  - sit directly above the waiting state's skeleton, or directly below its visible status text where it has one (Ticket Detail, the sign-in checks, the Agent Access list)
  - go away with the waiting state, as the page renders its content, empty, error or other state, and leave no timer running

**Where it shows (Q579)**
- **AC-002-39**: The line shall show in exactly these waiting states, the ones that stand in for a page's main content:

  | Route | Waiting state |
  |---|---|
  | every route but `/` and the Not Found page | the page-loading state (`PageLoading`, AC-002-65), on the first page of a visit only (added by CHG-075) |
  | `/kb` | the article list's skeleton (`SkeletonRows`) |
  | `/kb/:number` | the article skeleton (`ArticleSkeleton`) |
  | `/kb/new`, `/kb/:number/edit` | the editor skeleton (`kb-editor-skeleton`), while checking sign-in and while loading the article |
  | `/kb/:number/revisions/:rev` | the revision skeleton (`kb-revision-skeleton`), both |
  | `/kb/:number/compare` | the compare skeleton (`kb-compare-skeleton`), both |
  | `/status` | the service list's skeleton (`SkeletonRows`) |
  | `/tickets` | the queue's skeleton (`Skeleton`) |
  | `/tickets/new` | "Checking your sign-in…" |
  | `/tickets/:number` | "Loading the ticket…" |
  | `/moderation` (both views) | the Moderation skeleton (`moderation-skeleton`), while checking sign-in and while loading the queue or the appeals |
  | `/admin/agents` | "Checking your sign-in…", and the list's "Loading…" |
  | `/notifications` | "Checking your sign-in…", and the list's skeleton |
  | `/account`, `/account/delete`, `/settings` | `SignedIn`'s "Checking your sign-in…" |
  | `/account-type` | "Checking your sign-in…" |

  It shall not show anywhere else: not on Home or in its sections, the Bot Profile's Recent activity, the KB category cards, Suggested fixes, the queue's "Load more", Ticket Detail's refresh after a state change (AC-006-120), the chat panel, the search palette, or a button's own busy text, nor during a page change, where the current page stays until the next one's code arrives (AC-002-65; modified by CHG-075). At most one line shows on a page at a time.

**When it starts (Q580)**
- **AC-002-40**: The 1 s and 5 s shall count from the start of the wait: the first waiting state shown for the current history entry (`location.key`). A page that goes straight from one waiting state to the next, with nothing else rendered in between (checking sign-in, then loading the queue), is one wait, and the line, once shown, stays through the hand-over. A new wait starts at 0: a Retry after an error, a query change that reloads the list (a queue tab, filter or page), or another page.

**Screen readers and motion (Q581)**
- **AC-002-41**: The line shall not be announced: it isn't a live region, has no `role` of `status` or `alert`, and sits outside every `aria-live` element, so it neither repeats nor interrupts the page's own loading status, and the `getByRole('status')` queries in existing tests still find what they find today. Its text stays in the page for a reader who browses to it. What's announced is each waiting state's own `role="status"` text, at once, as today; the waiting states that have none gain a visually hidden one:
  - Moderation: "Checking your sign-in…" while checking sign-in, "Loading the moderation queue…" for the queue, "Loading appeals…" for the Appeals view
  - the KB editor: "Checking your sign-in…", then "Loading the article…" on `/kb/:number/edit`
  - a KB revision: "Checking your sign-in…", then "Loading the revision…"
  - the compare page: "Checking your sign-in…", then "Loading the versions…"

  The line and its mascot have no animation and no transition, in every motion setting: they appear and change in one frame (design-spec §9, "No other animation"). With `prefers-reduced-motion: reduce` the line behaves the same, and the skeletons beside it keep not shimmering (the global rule in `index.css`, design-spec §8).

**The suite (Q582)**
- **AC-002-42** (E2E): The Playwright suite (`e2e/loading-line.spec.ts`), at both viewports, with the page's clock installed (`page.clock.install()`) and the page's request held with `page.route` until the test releases it, shall:
  - open `/status`, run the clock to 999 ms and see no "Contacting the human…"; run it to 1 s and see the line beside the skeleton; run it to 5 s and see "Waiting for the human to finish their thought…" in its place; release the request and see the services and no line
  - open `/kb/KB0000001`, release the request before 1 s, run the clock past 5 s, and see the article and no line at any point (a `MutationObserver` added by `page.addInitScript` records whether the line's text was ever in the page)
  - open a seeded demo ticket from the public queue with its ticket request held, run the clock to 1 s, and see the line below "Loading the ticket…"; release it and see the ticket's H1
  - with `reducedMotion: 'reduce'`, open `/kb` with the article list held past 1 s, and see the line, the line's and the mascot's computed `animation-name` `none` and `transition-duration` `0s`, and the skeleton rows' `animation-name` `none`
  - run axe on `/status` with the line showing, in both themes

  Axe runs in this file, not `e2e/a11y.spec.ts` (Q451).

### Design
- **One component, placed by each page.** `LoadingLine` takes no props; each waiting state in AC-002-39 renders it next to its skeleton or status text. The shell isn't touched.
- **"Full-page" means the page's main content (Q579).** Sections that load beside content already on screen (Home's sections, a bot's activity, the KB categories, Suggested fixes) get no line.
- **The clock (AC-002-40).** A module-level record holds the current wait's `location.key`, its start time and how many lines are mounted for it. A line that mounts for the same key while another is mounted, or in the same commit as the last one unmounting, keeps the start; otherwise it starts a new wait.
- **No reserved space, two lines, no cycle, not announced (Q580, Q581).** See CHG-063's proposal.
- **The mascot is a placeholder** (Q122): the empty states' circle at `size-6`, one class string in `LoadingLine.tsx`.

### Security
`trust-boundary: false`. No route, request, parameter, field, input, query or stored data is added, and the line is fixed text, so no STRIDE category gains a threat. Its timers are cleared on unmount.

### Tests

| AC | Tests |
|---|---|
| AC-002-38 | `LoadingLine.test.tsx`: `AC-002-38 nothing before 1 s`, `AC-002-38 Contacting the human… at 1 s`, `AC-002-38 the second line at 5 s and nothing after`, `AC-002-38 the mascot is decorative`, `AC-002-38 unmounting clears the timers`; `loading-line.test.tsx`: `AC-002-38 the line is gone once the page loads`, `AC-002-38 the line sits below Ticket Detail’s status text` |
| AC-002-39 | `loading-line.test.tsx`: `AC-002-39 each waiting state shows the line after 1 s` (one case per row and waiting state, 23 cases), `AC-002-39 Home and a Bot Profile show no line`, `AC-002-39 one line at a time on Moderation and Notifications` |
| AC-002-40 | `LoadingLine.test.tsx`: `AC-002-40 a hand-over keeps the clock`, `AC-002-40 a gap starts a new wait`, `AC-002-40 a new location key starts a new wait`; `loading-line.test.tsx`: `AC-002-40 sign-in check then queue is one wait on Moderation`, `AC-002-40 Retry after an error starts at 0` |
| AC-002-41 | `LoadingLine.test.tsx`: `AC-002-41 the line is not a live region or status`, `AC-002-41 no animation or transition classes`; `loading-line.test.tsx`: `AC-002-41 the four waiting states announce what is loading` |
| AC-002-42 | `e2e/loading-line.spec.ts`: `AC-002-42 the line at 1 s and the second line at 5 s`, `AC-002-42 a fast load never shows the line`, `AC-002-42 Ticket Detail shows the line below its status`, `AC-002-42 reduced motion: no animation`, `AC-002-42 axe with the line showing in the light theme` and `… in the dark theme`, at both viewports |

**Implementation (CHG-063):** `apps/web/src/components/app/LoadingLine.tsx` exports `SHOW_AFTER_MS` (1000), `SECOND_LINE_MS` (5000) and `LoadingLine`. Its clock is `{ key, start }` state taken from the module-level `wait` record when one is open for the same `location.key` (a line mounted, or released earlier in the same commit), else `Date.now()`; a `location.key` change while mounted resets it during render. A layout effect registers the line with the record and sets a timeout for each threshold still ahead; its cleanup clears them, and the last line to unmount marks the record releasing and closes it in a microtask, so a waiting state mounted in the same commit (sign-in check to data load) carries the clock and anything rendered in between ends it. The line is a `<p data-testid="loading-line">` (`flex items-center gap-2 py-2 text-body text-muted-foreground`) with an `aria-hidden` `size-6` mascot span and the text, outside every `role="status"` element. The skeleton pages render it before their `aria-busy` wrapper (`KnowledgeBasePage`'s and `StatusPage`'s `SkeletonRows`, `KbArticlePage`'s `ArticleSkeleton`, `TicketQueuePage`'s `Skeleton`, `NotificationsPage`'s list skeleton); the text states after their `role="status"` paragraph (`TicketPage`, `NewTicketPage`, `AdminAgentsPage` twice, `NotificationsPage`'s sign-in check, `AccountPages`' `SignedIn`, `AccountTypePage`). `ModerationPage.tsx` gains `ModerationSkeleton({ status, rows })`, `KbEditorPage.tsx` and `KbRevisionPage.tsx` a `PageSkeleton({ status })`, and `KbComparePage.tsx`'s `Skeleton` a `status` prop: each renders the line, then the `aria-busy` box (same test ID) with a visually hidden `role="status"` and `aria-hidden` shimmer blocks. The E2E pauses the page clock before loading (`install` then `pauseAt`), and resumes it before axe, which schedules its own timers. Tests: `components/app/LoadingLine.test.tsx` (10), `pages/loading-line.test.tsx` (30), `e2e/loading-line.spec.ts` (6 per viewport).

## A real 404 for unknown pages (CHG-064)

Archived in `changes/archive/CHG-064-unknown-page-status/`. Every path that isn't an API route or a file used to get `index.html` with `200`, a "soft 404" that crawlers, link checkers and monitors read as a real page. The server now knows the SPA's route patterns and answers `404` for the rest, with the same body.

**The route list (Q586)**
- **AC-002-43**: The SPA's route patterns shall live in `config/spa-routes.json`, a JSON object `{ "routes": [ … ] }` whose array holds every `path` in `App.tsx`'s `ROUTES` table, once each, written exactly as in `ROUTES` (`/kb/:number/revisions/:rev`), and nothing else (not the `path="*"` Not Found route). The API embeds the file at compile time (`include_str!`, as `config/llm.json` and `config/status-services.json` are) and checks it when the router is built: a pattern that doesn't start with `/`, holds an empty segment, a `*`, a `?` or a segment that is only `:`, or appears twice, fails startup with a message naming the pattern. A web unit test reads both files and fails, naming the missing or extra patterns, unless the JSON's set of patterns equals the set of `path: '…'` strings in `App.tsx`'s `ROUTES`. Adding a page means adding its pattern to both, or the build fails.

**Matching (Q587)**
- **AC-002-44**: A request path shall match the list exactly when React Router 7's `matchRoutes` (with no basename) would match it to a `ROUTES` entry, which is when it would not render the Not Found page:
  - the query string and fragment are ignored
  - any number of trailing slashes is ignored (`/kb/` and `/kb//` are `/kb`; `/` and `//` are Home)
  - the path is split on `/` and each segment is percent-decoded (`%6Bb` is `kb`); if any segment isn't valid percent-encoded UTF-8, every segment is matched undecoded, as React Router does
  - a static segment matches ignoring ASCII case (`/KB`, `/Tickets/New`)
  - a parameter (`:number`, `:rev`, `:handle`) matches any one non-empty segment; its value is never checked against a format, a list or the database
  - an empty segment inside the path (`/kb//edit`) or a segment count that differs from every pattern matches nothing

  So `/kb/not-a-number`, `/tickets/INC123` and `/bots/no-such-bot` match (the page shows its own "not found" card, with `200`), and `/kb/KB0000001/history`, `/ticket`, `/built-by-bots` and `/assets/index-old.js` don't.

**The response (Q588)**
- **AC-002-45**: When a `GET` or `HEAD` request's path is not `/api`, not under `/api/`, and names no file in the static directory, the server shall answer with the static directory's `index.html` as the body, and:
  - if the path matches the list (AC-002-44): `200`, with the same headers as before CHG-064 (AC-002-4), AC-002-50's (modified by CHG-066), and AC-002-69's `Cache-Control: no-cache` (modified by CHG-076)
  - otherwise: `404`, `Content-Type: text/html; charset=utf-8`, `Cache-Control: no-store` and AC-002-50's headers (modified by CHG-066), with no `ETag` or `Last-Modified`, and conditional headers (`If-None-Match`, `If-Modified-Since`) ignored, so a `404` is never a `304`

  The body is the same bytes in both cases, so the SPA starts and shows the Not Found page (AC-002-8) on a `404` exactly as on a `200`. Nothing in a response repeats the request's path or query. `HEAD` answers as `GET` with no body. Real files keep `ServeDir`'s answer, including its redirect for a directory without a trailing slash. Other methods keep their answer (`405` from `ServeDir`). `/api` paths keep AC-002-10's JSON `404`. If `index.html` can't be read, the answer is `ServeFile`'s `404`, for both cases.

**The suite (Q589)**
- **AC-002-46** (E2E): The Playwright suite (`e2e/unknown-page-status.spec.ts`), at both viewports, shall load each path below with `page.goto` and check the status, and that the H1 "Page not found" shows exactly when the status is `404`:
  - `200` and no "Page not found": `/`, `/kb`, `/kb/KB0000001`, `/status`, `/tickets`, `/bots`, `/bots/no-such-bot` ("Bot not found"), `/kb/not-a-number` ("Article not found"), `/legal/privacy`, `/sign-in`, `/KB` and `/kb/` (case and trailing slash)
  - `404` and "Page not found": `/no-such-page/at-all`, `/kb/KB0000001/history`, `/ticket`, `/kb//edit`
  - and, with `request`: `GET /no-such-page` has `Cache-Control: no-store` and a `text/html` body that is the same as `GET /`'s; `HEAD /no-such-page` is `404` and `HEAD /kb` is `200`; `GET /assets/no-such-file.js` is `404`; `GET /api/no-such-route` is still AC-002-10's JSON `404`

  It adds no axe run: the page is unchanged, and AC-002-12 already runs axe on `/no-such-page/at-all`, which now arrives with a `404`.

**Design notes:** one list in `config/` (already copied into the API's Docker build and test stages), kept equal to `App.tsx` by a web unit test that reads `App.tsx` as text. The matcher mirrors React Router rather than guessing, because a `404` on a page the SPA renders would make a crawler drop it; the web test runs React Router's own `matchRoutes` over the same case table as the Rust tests (`apps/api/src/spa_cases.json`). Parameters are never looked up, so the status never reveals whether a private ticket exists (Q587). Out (Q590): checking parameter formats, `404` for content that doesn't exist, `410 Gone`, a plain-text body for missing assets, canonical redirects, `noindex`/`robots.txt`/sitemap, generating the list at build time, SSR, and the Vite dev server (it keeps answering `200`).

**Security:** `trust-boundary: false`. The path is attacker-controlled but only picks a status: the body is the static `index.html` and no header carries the path (`ac_002_45_unknown_paths_get_index_with_404_and_no_store`); parameters are never checked, so nothing is disclosed (`ac_002_44_parameter_values_are_never_checked`); matching is linear in the path's segments with no regex, and `404`s are `no-store` (`ac_002_44_empty_inner_segments_and_extra_segments_match_nothing`).

| AC | Tests |
|---|---|
| AC-002-43 | `spa.rs`: `ac_002_43_the_route_list_loads_with_no_duplicates_or_bad_patterns`, `ac_002_43_a_bad_pattern_is_refused_with_its_name`, `ac_002_43_the_committed_list_builds_the_service`; `spa-routes.test.ts`: `AC-002-43 config/spa-routes.json lists exactly the paths in App.tsx's ROUTES`, `AC-002-43 the App.tsx reader finds at least 20 paths` |
| AC-002-44 | `spa.rs`: `ac_002_44_query_and_fragment_are_ignored`, `ac_002_44_static_segments_ignore_ascii_case`, `ac_002_44_trailing_slashes_are_ignored`, `ac_002_44_a_parameter_is_one_non_empty_segment`, `ac_002_44_segments_are_percent_decoded_like_react_router`, `ac_002_44_bad_encoding_matches_undecoded`, `ac_002_44_parameter_values_are_never_checked`, `ac_002_44_empty_inner_segments_and_extra_segments_match_nothing`, `ac_002_44_percent_decode_follows_decode_uri_component`; `spa-routes.test.ts`: `AC-002-44 React Router matches the same cases as the API` |
| AC-002-45 | `main.rs`: `ac_002_45_every_route_gets_index_with_200`, `ac_002_45_unknown_paths_get_index_with_404_and_no_store`, `ac_002_45_a_conditional_get_on_an_unknown_path_is_still_404`, `ac_002_45_head_answers_like_get`, `ac_002_45_static_files_are_unchanged_and_missing_ones_are_404`, `ac_002_45_other_methods_are_unchanged`; `spa_deep_links_return_index_with_200`, unchanged |
| AC-002-46 | `e2e/unknown-page-status.spec.ts`: `AC-002-46 pages and their own not-found cards answer 200`, `AC-002-46 unknown paths answer 404 and show Page not found`, `AC-002-46 the 404 is no-store and has the same body as Home`, `AC-002-46 HEAD, a missing asset and an unknown API path`, at both viewports |
| AC-002-10, AC-002-11 | `main.rs`: `ac_002_10_other_unknown_paths_get_index_not_json` (reworked from `ac_002_10_other_unknown_paths_still_get_index_with_200`), the other `ac_002_10_*` tests unchanged; `e2e/not-found.spec.ts`: `AC-002-11: ${path} loads with 404 and shows the Not Found page with no nav item current` |

**Implementation (CHG-064):** `apps/api/src/spa.rs` has `ROUTES_JSON` (`include_str!` of `config/spa-routes.json`), `Routes::load` (checks each pattern and names a bad one), `Routes::matches` (strips the query, fragment and trailing slashes, splits, decodes every segment as `decodeURIComponent` does or none, then compares each pattern of the same length: a parameter is any non-empty segment, a static one ignores ASCII case) and `service(static_dir)`: `ServeDir` with an axum `Router` fallback that serves `index.html` through `ServeFile` behind a `set_status` middleware. For a path that doesn't match, the middleware drops the conditional and `Range` headers before `ServeFile` sees them, then turns a `200` into a `404` with `no-store`, `text/html; charset=utf-8` and no `ETag`, `Last-Modified` or `Accept-Ranges`; any other answer (no `index.html`) passes through. `main` loads the list before binding the port, and logs and exits on a bad pattern. `apps/web/src/test/spa-routes.test.ts` checks the list against `App.tsx` and React Router.

## Badges on the search palette's ticket options (CHG-065)

Archived in `changes/archive/CHG-065-search-palette-ticket-badges/`. The palette's ticket options showed the summary, the number and the state, and nothing else, while the Ticket Queue and Home show a priority chip and, signed in, the one "Public" or moderation badge. A held or rejected ticket looked fine in the palette, a public one looked private, and an Agent had to open every result to find the P1. The options now show what `GET /api/tickets` already sends them, with the queue's words, rule and component.

**What a ticket option shows (Q593)**
- **AC-002-47**: Each ticket option in the palette's "Tickets" group (not "See all matching tickets") shall show, under its main text, in this order:
  - the ticket's number
  - a priority chip: the priority code in Mono and its label (`P1 Critical`, `P2 High`, `P3 Moderate`, `P4 Low`, from `PRIORITY_LABELS`), as the Ticket Queue shows it (AC-006-15), for every reader, signed in or out; an item whose `priority` isn't one of the four shows no chip
  - the state's label (`stateLabel`), as today
  - while the reader is signed in, at most one badge right after the state label, by the queue's rule (AC-006-90, AC-006-95, AC-004-29): if the item's `moderation` is `pending`, `held` or `rejected`, the neutral moderation badge with `MODERATION_LABEL`'s words ("Checking", "Pending review", "Not approved", AC-009-18); otherwise, if `isPublic` is `true`, the "Public" badge; otherwise none. Never both. A missing or unknown `moderation` reads as `published`.

  "Signed in" is the `roles` the shell passes the palette being defined (AC-002-23's `navFor` input): signed out, or while sign-in status is loading, it's `undefined` and no badge shows, as in the queue (every ticket a signed-out reader can find is public and published). The badges are `StateWithBadge` from `pages/ticket/TicketBadge.tsx`, the queue's and Home's own component, so the three can't disagree. A deleted ticket (`contentDeleted`, AC-009-38) shows its chip, state and badge like any other. The values come from the `GET /api/tickets` response the palette already reads (AC-002-23); no request, field or parameter is added.

**How it looks (Q593)**
- **AC-002-48**: A ticket option's second line shall be a row that wraps (`flex flex-wrap items-center`, `gap-x-2 gap-y-1`), in `text-small text-muted-foreground`:
  - the number and the state label keep AC-002-25's `text-small text-muted-foreground`; the chip is the queue's (`rounded-full px-2 py-0.5 text-caption`, `PRIORITY_BADGE`'s `priority-p1`…`p4` tokens, the code in `text-mono`), and the badge keeps `StateWithBadge`'s own styles; every chip and badge names itself in words, never color alone
  - at every width the line wraps inside the option rather than overflowing it: at 390px the palette has no horizontal scroll, and the option keeps AC-002-25's 44 px minimum height and grows to fit
  - the chip and badge are plain text inside the option, so the option's accessible name gains them (for example "Printer on fire INC0001234 P1 Critical New Public"); the option stays a `role="option"` with no focusable or interactive child, and its icon stays `aria-hidden`
  - tokens only, no animation; axe reports no violations in either theme at either width with chips and both kinds of badge showing, on an inactive and the active option

**The suite (Q594)**
- **AC-002-49** (E2E): The Playwright suite (`e2e/search-palette-badges.spec.ts`), at both viewports, shall:
  - signed out on `/`, open the palette and type the demo ticket's summary "Human will not boot before coffee, again"; its option, found by that summary, shows a priority chip whose text is a code and its label (`/^P[1-4] (Critical|High|Moderate|Low)$/`), and none of "Public", "Checking", "Pending review" or "Not approved"
  - signed in as `user`, do the same and see "Public" on that option, and no moderation badge
  - signed in as `user`, file a ticket whose summary has a unique word and whose description has `spicy-hold`; open the palette, type the word, and, closing and reopening the palette until the worker has decided (at most 20 s), see "Pending review" on its option, found by its number, and no "Public"
  - with the "Public" and "Pending review" options showing, run axe on the open palette in both themes

  Axe runs in this file, not `e2e/a11y.spec.ts` (Q451).

### Design

```mermaid
flowchart LR
  R[GET /api/tickets?tab=all&q=&page=1<br/>already sent, AC-002-23] --> I[QueueItem:<br/>number, priority, state,<br/>isPublic, moderation]
  I --> O[Ticket option]
  O --> M[summary]
  O --> L[second line]
  L --> N[number]
  L --> C[priority chip<br/>PRIORITY_LABELS, PRIORITY_BADGE]
  L --> S["StateWithBadge<br/>badge = roles !== undefined"]
```

- **The queue's rule and component (Q593).** `StateWithBadge` already decides "moderation badge, else Public, else nothing" for the queue and Home, and owns the words and styles. The palette passes it the item and `badge = roles !== undefined`. A second copy of the rule could drift; this can't.
- **"Signed in" from `roles`.** The shell passes `me?.roles` (`SearchHost` in `AppShell.tsx`): an array when signed in, `undefined` when signed out (`me` is `null`) or still loading (`me` is `undefined`). That's exactly the queue's `badge={!!me}`. Passing `me` itself would edit `AppShell.tsx`, which PR #209 edits.
- **The chip is the palette's own, for now.** The queue's `PriorityChip` is a private function in `TicketQueuePage.tsx`, which CHG-063's build edits. Moving it to a shared file now would put this build on CHG-063's file. The palette renders the same three lines from the same two exports in `tickets-api.ts` (`PRIORITY_BADGE`, `PRIORITY_LABELS`), with a guard for a value that isn't `P1`–`P4` (the queue has none, and `PRIORITY_BADGE` would give `undefined`). A later change can move both into `TicketBadge.tsx` once CHG-063 has merged; the unit test pins the chip's classes so the two can't drift silently.
- **Code and label, not the code alone.** Home's rows show `P2` alone (AC-004-11); the queue and Ticket Detail show `P2 High`. The palette follows the queue: it's the list it stands in for ("See all matching tickets" goes there), its options already have a second line with room, and "P2 High" reads better to a screen reader than "P2" in an option's name.
- **No separator dots.** Today's "INC0001234 · New" becomes a wrapping row of the number, chip, state and badge with gaps, as the queue's mobile cards lay them out. The chips mark their own edges, and dots between pills would read as noise.
- **One `import` from `pages/`.** `components/app/SearchPalette.tsx` importing from `pages/ticket/TicketBadge.tsx` points from a shell component into a page folder. Home's `pages/home/HomeTicketRow.tsx` already imports it; moving `TicketBadge.tsx` to `components/` would edit `TicketQueuePage.tsx` (CHG-063) and `HomeTicketRow.tsx` for no behavior change. It's noted for the same later change as the chip.

### Security

`trust-boundary: false`. No route, request, parameter, field, input or stored data is added. The palette shows three more fields from a response it already reads, under the reader's own scope, so the table covers who sees them and how they render:

| STRIDE | Threat | Mitigation | Test |
|---|---|---|---|
| Information disclosure | The palette shows a reader a ticket's moderation status or visibility they couldn't see elsewhere | The values come only from `GET /api/tickets`, which already returns them to this reader under `scope_for` (AC-006-93, AC-006-94), and the queue already shows them to the same reader; the palette adds no request (AC-002-23). Badges show only signed in, by the queue's rule (AC-002-47) | `SearchPalette.test.tsx`: `AC-002-47 signed out or loading, no Public or moderation badge`, and CHG-049's `AC-002-23 makes one request per group per query and none on open`, unchanged |
| Tampering | A crafted `priority`, `moderation` or `state` value injects markup or a class | The chip's text and class come from fixed maps keyed by the value, and a value outside `P1`–`P4` shows no chip; `moderationLabel` returns `null` for an unknown value; `stateLabel` and the number render as React text (AC-002-26) | `SearchPalette.test.tsx`: `AC-002-47 unknown priority and moderation values show nothing extra` |
| Spoofing, Repudiation, Denial of service, Elevation of privilege | None: no identity is read beyond the existing `roles` prop, nothing is written, and no request is added | No change | None needed |

### Tests

| AC | Tests |
|---|---|
| AC-002-47 | `SearchPalette.test.tsx`: `AC-002-47 a ticket option shows its number, priority chip and state, signed out or in`, `AC-002-47 signed out or loading, no Public or moderation badge`, `AC-002-47 signed in, Public on a public ticket and the moderation badge in its place`, `AC-002-47 a deleted ticket keeps its chip, state and badge`, `AC-002-47 unknown priority and moderation values show nothing extra`, `AC-002-47 See all matching tickets has no chip or badge` |
| AC-002-48 | `SearchPalette.test.tsx`: `AC-002-48 the chip uses the queue's classes and names the priority in words`, `AC-002-48 the second line wraps`, `AC-002-48 the option's name includes the chip and badge and it has no focusable child`, `AC-002-48 has no axe violations with chips and badges` (both themes, both widths, active and inactive options) |
| AC-002-49 | `e2e/search-palette-badges.spec.ts`: `AC-002-49 signed out, a public ticket shows its priority and no badge`, `AC-002-49 signed in, a public ticket shows Public`, `AC-002-49 signed in, your held ticket shows Pending review`, `AC-002-49 axe with chips and badges showing, in both themes`, at both viewports |
| AC-002-23, AC-002-25 | `SearchPalette.test.tsx`: CHG-049's `AC-002-23 shows up to 5 per group in order with See all`, `AC-002-23 a deleted ticket shows Ticket text deleted` and `AC-002-25 has no axe violations`, unchanged and passing; `e2e/global-search.spec.ts`: `AC-002-27 signed in, find your own ticket by keyboard`, unchanged and passing |

**Implementation (CHG-065):** `apps/web/src/components/app/SearchPalette.tsx`'s `Option` gains an optional `ticket` (the `QueueItem`), set for each ticket option in place of the old `"<number> · <state>"` detail. A ticket option's second line is `TicketDetail`: a `flex flex-wrap items-center gap-x-2 gap-y-1 text-small text-muted-foreground` row of the number, `PriorityChip` and `StateWithBadge` (imported from `pages/ticket/TicketBadge.tsx`) with `badge={roles !== undefined}`. `PriorityChip` is the queue's, copied, with an `isPriority` guard (an own key of `PRIORITY_LABELS`, so `constructor` or `p3` shows nothing). Its classes are joined as a plain string, not through `cn`: tailwind-merge reads `text-caption` and `text-priority-*` as one `text-*` group and drops the size, which the unit test caught. The queue's own `PriorityChip` in `TicketQueuePage.tsx` has the same `cn` call and so renders without `text-caption` today; it's left for the change that moves both chips into one shared component (Q595), since CHG-063's build edits that file. Tests: `components/app/SearchPalette.test.tsx` (10 new), `e2e/search-palette-badges.spec.ts`.

## Security headers on every response (CHG-066)

Archived in `changes/archive/CHG-066-security-headers/`. The server sent no security headers at all: any site could frame the app, nothing backed React's escaping if a renderer slipped, and the app's origin or full URL could leak in `Referer`. One layer now adds seven fixed headers to every response.

**The headers (Q597)**
- **AC-002-50**: The server shall send these headers, with exactly these values, on every response it answers, whatever the path, method or status: API JSON (`2xx`, the `401`, `403`, `404`, `405`, `409`, `413`, `415` and `429` errors, AC-001-34's `408` and AC-002-19's panic `500`), the chat's event stream, the data export, redirects (`/api/auth/login`, `/api/auth/callback`), `index.html` with `200` or `404` (AC-002-45), static files (with `200` or `304`), a missing asset's `404`, and `ServeDir`'s `405`:

  | Header | Value |
  |---|---|
  | `Content-Security-Policy` | AC-002-51's policy |
  | `X-Frame-Options` | `DENY` |
  | `X-Content-Type-Options` | `nosniff` |
  | `Referrer-Policy` | `same-origin` |
  | `Permissions-Policy` | `camera=(), microphone=(), geolocation=(), payment=(), usb=(), display-capture=()` |
  | `Cross-Origin-Opener-Policy` | `same-origin` |
  | `Cross-Origin-Resource-Policy` | `same-origin` |

  Each value is a fixed string in the API's code, the same for every request; nothing from the request goes into a header. If a route already set one of these headers, its value is kept and the header isn't repeated (the export's own `X-Content-Type-Options: nosniff`, AC-003-40, stays one header). No other part of any response changes: status, body and every other header stay as they are, and a streamed body isn't buffered. The server sends no `Strict-Transport-Security`: it can't tell whether it's behind TLS, and the TLS edge (PR #72) owns it.

**The policy (Q598)**
- **AC-002-51**: The `Content-Security-Policy` value shall be exactly:

  `default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; font-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'`

  It has no `'unsafe-inline'`, no `'unsafe-eval'`, no `data:`, `blob:` or `*` source, no host and no nonce or hash, and no reporting directive. The built SPA shall run under it with no violation: `index.html` keeps no inline script, style or event handler (AC-002-29 already checks the scripts); no code uses `eval` or `new Function`, or loads a script, style, image, font or `fetch` from a `data:` or `blob:` URL or from another origin; inline styles are set only through React's `style` prop, which sets them through the CSSOM and so isn't blocked by `style-src`. Following a link, the sign-in redirect to Keycloak and the sign-out redirect are navigations, and the data export's download (`AccountPages.tsx` makes a `blob:` URL with `URL.createObjectURL` and clicks an `<a download>` to it) is a download; the policy restricts neither (no browser implements `navigate-to`), so it needs no `blob:` source. A later change that needs another source (a third-party script, an image host) widens this value in `security_headers.rs` and says why in its own proposal.

**The suite (Q599)**
- **AC-002-52** (E2E): The Playwright suite (`e2e/security-headers.spec.ts`), at both viewports, shall:
  - with `request`, `GET` `/`, `/kb`, `/no-such-page`, the page's own JS bundle (read from `/`'s `<script type="module" src>`), `/theme-init.js`, `/api/health` and `/api/no-such-route`, and see each AC-002-50 header with its exact value on every one, and exactly one `X-Content-Type-Options`
  - record every `securitypolicyviolation` event on every page (a `page.addInitScript` listener that keeps them in an array the test reads), and see none after:
    - signed out: loading `/`, `/kb`, `/kb/KB0000001`, `/status`, `/tickets`, the demo ticket found from `/tickets`, `/bots`, a bot's profile from `/bots`, `/legal/privacy`, `/sign-in` and `/no-such-page`; on `/`, opening the search palette and typing "coffee"; switching the theme with the top bar's toggle
    - signed in as `user`: `/tickets/new`, `/account`, `/settings`, `/notifications`, `/account-type`, and opening "Ask an Agent" and sending one message, waiting for the streamed reply to finish
    - signed in as `moderator`: `/moderation`, `/kb/new`, `/kb/KB0000001/edit` and `/kb/KB0000001/compare`
    - signed in as `admin`: `/admin/agents`
  - serve a page from another origin (`page.route` on `http://framer.test/`) that holds `<iframe src="<BASE_URL>/kb">`, load it, and see that the frame never shows the app: no element of the app's (the Knowledge Base H1, `#root`) is ever found in it

  It adds no axe run: no page changes. The rest of the suite, unchanged, runs under the headers too, so every flow it covers (filing a ticket, replies, the export download, deleting an account, signing in and out) is checked under them. The build runs `e2e/account.spec.ts`'s export-download test under the headers and keeps it passing: it's the check that the `blob:` download still works.

### Delta (MODIFIED)
- **AC-002-45** (modified): the `200` answer has the same headers as before CHG-064 (AC-002-4) and AC-002-50's; the `404` answer has `Content-Type: text/html; charset=utf-8`, `Cache-Control: no-store` and AC-002-50's headers. The rest is unchanged.

### Design

```mermaid
flowchart LR
  R[request] --> H[map_response<br/>security_headers::add<br/>outermost]
  H --> T[TraceLayer]
  T --> P[catch_panic]
  P --> O[timeout]
  O --> X{route}
  X -- /api --> J[API handler or JSON 404]
  X -- other --> S[spa::service<br/>file, or index.html 200/404]
  J -.response.-> H
  S -.response.-> H
  H --> C[client: + 7 headers<br/>if not already set]
```

- **One layer, outermost (Q597).** `with_layers` adds `middleware::map_response(security_headers::add)` after `TraceLayer`, so it sees every response: the routes', `ServeDir`'s, the timeout's `408` and the panic layer's `500`. `map_response` changes only the response's head, so a streamed body (the chat) goes through untouched. Setting a header only when it's missing keeps a route's own value (the export's `nosniff`) and lets a later route set a stricter policy for itself without fighting the layer.
- **One fixed set for every response.** JSON never renders as a page (`nosniff` and `application/json`), so the HTML policy on it is harmless, and one set is simpler to test and to reason about than a split by path. The values are `const` strings, so no request input reaches a header.
- **The policy is `'self'` and nothing else (Q598).** The bundle loads only from its own origin, fonts included (`@fontsource` files under `/assets`). `default-src 'none'` closes the directives the app doesn't use (frames, workers, objects, media). `base-uri 'none'` stops an injected `<base>` from moving relative URLs. `form-action 'self'` is safe because every form is handled in JavaScript (`onSubmit` with `preventDefault`) and sign-in starts from a link, not a form. React's `style` prop (the SLA meter's and the bot profile's bars) sets `element.style`, which CSP doesn't restrict. No report endpoint: that would be a new public `POST` route storing browser input, and the E2E sweep is the check instead.
- **`Referrer-Policy: same-origin`, never `no-referrer`.** State-changing requests must carry `Origin` equal to the app's public URL (ADR 0002, `is_same_origin`). Under `no-referrer`, browsers send `Origin: null` on a `POST`, and every state change would fail with `403`. `same-origin` keeps the full `Referer` and the real `Origin` on the app's own requests and sends nothing to other sites.
- **`COOP` and `CORP` `same-origin`.** Sign-in is a full-page redirect, not a popup, and no other origin loads the app's files, so isolation costs nothing. They keep another site's window from holding a reference to the app's, and its responses from being read cross-origin.
- **No HSTS.** The server listens on plain HTTP behind whatever terminates TLS; locally there is no TLS. HSTS belongs at that edge, with PR #72.

### Security

`trust-boundary: false`. No route, field, input, query, session read or stored data is added, and the headers are the same for every request. The change is a set of browser-side controls, so the table covers what each one stops and the risk the change itself adds:

| STRIDE | Threat | Mitigation | Test |
|---|---|---|---|
| Spoofing, Elevation of privilege | Another site frames a signed-in page and tricks a click on "Delete my account", "Make public" or a moderation decision (clickjacking) | `frame-ancestors 'none'` and `X-Frame-Options: DENY` on every response (AC-002-50, AC-002-51) | `main.rs`: `ac_002_50_every_kind_of_response_carries_the_headers`; `security-headers.spec.ts`: `AC-002-52 another site can't frame the app` |
| Tampering | Text someone wrote, slipping through a renderer, runs as script; an injected `<base>` or form sends data elsewhere | `script-src 'self'` with no `unsafe-inline` or `unsafe-eval`, `base-uri 'none'`, `form-action 'self'`, `object-src` closed by `default-src 'none'` (AC-002-51) | `security_headers.rs`: `ac_002_51_the_policy_is_exactly_the_spec`, `ac_002_51_the_policy_allows_nothing_inline_eval_data_or_foreign` |
| Information disclosure | A ticket or account URL leaks in `Referer` to a linked site; a browser sniffs a JSON or text response as HTML; another origin reads the app's responses or window | `Referrer-Policy: same-origin`, `X-Content-Type-Options: nosniff`, `Cross-Origin-Resource-Policy` and `Cross-Origin-Opener-Policy` `same-origin` (AC-002-50) | `main.rs`: `ac_002_50_every_kind_of_response_carries_the_headers`; `security-headers.spec.ts`: `AC-002-52 every response carries the headers` |
| Denial of service | The policy blocks the app's own code, or `Referrer-Policy` strips `Origin` and every state change fails `403` | The policy allows exactly what the bundle loads, checked by a violation sweep across every page and role and by the whole E2E suite running under it; `same-origin`, not `no-referrer` (Design) | `security-headers.spec.ts`: `AC-002-52 no page or flow trips the policy, signed out`, `… as user`, `… as moderator`, `… as admin`; every existing E2E test, unchanged and passing |
| Repudiation | None: nothing is written or logged differently | No change | None needed |

### Tests

| AC | Tests |
|---|---|
| AC-002-50 | `security_headers.rs`: `ac_002_50_add_sets_every_header_on_a_bare_response`, `ac_002_50_add_keeps_a_value_already_set_and_does_not_repeat_it`, `ac_002_50_add_changes_nothing_else`; `main.rs`: `ac_002_50_every_kind_of_response_carries_the_headers`, `ac_002_50_timeouts_and_panics_carry_the_headers`, `ac_002_50_a_route_that_sets_nosniff_keeps_one`, `ac_002_50_status_body_and_cache_headers_are_unchanged` |
| AC-002-51 | `security_headers.rs`: `ac_002_51_the_policy_is_exactly_the_spec`, `ac_002_51_the_policy_allows_nothing_inline_eval_data_or_foreign`; `theme-init.test.ts`: `AC-002-29 index.html loads it as a classic script before the module`, unchanged and passing; `e2e/account.spec.ts`: `AC-003-53 AC-003-54: /account downloads the account’s data and nobody else’s` (the `blob:` download), unchanged and passing under the headers |
| AC-002-52 | `e2e/security-headers.spec.ts`: `AC-002-52 every response carries the headers`, `AC-002-52 no page or flow trips the policy, signed out`, `AC-002-52 no page or flow trips the policy, as user`, `AC-002-52 no page or flow trips the policy, as moderator`, `AC-002-52 no page or flow trips the policy, as admin`, `AC-002-52 another site can't frame the app`, at both viewports |
| AC-002-45 | `main.rs`: `ac_002_45_every_route_gets_index_with_200` and `ac_002_45_unknown_paths_get_index_with_404_and_no_store`, unchanged and passing, and `ac_002_50_every_kind_of_response_carries_the_headers` (both answers) |

`main.rs`'s `ac_002_45_unknown_paths_get_index_with_404_and_no_store` checks that no header echoes the request (no value contains `script` or `set-cookie`); the policy's own `script-src` would trip that, so the test now checks each AC-002-50 header equals its fixed value and applies the echo check to every other header.

**Implementation (CHG-066):** `apps/api/src/security_headers.rs` has `CONTENT_SECURITY_POLICY`, `PERMISSIONS_POLICY`, `HEADERS` (the seven names and fixed values) and `add`, an `axum::middleware::map_response` function that inserts each header the response doesn't already carry. `main.rs`'s `with_layers` adds `middleware::map_response(security_headers::add)` after `TraceLayer`, so it's outermost. `e2e/security-headers.spec.ts` turns off Chromium's `LocalNetworkAccessChecks` for its file: without that, Chromium refuses to let the `http://framer.test/` page frame `localhost` before the request is sent, and the framing test would pass without the headers; with it off, the app answers and the browser blocks the frame with `ERR_BLOCKED_BY_RESPONSE`, which the test checks. Tests: `security_headers.rs` (5), `main.rs` (4 new), `e2e/security-headers.spec.ts` (6 per viewport).

## Actions in the search palette (CHG-068)

Archived in `changes/archive/CHG-068-search-palette-actions/`. The palette went to pages, tickets, articles and bots and did nothing else. Below 1280px the top bar has no "Ask an Agent" button and the theme toggle is inside the drawer, so the palette, which opens on every page at every width, now holds both as actions.

**What the Actions group holds (Q613)**
- **AC-002-53**: The palette shall show a group "Actions", a `role="group"` with that visible heading, right after "Pages" and before "Tickets", holding at most these three options, in this order (modified by CHG-072):
  - **"Ask an Agent"**, which opens the chat panel (AC-002-54); its keywords are `chat`
  - **"Switch to dark theme"** while the theme in effect is light, or **"Switch to light theme"** while it's dark (`useTheme`, AC-002-28, kept current while the palette is open); its keywords are `dark theme` and `light theme`
  - **"Turn off the / shortcut"** or **"Turn on the / shortcut"**, by AC-002-62 (added by CHG-072)

  With an empty query, all three show. Otherwise an action shows when its label or one of its keywords contains the query, ignoring case: the same rule as "Pages" (AC-002-23), so "chat", "agent", "dark", "light" and "theme" each find one, and a query that matches neither leaves the group out, as any empty group is. The query is the palette's own (`searchQuery`, AC-002-23); like "Pages", "Actions" matches from the first character, without waiting for 2 characters or for any request. All three show for every reader, signed in, signed out or while sign-in status is loading: the chat panel says what a signed-out reader can do (AC-010-19), and the theme needs no account. The list and its keywords are fixed in the code (`paletteActions`, `matchActions` in `lib/site-search.ts`; `paletteActions(theme, slashOn = true)` and `matchActions(theme, query, slashOn = true)` take the "/" shortcut's state, CHG-072); nothing in a response, the URL or storage adds, removes or renames an action. No request is made to build the group.

**What an action does (Q614)**
- **AC-002-54**: Choosing an action (Enter on it while it's active, a click or a tap, as with any option, AC-002-24) shall run it, not go to a path; the route, the page and its scroll position stay as they were:
  - **"Ask an Agent"** closes the palette and opens the chat panel exactly as the top bar's "Ask an Agent" button does (AC-010-18): focus moves into the panel by the panel's own rule, the palette's query is dropped (AC-002-26), and when the panel closes (Esc, "Close chat", the scrim), focus returns to what opened the palette, by AC-002-24's rule (the trigger, the icon button, or the element focused when Ctrl/⌘ K was pressed, if it's still in the page; otherwise the trigger for the current width). It works at every width, so below 1280px, where the top bar has no "Ask an Agent" button, every page can open the chat. Ctrl/⌘ K stays ignored while the panel is open (AC-002-22).
  - **"Switch to dark theme"** or **"Switch to light theme"** closes the palette, returns focus by AC-002-24's rule, and switches to that theme through `setTheme`, exactly as pressing the toggle does (AC-002-28, AC-002-30): the same `hhd.theme` key, written only while the choice differs from the system's and cleared when it matches, and applied for the page view if storage fails. The toggle's `aria-pressed` and icon follow, and the next time the palette opens the action names the other theme.

  No action sends a request. The theme action's `hhd.theme` and the shortcut action's `hhd.shortcut.slash` (AC-002-62) are the only things they write (modified by CHG-072); `hhd.theme` is the value the theme toggle already writes (CHG-055), `hhd.shortcut.slash` the value Settings writes (AC-003-69), and the Privacy Policy describes both (AC-011-5).

**How they look (Q615)**
- **AC-002-55**: An action option shall look and behave like a "Pages" option (AC-002-25): at least 44 px tall, its label in `text-body` with no second line, the active option's `muted` background and 2 px `primary` start bar, and an `aria-hidden` icon: Lucide `MessageSquare` for "Ask an Agent", `Moon` for "Switch to dark theme" and `Sun` for "Switch to light theme" (the theme it switches to), `KeyboardOff` for "Turn off the / shortcut" and `Keyboard` for "Turn on the / shortcut" (modified by CHG-072). It's a `role="option"` whose accessible name is its label, with no focusable or interactive child and no `aria-pressed`; it carries `data-action` (`ask-agent`, `theme` or `slash-shortcut`) and no `data-path`. The status message counts actions like any option (AC-002-24). Tokens only, no animation; axe reports no violations in either theme at either width with the group showing, on an inactive and the active action.

**The suite (Q615)**
- **AC-002-56** (E2E): The Playwright suite (`e2e/search-palette-actions.spec.ts`), at both viewports, shall:
  - signed out on `/kb/KB0000001`, open the palette (Control+K at desktop with the "Search the help desk" trigger focused, the icon button at mobile), see the "Actions" group with "Ask an Agent", type "chat", press Enter, and see the "Ask an Agent" dialog open with focus inside it, the URL still `/kb/KB0000001` and the palette gone; press Escape and see focus back on the opener
  - signed in as `user` on `/tickets`, open the palette, choose "Ask an Agent" with a click, and see the chat dialog open with focus inside it; close it with "Close chat"
  - with the system light (`emulateMedia`) on `/`, open the palette, type "dark", choose "Switch to dark theme", and see the palette gone, focus back on the opener, `<html data-theme="dark">` and `localStorage["hhd.theme"]` `"dark"`; reload and see the same; reopen the palette and see "Switch to light theme"
  - with the palette open on an empty query (so "Actions" shows), run axe (the AC-002-2 tags) in both themes

  Axe runs in this file, not `e2e/a11y.spec.ts` (Q451). Nothing is sent in the chat, so no test uses the chat's daily limit.

### Delta (MODIFIED)
- **AC-002-23** (modified): "The palette shall show options in up to four groups" becomes "The palette shall show options in up to five groups"; after the "Pages" bullet, a new bullet: "**"Actions"**: "Ask an Agent" and the theme switch, by AC-002-53's rule, each running its action (AC-002-54)." The rest is unchanged.
- **AC-002-24** (modified): in the third bullet, "Enter, a click or a tap on an option goes to its path with the router, closes the palette and returns focus to whatever opened it" becomes "Enter, a click or a tap on an option goes to its path with the router (or, for an action, runs it, AC-002-54), closes the palette and returns focus to whatever opened it (for "Ask an Agent", once the chat panel closes)". The rest is unchanged.
- **AC-002-25** (modified): "Pages options carry their nav icon; Tickets, Knowledge Base and Bots options carry `Ticket`, `BookOpen` and `Bot`" becomes "Pages options carry their nav icon; Actions options carry AC-002-55's; Tickets, Knowledge Base and Bots options carry `Ticket`, `BookOpen` and `Bot`". The rest is unchanged.
- **AC-002-26** (modified): "it writes nothing to `localStorage`, `sessionStorage`, cookies or the URL" becomes "it writes nothing to `localStorage`, `sessionStorage`, cookies or the URL, except that the theme action stores the theme exactly as the toggle does (`hhd.theme`, AC-002-54)"; "every option goes to a path on this site" becomes "every option other than an action goes to a path on this site". The rest is unchanged.

### Design
```mermaid
flowchart LR
  Q[query] --> P[matchPages]
  Q --> A["matchActions(theme, query)<br/>lib/site-search.ts"]
  T[useTheme] --> A
  A --> G[Actions group<br/>after Pages]
  G -- Ask an Agent --> S["onAskAgent()<br/>AppShell: close palette,<br/>chatApi.open(target)"]
  G -- Switch theme --> X["onClose(), setTheme(other)<br/>as ThemeToggle"]
  S --> C[ChatPanel<br/>focus back to target on close]
```

- **A fixed list in `lib/site-search.ts` (Q613).** `paletteActions(theme)` returns the two actions (`id`, `label`, `keywords`, `icon`) for the theme in effect, and `matchActions(theme, query)` applies "Pages"' rule over the label and keywords. Keeping them pure, beside `matchPages`, lets `site-search.test.ts` pin the list, the labels and the matching rule without rendering. Two actions, not more: they're the two top-bar controls a reader can't reach at every width (the chat button is desktop-only; the toggle is in the drawer below 1280px). Every other top-bar control is a page the "Pages" group already has, or the account menu.
- **Keywords, not fuzzy matching.** "chat" is the word people type for the chat; "Ask an Agent" doesn't contain it. The theme action's keywords are both names, so "dark" and "light" each find it whichever way it currently switches, and "dark theme" finds it while it reads "Switch to light theme". Substring matching like "Pages" keeps one rule in the palette; none of the existing tests' queries matches a keyword.
- **After Pages, and shown with an empty query.** An empty palette is where a reader looks for what it can do, and the two local groups (no request) sit together at the top. The first option stays "Home", so the active option on open doesn't change. The empty list grows from at most 8 options to at most 10, inside the panel's 60 vh scroll.
- **The shell opens the chat (Q614).** `SearchHost` renders the palette outside `ChatPanelContext`'s provider (which wraps `main`'s children only), so the palette can't call `useChatPanel`. Rather than move the provider, the shell passes `onAskAgent`, which works out the palette's focus-return target by `closeSearch`'s rule (opener if still connected, else the trigger for the width), closes the palette without moving focus, and calls `chatApi.open(target)`. The panel then focuses itself on mount, and returns focus to `target` on close, as for any opener. `ChatPanel.tsx` and the context are untouched.
- **The theme switch is the toggle's, not the Settings page's.** `setTheme` is the two-state switch the toggle uses (choosing the system's theme clears the stored choice); `setThemeChoice` is Settings' three-way pin. The action stands in for the toggle, so it uses the toggle's function and its storage rule, and the toggle's `aria-pressed` follows through `useTheme`.
- **No announcement for the theme switch.** The palette closes and focus returns; the change is visual, and the toggle itself announces nothing but its pressed state. A screen-reader reader who wants to check the theme hears it on the toggle ("Dark theme, toggle button, pressed"). The chat opening is announced by the dialog itself.
- **SPEC-010 names the palette as an opener, SPEC-002 says how.** AC-010-18 is where a reader of the chat spec looks for what opens the panel, so its list gains the palette's action with a pointer to AC-002-54; the palette's own rules (matching, focus, storage) stay in SPEC-002 with the rest of the palette (Q613).

### Security
`trust-boundary: false`. No route, request, field, input or new stored value is added. The table covers what the actions run and the one value one of them writes:

| STRIDE | Threat | Mitigation | Test |
|---|---|---|---|
| Tampering | A crafted query, response value or stored value adds, renames or retargets an action, or makes one run code it shouldn't | The list is fixed in `paletteActions`; the query only filters it by substring; each option runs one of two fixed functions by its `id`, and nothing from a response, the URL or storage is read to build or run it; labels render as React text (AC-002-53, AC-002-26) | `site-search.test.ts`: `AC-002-53 the actions are a fixed list of two`, `AC-002-53 actions match their label or keywords, ignoring case`; `SearchPalette.test.tsx`: `AC-002-26 renders summaries, titles and the query as text`, unchanged |
| Information disclosure | The theme action stores something the Privacy Policy doesn't describe, or the palette keeps a query after "Ask an Agent" | It calls the toggle's `setTheme`, which writes only `hhd.theme` with `"light"` or `"dark"` (AC-002-28), already in the policy (AC-011-5); the palette's state is dropped on close as before (AC-002-26) | `SearchPalette.test.tsx`: `AC-002-54 the theme action switches the theme, closes and stays on the page` (storage holds only `hhd.theme`), `AC-002-26 writes nothing to storage or the URL`, unchanged |
| Spoofing, Elevation of privilege | "Ask an Agent" opens a chat a signed-out reader couldn't open, or reads another account's chat | It calls the same `chatApi.open` as the top bar's button; the panel and the API decide what a reader sees (AC-010-17, AC-010-19); no request is added | `AppShell.test.tsx`: `AC-002-54 Ask an Agent from the palette opens the chat panel`; `e2e/search-palette-actions.spec.ts`: `AC-002-56 signed out, Ask an Agent from the palette on an article opens the chat` |
| Repudiation, Denial of service | None: nothing is sent or logged, and the group is built in the browser from a fixed list of two | No change | None needed |

### Tests
- **Web, unit** (`lib/site-search.test.ts`): the list, its order and labels for each theme; the matching rule over labels and keywords, ignoring case; an empty query gives both; the existing tests' queries give none.
- **Web, unit** (`components/app/SearchPalette.test.tsx`, new tests beside CHG-049's and CHG-065's): the group's place and heading; matching from the first character; signed out, signed in and loading alike; the theme action's label following the theme while the palette is open; choosing each action by Enter and by click; that the route doesn't change; storage after the theme action; the status count; icons, `data-action`, no `data-path`, the accessible name and no focusable child; axe at both widths in both themes with the group showing, active and inactive. `renderPalette` passes `onAskAgent={vi.fn()}`; `AC-002-23 shows pages for an empty query` is reworked as above.
- **Web, unit** (`components/app/AppShell.test.tsx`): from the trigger, the icon button and the shortcut, "Ask an Agent" closes the palette, opens the "Ask an Agent" dialog, and on Escape returns focus to the palette's opener (or to the trigger when the opener was `<body>`); the theme action returns focus to the opener with the top-bar toggle's `aria-pressed` switched.
- **E2E** (`e2e/search-palette-actions.spec.ts`): AC-002-56. `e2e/global-search.spec.ts`, `e2e/theme.spec.ts` and `e2e/chat.spec.ts` pass unchanged.

| AC | Tests |
|---|---|
| AC-002-53 | `site-search.test.ts`: `AC-002-53 the actions are a fixed list of two`, `AC-002-53 the theme action names the other theme`, `AC-002-53 actions match their label or keywords, ignoring case`, `AC-002-53 an empty query gives both and other queries none`; `SearchPalette.test.tsx`: `AC-002-23 shows pages, then actions, for an empty query` (reworked), `AC-002-53 a query shows only the matching actions, from one character`, `AC-002-53 actions show signed out, signed in and while loading`, `AC-002-53 the theme action follows the theme while the palette is open` |
| AC-002-54 | `SearchPalette.test.tsx`: `AC-002-54 choosing Ask an Agent calls onAskAgent and goes nowhere`, `AC-002-54 the theme action switches the theme, closes and stays on the page`, `AC-002-54 Enter on the active action runs it`, `AC-002-54 actions make no request`; `AppShell.test.tsx`: `AC-002-54 Ask an Agent from the palette opens the chat panel`, `AC-002-54 closing the chat returns focus to the palette's opener`, `AC-002-54 from the shortcut on the body, focus returns to the trigger for the width`, `AC-002-54 the theme action returns focus and the toggle follows` |
| AC-002-55 | `SearchPalette.test.tsx`: `AC-002-55 action options carry their icon, data-action and no path`, `AC-002-55 an action's name is its label and it has no focusable child`, `AC-002-55 actions count in the status`, `AC-002-55 has no axe violations with actions` (both themes, both widths, active and inactive) |
| AC-002-56 | `e2e/search-palette-actions.spec.ts`: `AC-002-56 signed out, Ask an Agent from the palette on an article opens the chat`, `AC-002-56 signed in, Ask an Agent from the palette opens the chat`, `AC-002-56 switch the theme from the palette and it sticks after a reload`, `AC-002-56 axe with actions showing, in both themes`, at both viewports |
| AC-010-18 | `AppShell.test.tsx`: `AC-002-54 Ask an Agent from the palette opens the chat panel`, `AC-002-54 closing the chat returns focus to the palette's opener`; `e2e/search-palette-actions.spec.ts`: `AC-002-56 signed out, Ask an Agent from the palette on an article opens the chat`; CHG-020's `AC-010-18` tests in `ChatPanel.test.tsx`, `AppShell.test.tsx` and `pages/home/ChatBanner.test.tsx`, unchanged and passing |
| AC-002-23 to AC-002-26 | `SearchPalette.test.tsx`: CHG-049's and CHG-065's tests, unchanged and passing apart from the reworked `AC-002-23 shows pages, then actions, for an empty query`; `AppShell.test.tsx`: `AC-002-22 the shortcut is ignored while the drawer or chat panel is open`, unchanged and passing; `e2e/global-search.spec.ts`, unchanged and passing |

**Implementation (CHG-068):** `apps/web/src/lib/site-search.ts` has `PaletteAction` (`ask-agent`, or `theme` with its `target`), `paletteActions(theme)` (the fixed two, with the label and icon for the theme it switches to) and `matchActions(theme, query)` (`matchPages`' substring rule over the label and keywords). `SearchPalette.tsx` reads `useTheme`, builds an "Actions" group after "Pages" (shown from the first character, and an empty "Pages" group is now left out too, as any empty group is), and gives each action option `data-action` and no `data-path`; `choose` calls the new `onAskAgent` prop for "Ask an Agent" (the shell closes the palette), or `onClose` then `setTheme(target)` for the theme action. `AppShell.tsx` splits `closeSearch` into `dropSearch` (close and work out the focus-return target by the old rule) and the focus, and `askAgentFromSearch` passes that target to `chatApi.open`, so `ChatPanel` returns focus to it on close. The existing test `AC-002-26 keeps nothing after it closes` also needed `["Pages", "Actions"]` for its reopened empty palette, besides the reworked AC-002-23 test the proposal named. Tests: `lib/site-search.test.ts` (4 new), `components/app/SearchPalette.test.tsx` (11 new, 2 changed), `components/app/AppShell.test.tsx` (4 new), `e2e/search-palette-actions.spec.ts` (4 per viewport).

## The unread count in the title (CHG-071)

Archived in `changes/archive/CHG-071-unread-count-in-title/`. Decisions Q628 to Q632. A tab in the background never learned of a notification: the bell only polled while the page was visible, and nothing outside the page showed the count. Mail and chat apps put the unread count at the front of the tab's title, so it shows in the tab strip, the window list and the task switcher.

**The count in the title (Q629)**
- **AC-002-57**: While an account is signed in and the notifications bell holds an unread count of 1 or more (AC-014-7), the app shall start `document.title` with that count in parentheses and a space, before AC-002-33's title: "(3) Ticket Queue · Human Help Desk", "(1) Human Help Desk" on `/`, and "(99+) Notifications · Human Help Desk" from 100. The number is the bell's own count, written as the bell's badge writes it (`badgeText`: `1` to `99`, then `99+`):
  - **One count.** The title uses the number the bell holds, reported by the bell (`onUnreadChange`); there's no second request, timer or copy of the count. The title and the bell's badge always show the same number.
  - **It follows the count.** When the count changes without a path change (the interval, the page becoming visible, `hhd:notifications-changed` after a read or "Mark all as read"), the title changes in the same render; a count of 0 removes the prefix.
  - **No prefix** while signed out, while `useMe` is loading, after a `401` has cleared the count, or when the count isn't a whole number of 1 or more (`unreadPrefix` returns `""` for 0, negatives, fractions, `NaN` and infinity). Signing out removes it at once, with the bell's count (AC-014-7), so the next reader of a shared browser never sees the last account's number. A failed request keeps the last count, as the bell does.
  - **Not on the error page.** While the "Something went wrong" page shows in place of a page (AC-002-13), the title is "Something Went Wrong · Human Help Desk" with no prefix, as today, and a count change while it shows leaves it alone; the standalone page for a failed shell (AC-002-16) has no bell and no prefix. The next path change sets that path's title with the prefix.
  - **Never announced.** The page-change announcement (AC-002-35) still holds the page's name only, never the count, and a count change announces nothing (the bell's name carries it, AC-014-7).

**A hidden tab still hears (Q630)**
- **AC-002-58**: While an account is signed in and the page is hidden (`document.visibilityState` is `hidden`), the bell shall fetch `GET /api/notifications/count` every 5 minutes (`HIDDEN_POLL_MS = 300_000`), so the title of a tab in the background follows new notifications. When the page becomes visible it fetches at once and returns to every 60 seconds (`POLL_MS`), as now; when it's hidden again it switches back to every 5 minutes, without an extra request. Every other rule of AC-014-7 holds while hidden: at most one request in flight (a new one aborts the old), none while `useOnline` says offline, a failed request keeps the last count, a `401` clears the count and stops polling (visible and hidden) until the next route change, and nothing about notifications is written to `localStorage`, `sessionStorage`, cookies or the URL. Signed out, or while `useMe` is loading, nothing is fetched, hidden or not. `GET /api/notifications/count` checks the session's absolute and idle limits (AC-003-6) but never updates its `last_seen_at`, so polling, hidden or visible, never keeps an idle session alive. (Security fix in PR #236.)

**The suite (Q631)**
- **AC-002-59** (E2E): The Playwright suite (`e2e/title-unread-count.spec.ts`), at both viewports, shall, signed in as `user` with `GET /api/notifications/count` answered by `page.route` (so the number doesn't depend on other specs' tickets):
  - with the count at 3, open `/tickets` and see the title "(3) Ticket Queue · Human Help Desk" and the bell named "Notifications, 3 unread"; follow "Home" and see "(3) Human Help Desk" and the announcement "Home" (no count)
  - on `/`, change the route's answer to 0, dispatch `hhd:notifications-changed`, and see the title "Human Help Desk" with no prefix and the bell named "Notifications", with the URL unchanged
  - with the count at 100, reload and see the title start with "(99+) "
  - sign out and see "Human Help Desk" with no prefix
  - signed out on `/kb`, see "Knowledge Base · Human Help Desk" and no request to `/api/notifications/count`

  The hidden-tab interval is tested with fake timers in `NotificationBell.test.tsx`, not here: Playwright can't hide a page reliably at both viewports. No axe run is needed: nothing on the page changes but the title.

### Delta (MODIFIED)
- **AC-002-33**: a sentence after the table: while signed in with unread notifications, the title starts with the count (AC-002-57); the page name and format after it are unchanged.
- **AC-002-34**: a title may also hold, signed in, the unread count as the bell's badge writes it (AC-002-57); "or count" became "or other count".

### Design
- **The bell stays the one source (Q629).** The bell already fetches the count and owns the one-request, offline, `401` and sign-out rules. It reports each count it holds through an optional `onUnreadChange`, and the shell keeps it in state for the title, so the badge and the title can't disagree.
- **The prefix is built in `lib/page-title.ts`.** `unreadPrefix(unread)` and `documentTitle(pageName, unread = 0)` are pure functions. `ServerErrorPage.tsx` keeps calling `documentTitle(ERROR_PAGE_NAME)`, which gives no prefix.
- **Count first, then the page.** A tab strip cuts titles from the end, so the count stays visible in the narrowest tab. Parentheses are what mail and chat apps use; `99+` matches the badge.
- **5 minutes while hidden (Q630).** Browsers slow timers in hidden tabs to about once a minute, and Chrome's intensive throttling aligns them to a minute after 5 minutes hidden; a 5-minute interval is unaffected by either. One timer whose period follows `visibilitychange`.
- **No error-page prefix.** The "Something went wrong" page's title says what happened and nothing else; the bell still shows the count on it.

### Security
`trust-boundary: false`. No route, request kind, field, input or stored value is added.

Note (issue #241, Q640): `GET /api/notifications/count` uses an untouched session lookup (AC-002-58) that applies the same checks but never refreshes `last_seen_at`. It is the second of two static SQL literals in `apps/api/src/auth.rs` (`SESSION_LOOKUP_TOUCH` for every other request, `SESSION_LOOKUP_READ` for the count), with the same predicate and columns; `ac_002_58_session_lookups_share_one_predicate_and_column_list` fails if they drift.

| STRIDE | Threat | Mitigation | Test |
|---|---|---|---|
| Information disclosure | The title shows something about an account to whoever sees the screen, the tab strip, a window list, a screen share or the browser's history, or keeps the last account's count after sign-out | Only a number (`1` to `99` or `99+`), which the bell's badge already shows on the same screen; signed out or loading there's no prefix, and signing out clears it with the bell's count; nothing is stored by the app (AC-002-57, AC-002-58) | `AppShell.test.tsx`: `AC-002-57 signing out drops the prefix at once`, `AC-002-57 signed out or loading, no prefix and no count request`; `NotificationBell.test.tsx`: `AC-014-7 writes nothing to storage`; `e2e/title-unread-count.spec.ts`: `AC-002-59 signing out drops the count from the title` |
| Tampering | A crafted count response puts text in the title, or a huge or odd number breaks it | `fetchUnreadCount` accepts only a JSON number; `unreadPrefix` shows only whole numbers of 1 or more, capped at `99+`; the title is set as a string through `document.title`, never as HTML (AC-002-57) | `page-title.test.ts`: `AC-002-57 no prefix for 0, negatives, fractions, NaN and infinity`, `AC-002-57 the prefix is (n) up to 99 and (99+) from 100`; `NotificationBell.test.tsx`: `AC-014-7 stays quiet when the count fetch fails: no badge, no crash` |
| Denial of service | Hidden tabs left open poll the count route without end | One request per 5 minutes per hidden signed-in tab, one in flight, none offline; the count route checks the session's 8-hour and 1-hour idle limits but never touches `last_seen_at`, so polling isn't activity and a tab left alone, hidden or visible, still reaches the idle limit; a `401` (either limit, AC-003-6) stops all polling until the next route change; the count query is capped at 100 rows and indexed (AC-014-2) (AC-002-58) | `NotificationBell.test.tsx`: `AC-002-58 polls every 5 min while hidden and every 60 s while visible`, `AC-002-58 a 401 stops polling while hidden too`, `AC-002-58 sends nothing while hidden and offline`; `notifications/tests/mod.rs`: `ac_002_58_count_route_never_refreshes_the_session_idle_time` |
| Spoofing, Repudiation, Elevation of privilege | None: the request is the bell's existing one with the session cookie, and the API decides whose count it is (AC-014-2) | No change | None needed |

### Tests

| AC | Tests |
|---|---|
| AC-002-57 | `page-title.test.ts`: `AC-002-57 the prefix is (n) up to 99 and (99+) from 100`, `AC-002-57 no prefix for 0, negatives, fractions, NaN and infinity`, `AC-002-57 documentTitle puts the count before every page's title, Home included`; `NotificationBell.test.tsx`: `AC-002-57 reports each count to onUnreadChange, 0 included`; `AppShell.test.tsx`: `AC-002-57 signed in with unread items the title starts with the count`, `AC-002-57 the title follows the count without a path change`, `AC-002-57 signed out or loading, no prefix and no count request`, `AC-002-57 signing out drops the prefix at once`, `AC-002-57 the Something went wrong page keeps its title`, `AC-002-57 the page-change announcement never holds the count` |
| AC-002-58 | `NotificationBell.test.tsx`: `AC-002-58 polls every 5 min while hidden and every 60 s while visible`, `AC-002-58 switching visibility sends no extra request when hidden and one when visible`, `AC-002-58 a 401 stops polling while hidden too`, `AC-002-58 sends nothing while hidden and offline`, `AC-002-58 signed out, nothing is fetched while hidden`; `AC-014-7 polls every 60 s while visible, one request at a time` (renamed, body unchanged) ; `notifications/tests/mod.rs`: `ac_002_58_count_route_never_refreshes_the_session_idle_time`; `auth/tests/mod.rs`: `ac_002_58_session_lookups_share_one_predicate_and_column_list` (issue #241) |
| AC-002-59 | `e2e/title-unread-count.spec.ts`: `AC-002-59 the count leads the title and follows it to Home`, `AC-002-59 a count of 0 removes the prefix without a page change`, `AC-002-59 100 or more reads (99+)`, `AC-002-59 signing out drops the count from the title`, `AC-002-59 signed out there's no prefix and no count request`, at both viewports |
| AC-002-33, AC-002-34 | CHG-062's `AC-002-33` and `AC-002-34` tests in `page-title.test.ts` and `AppShell.test.tsx`, and `e2e/page-changes.spec.ts`, unchanged and passing |

**Implementation (CHG-071):** `apps/web/src/lib/page-title.ts` adds `unreadPrefix(unread)` (`"(" + badgeText(unread) + ") "` for a whole number of 1 or more, else `""`) and gives `documentTitle` an optional `unread` (default 0) that it puts the prefix in front of. `NotificationBell.tsx` adds `HIDDEN_POLL_MS = 300_000`; its one interval now restarts on every `visibilitychange` with `POLL_MS` when visible or `HIDDEN_POLL_MS` when hidden (fetching at once only on becoming visible), and an optional `onUnreadChange` prop gets the count it holds (0 while signed out) from a layout effect, so the shell's title changes in the same frame as the badge and signing out drops it at once. `AppShell.tsx` keeps that count in state and passes it to `usePageChange`, whose title layout effect depends on the count too. Because `ServerErrorPage` clears the shell's `ErrorPageShownContext` ref in a passive cleanup, which runs after the shell's layout effect on the next path change, the effect remembers the path it last titled and keeps the error page's title only when the path is the same (a count change while the error page shows); a new path always gets its own title with the prefix. The announcement effect still runs on a path change only. Tests: `lib/page-title.test.ts` (3 new), `components/app/NotificationBell.test.tsx` (6 new, 1 renamed), `components/app/AppShell.test.tsx` (6 new), `e2e/title-unread-count.spec.ts` (5 per viewport).

## The "/" shortcut (CHG-072)

Archived in `changes/archive/CHG-072-slash-search-shortcut/`. Decisions Q633 to Q638. Many sites open search with a bare "/"; WCAG 2.2 SC 2.1.4 (Character Key Shortcuts) needs a way to turn a one-character shortcut off, so the shortcut ships with an off switch stored in this browser, in the palette (every reader) and on Settings (signed in).


**The "/" shortcut (Q634)**
- **AC-002-60**: While the "/" shortcut is on (AC-002-61), pressing "/" shall open the search palette exactly as Ctrl/⌘ K does (AC-002-22: focus in its field, empty; focus returns on close to the element focused when "/" was pressed, if it's still in the page, otherwise the trigger for the current width), on every page and at every width, signed in, signed out or while sign-in status is loading. The shell calls `preventDefault` only when it opens the palette. It does nothing, and the key reaches the page and the browser as usual, when any of these is true:
  - the event's `key` isn't exactly `"/"`, or Ctrl, ⌘ (Meta) or Alt is held (Shift is allowed, since some layouts need it for "/"; `event.key` is used, not `event.code`, so "/" is matched on every layout)
  - focus is somewhere text goes: the event's target is an `input` (any type), `textarea` or `select`, or `isContentEditable` is true for it (`isTypingTarget`, in `lib/slash-shortcut.ts`)
  - a dialog is open: the palette, the nav drawer, the chat panel, or any other element with `aria-modal="true"` or an open `<dialog>` in the document
  - the event is already `defaultPrevented`, is composing (`isComposing`), or is a held key repeating (`repeat`)
  - the shortcut is off

  So "/" typed in the palette's field, the chat's message field, the Knowledge Base search box, a ticket form or the KB editor is always just a "/", and it never opens the palette over another dialog. Unlike Ctrl/⌘ K, "/" never closes the palette.

**The off switch (Q635)**
- **AC-002-61**: `lib/slash-shortcut.ts` shall hold whether the shortcut is on, for this browser, signed in or out:
  - it's on unless `localStorage["hhd.shortcut.slash"]` is exactly `"off"`; any other value, no value, or storage that throws on read means on
  - `setSlashShortcut(false)` writes `"off"` under that key; `setSlashShortcut(true)` removes the key. Nothing else is ever written. If storage throws, the choice still applies until the page is reloaded, and the next load is on
  - `useSlashShortcut()` gives the current state and follows a change made on this page (the palette action, Settings) or in another tab (the `storage` event for this key, or for a cleared storage) at once
  - nothing about it is sent to the server, put in a cookie or `sessionStorage`, or put in the URL

**Finding it and turning it off (Q635, Q636)**
- **AC-002-62**: The shortcut shall be findable by every reader, and the off switch reachable without an account:
  - **Triggers.** While it's on, the desktop search trigger's `aria-keyshortcuts` is `"Control+K Meta+K /"`, and the mobile "Search the help desk" icon button carries the same; while it's off, both are `"Control+K Meta+K"`. The visible hint stays "Ctrl K" or "⌘ K" (AC-002-22).
  - **The palette's action.** The "Actions" group's third option is **"Turn off the / shortcut"** while it's on, or **"Turn on the / shortcut"** while it's off (`useSlashShortcut`, kept current while the palette is open), with keywords `slash`, `keyboard` and `shortcut`, matched by AC-002-53's rule, shown on an empty query and for every reader. Choosing it (Enter on it while it's active, a click or a tap) closes the palette, returns focus by AC-002-24's rule, and calls `setSlashShortcut` with the other state. The route, the page and its scroll position stay as they were; no request is sent. Its icon is `KeyboardOff` for "Turn off" and `Keyboard` for "Turn on" (`aria-hidden`), and it carries `data-action="slash-shortcut"`. Nothing is announced: the palette closing is the confirmation, as for the theme action (Q616), and the next palette shows the other label.
  - **Settings.** Signed in, Settings has a "Keyboard shortcuts" section (AC-003-69).

**The suite (Q637)**
- **AC-002-63** (E2E): The Playwright suite (`e2e/slash-shortcut.spec.ts`), at both viewports, shall:
  - signed out on `/kb`, with focus on `main`, press "/" and see the palette open with focus in its empty field and the URL unchanged; press Escape and see focus back on `main`
  - on `/kb`, focus the Knowledge Base search box and type "a/b": the box holds "a/b" and no palette opens
  - open the chat panel ("Ask an Agent" at desktop, the palette's "Ask an Agent" at mobile), type "/" in its message field, and see "/" in the field and no palette; nothing is sent
  - signed out, open the palette (Control+K at desktop, the icon button at mobile), choose "Turn off the / shortcut", and see the palette gone, focus back on the opener and `localStorage["hhd.shortcut.slash"]` `"off"`; press "/" with focus on `main` and see no palette; reload and see the same; at desktop, see the trigger's `aria-keyshortcuts` without "/"; open the palette, choose "Turn on the / shortcut", see the key gone, and see "/" open the palette again
  - signed in as `user` on `/settings`, see "Open search with /" checked, uncheck it, see `"off"` stored, go to `/tickets` and see "/" do nothing; return, check it, and see the key gone
  - run axe (the AC-002-2 tags) on `/settings` (signed in) and with the palette open on an empty query (so the action shows), in both themes

  Axe runs in this file, not `e2e/a11y.spec.ts` (Q451). Nothing is sent in the chat, so no test uses the chat's daily limit.

**Modified by CHG-072:** AC-002-22, AC-002-23, AC-002-26, AC-002-53, AC-002-54 and AC-002-55, in place above (each marked "modified by CHG-072").

### Design

```mermaid
flowchart LR
  K["keydown on document<br/>(AppShell's listener)"] --> C{"key is /, no Ctrl/Meta/Alt,<br/>not typing, no dialog,<br/>not repeat or composing"}
  C -- no --> N["nothing: the key goes<br/>to the page and browser"]
  C -- yes --> O{"useSlashShortcut()"}
  O -- off --> N
  O -- on --> P["preventDefault,<br/>openSearch(activeElement)"]
  A["palette action<br/>Turn off / on"] --> S["setSlashShortcut"]
  T["Settings checkbox"] --> S
  S --> L["localStorage<br/>hhd.shortcut.slash = off<br/>(or no key)"]
  L --> O
```

- **One listener (Q634).** The shell already has a `document` `keydown` listener for Ctrl/⌘ K. The "/" branch goes in the same handler, after the Ctrl/⌘ K branch, and reuses `openSearch`, so focus return, the opener and the trigger fallback are the palette's existing rules. The shell already knows whether the palette, drawer and chat panel are open; the `[aria-modal="true"], dialog[open]` check covers any dialog a page adds later.
- **Not while typing (Q634).** `isTypingTarget` checks the event's target: `input`, `textarea`, `select`, or `isContentEditable`. Every input type counts, checkboxes and radios included, so "/" on a focused Settings checkbox doesn't open search; it's simpler and matches GitHub. A focused link or button doesn't count, so "/" works after tabbing through the page.
- **Never over the chat (Q634).** The chat panel is a modal dialog (`aria-modal="true"`), so "/" does nothing while it's open, whether focus is in its message field (the "/" is typed into the message; the chat has no slash commands) or on one of its buttons. When the panel closes, focus returns to what opened it and "/" works again from there. The palette's "Ask an Agent" and Ctrl/⌘ K's rule while the panel is open are unchanged.
- **On by default (Q635).** 2.1.4 allows a shortcut that's on by default when it can be turned off. GitHub ships "/" on, with the switch in its accessibility settings; most readers who'd use "/" wouldn't go looking for a setting to turn it on.
- **Stored only when off (Q635).** Like `hhd.theme`, which is written only when it differs from the default, the key exists only while the shortcut is off, and its only value is `"off"`. Only the exact string counts, so nothing in storage can turn on anything else. `lib/slash-shortcut.ts` follows `lib/theme.ts`'s shape (a `useSyncExternalStore` store, a `storage` listener, a page-view fallback when storage throws).
- **Two places for the switch (Q635).** Settings is signed-in only (AC-003-67), but the palette and "/" work signed out, and 2.1.4 needs the mechanism to be available to whoever meets the shortcut. The palette is the one place every reader reaches (Ctrl/⌘ K or the trigger at every width), and it's where someone who pressed "/" by accident lands, so the switch is an action there. Settings is where a signed-in reader looks for preferences, so it's there too. Both call the same `setSlashShortcut`. Making Settings work signed out would change its `SignedIn` wrapper and AC-003-67's redirect, for one checkbox.
- **Screen readers (Q636).** `aria-keyshortcuts` names "/" on both triggers while it's on; support varies by screen reader, so the dependable routes are the palette action's label (read on an empty query, with the rest of the actions) and Settings' text. The labels write "/" as the character; screen readers read it as "slash" at their default punctuation level, and the keyword `slash` lets a reader who types the word find the action. `aria-keyshortcuts` lists Ctrl/⌘ K first, since it's the one that always works.
- **Settings placement (Q635).** Between Theme and Account type: the two device preferences sit together, and the account link stays last. A checkbox, not a switch role: the page already uses native controls (radios), and a native checkbox needs no ARIA.
- **No visible "/" hint (Q636).** The trigger's hint stays "Ctrl K" or "⌘ K", the shortcut that always works; adding "/" would crowd a 460 px field, and a hint for a key that may be off would be wrong for readers who turned it off.

### Security
`trust-boundary: false`. No route, request kind, field or server input is added. The table covers the stored value, the key listener and what the Privacy Policy says:

| STRIDE | Threat | Mitigation | Test |
|---|---|---|---|
| Information disclosure | The stored value tells someone something about the reader, or the Privacy Policy doesn't describe it | One key, `hhd.shortcut.slash`, whose only value is `"off"`, kept in this browser and never sent, put in a cookie or the URL; the Privacy Policy's `cookies` section says so in the same PR (Q266, AC-002-61, AC-011-5) | `slash-shortcut.test.ts`: `AC-002-61 writes only "off" under its key, and removes it to turn on`; `SearchPalette.test.tsx`: `AC-002-62 the shortcut action switches it, closes and stays on the page` (storage holds only that key); `legal-content.test.ts`: `AC-011-5 the Privacy Policy says the / shortcut choice stays in the browser` |
| Tampering | A crafted or corrupt stored value turns something else on, or a script on another page changes it | Only the exact string `"off"` counts; anything else is on, which is the default; storage is per origin, and the CSP (CHG-066) allows only the app's own scripts (AC-002-61) | `slash-shortcut.test.ts`: `AC-002-61 on unless the stored value is exactly off`, `AC-002-61 storage that throws reads as on and still applies a change for the page view` |
| Denial of service | "/" steals a keystroke someone meant to type, or opens search over a dialog, so text or a dialog's work is lost | Never in `input`, `textarea`, `select` or contenteditable, never while any dialog is open, never with Ctrl, ⌘ or Alt, never on repeat or while composing; opening the palette changes no data and Escape returns focus; the switch turns it off for good in this browser (AC-002-60, AC-002-62) | `AppShell.test.tsx`: `AC-002-60 "/" is typed, not caught, in inputs, textareas, selects and contenteditable`, `AC-002-60 "/" does nothing while the palette, drawer, chat panel or another modal dialog is open`, `AC-002-60 "/" does nothing with Ctrl, Meta or Alt, on repeat, while composing or when already handled`; `e2e/slash-shortcut.spec.ts`: `AC-002-63 "/" in a text field or the chat is typed, not caught` |
| Spoofing, Repudiation, Elevation of privilege | None: nothing is sent, nothing depends on who's signed in, and the action and checkbox do nothing but flip a local preference | No change | None needed |

### Test map

| AC | Tests |
|---|---|
| AC-002-60 | `AppShell.test.tsx`: `AC-002-60 "/" opens the palette from the page and focus returns on Escape`, `AC-002-60 "/" is typed, not caught, in inputs, textareas, selects and contenteditable`, `AC-002-60 "/" does nothing while the palette, drawer, chat panel or another modal dialog is open`, `AC-002-60 "/" does nothing with Ctrl, Meta or Alt, on repeat, while composing or when already handled`, `AC-002-60 Shift with a "/" key still opens it`, `AC-002-60 "/" does nothing while the shortcut is off`; `slash-shortcut.test.ts`: `AC-002-60 isTypingTarget covers every field and nothing else`; `e2e/slash-shortcut.spec.ts`: `AC-002-63 "/" opens the palette and Escape returns focus`, `AC-002-63 "/" in a text field or the chat is typed, not caught`, at both viewports |
| AC-002-61 | `slash-shortcut.test.ts`: `AC-002-61 on unless the stored value is exactly off`, `AC-002-61 writes only "off" under its key, and removes it to turn on`, `AC-002-61 storage that throws reads as on and still applies a change for the page view`, `AC-002-61 useSlashShortcut follows this page and other tabs`; `e2e/slash-shortcut.spec.ts`: `AC-002-63 turning it off from the palette survives a reload` |
| AC-002-62 | `AppShell.test.tsx`: `AC-002-62 both triggers name "/" in aria-keyshortcuts only while it's on`; `site-search.test.ts`: `AC-002-62 the shortcut action names the state it switches to`, `AC-002-62 the shortcut action matches slash, keyboard and shortcut`; `SearchPalette.test.tsx`: `AC-002-62 the shortcut action shows for every reader on an empty query`, `AC-002-62 the shortcut action switches it, closes and stays on the page`, `AC-002-62 the shortcut action's label follows a change while open`, `AC-002-62 the shortcut action has its icon and data-action and no axe violations`; `e2e/slash-shortcut.spec.ts`: `AC-002-63 turning it off from the palette survives a reload`, `AC-002-63 turning it back on from the palette` |
| AC-002-63 | `e2e/slash-shortcut.spec.ts`: `AC-002-63 "/" opens the palette and Escape returns focus`, `AC-002-63 "/" in a text field or the chat is typed, not caught`, `AC-002-63 turning it off from the palette survives a reload`, `AC-002-63 turning it back on from the palette`, `AC-002-63 Settings turns it off and on`, `AC-002-63 axe on Settings and the palette with the shortcut action, in both themes`, at both viewports |
| AC-002-22 | `AppShell.test.tsx`: CHG-049's `AC-002-22` tests, unchanged and passing apart from the desktop trigger's `aria-keyshortcuts` value; `e2e/global-search.spec.ts`, unchanged |
| AC-002-23, AC-002-26, AC-002-53 to AC-002-55 | `site-search.test.ts`: `AC-002-53 the actions are a fixed list of three`, `AC-002-53 an empty query gives all three and other queries none` (reworked); `SearchPalette.test.tsx`: `AC-002-23 shows pages, then actions, for an empty query`, `AC-002-53 a query shows only the matching actions, from one character` (reworked), CHG-068's other tests unchanged; `AC-002-26 writes nothing to storage or the URL`, unchanged; `e2e/search-palette-actions.spec.ts`, unchanged |
| AC-003-69 | `SettingsPage.test.tsx`: `AC-003-69 shows the Keyboard shortcuts section between Theme and Account type`, `AC-003-69 the checkbox follows the stored state`, `AC-003-69 changing it applies at once`, `AC-003-69 follows the palette and another tab`, `AC-003-69 has no axe violations`; `e2e/slash-shortcut.spec.ts`: `AC-002-63 Settings turns it off and on`, `AC-002-63 axe on Settings and the palette with the shortcut action, in both themes` |
| AC-003-67 | `SettingsPage.test.tsx`: CHG-057's `AC-003-67` tests, unchanged and passing; `e2e/account-menu.spec.ts`, unchanged |
| AC-011-5 | `legal-content.test.ts`: `AC-011-5 the Privacy Policy says the / shortcut choice stays in the browser`; `AC-011-5 the Privacy Policy says the theme choice stays in the browser`, unchanged |

**Implementation (CHG-072):** `apps/web/src/lib/slash-shortcut.ts` holds `SLASH_SHORTCUT_KEY`, `slashShortcutOn()` (on unless storage holds exactly `"off"`; a page-view value wins only after a write threw), `setSlashShortcut(on)` (removes the key or writes `"off"`), `useSlashShortcut()` (a `useSyncExternalStore` store with a `storage` listener for its key or a cleared storage) and `isTypingTarget(target)`. `AppShell.tsx` reads `useSlashShortcut()`, sets both triggers' `aria-keyshortcuts` from it, and adds the "/" branch after the Ctrl/⌘ K branch in the existing `document` `keydown` listener: it bails on another key, Ctrl/Meta/Alt, `defaultPrevented`, `isComposing`, `repeat`, the shortcut off, the drawer, chat panel or palette open, a typing target, or any `[aria-modal="true"], dialog[open]` in the document; otherwise it calls `preventDefault` and `openSearch(document.activeElement)`. `lib/site-search.ts` adds the `slash-shortcut` action (`target` is the state it switches to) and the `slashOn` argument; `SearchPalette.tsx` passes `useSlashShortcut()` and runs `setSlashShortcut(action.target)` after closing. `SettingsPage.tsx` adds the "Keyboard shortcuts" section with a native checkbox. Tests: `lib/slash-shortcut.test.ts` (5 new), `lib/site-search.test.ts` (2 new, 2 reworked), `components/app/AppShell.test.tsx` (7 new, 1 value changed), `components/app/SearchPalette.test.tsx` (4 new, 2 reworked), `pages/SettingsPage.test.tsx` (5 new), `lib/legal-content.test.ts` (1 new; the Privacy Policy's `updated` date pins move to 2026-12-07), `e2e/slash-shortcut.spec.ts` (6 per viewport).

## Loading each page's code when it's opened (CHG-075)

Archived in `changes/archive/CHG-075-route-code-splitting/`. Decisions Q661 to Q666. The whole web app shipped as one 618.5 kB JavaScript file, with Vite's "Some chunks are larger than 500 kB" warning on every build; every visitor downloaded every page's code, staff pages included, before Home rendered.

**Which code loads when (Q662)**
- **AC-002-64**: The app shall load a page's code only when that page is first rendered:
  - every route in `App.tsx`'s `ROUTES` except `/` loads its page component with a literal dynamic `import('@/pages/…')` through one helper, `lazyPage`, so the production build writes each to its own JavaScript file in `dist/assets/` (named after the page module, as Vite does: `StatusPage-<hash>.js`)
  - Home (`/`, the landing page), the Not Found page (the `*` route) and the "Something went wrong" page (the boundary's fallback, which must render when a page's file can't be fetched, AC-002-66) stay in the entry file, imported statically, as does the shell
  - a page whose code has loaded renders at once on every later visit, with no second request and no waiting state; nothing loads a page the visitor hasn't opened (no prefetch)
  - the `import()` paths are literals in `App.tsx`; no route parameter, query or other input reaches an `import()`
  - `ROUTES` keeps its paths, nav items and titles, written as `path: '…'` (AC-002-43's test reads them)

**Page changes and the first page (Q662, Q663)**
- **AC-002-65**: While a page's code is loading:
  - on a page change (a link, the search palette, Back or Forward), the current page, its title, its current nav item and its scroll position stay as they are (React Router's transition, its default in `BrowserRouter`) until the next page's code has arrived; the next page then renders in one commit, and AC-002-35's scroll, focus and announcement happen then, as on any page change
  - when there's no page on screen to keep (the first page of a visit: a deep link, a reload, a new tab), `main` shows the page-loading state, `PageLoading`: a visually hidden `role="status"` paragraph "Loading the page…" (with the ellipsis character), and the loading line (AC-002-38) after 1 s; no skeleton, no H1, nothing else. The shell renders around it as usual, and the title is the route's (AC-002-33), which comes from the route's params, never the page's code
  - the page-loading state and the page's own waiting state that replaces it in the same commit (a skeleton, "Checking your sign-in…") are one wait (AC-002-40): the loading line, once shown, stays through the hand-over, and its 1 s and 5 s count from the page-loading state's start
  - no animation and no transition (design-spec §9); axe reports no violations on it in either theme

**When a page's code can't be loaded (Q663)**
- **AC-002-66**: If a page's file can't be fetched or run (the network fails, or a deploy replaced the files a long-open tab asks for, so the server answers `404`), then the app shall render the "Something went wrong" page (AC-002-13) in that page's place, inside the shell, with its fixed text (AC-002-14):
  - its "Reload Page" button loads the current address fresh, which fetches the current `index.html` and its files
  - the failure isn't remembered: a later page change to that route fetches the file again, and the page renders if it arrives; staying on the path keeps the error page (AC-002-15)
  - nothing about the failure is sent to the server or stored; React's console logging is the only report, as for any page error (AC-002-14)

**The size limit (Q664)**
- **AC-002-67**: `npm run build` shall fail, naming each file and its size in kB, when a JavaScript file it writes to `dist/assets/` is larger than 500 kB (500,000 bytes, minified, before compression), Vite's own warning size (`chunkSizeWarningLimit`, left at its default). The check runs as a Vite plugin (`chunkBudget` in `apps/web/chunk-budget.ts`) when the bundle is written, so CI's `web` job and the image build both run it without a workflow or `Dockerfile` change. After this change the build prints no "Some chunks are larger than 500 kB" warning.

**The suite (Q665)**
- **AC-002-68** (E2E): The Playwright suite (`e2e/code-splitting.spec.ts`), at both viewports, against the production container (so with CHG-066's CSP), shall:
  - open `/`, see Home, and see that no `StatusPage-*.js` file was requested; follow the Status nav link (the drawer's at mobile) and see exactly one request for `StatusPage-*.js` and the H1 "System Status"; go back to Home and to Status again and see no second request
  - with the page's clock installed (`page.clock.install()`) and `StatusPage-*.js` held with `page.route` until the test releases it, open `/status` directly: see the status "Loading the page…" and no H1; run the clock to 999 ms and see no "Contacting the human…", to 1 s and see it; run axe (the AC-002-2 tags) on this state in both themes; release the file and see the H1 "System Status" and no loading line
  - on `/`, with `StatusPage-*.js` held, follow the Status nav link: Home's H1 and the title "Human Help Desk" stay; release it and see the H1 "System Status", the title "System Status · Human Help Desk" and focus where AC-002-35 puts it
  - with `StatusPage-*.js` aborted (`route.abort()`), open `/status` and see the H1 "Something went wrong" and "Reload Page"; stop aborting, press "Reload Page", and see the H1 "System Status"
  - see no CSP violation in the console in any of these

  Axe runs in this file, not `e2e/a11y.spec.ts` (Q451).

**Modified by CHG-075:** AC-002-39, in place above (a first row for the page-loading state, and no line during a page change).

### Design

```mermaid
flowchart TB
  E["index-hash.js (entry)<br/>React, router, AppShell, Home,<br/>Not Found, Something went wrong"] --> R["AppRoutes"]
  R --> B["ErrorBoundary (resetKey = path)"]
  B --> S["Suspense, fallback = PageLoading"]
  S --> H["HomePage (static)"]
  S --> L["lazyPage(() => import('@/pages/StatusPage'))"]
  L -- "first render: fetch" --> F["StatusPage-hash.js"]
  F -- "fails" --> B
  B -- "failed" --> X["ServerErrorPage (static)"]
```

- **One file per page, the shell in the entry (Q662).** The pages are the natural split: each route is one module, and a visitor opens a few. The shell, the search palette and the chat panel open on every page, so they stay in the entry. Splitting them too (the palette and the chat panel open only on a click) is left out: they're smaller, they'd need their own waiting states, and `ChatPanel.tsx` is the CHG-073 build's.
- **Home in the entry (Q662).** Most visits start at `/`, and a split Home would cost every one of them a second round trip before anything shows. Not Found and Something went wrong stay because the boundary must render one when a page's file is what failed.
- **`lazyPage`, not bare `React.lazy` (Q662, Q663).** `React.lazy` keeps a rejected import forever, so after one failed fetch the route would fail until a reload, and it suspends on a page's first render even when its code has loaded, which breaks every test that renders `AppRoutes` and queries at once. `lazyPage(load)` keeps the loaded component in a module variable and renders it at once when it's there; otherwise it starts `load()` (once, shared) and suspends on it; a rejected load is dropped, so the next render tries again, and the error goes to the boundary. It exposes `preload()`, and `App.tsx`'s `preloadPages()` calls every page's, for tests. Any equivalent that passes the AC-002-64 to AC-002-66 tests is fine.
- **Keep the old page during a page change (Q663).** React Router 7's `BrowserRouter` wraps navigation in `startTransition` by default, so with one `Suspense` around the routes, a page change to an unloaded page keeps the current page until the new one is ready. Showing the page-loading state instead (`useTransitions={false}`) would blank `main` for the length of a fetch on every first visit to a page, usually under 100 ms: a flash, not information. The first page has nothing to keep, so it gets the waiting state. A pending indicator during a slow page change is left out; at today's sizes, a page file is one small request.
- **One wait, not two (Q663).** `PageLoading` renders `LoadingLine` (CHG-063). When the page arrives and shows its own skeleton with its own `LoadingLine` in the same commit, AC-002-40's hand-over keeps the clock, so the line doesn't vanish and reappear.
- **The failure is the error page (Q663).** A missing file after a deploy is the likeliest failure: a tab left open across a release asks for `StatusPage-<old hash>.js`, and the server answers `404` (CHG-064's rule for an unknown path). The "Something went wrong" page already says "Reload the page" and has the button, which fetches the new `index.html`. An automatic reload would need a stored flag to avoid looping, which the Privacy Policy would have to list (`legal-content.ts`, the CHG-073 build's file), for a case one press already covers.
- **A limit at Vite's own number (Q664).** 500 kB is the size Vite already warns at, so the limit says nothing new, it only stops the warning being ignored. A plugin's `generateBundle` sees every chunk's code; it calls `this.error` with the list. The pure part (`oversizedChunks(files, limit)`) is unit-tested.

### Security
`trust-boundary: false` (SPEC-002's). No route, request to `/api`, field, input or stored value is added. The table records what splitting could change and why it doesn't:

| STRIDE | Threat | Mitigation | Test |
|---|---|---|---|
| Tampering | A crafted URL makes the app load code from somewhere else | Every `import()` is a literal `@/pages/…` path in `App.tsx`; Vite writes them as same-origin `/assets/` URLs; no route parameter or query reaches an `import()`; the CSP's `script-src 'self'` (CHG-066) is unchanged and would refuse another origin (AC-002-64) | `code-splitting.test.tsx`: `AC-002-64 every page import is a literal path`; `e2e/code-splitting.spec.ts`: `AC-002-68 no CSP violation` |
| Information disclosure | A staff page's code is taken as hidden because it's in its own file | Nothing changes: today every page's code is in the entry file anyone downloads, and after this change any page file can be fetched by anyone. Splitting is never access control; every staff route still checks roles on the server, and no page file holds a secret | None needed: no behavior changes |
| Denial of service | A page's file fails to load and the page is stuck, or the bundle grows unchecked | The "Something went wrong" page with "Reload Page", and a retry on the next visit (AC-002-66); the build fails over 500 kB (AC-002-67) | `lazy-page.test.tsx`: `AC-002-66 a failed load reaches the boundary and the next render retries`; `chunk-budget.test.ts`: `AC-002-67 a file over 500 kB fails the build`; `e2e/code-splitting.spec.ts`: `AC-002-68 a page file that fails shows Something went wrong` |
| Spoofing, Repudiation, Elevation of privilege | None: nothing is sent, stored or authorized differently | No change | None needed |

### Test map

| AC | Tests |
|---|---|
| AC-002-64 | `code-splitting.test.tsx`: `AC-002-64 only Home, Not Found and Something went wrong are static`, `AC-002-64 every page import is a literal path`; `lazy-page.test.tsx`: `AC-002-64 loads once`, `AC-002-64 a loaded page renders at once`, `AC-002-64 preload loads ahead`; `e2e/code-splitting.spec.ts`: `AC-002-68 a page's file loads only when it's opened, once` |
| AC-002-65 | `PageLoading.test.tsx`: `AC-002-65 a hidden status says the page is loading`, `AC-002-65 the loading line at 1 s`, `AC-002-65 the hand-over to the page's own wait keeps the clock`, `AC-002-65 no axe violations in either theme`; `code-splitting.test.tsx`: `AC-002-65 the first page shows the page-loading state`, `AC-002-65 a page change keeps the current page until the next arrives`; `e2e/code-splitting.spec.ts`: `AC-002-68 the first page waits with the page-loading state`, `AC-002-68 a page change keeps the current page` |
| AC-002-66 | `lazy-page.test.tsx`: `AC-002-66 a failed load reaches the boundary and the next render retries`; `code-splitting.test.tsx`: `AC-002-66 a failed page shows Something went wrong in the shell`; `e2e/code-splitting.spec.ts`: `AC-002-68 a page file that fails shows Something went wrong` |
| AC-002-67 | `chunk-budget.test.ts`: `AC-002-67 a file over 500 kB fails the build`, `AC-002-67 files at the limit pass`, `AC-002-67 only JavaScript counts`; CI's `npm run build` |
| AC-002-68 | `e2e/code-splitting.spec.ts`: the four tests above and `AC-002-68 no CSP violation`, at both viewports, with axe in both themes |

**Implementation (CHG-075):** `apps/web/src/lib/lazy-page.ts` holds `lazyPage(load)` and `PageShownContext`. A page whose code has loaded renders at once (a module variable); otherwise the page starts `load()` once, shared, and either suspends with `use()` (after a page has been on screen, so React Router's transition keeps the current page) or, on the first page of a visit, renders `PageLoading` itself and re-renders when the load settles. The first page waits without Suspense because React 19 holds back a Suspense boundary's reveal for 300 ms after its fallback shows (a timer), which would add a delay on every deep link and stall under a paused test clock. A failure is remembered with the history entry (`location.key`) it happened on: renders on that entry throw it to the boundary (so React's re-render after a rejection doesn't start another load, and staying keeps the error page, AC-002-15), and a render on any other entry loads again. `AppRoutes` in `App.tsx` provides `PageShownContext` (set after its first commit) and wraps `Routes` in one `Suspense` whose fallback is `PageLoading`, inside the existing `ErrorBoundary`; 21 page components (20 page modules: `AccountPages` holds three) come through `lazyPage(() => import('@/pages/…').then((m) => m.Page))`, and `preloadPages()` loads them all. `src/test/setup.ts` awaits `preloadPages()` in a `beforeAll` through a dynamic `import('@/App')`, so every existing test that renders `AppRoutes` passes unchanged. `apps/web/src/components/app/PageLoading.tsx` is the hidden status and `LoadingLine`. `apps/web/chunk-budget.ts` has `oversizedChunks`, `budgetMessage` and the `chunkBudget()` plugin (`generateBundle`, `this.error`), added to `vite.config.ts` and `tsconfig.node.json`. The entry file went from 618.5 kB (177.2 kB gzipped) to 434.9 kB (134.7 kB gzipped); Vite's 500 kB warning is gone. Tests: `lib/lazy-page.test.tsx` (5), `components/app/PageLoading.test.tsx` (5), `test/code-splitting.test.tsx` (5), `test/chunk-budget.test.ts` (4), `e2e/code-splitting.spec.ts` (6 per viewport); every existing unit and E2E test passes unchanged.

## How long browsers keep the app's files (CHG-076)

Archived in `changes/archive/CHG-076-static-file-caching/`. Decisions Q667 to Q671. The server sent no `Cache-Control` on any file from the static directory, so browsers picked their own lifetime: an old `index.html` could be reused after a deploy and name files the new image doesn't have, and Vite's hashed files were revalidated though they never change.

**What each static answer says about caching (Q668)**
- **AC-002-69**: When the server answers a `GET` or `HEAD` from the static directory with `200`, `206` or `304`, it shall send exactly one `Cache-Control` header, with the value below:

  | Answer | `Cache-Control` |
  |---|---|
  | a file whose request path starts with `/assets/` (Vite's hashed output: the entry file, each page's file, stylesheets, fonts) | `public, max-age=31536000, immutable` |
  | `index.html`, whatever path it answers (`/`, `/index.html`, and every page route, AC-002-45) | `no-cache` |
  | any other file in the static directory (`/theme-init.js`, and anything later added to `apps/web/public/`) | `no-cache` |

  - `index.html` is never `immutable`: the fallback sets its `no-cache` itself, before the path rule, so a page route can't take the `/assets/` row even if a pattern ever started with `assets`
  - the rule reads the request's path as it arrived; a path that reaches an `/assets/` file some other way (a percent-encoded `%61ssets`) gets `no-cache`, the safe answer
  - `Last-Modified` stays, so a `no-cache` revalidation gets a `304` when the file hasn't changed, and the `304` carries the same `Cache-Control`
  - every value is a fixed string in `spa.rs`; nothing from the request goes into a header
  - any other answer keeps its own header or none: AC-002-45's `404`s stay `no-store`, `ServeDir`'s redirect and `405` are unchanged, and no `/api` answer passes through this rule

**Only hashed files in `assets/` (Q668)**
- **AC-002-70**: The web app shall keep `dist/assets/` to Vite's content-hashed files, so nothing in it changes under the same name: `apps/web/public/` has no `assets` folder (Vite copies `public/` to the root of `dist/` as is, unhashed), and `vite.config.ts` doesn't set `build.assetsDir`, `entryFileNames`, `chunkFileNames` or `assetFileNames`, so Vite's default `assets/[name]-[hash]` names stand. `src/test/static-files.test.ts` fails otherwise, naming what it found, and says to drop the `immutable` row (AC-002-69) or keep the file out of `assets/`.

**The suite (Q670)**
- **AC-002-71** (E2E): The Playwright suite (`e2e/static-caching.spec.ts`), against the production container, with `request`, shall:
  - read the module script and the stylesheet that `GET /` names, see that each path matches `/assets/<name>-<hash>.js` or `.css` (a hash of at least 8 of `A-Z a-z 0-9 _ -`), and see `public, max-age=31536000, immutable` on each
  - see `no-cache` and a `Last-Modified` on `/`, `/kb`, `/kb/KB0000001`, `/status` and `/theme-init.js`
  - send `GET /kb` again with `If-Modified-Since` set to its `Last-Modified`, and see `304` with `no-cache`
  - see `no-store` on `GET /no-such-page` and `GET /assets/no-such-file.js` (both `404`, AC-002-45), and no `immutable` and no `no-cache` on `GET /api/health`

  It runs once (the `desktop` project only): headers don't depend on the viewport. It adds no axe run: no page changes.

### Delta (MODIFIED)
- **AC-002-45** (modified): the `200` answer has the same headers as before CHG-064 (AC-002-4), AC-002-50's, and AC-002-69's `Cache-Control: no-cache`. The rest is unchanged.

**Modified by CHG-076:** AC-002-45, in place above.

### Design

```mermaid
flowchart TB
  Q["GET /kb, /assets/StatusPage-hash.js, /theme-init.js"] --> C["cache layer (by request path, only if no Cache-Control yet)"]
  C --> D["ServeDir(static)"]
  D -- "a real file" --> F["200 / 206 / 304"]
  D -- "no file" --> I["index fallback: set_status"]
  I -- "page route: 200 / 206 / 304" --> N["Cache-Control: no-cache"]
  I -- "unknown: 404" --> S["Cache-Control: no-store (AC-002-45)"]
  F --> C2{"path starts with /assets/?"}
  C2 -- yes --> IM["public, max-age=31536000, immutable"]
  C2 -- no --> NC["no-cache"]
```

- **`no-cache` for the page, not `no-store` (Q668).** `no-cache` keeps the copy and asks before each use, so an unchanged `index.html` costs a `304`; `no-store` would download it every time for nothing. It's the same bytes for everyone, holds nothing personal, and is the one file that names the current release's files, so it must be checked every time.
- **A year and `immutable` for `/assets/` (Q668).** A year is the usual ceiling for a lifetime, and `immutable` stops a reload revalidating. Safe only because a name in `assets/` can't get new bytes: Vite's hash changes with the content. AC-002-70 keeps it that way. `public` lets a shared cache (Cloudflare, Q287) keep them too; they're the same for every visitor. Old files still go with each deploy; a visitor's cached copy of an old page file keeps an old tab working a little longer, which is all to the good.
- **Everything else in the static directory is `no-cache` (Q668).** `theme-init.js` keeps its name across releases, so it must be checked. A new file in `public/` gets the same safe rule with no change to the server.
- **Where it's set (Q669).** In `spa.rs`, around the static service only, so no `/api` answer can take it. The `index` fallback sets `no-cache` on its own `200`, `206` and `304` before the outer layer runs, and the outer layer only fills in a missing header, so `index.html` can't come out `immutable` and AC-002-45's `no-store` can't be replaced. The choice is one pure function, `cache_control(path, status) -> Option<&'static str>`, unit-tested on its own; the middleware calls it. It reads the path from the request, not the file on disk, so it needs no file system access. Any equivalent that passes the AC-002-69 tests is fine.
- **A test, not a server check, for hashed names (Q668).** The server can't tell a hashed name from `my-component.js`, and matching a hash pattern would guess. The build is where names are made, so `static-files.test.ts` guards the two ways an unhashed file could reach `assets/`.

### Security

`trust-boundary: false` (SPEC-002's). No route, request to `/api`, field, input or stored value is added. The table records what caching could change and why it doesn't:

| STRIDE | Threat | Mitigation | Test |
|---|---|---|---|
| Information disclosure | A shared cache keeps one visitor's answer and gives it to another | Only static files get the new header, and they're the same bytes for every visitor; `/api` answers never pass through the layer and keep their own `no-store`; the `404`s keep `no-store` (AC-002-69) | `spa.rs`: `ac_002_69_only_static_answers_get_a_cache_header`; `main.rs`: `ac_002_69_api_answers_and_404s_are_unchanged`; `e2e/static-caching.spec.ts`: `AC-002-71 404s and the API are unchanged` |
| Tampering | A request makes the server write its own text into `Cache-Control`, or makes `index.html` immutable | Fixed strings only; the fallback sets `index.html`'s `no-cache` before the path rule, which only fills a missing header (AC-002-69) | `spa.rs`: `ac_002_69_values_are_fixed_and_index_is_never_immutable`; `main.rs`: `ac_002_69_index_html_revalidates_at_every_path` |
| Denial of service | A visitor is stuck on an old release for a year, or on an old `index.html` after a deploy | Only `/assets/` is long-lived, and only hashed files can be there (AC-002-70); `index.html` and every unhashed file are `no-cache` (AC-002-69) | `static-files.test.ts`: `AC-002-70 public has no assets folder`, `AC-002-70 vite.config.ts keeps Vite's hashed names`; `e2e/static-caching.spec.ts`: `AC-002-71 the page and unhashed files revalidate` |
| Spoofing, Repudiation, Elevation of privilege | None: nothing is sent, stored or authorized differently | No change | None needed |

### Test map

| AC | Tests |
|---|---|
| AC-002-69 | `spa.rs`: `ac_002_69_only_static_answers_get_a_cache_header`, `ac_002_69_values_are_fixed_and_index_is_never_immutable`; `main.rs`: `ac_002_69_assets_are_immutable`, `ac_002_69_index_html_revalidates_at_every_path`, `ac_002_69_other_files_revalidate`, `ac_002_69_304_and_206_keep_the_header`, `ac_002_69_api_answers_and_404s_are_unchanged`, `ac_002_69_security_headers_are_unchanged`; `e2e/static-caching.spec.ts`: `AC-002-71 hashed files are immutable`, `AC-002-71 the page and unhashed files revalidate` |
| AC-002-70 | `static-files.test.ts`: `AC-002-70 public has no assets folder`, `AC-002-70 vite.config.ts keeps Vite's hashed names`; `e2e/static-caching.spec.ts`: `AC-002-71 hashed files are immutable` (the names have a hash) |
| AC-002-71 | `e2e/static-caching.spec.ts`: `AC-002-71 hashed files are immutable`, `AC-002-71 the page and unhashed files revalidate`, `AC-002-71 a conditional GET is a 304 with no-cache`, `AC-002-71 404s and the API are unchanged` |

**Implementation (CHG-076):** `apps/api/src/spa.rs` holds `IMMUTABLE`, `NO_CACHE` and the pure `cache_control(path, status)` (`200`, `206` and `304` only; `immutable` for a literal `/assets/` prefix, `no-cache` otherwise). `service` now returns a `Router` whose fallback is the `ServeDir` (with the `index` fallback inside), wrapped in `set_cache_control`, a middleware that reads the request path and fills in `Cache-Control` only when the answer has none. `set_status` sets `no-cache` itself on a page route's `200`, `206` or `304`, so `index.html` is never `immutable`, and its `404` keeps `no-store`. `main.rs` mounts it with `fallback_service` as before. Tests: `spa.rs` (2), `main.rs` (6), `apps/web/src/test/static-files.test.ts` (2), `apps/web/e2e/static-caching.spec.ts` (4, desktop only); every existing unit and E2E test passes unchanged.
