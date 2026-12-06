# CHG-054: Type and Priority filters on the Ticket Queue

- Spec: SPEC-006 (Tickets), `touches: [api, web]`, `trust-boundary: true` (set since CHG-010; this change sits on it because it adds two parameters to the queue's read, `GET /api/tickets`, which decides who sees which tickets, and both values reach the SQL `WHERE`). Adds AC-006-127 to AC-006-131. Modifies AC-006-13, AC-006-15, AC-006-16, AC-006-17, AC-006-85, AC-006-89, AC-006-91, AC-006-105 and AC-006-107. Modifies no SPEC-003, SPEC-008, SPEC-011 or SPEC-014 criterion.
- Status: implemented. Touches no gated path (no `infra/`, no `.github/`, no IAM or secrets config, no Keycloak realm, no `compose.yaml` change), so the proposal and the build PR merge themselves once their checks pass. No migration, no new route, no new field in any response, no new dependency.
- Depends on: CHG-010 (the Ticket Queue and `GET /api/tickets`), CHG-022 (the signed-out public queue), CHG-037 (the Show menu, `visibility` and the filter row), CHG-038 (the moderation badges in the same rows), CHG-046 (the Sort menu) and CHG-052 (Won't Do, which freed `tickets-api.ts` and SPEC-006), all merged. **Independent of CHG-051** (PR #163: it edits `main.rs`, `account/export.rs`, `account/erase.rs`, `account/registry.rs`, `auth/tests/account.rs`, `App.tsx`, `AppShell.tsx` and its test, `legal-content.ts` and its test, `e2e/a11y.spec.ts`, `e2e/suite.spec.ts`, `playwright.config.ts`, SPEC-003, SPEC-011, SPEC-014 and new notification files; this change edits none of them). **Independent of CHG-053** (PR #168: it edits SPEC-008, `BotProfilePage.tsx` and its test, `e2e/bots.spec.ts`, new activity files, and two lines each at the ends of `apps/api/src/tickets.rs` (the `.route` and `mod activity;` after `router`) and `tickets/tests/mod.rs` (`mod activity;`). This change's build edits other parts of those two files: `parse_list_query`, `list_where` and `fetch_queue` in the middle of `tickets.rs`, and the parsing tests in `tests/mod.rs`. It adds no `mod` line and no route, and puts its database tests in `tickets/tests/public.rs`, which #168 doesn't touch, so git merges the two without a conflict). **Independent of CHG-030** (PR #72), **CHG-031** (waits on #72), **CHG-034** (PR #78), PR #63, PR #116 and the infra issues: it needs no cloud, no Keycloak change and no LLM call.
- Decisions: Q113 and Q114 (the four types and the priority labels), Q116 (parody the genre), Q191 and Q229 (who the queue shows what), Q371 (Agent is self-serve), Q430 and Q431 (the Show menu), Q433, Q437 and Q479 (these filters left for later), Q451 (axe in a change's own E2E file), Q476 and Q477 (the Sort menu), Q290 (the edge limit covers `POST` only), and Q526 to Q530 (this change).

## Why
The design spec's Ticket Queue (§5) has "Tabs with counts, filter input, filter and sort menus". CHG-010 built the tabs and the filter input, CHG-037 the Show menu, and CHG-046 the Sort menu. Q433 and Q479 then named the filters still missing: type, priority, state, author and moderation status. Today an Agent can sort the P1s to the top, but can't list only the P1s, or only the Changes. SPEC-006's Scope still lists "filters beyond the tabs, `q` and the Show menu" as out.

- **It's how help desks are worked.** A queue is cut by type and by priority. Incidents and Changes go to different teams, and a P1 gets looked at before anything else. Every help desk the site parodies (Q116) has both filters above the list. "Highest priority" only reorders: with 12 demo tickets and more from the generator four times a day, a reader who wants every open P1 still pages through the P2s once the first page fills.
- **It's useful to every reader.** Self-serve Agents (Q371) and Moderators work every ticket. A User finds their own Service Requests. Signed out, a visitor browsing the public queue can read only the Incidents, which is where most of the jokes are.
- **It's small and contained.** Two parameters on an existing read, each an exact match on a column every row already shows (`type`, `priority`), applied after the scope like `visibility`. No migration, index, route, field or Privacy Policy change.
- **It's now unblocked.** Q521 passed it over only because `tickets-api.ts` and SPEC-006 were in PR #164 (CHG-052), which has merged. It shares no file with PR #163, and only non-overlapping parts of two files with PR #168 (see Depends on).

It's chosen over the other candidates (Q526). **Staff assignment** still stores an assignee's subject, so it edits `account/export.rs`, `account/erase.rs` and `legal-content.ts`, three of PR #163's files, and its main payoff (staff notifications, Q508) extends notifications, which wait for #163. **The theme toggle** and **the avatar menu's Profile and Settings** (design-spec §4) live in the top bar's `AppShell.tsx`, which #163 edits for the bell. **The CHG-044 leftovers** (Q469) are a notes-only Activity filter (useful only once tickets carry many notes), a cosmetic mark on the appeal card, and editing notes, which contradicts SPEC-006's no-edit rule. **The CHG-045 leftovers** (Q474) refine a vote count. None of them finishes an approved design. **Issue #109**'s Low items are a `fix:` PR, and its index waits on #85. Attachments and cookieless analytics (PR #72), the "Generated" badge, the app-side `acr`/`amr` check (CHG-031), anything extending notifications (after #163) and the infra follow-ups (#73, #75, #79, #85) wait on other work.

## What changes and what doesn't
- **Changed:** `apps/api/src/tickets.rs` (`ListQuery.ticket_type` and `ListQuery.priority`, `parse_list_query`, `list_where`, `fetch_queue`'s binds and the repeated-parameter message), `apps/api/src/tickets/tests/mod.rs` (the parsing tests), `apps/api/src/tickets/tests/public.rs` (the database tests); `apps/web/src/lib/tickets-api.ts` (`QUEUE_TYPES`, `QUEUE_PRIORITIES`, their types, and `type` and `priority` in `fetchTicketQueue`), `apps/web/src/pages/TicketQueuePage.tsx` (the two menus, the menu row, `type` and `priority` in the URL and every queue link, the empty-state lines), their tests; `apps/web/e2e/ticket-queue.spec.ts`; SPEC-006.
- **Unchanged:** who sees which tickets (`scope_for`, AC-006-12's scopes, AC-006-14, AC-006-19, AC-006-40, AC-006-85 to AC-006-88); the tabs and how they split states; `q`, `mine`, `visibility`, `sort` and `page`; each row's fields and badges (AC-006-87, AC-006-93); Home's "My open tickets" and "Recent public tickets" and the search palette (`site-search.ts`), which send neither parameter; Ticket Detail; the database and its indexes; the Privacy Policy (nothing new is stored or sent); `main.rs`, `App.tsx`, `AppShell.tsx` and `e2e/a11y.spec.ts`.

## Delta (ADDED: SPEC-006 Tickets)

**The API (Q527)**
- **AC-006-127**: `GET /api/tickets` shall accept:
  - `type`: one of `incident`, `request`, `problem` or `change` (the `ticket.type` `CHECK`'s values, matched exactly and case-sensitively). Any other value is `400` with "Set type to incident, request, problem or change, or leave it out."
  - `priority`: one of `P1`, `P2`, `P3` or `P4` (the `ticket.priority` `CHECK`'s values, matched exactly, so `p1` is refused). Any other value is `400` with "Set priority to P1, P2, P3 or P4, or leave it out."

  Each parsed value shall be a `&'static str` taken from the API's own table (`TYPES` for `type`, a four-entry constant for `priority`), never the request's text, and is sent to Postgres only as a bind parameter cast to `text` at every use. Neither is ever formatted into the SQL. A repeated `type` or `priority` is `400` with "Send each of tab, q, page, mine, visibility, sort, type and priority at most once.", which also becomes the message for every other repeated parameter. Signed out, both are accepted and applied like any other parameter, and the check order is unchanged (`mine` signed out is still `401` first, AC-006-86).
- **AC-006-128**: `type` and `priority` shall only narrow. Each is ANDed into the same SQL `WHERE` as the scope, `q` and `visibility` (`list_where`), so it limits the rows, `total` and every tab count. For every scope and every combination of `tab`, `q`, `mine`, `visibility`, `sort` and `page`:
  - the tickets listed with `type=X` are exactly the ones listed without `type` whose `type` is `X`, and the four types' lists together are the list without `type`
  - the same holds for `priority` and its four values, and for both together
  - no response holds a ticket, a count or a page that the same request without `type` and `priority` couldn't show

  The filters read the stored `type` and `priority`, which a ticket never changes (unlike `state`, which the script can show differently from the stored column, AC-006-34). No field is added to any item. No index is added: each filter is an equality on a column of rows the scope already selects.

**The page (Q528)**
- **AC-006-129**: `/tickets` shall show two more native `select` menus, signed in and signed out:
  - "Type": "All types" (no `type` in the URL; sends no `type`), then "Incident", "Service Request", "Problem" and "Change" (the names and order of `TICKET_TYPES`; `type=incident` and so on; sends the same `type`)
  - "Priority": "All priorities" (no `priority` in the URL; sends no `priority`), then "P1 · Critical", "P2 · High", "P3 · Moderate" and "P4 · Low" (`PRIORITY_LABELS`; `priority=P1` and so on; sends the same `priority`)

  The menus shall sit in one row, in this order: Show (signed in only, AC-006-89), Type, Priority, Sort (AC-006-107). The row wraps when it doesn't fit. The filter input and its "Filter" button go on their own line below it, full width, at every width. At 390 px each menu is on its own line, and the page has no horizontal scroll at 390 px or at 1024 px. Choosing an option shall update the URL at once (keeping `tab`, `q`, `show` and `sort`, resetting `page` to 1, as a new history entry) and load the list, with focus staying on the menu. Tab links, pagination, "Load more", the filter, Show and Sort keep `type` and `priority`, and a change to either keeps the others. Any other `type` or `priority` value in the URL is treated as "All types" or "All priorities", never sent and never displayed. On mobile, "Load more" appends the next page with the same filters, and opening `?page=N` loads pages 1 to N with them.
- **AC-006-130**: When the list is empty and `type` or `priority` is set:
  - signed in, with no `q`: the empty state's line shall be "No tickets in this tab match these filters." It takes the place of AC-006-91's line, with or without a `show`. With `q`, "Nothing in this tab matches “<q>”." still wins.
  - signed out: AC-006-44's panel keeps its mascot and "Submit a Ticket" button, but its heading shall be "No matching public tickets." and its line "No public tickets in this tab match these filters." Without `type` or `priority`, AC-006-44's text is unchanged, filtered by `q` or not (AC-006-47).

**The suite (Q529)**
- **AC-006-131** (E2E): The Playwright suite (`e2e/ticket-queue.spec.ts`), at both viewports, shall:
  - signed out, on `/tickets?tab=all`, see "Type" showing "All types" and "Priority" showing "All priorities"; choose "Change": the URL has `type=change`, the queue request carries `type=change`, and every row or card's type is "Change"
  - choose "P1 · Critical": the URL has `type=change` and `priority=P1`, the request carries both, and every priority chip reads `P1`; filter by "coffee machine" and see the demo ticket "Emergency change: restore the floor 3 coffee machine" (a P1 Change) listed; reload and see the same menu values and rows
  - as `user`, open `/tickets?tab=all&show=public&type=change&priority=P1&sort=oldest`, see all four menus keep their values, choose "My tickets", and see `type=change`, `priority=P1` and `sort=oldest` kept in the URL
  - open `/tickets?type=bogus&priority=p1` and see "All types" and "All priorities", with neither parameter in the queue request
  - at 390 px, see no horizontal scroll with every menu shown, signed in
  - run axe on signed-out and signed-in `/tickets?tab=all&type=change&priority=P1` (every menu shown) in both themes

## Delta (MODIFIED: SPEC-006 Tickets)
- **AC-006-13** (modified): the list also accepts `type` and `priority` (AC-006-127), and the repeated-parameter message names them.
- **AC-006-85** (modified): the repeated-parameter message is AC-006-127's, naming `type` and `priority`.
- **AC-006-105** (modified): the repeated-parameter message is AC-006-127's. The sort rules are unchanged.
- **AC-006-15** (modified): the page also shows the Type and Priority menus (AC-006-129), signed in and signed out.
- **AC-006-16** (modified): `type` and `priority` also live in the URL, so a link restores the view.
- **AC-006-17** (modified): the empty states also have AC-006-130's lines.
- **AC-006-89** (modified): the Show menu is first in the menu row above the filter input (AC-006-129), not in the same row as the filter input; tab links, pagination, "Load more" and the filter also keep `type` and `priority`. Its options and behavior are unchanged.
- **AC-006-91** (modified): with `type` or `priority` set, AC-006-130's line takes its place.
- **AC-006-107** (modified): the Sort menu comes after the Priority menu, last in the menu row (AC-006-129), not "after the Show menu (first in the row when the Show menu isn't rendered) and before the filter input". Its options and behavior are unchanged, and it also keeps `type` and `priority`.

## Design

```mermaid
flowchart LR
  url["/tickets?tab&q&show&type&priority&sort&page"] --> page[TicketQueuePage]
  page -- "type, priority (All: none)" --> api["GET /api/tickets"]
  api --> parse["parse_list_query: TYPES slug, P1 to P4, or 400"]
  parse --> scope["scope_for(user, mine)"]
  scope --> where["list_where: scope AND q AND visibility AND type AND priority (all bound)"]
  where --> counts["counts and total (narrowed)"]
  where --> order["ORDER BY Sort::order_by()"]
  order --> rows["rows"]
  counts --> page
  rows --> page
```

- **Two menus, single choice each.** The design spec names "filter … menus", and the Show and Sort menus beside them are native `select`s. Two more keep the row one pattern, keyboard and screen-reader operable with no custom widget, and the same at 390 px. A multi-select ("P1 and P2") needs a checkbox popover that works on mobile and a list-valued parameter. Single values cover "show me the P1s" and "show me the Changes", and the tabs already give the open and resolved split. Choosing applies at once, as Show and Sort do: it only narrows the list on the same page with focus unchanged, which isn't a change of context (WCAG 3.2.2, Q430).
- **Type and priority, not state, author or moderation status.** Type and priority are fixed when a ticket is filed (AC-006-1) and every row shows them, so a filter can't disagree with what the row says or reveal anything new. **State** is left out: the tabs already split open from resolved, and the queue shows the scripted state (AC-006-34) while SQL can filter only the stored column, so a "Triaged" filter would list rows whose badge says "In Progress". **Author** would put a name or subject into the query surface of a trust-boundary read, and "My tickets" already covers the one author most readers want. **Moderation status** stays out as Q437 left it: it matters only to staff, and the badges already mark it.
- **Values from the API's own table.** The parsed value is the API's `&'static str` (the `TYPES` slug or a `P1` to `P4` constant), bound and cast to `text`, as `visibility` is. The request's text only picks the entry. A unit test pins every use of each bind to `::text`, as `ac_006_85_every_use_of_the_visibility_bind_is_cast_to_text` does for `visibility`.
- **Narrowing counts too.** `visibility` and `q` narrow the tab counts (AC-006-85), so these do as well. "Open (3)" under "Change" and "P1" then means three open P1 Changes, and the counts, `total` and pages can't disagree.
- **The menus above the filter input.** Four menus and a filter don't fit one line in the content column at 1024 px. Moving the filter input to its own full-width line keeps it wide enough to read, keeps the menus together in their reading order (what to show, then how to order it), and needs no breakpoint-specific order. A collapsible "Filters" disclosure was the alternative: it hides the current filters behind a click, and the URL would then hold filters the page doesn't show.
- **Priority option labels.** "P1 · Critical" pairs the code every chip shows with the style guide's label (Q114), separated by the middle dot the style guide uses for pairs. The type names are `TICKET_TYPES`'s, so "Service Request", not "Request", as on Submit a Ticket.
- **A true empty line.** "No tickets in this tab match these filters." is plain and true for any combination of the two menus (and Show). Signed out, "No public tickets yet." would be false under a filter, so the heading changes too, while the mascot and button stay.
- **Signed out too.** Like Sort and unlike Show, both menus filter public rows by public columns, so they're always shown.
- **Not remembered.** The choice lives in the URL only, like the tab, `q`, Show and Sort. Nothing is stored on the device or the account, so the Privacy Policy doesn't change.
- **No index.** Each filter is an equality on a column of the scope's rows. Newest and oldest still read the creation-time indexes, and the extra conditions are applied as they're read. At the expected few thousand tickets that's cheap. A `(type, priority, created_at)` index waits until the queue grows, as CHG-046 left its `(priority, created_at)` index (Q479).

## Security
`trust-boundary: true`. Two parameters are added to an existing read; no field, route or storage is added.

| STRIDE | Threat | Mitigation | Test |
|---|---|---|---|
| Tampering | SQL injection through `type` or `priority` | `parse_list_query` maps each to the API's own `&'static str` or returns `400`; the value is bound and cast to `text` at every use, never formatted into the SQL (AC-006-127) | `tickets/tests/mod.rs`: `ac_006_127_type_and_priority_accept_only_known_values_once`, `ac_006_127_every_use_of_the_type_and_priority_binds_is_cast_to_text`; `tickets/tests/public.rs`: `ac_006_127_sql_in_type_or_priority_is_400_before_any_query` |
| Information disclosure | A filter reveals tickets, counts or facts outside the reader's scope, or held content an Agent can't read (Q229), for example by counting another account's P1 tickets | The filters are ANDed after the scope in the same `WHERE`, so they only narrow it; they match columns every listed row already shows; the counts come from the same `WHERE` (AC-006-128) | `tickets/tests/public.rs`: `ac_006_128_type_and_priority_only_narrow_every_scope` (every `Scope`, every value, with and without `mine`, `visibility` and `q`), `ac_006_128_a_user_never_counts_another_accounts_private_tickets` |
| Tampering | The URL's `type` or `priority` puts an unexpected value into the request or the page | The page sends each only for a value in `QUEUE_TYPES` or `QUEUE_PRIORITIES`; any other value is "All", never sent and never displayed (AC-006-129) | `TicketQueuePage.test.tsx`: `AC-006-129 unknown type and priority are All and aren't sent` |
| Denial of service | **Accepted risk.** A filter that matches few rows makes Postgres read more of the creation-time index to fill a page | Each response is still at most 20 rows, and the worst case is reading the scope's rows, which the counts query already does on every request; the queue read was never rate limited at the edge (Q290 limits `POST`), and this adds no new kind of request. An index is the upgrade (Q530) | `tickets/tests/public.rs`: `ac_006_128_filters_limit_rows_total_and_counts` (the query and its page size) |

Spoofing, repudiation and elevation of privilege: unchanged. The session check, `401` signed out for `mine=true`, `scope_for`, `Cache-Control: no-store` and `Vary: Cookie` are untouched, and `type` and `priority` are checked after the session as every other parameter is.

## Test plan
- **API** (`apps/api/src/tickets/tests/mod.rs`, `tickets/tests/public.rs`): parsing and its messages, every bind cast to `text`, a hostile value as `400` before any query, each filter against Postgres in every scope, the narrowing and partition properties, the counts and `total`, combinations with every other parameter, signed out. The existing tests that expect the repeated-parameter message are updated to the new text.
- **Web** (`pages/TicketQueuePage.test.tsx`, `lib/tickets-api.test.ts`): the menus, their options, order and placement signed in and out, the URL and the request, links and the other menus keeping the filters, unknown values, mobile "Load more", the empty lines, and axe with every menu shown in both themes at both widths. The existing placement tests for Show (AC-006-89) and Sort (AC-006-107) are updated to the menu row.
- **E2E** (`e2e/ticket-queue.spec.ts`): AC-006-131.

| AC | Tests |
|---|---|
| AC-006-127 | `tickets/tests/mod.rs`: `ac_006_127_type_and_priority_accept_only_known_values_once`, `ac_006_127_every_use_of_the_type_and_priority_binds_is_cast_to_text`; `tickets/tests/public.rs`: `ac_006_127_sql_in_type_or_priority_is_400_before_any_query`, `ac_006_127_signed_out_filters_the_public_queue`, `ac_006_127_signed_out_mine_is_still_401_first` |
| AC-006-128 | `tickets/tests/public.rs`: `ac_006_128_type_and_priority_only_narrow_every_scope`, `ac_006_128_the_four_values_partition_the_list`, `ac_006_128_filters_limit_rows_total_and_counts`, `ac_006_128_filters_combine_with_tab_q_mine_visibility_sort_and_page`, `ac_006_128_a_user_never_counts_another_accounts_private_tickets` |
| AC-006-129 | `TicketQueuePage.test.tsx`: `AC-006-129 the Type and Priority menus have their options in order, signed in and out`, `AC-006-129 each option sends its parameter`, `AC-006-129 the menus come in order above the filter input`, `AC-006-129 choosing a type or priority updates the URL, resets the page and keeps focus`, `AC-006-129 tab links, pagination, the filter, Show and Sort keep type and priority`, `AC-006-129 unknown type and priority are All and aren't sent`, `AC-006-129 Load more appends pages with the filters`, `AC-006-129 has no axe violations with every menu shown` (both themes, desktop true and false); `lib/tickets-api.test.ts`: `AC-006-129 fetchTicketQueue sends type and priority only when set` |
| AC-006-130 | `TicketQueuePage.test.tsx`: `AC-006-130 signed in, an empty filtered view says no tickets match these filters`, `AC-006-130 with q the existing line wins`, `AC-006-130 signed out, an empty filtered view says no matching public tickets` |
| AC-006-131 | `e2e/ticket-queue.spec.ts`: `AC-006-131 filter the queue by type and priority` (with the 390 px overflow check and axe in both themes) |
| AC-006-13, -85, -105 | the existing `ac_006_13_list_query_defaults_and_validation`, `ac_006_85_visibility_accepts_only_public_or_private_once` and `ac_006_105_sort_accepts_only_newest_oldest_or_priority_once`, updated to the new repeated-parameter message |
| AC-006-15, -16, -17, -89, -91, -107 | the existing `AC-006-15 *`, `AC-006-16 *`, `AC-006-89 *`, `AC-006-91 *` and `AC-006-107 *` tests in `TicketQueuePage.test.tsx`, with the Show and Sort placement assertions updated to the menu row; the AC-006-129 and AC-006-130 tests |

## Delta notes
- **SPEC-006:** a new section "Queue type and priority filters (CHG-054)" at the end, after CHG-052's section, with these criteria, the design notes, the security table, the test map and a "Modified" list. AC-006-89 in CHG-037's section and AC-006-107 in CHG-046's get a "Modified by CHG-054" pointer. The Scope's "In" names the Type and Priority menus. Its "Out" changes "filters beyond the tabs, `q` and the Show menu" to "filters beyond the tabs, `q`, the Show menu and the Type and Priority menus". `touches` stays `[api, web, db]`; `trust-boundary` stays `true`. `decisions` adds Q526 to Q530.
- **Changed:** `apps/api/src/tickets.rs`, `apps/api/src/tickets/tests/mod.rs`, `apps/api/src/tickets/tests/public.rs`; `apps/web/src/lib/tickets-api.ts`, `apps/web/src/pages/TicketQueuePage.tsx`, their tests; `apps/web/e2e/ticket-queue.spec.ts`. **New:** none.
- **Copy:** "Type", "All types", "Priority", "All priorities", "P1 · Critical" to "P4 · Low", "No tickets in this tab match these filters.", "No matching public tickets.", "No public tickets in this tab match these filters.", and the three `400` messages. All plain: they're controls and statuses, not jokes.
- **`docs/features.md`:** CHG-054 moves to Shipped with the paths checked against the code. **`docs/architecture.md`:** no change (no route, table or module). **`docs/build-journal.md`:** the milestone.
- **Expected conflicts:** none in code beyond what git merges on its own: PR #168 adds lines at the ends of `tickets.rs` and `tickets/tests/mod.rs`, away from this change's hunks. This proposal and its build may meet the CHG-051 and CHG-053 builds in `docs/features.md` (the table rows and sections after CHG-052) and `docs/build-journal.md`, and any later proposal in `docs/discovery/decision-log.md` (rows after Q530). Keep both sides and every change's Shipped status.

## What this leaves out (Q530)
Filters by state, author, requester, Agent or moderation status; multi-select filters ("P1 and P2"); a "Filters" disclosure, chips for active filters, or a "Clear filters" button; filter counts beside each option; saved or default views, or remembering the filters on the device or the account; filters on Home, the search palette, the Knowledge Base list, the Bot Directory or the moderation queue; a `(type, priority, created_at)` or any other index; changing the tabs; filtering by SLA, age or impact and urgency. Each is its own change.

## Needs Jon
Nothing to build, test or merge: this proposal and its build PR touch no gated path, so they merge themselves once their checks pass. No keys, cloud or Keycloak change.

Q526 to Q530 are logged 🟡 for you to override, in particular Q526 (queue filters next, over staff assignment, the theme toggle and avatar menu, and the CHG-044 and CHG-045 leftovers) and Q527 (type and priority only, one value each, narrowing the counts too, with state, author and moderation status left out).
