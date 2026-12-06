# CHG-056: Agents assign tickets to themselves

- Spec: SPEC-006 (Tickets), `touches: [api, web, db]`, `trust-boundary: true` (set since CHG-010; this change sits on it because it adds a write route with an authorization rule, stores which account holds a ticket and who changed it, and adds a parameter to the queue's read, `GET /api/tickets`, that reaches the SQL `WHERE`). Adds AC-006-132 to AC-006-140. Modifies AC-006-9, AC-006-13, AC-006-15, AC-006-16, AC-006-17, AC-006-35, AC-006-39, AC-006-85, AC-006-91, AC-006-105, AC-006-127, AC-006-129 and AC-006-130; SPEC-003's AC-003-41, AC-003-45 and AC-003-46; SPEC-011's AC-011-5. Modifies no SPEC-002, SPEC-008 or SPEC-014 criterion.
- Status: implemented. Touches no gated path (no `infra/`, no `.github/`, no IAM or secrets config, no Keycloak realm, no `compose.yaml` change), so the proposal and the build PR merge themselves once their checks pass. One migration and one new route; no new dependency.
- Depends on: CHG-009 (Ticket Detail and its Details panel), CHG-010 and CHG-022 (the queue and the signed-out public queue), CHG-017 (Activity), CHG-033 (export and erasure), CHG-037 (the Show menu), CHG-047 (an Admin can turn Agent off), CHG-050 (`can_change_state`, the state route this one copies, its account lock and its limits), CHG-051 (notifications, which this change leaves alone) and CHG-054 (PR #171, the queue's menu row and `list_where`'s binds), all merged. **Builds on CHG-055** (PR #177, merged while this proposal was open): it also edited `lib/legal-content.ts`, its test and SPEC-011, so the build starts from `main` with nothing to wait for. This proposal edits only docs. **Independent of PR #175** (issue #167's fix: it edits `notifications.rs`, `notifications/tests.rs`, `moderation/retention.rs`, `notifications-api.ts` and its test, `NotificationBell.test.tsx` and SPEC-014; this change edits none of them, and sends no notification). **Independent of CHG-030** (PR #72), **CHG-031** (waits on #72), **CHG-034** (PR #78), PR #63, PR #116 and the infra issues: it needs no cloud, no Keycloak change and no LLM call.
- Decisions: Q89 and Q204 (who is staff), Q116 (parody the genre), Q221 (Bot Profile's "Assign a ticket" left out), Q229 (what Agents see), Q464 (an Agent on their own ticket is its requester), Q266 (the Privacy Policy stays true), Q371 (Agent is self-serve), Q451 (axe in a change's own E2E file), Q499 to Q504 (state actions, whose capacity rule, lock and limits this reuses), Q469, Q506, Q508 and Q515 (assignment left for later), Q527 to Q529 (the queue's menu row), and Q537 to Q543 (this change).

## Why
SPEC-006 has listed "assignment" as out since CHG-009, and three later changes left it for later: CHG-044's notes (Q469), CHG-050's state actions (Q506) and CHG-051's notifications (Q515: "staff notifications … need assignment"). Since CHG-050, any Agent can work any published ticket, and nothing says who's on it.

- **It's how help desks are worked.** Every help desk the site parodies (Q116) has an assignee on each ticket and an "Assigned to me" view. Today two Agents can answer and move the same ticket without knowing about each other, and an Agent who picks a ticket up can't find it again except by number or by searching.
- **It unblocks the next changes.** Staff notifications (a reply by the requester on a ticket you hold, Q508 and Q515), an assignee mark in the queue rows, and assigning to someone else all need a stored assignee first. This change stores it and stops there.
- **It's now unblocked.** Q531 passed it over because `tickets.rs` and `tickets-api.ts` were in PR #171 (CHG-054), which has merged. It reuses CHG-050's whole pattern: `can_change_state`, the account lock and the re-read, the row lock, a stale check, per-account and per-ticket limits, and an Activity entry drawn like a state change.

**It's chosen over the other candidates (Q537).** The avatar menu's Profile and Settings (design-spec §4) live in `AppShell.tsx`, which PR #177 was editing when this was chosen, and have no page design. The CHG-044 leftovers (Q469: a notes-only Activity filter, a cosmetic mark on the appeal card, note editing against SPEC-006's no-edit rule) and the CHG-045 leftovers (Q474: vote-count refinements) avoid every open PR's files but finish nothing approved and unblock nothing. Excluded as before: the app-side `acr`/`amr` check (CHG-031), attachments and cookieless analytics (PR #72), the "Generated" badge, and the infra issues. Assignment is too big for one build, so this change is its first slice: an Agent assigns a ticket to themself, takes it over, or lets it go, and finds their tickets in the queue. Notifications, queue-row marks and assigning to someone else are later slices (Q543).

## What changes and what doesn't
- **Changed:** a new migration `apps/api/migrations/20261224000001_ticket_assignment.sql`; a new `apps/api/src/tickets/assign.rs` (the route and `assign_targets`) and `apps/api/src/tickets/tests/assign.rs`; `apps/api/src/tickets.rs` (the detail fields, `ListQuery.assignee`, `parse_list_query`, `list_where`, `fetch_queue`'s binds, the repeated-parameter message, one `.route` and one `mod assign;`), `tickets/tests/mod.rs` (parsing, `mod assign;`), `tickets/tests/public.rs` (the queue filter against Postgres); `apps/api/src/account/export.rs`, `apps/api/src/account/erase.rs`, `apps/api/src/auth/tests/account.rs`; `apps/web/src/lib/tickets-api.ts` (the detail fields, `assignTicket`, `QUEUE_ASSIGNEES`, `assignee` in `fetchTicketQueue`) and its test; a new `apps/web/src/pages/ticket/AssignmentControl.tsx` and its test; `apps/web/src/pages/TicketPage.tsx` (the "Assignee" row and the control in Details); `apps/web/src/pages/ticket/TicketActivity.tsx` and its test; `apps/web/src/pages/TicketQueuePage.tsx` and its test (the "Assignee" menu); `apps/web/src/lib/legal-content.ts` and its test; a new `apps/web/e2e/ticket-assignment.spec.ts`; SPEC-006, SPEC-003 and SPEC-011.
- **Unchanged:** who can read a ticket (AC-006-6, AC-009-30) and who sees which tickets in the queue (`scope_for`); who may change a state, reply or add a note; `POST /api/tickets/:number/state`; the state stepper, SLA meter and script; notifications (SPEC-014, `notifications.rs`: no new kind, nothing for the assignee); queue rows and cards, Home, the search palette (`site-search.ts`) and Bot Profile; `main.rs`, `auth.rs`, `App.tsx`, `AppShell.tsx` and `e2e/a11y.spec.ts`.

## Delta (ADDED: SPEC-006 Tickets)

**Who may assign (Q538)**
- **AC-006-132**: A ticket shall have at most one assignee, an account. A pure function `assign_targets(is_agent, is_assignee)` in `apps/api/src/tickets/assign.rs` shall give the actions a caller may take:
  - the caller is the ticket's assignee: `["release"]`, whether or not they're still an Agent
  - otherwise, the caller passes `can_change_state` on this ticket (AC-006-112: holds `employee` and isn't its author): `["take"]`, whether the ticket is unassigned or assigned to someone else ("take over")
  - otherwise: `[]`

  An Agent assigns only themself. Nobody assigns another account, and a requester, a User, or a Moderator or Admin without `employee` takes nothing. An Agent can't take their own ticket, since they act on it only as its requester (Q464). A ticket in any state can be assigned.

**What a reader gets (Q539)**
- **AC-006-133**: `GET /api/tickets/:number` shall add, for the readers AC-006-6 allows, signed in or out:
  - `assignee`: `"you"` when the caller is the assignee, `"agent"` when someone else is, `null` when no one is
  - `assigneeName`: the assignee's stored name when `shows_author_name` (AC-009-30 as modified by CHG-032) allows it for the assignee (the assignee themself, Moderators and Admins), otherwise `null`
  - `assignmentId`: the `id` of the ticket's latest assignment change (AC-006-135), or `null` when it has none
  - `assignTargets`: AC-006-132's list, or `[]` when the ticket's `moderation` isn't `published` or its author is a demo or generated persona (`system:demo:` or `system:gen:`)
  - `assignmentChanges`: every assignment change on the ticket, oldest first (by time, then `id`), each with `id`, `action` (`"take"` or `"release"`), `actorName` (`shows_author_name` on the actor; `null` for every reader once the actor is `system:deleted`, AC-003-46) and `at` (ISO 8601 UTC)

  No subject is ever sent. Every response keeps `Cache-Control: no-store` and `Vary: Cookie`.

**The route (Q538)**
- **AC-006-134**: When a caller sends `POST /api/tickets/:number/assignee` with `{ "action": "take" | "release", "from": <assignmentId or null> }`, the API shall run its checks in this order, and the first failure wins:
  1. `Origin` isn't same-origin (ADR-0002): `403`
  2. no session: `401`
  3. the number is malformed, the ticket doesn't exist, or the caller can't read it (AC-006-6): `404`, with `GET`'s body
  4. the caller is neither an Agent on this ticket (`can_change_state`) nor its assignee: `403` "Your account can't change this ticket's assignee."
  5. body over 1 KiB: `413`
  6. not a JSON object with exactly the fields `action` and `from`: `400` (no `field`)
  7. `action` isn't `take` or `release`: `400` with `"field": "action"`; `from` isn't `null` or a positive integer: `400` with `"field": "from"`

  Then, in one transaction:
  8. take the caller's advisory lock (`account::lock`), then read again, under it, that the caller still has a session (`401` if erasure removed it meanwhile) and, for `take` by a caller whose `employee` comes from their chosen account type, that it still has no `agent_revocation` row (`403`, the step 4 body). Then lock the ticket's row (`SELECT … FOR UPDATE`); if it's gone, return step 3's `404` and write nothing. Once the lock is held, take the change's time `t`: `greatest(clock_timestamp(), <the ticket's latest assignment change time>)`.
  9. the ticket's author is a demo or generated persona: `409` "Demo tickets aren't assigned."
  10. its `moderation_status` isn't `published`: `409` "This ticket can't be assigned until it passes moderation."
  11. the ticket's latest assignment change `id` (or `null`) isn't `from`: `409` "This ticket's assignee changed while you were looking. Reload to see it."
  12. `action` isn't in `assign_targets` for the caller, read under the lock: `409` "That assignee change isn't allowed."
  13. `action` is `take` and the ticket already has 100 assignment changes: `409` "This ticket has reached 100 assignee changes." A `release` is never refused here, so the assignee can always let the ticket go; since nobody can take it afterwards, a ticket holds at most 101 changes.
  14. the caller has made 30 assignment changes, on any tickets, in the hour before `t`: `429` "You've changed 30 ticket assignees in the last hour. Try again later."

  Then it sets the ticket's assignee (`take`: the caller's subject and session display name; `release`: none), inserts the change (AC-006-135), commits, and returns `200` with `{ "assignee": "you" | null, "assignmentChange": <the AC-006-133 shape> }`. Every response carries `Cache-Control: no-store` and `Vary: Cookie`. The log line carries the ticket number and the change's `id`, never a subject or name.

**What's stored (Q541)**
- **AC-006-135**: One migration, safe to replay (AC-001-18), shall add:
  - on `ticket`: `assignee_subject` and `assignee_name`, both nullable text, with a `CHECK` that both are null or both aren't; a partial index on `(assignee_subject, created_at DESC)` where `assignee_subject` isn't null
  - `ticket_assignment_change`: `id` (`bigserial`), `ticket_number` (references `ticket`, `ON DELETE CASCADE`), `action` (`CHECK` in `take`, `release`), `actor_subject`, `actor_name` (the session's display name at the time), `created_at` (set explicitly to AC-006-134's `t`, no default); indexes on `(ticket_number, created_at, id)` and `(actor_subject, created_at)`

  No route updates or deletes a change: a row goes only with its ticket, and erasure only anonymizes its actor (AC-003-45 as modified). No free text is accepted, so nothing goes to the classifier.

**The queue (Q540)**
- **AC-006-136**: `GET /api/tickets` shall accept `assignee`: `me` or `none`. Any other value is `400` with "Set assignee to me or none, or leave it out." A repeated `assignee` is `400` with "Send each of tab, q, page, mine, visibility, sort, type, priority and assignee at most once.", which becomes the message for every repeated parameter.
  - `me` keeps only tickets whose `assignee_subject` is the caller's subject, sent only as a bind parameter cast to `text`. Signed out, `assignee=me` is `401` with `mine=true`'s body, checked right after `mine` (AC-006-39).
  - `none` keeps only tickets with no assignee, a fixed clause with no bind. Signed out it's accepted, like `visibility`.

  Each is ANDed into `list_where` after the scope, so it only narrows the rows, `total` and every tab count: for every scope and every combination of the other parameters, the tickets listed with `assignee=me` or `assignee=none` are exactly the ones listed without it that are assigned to the caller or to no one. No field is added to any row.

**The page (Q539)**
- **AC-006-137**: Ticket Detail's Details panel shall have an "Assignee" row after "Type", reading "You" (`assignee` is `"you"`), the name (`assigneeName` isn't `null`), "An Agent" (`"agent"` with no name) or "Unassigned" (`null`). When `assignTargets` isn't empty, an "Assignee" control follows the panel's rows:
  - `take`: a secondary button "Assign to Me"; `release`: a secondary button "Unassign"
  - sending disables it and shows "Assigning…" or "Unassigning…"; the request sends `assignmentId` as `from`
  - on `200`: the page reloads the ticket with one `GET`, announces "Assigned to you." or "Unassigned." in a polite live region, and moves focus to the control's new button, or to the Details heading (`tabIndex={-1}`) when there's none
  - on `409` or `429`: the server's message in an alert under the button, with a "Reload" button for a `409`; on `401`, "You're signed out. Sign in to change the assignee." with "Sign in to continue" returning to this ticket; on anything else, "We couldn't change the assignee. Check your connection and try again."
  - tokens only, keyboard operable with a visible focus ring, a 44 px target and full width below 1024 px, inline from 1024 px; axe-clean in both themes at both widths

  With `assignTargets` empty there's no button and no placeholder; the row still shows.
- **AC-006-138**: Activity (AC-006-35) shall merge `assignmentChanges` with `events`, state changes and replies, oldest first by time; on a tie, events, then state changes, then assignment changes, then replies. An entry is drawn like a state change entry (AC-006-118): the text "Assigned." (`take`) or "Unassigned." (`release`), then the actor's name when `actorName` isn't `null`, "Agent", and the time in `<time dateTime="…">`, separated by middle dots. No avatar, reply or Moderator control. React text only.
- **AC-006-139**: While the visitor holds `employee` (an Agent), `/tickets` shall show an "Assignee" menu, a native `select` with the visible label "Assignee": "Anyone" (no `assignee` in the URL; sends none), "Assigned to me" (`assignee=me`) and "Unassigned" (`assignee=none`). It sits in the menu row after Show and before Type (AC-006-129) and behaves as the Type and Priority menus do: choosing updates the URL at once (keeping the other parameters, `page` back to 1, a new history entry) and keeps focus; tab links, pagination, "Load more", the filter and every other menu keep `assignee`. For anyone else, and for any other value, `assignee` in the URL is ignored, never sent and never displayed. An empty list with `assignee` set gets AC-006-130's signed-in line, "No tickets in this tab match these filters." (with `q`, the `q` line still wins). At 390 px the page has no horizontal scroll with every menu shown.

**The suite (Q542)**
- **AC-006-140** (E2E): The Playwright suite (`e2e/ticket-assignment.spec.ts`), at both viewports, shall:
  - sign in as `user` and file a ticket, then sign in as `employee`, open it once it's published, see "Unassigned" in Details, press "Assign to Me", and see "You", "Assigned to you." announced, and an Activity entry "Assigned." with the Agent's name and "Agent"
  - on `/tickets?tab=all`, choose "Assigned to me" and see the URL carry `assignee=me` and the ticket listed; choose "Unassigned" and see it gone
  - sign in as `user`, open the ticket, see "An Agent" and the Activity entry with "Agent" and no name, and no "Assign to Me" button; see no "Assignee" menu on `/tickets`
  - sign in as `moderator`, see the Agent's name in Details
  - sign in as `employee`, press "Unassign", and see "Unassigned" and an "Unassigned." entry; open the demo ticket "Human has been on mute for the whole stand-up" and see no "Assign to Me" button
  - run axe on Ticket Detail with each button and with the stale-`from` alert (made by assigning in a second page first), and on `/tickets?tab=all&assignee=me`, in both themes

## Delta (MODIFIED: SPEC-006 Tickets)
- **AC-006-9** (modified): the Details panel also has the "Assignee" row and control (AC-006-137).
- **AC-006-13**, **AC-006-85**, **AC-006-105** and **AC-006-127** (modified): the list also accepts `assignee` (AC-006-136), and the repeated-parameter message is AC-006-136's.
- **AC-006-15** (modified): Agents also see the Assignee menu (AC-006-139).
- **AC-006-16** (modified): `assignee` also lives in the URL.
- **AC-006-17**, **AC-006-91** and **AC-006-130** (modified): with `assignee` set, AC-006-130's signed-in line takes AC-006-91's place, as it does for `type` and `priority`.
- **AC-006-35** (modified): Activity also holds assignment entries (AC-006-138).
- **AC-006-39** (modified): signed out, `assignee=me` is `401` right after `mine`; `assignee=none` applies.
- **AC-006-129** (modified): the menu row is Show, Assignee (Agents only), Type, Priority, Sort; every menu keeps `assignee`.

## Delta (MODIFIED: SPEC-003 Identity)
- **AC-003-41** (modified): the export adds `ticketAssignmentChanges`, the assignment changes the account made (`ticketNumber`, `action`, `at`), and `assignedTickets`, the numbers of the tickets assigned to it now. `notIncluded`'s line becomes "Other people's replies, edits, state changes and assignee changes, even on your own tickets and articles. Read them on the site."
- **AC-003-45** (modified): erasure, in order: locks the tickets assigned to the account (`SELECT … FOR UPDATE`, by number, so a concurrent take that wins a row lock first is seen and that ticket is skipped); inserts a `release` change with actor `system:deleted`, name `''` and time `greatest(clock_timestamp(), <that ticket's latest assignment change time>)` on every ticket assigned to the account; clears those tickets' assignee; and sets `actor_subject` to `system:deleted` and `actor_name` to `''` on the account's assignment changes. Each ticket's history keeps its shape and ends unassigned.
- **AC-003-46** (modified): an assignment change's `actorName` is `null` for a `system:deleted` actor, for every reader.

## Delta (MODIFIED: SPEC-011 Legal)
- **AC-011-5** (modified): the Privacy Policy says:
  - in "We also store what you write and when": "…, when you change a ticket's state, and when you assign a ticket to yourself or unassign it"
  - in the Tickets and replies visibility statement: "When you assign a ticket to yourself, anyone who can read the ticket sees that an Agent is assigned, and when. Moderators and Admins also see your name."
  - in the download's list: "ticket assignments"
  - in the deletion statement: "Tickets assigned to you are unassigned at once."

  The `updated` date moves to the build's date.

## Design

```mermaid
flowchart LR
  detail["Ticket Detail: Assignee row"] -- "Assign to Me / Unassign (from = assignmentId)" --> route["POST /api/tickets/:number/assignee"]
  route --> lock["account lock, re-read session and agent_revocation, ticket FOR UPDATE"]
  lock --> checks["demo? published? stale from? assign_targets? 100 per ticket? 30 an hour?"]
  checks --> write["ticket.assignee_*, ticket_assignment_change"]
  write --> detail
  queue["/tickets Assignee menu (Agents)"] -- "assignee=me | none" --> list["GET /api/tickets: list_where AND assignee (bound)"]
```

- **Assign yourself, not others.** Assigning someone else needs a picker that lists Agent accounts, which would show every self-serve Agent's name to every other (Q371: anyone who signs in can be one), and it makes one account's choice land on another's desk. Self-assignment covers "I'm on it" and "find my tickets", the two things missing today. "Take over" is allowed so a ticket held by an Agent who left isn't stuck; the stale check keeps two Agents from silently overwriting each other, and Activity records every take.
- **Names follow the existing rule.** Other Agents see "An Agent", as they see "Agent" on state changes (AC-006-114): a name shown to every Agent is shown to anyone who signs in. Moderators and Admins see the name, which is what an abuse report needs. The assignee sees "You".
- **The stale check uses the latest change `id`.** A state has a `from` value; an assignee doesn't have a public one (other Agents see only "An Agent"), so the client sends the `id` of the change it saw. Two Agents pressing "Assign to Me" together get one `200` and one `409`.
- **Limits copied from CHG-050.** 30 changes an hour per account and 100 per ticket bound a self-serve Agent who flips assignments to flood Activity. Unlike state changes there's no second role whose share must be protected: an assignment doesn't change what the requester can do.
- **In Details, not the header.** Design-spec §5's Details panel holds the ticket's facts as Detail Rows, and an assignee is one. The header's "State actions" group stays the only header control.
- **A queue filter, not a column.** "Assigned to me" in the menu row is the view Agents need; a mark in each row or card changes the rows' layout on desktop and mobile and is a later slice. Only Agents see the menu: no one else can hold an assignment.
- **Erasure ends the assignment.** A deleted account can't work a ticket. A `release` row by `system:deleted` keeps Activity truthful ("Assigned." then "Unassigned."), and moves `assignmentId` on, so a stale page can't act on the old holder.
- **No notifications here.** Telling the assignee about new replies is the next slice. It extends `notifications.rs`, which PR #175 edits.

## Security
`trust-boundary: true`. A new write route with an authorization rule, a stored account reference, and a new queue parameter bound into SQL.

| STRIDE | Threat | Mitigation | Test |
|---|---|---|---|
| Spoofing | A cross-site page makes a signed-in Agent's browser take or release tickets | Same-origin `Origin` first (step 1, ADR-0002) | `tickets/tests/assign.rs`: `ac_006_134_cross_origin_is_403_before_anything_else` |
| Tampering | A User, a requester, or a Moderator or Admin without `employee` takes a ticket; an Agent releases someone else's; anyone assigns another account | `assign_targets` under the row lock (step 12); the body has no subject field, so the only assignee a request can set is the caller | `tickets/assign.rs`: `ac_006_132_targets_by_role_and_holder`; `tickets/tests/assign.rs`: `ac_006_134_user_requester_moderator_and_admin_are_403`, `ac_006_134_agent_cant_release_anothers`, `ac_006_134_extra_fields_are_400` |
| Tampering | Two Agents take one ticket at once and one silently overwrites the other | `from` must equal the latest change `id`, read under `SELECT … FOR UPDATE` (step 11) | `tickets/tests/assign.rs`: `ac_006_134_stale_from_is_409`, `ac_006_134_concurrent_takes_one_wins`, `ac_006_135_change_times_follow_commit_order` |
| Tampering | SQL injection through `assignee` | `me` and `none` map to fixed clauses; `me` binds the session's subject cast to `text`; anything else is `400` | `tickets/tests/mod.rs`: `ac_006_136_assignee_accepts_only_me_or_none_once`, `ac_006_136_every_use_of_the_assignee_bind_is_cast_to_text`; `tickets/tests/public.rs`: `ac_006_136_sql_in_assignee_is_400_before_any_query` |
| Repudiation | An Agent denies taking or dropping a ticket | Each change stores the actor's subject, name and time; no route edits or deletes one; Moderators and Admins see the name; the log carries the change's `id` | `tickets/tests/assign.rs`: `ac_006_135_change_records_actor_and_time`, `ac_006_133_moderators_and_admins_see_names` |
| Information disclosure | A reader learns an Agent's name or subject, a held ticket's existence, or another account's assignments | `404` before the capacity check (step 3); names follow `shows_author_name`; no subject is serialized; `assignee=me` matches only the caller's own subject and is ANDed after the scope | `tickets/tests/assign.rs`: `ac_006_134_unreadable_ticket_is_404_like_get`, `ac_006_133_agents_requesters_and_public_get_no_name`, `ac_006_133_no_subject_in_any_response`; `tickets/tests/public.rs`: `ac_006_136_assignee_only_narrows_every_scope`, `ac_006_136_me_never_lists_another_accounts_assignments` |
| Denial of service | A self-serve Agent flips assignments to flood Activity, or takes every ticket | 30 changes per account per hour under the account lock (step 14), 100 per ticket for `take` (step 13; `release` is exempt so the holder can always let go), a 1 KiB body (step 5), the edge limit (Q290), and an Admin can turn Agent off (CHG-047); any Agent can take a ticket over | `tickets/tests/assign.rs`: `ac_006_134_thirty_per_hour_then_429`, `ac_006_134_parallel_requests_cant_pass_the_hourly_limit`, `ac_006_134_hundred_per_ticket_then_409`, `ac_006_134_release_allowed_at_100_changes`, `ac_006_134_body_over_1_kib_is_413` |
| Elevation of privilege | An Agent turned off mid-request takes a ticket, or a request racing its account's erasure writes the erased subject | Under the account lock the session and `agent_revocation` are read again (step 8); erasure takes the same lock | `tickets/tests/assign.rs`: `ac_006_134_agent_turned_off_meanwhile_is_403`, `ac_006_134_erased_meanwhile_writes_nothing`, `ac_006_134_turned_off_assignee_can_still_release` |

**Accepted:** a self-serve Agent can take up to 30 tickets an hour, including ones other Agents hold, before an Admin turns Agent off. Each take is one "Assign to Me" away for another Agent, and every change names its actor to Moderators and Admins. A ticket that reaches 100 changes can't be taken or taken over again: it keeps its last assignee until that account releases it (always allowed, step 13) or is erased, and stays unassigned after that. A ticket that moderation later pulls (its `moderation_status` no longer `published`) offers no targets and refuses every action (step 10), so its assignee can't release it until it's published again or the account is erased; nobody can work an unpublished ticket anyway.

## Test plan
- **API** (`tickets/assign.rs` unit tests, `tickets/tests/assign.rs`, `tickets/tests/mod.rs`, `tickets/tests/public.rs`, `auth/tests/account.rs`): the targets for every role and holder; every route step in order; the stale check and a concurrent race; the limits, including parallel requests; the lock re-reads; the stored rows and their order; what each reader gets; the queue parameter's parsing, binds, narrowing and `401`; export and erasure. The existing tests that expect the repeated-parameter message are updated.
- **Web** (`ticket/AssignmentControl.test.tsx`, `TicketActivity.test.tsx`, `TicketQueuePage.test.tsx`, `lib/tickets-api.test.ts`, `lib/legal-content.test.ts`): the row's four readings, the buttons and their outcomes, focus and announcements, Activity entries and their order, the menu for Agents only, URL handling and unknown values, the empty line, the policy statements, and axe in both themes at both widths.
- **E2E** (`e2e/ticket-assignment.spec.ts`): AC-006-140.

| AC | Tests |
|---|---|
| AC-006-132 | `tickets/assign.rs`: `ac_006_132_targets_by_role_and_holder`, `ac_006_132_agent_cant_take_own_ticket`; `tickets/tests/assign.rs`: `ac_006_132_take_over_from_another_agent` |
| AC-006-133 | `tickets/tests/assign.rs`: `ac_006_133_fields_for_each_reader`, `ac_006_133_agents_requesters_and_public_get_no_name`, `ac_006_133_moderators_and_admins_see_names`, `ac_006_133_no_subject_in_any_response`, `ac_006_133_held_demo_and_generated_tickets_offer_no_targets` |
| AC-006-134 | `tickets/tests/assign.rs`: `ac_006_134_cross_origin_is_403_before_anything_else`, `ac_006_134_signed_out_is_401`, `ac_006_134_unreadable_ticket_is_404_like_get`, `ac_006_134_user_requester_moderator_and_admin_are_403`, `ac_006_134_body_over_1_kib_is_413`, `ac_006_134_extra_fields_are_400`, `ac_006_134_bad_action_or_from_is_400`, `ac_006_134_demo_and_generated_tickets_are_409`, `ac_006_134_unpublished_is_409`, `ac_006_134_stale_from_is_409`, `ac_006_134_agent_cant_release_anothers`, `ac_006_134_concurrent_takes_one_wins`, `ac_006_134_hundred_per_ticket_then_409`, `ac_006_134_release_allowed_at_100_changes`, `ac_006_134_thirty_per_hour_then_429`, `ac_006_134_parallel_requests_cant_pass_the_hourly_limit`, `ac_006_134_agent_turned_off_meanwhile_is_403`, `ac_006_134_turned_off_assignee_can_still_release`, `ac_006_134_erased_meanwhile_writes_nothing`, `ac_006_134_take_and_release_return_200` |
| AC-006-135 | `tickets/tests/assign.rs`: `ac_006_135_change_records_actor_and_time`, `ac_006_135_change_times_follow_commit_order`, `ac_006_135_constraints_reject_half_an_assignee_and_unknown_actions`, `ac_006_135_changes_go_with_their_ticket` |
| AC-006-136 | `tickets/tests/mod.rs`: `ac_006_136_assignee_accepts_only_me_or_none_once`, `ac_006_136_every_use_of_the_assignee_bind_is_cast_to_text`; `tickets/tests/public.rs`: `ac_006_136_sql_in_assignee_is_400_before_any_query`, `ac_006_136_signed_out_me_is_401_after_mine`, `ac_006_136_assignee_only_narrows_every_scope`, `ac_006_136_me_never_lists_another_accounts_assignments`, `ac_006_136_filters_limit_rows_total_and_counts` |
| AC-006-137 | `ticket/AssignmentControl.test.tsx`: `AC-006-137 the row reads You, a name, An Agent or Unassigned`, `AC-006-137 take and release send from and reload once`, `AC-006-137 announces and moves focus`, `AC-006-137 409 shows the message and Reload`, `AC-006-137 429, 401 and network errors`, `AC-006-137 no button without targets`, `AC-006-137 has no axe violations` (both themes, desktop true and false); `lib/tickets-api.test.ts`: `AC-006-137 assignTicket posts action and from` |
| AC-006-138 | `TicketActivity.test.tsx`: `AC-006-138 assignment entries show text, name, Agent and time`, `AC-006-138 order on ties`, `AC-006-138 no name when actorName is null` |
| AC-006-139 | `TicketQueuePage.test.tsx`: `AC-006-139 Agents see the Assignee menu after Show`, `AC-006-139 others see no menu and send no assignee`, `AC-006-139 choosing updates the URL and keeps focus`, `AC-006-139 links and other menus keep assignee`, `AC-006-139 unknown values are Anyone`, `AC-006-139 empty filtered list line`, `AC-006-139 has no axe violations with every menu shown`; `lib/tickets-api.test.ts`: `AC-006-139 fetchTicketQueue sends assignee only when set` |
| AC-006-140 | `e2e/ticket-assignment.spec.ts`: `AC-006-140 an Agent takes and releases a ticket and finds it in the queue`, `AC-006-140 demo tickets offer no assignment` (with axe in both themes) |
| AC-006-13, -85, -105, -127 | the existing parsing tests in `tickets/tests/mod.rs`, updated to the new repeated-parameter message |
| AC-006-9, -15, -16, -17, -35, -39, -91, -129, -130 | the AC-006-137 to AC-006-139 tests; the existing AC-006-129 placement test, updated to the new menu order |
| AC-003-41, -45, -46 | `auth/tests/account.rs`: `ac_003_41_export_lists_assignments`, `ac_003_45_erasure_releases_and_anonymizes_assignments`, `ac_003_46_deleted_assignment_actor_has_no_name` |
| AC-011-5 | `lib/legal-content.test.ts`: `AC-011-5 the policy mentions ticket assignments, who sees them, the download and deletion` |

## Delta notes
- **SPEC-006:** a new section "Assignment (CHG-056)" at the end, after CHG-054's, with these criteria, the design notes, the security table, the test map and a "Modified" list. The Scope's "In" names self-assignment and the Assignee menu; its "Out" changes "and assignment" to "assigning tickets to other accounts, assignee notifications and assignee marks in the queue (CHG-056 is self-assignment only)". `decisions` adds Q537 to Q543.
- **SPEC-003:** a new section "Modified by CHG-056" at the end.
- **SPEC-011:** AC-011-5's statements, and a new section "Modified by CHG-056" at the end, after CHG-055's.
- **Copy:** "Assignee", "You", "An Agent", "Unassigned", "Assign to Me", "Unassign", "Assigning…", "Unassigning…", "Assigned to you.", "Unassigned.", "Assigned.", "Anyone", "Assigned to me", the error lines and the `400`, `403`, `409` and `429` messages. All plain: they're controls and statuses, not jokes.
- **`docs/features.md`:** CHG-056 moves to Shipped with the paths checked against the code. **`docs/architecture.md`:** the new route and table. **`docs/build-journal.md`:** the milestone.
- **Expected conflicts:** none in code: PR #177 has merged, and no open PR edits the build's code files. This proposal and its build may meet PR #175 in `docs/features.md` and `docs/discovery/decision-log.md` (#175 adds Q536 where this adds Q537 onward). Keep both sides and every change's Shipped status.

## What this leaves out (Q543)
Assigning a ticket to another account, or an account picker; assignment groups or teams; notifications to the assignee (new replies, requester reopens) or to the requester when an Agent takes their ticket; an assignee mark or column in queue rows, cards, Home or the search palette; sorting by assignee; auto-assignment or round robin; assignment on demo or generated tickets; unassigning someone else as a Moderator or Admin; a limit on how many tickets one Agent holds; unassigning when Agent is turned off (the holder keeps it until they release it, someone takes it over, or the account is erased); Bot Profile's "Assign a ticket" (Q221). Each is its own change.

## Needs Jon
Nothing to build, test or merge: this proposal and its build PR touch no gated path, so they merge themselves once their checks pass. No keys, cloud or Keycloak change.

Q537 to Q543 are logged 🟡 for you to override, in particular Q537 (self-assignment next, as the first slice of staff assignment) and Q539 (other Agents see "An Agent", not the name).
