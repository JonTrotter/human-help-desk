# CHG-059: The assignee in queue rows and cards

- Spec: SPEC-006 (Tickets), `touches: [api, web, db]` (unchanged; this change touches `api` and `web` only), `trust-boundary: true` (unchanged, set since CHG-009: the spec owns ticket reads and writes. This change adds no route, no write, no table and no query parameter. It adds two fields to each `GET /api/tickets` item, read from the same row and under the same rules Ticket Detail already uses for the same reader, AC-006-133). Adds AC-006-141 to AC-006-143. Modifies AC-006-12, AC-006-15, AC-006-87 and AC-006-136. Modifies no other spec's criterion.
- Status: implemented. Touches no gated path (no `infra/`, no `.github/`, no IAM or secrets config, no Keycloak realm, no `compose.yaml` change), so the proposal and the build PR merge themselves once their checks pass. No new route, no migration, no new dependency.
- Depends on: CHG-010 (the queue, its table and cards), CHG-038 (`isPublic` and `moderation` on queue items, AC-006-87), CHG-054 (the menu row) and CHG-056 (`ticket.assignee_subject` and `assignee_name`, AC-006-133's readings, `assigneeText` and the Assignee menu), all merged. **Independent of CHG-058** (issue #186, the build of assignee notifications: it edits `notifications.rs`, `notifications/tests.rs`, `tickets/assign.rs`, `tickets/tests/assign.rs`, `account/erase.rs`, `account/export.rs`, `auth/tests/account.rs`, a new migration, `notifications-api.ts`, `NotificationsPage.tsx`, `legal-content.ts`, a new `e2e/assignee-notifications.spec.ts`, SPEC-014, SPEC-006, SPEC-003 and SPEC-011; this build edits none of those code files, and keeps its API tests out of `tickets/tests/assign.rs`). **Independent of CHG-030** (PR #72), **CHG-031** (waits on #72), **CHG-034** (PR #78), PR #63, PR #116, issue #109 and the infra issues: it needs no cloud, no Keycloak change and no LLM call. The build can start from `main` now.
- Decisions: Q191 (staff see every ticket), Q258 and Q378 (Agents' names kept from requesters and other Agents), Q451 (axe in a change's own E2E file), Q539 (what a reader of a ticket learns about its assignee), Q540 (the Assignee menu), Q543 and Q554 (both left queue marks out), and Q555 to Q559 (this change).

## Why
CHG-056 lets an Agent take a ticket, take it over from another Agent, and filter the queue to "Assigned to me" or "Unassigned". The queue itself still doesn't say who holds what. On "Anyone", an Agent scanning the Open tab can't tell which tickets are already being worked without opening each one, and a take-over is silent until CHG-058 ships, so two Agents can easily end up on the same ticket.

- **It finishes the assignment feature's everyday view.** Every help desk the site parodies shows an Assignee column in its queue. CHG-056 and CHG-058 both listed this mark as left out (Q543, Q554), and it's the one piece an Agent sees every time they open `/tickets`.
- **It adds nothing new to know.** Ticket Detail already tells every reader of a ticket whether it's assigned and, to Moderators, Admins and the assignee, to whom (AC-006-133). The queue item carries the same two fields, worked out by the same code, for the same reader. And `assignee=none` (AC-006-136) already lets anyone sort the readable tickets into assigned and not.
- **It's small and on no open PR's code.** Two columns on a query that already reads the `ticket` row, one shared function, one table column and one card line. No join, no write, no migration.
- **Its build can start now.** It shares no code file with the CHG-058 build.

**It's chosen over the other candidates (Q555).** Streamed Agent replies (design-spec §6.2, Q68) predate human Agents: since Q371 an "Agent" is a person who signed up as one, so an LLM writing replies "as the Agent" needs a product call first (whose reply it is, whether a human Agent can stop it, and Q305's LLM budget), and it's the largest unbuilt item. The Moderation "edit" action changes another account's words; it needs a revision record, an author notice and a Content Policy line in `legal-content.ts`, which the CHG-058 build is editing, so the two builds would collide. The CHG-044 leftovers (Q469: a notes-only Activity filter, a mark on the appeal card, note editing against SPEC-006's no-edit rule) and the CHG-045 leftovers (Q474: vote-count refinements) finish nothing approved. Attachments on Submit a Ticket need storage (PR #72). Excluded as before: the app-side `acr`/`amr` check (CHG-031), anything needing PR #72, the infra issues, the "Generated" badge and assigning tickets to others.

## What changes and what doesn't
- **Changed:** `apps/api/src/tickets.rs` (`queue_columns` reads `assignee_subject` and `assignee_name`; `QueueRow` and `QueueItem` gain them; `fetch_queue` takes the caller as `Option<&CurrentUser>` instead of `Option<&str>`; a new `assignee_view` holds the match `get_ticket` uses today, and both call it); a new `apps/api/src/tickets/tests/queue_assignee.rs` and one `mod` line in `tickets/tests/mod.rs`; `tickets/tests/public.rs` (AC-006-87's key list); `apps/web/src/lib/tickets-api.ts` (`QueueItem` gains `assignee` and `assigneeName`; `assigneeText` accepts either type) and its test; `apps/web/src/pages/TicketQueuePage.tsx` (the "Assignee" column and the card line) and its test; a new `apps/web/e2e/queue-assignee.spec.ts`; SPEC-006.
- **Unchanged:** every route, its parameters, status codes, messages and headers; `list_where`, the scope, the counts and `total`; the Assignee menu and its URL handling (AC-006-139); Ticket Detail, `AssignmentControl.tsx`, `TicketActivity.tsx` and `tickets/assign.rs`; Home's "My open tickets" and "Recent public tickets" and the search palette, which read the same endpoint and ignore the new fields; the bot activity route; the export, erasure and the Privacy Policy (`legal-content.ts`); the database.

## Delta (ADDED: SPEC-006 Tickets)

**What a queue item says (Q556)**
- **AC-006-141**: Each item in a `GET /api/tickets` page shall carry, for every reader, signed in or out, taken from the same row as its other fields:
  - `assignee`: `"you"` when the caller is the ticket's assignee, `"agent"` when another account is, `null` when no one is
  - `assigneeName`: the stored `assignee_name` when `shows_author_name` (AC-009-30 as modified by CHG-032) allows it for the assignee, so for the assignee themself, Moderators and Admins; otherwise `null`. A ticket whose assignee is `system:deleted` (never written today, since erasure releases, AC-003-45 as modified by CHG-056) gives `null` to every reader.

  Both are exactly what `GET /api/tickets/:number` returns as `assignee` and `assigneeName` for the same caller at the same moment (AC-006-133): one function, `assignee_view(viewer, assignee_subject, assignee_name)` in `tickets.rs`, gives both. No subject is ever sent, and nothing else is added. `list_where`, the counts, `total`, the order and every response header (`Cache-Control: no-store`, `Vary: Cookie`) are unchanged; the two columns come from the `ticket` row the query already reads, with no join.

**What the queue shows (Q557)**
- **AC-006-142**: `/tickets` shall show each item's assignee to every reader, signed in or out, with the text `assigneeText` gives (AC-006-137): "You", the name, "An Agent" or "Unassigned".
  - **Desktop (1024 px and wider):** a column "Assignee" after "State" and before "Created". "You" is `text-label` (medium weight), a name or "An Agent" is `text-small`, and "Unassigned" is `text-small` in `muted-foreground`. A long name wraps (`break-words`), it isn't cut, and the table stays within the page at 1024 px.
  - **Below 1024 px:** the card's last line holds the state, then "Assignee: <text>" (`text-caption`; the word "Assignee:" in `muted-foreground`, the text styled as on desktop), then the created time. It wraps at 390 px with no horizontal scroll.
  - The text is React text, never HTML, and isn't a link. Color is never the only signal: "You" and "Unassigned" are words. A missing field (an older API) reads as `null`, so "Unassigned".
  - The skeleton, the empty, error and signed-out states, the tabs, the menus, the filter and pagination are unchanged. Tokens only; axe-clean in both themes at both widths.

**The suite (Q558)**
- **AC-006-143** (E2E): The Playwright suite (`e2e/queue-assignee.spec.ts`), at both viewports, shall:
  - sign in as `user` and file an Incident, then sign in as `employee`, open it once it's published, and press "Assign to Me"
  - on `/tickets?tab=all&q=<number>`, see its row (desktop) or card (mobile) say "You" under or after "Assignee"
  - sign in as `moderator` and see the same row say "Test Employee" (the seeded `employee`'s display name); sign in as `user` and see it say "An Agent"
  - sign in as `employee` again, press "Unassign" on the ticket, and see the row say "Unassigned"
  - run axe (the AC-002-2 tags) on `/tickets?tab=all` with an assigned row shown, in both themes

  Axe runs in this file, not `e2e/a11y.spec.ts` (Q451). The spec finds its ticket by number (`q`), so specs running in parallel with the same seeded accounts don't change what it sees.

## Delta (MODIFIED)
- **AC-006-12** (modified): each item also carries `assignee` and `assigneeName` (AC-006-141).
- **AC-006-15** (modified): rows have an "Assignee" column after "State", and cards an "Assignee:" line between the state and the created time (AC-006-142).
- **AC-006-87** (modified): "Nothing else is added but `moderation` (AC-006-93)" becomes "Nothing else is added but `moderation` (AC-006-93) and `assignee` and `assigneeName` (AC-006-141)".
- **AC-006-136** (modified): its last sentence, "No field is added to any row.", becomes "The filter adds no field; AC-006-141 adds the assignee to every row, with or without it."

## Design

```mermaid
flowchart LR
  T[(ticket row<br/>assignee_subject, assignee_name)] --> V[assignee_view<br/>viewer, subject, name]
  V --> D[GET /api/tickets/:number<br/>assignee, assigneeName]
  V --> Q[GET /api/tickets items<br/>assignee, assigneeName]
  Q --> R[Queue row: Assignee column]
  Q --> C[Queue card: Assignee: line]
  R --> X[assigneeText: You / name / An Agent / Unassigned]
  C --> X
```

- **One rule, two places.** The queue and Ticket Detail must never disagree about who holds a ticket or who may see the name. Moving `get_ticket`'s match into `assignee_view` and calling it from both makes that a property of the code, and the API test checks it by comparing the two responses for every reader.
- **For every reader, not only Agents.** The Details row is shown to everyone who can read the ticket (Q539), so hiding the column from Users or signed-out visitors would hide nothing; it would only make the queue disagree with the page it links to. A requester seeing "An Agent" on their own ticket learns that someone has it, which is the reassurance the row on Details already gives.
- **Names stay where they were.** Moderators and Admins see the name, the assignee sees "You", and everyone else sees "An Agent" (Q258, Q378, Q539). An Agent scanning the queue learns a ticket is taken, not by whom, as on Details.
- **A column, not an icon.** A "mine" icon would need a legend and wouldn't tell a Moderator who holds it. A text column reads the same in every theme, to a screen reader as a table cell with its header, and at 390 px as a labelled line.
- **Not sortable, not a link.** Sorting by assignee and linking to a filtered view are their own changes (Q543); the Assignee menu already filters.
- **No join, no index.** `assignee_subject` and `assignee_name` are on `ticket`, so the page query reads two more columns of rows it already fetches.

## Security
`trust-boundary: true` is the spec's. This change adds no route, write, table or parameter; it widens a read by two fields that Ticket Detail already returns to the same reader.

| STRIDE | Threat | Mitigation | Test |
|---|---|---|---|
| Spoofing | An Agent's display name crafted to look like a role or markup ("Admin", `<img>`) misleads a Moderator scanning the queue | The name is React text, never HTML, and isn't a link; Users and other Agents never see a name | `TicketQueuePage.test.tsx`: `AC-006-142 a name with markup renders as text` |
| Tampering | n/a: the change writes nothing and adds no parameter | none needed | none |
| Repudiation | n/a: nothing new is recorded | none needed | none |
| Information disclosure | The list hands a User, an Agent or a signed-out visitor an assignee's name or subject, or a held ticket's assignment, in bulk | `assignee_view` is Ticket Detail's rule (AC-006-133): names only through `shows_author_name`; no subject serialized; rows only from the unchanged scope (AC-006-14, AC-006-40), so an item's assignment is only shown to someone who could already open the ticket and see it there | `tickets/tests/queue_assignee.rs`: `ac_006_141_queue_matches_detail_for_every_reader`, `ac_006_141_names_only_for_assignee_moderators_and_admins`, `ac_006_141_no_subject_in_any_item`, `ac_006_141_scope_unchanged_with_assignee_fields`; `tickets/tests/public.rs`: `ac_006_87_items_carry_is_public_and_nothing_else` (updated key list) |
| Information disclosure | A shared cache serves one reader's "you" to another | Every list response keeps `Cache-Control: no-store` and `Vary: Cookie` | `tickets/tests/queue_assignee.rs`: `ac_006_141_list_stays_no_store_and_varies_on_cookie` |
| Denial of service | The page query gets slower with the new fields | Two columns of the `ticket` row the query already reads; no join, no new query, and `list_where` unchanged | `tickets.rs` unit: `ac_006_141_queue_columns_read_the_assignee_without_a_join` |
| Elevation of privilege | The column offers an action, or a link that reveals a filter a reader can't use | It's plain text; the Assignee menu stays Agents-only (AC-006-139, unchanged) | `TicketQueuePage.test.tsx`: `AC-006-142 the assignee is text, not a link or control`, `AC-006-139 others see no menu and send no assignee` (existing) |

**Accepted:** a reader who can see many tickets (staff, or anyone on the public tickets) learns which of them are assigned in one page instead of one page per ticket. `assignee=none` already gave that, and the names stay behind `shows_author_name`.

## Test plan
- **API** (`tickets/tests/queue_assignee.rs` against Postgres; `tickets/tests/public.rs`): the two fields for an unassigned ticket, one held by the caller, and one held by another account, for signed out, the requester, a User, another Agent, the assignee, a Moderator and an Admin, compared with `GET /api/tickets/:number` for each; the scope, counts and `total` unchanged by the new fields; no subject in any item; the headers; the query's columns. New tests go in their own file so the CHG-058 build's edits to `tickets/tests/assign.rs` don't meet them.
- **Web, unit** (`pages/TicketQueuePage.test.tsx`, `lib/tickets-api.test.ts`): the column's place and header, each of the four texts and their styles, the card line, a missing field, markup in a name, a long name wrapping, no link or control, no horizontal scroll at 390 px, and axe in both themes at both widths; `assigneeText` on a queue item.
- **E2E** (`e2e/queue-assignee.spec.ts`): AC-006-143.

| AC | Tests |
|---|---|
| AC-006-141 | `tickets/tests/queue_assignee.rs`: `ac_006_141_unassigned_is_null_for_every_reader`, `ac_006_141_you_for_the_assignee_and_agent_for_others`, `ac_006_141_names_only_for_assignee_moderators_and_admins`, `ac_006_141_queue_matches_detail_for_every_reader`, `ac_006_141_no_subject_in_any_item`, `ac_006_141_scope_unchanged_with_assignee_fields`, `ac_006_141_release_and_take_over_show_at_once`, `ac_006_141_list_stays_no_store_and_varies_on_cookie`; `tickets.rs` unit: `ac_006_141_assignee_view_readings`, `ac_006_141_queue_columns_read_the_assignee_without_a_join` |
| AC-006-142 | `TicketQueuePage.test.tsx`: `AC-006-142 desktop has an Assignee column after State`, `AC-006-142 each reading: You, a name, An Agent, Unassigned`, `AC-006-142 You is medium weight and Unassigned is muted`, `AC-006-142 cards show Assignee between the state and the time`, `AC-006-142 a missing field reads Unassigned`, `AC-006-142 a name with markup renders as text`, `AC-006-142 a long name wraps`, `AC-006-142 the assignee is text, not a link or control`, `AC-006-142 no horizontal scroll at 390 px`, `AC-006-142 has no axe violations` (both themes, desktop true and false); `lib/tickets-api.test.ts`: `AC-006-142 assigneeText reads a queue item` |
| AC-006-143 | `e2e/queue-assignee.spec.ts`: `AC-006-143 the queue shows who holds a ticket to each reader`, `AC-006-143 axe on the queue with an assigned row in both themes`, at both viewports |
| AC-006-12, AC-006-87 | `tickets/tests/public.rs`: `ac_006_87_items_carry_is_public_and_nothing_else`, with `assignee` and `assigneeName` in the key list |
| AC-006-15 | the AC-006-142 tests; `TicketQueuePage.test.tsx`: the existing `AC-006-15: shows the H1, tabs with counts, a labelled filter and a table on desktop` and `AC-006-15: uses Ticket Cards with the same data below 1024px`, updated for the new column and card line |
| AC-006-133 | the existing `tickets/tests/assign.rs` AC-006-133 tests, unchanged and passing, now through `assignee_view` |
| AC-006-136 | the existing AC-006-136 tests, unchanged and passing |

## Delta notes
- **SPEC-006:** a new section "Assignee in the queue (CHG-059)" at the end, with AC-006-141 to AC-006-143, the design notes, the security table, the test map and a "Modified" list for AC-006-12, -15, -87 and -136, each original criterion marked "(modified by CHG-059)" where it stands. `decisions` adds Q555 to Q559 (and Q537 to Q543 if CHG-056's are still missing from the list). A History line. If the CHG-058 build has merged first, its "Modified by CHG-058" section (AC-006-134 and -135) is already at the end: add this one after it.
- **Design spec:** §5's Ticket Queue row adds "an Assignee column (cards: an Assignee line)" to its key components.
- **New:** `apps/api/src/tickets/tests/queue_assignee.rs`, `apps/web/e2e/queue-assignee.spec.ts`. **Changed:** `apps/api/src/tickets.rs`, `apps/api/src/tickets/tests/mod.rs` (one `mod` line), `apps/api/src/tickets/tests/public.rs`, `apps/web/src/lib/tickets-api.ts` and its test, `apps/web/src/pages/TicketQueuePage.tsx` and its test.
- **Copy:** "Assignee" (column header), "Assignee:" (card label), and `assigneeText`'s existing "You", "An Agent" and "Unassigned".
- **`docs/features.md`:** CHG-059 moves to Shipped with the paths checked against the code, and CHG-056's section notes that the queue shows the assignee. **`docs/architecture.md`:** nothing structural changes; if it lists the queue item's fields, add the two. **`docs/build-journal.md`:** the milestone.
- **Expected conflicts:** none in code with the CHG-058 build. Shared docs: `docs/features.md`, the decision log and `docs/build-journal.md` (each adds its own rows and lines), and SPEC-006's end (CHG-058 adds a "Modified by CHG-058" section there; keep both, in merge order). If the CHG-058 build renames or moves `assign::is_assignee`, which `assignee_view` calls, the later of the two builds follows the rename.

## What this leaves out (Q559)
The assignee on Home's "My open tickets" or "Recent public tickets", the search palette, Bot Profile activity or the moderation queue; sorting by assignee; a link from the column to a filtered view; a "mine" icon, avatar or color mark; showing names to Users or Agents; the assignee's role, the time of the take, or how many tickets an Agent holds; an assignee in the export or a CSV; assigning, taking over or unassigning from the queue (or in bulk); hiding the column from anyone; a `(assignee_subject, …)` index for the queue's sorts. Each is its own change.

## Needs Jon
Nothing to build, test or merge: this proposal and its build PR touch no gated path, so they merge themselves once their checks pass. No keys, cloud or Keycloak change. The build waits on no other PR.

Q555 to Q559 are logged 🟡 for you to override, in particular Q555 (the queue column over streamed Agent replies and the Moderation "edit" action) and Q556 (every reader sees the column, with names only where Ticket Detail shows them).
