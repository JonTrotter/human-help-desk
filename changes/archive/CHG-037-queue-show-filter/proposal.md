# CHG-037: The Ticket Queue's "Show" menu (All tickets, My tickets, Public, Not public) and a "Public" badge

- Spec: SPEC-006 (Tickets), `touches: [api, web]`, `trust-boundary: true` (set since CHG-009; this change sits on it because it adds a filter to the queue query whose scope rule, AC-006-14, keeps a User from learning anything about another account's tickets). Adds AC-006-85 to AC-006-92. Modifies AC-006-12, AC-006-13, AC-006-15, AC-006-16 and AC-006-17 in SPEC-006. Modifies AC-004-10 in SPEC-004 (Home), because "My open tickets" links to the queue.
- Status: implemented. Touches no gated path (no `infra/`, no `.github/`, no IAM or secrets config, no Keycloak realm, no `compose.yaml` change), so the proposal and the build PR merge themselves once their checks pass.
- Depends on: CHG-010 (the Ticket Queue), CHG-012 (`mine=true`), CHG-022 (`is_public` and the public queue) and CHG-024 (demo tickets, which the E2E uses as public tickets), all merged. **Independent of CHG-030** (PR #72, open), **CHG-031** (specced, waits on #72), **CHG-034** (PR #78, open) and **CHG-036** (building from issue #83): it needs no cloud, no Keycloak change, no LLM call, no new table and no new subject column. It adds no migration: `ticket_public_created_idx` (CHG-022) and `ticket_created_idx` (CHG-010) already serve both visibility filters. Textual overlaps only: CHG-036 also edits `tickets.rs` (it mounts a route in `router`; this change edits `parse_list_query`, `list_where`, `fetch_queue` and `QueueItem`) and `lib/tickets-api.ts` (it adds `fetchSuggestions`; this change edits `fetchTicketQueue` and `QueuePage`), and both add rows to the decision log and `docs/features.md`. Whichever builds second rebases; no hunk overlaps.
- Decisions: Q191 (the queue in one layout for every audience), Q195 (Home's "My open tickets"), Q229 (who reads what), Q260 (who sees what in the queue), Q262 (a "public" filter or badge in the queue left for later), Q417 (it was a candidate then), and Q429 to Q433 (this change).

## Why
The Ticket Queue mixes two kinds of tickets for every signed-in reader and gives no way to tell them apart. A User sees their own tickets and every public ticket (AC-006-40); an Agent sees their own and every published one; a Moderator sees everything. Nothing on a row says which tickets anyone on the internet can read, and the only way to see just your own tickets is Home's "My open tickets", which stops at 5 open ones. `mine=true` already exists in the API (AC-006-19), but the queue page never sends it.

This gets worse every day from now on. CHG-024 put 12 public demo tickets in every stack, and CHG-035's generator adds up to 4 more a day, about 120 a month. A User who filed 3 tickets last week now has to page past generated tickets to find them. Design-spec §5 already draws the queue with "filter and sort menus" next to the filter input; this change builds the filter menu with the four views that matter today, and a "Public" badge so a reader can see at a glance which tickets are out in the open, their own included.

It's chosen over the other candidates (Q429). Issue #77's three Low findings from CHG-033's review are a fix, not a feature: they change no criterion's behavior, so they fit a plain `fix:` PR better than a change proposal. An Admin page for Agent grants (Q379) closes a smaller gap: an Admin can already suspend an abusive account in Keycloak, and sessions end within 8 hours (AC-003-6); the app keeps no name for an account without a live session, so the page needs its own design work. The app-side `acr`/`amr` check needs CHG-031. This change helps every signed-in visitor, depends only on merged work, and adds nothing to Jon's merge queue.

**Trust boundary.** The queue query is where AC-006-14 is enforced: a User can never learn the existence, count or content of another account's tickets through filters, counts or page numbers. A new filter is a new way to ask, so it must only narrow the scope `scope_for` returns, and every value must be bound.

## What changes and what doesn't
- **Changed:** `tickets.rs` (`ListQuery` gains `visibility`; `parse_list_query` reads it; `list_where` filters on it with a bound parameter; `QueueItem` gains `is_public`, read by `queue_columns`); `lib/tickets-api.ts` (`fetchTicketQueue` takes `visibility`; `QueueItem` gains `isPublic`); `pages/TicketQueuePage.tsx` (the Show menu, the badge, `show` in the URL, the empty-state line); `pages/HomePage.tsx` ("Go to Ticket Queue" opens `/tickets?show=mine`); their tests; `e2e/ticket-queue.spec.ts`, `e2e/home-my-tickets.spec.ts` and `e2e/a11y.spec.ts`.
- **Unchanged:** `scope_for` and the five scopes (AC-006-40), `mine` (AC-006-19), the signed-out `mine` `401`, `tab`, `q` and `page` (AC-006-13), the page size, the order, Ticket Detail and its visibility caption (AC-009-18), Make Public and Take Down, every other route and response shape, the moderation pipeline, the captions (AC-006-43), every migration, the legal pages (nothing new is stored or shown to anyone who couldn't already see it).

## Delta (ADDED: SPEC-006 Tickets)

**The API (Q430)**
- **AC-006-85**: `GET /api/tickets` shall accept `visibility`, `public` or `private`. `public` limits the rows, `total` and every tab count to tickets with `is_public`; `private` to tickets without it. It's applied in the same SQL `WHERE` as the scope and `q`, as a bound parameter, after `scope_for` has chosen the scope, so it only narrows the scope and never widens it. It combines with `tab`, `q`, `page` and `mine` (both `mine=true` and a visibility apply). Any other value is `400` with "Set visibility to public or private, or leave it out."; a repeated `visibility` is `400` with "Send each of tab, q, page, mine and visibility at most once.", which also becomes the message for every other repeated parameter.
- **AC-006-86**: Signed out, `visibility` shall be accepted and applied like any other parameter: `public` returns the same page as no visibility, and `private` returns `200` with an empty list, `total` 0 and every count 0. `mine=true` signed out is still `401`, checked first (AC-006-39).
- **AC-006-87**: Each item in a queue page shall carry `isPublic` (boolean), for every reader, signed out included, taken from the same row as its other fields. Nothing else is added: no moderation status, author or subject.
- **AC-006-88**: For a signed-in account without a staff role, `visibility=private` shall return only that account's own tickets that aren't public. No combination of `visibility`, `mine`, `tab`, `q` and `page` shall reveal the existence, count or content of another account's ticket that isn't public (AC-006-14 still holds), and for an Agent, no other account's ticket that isn't `published`.

**The page (Q430, Q431)**
- **AC-006-89**: While the visitor is signed in, `/tickets` shall show a "Show" menu, a native `select` with the visible label "Show", in the filter row before the filter input on desktop and on its own line above the filter on mobile, with these options in this order:
  - "All tickets": no `show` in the URL; sends neither `mine` nor `visibility`
  - "My tickets": `show=mine`; sends `mine=true`
  - "Public": `show=public`; sends `visibility=public`
  - "Not public": `show=private`; sends `visibility=private`

  Choosing an option shall update the URL at once (keeping `tab` and `q`, resetting `page` to 1, as a new history entry) and load the list, with focus staying on the menu. Tab links, pagination, "Load more" and the filter keep `show`. Any other `show` value is treated as "All tickets" and never displayed. While sign-in status is loading, or signed out, no menu is rendered; the page still sends what the URL's `show` asks for, so a signed-out `/tickets?show=mine` gets the existing sign-in prompt (AC-006-17) and returns to it after sign-in.
- **AC-006-90**: While the visitor is signed in, each ticket row (desktop) and Ticket Card (mobile) whose `isPublic` is true shall show a "Public" badge after its state label: the word "Public" in a pill (`text-caption`, accent tokens, as the KB article's category badge), never color alone. Rows that aren't public show no badge. Signed out, no badge is shown, since every ticket there is public.
- **AC-006-91**: When a signed-in visitor's list is empty with a `show` other than "All tickets" and no `q`, the empty state's line shall be "No tickets in this tab match “<option label>”." (for example "No tickets in this tab match “My tickets”."), with the existing "No tickets yet" heading and "Submit a Ticket" button. With a `q`, the existing line (AC-006-17) is shown unchanged.
- **AC-006-92** (E2E): The Playwright suite (`e2e/ticket-queue.spec.ts`), at both viewports, shall:
  - as `user`, file an Incident; on `/tickets?tab=all`, choose "My tickets": the URL has `show=mine`, the new ticket is listed without a "Public" badge, and the demo ticket "Human will not boot before coffee, again" isn't listed
  - choose "Public": the URL has `show=public`, the demo ticket is listed with a "Public" badge, and the new ticket isn't; reloading keeps the view and the menu's value
  - choose "Not public": the new ticket is listed and no row has a "Public" badge
  - signed out, `/tickets` shows no "Show" menu and no "Public" badge, and `/tickets?show=mine` shows the sign-in prompt
  - run axe on signed-in `/tickets?tab=all&show=public` (menu and badges shown) in both themes

## Delta (MODIFIED: SPEC-006 Tickets)
- **AC-006-12** (modified): each item also carries `isPublic` (AC-006-87).
- **AC-006-13** (modified): the list also accepts `visibility` (AC-006-85), and the repeated-parameter message names it.
- **AC-006-15** (modified): signed in, the page also shows the Show menu (AC-006-89) and the "Public" badge (AC-006-90).
- **AC-006-16** (modified): `show` also lives in the URL, so a link restores the view.
- **AC-006-17** (modified): the signed-in empty state also has AC-006-91's line.

## Delta (MODIFIED: SPEC-004 Home) (Q432)
- **AC-004-10** (modified): the "Go to Ticket Queue" link goes to `/tickets?show=mine`, so it opens on the same tickets the section lists (open, the account's own). The link's text is unchanged.

## Design

```mermaid
flowchart LR
  url["/tickets?tab&q&show&page"] --> page[TicketQueuePage]
  page -- "show=mine → mine=true; show=public|private → visibility" --> api["GET /api/tickets"]
  api --> scope["scope_for(user, mine)"]
  scope --> where["WHERE scope AND q AND visibility (bound)"]
  where --> rows["rows + isPublic, total, counts"]
  rows --> page
```

- **One menu, not chips or tabs.** The design spec names "filter and sort menus" beside the filter input, and the tabs already split by state. A native `select` is keyboard and screen-reader operable without custom code, fits at 360 px, and leaves room for the sort menu and further options later. It applies on change because it only refreshes the list on the same page with focus unchanged, which isn't a change of context (WCAG 3.2.2).
- **`show` in the URL, `mine` and `visibility` in the API.** The page's one choice maps to the API's composable parameters. Reusing `mine` keeps AC-006-19's tested scope logic the only place "own tickets" is decided; `visibility` is a plain column filter that can't widen anything because it's ANDed after the scope.
- **"Not public" for everyone signed in.** For a User it's their own private tickets; for an Agent, their own plus published tickets a Moderator hasn't made public; for a Moderator, everything not public, which is where Make Public candidates are. One option serves all three.
- **The badge marks "Public", not "Not public".** Public is the state with consequences (anyone can read it), and it's the minority in a User's own list. Signed out it would be on every row, so it's hidden.
- **No index.** `visibility=public` uses `ticket_public_created_idx`; `private` with a User's scope uses `ticket_author_created_idx`; staff scopes already scan by `ticket_created_idx`. At the expected few thousand tickets, no new index is warranted.

## Security
`trust-boundary: true`. STRIDE for the new parameter and the new field.

| STRIDE | Threat | Mitigation | Test |
|---|---|---|---|
| Information disclosure | A User asks for `visibility=private` (alone, with `mine`, with `q` or across pages) to learn that another account's private ticket exists, its number or a count | The filter is ANDed after `scope_for`'s scope in the same `WHERE`; counts and `total` use the same predicate; it never widens a scope (AC-006-85, AC-006-88) | `ac_006_88_private_never_shows_another_accounts_ticket` (two Users and an Agent, every `visibility` × `mine` × `tab` combination, with `q` set to the other account's ticket number, comparing rows, `total` and counts), `ac_006_85_visibility_only_narrows_every_scope` (pure, over each `Scope`) |
| Information disclosure | Signed out, `visibility=private` returns non-public tickets | The signed-out scope is `Public` before the filter applies; `private` intersects it to nothing (AC-006-86) | `ac_006_86_signed_out_private_is_empty` |
| Information disclosure | `isPublic` tells a reader something they couldn't already know | It's sent only on rows the reader may list, and every such reader already gets it on Ticket Detail (AC-009-18); nothing else is added to the item (AC-006-87) | `ac_006_87_items_carry_is_public_and_nothing_else` (asserts the item's exact key set) |
| Tampering | SQL injection through `visibility` | Only the exact strings `public` and `private` parse; the value is bound, never formatted into SQL (AC-006-85) | `ac_006_85_visibility_accepts_only_public_or_private_once`, `ac_006_14_values_are_bound_so_sql_in_q_is_just_text` (extended with a `visibility` case) |
| Denial of service | A `visibility` filter turns the queue into a full scan | Existing partial and author indexes serve each scope; the page size is unchanged (Design) | `ac_006_85_public_filter_uses_the_public_index` (`EXPLAIN` on the signed-out `public` query names `ticket_public_created_idx`) |
| Spoofing | `show=mine` is used to read someone else's tickets | `mine` is always the session's own subject, never a value from the request, and is `401` signed out (AC-006-19, unchanged) | the existing `ac_006_19_*` tests, unchanged |

**Accepted:** none beyond Q260's (anonymous `q` scans until edge rate limiting); `visibility` adds no new cost a `q` doesn't already have.

## Test plan
- **API** (`apps/api/src/tickets/tests/mod.rs` for the parser and pure scope tests, `tickets/tests/public.rs` against Postgres, in `docker build --target api-test`): parsing, the filter in every scope, counts, signed-out behavior, the item shape and the index. Named `ac_006_<n>_…`.
- **Web** (`pages/TicketQueuePage.test.tsx`, `pages/HomePage.test.tsx`): the menu's options, URL handling, the requests it sends (asserted on the mocked `fetch` URL, which covers `fetchTicketQueue`), the badge, the empty-state line, the Home link, and axe on the signed-in page.
- **E2E** (`e2e/ticket-queue.spec.ts`, `e2e/home-my-tickets.spec.ts`, `e2e/a11y.spec.ts`): AC-006-92 and the Home link.

| AC | Tests |
|---|---|
| AC-006-85 | `ac_006_85_visibility_accepts_only_public_or_private_once`, `ac_006_85_visibility_only_narrows_every_scope`, `ac_006_85_visibility_filters_rows_total_and_counts`, `ac_006_85_visibility_combines_with_mine_tab_q_and_page`, `ac_006_85_public_filter_uses_the_public_index` |
| AC-006-86 | `ac_006_86_signed_out_private_is_empty`, `ac_006_86_signed_out_public_equals_no_filter`, `ac_006_86_signed_out_mine_is_still_401_first` |
| AC-006-87 | `ac_006_87_items_carry_is_public_and_nothing_else`, `ac_006_87_is_public_follows_make_public_and_take_down` |
| AC-006-88 | `ac_006_88_private_never_shows_another_accounts_ticket`, `ac_006_88_agent_private_shows_only_own_or_published` |
| AC-006-89 | `TicketQueuePage.test.tsx`: `AC-006-89 signed in shows the Show menu with four options in order`, `AC-006-89 each option sends its parameters`, `AC-006-89 choosing an option updates the URL, keeps tab and q, resets page`, `AC-006-89 tabs, pagination and the filter keep show`, `AC-006-89 an unknown show is All tickets`, `AC-006-89 signed out or loading renders no menu` |
| AC-006-90 | `TicketQueuePage.test.tsx`: `AC-006-90 public rows and cards show a Public badge`, `AC-006-90 signed out shows no badge` |
| AC-006-91 | `TicketQueuePage.test.tsx`: `AC-006-91 empty view names the Show option`, `AC-006-91 with q the existing line wins` |
| AC-006-92 | `e2e/ticket-queue.spec.ts`: `AC-006-92 the Show menu and the Public badge`; `e2e/a11y.spec.ts`: `AC-006-92 signed-in queue with Public badges` |
| AC-006-12 | `ac_006_87_items_carry_is_public_and_nothing_else`, the existing `ac_006_12_*` tests |
| AC-006-13 | `ac_006_13_list_query_defaults_and_validation` (extended: the new repeated-parameter message) |
| AC-006-15 | `TicketQueuePage.test.tsx`: the AC-006-89 and AC-006-90 tests |
| AC-006-16 | `TicketQueuePage.test.tsx`: `AC-006-89 tabs, pagination and the filter keep show`, `AC-006-16 opening a show link restores the view` |
| AC-006-17 | `TicketQueuePage.test.tsx`: `AC-006-91 empty view names the Show option`, `AC-006-89 signed out or loading renders no menu` (the `show=mine` sign-in prompt) |
| AC-004-10 | `HomePage.test.tsx`: `AC-004-10 Go to Ticket Queue opens My tickets` (updated); `e2e/home-my-tickets.spec.ts` (updated href, then follows it and sees "My tickets" selected) |

## Delta notes
- **SPEC-006:** a new section "Queue Show menu and Public badge (CHG-037)" after the CHG-036 section (or after the last section on `main` when this builds), with these criteria, the Security rows and the test map; Scope's In list adds the menu and badge, and Out's "filter and sort menus beyond the tabs and `q`" becomes "sort menus, and filters beyond the tabs, `q` and the Show menu". `decisions` adds Q262 and Q429 to Q433.
- **SPEC-004:** AC-004-10's modification, with Q432.
- **New:** nothing. **Changed:** `apps/api/src/tickets.rs`, `tickets/tests/mod.rs`, `tickets/tests/public.rs`, `apps/web/src/lib/tickets-api.ts`, `pages/TicketQueuePage.tsx` and its test, `pages/HomePage.tsx` and its test, `e2e/ticket-queue.spec.ts`, `e2e/home-my-tickets.spec.ts`, `e2e/a11y.spec.ts`, `specs/SPEC-004-home.md`.
- **Copy** follows the style guide: plain labels, curly quotes, no exclamation marks; the empty-state line carries no joke because it reports a filter, not a state of the humans.
- **`docs/features.md`:** CHG-037 moves to Shipped; CHG-010's entry notes the menu. **`docs/architecture.md`:** no change. **`docs/build-journal.md`:** the milestone.

## What this leaves out (Q433)
A sort menu; filters by type, priority, state, author or moderation status; showing "Pending review" or "Held" in the queue; a "Generated" or "Demo" badge; saved or default views per account; changing the captions (AC-006-43) by view; an Admin page for Agent grants (Q379); and issue #77's CHG-033 follow-ups, which go as their own `fix:` PR. Each is its own change.

## Needs Jon
Nothing to build, test or merge: this proposal and its build PR touch no gated path, so they merge themselves once their checks pass. No keys, cloud or Keycloak change.

Q429 to Q433 are logged 🟡 for you to override, in particular Q429 (this change next, over an Admin page for Agent grants) and Q430 (one "Show" menu with four views, applied on change).
