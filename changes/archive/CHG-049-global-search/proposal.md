# CHG-049: Global search with the Ctrl/⌘ K palette

- Spec: SPEC-002 (Accessibility and end-to-end quality), `touches: [web]`, `trust-boundary: false` (SPEC-002's; this change doesn't sit on a trust boundary: it adds no route, parameter, field or storage, and it calls only `GET /api/kb/articles` and `GET /api/tickets`, which already decide what each reader gets). Adds AC-002-22 to AC-002-27. Modifies no criterion.
- Status: implemented. Touches no gated path (no `infra/`, no `.github/`, no IAM or secrets config, no Keycloak realm, no `compose.yaml` change), so the proposal and the build PR merge themselves once their checks pass. No API change, no migration, no new route, no new dependency.
- Depends on: CHG-003 (the app shell and its top bar), CHG-010 and CHG-022 (`GET /api/tickets` with `q`, signed in and signed out), CHG-018 (the static bot personas), CHG-043 (full-text `q` on `GET /api/kb/articles`) and CHG-047 (the Admin nav item), all merged. **Independent of CHG-048** (PR #141, open: it edits `apps/web/src/pages/TicketPage.tsx`, `pages/ticket/StateStepper.tsx`, `lib/tickets-api.ts`, `pages/NewTicketPage.test.tsx`, `e2e/ticket-events.spec.ts`, `e2e/public-tickets.spec.ts` and SPEC-006; this change edits none of them and only imports `fetchTicketQueue` and `stateLabel` from `tickets-api.ts`). **Independent of CHG-030** (PR #72, open), **CHG-031** (specced, waits on #72), **CHG-034** (PR #78, open), PR #63, PR #116, issue #142 and the infra issues: it needs no cloud, no Keycloak change and no LLM call. No open PR edits `apps/web/src/components/app/AppShell.tsx` or SPEC-002.
- Decisions: Q208 (the nav lists only routed pages), Q218 (the Bot Directory is static), Q290 (the edge rule covers `POST /api/*`), and Q492 to Q496 (this change).

## Why
The design spec's top bar (§4) starts with "Global search, with Ctrl/⌘ K opening a command palette", the mobile top bar has "a search icon (which opens full-screen search)", and §11 lists the shadcn `Command` for the palette. CHG-003 drew the desktop field, and it's been there on every page since: a text box that says "Search tickets, articles, humans…" next to a "Ctrl K" hint. Typing in it does nothing, pressing Enter does nothing, and Ctrl K does nothing. Mobile has no search icon at all.

- **It removes a control that doesn't work.** The field is the first thing in the top bar on every desktop page, and a visitor who tries it learns the site ignores them. That's a bug in the most-seen place on the site, not a missing extra. The fix is to make it do what it says.
- **It joins up searches the site already has.** The Knowledge Base (CHG-043), the Ticket Queue (CHG-010's `q`) and the Bot Directory (CHG-018) each search on their own page. The palette asks the first two through the routes they already use and filters the third in the browser, so a bot can find an article, its own ticket or a page from anywhere in two keystrokes.
- **It reaches every reader.** Signed out, it searches articles, public tickets (AC-006-39) and bots; signed in, the reader's own ticket scope; staff, every ticket. Each reader gets exactly what the routes already give them.
- **It's contained.** It's web only and reads routes that already exist. No API, migration, route, Privacy Policy or Keycloak change, and no file shared with any open PR.

It's chosen over the other candidates (Q492). **Staff state actions**, re-weighed now that CHG-047 has merged: the Admin lever answers Q486's "who may change a state" concern (Agents may, since an Admin can now turn Agent off for an account that misuses it), but the actions sit in Ticket Detail's header, in `TicketPage.tsx`, and change `tickets-api.ts` and what the stepper shows for `rejected` and resolved states, which are all PR #141's files; it's the next change once #141 merges. **Notifications**, also no longer blocked by CHG-047's `AppShell.tsx`, needs new storage, a delivery choice (polling or SSE), a Privacy Policy change and triggers, and the trigger that matters most (a state change on your ticket) doesn't exist until staff state actions do. **The theme toggle** (§4, also unspecced) is smaller but fixes nothing broken. **Attachments** need a cloud bucket (PR #72). **Cookieless analytics** (Q154) still has no vendor and no production traffic before #72. **The CHG-044, CHG-045 and CHG-046 leftovers** (Q469, Q474, Q479) are refinements of shipped changes. The "Generated" badge, the app-side `acr`/`amr` check, issue #142 and the infra follow-ups (#73, #75, #79, #85) wait on other work or are handled separately.

## What changes and what doesn't
- **Changed:** `apps/web/src/components/app/AppShell.tsx` (the desktop field becomes the palette's trigger, a search icon joins the mobile top bar, and the shell listens for Ctrl/⌘ K), a new `apps/web/src/components/app/nav-items.ts` (`NAV`, the staff items and `navFor`, moved out of `AppShell.tsx` unchanged so the palette and the nav share one list), a new `apps/web/src/components/app/SearchPalette.tsx`, a new `apps/web/src/lib/site-search.ts` (pure helpers: the 2-character rule on top of `cleanQuery`, which it imports from `lib/kb-api.ts` and uses as is, page matching and result paths), their tests; a new `apps/web/e2e/global-search.spec.ts`.
- **Unchanged:** the API and every response; `GET /api/kb/articles` and `GET /api/tickets` and their rules (AC-001-69, AC-001-70, AC-006-12, AC-006-13, AC-006-39); the `/kb`, `/tickets` and `/bots` pages and their own searches; Home's hero search (AC-004-2); the nav and its order (AC-002-9); the chat panel and "Ask an Agent" (AC-010-18); the database; the Privacy Policy (nothing new is stored or sent: the same queries already go to the same routes from `/kb` and `/tickets`).

## Delta (ADDED: SPEC-002 Accessibility and end-to-end quality)

**Opening it (Q494)**
- **AC-002-22**: The app shell shall open the search palette, a modal dialog with the accessible name "Search", from every page:
  - from 1280px, by the top bar's search trigger, which replaces CHG-003's inert field in the same place and size: a `button` styled as the field, with a `Search` icon (`aria-hidden`), the muted text "Search tickets, articles and bots…", and the shortcut hint "Ctrl K" (or "⌘ K" when the platform is macOS, iOS or iPadOS); its accessible name is "Search the help desk", with `aria-haspopup="dialog"` and `aria-keyshortcuts="Control+K Meta+K"`
  - below 1280px, by a ghost icon button with the `Search` icon and the accessible name "Search the help desk", in the top bar before the account area
  - on any page and at any width, by Ctrl+K or ⌘+K (without Alt or Shift), even while focus is in a text field; the shell calls `preventDefault` so the browser's own shortcut doesn't run. The shortcut does nothing while the nav drawer or the chat panel is open, or when the event is already `defaultPrevented` or composing. Pressing it while the palette is open closes it.
  - opening it puts focus in its search field, empty, every time.

**What it searches (Q493)**
- **AC-002-23**: The palette shall show options in up to four groups, in this order, each a `role="group"` with a visible heading:
  - **"Pages"**: the nav's own items for this reader (`navFor`, so "Moderation" and "Agent access" only for the roles that see them in the nav), each going to its page. With an empty query it lists all of them; otherwise those whose label contains the query, ignoring case.
  - **"Tickets"**: from 2 characters of query, the first 5 rows of `GET /api/tickets?tab=all&q=<query>&page=1` through `fetchTicketQueue`, in the queue's order, each showing the number, the summary (or "Ticket text deleted" when `contentDeleted`, AC-009-38) and the state's label (`stateLabel`), and going to `/tickets/<number>`; then, when there were any, "See all matching tickets", going to `/tickets?tab=all&q=<query>`.
  - **"Knowledge Base"**: from 2 characters, the first 5 articles of `GET /api/kb/articles?q=<query>` through `fetchArticles`, in the API's order (best match first, AC-001-70), each showing the number and the title, and going to `/kb/<number>`; then, when there were any, "See all matching articles", going to `/kb?q=<query>`.
  - **"Bots"**: from 2 characters, the first 5 of `filterPersonas(BOT_PERSONAS, 'all', query)`, each showing the name and the role label, and going to `/bots/<handle>`. Nothing is fetched (Q218).

  A group with no options isn't shown. The query is the `text` of `cleanQuery` (imported from `lib/kb-api.ts`, not re-implemented) applied to the field (control and format characters stripped, trimmed, cut to 100 characters); its `cut` flag is ignored, since the field shows what the visitor typed. Requests start 250 ms after the query last changed; a new query or closing the palette aborts any request still running, and a response for an older query is never shown. Each query makes at most one request per group, with the session cookie, and nothing else: no new route, no prefetch, nothing on open.

**Choosing an option (Q494)**
- **AC-002-24**: The palette shall follow the ARIA combobox pattern with a listbox popup:
  - the field is a `combobox` with `aria-expanded`, `aria-controls` naming the listbox, `aria-autocomplete="list"` and `aria-activedescendant` naming the active option; options are `role="option"` and aren't focusable, so focus stays in the field
  - the first option is active whenever the list changes; Down and Up move through every option across groups and wrap at the ends; the active option is scrolled into view and has `aria-selected="true"`
  - Enter, a click or a tap on an option goes to its path with the router, closes the palette and returns focus to whatever opened it (the trigger, the icon button, or the element focused when the shortcut was pressed, if it's still in the page; otherwise the trigger for the current width)
  - Escape, a click on the scrim, the mobile "Close search" button, or Ctrl/⌘ K closes it with the same focus return and goes nowhere
  - Tab and Shift+Tab stay inside the dialog (the field, and below 1280px the close button), as in the nav drawer
  - a `role="status"` region inside the dialog says "Searching…" while any group's request is running, then "<n> results" (or "1 result"), where <n> counts every option except "See all" (Pages included, so it matches what the list shows), or "No matches. Try fewer words." when every group is empty; it's empty while the query is under 2 characters

**How it looks (Q494)**
- **AC-002-25**: From 1280px the palette shall be a `card` panel 640 px wide, centered, 96 px from the top, over a `black/50` scrim, with the field at the top, a `border` rule under it, and the groups below in a list at most 60 vh tall that scrolls. Below 1280px it fills the viewport, with the field and a ghost "Close search" icon button (`X`) in a header the height of the top bar.
  - a group heading is `text-caption text-muted-foreground`; an option is at least 44 px tall, with the main text `text-body` and its second text (number, state, role) `text-small text-muted-foreground`; the active option has the `muted` background and a 2 px `primary` bar at its start, so the active state isn't shown by color alone
  - Pages options carry their nav icon; Tickets, Knowledge Base and Bots options carry `Ticket`, `BookOpen` and `Bot`; "See all" options carry `ArrowRight`; every icon is `aria-hidden`
  - if one group's request fails, the palette shows "Couldn't search tickets." or "Couldn't search the Knowledge Base." below the list in `text-small text-destructive`, includes it in the status message, and keeps the other groups' results; the next query tries again
  - tokens only, no animation; axe reports no violations in either theme at either width

**What it keeps (Q493)**
- **AC-002-26**: The palette shall keep nothing once it closes and put nothing outside the page:
  - its query, results and errors live in the component's state only and are dropped when it closes; it writes nothing to `localStorage`, `sessionStorage`, cookies or the URL, and has no recent searches
  - every result is React text: summaries, titles, names and the query are never rendered as markup
  - every option goes to a path on this site built from a fixed pattern (`/tickets/`, `/kb/`, `/bots/` or a nav `href`) with the number or handle passed through `encodeURIComponent`, and "See all" paths build their query with `URLSearchParams`; no path or URL from a response is ever followed

**The suite (Q495)**
- **AC-002-27** (E2E): The Playwright suite (`e2e/global-search.spec.ts`), at both viewports, shall:
  - signed out on `/`, open the palette (Control+K at desktop, the "Search the help desk" icon button at mobile), type "coffee", see "Human will not boot before coffee" under "Knowledge Base", choose it, land on `/kb/KB0000001`, and on reopening see an empty field
  - signed in as `user`, file a ticket with a unique summary, open the palette from the ticket page, type that summary's unique word, see the ticket's number under "Tickets", press Down until it's active and press Enter, and land on that ticket
  - press Escape with the palette open and see focus back on what opened it
  - run axe with the palette open, with results, in both themes

## Design

```mermaid
flowchart LR
  open["Trigger, icon button or Ctrl/⌘ K"] --> palette["SearchPalette (dialog 'Search')"]
  palette --> q["cleanQuery(field) after 250 ms"]
  q --> pages["Pages: navFor(roles), in the browser"]
  q -- "2+ chars" --> t["GET /api/tickets?tab=all&q= (unchanged)"]
  q -- "2+ chars" --> kb["GET /api/kb/articles?q= (unchanged)"]
  q -- "2+ chars" --> bots["Bots: filterPersonas, in the browser"]
  pages & t & kb & bots --> list["listbox: up to 5 per group"]
  list -- "Enter or click" --> nav["router navigate; close; focus back"]
```

- **The existing routes, not a search API.** A `/api/search` route would have to repeat both scope rules (published-only articles, AC-001-69; `scope_for`, AC-006-40) and keep them in step. Calling the two routes the pages already call means each reader can't get anything the Knowledge Base or the Ticket Queue wouldn't show them, by construction, and the API doesn't change. The cost is two requests per query instead of one, and the ticket request returns a page of 20 of which 5 are shown; both are small next to a page load.
- **`tab=all` for tickets.** The palette is for finding a ticket, not working a queue, and a resolved ticket is still one you might look for. The queue's tabs stay the queue's.
- **2 characters, 250 ms, at most 5 per group.** One character matches nearly every article and ticket. 250 ms is long enough to skip most keystrokes and short enough to feel live. Five per group keeps the list inside one screen at 390×844 with all four groups; "See all" hands off to the page that shows the rest.
- **Pages with an empty query.** An empty palette that lists the pages is the "command" half of a command palette: Ctrl/⌘ K, two letters and Enter goes anywhere, and the list is `navFor`, so it never offers a page the nav wouldn't.
- **Bots in the browser.** The personas are static (Q218), so filtering them sends nothing. The placeholder said "humans", but nothing on the site is a searchable record of a human; it now says what it searches.
- **Hand-built, not the shadcn `Command`.** §11 names shadcn's `Command`, which wraps `cmdk` and Radix Dialog, neither of which is a dependency today. The shell already hand-builds two modal dialogs with the same focus rules (the nav drawer and the chat panel), and the combobox pattern is a field, a list and three keys. A new dependency for that adds supply-chain surface for no behavior the tests don't already pin.
- **"Search the help desk", not "Search".** The hero search on Home and the `/kb` search each have a submit button named "Search", and the E2E suite finds them by that exact name (`home.spec.ts`, `kb.spec.ts`); a second "Search" button in the top bar would make those lookups ambiguous and tell a screen-reader user nothing about which search it is.
- **Focus back to the opener.** Every way out returns focus where it came from, as the chat panel and the drawer do. After a navigation the opener is the top bar's trigger, which is still there.
- **The shortcut in text fields too.** Ctrl/⌘ K isn't a typing key in any field on the site (the KB Editor's toolbar has no link shortcut), and palettes that work from inside fields are what users of the genre expect. It's a modifier shortcut, so WCAG 2.1.4 (character key shortcuts) doesn't apply.

## Security
`trust-boundary: false` for SPEC-002, and this change doesn't sit on any boundary: it adds no route, parameter, field or storage, and the API isn't touched.

| STRIDE | Threat | Mitigation | Test |
|---|---|---|---|
| Information disclosure | The palette shows a reader tickets or articles outside their view | It calls only `GET /api/tickets` (scope by `scope_for`, public-only signed out, AC-006-12, AC-006-39) and `GET /api/kb/articles` (published only, AC-001-69) with the reader's own session; it adds no request of its own (AC-002-23) | `lib/site-search.test.ts`: `AC-002-23 tickets come only from fetchTicketQueue and articles only from fetchArticles`; `SearchPalette.test.tsx`: `AC-002-23 makes one request per group per query and none on open` |
| Information disclosure | A previous query or its results show to the next person on a shared browser, or after sign-out | Query, results and errors live in component state and are dropped on close; nothing goes to storage, cookies or the URL; every open starts empty (AC-002-22, AC-002-26) | `SearchPalette.test.tsx`: `AC-002-26 keeps nothing after it closes`, `AC-002-26 writes nothing to storage or the URL` |
| Tampering | A ticket summary, article title or the query injects markup | All render as React text; the query is cleaned by `cleanQuery` before it's sent or used (AC-002-23, AC-002-26) | `SearchPalette.test.tsx`: `AC-002-26 renders summaries, titles and the query as text` |
| Spoofing | A crafted ticket number, handle or response value sends the reader off-site, or to a path they didn't choose | Paths come from fixed patterns with `encodeURIComponent` on the number or handle, and `URLSearchParams` for "See all"; nothing from a response is followed as a URL (AC-002-26) | `lib/site-search.test.ts`: `AC-002-26 every path is on this site and encodes its parts` |
| Denial of service | Typing floods the API with requests | 2-character minimum, a 250 ms debounce, the previous request aborted, one request per group per query, and the routes' own 100-character `q` limit (AC-002-23) | `SearchPalette.test.tsx`: `AC-002-23 waits 250 ms, aborts the previous request and ignores stale responses` |

Repudiation and elevation of privilege: unchanged. The "Moderation" and "Agent access" options follow the nav (`navFor`), and the API still decides those pages (AC-009-11, AC-003-57).

**Accepted:** the GET requests sit outside the edge's `POST /api/*` rate limit (Q290), as the `/kb` and `/tickets` searches already do; the debounce and abort keep one person's typing to a few requests a second.

## Test plan
- **Web** (`lib/site-search.test.ts`, `components/app/SearchPalette.test.tsx`, `components/app/AppShell.test.tsx`): the query rule, page matching by role, path building, the trigger and icon button and their names, the shortcut and when it's ignored, groups and limits, debounce, abort and stale responses, the combobox keys, focus return, the status messages, a failing group, nothing kept after close, text rendering, the two layouts, and axe in both themes at both widths.
- **E2E** (`e2e/global-search.spec.ts`): AC-002-27.
- **API:** none; the API doesn't change, and the existing AC-001-69, AC-006-12 and AC-006-39 tests keep each route's scope.

| AC | Tests |
|---|---|
| AC-002-22 | `AppShell.test.tsx`: `AC-002-22 the desktop trigger replaces the field and opens the palette`, `AC-002-22 the mobile icon button opens the palette`, `AC-002-22 Ctrl+K and Meta+K open and close it, also from a text field`, `AC-002-22 the shortcut is ignored while the drawer or chat panel is open`, `AC-002-22 the hint says ⌘ K on Apple platforms and Ctrl K elsewhere`; `SearchPalette.test.tsx`: `AC-002-22 opens with an empty, focused field` |
| AC-002-23 | `lib/site-search.test.ts`: `AC-002-23 the query uses cleanQuery's text and needs 2 characters`, `AC-002-23 pages match the nav for each role`, `AC-002-23 tickets come only from fetchTicketQueue and articles only from fetchArticles`; `SearchPalette.test.tsx`: `AC-002-23 shows pages for an empty query`, `AC-002-23 shows up to 5 per group in order with See all`, `AC-002-23 a deleted ticket shows Ticket text deleted`, `AC-002-23 bots are filtered without a request`, `AC-002-23 makes one request per group per query and none on open`, `AC-002-23 waits 250 ms, aborts the previous request and ignores stale responses` |
| AC-002-24 | `SearchPalette.test.tsx`: `AC-002-24 is a combobox with a listbox and active descendant`, `AC-002-24 Down and Up move across groups and wrap`, `AC-002-24 Enter and click go to the option and return focus`, `AC-002-24 Escape, the scrim and Close return focus and go nowhere`, `AC-002-24 Tab stays inside the dialog`, `AC-002-24 the status says searching, the count or no matches` |
| AC-002-25 | `SearchPalette.test.tsx`: `AC-002-25 is a centered panel from 1280px and full screen below`, `AC-002-25 the active option has a bar, not only a color`, `AC-002-25 a failing group shows its message and keeps the others`, `AC-002-25 has no axe violations` (both themes, both widths, with results and with an error) |
| AC-002-26 | `SearchPalette.test.tsx`: `AC-002-26 keeps nothing after it closes`, `AC-002-26 writes nothing to storage or the URL`, `AC-002-26 renders summaries, titles and the query as text`; `lib/site-search.test.ts`: `AC-002-26 every path is on this site and encodes its parts` |
| AC-002-27 | `e2e/global-search.spec.ts`: `AC-002-27 signed out, find an article from Home`, `AC-002-27 signed in, find your own ticket by keyboard`, `AC-002-27 Escape returns focus`, with axe on the open palette in both themes at both viewports |
| AC-002-9 | the existing `AC-002-9` and `AC-003-60` nav tests in `AppShell.test.tsx`, unchanged after `NAV` and `navFor` move to `nav-items.ts` |

## Delta notes
- **SPEC-002:** a new section "Global search (CHG-049)" after CHG-025's criteria, with these criteria, the design notes, the security table and the test map. The Scope's "In" adds "the top bar's global search and its Ctrl/⌘ K palette". `touches` stays `[web, api]`; `trust-boundary` stays `false`. `decisions` adds Q492 to Q496.
- **New:** `apps/web/src/components/app/nav-items.ts`, `apps/web/src/components/app/SearchPalette.tsx` and its test, `apps/web/src/lib/site-search.ts` and its test, `apps/web/e2e/global-search.spec.ts`. **Changed:** `apps/web/src/components/app/AppShell.tsx`, `apps/web/src/components/app/AppShell.test.tsx`.
- **Copy:** "Search the help desk", "Search tickets, articles and bots…", "Ctrl K", "⌘ K", "Search", "Pages", "Tickets", "Knowledge Base", "Bots", "See all matching tickets", "See all matching articles", "Searching…", "<n> results", "1 result", "No matches. Try fewer words.", "Couldn't search tickets.", "Couldn't search the Knowledge Base.", "Close search". All plain: they're controls and status, not jokes.
- **`docs/features.md`:** CHG-049 moves to Shipped with the paths checked against the code, and the "Shared pieces" line names `nav-items.ts`. **`docs/build-journal.md`:** the milestone.
- **PR #141:** no shared file. Both add a section to `docs/features.md` after CHG-048's; whichever merges second keeps both.

## What this leaves out (Q496)
A search API or one combined request; searching ticket descriptions, replies, internal notes or Activity; searching people or accounts; highlighting matched words; recent or saved searches; commands other than going to a page (such as "Ask an Agent", "Sign out" or switching the theme); search scopes or prefixes in the field (such as `#` for tickets); the queue's moderation and "Public" badges in ticket options; more than 5 per group, or paging inside the palette; a "/" shortcut; shadcn `Command` or any new dependency; changing Home's hero search, `/kb`, `/tickets` or `/bots`. Each is its own change.

## Needs Jon
Nothing to build, test or merge: this proposal and its build PR touch no gated path, so they merge themselves once their checks pass. No keys, cloud or Keycloak change.

Q492 to Q496 are logged 🟡 for you to override, in particular Q492 (global search next, over staff state actions, which waits on PR #141's files, and Notifications) and Q493 (the palette reuses the Knowledge Base and Ticket Queue routes rather than a new search API, and keeps nothing after it closes).
