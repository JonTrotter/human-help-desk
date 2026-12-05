---
id: SPEC-004
title: Home portal
status: implemented
touches: [web, api]
trust-boundary: false
decisions: [Q432, Q113, Q186, Q187, Q193, Q194, Q195, Q196, Q197, Q198, Q199, Q200, Q201, Q431, Q436, Q443, Q444, Q445, Q446]
---

# SPEC-004: Home portal

## Why
`/` was still the walking-skeleton page. Home is the front door: a hero search into the Knowledge Base, the 4 ticket types (Q113) as Action Cards, and the articles people read most. It ships in slices as its data sources arrive (Q186). This slice is the part that works signed out with data that already exists.

## Scope
- In: the hero, hero search into `/kb?q=`, 4 Action Cards, for a signed-in visitor My open tickets (CHG-012), Human status (CHG-013, reading the public `GET /api/status`), and Trending articles. Since CHG-040, each row in My open tickets shows the queue's moderation or "Public" badge. `/tickets/new` is now the Submit a Ticket form (SPEC-006).
- Out: Recent public tickets, the chat banner (each arrives with its own change, with no empty placeholders until then), chat, a "mine" filter in the Ticket Queue UI, SLA timers, and any change to the signed-out Home beyond Human status. On Home, Human status has no uptime bars, uptime percentages, incidents, polling, or "Subscribe to updates"; those stay on `/status` or wait for a later change.

## Acceptance criteria (EARS)
- **AC-004-1**: When a visitor opens `/`, the page shall show:
  - the overline "Self-service portal"
  - the H1 "How can we help your human today?" (Display size at desktop)
  - one supporting line
  - a hero search field with a visible label and a submit button
- **AC-004-2**: When the visitor submits the hero search with text, the app shall navigate to `/kb?q=<text>`, and the Knowledge Base page shall show the matching results for that query. When the visitor submits it empty, the app shall go to `/kb`.
- **AC-004-4**: The page shall show 4 Action Cards in this order: Incident, Service Request, Problem, Change (Q113). Each card shows its name, a one-line description, and an icon. The whole card is one link to `/tickets/new?type=<incident|request|problem|change>` (design-spec component map).
- **AC-004-5** (MODIFIED by CHG-009): `/tickets/new` shall show the Submit a Ticket form (SPEC-006, AC-006-7), or a plain-language sign-in prompt that returns to the page when the visitor is signed out. When `type` is exactly one of the 4 known slugs, that type's card shall be pre-selected.
- **AC-004-6**: The page shall show "Trending articles": the 5 most-viewed published articles, each with its number in the Mono style, its title and its category, linking to the article. It shall have loading, empty and error states (§7). The error state's Retry refetches only this panel.
- **AC-004-7**: The walking-skeleton API health line shall be removed from Home.
- **AC-004-8** (E2E): The Playwright suite shall cover the hero search through to KB results, one Action Card through to `/tickets/new` (the sign-in prompt, since the suite is signed out there), and a trending article through to its page. axe runs on `/` and `/tickets/new` in both themes at both viewports.
- **AC-004-9** (MODIFIED by CHG-009): If `type` is missing, unknown, differently cased, or repeated, `/tickets/new` shall pre-select no type. The page shall never display the raw `type` value.
- **AC-004-10** (CHG-012): While the visitor is signed in, Home shall show a "My open tickets" section after "What do you need?" and before "Trending articles". It contains:
  - the open count from `GET /api/tickets?tab=open&mine=true&page=1`, as a caption in tabular figures ("3 open")
  - the 5 newest open tickets from that response
  - a "Go to Ticket Queue" link to `/tickets?show=mine`, so the queue opens on the same tickets the section lists (CHG-037, Q432)
- **AC-004-11** (CHG-012): Each ticket in the section shall show its number in the Mono style, a priority chip (`P1`–`P4` in text, never color alone), its summary as a link to `/tickets/:number`, its state label (style guide §6) and its created time (`2026-12-01 09:14 UTC`). The order is newest first.
- **AC-004-12** (CHG-012): The section shall have its own states (§7):
  - **Loading:** 3 skeleton rows, with no shimmer under `prefers-reduced-motion`.
  - **Empty:** "No open tickets. Your humans are behaving. This is unusual." with a "Submit a Ticket" button linking to `/tickets/new` (style guide §8).
  - **Error:** "We couldn't load your open tickets." and "Check your connection and try again.", with a Retry button that refetches only this section.
- **AC-004-13** (CHG-012): While sign-in status is loading, or the visitor is signed out, Home shall render no "My open tickets" section, heading or placeholder. The rest of Home is unchanged. If the list returns `401` (the session ended), the section disappears and shows no error.
- **AC-004-14** (E2E, CHG-012): The Playwright suite shall:
  - sign in as `user`, file a ticket, open `/`, see it under "My open tickets", and follow its link to the ticket's page
  - sign in as `employee`, file a ticket, open `/`, and see that ticket but not the `user` account's ticket
  - open `/` signed out and see no "My open tickets" section
  - run axe on `/` signed in in both themes at both viewports

- **AC-004-15**: When a visitor opens `/`, signed in or signed out, Home shall show a "Human status" section after "My open tickets" (when that section shows) and before "Trending articles". It contains:
  - the overall state from `GET /api/status`, as a banner with a status dot and the same text the Status page uses ("All systems operational", "Some systems degraded" or "Major outage in progress")
  - a caption under the banner, "Last checked 2026-12-01 11:59 UTC", with the most recent `lastCheckedAt` across services
  - up to 5 service rows (AC-004-16)
  - a "Go to System Status" link to `/status`
- **AC-004-16**: Each service row shall show a status dot, the service's display name, and its state label ("Operational", "Degraded" or "Outage"). The dot is decorative, so the state is always in text, never color alone (design-spec §8). The rows are ordered worst state first (outage, then degraded, then operational), and in config order within a state. When there are more than 5 services, only the first 5 in that order show, so a failing service is never the one left off.
- **AC-004-17**: The section shall have its own states (§7):
  - **Loading:** a skeleton banner and 4 skeleton rows, with no shimmer under `prefers-reduced-motion`.
  - **Empty:** if no service has been checked yet (every `lastCheckedAt` is `null`), the section shows "No checks have run yet." and "The checker probes every service once a minute. Check back shortly.", with the "Go to System Status" link. It shows no banner and no rows, so it never claims "All systems operational" before any check has run.
  - **Error:** if the request fails, including `503` (AC-005-6), the section shows "We couldn't load the system status." and "Check your connection and try again.", with a Retry button that refetches only this section. The rest of Home is unchanged.
- **AC-004-18**: Service names and the overall text shall render as React text only, never as HTML. Home shall request `GET /api/status` once per page load, with no polling.
- **AC-004-19** (E2E): The Playwright suite shall:
  - open `/` signed out against the running stack, see "Human status" with the name of every configured service (there are 4, so all of them show), and follow "Go to System Status" to `/status`
  - open `/` signed in as `user` and see "Human status" after "My open tickets" (once CHG-012 has merged; until then, just see it before "Trending articles")
  - run axe on `/` with the section loaded, in both themes at both viewports
- **AC-004-20**: While the viewport is at least 1280px wide and "My open tickets" shows, Home shall lay out "My open tickets" and "Human status" as one row of two columns:
  - "My open tickets" in the main column, on the left, taking the remaining width
  - "Human status" in a right column `--layout-rail-width` wide (352px)
  - a 20px gap between the columns, and both sections aligned to the top of the row, each at its own height
  - "Trending articles" full width below the row
- **AC-004-21**: While the viewport is narrower than 1280px, Home shall stack the sections in one column, each full width, in the mobile order Penpot shows: "My open tickets" (when it shows), "Human status", then "Trending articles".
- **AC-004-22**: While "My open tickets" doesn't show (sign-in status is loading, the visitor is signed out, or a `401` has hidden it, AC-004-13), "Human status" shall span the full content width at every viewport. Home shall render no empty column, placeholder or gap where "My open tickets" would be.
- **AC-004-23**: At every width, the DOM order of the sections shall be the visual order ("My open tickets", "Human status", "Trending articles"), so reading order and focus order match the layout. The layout shall not move a section out of DOM order with CSS (`order`, `row-reverse`, or grid row or column placement). `/` shall have no horizontal scroll at 390px or 1440px, signed in or signed out.
- **AC-004-24** (E2E): The Playwright suite shall, in both the mobile (390) and desktop (1440) projects:
  - sign in as `user`, file a ticket, open `/`, and check the layout against the running stack. At 1440: "Human status" starts at or right of the right edge of "My open tickets", their tops are within 1px, "Human status" is 352px wide (±1), and "Trending articles" starts below both. At 390: "Human status" starts below "My open tickets", with the same left edge and width.
  - open `/` signed out, and check that "Human status" is as wide as "Trending articles" (±1px) and that no "My open tickets" section shows
  - check that the page's `scrollWidth` is no wider than the viewport, signed in and signed out
  - run axe on `/` with both sections loaded, signed in and signed out, in both themes: 2 states × 2 themes × 2 viewports, 8 runs

AC-004-3 was retired before release. Its behavior (the KB search driven by the URL) is AC-001-9's extension in SPEC-001.

## Design
- **Layout and components:** design-spec §5 (Home Portal row) and the A · Clarity Home screens in Penpot. The Action Card is a card whose whole surface is one link, with the global visible focus ring. Tokens only.
- **Copy:** content style guide. Ticket type names are exact and capitalized. Section headings are sentence case ("What do you need?", "Trending articles").
- **Copy (CHG-012):** "My open tickets" is sentence case. The empty state is the style guide's example (§8). The error state is the fact, then what to do. "Go to Ticket Queue" and "Submit a Ticket" are Title Case, verb first.
- **Data (CHG-012):** My open tickets is the first 5 of `GET /api/tickets?tab=open&mine=true&page=1` (SPEC-006, AC-006-19), and the count is `counts.open`. `mine=true` applies to every role, so staff see the tickets they filed, not the whole queue (Q194). The trust boundary and its threat model sit in SPEC-006, so this spec stays `trust-boundary: false`.
- **Layout (CHG-014):** at the desktop breakpoint, 1280px (Tailwind `xl`, Q199), "My open tickets" and "Human status" share a row: a `minmax(0,1fr)` main column and the `--layout-rail-width` (352px) rail, a `space-5` (20px) gap, top-aligned (Q200), as in the Penpot `A · Home Portal` board. Below 1280px, the sections stack, as in `M · Home Portal`; tablet keeps one column, like the other rail pages. When "My open tickets" doesn't show, "Human status" takes the full width (Q201), with no placeholder (Q186). Signed in, Human status first renders full width while `useMe()` resolves, then moves into the rail once: reserving the column would need a placeholder.
- **Data:** Trending is the first 5 of `GET /api/kb/articles`, which is ordered by views. Category names come from `GET /api/kb/categories`. Both are fetched inside the panel, so its Retry refetches only them. No new endpoint.

**Implementation (CHG-007):** `apps/web/src/pages/HomePage.tsx` (hero, `HeroSearch`, `ActionCard`, `TrendingArticles` with its own loading, empty and error states), `apps/web/src/lib/ticket-types.ts` (the 4 types, their slugs, descriptions and lucide icons, and `ticketTypeFor`, which matches exact lower-case slugs only), `apps/web/src/pages/NewTicketPage.tsx` (the "not open yet" state; "You picked" only when `getAll('type')` has exactly one known value, and the raw value is never rendered), and the `/tickets/new` route in `App.tsx`. Tests: `HomePage.test.tsx`, `NewTicketPage.test.tsx`, `e2e/home.spec.ts`, and 8 more axe tests in `e2e/a11y.spec.ts`.

**Implementation (CHG-012):** `HomePage.tsx` gains `MyOpenTickets`, rendered only when `useMe()` returns an account, with its own loading (3 skeleton rows, `motion-reduce:animate-none`), empty and error states and Retry. It reuses `PRIORITY_BADGE`, `stateLabel` and `isoDateTime`. A `SignedOutError` hides the section. `fetchTicketQueue` in `src/lib/tickets-api.ts` gains an optional `mine` flag. Tests: `HomePage.test.tsx` (AC-004-10 to AC-004-13), `e2e/home-my-tickets.spec.ts` (AC-004-14).
**Implementation (CHG-013):** `apps/web/src/pages/home/HumanStatus.tsx` (the section, which fetches `GET /api/status` itself with an abort on unmount, so Retry reloads only it; rows sorted worst first with a stable sort and capped at 5; the caption uses `isoDateTime`), and `apps/web/src/lib/status-display.tsx` (`STATE_LABEL`, `BANNER`, `DOT`, `SURFACE` and `StateLabel`, moved out of `StatusPage.tsx` and shared by both pages). `HomePage.tsx` renders `<HumanStatus />` directly before `<TrendingArticles />`. Tests: `src/pages/home/HumanStatus.test.tsx` (AC-004-15 to AC-004-18), `e2e/home.spec.ts` and `e2e/a11y.spec.ts` (AC-004-19).

**Implementation (CHG-014):** `HomePage.tsx` wraps `{me && <MyOpenTickets />}` and `<HumanStatus />` in one row container (`data-testid="home-row"`): `mt-10 grid grid-cols-1 gap-10`, which becomes `xl:grid-cols-[minmax(0,1fr)_var(--layout-rail-width)] xl:gap-5 xl:items-start`. Both sections dropped their own `mt-10`, so mobile spacing is unchanged. `HumanStatus` carries `xl:only:col-span-full`, so it spans the row whenever it's the only child, including after a `401` makes `MyOpenTickets` return `null`, with no state passed between sections. Nothing reorders with CSS. Tests: `HomePage.test.tsx` (AC-004-20 to AC-004-23: classes, DOM order, the lone-child cases and axe signed in and out), `e2e/home-row.spec.ts` (AC-004-24: geometry, scroll width and 8 axe runs).

## Delta
- CHG-007 (archived in `changes/archive/CHG-007-home-portal/`): added AC-004-1, AC-004-2 and AC-004-4 to AC-004-9.
- CHG-009 (archived in `changes/archive/CHG-009-submit-ticket/`): MODIFIED AC-004-5 and AC-004-9. `/tickets/new` shows the form, or the sign-in prompt when signed out; the type pre-selection keeps the strict-slug rule. Tests: `NewTicketPage.test.tsx` (AC-004-5, AC-004-9), `HomePage.test.tsx` (AC-004-4), `e2e/home.spec.ts` and `e2e/a11y.spec.ts` (AC-004-8).
- CHG-012 (archived in `changes/archive/CHG-012-home-my-tickets/`): added AC-004-10 to AC-004-14 (My open tickets). Tests: `HomePage.test.tsx` (AC-004-10 to AC-004-13, including axe signed in), `e2e/home-my-tickets.spec.ts` (AC-004-14: user, employee, signed out, and axe signed in, 2 themes × 2 viewports).
- CHG-013 (archived in `changes/archive/CHG-013-home-human-status/`): added AC-004-15 to AC-004-19, the Human status section. No API change.
- CHG-014 (archived in `changes/archive/CHG-014-home-desktop-row/`): added AC-004-20 to AC-004-24, the desktop row for My open tickets and Human status. Layout only: no copy, data or API change. Dropped "two-column desktop row" from the Out list.


## Public tickets (CHG-022)

Folded in from `changes/archive/CHG-022-public-tickets/proposal.md`. Where a modified criterion below conflicts with its earlier text, this section wins.

### Delta (ADDED: SPEC-004 Home)
- **AC-004-25**: While the visitor is signed out (`useMe()` returns `null`), Home shall show a "Recent public tickets" section (H2) in the slot "My open tickets" takes when signed in: after "What do you need?" and before "Human status". It contains the 5 newest public tickets from `GET /api/tickets?tab=all&page=1` (signed out, the API returns only public tickets, AC-006-39), newest first, and a "Go to Ticket Queue" link to `/tickets`. It shows no count.
- **AC-004-26**: Each ticket in the section shall show what AC-004-11 shows: the number in Mono, a priority chip (`P1`–`P4` in text), the summary as a link to `/tickets/:number`, the state label (style guide §6) and the created time (`2026-12-01 09:14 UTC`). It shows no author.
- **AC-004-27**: The section shall have its own states (§7):
  - **Loading:** 3 skeleton rows, with no shimmer under `prefers-reduced-motion`
  - **Empty:** "No public tickets yet. The humans are keeping a low profile." with a "Submit a Ticket" button to `/tickets/new`
  - **Error:** "We couldn't load recent public tickets." and "Check your connection and try again.", with a Retry button that refetches only this section

  While sign-in status is loading, or the visitor is signed in, Home renders no "Recent public tickets" section, heading or placeholder.
- **AC-004-28** (E2E): The Playwright suite shall open `/` signed out, see "Recent public tickets" before "Human status", see at most 5 ticket links each to `/tickets/` plus a ticket number, and follow "Go to Ticket Queue" to `/tickets`. In `e2e/public-tickets.spec.ts`, right after the Make Public step of AC-006-47, it opens `/` signed out and sees that ticket's number in the section (other specs may push it out later, so it checks only there). axe runs on signed-out `/` with the section loaded, in both themes at both viewports (also in `e2e/a11y.spec.ts`).

### Delta (MODIFIED: SPEC-004 Home)
- **AC-004-20** (modified): "My open tickets" becomes "the tickets section": "My open tickets" when signed in, "Recent public tickets" when signed out. The row layout is unchanged.
- **AC-004-21** (modified): the mobile order is the tickets section (when it shows), "Human status", then "Trending articles".
- **AC-004-22** (modified): "Human status" spans the full width only while no tickets section shows: sign-in status is loading, or a `401` has hidden "My open tickets" (AC-004-13). Signed out, "Recent public tickets" always renders (its loading, empty or error state included), so the two-column row holds.
- **AC-004-23** (modified): the DOM order is the tickets section, "Human status", "Trending articles". The no-horizontal-scroll check covers signed-out Home with "Recent public tickets".

## Modified by CHG-037 (the queue's Show menu)

- **AC-004-10** (modified): the "Go to Ticket Queue" link goes to `/tickets?show=mine`, so it opens on the same tickets the section lists (open, the account's own). The link's text is unchanged (Q432). Tests: `HomePage.test.tsx` (`AC-004-10 Go to Ticket Queue opens My tickets`, and the updated `href` in the AC-004-10 section test), `e2e/home-my-tickets.spec.ts` (the updated `href`, then follows it and sees "My tickets" selected). Archived in `changes/archive/CHG-037-queue-show-filter/`.

## Badges in My open tickets (CHG-040)

Folded in from `changes/archive/CHG-040-home-ticket-badges/proposal.md`. Where a modified criterion below conflicts with its earlier text, this section wins. The badge component (`pages/ticket/TicketBadge.tsx`) is shared with the Ticket Queue (AC-006-90, AC-006-95), so the two pages use one rule.

### Delta (ADDED: SPEC-004 Home)
- **AC-004-29**: While the visitor is signed in, each row in "My open tickets" shall show at most one badge right after its state label, by the queue's rule (AC-006-90, AC-006-95): if the item's `moderation` is `pending`, `held` or `rejected`, a neutral moderation badge with `MODERATION_LABEL`'s words ("Checking", "Pending review", "Not approved", AC-009-18); otherwise, if `isPublic` is `true`, the "Public" badge; otherwise no badge. A row never shows both. An item without `moderation`, or with a value that isn't one of the four, is treated as `published`. The badges are the queue's own component, with the queue's text and styles (a word in a pill, never color alone), so Home and the queue can't disagree. Home reads both fields from the response it already fetches (`GET /api/tickets?tab=open&mine=true&page=1`): no new request, parameter or field.
- **AC-004-30**: Home shall show no badge in "Recent public tickets" (every row there is public and published, so a badge on every row says nothing), while sign-in status is loading, or anywhere when signed out. At 390px a row's badge sits on the state label's line and wraps with it, and `/` still has no horizontal scroll (AC-004-23).
- **AC-004-31** (E2E): The Playwright suite (`e2e/home-my-tickets.spec.ts`), at both viewports, shall:
  - with a fresh account created for the test (`createFreshAccount`, choosing User at first sign-in), so no other spec's tickets can push its rows out of the 5, file a ticket whose description has `spicy-hold` and one whose description has `spicy-reject`; on `/`, after reloading until the worker has decided both, "My open tickets" shows "Pending review" on the held ticket's row and "Not approved" on the rejected one's, each row found by its summary, never by its position, and neither row shows "Public"
  - run axe on `/` with both badges showing, in both themes
  - as `moderator`, approve the held ticket in `/moderation`; then, as the fresh account, `/` shows "Public" on that row and no "Pending review"
  - signed out, `/` shows none of "Checking", "Pending review", "Not approved" or "Public" in "Recent public tickets"

### Delta (MODIFIED: SPEC-004 Home)
- **AC-004-11** (modified): after the state label, a row in "My open tickets" also shows its badge (AC-004-29).

### Tests
| AC | Tests |
|---|---|
| AC-004-29 | `pages/ticket/TicketBadge.test.tsx` (`AC-004-29 AC-006-95 …`: each label, Public only, unknown or missing moderation, badge off); `pages/HomePage.test.tsx` (`AC-004-29 AC-004-11 My open tickets shows each row's badge after its state label`, `AC-004-29 Home asks for the same page and nothing more`, `AC-004-29 has no axe violations with badges, in both themes (desktop true/false)`); `pages/TicketQueuePage.test.tsx` (AC-006-90, AC-006-95, unchanged) |
| AC-004-30 | `pages/home/RecentPublicTickets.test.tsx` (`AC-004-30 Recent public tickets shows no badge`); `pages/HomePage.test.tsx` (`AC-004-30 no badge while sign-in status is loading`, `AC-004-30 the badge sits with the state label at 390px`) |
| AC-004-31 | `e2e/home-my-tickets.spec.ts` (`AC-004-31 moderation and Public badges in My open tickets`, with axe in both themes; `AC-004-31 signed out, Recent public tickets shows no badge`) |
| AC-004-11 | `pages/HomePage.test.tsx` (the existing `AC-004-11` row test, and `AC-004-29 AC-004-11 …` for the badge's place) |
