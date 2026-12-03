# CHG-025: Error and offline states: the "Something went wrong" page, the offline banner, and API panics

- Spec: SPEC-002 (Accessibility and end-to-end quality, which owns the app shell and the Not Found page), `trust-boundary: false`. Adds AC-002-13 to AC-002-21. No existing criterion changes.
- Status: implemented
- Depends on: CHG-016 (the Not Found page and `/api` fallback), merged. Independent of CHG-024 (demo tickets, SPEC-006): it touches none of its files apart from the shared docs. No migration, no new service, no new design token, no external keys and no gated paths. One new Cargo feature on an existing crate (`tower-http`'s `catch-panic`).
- Decisions: Q132 (the mascot on error pages), Q209 (the Not Found page this mirrors), Q210 (the API's JSON error body), and Q276 to Q279 (this change)

## Why
Design-spec §5 lists three error pages: 404, 500 and offline. CHG-016 built the 404. SPEC-002's Scope puts "a `500` or offline page" Out, and CHG-024 named them next in line (Q271). Today:

- **A render error blanks the whole site.** `App.tsx` has no error boundary, and React 19 unmounts the entire tree on an uncaught render error. If any page throws (a field the page didn't expect, a bug in a new component), the visitor gets a white screen: no shell, no nav, no heading, no way forward. Screen reader users hear nothing. The pages' own `Error` states (design-spec §7) only cover failed requests, not crashes.
- **Offline is silent.** design-spec §7 specifies a top banner when the visitor is offline. Nothing builds it, so a visitor who loses their connection sees each page's generic "We couldn't load…" with no hint why.
- **A panicking API handler sends no response.** The router has no panic handler, so a panic in a handler drops the connection. The browser sees a network error, not a `500`, and the page can't tell a server bug from being offline. Every other API failure already answers with the JSON error body (Q210).

Why this change next (Q276): Built by Bots (CHG-011) still waits on a telemetry App, and real classifier or LLM backends need secrets. The other leftovers of Q262 (retention deletion of rejected text, appeals) change what the moderation pipeline does with a visitor's data, sit in SPEC-009 behind its trust boundary, and don't fit with shell work; retention deletion is the next candidate after this. This change closes the last design-spec §5 pages that don't wait on Jon, and it protects every later change: from now on a bug in one page costs that page, not the site.

## Delta (ADDED: SPEC-002 Accessibility and end-to-end quality)

**The "Something went wrong" page**
- **AC-002-13**: If a routed page throws while rendering, then the app shall render the "Something went wrong" page in place of that page, inside the app shell (the nav, top bar and footer stay):
  - the mascot (decorative, `aria-hidden`), then the H1 "Something went wrong"
  - the fact: "This page stopped working because of a problem on our side. Reload the page, or go back to Home."
  - a "Reload Page" primary button, which reloads the current address (`window.location.reload()`), and a secondary "Back to Home" link to `/`
  - one dry line after the actions, in small muted text: "Turning it off and on again works on most humans, too."

  It uses the Not Found page's centered card (AC-002-8). The nav item the route marks stays current.
- **AC-002-14**: The "Something went wrong" page shall render fixed text only. It never shows the error's message, name, stack or component stack, and never repeats the requested path or query (as AC-002-8), so neither a crafted URL nor data a page received can put its words on the page. The error is reported only through React's default console logging; nothing is sent over the network.
- **AC-002-15**: When the visitor navigates to a different path (a nav link, "Back to Home", or the browser's Back and Forward), the app shall drop the error and render the new route normally. Staying on the same path keeps the error page, so a page that throws on every render can't loop.
- **AC-002-16**: If the app shell itself throws while rendering, then the app shall render the same page content (AC-002-13, AC-002-14) without the shell, inside a `main` landmark. There, "Back to Home" is a plain link to `/` that loads the page fresh, because the router may be the part that failed.

**Offline**
- **AC-002-17**: While the browser reports it's offline (`navigator.onLine` is `false` when the shell mounts, or an `offline` event fires), the app shell shall show a banner directly below the top bar, on every page, that stays visible while the page scrolls:
  - a decorative `WifiOff` icon (`aria-hidden`) and the text "You're offline. Pages won't load and changes won't save until you're back."
  - `warning-subtle` background with `foreground` text and a bottom border, using tokens only

  The banner sits inside a `role="status"` region that's always in the DOM (empty while online), so screen readers announce it politely when it appears. It doesn't block the page, retry requests, or queue changes.
- **AC-002-18**: When an `online` event fires after the banner was shown, the app shell shall replace the banner's text with "You're back online." for 5 seconds, then empty the region. A further `offline` event in those 5 seconds shows the offline text again and cancels the timer. The listeners and timer are removed when the shell unmounts.

**API**
- **AC-002-19**: If a handler panics while handling a request, then the API shall return `500` with the JSON error body `{ "error": "Something went wrong on our side. Try again in a minute." }` and `Cache-Control: no-store`, and log the panic as an error with the request's method and path. The response never includes the panic's message or a backtrace. The server keeps serving: the next request on the same router succeeds. A panic after a streamed response has started (chat's SSE) can't change its status and is out of scope.

**End to end and accessibility**
- **AC-002-20** (E2E): The Playwright suite (`e2e/error-states.spec.ts`) shall, at both viewports:
  - answer `GET /api/kb/articles/KB0000001` with `200` and the JSON body `null` (by `page.route`), open `/kb/KB0000001`, and see the H1 "Something went wrong", the "Reload Page" button and the nav (the sidebar on desktop, the "Open menu" button on mobile); then follow "Back to Home" and see Home, with no error page
  - open `/kb`, wait for "Popular articles", set the browser context offline, and see the banner's offline text in a `status` region; set it online and see "You're back online."
- **AC-002-21**: axe shall report no violations (the AC-002-2 tags, color contrast included) on the "Something went wrong" page (the AC-002-20 setup) and on `/kb` with the offline banner showing, in the light and dark themes. That's 4 tests in `apps/web/e2e/a11y.spec.ts`, times the 2 viewport projects.

## Design
- **Penpot and design-spec:** Penpot has no 500 or offline board (design-spec §12 lists error pages as specified but not prototyped). The page follows design-spec §5 (Errors: the mascot, the fact, the next action, one dry line) and reuses the Not Found card. The banner follows §7 (Offline: a top banner).
- **Web:**
  - `components/app/ErrorBoundary.tsx` (new): a class component (`getDerivedStateFromError`), the one place in the app that needs a class. It takes a `resetKey` and clears its error when the key changes (AC-002-15), and a `fallback` to render. React Router's `errorElement` only works with a data router, and `App.tsx` uses `BrowserRouter`, so a boundary is the smaller change.
  - `pages/ServerErrorPage.tsx` (new): the fixed content (AC-002-13), with a `standalone` prop that swaps the router `Link` for a plain `<a href="/">` and wraps it in `<main id="main">` (AC-002-16).
  - `App.tsx`: `AppRoutes` wraps `<Routes>` (inside `AppShell`) in `ErrorBoundary` with `resetKey={location.pathname}` and the in-shell page as fallback.
  - `main.tsx`: wraps `<App />` in an outer `ErrorBoundary` with the standalone page as fallback (AC-002-16).
  - `components/app/OfflineBanner.tsx` (new) and `lib/use-online.ts` (new, a small hook over `navigator.onLine` and the `online`/`offline` events). `AppShell` renders the banner right after the top bar `<header>`, sticky below it (top offset matching the top bar: `h-14` on mobile, `--layout-topbar-height` at `xl`), above `<main>`.
  - Icons: `WifiOff` from Lucide, already a dependency.
- **API:** add the `catch-panic` feature to `tower-http` in `apps/api/Cargo.toml` (and the lockfile if it changes). `main.rs` gets a `catch_panic_layer()` (a `CatchPanicLayer::custom` whose handler logs and builds the AC-002-19 response), added in `app_with_timeout` between the timeout middleware and `TraceLayer`, so the trace logs the `500`. Tests build a router with a panicking route and the same `catch_panic_layer()`.
- **Pages' own error states are unchanged.** A failed request still shows the page's inline Error state with Retry (design-spec §7). The full-page error is only for render errors. An API `500` from a panic reaches pages through their existing error states.
- **Copy** (style guide §3 and §8: the fact, what to do, then a dry line; never blame the reader):
  - H1 "Something went wrong"; fact "This page stopped working because of a problem on our side. Reload the page, or go back to Home."; buttons "Reload Page" and "Back to Home"; dry line "Turning it off and on again works on most humans, too."
  - Banner: "You're offline. Pages won't load and changes won't save until you're back." and "You're back online." No joke: it's a status message about the reader's own connection (Q278).
  - API: "Something went wrong on our side. Try again in a minute." Plain, like the other API errors.
- **Out of scope** (Q277 to Q279): a service worker, offline caching or queued changes; retrying requests automatically when back online; sending client errors anywhere (there's no telemetry endpoint yet, Q154); a server-side `500` HTML page (the SPA is static and served whole); per-page document titles; and changing any page's inline Error state.

## Security
SPEC-002 is `trust-boundary: false`, and this change adds no route, input or stored data. The risks are what an error shows, and whether an error takes the site down.

| STRIDE | Threat | Mitigation | Test |
|---|---|---|---|
| Information disclosure | The error page shows an exception message or stack, which can hold internal paths, data the page received, or a reader's own input | The page renders fixed text only and never reads the error (AC-002-14). | `ErrorBoundary.test.tsx` (`AC-002-14: never renders the error's message or stack`) |
| Information disclosure | A panic's message or backtrace reaches the client in the `500` body | The custom panic handler returns a fixed body; the panic message goes only to the server log (AC-002-19). | `main.rs` tests (`ac_002_19_panic_answers_json_500_without_details`) |
| Tampering | A crafted URL or response puts attacker-chosen words on the error page | Fixed text; the path and query are never rendered (AC-002-14). | `ServerErrorPage.test.tsx` (`AC-002-14: never repeats the path or query`) |
| Denial of service | One page's render bug blanks the whole site, or one handler's panic drops connections | The route boundary keeps the shell working; the outer boundary catches shell crashes; the panic layer answers `500` and the server keeps serving (AC-002-13, AC-002-16, AC-002-19). | `ErrorBoundary.test.tsx` (`AC-002-13`, `AC-002-16`), `main.rs` tests (`ac_002_19_server_keeps_serving_after_a_panic`) |
| Denial of service | The fallback re-renders the failing page in a loop | The boundary resets only when the path changes (AC-002-15); the fallback is static. | `ErrorBoundary.test.tsx` (`AC-002-15: stays on the error page on the same path`) |
| Repudiation | **Accepted.** Client-side crashes aren't recorded anywhere but the visitor's console | There's no telemetry endpoint yet (Q154); sending errors would add a write endpoint and a privacy-policy change (Q270). Server panics are logged. | none (by design) |

## Test map (planned)
| AC | Tests |
|---|---|
| AC-002-13 | `src/pages/ServerErrorPage.test.tsx` (AC-002-13: content and order, mascot hidden, Reload Page calls reload, Back to Home links to `/`), `src/components/app/ErrorBoundary.test.tsx` (AC-002-13: a throwing route renders the page inside the shell, nav still present and current item kept) |
| AC-002-14 | `src/components/app/ErrorBoundary.test.tsx` (AC-002-14: never renders the error's message or stack; nothing is fetched), `src/pages/ServerErrorPage.test.tsx` (AC-002-14: never repeats the path or query) |
| AC-002-15 | `src/components/app/ErrorBoundary.test.tsx` (AC-002-15: navigating to another path clears the error; stays on the error page on the same path) |
| AC-002-16 | `src/components/app/ErrorBoundary.test.tsx` (AC-002-16: a throwing shell renders the standalone page in a `main` landmark with a plain `/` link) |
| AC-002-17 | `src/components/app/OfflineBanner.test.tsx` (AC-002-17: shown when offline at mount, shown on `offline`, region always present and empty while online, icon hidden), `src/components/app/AppShell.test.tsx` (AC-002-17: the banner sits between the top bar and `main`) |
| AC-002-18 | `src/components/app/OfflineBanner.test.tsx` (AC-002-18: back-online text for 5 s then empty, with fake timers; `offline` within 5 s cancels it; listeners removed on unmount) |
| AC-002-19 | `main.rs` tests (`ac_002_19_panic_answers_json_500_without_details`, `ac_002_19_server_keeps_serving_after_a_panic`, `ac_002_19_router_installs_the_panic_layer`) |
| AC-002-20 | `e2e/error-states.spec.ts` (AC-002-20: the error page and Back to Home; the offline banner and back online) |
| AC-002-21 | `e2e/a11y.spec.ts` (AC-002-21: the error page and the offline banner, 2 themes × 2 viewports) |

`ac_002_19_router_installs_the_panic_layer` checks that `app_with_timeout` uses `catch_panic_layer()`, for example by building the production router with one extra panicking test route merged before the layers, through a small test-only constructor; the builder picks the least invasive way and says which in the PR body.

## Delta notes
- **SPEC-002:** add an "Error and offline states (CHG-025)" block after "Not Found page" with AC-002-13 to AC-002-18, AC-002-19 under **API**, and AC-002-20 and AC-002-21 under **End to end and accessibility**. Move "a `500` or offline page" from Scope Out to Scope In (as "the Something went wrong page, the offline banner and the API panic handler"); keep "per-page document titles" and add "offline caching or queued changes" to Out. Add Q276 to Q279 to `decisions`. Add the Design notes above, an "Implementation (CHG-025)" paragraph with real paths, and a Delta line.
- **design-spec:** §5's Errors row: "404, Something went wrong (render errors), offline banner", and drop "**Not prototyped**; it reuses the KB not-found card" only for the parts now built (they're still not in Penpot). §7's Offline row: replace "Changes will sync when you're back." with the AC-002-17 text, because nothing syncs (Q278). §12: the error pages are built from these patterns, not prototyped.
- **Legal pages (CHG-023):** no change. Nothing new is collected or sent.
- **`docs/features.md`:** CHG-025 to Shipped with real paths and tests. **`docs/architecture.md`:** add the two error boundaries (route and outer) and the offline banner to the web app's structure, and the panic layer to the API's middleware order (timeout, panic, trace) and to the error conventions.
- **Existing tests:** `AppShell.test.tsx` and any test that counts `status` regions may now see the always-present offline region; adjust them only by scoping the query, never by weakening what they check, and list each change in the PR body.
