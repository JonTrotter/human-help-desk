# CHG-050: State actions on Ticket Detail

- Spec: SPEC-006 (Tickets), `touches: [api, web, db]`, `trust-boundary: true` (SPEC-006's, and this change sits on it: it adds the first route that changes a ticket's state, decides who may call it, and stores who did). Adds AC-006-112 to AC-006-121. Modifies AC-006-9, AC-006-13, AC-006-33, AC-006-34, AC-006-35, AC-006-36 and AC-006-37; SPEC-003's AC-003-41, AC-003-45 and AC-003-46; SPEC-011's AC-011-5.
- Status: implemented. Touches no gated path (no `infra/`, no `.github/`, no IAM or secrets config, no Keycloak realm, no `compose.yaml` change), so the proposal and the build PR merge themselves once their checks pass. One new route, one migration, no new dependency.
- Depends on: CHG-009 (Ticket Detail), CHG-015 (replies and `can_reply_to`), CHG-017 (the script, the reported state and the SLA meter), CHG-019 and CHG-022 (moderation and the read rule), CHG-024 and CHG-035 (demo and generated tickets), CHG-033 (export and erasure), CHG-044 (`can_add_note`), CHG-047 (an Admin can turn Agent off) and CHG-048 (the stepper), all merged. **Independent of CHG-049** (specced, its build in progress: it edits `AppShell.tsx`, a new `nav-items.ts`, `SearchPalette.tsx`, `site-search.ts` and SPEC-002; this change edits none of them). **Independent of PR #146** (it edits `auth/agent_access.rs`, its tests and SPEC-003's AC-003-58; this change edits none of them, and adds its SPEC-003 notes in a new section at the end). **Independent of CHG-030** (PR #72), **CHG-031** (waits on #72), **CHG-034** (PR #78: its proposal plans an AC-011-5 edit, but it changes no file this change does), PR #63, PR #116 and the infra issues: it needs no cloud, no Keycloak change and no LLM call.
- Decisions: Q89 and Q204 (Moderators act only with `employee`), Q115 (state labels), Q188 and Q90 (moderation), Q258 and Q378 (who sees names), Q266 (the Privacy Policy stays true), Q371 (Agent is self-serve), Q375 (role changes apply at the next request), Q464 (an Agent doesn't act as staff on their own ticket), Q481 (Admins turn Agent off), Q486 and Q492 (this change was weighed and deferred), and Q498 to Q506 (this change).

## Why
SPEC-006's Scope has listed "staff state actions" as out since CHG-009. Every ticket on the site is either `new` with a scripted state (CHG-017) or a demo ticket stuck at "Awaiting Human Feelings", and nothing can move one: `ticket.state` has never been written (AC-006-34 says so). The queue's Resolved tab is always empty for real tickets, Home's "My open tickets" only grows, and CHG-048's stepper shows "Resolved" ahead of every ticket with no way to reach it.

- **It's what a help desk is for.** An Agent can reply and add internal notes (CHG-015, CHG-044) but can't say the ticket is in progress or fixed. A requester can't say "it's fixed" or "no, it isn't". Changing state is the help desk genre's core action (Q116), and the design spec's Ticket Detail has "actions" in its header row for it (§5).
- **The "who" is answered now.** Q486 deferred this because Agent is self-serve (Q371): giving a self-serve role a write on every published ticket needed a lever first. CHG-047 is that lever: an Admin can turn Agent off for an account that misuses it, at its next request. Q492 named this change next once CHG-048's build (#141) merged, since this change edits the stepper's files; it has.
- **It makes the jokes reachable.** "Resolved (Allegedly)" and "Reopened Anyway" (Q115) exist in the style guide and the stepper, and no ticket can reach them. Now an Agent can resolve allegedly and a requester can reopen anyway.
- **It's contained.** One route, one table, a few fields on `GET /api/tickets/:number`, and a control on one page. No free text, so no moderation path; no notifications; no queue change beyond the tabs already filtering on `state`. No file shared with an open PR.

It's chosen over the other candidates (Q498). Notifications need storage, delivery, a Privacy Policy change and triggers, and their most useful trigger is this change's state change, so they follow it. The theme toggle (§4) is smaller but fixes nothing broken. Attachments need a cloud bucket (PR #72); cookieless analytics has no vendor and no traffic before #72 (Q154). The CHG-044 to CHG-046 leftovers (Q469, Q474, Q479) are refinements, and the "Generated" badge, the app-side `acr`/`amr` check and the infra follow-ups (#73, #75, #79, #85) wait on other work.

## What changes and what doesn't
- **Changed:** `apps/api/src/auth.rs` (`can_change_state`), a new `apps/api/src/tickets/state.rs` (the target table, the route and its transaction), `apps/api/src/tickets.rs` (the route, and `GET`'s new fields), `apps/api/src/tickets/script.rs` (the script's cutoff and the SLA with state changes), `apps/api/src/account/export.rs` and `apps/api/src/account/erase.rs` (the new rows), a new migration; `apps/web/src/lib/tickets-api.ts` (`changeState`, the new fields), a new `apps/web/src/pages/ticket/StateActions.tsx`, `pages/TicketPage.tsx` (renders it), `pages/ticket/TicketActivity.tsx` (state change entries), `pages/ticket/SlaMeter.tsx` (stopped), `lib/legal-content.ts` (one statement); their tests; a new `apps/web/e2e/ticket-state.spec.ts`.
- **Unchanged:** filing, replies, notes and their rules; the read rule (AC-006-6, AC-009-30) and the single `404`; the queue's query, tabs, counts, `q`, Show and Sort (the tabs already filter on the stored `state`, so a resolved ticket moves to the Resolved tab with no queue change); the stepper (AC-006-109: it already draws every state this change writes); moderation, its queue and appeals; demo and generated tickets' content and script; Keycloak; the account type and Agent access routes.

## Delta (ADDED: SPEC-006 Tickets)

**Who may change a state (Q499)**
- **AC-006-112**: `auth.rs` shall gain `CurrentUser::can_change_state(ticket_author_subject)`: true when the caller holds `employee` and isn't the ticket's author (`is_author`), the same rule as `can_add_note` (AC-006-98). A caller changes a ticket's state in one of two capacities:
  - **Agent**: passes `can_change_state`. Moderators and Admins act as Agents only if they also hold `employee` (Q89, Q204). An account whose Agent was turned off (AC-003-56) has no `employee` from its account type, so it isn't one.
  - **Requester**: the ticket's author (`is_author`) while they pass `can_file_tickets` (as `can_reply_to`'s author part, AC-006-20). An Agent who filed the ticket acts on it only as its requester (Q464).

  Everyone else, signed in or not, changes nothing.

**Which changes are allowed (Q500)**
- **AC-006-113**: A pure function `state_targets(current, ticket_type, capacity)` in `apps/api/src/tickets/state.rs` shall give the states a caller may move a ticket to, in this order, from its reported state (AC-006-34). "Open" is `new`, `triaged`, `in_progress`, `waiting_on_human`, `pending_budget`, `root_cause_unknown`, `scheduled` and `reopened`; "closed" is `resolved` and `resolved_disputed`.

  | Capacity | From an open state | From a closed state |
  |---|---|---|
  | Agent | `triaged`, `in_progress`, `waiting_on_human`, `pending_budget`, `root_cause_unknown`, `scheduled` (only on a Change, `type` `change`), `resolved`, `resolved_disputed`, each except the current state | `reopened` |
  | Requester | `resolved` | `reopened` |

  - No one moves a ticket to `new` or `rejected`, and `reopened` is reached only from a closed state.
  - From `rejected` or any state not named here, the list is empty for everyone.

**What a reader gets (Q499, Q503)**
- **AC-006-114**: `GET /api/tickets/:number` shall add, for the readers AC-006-6 allows:
  - `stateActor`: `"agent"` or `"requester"` (the caller's capacity, AC-006-112), or `null`
  - `stateTargets`: `state_targets` for that capacity (AC-006-113), or `[]`
  - `stateChanges`: every recorded state change on the ticket (AC-006-116), oldest first (by time, then `id`), each with `id`, `from`, `to`, `actorName`, `actorRole` (`"agent"` or `"requester"`) and `at` (ISO 8601 UTC, as `createdAt`). `actorName` follows `shows_author_name` on the change's actor (AC-009-30 as modified by CHG-032): the actor themself, Moderators and Admins get it, everyone else `null`, and it's `null` for every reader once the actor is `system:deleted` (AC-003-46). No subject is ever sent.

  `stateActor` is `null` and `stateTargets` `[]` when the ticket's `moderation` isn't `published`, when its author is a demo or generated persona (`system:demo:` or `system:gen:`, AC-006-50, AC-006-60), or when the list would be empty. State changes appear only in this response: never in `GET /api/tickets`, its counts or `q`, or on Home. Every response keeps `Cache-Control: no-store` and `Vary: Cookie`.

**The route (Q501, Q504)**
- **AC-006-115**: When a caller sends `POST /api/tickets/:number/state` with `{ "from": "<state>", "to": "<state>" }`, the API shall run its checks in this order, and the first failure wins:
  1. `Origin` isn't same-origin (ADR-0002): `403`
  2. no session: `401`
  3. the number is malformed, the ticket doesn't exist, or the caller can't read it (AC-006-6): `404`, with `GET`'s body, so the route can't reveal that a held ticket exists
  4. the caller is neither an Agent nor the requester on this ticket (AC-006-112): `403` "Your account can't change this ticket's state."
  5. body over 1 KiB: `413`
  6. not a JSON object with exactly the fields `from` and `to`, both strings: `400` (no `field`)
  7. `from` or `to` isn't one of the 11 states in the style guide (Q115): `400` with `"field": "from"` or `"to"`, `from` checked first

  Then, in one transaction:
  8. take the caller's advisory lock (AC-003-32's, `account::lock`), then read again, under it, that the caller still has a session (`401` if erasure, AC-003-45, removed it meanwhile) and, when the caller acts as an Agent through its chosen account type rather than the token's `employee`, that it still has no `agent_revocation` row (`403`, the step 4 body, if an Admin turned Agent off meanwhile). Then lock the ticket's row (`SELECT … FOR UPDATE`); if the row is gone (for example, its author's erasure, AC-003-45, deleted it while the request waited), return step 3's `404` and write nothing. Only once the lock is held, take the change's time `t`: `greatest(clock_timestamp(), <the ticket's latest change time>)`, never `now()`, which is the transaction's start and can be earlier than a change that won the lock first. Steps 11 and 14 and the stored row all use `t`.
  9. the ticket's author is a demo or generated persona: `409` "Demo tickets keep their scripted state."
  10. its `moderation_status` isn't `published`: `409` "This ticket can't change state until it passes moderation."
  11. its reported state (AC-006-34, at `t`) isn't `from`: `409` "This ticket's state changed while you were looking. Reload to see it."
  12. `to` isn't in `state_targets` for that state, the ticket's type and the caller's capacity: `409` "That state change isn't allowed."
  13. the ticket already has 100 state changes made in the caller's capacity (`actor_role`, Agent or requester): `409` "This ticket has reached 100 state changes." Each role has its own 100, so Agents filling theirs can't stop the requester's "Reopen", and a ticket holds at most 200 changes.
  14. the caller has made 30 state changes, on any tickets, in the hour before `t`: `429` "You've changed 30 ticket states in the last hour. Try again later."

  Then it sets `ticket.state` to `to`, inserts the change (AC-006-116), commits, and returns `200` with `{ "state": "<to>", "stateChange": <the AC-006-114 shape> }`. Every response, success or error, carries `Cache-Control: no-store` and `Vary: Cookie`. The log line carries the ticket number and the change's `id`, never a subject or name.

**What's stored (Q501)**
- **AC-006-116**: One migration, safe to replay (AC-001-18), shall add:
  - `ticket_state_change`: `id` (`bigserial`), `ticket_number` (references `ticket`, `ON DELETE CASCADE`), `from_state` and `to_state` (each `CHECK`ed against the 11 states), `actor_subject`, `actor_name` (the session's display name at the time), `actor_role` (`CHECK` in `agent`, `requester`), `created_at` (set explicitly to AC-006-115's `t`, with no default); indexes on `(ticket_number, created_at, id)` and `(actor_subject, created_at)`
  - `ticket_state_check`, a `CHECK` that `ticket.state` is one of the 11 states (every existing row is `new`)

  Because `t` is taken under the ticket's row lock and is never earlier than the previous change, a ticket's changes are in the same order by `created_at` as by commit and by `id`, so Activity's order (AC-006-114), the closed spans and the cutoff (AC-006-117) never see a change dated before an earlier one.

  No route updates or deletes a change: a row goes only with its ticket (a cascade), and erasure only anonymizes its actor (AC-003-45 as modified). There's no free text: no note, reason or comment is accepted or stored, so nothing goes to the classifier.

**The script and the SLA (Q502)**
- **AC-006-117**: Once a ticket has a state change, its script shall stop at the first change's time (the "cutoff"), and the SLA shall count only open time:
  - `events` holds only the script's steps due at or before the earlier of now and the cutoff. A step that falls due after the cutoff never shows, so no scripted "State changed" line contradicts a person's change, and no scripted escalation or breach line follows one.
  - The reported state is unchanged in rule (AC-006-34): the stored state wins once it isn't `new`, which every change makes true.
  - Elapsed SLA time at now is the wall-clock time since creation, less the part of the scripted pause before the earlier of now and the cutoff (AC-006-32), less every span the ticket spent closed: from each change into `resolved` or `resolved_disputed` to the next change out of them, or to now. Closed spans start at or after the cutoff, so they never overlap the counted pause. While the ticket is closed, elapsed time is therefore frozen at its value when it closed, and a reopened ticket's clock resumes from there.
  - `sla` gains `stopped`: `true` while the reported state is `resolved` or `resolved_disputed`, otherwise `false`. `pausedNote` is `null` while stopped and after the cutoff.
  - It's a pure function of the script, the changes (`to`, `at`) and now, with no clock in Rust (AC-006-30's rule); `sla_at` stays for a ticket with no changes.

**Activity (Q503)**
- **AC-006-118**: Activity (AC-006-35) shall merge `stateChanges` with `events` and replies, oldest first by time; on a tie, events come first, then state changes, then replies. A state change entry is drawn like a system entry (the dot on the rule, `text-small text-muted-foreground`), with:
  - the text "State changed: <from label> → <to label>." using `stateLabel` (Q115)
  - after it, the actor's name (when `actorName` isn't `null`), the role label "Agent" or "Requester", and the time in the style guide format inside `<time dateTime="…">` (Mono), separated by middle dots, in place of "Automated"
  - no avatar, no reply controls, and no Moderator control (AC-006-46): it isn't content
  - React text only (AC-006-28)

**The SLA meter (Q502)**
- **AC-006-119**: While `sla.stopped` is `true`, the SLA meter shall not tick (AC-006-37), shows the frozen time remaining (negative if breached, AC-006-36), takes the `muted-foreground` tone on the timer and the bar, and its caption ends "SLA stopped: ticket resolved." in place of the status word or `pausedNote`, for example "41% elapsed · SLA stopped: ticket resolved." The live region announces nothing while stopped.

**The actions (Q503)**
- **AC-006-120**: When `stateTargets` isn't empty, Ticket Detail shall show a "State actions" group (`role="group"`, that accessible name) after the badges and the moderation note or caption (AC-009-18), and before the stepper (design-spec §5's order: badges, actions, state stepper):
  - an Agent on an open ticket gets a native `select` with the visible label "New state", one option per target labelled with `stateLabel` (no empty option, the first target selected), and a primary "Change State" button
  - otherwise each target is its own button: `resolved` as a secondary "Mark Resolved", `reopened` as a secondary "Reopen"
  - sending disables the controls and shows "Changing…" on the pressed button; the request sends the ticket's current `state` as `from`
  - on `200`: the page reloads the ticket with one `GET` (so the badge, stepper, SLA meter, Activity and the actions all come from one response), announces "State changed to <label>." in a polite live region, and moves focus to the first control of the new "State actions" group, or to the H1 (`tabIndex={-1}`) when there's none
  - on `409` or `429`: the server's message in an alert under the controls, with a "Reload" button for a `409`; on `401`, "You're signed out. Sign in to change the state." with "Sign in to continue" returning to this ticket (`loginUrl`), as AC-006-27; on anything else, "We couldn't change the state. Check your connection and try again."
  - tokens only, keyboard operable with a visible focus ring, 44 px targets below 1024 px, the select and buttons full width below 1024 px and inline from 1024 px; axe-clean in both themes at both widths

  With `stateTargets` empty there's no group, no disabled control and no placeholder.

**The suite (Q505)**
- **AC-006-121** (E2E): The Playwright suite (`e2e/ticket-state.spec.ts`), at both viewports, shall:
  - sign in as `user` and file a ticket, then sign in as `employee`, open it once it's published, choose "In Progress" and press "Change State", and see the badge and the stepper's current step say "In Progress" and an Activity entry "State changed: New → In Progress." with "Agent"
  - choose "Resolved (Allegedly)" and press "Change State", and see the SLA caption end "SLA stopped: ticket resolved.", the ticket on `/tickets?tab=resolved`, and a "Reopen" button
  - sign in as `user` again, see both entries with "Agent" and no name, press "Reopen", and see "Reopened Anyway" on the badge and as the stepper's current step, and a "Mark Resolved" button
  - as `employee`, open the demo ticket "Human has been on mute for the whole stand-up" and see no "State actions" group
  - run axe on Ticket Detail with the select, with the buttons, and with an alert (a stale `from`, made by changing the state in a second page first), in both themes

## Delta (MODIFIED)
- **AC-006-9** (modified): the page also shows the "State actions" group (AC-006-120) after the badges and the moderation note or caption, and before the stepper. AC-006-110's order after that (the stepper, then the SLA meter and the description) is unchanged.
- **AC-006-13** (modified): unchanged in rule; the Resolved tab now holds tickets a person resolved (AC-006-115).
- **AC-006-33** (modified): `events` stops at the cutoff, and `sla` gains `stopped` and counts only open time (AC-006-117).
- **AC-006-34** (modified): "Nothing writes a state yet" becomes "`POST /api/tickets/:number/state` writes it (AC-006-115)"; the rule is unchanged.
- **AC-006-35** (modified): Activity also holds state change entries (AC-006-118).
- **AC-006-36** and **AC-006-37** (modified): the meter's stopped state (AC-006-119).
- **AC-003-41** (modified, SPEC-003): the export adds `ticketStateChanges`, the changes the account made (`ticketNumber`, `from`, `to`, `role`, `at`). Changes others made on the account's tickets aren't exported, as other people's replies aren't (AC-003-42); `notIncluded`'s "Other people's replies and edits" line becomes "Other people's replies, edits and state changes, even on your own tickets and articles. Read them on the site."
- **AC-003-45** (modified, SPEC-003): erasure sets `actor_subject` to `system:deleted` and `actor_name` to `''` on the account's state changes. The rows stay, so a ticket's history keeps its shape.
- **AC-003-46** (modified, SPEC-003): `actorName` is `null` for a `system:deleted` actor, for every reader.
- **AC-011-5** (modified, SPEC-011): the "We also store what you write and when" statement adds "and when you change a ticket's state", and the Tickets and replies visibility statement adds: "When you change a ticket's state, anyone who can read the ticket sees the change, marked Agent or Requester. Moderators and Admins also see your name."

## Design

```mermaid
sequenceDiagram
  participant W as Ticket Detail
  participant A as POST /api/tickets/:number/state
  participant D as Postgres
  W->>A: { from, to } (Origin, session cookie)
  A->>A: Origin, session, read check (404), capacity (403), body (413, 400)
  A->>D: BEGIN; account::lock(caller)
  A->>D: session still there? Agent not turned off?
  A->>D: SELECT ticket FOR UPDATE; t = greatest(clock_timestamp(), latest change)
  A->>A: demo, moderation, from, state_targets, 100 per ticket, 30 per hour
  A->>D: UPDATE ticket.state; INSERT ticket_state_change; COMMIT
  A-->>W: 200 { state, stateChange }
  W->>W: GET /api/tickets/:number, announce, focus
```

- **Agents and requesters, not Moderators or Admins as such.** State is in-character work, like replies (Q204): a Moderator is an out-of-character reviewer (Q89), and an Admin's lever is turning Agent off (Q481), not working tickets. Either can still act with `employee`. The requester gets the two moves a requester makes in every help desk: "it's fixed" and "no, it isn't".
- **Not on your own ticket as an Agent.** Notes already follow this rule (Q464): staff powers are for other people's tickets. On their own ticket an Agent is a requester, so they can still resolve and reopen it.
- **A fixed table, not a graph per state.** The style guide's states aren't a strict sequence: real help desks let an agent jump from New to Resolved, and the stepper (AC-006-109) already draws any open state. A small table, open-to-any-open-or-closed and closed-to-reopened, is easy to test exhaustively and to explain. `new` is the script's starting point and `rejected` sits off the path with two labels and no stepper (Q490), so neither is a target; "Won't Do" is its own change.
- **The time after the lock.** Postgres's `now()` is the transaction's start, so of two overlapping requests the one that waited for the row lock would store an earlier time than the change it waited for. Taking `clock_timestamp()` after the lock, and never earlier than the last change, keeps each ticket's changes in commit order by time, which Activity, the SLA's closed spans and the cutoff all rely on.
- **`from` in the request.** Two Agents on one ticket, or an Agent and the requester, would otherwise overwrite each other without either seeing the other's change. Sending the state the person saw makes a stale press a `409` with a "Reload" button. Checked under the row lock, so it's exact. The script can also move a fresh ticket's reported state between the page load and the press (New to Triaged at SLA minute 2 to 6, AC-006-31); that's the same `409`, and "Reload" shows the new state.
- **No note.** A note on a public ticket would be visitor text in public Activity, so it would need the classifier, held states and appeals like a reply (Q90). Agents who want to explain write a reply (moderated) or an internal note (staff only), which already exist. The entry itself is fixed text from fixed labels, so it's safe to show to every reader at once.
- **The change is shown to every reader; the name isn't.** The state is already public on the badge and the stepper, so the history of it is too. Names follow the reply rule (Q258, Q378), so the public and the requester see "Agent", and Moderators and Admins can see who did it, which they need to ask an Admin to turn Agent off.
- **The script stops at the first change.** CHG-017's script would otherwise go on saying "State changed: In Progress → Awaiting Human Feelings" under a ticket a person resolved. The first change is the moment a person took over, so the script's lines stop there, and its pause counts only up to then. Scripted events before it stay, with their times.
- **The SLA counts open time.** A resolved ticket's clock stopping is what every help desk does, and what "time to resolution" means. Subtracting closed spans means a reopened ticket resumes where it stopped instead of jumping by the time it sat resolved. It's computed from the stored changes in the same read, so it stays a pure function with no stored SLA.
- **Demo and generated tickets are off limits.** Agent is self-serve, so without this any visitor could sign in, choose Agent and resolve the 12 demo tickets for good (seeding never rewrites them, AC-006-53). They're the site's showcase of the script, and AC-006-111's E2E depends on one staying at "Awaiting Human Feelings". `GET` sends no targets for them, so no control shows.
- **Only published tickets.** A held or rejected ticket is still with the moderators; changing its state there would be work on content that may not stand. Agents can't read those anyway (AC-009-30); this covers a Moderator or Admin who also holds `employee`, and the requester.
- **Limits.** 100 changes per ticket keeps Activity and the SLA sum bounded, as the 200-reply limit does. 30 per account per hour is far above any real use and caps how much a self-serve Agent can flip before an Admin notices; it's counted under the account's advisory lock, so parallel requests can't pass it. The edge's `POST /api/*` limit (Q290) still applies.
- **The account lock and the re-read.** A request that authenticated just before its account was erased, or just before an Admin turned its Agent off, would otherwise write after the erasure or act as an Agent it no longer is. Erasure (AC-003-45) and the revoke (AC-003-58) take the same lock, so re-reading under it closes both windows, the lesson of issue #142 (PR #146). The account lock is taken before the ticket's row lock, the same order erasure uses.
- **Reload after a change.** The badge, stepper, SLA, Activity and the actions all change together, and the reported state and SLA come from the server's rules. One `GET` keeps them from disagreeing, at the cost of one request after a rare action.

## Security
`trust-boundary: true`: a new write route with an authorization rule, a stored actor, and two roles that can act.

| STRIDE | Threat | Mitigation | Test |
|---|---|---|---|
| Spoofing | A cross-site page makes a signed-in Agent's browser change a state | Same-origin `Origin` first (step 1, ADR-0002), before the session is read | `tickets/tests/state.rs`: `ac_006_115_cross_origin_is_403_before_anything_else` |
| Tampering | A requester sets an Agent-only state, anyone sets `new`, `rejected` or an unknown string, or a Change-only state lands on an Incident | `to` is checked against the 11 states (step 7) and then against `state_targets` for the capacity and type under the row lock (step 12); `ticket_state_check` and the change table's `CHECK`s are the backstop | `tickets/state.rs`: `ac_006_113_targets_for_every_state_type_and_capacity`; `tickets/tests/state.rs`: `ac_006_115_requester_cant_set_an_agent_state`, `ac_006_115_new_rejected_and_unknown_are_refused`, `ac_006_116_constraints_reject_unknown_states` |
| Tampering | Two people change one ticket at once and one silently overwrites the other | `from` must equal the reported state, read under `SELECT … FOR UPDATE` (step 11) | `tickets/tests/state.rs`: `ac_006_115_stale_from_is_409`, `ac_006_115_concurrent_changes_one_wins`, `ac_006_116_change_times_follow_commit_order` |
| Tampering | An Agent resets the demo tickets everyone sees | Demo and generated tickets get `409` and no targets (step 9, AC-006-114) | `tickets/tests/state.rs`: `ac_006_115_demo_and_generated_tickets_are_409`, `ac_006_114_demo_tickets_offer_no_targets` |
| Repudiation | An Agent denies resolving a ticket | Each change stores the actor's subject, name, capacity and time; no route edits or deletes one; Moderators and Admins see the name; the log carries the change's `id` | `tickets/tests/state.rs`: `ac_006_116_change_records_actor_and_time`, `ac_006_114_moderators_and_admins_see_actor_names` |
| Information disclosure | The route reveals a held ticket, or a reader learns an Agent's name or subject | The read check returns `GET`'s `404` before the capacity check (step 3); `actorName` follows `shows_author_name`; no subject is serialized; changes never reach the queue or Home | `tickets/tests/state.rs`: `ac_006_115_unreadable_ticket_is_404_like_get`, `ac_006_114_public_and_requester_get_no_actor_name`, `ac_006_114_no_subject_in_any_response` |
| Denial of service | A self-serve Agent flips thousands of states, or floods one ticket's Activity | 30 changes per account per hour under the account lock (step 14), 100 per ticket for each role, Agents and the requester (step 13, so Agents can't freeze a ticket closed and a ticket holds at most 200 changes), a 1 KiB body (step 5), the edge limit (Q290), and an Admin can turn Agent off (CHG-047) | `tickets/tests/state.rs`: `ac_006_115_thirty_per_hour_then_429`, `ac_006_115_parallel_requests_cant_pass_the_hourly_limit`, `ac_006_115_hundred_per_ticket_then_409`, `ac_006_115_requester_can_reopen_a_ticket_agents_filled`, `ac_006_115_requester_has_own_hundred_then_409`, `ac_006_115_body_over_1_kib_is_413` |
| Elevation of privilege | A User, a Moderator or Admin without `employee`, an Agent on their own ticket, or an Agent turned off mid-request changes a state; a request racing its account's erasure writes the erased subject | `can_change_state` and the requester rule (AC-006-112); under the account lock the session and `agent_revocation` are read again (step 8) | `auth/tests/mod.rs`: `ac_006_112_can_change_state_by_role`; `tickets/tests/state.rs`: `ac_006_115_user_moderator_and_admin_are_403`, `ac_006_115_agent_on_own_ticket_acts_as_requester`, `ac_006_115_agent_turned_off_meanwhile_is_403`, `ac_006_115_erased_meanwhile_writes_nothing` |

**Accepted:** a self-serve Agent can still resolve up to 30 real tickets an hour before an Admin turns Agent off; each is one "Reopen" away for the requester, and every change names its actor to Moderators and Admins. Changes made before an Admin turns Agent off stay as made.

## Test plan
- **API** (`tickets/state.rs` unit tests, `tickets/script.rs` unit tests, a new `tickets/tests/state.rs`, `tickets/tests/mod.rs`, `auth/tests/mod.rs`, `auth/tests/account.rs`): the target table for every state, type and capacity; the check order and each status; the lock re-reads, with an erasure and a revoke run between the session lookup and the lock; the limits, including parallel requests; the stored row and constraints; the migration replaying; `GET`'s new fields per reader; the cutoff and the SLA with closed spans; export and erasure.
- **Web** (`lib/tickets-api.test.ts`, a new `pages/ticket/StateActions.test.tsx`, `TicketActivity.test.tsx`, `SlaMeter.test.tsx`, `NewTicketPage.test.tsx`, `lib/legal-content.test.ts`): the controls per actor and state, sending, the reload and focus, each failure, placement, entries and their order, the stopped meter, the policy statement, and axe in both themes at both widths.
- **E2E** (`e2e/ticket-state.spec.ts`): AC-006-121.

| AC | Tests |
|---|---|
| AC-006-112 | `auth/tests/mod.rs`: `ac_006_112_can_change_state_by_role` (User, Agent, Agent author, Moderator and Admin with and without `employee`, Agent turned off); `tickets/tests/state.rs`: `ac_006_115_agent_on_own_ticket_acts_as_requester` |
| AC-006-113 | `tickets/state.rs`: `ac_006_113_targets_for_every_state_type_and_capacity`, `ac_006_113_never_new_or_rejected`, `ac_006_113_scheduled_only_on_a_change`, `ac_006_113_rejected_and_unknown_have_no_targets` |
| AC-006-114 | `tickets/tests/state.rs`: `ac_006_114_actor_and_targets_per_reader`, `ac_006_114_unpublished_tickets_offer_no_targets`, `ac_006_114_demo_tickets_offer_no_targets`, `ac_006_114_public_and_requester_get_no_actor_name`, `ac_006_114_moderators_and_admins_see_actor_names`, `ac_006_114_no_subject_in_any_response`, `ac_006_114_changes_never_reach_the_queue` |
| AC-006-115 | `tickets/tests/state.rs`: `ac_006_115_cross_origin_is_403_before_anything_else`, `ac_006_115_signed_out_is_401`, `ac_006_115_unreadable_ticket_is_404_like_get`, `ac_006_115_user_moderator_and_admin_are_403`, `ac_006_115_body_over_1_kib_is_413`, `ac_006_115_shape_and_unknown_states_are_400`, `ac_006_115_requester_cant_set_an_agent_state`, `ac_006_115_new_rejected_and_unknown_are_refused`, `ac_006_115_demo_and_generated_tickets_are_409`, `ac_006_115_unpublished_ticket_is_409`, `ac_006_115_stale_from_is_409`, `ac_006_115_scripted_state_is_the_from`, `ac_006_115_concurrent_changes_one_wins`, `ac_006_115_hundred_per_ticket_then_409`, `ac_006_115_requester_can_reopen_a_ticket_agents_filled`, `ac_006_115_requester_has_own_hundred_then_409`, `ac_006_115_thirty_per_hour_then_429`, `ac_006_115_parallel_requests_cant_pass_the_hourly_limit`, `ac_006_115_agent_turned_off_meanwhile_is_403`, `ac_006_115_erased_meanwhile_writes_nothing`, `ac_006_115_ticket_gone_under_the_lock_is_404`, `ac_006_115_success_writes_state_and_change`, `ac_006_115_every_response_is_no_store` |
| AC-006-116 | `tickets/tests/state.rs`: `ac_006_116_change_records_actor_and_time`, `ac_006_116_change_times_follow_commit_order` (two overlapping requests on one ticket, the later-starting one winning the row lock: times rise with `id`), `ac_006_116_constraints_reject_unknown_states`, `ac_006_116_migration_replays`, `ac_006_116_changes_go_with_their_ticket` |
| AC-006-117 | `tickets/script.rs`: `ac_006_117_events_stop_at_the_cutoff`, `ac_006_117_pause_counts_only_before_the_cutoff`, `ac_006_117_closed_spans_dont_count`, `ac_006_117_reopened_clock_resumes`, `ac_006_117_stopped_while_closed`; `tickets/tests/state.rs`: `ac_006_117_detail_after_a_change` (with `created_at` backdated) |
| AC-006-118 | `TicketActivity.test.tsx`: `AC-006-118 state changes merge by time after events and before replies`, `AC-006-118 an entry shows the labels, name, role and time`, `AC-006-118 no name shows only the role`, `AC-006-118 renders as text`, `AC-006-118 has no axe violations` (both themes) |
| AC-006-119 | `SlaMeter.test.tsx`: `AC-006-119 a stopped meter doesn't tick and says so`, `AC-006-119 a stopped breached meter stays negative`, `AC-006-119 nothing is announced while stopped` |
| AC-006-120 | `StateActions.test.tsx`: `AC-006-120 an Agent on an open ticket gets the select and Change State`, `AC-006-120 a requester and a closed ticket get buttons`, `AC-006-120 nothing renders with no targets`, `AC-006-120 sends the current state as from`, `AC-006-120 disables and shows Changing while sending`, `AC-006-120 reloads, announces and moves focus on success`, `AC-006-120 shows 409 with Reload, 429, 401 and other failures`, `AC-006-120 has no axe violations` (both themes, both widths); `lib/tickets-api.test.ts`: `AC-006-120 changeState sends from and to and maps each status`; `NewTicketPage.test.tsx`: `AC-006-120 the actions sit after the moderation note and before the stepper` |
| AC-006-121 | `e2e/ticket-state.spec.ts`: `AC-006-121 an Agent works a ticket and the requester reopens it`, `AC-006-121 demo tickets offer no state actions`, with axe in both themes at both viewports |
| AC-006-9, -13, -33 to -37 | the existing tests, unchanged, plus the tests above |
| AC-003-41, -45, -46 | `auth/tests/account.rs`: `ac_003_41_export_lists_state_changes_made`, `ac_003_45_erasure_anonymizes_state_change_actors`, `ac_003_46_deleted_actor_has_no_name` |
| AC-011-5 | `lib/legal-content.test.ts`: `AC-011-5 the policy mentions state changes and who sees them` |

## Delta notes
- **SPEC-006:** a new section "State actions (CHG-050)" at the end, after CHG-048's section, with these criteria, the design notes, the security table, the test map and a "Modified" list. The Scope's "In" adds "state changes by Agents and requesters (`POST /api/tickets/:number/state`)"; its "Out" drops "staff state actions". `touches` stays `[api, web, db]`; `trust-boundary` stays `true`. `decisions` adds Q498 to Q506.
- **SPEC-003:** a new section "Modified by CHG-050" at the end, with AC-003-41, -45 and -46 as above. No other SPEC-003 line changes, so it doesn't meet PR #146's edit to AC-003-58.
- **SPEC-011:** AC-011-5's two statements, and a "Modified by CHG-050" line.
- **New:** `apps/api/src/tickets/state.rs`, `apps/api/src/tickets/tests/state.rs`, `apps/api/migrations/20261221000001_ticket_state_change.sql`, `apps/web/src/pages/ticket/StateActions.tsx` and its test, `apps/web/e2e/ticket-state.spec.ts`. **Changed:** `apps/api/src/auth.rs`, `apps/api/src/tickets.rs`, `apps/api/src/tickets/script.rs`, `apps/api/src/tickets/tests/mod.rs`, `apps/api/src/auth/tests/mod.rs`, `apps/api/src/auth/tests/account.rs`, `apps/api/src/account/export.rs`, `apps/api/src/account/erase.rs`, `apps/web/src/lib/tickets-api.ts` and its test, `apps/web/src/pages/TicketPage.tsx`, `apps/web/src/pages/ticket/TicketActivity.tsx` and its test, `apps/web/src/pages/ticket/SlaMeter.tsx` and its test, `apps/web/src/pages/NewTicketPage.test.tsx`, `apps/web/src/lib/legal-content.ts` and its test, `apps/web/e2e/a11y.spec.ts` if the matrix lists Ticket Detail states.
- **Copy:** "State actions", "New state", "Change State", "Mark Resolved", "Reopen", "Changing…", "Reload", "State changed to <label>.", "State changed: <from> → <to>.", "SLA stopped: ticket resolved.", and the API messages in AC-006-115. Plain: they're controls and status. The state labels are the style guide's.
- **`docs/features.md`:** CHG-050 moves to Shipped with the paths checked against the code. **`docs/architecture.md`:** the new route and table. **`docs/build-journal.md`:** the milestone.

## What this leaves out (Q506)
A note, reason or comment on a state change; `rejected` ("Denied · Obviously" or "Won't Do · Lovingly") and its label in `stateLabel`; moving a ticket back to `new`; assignment; bulk changes from the Ticket Queue; state changes from the queue, Home or the stepper; notifications to the requester or anyone else; a time limit on reopening; requester disputes of a resolution other than "Reopen"; per-type workflows beyond `scheduled` on a Change; Moderators or Admins changing state without `employee`; changing a demo or generated ticket; editing or deleting a recorded change; a separate audit log or retention rule for changes; showing who changed a state to the requester; any queue column or filter for state changes. Each is its own change.

## Needs Jon
Nothing to build, test or merge: this proposal and its build PR touch no gated path, so they merge themselves once their checks pass. No keys, cloud or Keycloak change.

Q498 to Q506 are logged 🟡 for you to override, in particular Q499 (Agents who didn't file the ticket, and the ticket's requester; not Moderators or Admins without `employee`), Q500 (the transition table, with no `new` or `rejected` target), Q501 (no note on a change) and Q504 (demo tickets locked, 30 changes an hour, 100 per ticket).
