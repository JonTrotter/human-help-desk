# CHG-010: Ticket Queue (my tickets, and the staff queue)

- Spec: SPEC-006 (Tickets), `trust-boundary: true`
- Status: implemented
- Depends on: CHG-009 (Submit a Ticket, issue #62). Don't open the build issue until it has merged.
- Decisions: Q112 (Ticket Queue in the main nav), Q188 (new tickets are held until moderation exists), Q191 (until moderation exists, the queue shows a User their own tickets, and staff every ticket)

## Why
After filing a ticket, a bot needs to find it again, and staff need to see what has come in. The public queue (Q23) waits for moderation (Q90, Q188). Until then, the Ticket Queue shows signed-in Users their own tickets and shows Employees, Moderators and Admins every ticket. The layout, tabs and pagination are the final design, so the public view slots in later without a redesign.

## Delta (ADDED to SPEC-006)

**API**
- **AC-006-12**: When a signed-in visitor requests `GET /api/tickets`, the API shall return a page of tickets, newest first, each with `number`, `type`, `summary`, `priority`, `state`, `createdAt`, and the affected human's display string.
  - A User (with no staff role) sees only tickets they authored.
  - An Employee, Moderator or Admin sees all tickets.
  - Signed out, the API returns `401`.
  - Every response, list or error, carries `Cache-Control: no-store` and `Vary: Cookie`, so a shared cache or the back button can't show one account's list to another.
- **AC-006-13**: The list shall accept `tab` (`open` = every state except `resolved`, `resolved_disputed` and `rejected`; `resolved` = those three; `all`), `q` (a case-insensitive substring of the number or summary, trimmed, 1–100 Unicode scalars), and `page` (a positive integer, 20 per page). It shall return `total` and per-tab counts for the visitor's own scope. Invalid values return `400` with the JSON error body.
  - `tab` defaults to `open`, on the API and on the page.
  - A `page` past the last page returns `200` with an empty list and the real `total`. It's never `400`.
  - In `q`, the characters `%`, `_` and `\` are escaped and matched literally, with `ILIKE … ESCAPE '\'`.
- **AC-006-14**: Every value shall be a bound parameter, and the scope filter (author or all) shall be applied in SQL, not after fetching. A User can never learn the existence, count or content of another account's tickets through filters, counts or page numbers.

**Page (`/tickets`)**
- **AC-006-15**: The page shall show the H1 "Ticket Queue", tabs with counts (Open, Resolved, All), a labelled filter input, and the list:
  - Desktop (1024px and wider) uses a table: a Table Header plus Ticket Rows with the number in mono, a priority chip (`P1`–`P4` in text, never color alone), type, summary, state label and created time.
  - Below 1024px, it uses Ticket Cards with the same data in the same order (design-spec §3).
  - Each item links to `/tickets/:number`.
- **AC-006-16**: Pagination shall use numbered pages on desktop and "Load more" on mobile (design-spec §5). The tab, `q` and page live in the URL, so a link restores the view.
  - **Desktop:** `?page=N` shows only page N.
  - **Mobile:** "Load more" appends the next page and sets `page=N`. Opening `?page=N` on mobile loads pages 1 to N in order.
- **AC-006-17**: The page shall have loading, empty ("No tickets yet", with a link to Submit a Ticket) and error states with Retry (§7). Signed out, it shows a plain-language sign-in prompt that returns here afterwards.
- **AC-006-18** (E2E): The Playwright suite shall:
  - sign in as `user` and file 2 tickets
  - see both on `/tickets` and filter to one
  - sign in as `employee` (the seeded staff account) and see tickets from other accounts
  - run axe on `/tickets` (signed in, and signed-out prompt) in both themes at both viewports

## Design
- **Layout and components:** design-spec §5 (Ticket Queue row), §3 (cards below 1024px), and the A · Clarity Ticket Queue screens. Tokens only.
- **Data:** reuse CHG-009's `ticket` table and `(author, created_at)` index. Add a `(created_at)` index for the staff view. Count per tab with one grouped query.
- **Auth:** CHG-006's `CurrentUser` extractor, with deny by default. The scope decision lives in one function, with tests for each role.
- **Out of scope:** the public queue and visibility (they come with moderation), sorting other than newest first, filter and sort menus beyond the tabs and `q`, bulk actions, and SLA columns.

## Delta notes
- SPEC-006 gains AC-006-12 to AC-006-18. Home's "My open tickets" panel (Q186) becomes possible after this change. It's a separate small change.
