# CHG-058: Notifications for the assignee

- Spec: SPEC-014 (Notifications), `touches: [api, web, db]`, `trust-boundary: true` (set since CHG-051; this change sits on it because it widens a cross-account read, the feed, to tickets other people wrote, stores which account held a ticket before it was taken over, and widens the id pattern a write route accepts). Adds AC-014-11 to AC-014-16. Modifies AC-014-1, AC-014-2, AC-014-4, AC-014-6, AC-014-8 and AC-014-9; SPEC-006's AC-006-134 and AC-006-135 (as added by CHG-056); SPEC-003's AC-003-41 and AC-003-45; SPEC-011's AC-011-5. Modifies no SPEC-002 criterion.
- Status: implemented. Touches no gated path (no `infra/`, no `.github/`, no IAM or secrets config, no Keycloak realm, no `compose.yaml` change), so the proposal and the build PR merge themselves once their checks pass. One migration; no new route; no new dependency (the new icon is Lucide's `UserMinus`, already installed).
- Depends on: CHG-051 (the computed feed, its routes, `notification_read`, the bell and `/notifications`), PR #175 (issue #167's fix: marks no longer prune, the hourly prune; merged), CHG-050 (state changes and their capacities), CHG-033 (export and erasure), and **CHG-056 (PR #182, the build of self-assignment), still open when this was written**. This change reads CHG-056's `ticket.assignee_subject` and `ticket_assignment_change`, adds a column to that table, and edits CHG-056's `tickets/assign.rs`, `account/erase.rs` and `lib/legal-content.ts` hunks. It's specced against #182's branch (`factory/CHG-056`) and `changes/CHG-056-staff-assignment/proposal.md` on `main`. **The build must start only after PR #182 merges**, from a `main` that has it. This proposal edits only docs. **Independent of CHG-057** (issue #181, branch `factory/CHG-057`: `AppShell.tsx`, `AccountMenu.tsx`, `SettingsPage.tsx`, `App.tsx`, `AccountPages.tsx`, `lib/theme.ts`, `AccountTypePage.tsx`, `LegalPage.test.tsx` and E2E helpers; the build edits none of them, and the bell in `AppShell.tsx` is untouched). **Independent of CHG-030** (PR #72), **CHG-031** (waits on #72), **CHG-034** (PR #78), PR #63, PR #116 and the infra issues: it needs no cloud, no Keycloak change and no LLM call.
- Decisions: Q89 (Moderators out of character), Q154 (no telemetry), Q266 (the Privacy Policy stays true), Q290 (the edge limit), Q371 (Agent is self-serve), Q378 (Agents' names kept from requesters), Q451 (axe in a change's own E2E file), Q485 (internal notes, verdicts and Agent access never notify), Q506, Q508 and Q515 (staff notifications need assignment), Q509 (the computed feed), Q536 (#167's prune), Q537 to Q543 (CHG-056; Q543 left this out), and Q549 to Q554 (this change).

## Why
CHG-051 told requesters and authors what happened to their things and left staff out: "Staff get nothing for tickets they've worked: without assignment (Q506) there's no rule for which Agent a requester's reply is for" (SPEC-014, Design). CHG-056 adds that rule, an assignee, and Q543 left "notifications to the assignee" for the next slice. Today an Agent who presses "Assign to Me" has to keep opening the ticket to see whether the requester answered.

- **It's what assignment is for.** On every help desk the site parodies, the assignee hears when the requester replies. Without it, "Assign to Me" only files the ticket under a filter.
- **It closes a gap CHG-056 opened.** CHG-056 lets any Agent take a ticket over from another. The Agent who lost it isn't told, and finds out only when the ticket drops out of "Assigned to me".
- **It's small and on known ground.** It adds three parts to the feed's one query, one item kind, one column and two sentence variants. Routes, polling, read marks, the prune, the bell and the page all stay as they are.
- **Its files are free.** PR #175 has merged, so `notifications.rs` and `notifications-api.ts` are open again. The CHG-057 build touches none of this change's files. The only wait is PR #182, which creates the table this reads.

**It's chosen over the other candidates (Q549).** The other slices Q543 left out are an assignee mark in queue rows (it edits `TicketQueuePage.tsx` and the row layout, which #182 is still changing, and helps less than being told) and assigning to someone else (it needs an account picker that would show every self-serve Agent's name to every other, Q371). The CHG-044 leftovers (Q469) and CHG-045 leftovers (Q474) finish nothing approved and unblock nothing. Excluded as before: the app-side `acr`/`amr` check (CHG-031), anything needing PR #72, the "Generated" badge, issue #109 and the infra issues.

## What changes and what doesn't
- **Changed:** a new migration `apps/api/migrations/20261225000001_assignee_notifications.sql`; `apps/api/src/notifications.rs` (`FEED`'s three new parts, the item's `assigned` and `by` fields, `is_item_id` and `parse_ids`) and `notifications/tests.rs`; `apps/api/src/tickets/assign.rs` (a `take` stores `from_subject`) and `tickets/tests/assign.rs`; `apps/api/src/account/erase.rs` (one step) and `account/export.rs` (one `notIncluded` line), and `auth/tests/account.rs`; `apps/web/src/lib/notifications-api.ts` (the item type) and its test; `apps/web/src/pages/NotificationsPage.tsx` (the sentences, the icon, the empty-state line) and its test; `apps/web/src/lib/legal-content.ts` and its test; a new `apps/web/e2e/assignee-notifications.spec.ts`; SPEC-014, SPEC-006, SPEC-003 and SPEC-011.
- **Unchanged:** the four notification routes, their checks, limits, caps (50 items, 100 counted, 500 per "Mark all as read"), headers and logging; the requester and author parts of the feed; `notification_read`'s columns, the prune and `PRUNE_BATCH`; the bell (`NotificationBell.tsx`, `AppShell.tsx`) and its polling; who may assign, the assignee route's checks, limits and responses, `assignee` and `assignmentChanges` on `GET /api/tickets/:number`, and the queue filter; Ticket Detail, Activity and the queue; `main.rs`, `auth.rs`, `App.tsx` and `e2e/notifications.spec.ts`.

## Delta (ADDED: SPEC-014 Notifications)

**What the assignee hears (Q550)**
- **AC-014-11**: `feed(subject)` (AC-014-1) shall also give the account the rows below. "A ticket you hold" is a `ticket` whose `assignee_subject` equals the caller's subject (plain equality), whose `author_subject` isn't the caller's, and whose `moderation_status` is `published`. "Since you took it" means strictly after the time of the ticket's latest `ticket_assignment_change`, which, while you hold the ticket, is your own `take`; an event with exactly that time isn't an item. `by` is `"agent"` for every actor or author who isn't the requester: only the requester and accounts holding `employee` can reply to or change the state of another account's ticket (AC-006-20, AC-006-112), so a Moderator or Admin who does is acting as an Agent.

  | Kind | Source row | Included when | `at` | `assigned` | `by` |
  |---|---|---|---|---|---|
  | `state` | `ticket_state_change` | on a ticket you hold, since you took it, and its `actor_subject` isn't yours | its `created_at` | `true` | `"requester"` when `actor_subject` is the ticket's `author_subject`, otherwise `"agent"` |
  | `reply` | `ticket_reply` | on a ticket you hold, since you took it, `internal` false, `moderation_status` `published`, and its `author_subject` isn't yours | its `created_at` | `true` | `"requester"` when `author_subject` is the ticket's, otherwise `"agent"` |
  | `assignment` | `ticket_assignment_change` | `action` is `take`, its `from_subject` (AC-014-12) is yours, and its `actor_subject` isn't | its `created_at` | `false` | none |

  The 30-day cut applies to every row. The assignee rows are about tickets you hold *now*: once you release a ticket, someone takes it over, or moderation pulls it, its `state` and `reply` items leave your feed, as an item leaves when its source row goes. The `assignment` item stays for its 30 days. The requester's and author's rows (AC-014-1) are unchanged and carry `assigned` `false`. A row is never in a feed twice: an assignee is never the ticket's author (AC-006-132), and the assignee parts also require `author_subject` to differ from the caller's.
  - Never items for the assignee: internal notes (Q485), Moderator decisions on the ticket or its replies, scripted events, classifier verdicts, replies still `pending` or `held`, the assignee's own actions, a `release` (by anyone, including erasure's), and anything from before the take.
  - Demo and generated tickets can't be assigned (AC-006-134, step 9), so they reach no assignee's feed. `system:` subjects are never `assignee_subject` or a real `from_subject`, so they're never recipients.

**What's stored (Q551)**
- **AC-014-12**: One migration, safe to replay (AC-001-18), shall:
  - add `ticket_assignment_change.from_subject`, nullable text: for a `take`, the subject of the account that held the ticket just before it (`null` when it was unassigned); for a `release`, always `null`
  - fill it for existing rows: each `take` whose previous change on the same ticket (by `created_at`, then `id`) is a `take` gets that change's `actor_subject`; every other row stays `null`
  - add a partial index on `ticket_assignment_change (from_subject, created_at)` where `from_subject` isn't null
  - replace `notification_read`'s `item_kind` check with one allowing `state`, `reply`, `decision` and `assignment` (`DROP CONSTRAINT IF EXISTS notification_read_item_kind_check`, then add it again under the same name; the builder confirms the name against the schema)

  The assignee route (AC-006-134 as modified) writes `from_subject` from the `assignee_subject` it reads under the ticket's row lock. Erasure turns the account's `from_subject` into `system:deleted` (AC-003-45 as modified). Nothing else writes the column, and no response carries it.

**What the API sends (Q552)**
- **AC-014-13**: Every item from `GET /api/notifications` (AC-014-2) shall carry `"assigned"`: `true` for an AC-014-11 `state` or `reply` row, `false` otherwise. An item with `assigned` `true` also carries `"by"`: `"requester"` or `"agent"`. An `assignment` item is `{ "id": "assignment:<id>", "kind": "assignment", "ticketNumber", "at", "unread", "assigned": false }`. Items keep AC-014-2's order, with `assignment` last on a tie of `at`: `decision`, `state`, `reply`, `assignment`, then source `id` descending. `unread` (in both routes) counts the new rows like any other. Still no name, subject, email, note, summary or body in any response: `by` is one of two fixed words.
- **AC-014-14**: `POST /api/notifications/read` (AC-014-4) shall accept ids matching `^(state|reply|decision|assignment):[1-9][0-9]{0,18}$`; everything else about it, and about `read-all` (AC-014-5), is unchanged. Marks are still inserted only for items in the caller's feed at that moment, so a mark on an `assignment:<id>` that isn't the caller's is skipped with the same `200`.

**The page and the suite (Q552, Q553)**
- **AC-014-15**: The Notifications page (AC-014-8) shall give the new items these sentences, with the ticket number in `text-mono`, as React text:

  | Item | Sentence |
  |---|---|
  | `state`, `assigned`, `by` `requester` | "The requester changed <number> to <stateLabel(toState)>. It's assigned to you." |
  | `state`, `assigned`, `by` `agent` | "Another Agent changed <number> to <stateLabel(toState)>. It's assigned to you." |
  | `reply`, `assigned`, `by` `requester` | "The requester replied to <number>. It's assigned to you." |
  | `reply`, `assigned`, `by` `agent` | "Another Agent replied to <number>. It's assigned to you." |
  | `assignment` | "Another Agent took over <number> from you." |

  The `assignment` icon is Lucide's `UserMinus` (`aria-hidden`); assigned `state` and `reply` items keep their kind's icons. An item of an unknown kind or `by` (a newer API) gets "Something happened on <number>." with the `Bell` icon, so the page never breaks. The empty state's second line becomes "When an Agent replies to your ticket or changes its state, a Moderator decides on something you wrote, or something happens on a ticket assigned to you, it shows up here." Every other part of AC-014-8 and AC-014-9 is unchanged, including axe in both themes at both widths, now with an assigned item and an `assignment` item in the list.
- **AC-014-16** (E2E): The Playwright suite (`e2e/assignee-notifications.spec.ts`), at both viewports, shall:
  - create two fresh accounts (`createFreshAccount`, both deleted afterwards): a requester, and an Agent who chooses "Agent" at first sign-in (as `e2e/account-type.spec.ts` does), so no other spec can add to either feed
  - sign in as the requester and file a ticket with a unique summary; sign in as the fresh Agent, open it once it's published, and press "Assign to Me"
  - sign in as the requester, add a reply and press "Mark Resolved"
  - sign in as the fresh Agent, see the bell named "Notifications, 2 unread", open `/notifications`, and see "The requester replied to <number>. It's assigned to you." and "The requester changed <number> to Resolved. It's assigned to you.", each "New"
  - sign in as the seeded `employee`, open the ticket and press "Assign to Me" (a take-over)
  - sign in as the fresh Agent: see "Another Agent took over <number> from you." marked "New", and the two assigned items gone; activate it and land on the ticket, which reads "An Agent" in Details
  - run axe on `/notifications` with the assigned items and with the `assignment` item, in both themes

  Axe runs in this file, not `e2e/a11y.spec.ts` (Q451).

## Delta (MODIFIED: SPEC-014 Notifications)
- **AC-014-1** (modified): the feed also holds AC-014-11's rows. "No `system:` subject is ever a recipient" still holds.
- **AC-014-2** (modified): items carry `assigned` and, when it's `true`, `by`; `kind` may be `assignment`; the tie order ends with `assignment` (AC-014-13).
- **AC-014-4** (modified): the id pattern adds `assignment` (AC-014-14).
- **AC-014-6** (modified): `notification_read.item_kind` also allows `assignment` (AC-014-12). Its read rows are pruned and erased like the others.
- **AC-014-8** (modified): the sentence table and icons add AC-014-15's rows. "An Agent names no one" extends to "Another Agent" and "The requester": a role, never a person.
- **AC-014-9** (modified): the empty state's second line is AC-014-15's.

## Delta (MODIFIED: SPEC-006 Tickets, as added by CHG-056)
- **AC-006-134** (modified): a `take` inserts its change with `from_subject` set to the ticket's `assignee_subject` read under the row lock in step 8 (`null` when it had none); a `release` inserts `null`. No step, status, message or response body changes.
- **AC-006-135** (modified): `ticket_assignment_change` also has `from_subject` and its partial index (AC-014-12). It's never serialized.

## Delta (MODIFIED: SPEC-003 Identity)
- **AC-003-41** (modified): `notIncluded`'s notifications line becomes "Your notifications, which are worked out from your tickets, the tickets assigned to you, and other people's replies and changes. Read them on the site." `ticketAssignmentChanges` stays the changes the account made, without `from_subject`: who held a ticket before you took it over is someone else's data.
- **AC-003-45** (modified): erasure also sets `from_subject` to `system:deleted` wherever it's the account's subject, after the CHG-056 steps. Each row keeps its shape, and the erased account's `assignment` items go with its feed.

## Delta (MODIFIED: SPEC-011 Legal)
- **AC-011-5** (modified): the Privacy Policy says:
  - in the notifications statement, after its first sentence: "If a ticket is assigned to you, you also see when the requester or another Agent replies to it or changes its state, and when another Agent takes it over from you."
  - in CHG-056's assignment visibility statement, at its end: "If you take over a ticket from another Agent, they're told that an Agent took it over, never who."
  - in "We also store what you write and when": CHG-056's "…and when you assign a ticket to yourself or unassign it" gains "(if you take one over, we also store which account held it before)"
  - in the deletion statement, after CHG-056's sentence: "Records of tickets taken over from you no longer point to your account."

  "Notifications: only you. They say what happened and to which ticket, never who did it." stays true and unchanged. The `updated` date moves to the build's date.

## Design

```mermaid
flowchart LR
  bell["Bell / Notifications page"] -- "GET /api/notifications(/count)" --> feed["feed(subject)"]
  feed --> mine["your tickets, replies, notes (CHG-051, unchanged)"]
  feed --> held["tickets you hold now (ticket_assignee index): state changes and published replies by others since your take"]
  feed --> over["takes with from_subject = you (new partial index)"]
  route["POST /api/tickets/:number/assignee (take)"] -- "from_subject = assignee read under the row lock" --> over
```

- **Who hears what.** The assignee is told what other people did on the ticket they're working: the requester's replies and state changes (the point of the slice, Q508 and Q515), and another Agent's, since two Agents on one ticket should know about each other. The ticket's own moderation decisions stay with its author: the assignee can't act on them, and a takedown already removes the ticket from their feed. Internal notes stay out, as Q485 decided for everyone; a note-only staff channel is a later choice.
- **About tickets you hold now.** The feed is computed (Q509), and "tickets you hold" is one indexed lookup on CHG-056's `ticket_assignee` index. Keeping items after you've let a ticket go would need every interval you ever held it, a scan of all your takes on every poll. Letting them go matches the rest of the feed, where an item leaves with its source. The cost is that unread items about a ticket you released vanish with it. You chose to let it go, and the ticket itself still shows everything.
- **Only since your take.** Taking a busy ticket over shouldn't flood you with 30 days of other people's history. The cutoff is the ticket's latest assignment change, read through CHG-056's `(ticket_number, created_at, id)` index. While you hold the ticket, that's your own take.
- **A stored `from_subject` for take-overs.** "Taken over from you" needs the account that held the ticket before. It can be worked out from the previous change, but only by scanning every take you ever made on each poll. One nullable column, written under the row lock the route already holds and backfilled once, turns it into one index range. It holds nothing new: Moderators and Admins can already read who held a ticket from Activity.
- **Published tickets only.** A ticket moderation has pulled may not be readable by its assignee, so the held-ticket parts require `published`. The feed never says more about a ticket than its holder could read on the page.
- **Roles, never names.** "The requester" and "Another Agent" follow Q378 and CHG-051's "An Agent". The taker's name stays off the item: other Agents see "An Agent" on Ticket Detail (Q539), so the notification can't say more. `by` is computed from the subjects in SQL, and no subject leaves the server.
- **Same item ids, one new kind.** A requester's reply that reaches the assignee is the same `reply:<id>` a requester would get on their own ticket, so read marks, the 50-id route and the prune work as they are. Only the `assignment` kind is new, which is why the read-mark check and the id pattern widen.

## Security
`trust-boundary: true`. The feed now reads tickets the caller didn't write, a new column stores another account's subject, and the mark route accepts a new id kind.

| STRIDE | Threat | Mitigation | Test |
|---|---|---|---|
| Spoofing | A cross-site page marks an Agent's assignee items read | Unchanged: same-origin `Origin` first on both mark routes (AC-014-4) | `notifications/tests.rs`: the existing `ac_014_4_cross_origin_is_403_before_anything_else`, `ac_014_5_cross_origin_is_403` |
| Tampering | A caller marks another account's `assignment` items read, or fills `notification_read` with made-up `assignment` ids | Marks only for ids in the caller's own feed, computed in the same transaction (AC-014-14); 50 ids and 4 KiB per request, unchanged | `notifications/tests.rs`: `ac_014_14_assignment_ids_are_accepted_and_marked`, `ac_014_14_other_accounts_assignment_ids_are_skipped` |
| Tampering | A take writes a `from_subject` the caller chooses, or one that races another take | The body has no such field; it's read from `assignee_subject` under `SELECT … FOR UPDATE`, after the stale check (AC-006-134 steps 8 and 11) | `tickets/tests/assign.rs`: `ac_006_134_take_over_stores_the_previous_holder`, `ac_006_134_take_of_unassigned_and_release_store_no_previous_holder`, `ac_006_134_concurrent_takes_store_the_holder_each_one_replaced` |
| Repudiation | An Agent denies being told about a take-over | Not applicable: a notification records nothing about its reader. The take is recorded with its actor (CHG-056). | none |
| Information disclosure | The assignee learns a name, a subject, a note, a held reply or a pulled ticket; the previous holder learns who took over | Fixed fields only; `by` is a fixed word; held, pending and internal rows excluded; held-ticket parts need `published`; no name or subject in the `assignment` item | `notifications/tests.rs`: `ac_014_11_internal_notes_held_replies_and_decisions_are_not_assignee_items`, `ac_014_11_pulled_tickets_give_no_assignee_items`, `ac_014_13_no_name_or_subject_in_assignee_or_assignment_items` |
| Information disclosure | Someone who doesn't hold the ticket (another Agent, a requester, a former holder) gets its assignee items | The held-ticket parts match `assignee_subject` to the caller by plain equality, and only items since the latest change count; a former holder's items go when the ticket does | `notifications/tests.rs`: `ac_014_11_only_the_current_assignee_gets_held_ticket_items`, `ac_014_11_items_from_before_the_take_are_not_items`, `ac_014_11_releasing_or_being_taken_over_drops_held_ticket_items` |
| Information disclosure | An erased account's subject stays in `from_subject` | Erasure rewrites it to `system:deleted` (AC-003-45 as modified); it's never in a response or the export | `auth/tests/account.rs`: `ac_003_45_erasure_anonymizes_from_subject`; `ac_003_41_export_has_no_from_subject` |
| Denial of service | An Agent holding many tickets, or with a long history of takes, slows every count poll | Held-ticket parts start from the `ticket_assignee` partial index and use the changes' `(ticket_number, created_at, id)` index for the cutoff; `assignment` rows come from a new partial index cut at 30 days; the caps (50, 100, 500) and the 30/hour take limit are unchanged | `notifications/tests.rs`: `ac_014_12_migration_replays_and_backfills`, `ac_014_13_caps_hold_with_assignee_items` |
| Elevation of privilege | Notifications give an Agent whose access was turned off a view they shouldn't have | The items name only a published ticket's number, which anyone can read (AC-006-6); a former Agent who still holds a ticket can still release it (CHG-056), so hearing about it is consistent | `notifications/tests.rs`: `ac_014_11_turned_off_holder_still_hears_about_published_tickets` |

**Accepted:** unread assignee items about a ticket you let go, or that was taken over, vanish with it (the `assignment` item says why in the take-over case). An Agent turned off by an Admin keeps hearing about tickets they still hold until they release them, someone takes them over, or the account is erased; that's what Ticket Detail shows them too. The backfill trusts that the previous `take` on a ticket was its holder, which CHG-056's rules guarantee.

## Test plan
- **API** (`notifications/tests.rs`, `tickets/tests/assign.rs`, `auth/tests/account.rs`): each new row kind and its `by`; every exclusion (own actions, notes, held replies, decisions, scripted events, releases, before the take, pulled tickets, demo tickets); only the current holder; items leaving on release and take-over; no duplicates; order and ties; caps; fields and no names; the mark route with `assignment` ids; the migration's replay, backfill and constraint; `from_subject` on take, release and concurrent takes; export and erasure.
- **Web** (`NotificationsPage.test.tsx`, `lib/notifications-api.test.ts`, `lib/legal-content.test.ts`): every new sentence, the icon, the unknown-kind fallback, the empty-state line, the type, the policy statements, and axe in both themes at both widths.
- **E2E** (`e2e/assignee-notifications.spec.ts`): AC-014-16.

| AC | Tests |
|---|---|
| AC-014-11 | `notifications/tests.rs`: `ac_014_11_requester_reply_and_state_change_reach_the_assignee`, `ac_014_11_another_agents_reply_and_state_change_reach_the_assignee`, `ac_014_11_by_is_requester_or_agent`, `ac_014_11_a_moderator_or_admin_with_employee_is_by_agent`, `ac_014_11_take_over_reaches_the_previous_holder`, `ac_014_11_only_the_current_assignee_gets_held_ticket_items`, `ac_014_11_items_from_before_the_take_are_not_items`, `ac_014_11_an_event_at_the_take_time_is_not_an_item`, `ac_014_11_releasing_or_being_taken_over_drops_held_ticket_items`, `ac_014_11_internal_notes_held_replies_and_decisions_are_not_assignee_items`, `ac_014_11_own_actions_releases_and_scripted_events_are_not_items`, `ac_014_11_pulled_tickets_give_no_assignee_items`, `ac_014_11_no_item_appears_twice`, `ac_014_11_older_than_30_days_drops_out`, `ac_014_11_turned_off_holder_still_hears_about_published_tickets` |
| AC-014-12 | `notifications/tests.rs`: `ac_014_12_migration_replays_and_backfills`, `ac_014_12_read_marks_accept_assignment_and_reject_unknown_kinds`; `tickets/tests/assign.rs`: `ac_006_134_take_over_stores_the_previous_holder`, `ac_006_134_take_of_unassigned_and_release_store_no_previous_holder`, `ac_006_134_concurrent_takes_store_the_holder_each_one_replaced` |
| AC-014-13 | `notifications/tests.rs`: `ac_014_13_fields_for_assignee_and_assignment_items`, `ac_014_13_tie_order_ends_with_assignment`, `ac_014_13_unread_counts_assignee_items`, `ac_014_13_caps_hold_with_assignee_items`, `ac_014_13_no_name_or_subject_in_assignee_or_assignment_items` |
| AC-014-14 | `notifications.rs` unit tests: `ac_014_14_is_item_id_accepts_assignment`; `notifications/tests.rs`: `ac_014_14_assignment_ids_are_accepted_and_marked`, `ac_014_14_other_accounts_assignment_ids_are_skipped`, `ac_014_14_read_all_marks_assignee_items` |
| AC-014-15 | `NotificationsPage.test.tsx`: `AC-014-15 every assignee and assignment sentence`, `AC-014-15 the assignment icon`, `AC-014-15 an unknown kind falls back`, `AC-014-15 the empty state mentions assigned tickets`, `AC-014-15 has no axe violations with assignee items` (both themes, both widths); `lib/notifications-api.test.ts`: `AC-014-15 the item type carries assigned and by` |
| AC-014-16 | `e2e/assignee-notifications.spec.ts`: `AC-014-16 the assignee hears the requester's reply and state change`, `AC-014-16 a take-over tells the previous holder and drops their items` (with axe in both themes) |
| AC-014-1, -2, -4, -6, -8, -9 | the existing `notifications/tests.rs`, `NotificationsPage.test.tsx` and `notifications.spec.ts` tests, unchanged except that items now carry `assigned: false` |
| AC-006-134, -135 | the AC-014-12 tests above; the existing `tickets/tests/assign.rs` tests, unchanged |
| AC-003-41, -45 | `auth/tests/account.rs`: `ac_003_41_export_has_no_from_subject`, `ac_003_41_not_included_mentions_assigned_tickets`, `ac_003_45_erasure_anonymizes_from_subject` |
| AC-011-5 | `lib/legal-content.test.ts`: `AC-011-5 the policy says assignees are notified, take-overs name no one, and what's stored and erased` |

## Delta notes
- **SPEC-014:** a new section "Assignee notifications (CHG-058)" at the end, with AC-014-11 to AC-014-16, the design notes, the security table, the test map and a "Modified" list. The Scope's "Out" drops "notifications for staff about tickets they've worked, or for any reply by the requester (needs assignment, Q506)" and adds "notifications for staff about tickets they don't hold, internal notes to the assignee, and telling the requester when an Agent takes their ticket". The Design's "Staff get nothing…" line points to the new section. `decisions` adds Q506, Q537 to Q543 and Q549 to Q554.
- **SPEC-006:** in "Assignment (CHG-056)", a "Modified by CHG-058" list with AC-006-134 and AC-006-135. **SPEC-003** and **SPEC-011:** a new section "Modified by CHG-058" at the end of each, after CHG-056's (and, in SPEC-003, after CHG-057's if its build has merged by then).
- **Copy:** the five sentences, "Something happened on <number>.", and the empty-state line. All plain: notifications state facts (style guide §3).
- **`docs/features.md`:** CHG-058 moves to Shipped with the paths checked against the code, and CHG-051's section notes the assignee rows. **`docs/architecture.md`:** `from_subject` beside CHG-056's table. **`docs/build-journal.md`:** the milestone.
- **Expected conflicts:** the build must wait for **PR #182** (CHG-056's build): it creates `ticket_assignment_change`, `tickets/assign.rs`, the erasure steps and the `legal-content.ts` statements this change extends. Once #182 merges, no open PR edits the build's code files. The CHG-057 build (`factory/CHG-057`) shares no code file; both add a section at the end of SPEC-003 and lines in `docs/features.md` and `docs/build-journal.md`, where each keeps its own. This proposal may meet #182 and the CHG-057 build in `docs/features.md`; keep every change's Shipped status.

## What this leaves out (Q554)
Telling the requester when an Agent takes or releases their ticket; telling an assignee about internal notes, Moderator decisions on the ticket, scripted events or a takedown; keeping assignee items after you let a ticket go; notifying Agents about tickets they don't hold, or every Agent about new tickets; telling an Agent when an Admin turns Agent off (Q485); naming the requester or the other Agent; grouping several replies on one ticket into one item; email, push or any outside delivery; notification preferences or muting a ticket; a "Notifications" filter for assigned items; an assignee mark in queue rows; assigning to someone else. Each is its own change.

## Needs Jon
Nothing to build, test or merge: this proposal and its build PR touch no gated path, so they merge themselves once their checks pass. No keys, cloud or Keycloak change. The build waits only for PR #182, which auto-merges once its checks and review pass.

Q549 to Q554 are logged 🟡 for you to override, in particular Q550 (which events reach the assignee, and that their items leave the feed when the ticket does) and Q551 (storing the previous holder as `from_subject` rather than working it out on every poll).
