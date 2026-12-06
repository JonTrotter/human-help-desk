# CHG-046: A sort menu on the Ticket Queue

- Spec: SPEC-006 (Tickets), `touches: [api, web]`, `trust-boundary: true` (set since CHG-010; this change sits on it because it adds a parameter to the queue's read, `GET /api/tickets`, which decides who sees which tickets, and the new value chooses SQL). Adds AC-006-105 to AC-006-108. Modifies AC-006-12, AC-006-13, AC-006-15, AC-006-16 and AC-006-85.
- Status: implemented. Touches no gated path (no `infra/`, no `.github/`, no IAM or secrets config, no Keycloak realm, no `compose.yaml` change), so the proposal and the build PR merge themselves once their checks pass. No migration, no new route and no new field in any response.
- Depends on: CHG-010 (the Ticket Queue and `GET /api/tickets`), CHG-022 (the signed-out public queue), CHG-037 (the Show menu and the filter row it sits in) and CHG-038 (the moderation badges in the same rows), all merged. **Independent of CHG-030** (PR #72, open), **CHG-031** (specced, waits on #72), **CHG-034** (PR #78, open: it edits AC-011-5, which this change doesn't touch), PR #63, PR #116 and the infra issues: it needs no cloud, no Keycloak change and no LLM call. No open PR edits `apps/api/src/tickets.rs`, `apps/web/src/pages/TicketQueuePage.tsx` or `apps/web/src/lib/tickets-api.ts`.
- Decisions: Q116 (parody the genre), Q191 and Q229 (who the queue shows what), Q430 and Q431 (the Show menu, built to leave room for a sort menu), Q433 and Q437 (a sort menu left for later), Q290 (the edge rate limit covers `POST` only), and Q475 to Q479 (this change).

## Why
The design spec's Ticket Queue (§5) has "Tabs with counts, filter input, filter and sort menus". CHG-010 built the tabs and the filter input, CHG-037 built the filter ("Show") menu as a native `select` that "leaves room for the sort menu" (SPEC-006, CHG-037's design notes), and the sort menu is the one piece of the approved queue design still missing. Today every list is newest first, and SPEC-006's Scope lists "sorting other than newest first, sort menus" as out.

- **It's how help desks are worked.** An Agent works a queue by priority or oldest first (first in, first out); newest first is how a requester checks on what they just filed. Every help desk the site parodies (Q116) puts that choice above the list, and ours can't make it.
- **It's useful to every reader.** Self-serve Agents (Q371) and Moderators see every ticket; Users see their own; signed out, the public queue lists every public ticket (CHG-022). With the 12 demo tickets and every ticket bots file after them, "Highest priority" brings the P1 outages to the first page, and "Oldest first" shows what's waited longest.
- **It's small and contained.** It orders by two columns every row already shows (priority and created time), adds one parameter that never changes which tickets are listed, and needs no migration, index, route or Privacy Policy change.

It's chosen over the other candidates (Q475). An Admin page for Agent grants (Q379) closes a small gap: Agent is self-serve (Q371), suspending an account already works in Keycloak, and it needs its own design and a new staff route on the trust boundary. The CHG-044 leftovers (Q469) are no longer blocked by the #125 fix (merged as #127), but editing or deleting a note contradicts SPEC-006's repudiation mitigation for replies ("there's no edit or delete"), and notes share replies' moderation and appeal paths, so changing them needs its own design; marking a note on the appeal card and a notes-only filter matter only once there are many notes. The CHG-045 leftovers (Q474) are refinements of a change that shipped hours ago, and "This fixed it" on Suggested fixes has no article whose count it could add to. Earlier rounds turned the sort menu down because its files were being edited (Q438, Q447) or because no one had asked; with no open PR on those files and the rest of the queue design built, it's the cleanest remaining piece of an approved design. The "Generated" badge, the app-side `acr`/`amr` check and the infra follow-ups (#73, #75, #79, #85) wait on other work.

## What changes and what doesn't
- **Changed:** `apps/api/src/tickets.rs` (`ListQuery.sort`, `parse_list_query`, a `Sort` enum with a fixed `ORDER BY` per value, the rows query), its tests; `apps/web/src/lib/tickets-api.ts` (`QUEUE_SORTS`, `QueueSort`, `sort` in `fetchTicketQueue`), `apps/web/src/pages/TicketQueuePage.tsx` (the "Sort" menu, `sort` in the URL and in every queue link), their tests; `apps/web/e2e/ticket-queue.spec.ts`.
- **Unchanged:** who sees which tickets (`scope_for`, AC-006-12's scopes, AC-006-14, AC-006-19, AC-006-85 to AC-006-88); the tabs, `q`, `mine`, `visibility` and their counts; each row's fields and badges (AC-006-87, AC-006-93); Home's "My open tickets" and "Recent public tickets", which send no `sort` and stay newest first; Ticket Detail; the database; the Privacy Policy (nothing new is stored or sent).

## Delta (ADDED: SPEC-006 Tickets)

**The API (Q476)**
- **AC-006-105**: `GET /api/tickets` shall accept `sort`, one of:
  - `newest` (the default, and what no `sort` means): `ORDER BY created_at DESC, number DESC`, as today
  - `oldest`: `ORDER BY created_at ASC, number ASC`
  - `priority`: `ORDER BY priority ASC, created_at DESC, number DESC` (`P1` first, since `priority` is one of `P1` to `P4` by its `CHECK`; newest first within a priority)

  The `ORDER BY` clause shall come from a `match` on a Rust `Sort` enum that returns one of those three string constants; the request's text never reaches the SQL, and `sort` is not a bind parameter. Any other value is `400` with "Sort by newest, oldest or priority, or leave it out."; a repeated `sort` is `400` with "Send each of tab, q, page, mine, visibility and sort at most once.", which also becomes the message for every other repeated parameter. Signed out, `sort` is accepted and applied like any other parameter, and the check order is unchanged.
- **AC-006-106**: `sort` shall only order the list. For every scope and every combination of `tab`, `q`, `mine`, `visibility` and `page`, the tickets listed across all pages, `total` and every tab count shall be the same as without `sort` (the counts query has no `ORDER BY` and ignores it), and each page holds the same number of rows. Each order ends with `number`, which is unique, so the order is total: with no writes between requests, walking the pages lists every ticket exactly once.

**The page (Q477)**
- **AC-006-107**: `/tickets` shall show a "Sort" menu, a native `select` with the visible label "Sort", signed in and signed out, in the filter row after the Show menu (first in the row when the Show menu isn't rendered) and before the filter input on desktop, and on its own line above the filter on mobile, with these options in this order:
  - "Newest first": no `sort` in the URL; sends no `sort`
  - "Oldest first": `sort=oldest`; sends `sort=oldest`
  - "Highest priority": `sort=priority`; sends `sort=priority`

  Choosing an option shall update the URL at once (keeping `tab`, `q` and `show`, resetting `page` to 1, as a new history entry) and load the list, with focus staying on the menu. Tab links, pagination, "Load more", the filter and the Show menu keep `sort`. Any other `sort` value is treated as "Newest first", never sent and never displayed. On mobile, "Load more" appends the next page in the same order, and opening `?page=N` loads pages 1 to N in that order. The empty state and its lines (AC-006-17, AC-006-91) don't change: a sort never empties a list.

**The suite (Q478)**
- **AC-006-108** (E2E): The Playwright suite (`e2e/ticket-queue.spec.ts`), at both viewports, shall:
  - signed out, on `/tickets?tab=all`, see the "Sort" menu showing "Newest first"; choose "Highest priority": the URL has `sort=priority`, the queue request carries `sort=priority`, and the priority chips on the page never go from a higher number to a lower one (`P1` before `P4`), with the demo ticket "Human will not boot before coffee, again" (a P1) listed
  - choose "Oldest first": the URL has `sort=oldest` and the rows' created times never decrease; reload and see the same order and "Oldest first" in the menu
  - as `user`, on `/tickets?tab=all&show=public&sort=priority`, see both menus keep their values, choose "My tickets" and see `sort=priority` kept in the URL
  - open `/tickets?sort=bogus` and see "Newest first", with no `sort` in the queue request
  - run axe on signed-out and signed-in `/tickets?tab=all&sort=priority` (the menu shown) in both themes

## Delta (MODIFIED: SPEC-006 Tickets)
- **AC-006-12** (modified): the page of tickets comes in the order `sort` asks for (AC-006-105), newest first by default.
- **AC-006-13** (modified): the list also accepts `sort` (AC-006-105), and the repeated-parameter message names it.
- **AC-006-85** (modified): the repeated-parameter message is AC-006-105's, naming `sort`.
- **AC-006-15** (modified): the page also shows the Sort menu (AC-006-107), signed in and signed out.
- **AC-006-16** (modified): `sort` also lives in the URL, so a link restores the view.

## Design

```mermaid
flowchart LR
  url["/tickets?tab&q&show&sort&page"] --> page[TicketQueuePage]
  page -- "sort=oldest|priority (newest: none)" --> api["GET /api/tickets"]
  api --> parse["parse_list_query: Sort enum or 400"]
  parse --> scope["scope_for(user, mine)"]
  scope --> where["WHERE scope AND q AND visibility (bound)"]
  where --> order["ORDER BY Sort::order_by() (fixed constant)"]
  order --> rows["rows; total and counts unchanged"]
  rows --> page
```

- **A menu, not clickable column headers.** The design spec names a sort menu, and mobile shows Ticket Cards with no header to click. One native `select` works the same at 360 px and on desktop, is keyboard and screen-reader operable without custom code, and matches the Show menu beside it. It applies on change for the same reason the Show menu does: it only reorders the list on the same page with focus unchanged, which isn't a change of context (WCAG 3.2.2).
- **Three orders, on columns every row shows.** Newest, oldest and priority are the orders a help desk is worked in, and each uses a column already in every row (`priority`, `createdAt`), so a sort can't reveal anything the rows don't. Sorting by state, type or summary was left out (Q479): the tabs split by state, and alphabetical summaries aren't how anyone works a queue.
- **A fixed `ORDER BY`, not a bound value.** SQL can't bind a column name or direction, so the clause is chosen by `match` on a parsed enum from three constants; the request's text is used only to pick the enum and is otherwise discarded. A unit test pins each constant, and a database test checks that a hostile `sort` is `400` before any query.
- **`number` breaks every tie.** Tickets can share a `created_at` (the demo seed sets times by age), and many tickets share a priority; ending each order with the unique `number` keeps pages stable, so desktop pages and mobile "Load more" never repeat or skip a ticket.
- **No index.** Newest and oldest read `ticket_created_idx`, `ticket_public_created_idx` or `ticket_author_created_idx` forwards or backwards. Priority sorts the scope's rows in memory before `LIMIT`, which at the expected few thousand tickets is a small sort; a `(priority, created_at)` index is left for when the queue grows (Q479), as CHG-043 left its `GIN` index.
- **Signed out too.** The public queue lists every public ticket, and ordering public rows by public columns is safe, so unlike the Show menu (which has nothing to choose signed out) the Sort menu is always shown.
- **Not remembered.** The choice lives in the URL only, like the tab, `q` and Show; nothing is stored on the device or the account, so the Privacy Policy doesn't change.

## Security
`trust-boundary: true`. One parameter is added to an existing read; no field, route or storage is added.

| STRIDE | Threat | Mitigation | Test |
|---|---|---|---|
| Tampering | SQL injection through `sort` (it chooses an `ORDER BY`, which can't be a bind parameter) | `parse_list_query` maps `sort` to a `Sort` enum or returns `400`; `Sort::order_by` returns one of three string constants; the request's text never reaches `format!` or the query (AC-006-105) | `tickets/tests/mod.rs`: `ac_006_105_sort_accepts_only_newest_oldest_or_priority_once`, `ac_006_105_order_by_is_a_fixed_clause_per_sort`; `tickets/tests/public.rs`: `ac_006_105_sql_in_sort_is_400_before_any_query` |
| Information disclosure | A sort reveals tickets, or facts about tickets, outside the reader's scope, or held content an Agent can't read (Q229) | The order is applied after the same `WHERE` (scope, `q`, `visibility`, tab), the counts query ignores it, and it orders only by `priority`, `created_at` and `number`, which every listed row already shows (AC-006-106) | `tickets/tests/public.rs`: `ac_006_106_sort_never_changes_rows_total_or_counts` (every `Scope`, every sort, with and without `mine`, `visibility` and `q`) |
| Tampering | The URL's `sort` puts an unexpected value into the request or the page | The page sends `sort` only for a value in `QUEUE_SORTS`; any other value is "Newest first", never sent and never displayed (AC-006-107) | `TicketQueuePage.test.tsx`: `AC-006-107 an unknown sort is Newest first and isn't sent` |
| Denial of service | **Accepted risk.** Repeated `sort=priority` requests on a staff scope make Postgres sort the whole scope before `LIMIT` | Each response is still 20 rows; at the expected few thousand tickets the sort is small; a `(priority, created_at)` index is the upgrade (Q479). The queue read was never rate limited at the edge (Q290 limits `POST`), and this adds no new kind of request | `tickets/tests/public.rs`: `ac_006_105_each_sort_orders_rows_with_number_breaking_ties` (the query and its page size) |

Spoofing, repudiation and elevation of privilege: unchanged. The session check, `401` signed out for `mine=true`, `scope_for`, `Cache-Control: no-store` and `Vary: Cookie` are untouched, and `sort` is checked after the session as every other parameter is.

## Test plan
- **API** (`apps/api/src/tickets/tests/mod.rs`, `tickets/tests/public.rs`): parsing and its messages, the fixed `ORDER BY` per sort, each order against Postgres with ties broken by `number`, a hostile `sort` as `400`, and that a sort never changes the rows, `total` or counts in any scope. The existing tests that expect the repeated-parameter message are updated to the new text.
- **Web** (`pages/TicketQueuePage.test.tsx`, `lib/tickets-api.test.ts`): the menu, its options and placement signed in and out, the URL and the request, links keeping `sort`, unknown values, mobile "Load more" in order, and axe with the menu shown in both themes at both widths.
- **E2E** (`e2e/ticket-queue.spec.ts`): AC-006-108.

| AC | Tests |
|---|---|
| AC-006-105 | `tickets/tests/mod.rs`: `ac_006_105_sort_accepts_only_newest_oldest_or_priority_once`, `ac_006_105_order_by_is_a_fixed_clause_per_sort`; `tickets/tests/public.rs`: `ac_006_105_each_sort_orders_rows_with_number_breaking_ties`, `ac_006_105_sql_in_sort_is_400_before_any_query`, `ac_006_105_signed_out_sort_orders_the_public_queue` |
| AC-006-106 | `tickets/tests/public.rs`: `ac_006_106_sort_never_changes_rows_total_or_counts`, `ac_006_106_walking_the_pages_lists_each_ticket_once` |
| AC-006-107 | `TicketQueuePage.test.tsx`: `AC-006-107 the Sort menu has three options in order, signed in and out`, `AC-006-107 choosing a sort updates the URL, resets the page and keeps focus`, `AC-006-107 tab links, pagination, the filter and Show keep sort`, `AC-006-107 an unknown sort is Newest first and isn't sent`, `AC-006-107 Load more appends pages in the chosen order`, `AC-006-107 has no axe violations with the menu shown` (both themes, desktop true and false); `lib/tickets-api.test.ts`: `AC-006-107 fetchTicketQueue sends sort only when it isn't newest` |
| AC-006-108 | `e2e/ticket-queue.spec.ts`: `AC-006-108 sort the queue by priority and oldest first` (with axe in both themes) |
| AC-006-12 | the existing `ac_006_12_*` tests, unchanged (no `sort` is newest first); `ac_006_105_each_sort_orders_rows_with_number_breaking_ties` |
| AC-006-13, AC-006-85 | the existing `ac_006_13_list_query_defaults_and_validation` and `ac_006_85_visibility_accepts_only_public_or_private_once`, updated to the new repeated-parameter message |
| AC-006-15, AC-006-16 | the existing `AC-006-15 *` and `AC-006-16 *` tests in `TicketQueuePage.test.tsx`, unchanged; the AC-006-107 tests |

## Delta notes
- **SPEC-006:** a new section "Queue sort menu (CHG-046)" at the end, after CHG-044's section, with these criteria, the design notes, the security table and the test map, and a "Modified" list. The Scope's "In" names the Sort menu; its "Out" drops "sorting other than newest first, sort menus" and keeps "filters beyond the tabs, `q` and the Show menu". `touches` stays `[api, web, db]`; `trust-boundary` stays `true`. `decisions` adds Q475 to Q479.
- **Changed:** `apps/api/src/tickets.rs`, `apps/api/src/tickets/tests/mod.rs`, `apps/api/src/tickets/tests/public.rs`; `apps/web/src/lib/tickets-api.ts`, `apps/web/src/pages/TicketQueuePage.tsx`, their tests; `apps/web/e2e/ticket-queue.spec.ts`.
- **Copy:** "Sort", "Newest first", "Oldest first", "Highest priority", and the two `400` messages. All plain: they're controls, not jokes.
- **`docs/features.md`:** CHG-046 moves to Shipped with the paths checked against the code. **`docs/build-journal.md`:** the milestone.

## What this leaves out (Q479)
Sorting by state, type, summary, SLA or last activity; clickable column headers; a direction toggle beside each order; remembering the choice on the device or the account; a default order per role; sort on Home, the Knowledge Base list, the Bot Directory or the moderation queue; a `(priority, created_at)` index; the filters Q433 left out (type, priority, state, author or moderation status). Each is its own change.

## Needs Jon
Nothing to build, test or merge: this proposal and its build PR touch no gated path, so they merge themselves once their checks pass. No keys, cloud or Keycloak change.

Q475 to Q479 are logged 🟡 for you to override, in particular Q475 (a sort menu next, over an Admin page for Agent grants, the CHG-044 leftovers and the CHG-045 leftovers) and Q476 (three orders, newest, oldest and highest priority, chosen from fixed SQL, with the menu shown signed out too).
