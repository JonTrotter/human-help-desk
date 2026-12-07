# CHG-062: Page titles, focus and scroll when the page changes

- Spec: SPEC-002 (Accessibility and end-to-end quality), `touches: [web, api]` (unchanged; this change touches `web` only), `trust-boundary: false` (as SPEC-002 has always been; this change stays off the boundary because it adds no route, no request, no response field, no input and no stored data: it writes the browser tab's title and moves focus and scroll, from the route table and the URL's own well-formed parameters). Adds AC-002-33 to AC-002-37. Modifies no criterion. Moves "per-page document titles" from SPEC-002's Scope "Out" to "In".
- Status: implemented. Touches no gated path (no `infra/`, no `.github/`, no IAM or secrets config, no Keycloak realm, no `compose.yaml` change), so the proposal and the build PR merge themselves once their checks pass. No new route, no migration, no new dependency (`useNavigationType` and `matchRoutes` are already in `react-router`).
- Depends on: CHG-003 (the E2E and axe suite, the skip link and `main`), CHG-016 (the `ROUTES` table and the Not Found route), CHG-018 (`personaByHandle`), CHG-021 and CHG-042 (the KB editor, revision and compare routes, and `canonicalRev`), CHG-023 (the legal routes), CHG-025 (the error boundary and the Something went wrong page), CHG-047, CHG-051 and CHG-057 (the last routes added), all merged. **Independent of CHG-061** (the Moderation "Edit" action, specced in `changes/CHG-061-moderation-edit/`, not built yet: its build edits `moderation/`, `tickets.rs`, `tickets/replies.rs`, `account/erase.rs`, `account/export.rs`, `lib/moderation-api.ts`, `lib/tickets-api.ts`, `lib/legal-content.ts`, `ModerationPage.tsx`, `pages/moderation/*`, `TicketPage.tsx`, `pages/ticket/*`, `NotificationsPage.tsx`, their tests, `NewTicketPage.test.tsx`, `TicketActivity.test.tsx`, a new `e2e/moderation-edit.spec.ts`, SPEC-009, SPEC-003, SPEC-011, SPEC-014 and design-spec §5's Moderation row; this build edits none of those files, and no page component at all). CHG-059 (PR #197) has merged. **Independent of CHG-030** (PR #72), **CHG-031** (waits on #72), **CHG-034** (PR #78), PR #63, PR #116, issue #109 and the infra issues: it needs no cloud, no Keycloak change and no LLM call. The build can start from `main` now, at the same time as CHG-061's.
- Decisions: Q108 (WCAG 2.2 AA with axe), Q132 (the error pages), Q209 (every unknown route is Not Found), Q277 (Something went wrong inside the shell), Q451 (axe in a change's own E2E file), Q494 (the palette's focus return), and Q573 to Q577 (this change).

## Why
Every page on the site has the same browser title, "Human Help Desk", from `index.html`. Nothing in `apps/web/src` sets `document.title` (there's no `document.title`, `useTitle` or `<title>` anywhere), so the Knowledge Base, a ticket, the Moderation queue and the Not Found page are all one name in the tab strip, the history list, bookmarks and a screen reader's window list. That fails WCAG 2.4.2 Page Titled (level A), and AGENTS.md and design-spec §8 require 2.2 AA. axe can't catch it: the title isn't empty, it's just the same everywhere. "Per-page document titles" has been left out five times (CHG-016, CHG-018, CHG-023, CHG-025, and SPEC-002's Scope "Out"), each time as not that change's job.

Two gaps travel with it, both from the same cause (the app changes pages with `BrowserRouter` and does nothing when it does):

- **Focus is lost.** Follow a link inside a page (a ticket row, a KB row, "Back to Home", a footer link) and the link is removed with the old page, so focus falls to `<body>`. A keyboard user's next Tab starts again at the skip link, and a screen reader says nothing at all about the new page.
- **Scroll is kept.** `BrowserRouter` doesn't reset scroll (only data routers have `ScrollRestoration`, and nothing in the app calls `scrollTo`). Follow "Privacy Policy" from the footer of a long page, or a row near the bottom of the queue, and the new page opens partway down, below its H1.

- **It's a real failure, not polish.** A level-A criterion fails on every page, for every reader using a screen reader, history or tabs.
- **It's small and on no in-progress build's code.** The titles come from `App.tsx`'s `ROUTES` table and the URL, so no page component changes. The build edits `App.tsx`, `AppShell.tsx`, `ServerErrorPage.tsx`, a new `lib/page-title.ts` and their tests, and one new E2E file: none of CHG-061's files, so both builds can run at once.

**It's chosen over the other candidates (Q573).** Design-spec §7's "Contacting the human…" loading line applies to full-page loads, and the slowest of those are Ticket Detail, Moderation and Notifications, which the CHG-061 build edits, so its build would wait for CHG-061; it's the strongest candidate after that. The search palette's gaps (Q496: badges on ticket options, a "/" shortcut, recent searches) are polish on a feature that works, and recent searches would edit `legal-content.ts` (a new browser-storage bullet) with CHG-061. The CHG-044 leftovers (Q469) sit in Ticket Detail's Activity and the appeal card, CHG-061's files. The CHG-045 leftovers and KB vote counts (Q474) finish nothing approved. The Admin area's next pieces (Q485: a deletion-requests page, finding an account by email or ID) need a product call on what an Admin may see, and the first touches `account/erase.rs` with CHG-061. Built by Bots (CHG-011) waits on a gated CI change. Excluded as before: the app-side `acr`/`amr` check, anything needing PR #72, the infra issues, the "Generated" badge, assigning tickets to others, and streamed Agent replies.

## What changes and what doesn't
- **Changed:** a new `apps/web/src/lib/page-title.ts` (`SITE_NAME`, `documentTitle`, and the per-route title functions with their parameter checks) and its test; `apps/web/src/App.tsx` (each `ROUTES` entry gains a `title`, and `AppRoutes` passes the matched route's page name to the shell, or "Page Not Found"); `apps/web/src/components/app/AppShell.tsx` (sets `document.title`, the hidden page-change announcement, focus and scroll on a page change, `main` gains `tabIndex={-1}`) and `AppShell.test.tsx`; `apps/web/src/pages/ServerErrorPage.tsx` (its own title) and its test; a new `apps/web/e2e/page-changes.spec.ts`; SPEC-002; design-spec §8 (one bullet).
- **Unchanged:** every page component other than `ServerErrorPage.tsx`, and every page's H1, copy, focus handling and tests; `index.html` (its "Human Help Desk" stays the title before the script runs); the nav, the drawer and its focus return (AC-002-5); the search palette and its focus return (AC-002-24); the chat panel; the offline banner; the error boundary's reset (AC-002-15); the API and everything in `apps/api`; `e2e/a11y.spec.ts` and every other E2E file.

## Delta (ADDED: SPEC-002 Accessibility and end-to-end quality)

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

- **AC-002-34**: A title shall hold only fixed text and URL parameters that pass the page's own check, and never text loaded from the API:
  - `:number` on every `/kb/…` route (the article, Edit, revision and compare routes) appears only if it matches `^KB\d{7}$`; otherwise the page name is "Article Not Found", checked before `:rev`, so `/kb/bad/revisions/3` and `/kb/bad/compare` are "Article Not Found"
  - `:rev` appears as `canonicalRev(rev)` (1 to 9 digits, no leading zeros); otherwise, with a well-formed `:number`, the page name is "Revision Not Found"
  - `:number` on `/tickets/:number` appears only if it matches `^(INC|REQ|PRB|CHG)\d{7}$`; otherwise the page name is "Ticket Not Found"
  - `:handle` is never shown; a handle `personaByHandle` doesn't know gives "Bot Not Found"
  - no ticket summary, article or revision title, account name, reason, note or count is ever in a title

  While the "Something went wrong" page shows in place of a page (AC-002-13), the title is "Something Went Wrong · Human Help Desk"; navigating to another path (AC-002-15) sets that path's title. The standalone page for a failed shell (AC-002-16) sets the same title.

**When the page changes (Q575)**
- **AC-002-35**: When the path changes inside the app (a link, a redirect, `navigate`, or the browser's Back or Forward), and not on the first load or when only the query string or hash changes, the shell shall, after the new page's first render:
  - **Scroll:** on a new entry or a replacement (`PUSH` or `REPLACE`) whose URL has no hash, scroll the window to the top. On Back or Forward (`POP`), or when the URL has a hash, leave scrolling to the browser and the page.
  - **Announce:** put the new page's name (AC-002-33's table, "Home" for `/`, or "Something Went Wrong") as the text of a visually hidden `aria-live="polite"` `aria-atomic="true"` region that the shell renders, empty, from the first load. It isn't `role="status"`, so the existing `getByRole('status')` queries in the shell and its tests still find one region each. It's set once per path change, never for the first load.
  - **Focus:** if focus is on `<body>` (or nothing), because the element that had it left with the old page, move it to `main` without scrolling (`focus({ preventScroll: true })`). If focus is anywhere else (a nav link, the drawer's "Open menu" button, the palette's opener, the account menu, or an element the new page focused itself on mount), leave it.

  Nothing else moves: the chat panel, the drawer and the palette keep their own focus rules (AC-002-5, AC-002-24, AC-010-18).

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

## Design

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

## Security
`trust-boundary: false`. No route, request, parameter, field, input, query or stored data is added. The title and the announcement are written with `document.title` and React text. The ones that touch the page:

| STRIDE | Threat | Mitigation | Test |
|---|---|---|---|
| Information disclosure | A ticket summary, held or later removed text, an article title or an account name ends up in browser history, bookmarks or the window switcher, and outlives a takedown, a Moderator's edit, sign-out or erasure | Titles hold only fixed text, well-formed numbers and static persona names; nothing from an API response (AC-002-34) | `lib/page-title.test.ts`: `AC-002-34 titles hold no loaded text`; `AppShell.test.tsx`: `AC-002-34 a ticket page's title is its number, not its summary` |
| Spoofing | A crafted URL (`/bots/Your-account-is-locked`, `/tickets/Call%20us`) puts its words into the tab title or the announcement | Parameters appear only when they match the page's pattern; handles never appear (AC-002-34) | `lib/page-title.test.ts`: `AC-002-34 malformed numbers, revisions and handles give the not-found names` |
| Tampering | A parameter injects markup into the live region | The announcement is React text from the same page names | `AppShell.test.tsx`: `AC-002-35 the announcement is text` |

Repudiation, denial of service and elevation of privilege: unchanged. Titles are the same for every reader of a path, so they reveal nothing about roles or access; a page the reader can't open still shows its own "You don't have access to this." under the route's title.

## Test plan
- **Web, unit** (`lib/page-title.test.ts`, `components/app/AppShell.test.tsx`, `pages/ServerErrorPage.test.tsx`): every route's title; the parameter checks; the error page's title and its reset; the announcement, focus and scroll rules on push, replace, pop, query-only and hash changes; `main`'s `tabIndex`; the first load. The existing tests that render `AppRoutes` (`HomePage`, `KnowledgeBasePage`, `NewTicketPage`, `TicketActivity` and the others) pass unchanged: none of them asserts focus on `<body>` after a navigation, and this build must not edit `NewTicketPage.test.tsx` or `TicketActivity.test.tsx`, which the CHG-061 build edits.
- **E2E** (`e2e/page-changes.spec.ts`): AC-002-37. The existing specs pass unchanged; none checks the title or expects focus on `<body>` after a click.

| AC | Tests |
|---|---|
| AC-002-33 | `lib/page-title.test.ts`: `AC-002-33 every route has its title`, `AC-002-33 Home is the site name alone`, `AC-002-33 the legal pages use their document titles`; `AppShell.test.tsx`: `AC-002-33 sets the title for the matched route`, `AC-002-33 an unknown path is Page Not Found`, `AC-002-33 a query or hash change keeps the title` |
| AC-002-34 | `lib/page-title.test.ts`: `AC-002-34 malformed numbers, revisions and handles give the not-found names`, `AC-002-34 a malformed number on the revision and compare routes is Article Not Found`, `AC-002-34 a known handle gives the persona's name`, `AC-002-34 titles hold no loaded text`, `AC-002-34 the patterns agree with the pages'`; `AppShell.test.tsx`: `AC-002-34 a ticket page's title is its number, not its summary`; `ServerErrorPage.test.tsx`: `AC-002-34 the error page sets Something Went Wrong`, `AC-002-34 a path change after an error sets the new title`, `AC-002-34 the standalone page sets the same title` |
| AC-002-35 | `AppShell.test.tsx`: `AC-002-35 a push scrolls to the top`, `AC-002-35 a pop or a hash leaves scroll alone`, `AC-002-35 announces the new page once, and nothing on first load`, `AC-002-35 the announcement is text`, `AC-002-35 focus on body moves to main without scrolling`, `AC-002-35 focus elsewhere stays`, `AC-002-35 a page that focuses on mount keeps its focus`, `AC-002-35 query-only changes do nothing` |
| AC-002-36 | `AppShell.test.tsx`: `AC-002-36 main has tabIndex -1 and no outline class`, `AC-002-36 the skip link focuses main` |
| AC-002-37 | `e2e/page-changes.spec.ts`: `AC-002-37 each route's title`, `AC-002-37 a footer link scrolls to the top, focuses main and announces`, `AC-002-37 Back announces the previous page`, `AC-002-37 a nav link keeps focus`, `AC-002-37 a query change does nothing`, `AC-002-37 the error page's title`, `AC-002-37 axe after a page change`, at both viewports |

## Delta notes
- **SPEC-002:** a new section "Page titles and page changes (CHG-062)" with AC-002-33 to AC-002-37, the design notes, the security table, the test map and an "Implementation (CHG-062)" line. Scope: "per-page document titles" moves from "Out" to "In" as "per-page document titles, and focus, scroll and an announcement when the page changes". `decisions` adds Q573 to Q577. The "Delta" list gains a CHG-062 line.
- **Design spec:** §8 gains "Every page sets its own title, '<page> · Human Help Desk', from the route, never from loaded text. When the page changes, the window scrolls to the top (new entries only), the page's name is announced politely, and focus moves to `main` if it was lost."
- **New:** `apps/web/src/lib/page-title.ts` and its test, `apps/web/e2e/page-changes.spec.ts`. **Changed:** `App.tsx`, `AppShell.tsx` and its test, `ServerErrorPage.tsx` and its test.
- **Copy:** the page names in AC-002-33's table, "Article Not Found", "Revision Not Found", "Ticket Not Found", "Bot Not Found", "Page Not Found", "Something Went Wrong", and "Human Help Desk".
- **`docs/features.md`:** CHG-062 moves to Shipped with the paths checked against the code. **`docs/architecture.md`:** the routing paragraph notes that `ROUTES` also holds each page's title and that the shell handles page changes. **`docs/build-journal.md`:** the milestone.
- **Expected conflicts:** none in code with the CHG-061 build. Shared docs only: `docs/features.md`, the decision log and `docs/build-journal.md` (each adds its own rows; keep every change's status), and the design spec (CHG-061 edits §5's Moderation row, this build §8). If a later change adds a route, it adds a `title` beside its `nav`, and `lib/page-title.test.ts`'s every-route test fails until it does.

## What this leaves out (Q577)
Titles with a ticket summary, article title or other loaded text; the unread count in the Notifications title or tab; titles that follow the query string (the queue's tab or filters, `?view=appeals`); different titles for a page's own not-found, permission or sign-in states when the path is well-formed; focusing the H1 instead of `main`; moving focus when it wasn't lost; scroll restoration of our own on Back or Forward, or scrolling to the top on query-only changes (queue pages, filters); announcing the first load; the "Contacting the human…" loading line (design-spec §7); a server-rendered `<title>` for crawlers or link previews; `og:` or social tags. Each is its own change.

## Needs Jon
Nothing to build, test or merge: this proposal and its build PR touch no gated path, so they merge themselves once their checks pass. No keys, cloud or Keycloak change. The build waits on no other PR, and can run beside the CHG-061 build.

Q573 to Q577 are logged 🟡 for you to override, in particular Q573 (page titles and page changes over the "Contacting the human…" loading line, whose build would wait for CHG-061) and Q574 (titles never carry a ticket summary or article title, so tabs say "Ticket INC0001234", not the summary).
