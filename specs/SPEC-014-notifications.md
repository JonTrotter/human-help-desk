---
id: SPEC-014
title: Notifications
status: implemented
owner-role: spec-writer
touches: [api, web, db]
trust-boundary: true
decisions: [Q89, Q90, Q115, Q132, Q154, Q204, Q258, Q266, Q290, Q371, Q378, Q485, Q498, Q501, Q507, Q508, Q509, Q510, Q511, Q512, Q513, Q514, Q515, Q506, Q537, Q538, Q539, Q540, Q541, Q542, Q543, Q549, Q550, Q551, Q552, Q553, Q554, Q570]
---

# SPEC-014: Notifications

## Why

Nothing on the site told a person that something happened to their ticket or to what they wrote. Notifications tell a requester when an Agent replies to their ticket or changes its state, and an author when a Moderator decides on their ticket, reply or note. Added by CHG-051.

## Scope

- **In:** the computed feed, its routes (`GET /api/notifications`, `GET /api/notifications/count`, `POST /api/notifications/read`, `POST /api/notifications/read-all`), per-item read marks, the top bar bell and `/notifications`.
- **Out:** Email, push, SMS or any outside delivery (there's no mail provider); browser notifications; a websocket or SSE stream; a dropdown panel on the bell; notifications for staff about tickets they don't hold, internal notes to the assignee, and telling the requester when an Agent takes their ticket (CHG-058 added the assignee's, Q554); @mentions; notifications about KB revision decisions, classifier verdicts, scripted events, internal notes, or Agent access changes (Q485); notification preferences, muting a ticket, or unsubscribing; marking one item unread again, or deleting one; grouping several events on one ticket into one item; ticket summaries or any text in an item; showing who acted; a digest; more than 30 days of history or paging past 50; a favicon badge (the count in the title is AC-002-57, CHG-071); notifying a ticket's watchers or anyone but its requester and the author of the content decided. Each is its own change.

## Acceptance criteria (EARS)

**What's in a person's feed (Q508)**
- **AC-014-1**: One SQL feed query in `apps/api/src/notifications.rs`, `feed(subject)`, evaluated at the transaction's `now()`, shall give a signed-in account's notifications: exactly the rows below whose time (`at`) is within the 30 days before now, and nothing else. "Your ticket" is a `ticket` whose `author_subject` is the caller's subject; "your reply" or "your note" is a `ticket_reply` (with `internal` false or true) whose `author_subject` is the caller's subject; both compare the subject with plain equality, so no `system:` subject (AC-003-46, demo and generated personas, `system:deleted`) is ever a recipient.

  | Kind | Source row | Included when | `at` |
  |---|---|---|---|
  | `state` | `ticket_state_change` (AC-006-116) | on your ticket, and its `actor_subject` isn't yours | its `created_at` |
  | `reply` | `ticket_reply` | on your ticket, `internal` is false, `moderation_status` is `published`, and its `author_subject` isn't yours | its `created_at` |
  | `decision` | `moderation_decision` with `item_kind` `ticket` or `reply` | its item is your ticket, your reply or your note | its `created_at` |

  - The source values exist on `main` today: `moderation_decision.decision` allows `approve` and `reject` (`20261205000001_moderation.sql`), `make_public` and `take_down` (`20261208000001_public_tickets.sql`) and `appeal_overturn` and `appeal_uphold` (`20261211000001_moderation_appeals.sql`); its `item_kind` also allows `kb_revision` (`20261207000001_kb_revisions.sql`), which the feed excludes. An internal note is a `ticket_reply` row with `internal = true` (`20261219000001_ticket_internal_notes.sql`), so a decision on one has `item_kind` `reply` and the API reports it as `itemKind` `note`. The builder checks these against the schema as it is when the build starts.
  - Each item carries an `id` of the form `<kind>:<source row id>`, for example `state:12`, `reply:345` or `decision:67`.
  - CHG-017's scripted events, classifier verdicts, internal notes on your ticket, replies still `pending` or `held` (or since rejected or taken down), KB revision decisions, and Agent access changes are never items.
  - Demo and generated tickets are authored by `system:demo:` and `system:gen:` personas (AC-006-50, AC-006-60), so state changes, replies and ticket decisions on them reach no one's feed. A real account's own reply or note on one is still "your reply" or "your note": a Moderator's decision on it is that account's item, like anywhere else.

**The routes (Q509, Q511, Q513)**
- **AC-014-2**: When a signed-in account sends `GET /api/notifications`, the API shall return `200` with `{ "items": [...], "unread": <n> }`:
  - `items`: the newest 50 items of `feed`, newest first by `at`, then `decision`, `state`, `reply`, then source `id` descending. Each is `{ "id", "kind", "ticketNumber", "at", "unread" }`, plus `"toState"` (one of the 11 states) for a `state` item, and `"decision"` (`approve`, `reject`, `make_public`, `take_down`, `appeal_overturn` or `appeal_uphold`) and `"itemKind"` (`ticket`, `reply` or `note`) for a `decision` item. `ticketNumber` is the ticket's number (for a reply or note, its ticket's). `at` is ISO 8601 UTC, as `createdAt` elsewhere. `unread` is true when the account has no `notification_read` row for that `id` (AC-014-6).
  - `unread`: the number of unread items in the whole feed (not only the 50), counted up to 100 and returned as `100` beyond that.
  - No name, subject, email, role other than the fixed kind, Moderator note, appeal reason, ticket summary, reply body or other text is ever in the response.
  - Without a session: `401` with the JSON error body. Every response carries `Cache-Control: no-store` and `Vary: Cookie`.
- **AC-014-3**: When a signed-in account sends `GET /api/notifications/count`, the API shall return `200` with `{ "unread": <n> }`, the same number as AC-014-2's `unread`, without building the list. Without a session: `401`. Every response carries `Cache-Control: no-store` and `Vary: Cookie`.
- **AC-014-4**: When a caller sends `POST /api/notifications/read` with `{ "ids": [ ... ] }`, the API shall run its checks in this order, and the first failure wins:
  1. `Origin` isn't same-origin (ADR-0002): `403`
  2. no session: `401`
  3. body over 4 KiB: `413`
  4. not a JSON object with exactly the field `ids`, an array of 1 to 50 strings, each matching `^(state|reply|decision):[1-9][0-9]{0,18}$`: `400` (no `field`)

  Then, in one transaction: take the caller's advisory lock (`account::lock`, AC-003-32's) and read again, under it, that the caller still has a session (`401` if erasure, AC-003-45, removed it meanwhile); insert a `notification_read` row, with `read_at` now, for each listed `id` that's in the caller's `feed` at that moment, skipping one that already has a row (`ON CONFLICT DO NOTHING`); commit, and return `200` with `{ "marked": <rows inserted> }`. An `id` that isn't in the caller's feed (someone else's, too old, unknown or repeated) is skipped without an error, so the response is the same whether or not the row exists for anyone else. Every response carries `Cache-Control: no-store` and `Vary: Cookie`. The log line carries the number marked, never a subject, name or `id`. The transaction writes only the caller's own rows; old marks are pruned off the request path (AC-014-6), so concurrent marks never contend on other accounts' rows (#167).
- **AC-014-5**: When a caller sends `POST /api/notifications/read-all`, the API shall run AC-014-4's checks 1 to 3 (a body over 4 KiB is `413`; any other body is ignored), then in one transaction under the same lock and session re-read, insert a `notification_read` row for each of the newest 500 unread items in the caller's `feed` as the transaction sees it (in AC-014-2's order), commit, and return `200` with `{ "marked": <n> }`. An item that commits after the transaction's snapshot stays unread, and so does any unread item past the 500th (the count still shows it, and the next press marks it). So one request writes at most 500 rows, whatever the account's history. Headers and logging as AC-014-4.

**What's stored (Q509)**
- **AC-014-6**: One migration, safe to replay (AC-001-18), shall add:
  - `notification_read`: `subject` (`TEXT NOT NULL`), `item_kind` (`CHECK` in `state`, `reply`, `decision`), `item_id` (`BIGINT NOT NULL`), `read_at` (`TIMESTAMPTZ NOT NULL DEFAULT now()`), primary key `(subject, item_kind, item_id)`, and an index on `read_at` for the prune
  - an index on `ticket_reply (author_subject, created_at)`, for decisions on your replies and notes

  No notification is stored: the feed is computed on each request from the source rows, so an item goes when its source row goes (a ticket deleted by erasure takes its replies, decisions and state changes with it) and when it's older than 30 days. A `notification_read` row has no foreign key (its source is one of three tables); it's deleted 30 days after `read_at` by the prune, or by erasure (AC-003-45 as modified). The prune, `notifications::prune_read(pool)`, runs last in the hourly retention run (`moderation::retention::run_and_log`, once at startup and then every hour, AC-009-35). A mark is gone within an hour of turning 30 days old, as chat is (AC-010-15). It runs last, so a backlog never delays the run's other steps. It deletes every account's rows with `read_at` more than 30 days ago in batches of `PRUNE_BATCH = 500`, each its own transaction, claiming rows with `FOR UPDATE SKIP LOCKED` and repeating the 30-day condition, until a batch comes back short; it logs one `info` line, "notification read prune", with the count only. It never runs in a mark request (#167, Q536). Since an item is read only while it's in the feed, a read row older than 30 days can't mark anything still shown.

**The bell (Q510, Q511)**
- **AC-014-7**: While an account is signed in, the app shell's top bar shall show a notifications link at every width, after "Ask an Agent" (from 1280px) and the search icon (below 1280px), and before the account area:
  - a ghost icon link (`Link` to `/notifications`) with the `Bell` icon (`aria-hidden`), 44 px square below 1280px; its accessible name is "Notifications" with no unread items, "Notifications, 1 unread", "Notifications, <n> unread" up to 99, and "Notifications, more than 99 unread" at 100; it has `aria-current="page"` on `/notifications`
  - with unread items, a count badge on the icon's top end corner: `text-caption` in `primary-foreground` on `primary`, `rounded-full`, showing `1` to `99` or `99+`, `aria-hidden` (the name already says it), so the count isn't shown by color alone
  - signed out, or while `useMe` is loading, no link, no badge and no request; signing out forgets the count, so a later sign-in shows no count until its own fetch returns
  - it fetches `GET /api/notifications/count` when the account is known to be signed in, on every route change, every 60 seconds while `document.visibilityState` is `visible` and every 5 minutes while it's `hidden` (AC-002-58), when the page becomes visible again, and on a `hhd:notifications-changed` window event (`NOTIFICATIONS_CHANGED_EVENT`). At most one request is in flight (a new one aborts the old), and none is sent while `useOnline` says offline. A failed request (an error status, a network error or an abort, each status 0 from `fetchUnreadCount`, which never throws) keeps the last count; a `401` clears it and stops the interval until the next route change. Nothing about notifications is written to `localStorage`, `sessionStorage`, cookies or the URL. The bell also reports each count it holds to the shell, which puts it in the title (AC-002-57). (Modified by CHG-071.)
  - the count isn't announced in a live region (it changes on its own; the link's name carries it)
  - at 390 px with a signed-in account, the top bar doesn't scroll sideways (the wordmark already gives way, CHG-049; the account name truncates as it does today)

**The Notifications page (Q510, Q512)**
- **AC-014-8**: The app shall route `/notifications` to `NotificationsPage` in `ROUTES` (`App.tsx`) with no `nav` value. Signed out, it redirects to `/sign-in?returnTo=%2Fnotifications`, as `/account` does. Signed in, it shows the H1 "Notifications" (`tabIndex={-1}`), then the caption "From the last 30 days.", then a "Mark all as read" secondary button when any item is unread, then the items from `GET /api/notifications` in the API's order as a `ul` labelled "Notifications". Each item is an `li` holding:
  - one link, to `/tickets/<number>` (the number through `encodeURIComponent`), whose text is the item's sentence from the table below, with the ticket number in `text-mono`
  - the time in `isoDateTime`'s format inside `<time dateTime="…">` (`text-mono text-caption text-muted-foreground`)
  - when unread, a "New" badge (text, with the `primary` dot; not color alone) and the sentence in `text-label`; when read, `text-body`
  - an icon by kind, `aria-hidden`: `ArrowRightLeft` (state), `MessageSquare` (reply), `ShieldCheck` (decision)

  | Item | Sentence |
  |---|---|
  | `state` | "An Agent changed <number> to <stateLabel(toState)>." |
  | `reply` | "An Agent replied to <number>." |
  | `decision` `approve` | "A Moderator approved <your thing>." |
  | `decision` `reject` | "A Moderator didn't approve <your thing>." |
  | `decision` `make_public` | "A Moderator made <your thing> public." |
  | `decision` `take_down` | "A Moderator took down <your thing>." |
  | `decision` `appeal_overturn` | "Your appeal was accepted: <your thing> is published." |
  | `decision` `appeal_uphold` | "Your appeal was decided: the decision on <your thing> stands." |

  "<your thing>" is "<number>" for a ticket, "your reply on <number>" for a reply and "your internal note on <number>" for a note. Every string is React text; no response value is rendered as markup or followed as a URL. A reply by someone else on your ticket is always by an Agent, since only Agents reply to other people's tickets (AC-006-20), and a state change on your ticket by someone else is always an Agent's (AC-006-112), so "An Agent" names no one.
- **AC-014-9**: The Notifications page shall:
  - while loading, show three skeleton rows in the list's shape
  - with no items, show the empty state (design-spec §7, style guide §8): the mascot, "No notifications from the last 30 days.", "When an Agent replies to your ticket or changes its state, or a Moderator decides on something you wrote, it shows up here.", a secondary "Submit a Ticket" link to `/tickets/new`, and the dry line "Your humans have been suspiciously well behaved."
  - on a failed load, show "We couldn't load your notifications. Check your connection and try again." with a "Retry" button
  - on activating an unread item's link (click, Enter), send `POST /api/notifications/read` with its `id`, wait for it for at most 2 seconds whatever the result, dispatch `NOTIFICATIONS_CHANGED_EVENT`, and then navigate with the router; a modified click (Ctrl, ⌘, Shift, middle button) follows the link as usual and marks nothing; a read item's link just navigates
  - on "Mark all as read": disable it and show "Marking…"; on `200`, reload the list with one `GET /api/notifications` (so the page and its `unread` come from the server, not from guessing which items were marked) and dispatch `NOTIFICATIONS_CHANGED_EVENT`. When `unread` is then 0, announce "All notifications marked as read." in a polite live region and move focus to the H1 (the button is gone). Otherwise (more than 500 were unread, AC-014-5, or new ones arrived), announce "Some notifications are still unread. Press Mark all as read again." and keep focus on the button, which is enabled again; if that reload fails after the `200` (the marks are already saved), dispatch the event anyway and show the page's load-error state with "Retry" (or, on `401`, the signed-out message below) with focus on the H1, so the button never stays on "Marking…"; on `401`, "You're signed out. Sign in to see your notifications." with "Sign in to continue" (`loginUrl`, returning here); on anything else, "We couldn't mark your notifications as read. Try again." in an alert under the button, with the button enabled again
  - tokens only, keyboard operable with a visible focus ring, each item's link at least 44 px tall below 1024 px; axe-clean in both themes at both widths, with unread and read items, empty and in error

**The suite (Q514)**
- **AC-014-10** (E2E): The Playwright suite (`e2e/notifications.spec.ts`), at both viewports, shall:
  - sign in as a fresh `user`-role account the spec creates for itself (`createFreshAccount`, deleted afterwards), so other specs filing tickets as the seeded `user` in parallel can't add to its feed, and file a ticket with a unique summary, then sign in as `employee`, open it once it's published, add a reply, and change its state to "In Progress" (CHG-050's controls)
  - sign in as that account again, see the bell named "Notifications, 2 unread" with the badge "2", open it, and see "An Agent changed <number> to In Progress." and "An Agent replied to <number>.", each marked "New"
  - activate the state item, land on the ticket, and see the bell named "Notifications, 1 unread"
  - go back to `/notifications`, press "Mark all as read", see no "New" badge, focus on the H1, and the bell named "Notifications"
  - signed out, see no bell, and on `/notifications` land on the Sign in page
  - at 390 px, signed in, check the top bar doesn't scroll sideways
  - run axe on `/notifications` with unread items, after "Mark all as read", and on the empty state (as `moderator2`, which writes nothing anywhere in the suite), in both themes

## Design

```mermaid
sequenceDiagram
  participant B as Bell (AppShell)
  participant P as /notifications
  participant A as API
  participant D as Postgres
  B->>A: GET /api/notifications/count (route change, every 60 s visible)
  A->>D: feed(subject): state changes, replies, decisions on your things, last 30 days, minus notification_read
  A-->>B: { unread }
  P->>A: GET /api/notifications
  A-->>P: { items (50), unread }
  P->>A: POST /api/notifications/read { ids } or /read-all
  A->>D: BEGIN; account::lock; session still there?; INSERT read rows for ids in feed; COMMIT
  Note over A,D: hourly: prune_read deletes read rows > 30 days, in batches (SKIP LOCKED)
  P->>B: hhd:notifications-changed
```

- **Worked out, not stored.** Writing a notification row when each trigger happens would mean editing the reply route, the moderation worker, the decision and appeal routes and CHG-050's new `tickets/state.rs`, each in its own transaction, and then keeping the copies in step with erasure, the 30-day text purge and every cascade. Reading the three tables the triggers already write gives the same feed with no new writer, inherits each source row's lifecycle (an erased account's held ticket goes, and so do its notifications), and can't disagree with Ticket Detail. The cost is a three-part query on each count; each part starts from the caller's own tickets or replies, through `ticket_author_created_idx`, the reply and state change indexes on `(ticket_number, created_at)`, and the new `ticket_reply (author_subject, created_at)`, and is cut at 30 days and 100 rows.
- **Read marks per item, not a "last seen" time.** A watermark would have to be a time, and a state change's time is taken under a row lock that can commit after a later-dated reply (AC-006-116), so a watermark could pass over an item that hadn't committed yet and it would never show as unread. A row per read item is exact: "Mark all as read" inserts the items its own snapshot sees, up to 500 per press, and anything that commits later stays unread. Only items in the caller's feed can be marked, so an account's rows are bounded by its feed.
- **30 days.** Long enough to come back from a holiday to; it matches the chat and rejected-text windows (Q240, CHG-026), and it bounds both the query and the read marks. Older events are still on the ticket.
- **Who gets what.** The requester hears about what other people did to their ticket: an Agent's reply and an Agent's state change. Every author (requesters, and Agents for their replies and notes) hears what a Moderator decided about what they wrote, including Make Public, which changes who can read it, and appeal outcomes. Nobody hears about their own actions, the script (it's flavor, and before CHG-050 it was the only thing that changed), the classifier's automatic verdicts (the author is usually still on the page, and the badge says it), internal notes on their ticket (the requester can't see them), or Agent access changes (Q485 left telling the person out; it's an Admin action with no reason shown and no appeal yet). Staff get nothing for tickets they've worked: without assignment (Q506) there's no rule for which Agent a requester's reply is for. CHG-058 added that rule's consequence: the assignee hears about the ticket they hold (see "Assignee notifications (CHG-058)" below).
- **No names, ever.** The sentence says "An Agent" or "A Moderator" and the ticket number, and nothing else. Q378 already keeps Agents' names from requesters, and Moderators are out of character (Q89); the requester can read who did what on the ticket itself under the rules that already apply there. The ticket's summary isn't sent either: for a decision on your reply on someone else's ticket, that summary is another person's text, and the ticket may since have become unreadable to you. The number is one you already have: you filed the ticket or wrote on it.
- **Polling the count, not a push channel.** One small `GET` per route change and per minute per visible tab is cheap, works through Cloudflare and the single EC2 instance (Q345) with no long-lived connections, and needs no new dependency. Nothing on a help desk needs to arrive within the second; a websocket or SSE stream per tab would hold a connection open for every signed-in visitor for a count that changes a few times a day. The design spec's SSE (Q68) is for streaming a reply into a page the person is watching, not for this.
- **A page, not a dropdown panel.** A page is a link in the top bar, a list and a button: no popover, focus trap or second scroll area beside the chat panel and the search palette, and it works the same at 390 px. A panel is a later refinement if the page proves too far away.
- **Marked read when opened, or all at once.** Opening an item is the clear signal you've seen it; marking everything read on page load would clear items you scrolled past. Waiting at most 2 seconds for the mark keeps the bell right on the next page without stalling navigation when the API is slow.
- **The account lock on marks.** A mark that authenticated just before its account was erased would otherwise insert rows with the erased subject after erasure deleted them. Erasure takes the same lock (AC-003-45), so re-reading the session under it closes the window, as CHG-050 does for state changes (issue #142's lesson).
- **Demo and generated tickets.** Their authors are personas with `system:` subjects that never sign in, so there's no requester to tell. Real accounts' replies on them notify no one, and their scripted events never notify anyone.

## Security

`trust-boundary: true`: a new cross-account read (what other people did on your tickets), new stored data per account, and two write routes.

| STRIDE | Threat | Mitigation | Test |
|---|---|---|---|
| Spoofing | A cross-site page marks a signed-in person's notifications read | Same-origin `Origin` first on both `POST` routes (AC-014-4 step 1, ADR-0002) | `notifications/tests/mod.rs`: `ac_014_4_cross_origin_is_403_before_anything_else`, `ac_014_5_cross_origin_is_403` |
| Tampering | A caller marks someone else's items read, or fills the table with arbitrary ids | Only ids in the caller's own `feed`, computed in the same transaction, are inserted; others are skipped; 50 ids and 4 KiB per request (AC-014-4) | `notifications/tests/mod.rs`: `ac_014_4_ids_outside_the_feed_are_skipped`, `ac_014_4_shape_and_id_pattern_are_400`, `ac_014_4_body_over_4_kib_is_413` |
| Repudiation | Not applicable: a read mark is the person's own bookkeeping, not an action on anyone else. The log line carries only a count. | | `notifications/tests/mod.rs`: `ac_014_4_log_has_no_subject_or_ids` |
| Information disclosure | The feed shows a person another account's ticket, an Agent's or Moderator's name or subject, a Moderator's note, an internal note, or a held reply | `feed` starts from the caller's own tickets, replies and notes only (plain subject equality); replies must be published and not internal; the response has fixed fields with no name, subject, note, reason or text (AC-014-1, AC-014-2) | `notifications/tests/mod.rs`: `ac_014_1_only_your_tickets_and_content`, `ac_014_1_internal_notes_and_held_replies_are_not_items`, `ac_014_2_no_name_subject_note_or_text_in_any_response` |
| Information disclosure | The read route reveals whether a reply, decision or state change id exists for someone else | Ids outside the caller's feed are skipped silently with the same `200` (AC-014-4) | `notifications/tests/mod.rs`: `ac_014_4_ids_outside_the_feed_are_skipped` |
| Information disclosure | A shared browser shows the last person's count after sign-out, or a cache serves it to another | No bell or request while signed out; nothing in browser storage; `Cache-Control: no-store` and `Vary: Cookie` on every response (AC-014-2, AC-014-3, AC-014-7) | `NotificationBell.test.tsx`: `AC-014-7 signed out shows no bell and sends nothing`, `AC-014-7 writes nothing to storage`; `notifications/tests/mod.rs`: `ac_014_2_every_response_is_no_store` |
| Denial of service | Polling, a large account history or repeated marks load the database | One count per route change, per 60 s per visible tab and per 5 min per hidden tab, one in flight, none offline (AC-014-7, AC-002-58); the feed is cut at 30 days, 50 items and 100 for the count, through indexes; marks are bounded by the feed, at most 50 (`read`) or 500 (`read-all`) per request, and pruned at 30 days by the hourly run in batches of 500 with `SKIP LOCKED`, never inside a mark request, so concurrent marks can't deadlock (#167); the edge limit (Q290) covers both `POST` routes | `NotificationBell.test.tsx`: `AC-014-7 polls every 60 s while visible, one request at a time`, `AC-002-58 polls every 5 min while hidden and every 60 s while visible`; `notifications/tests/mod.rs`: `ac_014_2_fifty_items_and_count_capped_at_100`, `ac_014_6_prune_deletes_marks_older_than_30_days`, `ac_014_6_concurrent_marks_all_succeed_and_old_rows_are_still_pruned` |
| Elevation of privilege | A mark racing its account's erasure writes the erased subject's rows after erasure | Under `account::lock` the session is read again (`401`), as erasure takes the same lock (AC-014-4) | `notifications/tests/mod.rs`: `ac_014_4_erased_meanwhile_writes_nothing` |

**Accepted:** the `GET` routes sit outside the edge's `POST /api/*` limit (Q290), as every other read does; the client polls at most once a minute per tab, and a script polling faster gets only its own count. Item ids are the source rows' sequence numbers, so they hint at how many replies, decisions and state changes the site has had overall; reply and state change ids are already sent by `GET /api/tickets/:number`.

## Tests

| AC | Tests |
|---|---|
| AC-014-1 | `notifications/tests/mod.rs`: `ac_014_1_state_changes_by_others_on_your_ticket`, `ac_014_1_published_replies_by_others_on_your_ticket`, `ac_014_1_decisions_on_your_ticket_reply_and_note`, `ac_014_1_your_own_actions_are_not_items`, `ac_014_1_only_your_tickets_and_content`, `ac_014_1_internal_notes_and_held_replies_are_not_items`, `ac_014_1_scripted_events_verdicts_and_kb_decisions_are_not_items`, `ac_014_1_demo_generated_and_deleted_authors_get_nothing`, `ac_014_1_older_than_30_days_drops_out` |
| AC-014-2 | `notifications/tests/mod.rs`: `ac_014_2_items_newest_first_with_tie_order`, `ac_014_2_fields_per_kind`, `ac_014_2_unread_reflects_read_rows`, `ac_014_2_fifty_items_and_count_capped_at_100`, `ac_014_2_no_name_subject_note_or_text_in_any_response`, `ac_014_2_signed_out_is_401`, `ac_014_2_every_response_is_no_store` |
| AC-014-3 | `notifications/tests/mod.rs`: `ac_014_3_count_matches_the_list`, `ac_014_3_signed_out_is_401` |
| AC-014-4 | `notifications/tests/mod.rs`: `ac_014_4_cross_origin_is_403_before_anything_else`, `ac_014_4_signed_out_is_401`, `ac_014_4_body_over_4_kib_is_413`, `ac_014_4_shape_and_id_pattern_are_400`, `ac_014_4_marks_listed_items_once`, `ac_014_4_ids_outside_the_feed_are_skipped`, `ac_014_4_erased_meanwhile_writes_nothing`, `ac_014_4_log_has_no_subject_or_ids` |
| AC-014-5 | `notifications/tests/mod.rs`: `ac_014_5_cross_origin_is_403`, `ac_014_5_signed_out_is_401`, `ac_014_5_marks_every_unread_item`, `ac_014_5_marks_at_most_500_newest`, `ac_014_5_items_committed_after_the_snapshot_stay_unread` |
| AC-014-6 | `notifications/tests/mod.rs`: `ac_014_6_migration_replays`, `ac_014_6_constraints_reject_unknown_kinds`, `ac_014_6_prune_deletes_marks_older_than_30_days`, `ac_014_6_prune_works_in_batches_and_concurrent_prunes_delete_each_row_once`, `ac_014_6_prune_logs_the_count_only`, `ac_014_6_concurrent_marks_all_succeed_and_old_rows_are_still_pruned`, `ac_014_6_items_go_with_their_source_rows` |
| AC-014-7 | `NotificationBell.test.tsx`: `AC-014-7 names and badge for 0, 1, 99 and 100`, `AC-014-7 signed out shows no bell and sends nothing`, `AC-014-7 fetches on sign-in, route change, visibility and the changed event`, `AC-014-7 polls every 60 s while visible, one request at a time` (renamed by CHG-071), `AC-014-7 sends nothing offline and keeps the count on failure`, `AC-014-7 stays quiet when the count fetch fails: no badge, no crash`, `AC-014-7 a 401 clears the count and stops polling`, `AC-014-7 signing out forgets the count, so the next sign-in doesn't show it`, `AC-014-7 writes nothing to storage`, `AC-014-7 has no axe violations` (both themes, both widths); `AppShell.test.tsx`: `AC-014-7 the bell sits after Ask an Agent and the search icon and before the account area`; `lib/notifications-api.test.ts`: `AC-014-7 fetchUnreadCount maps 200 and 401`, `AC-014-7 fetchUnreadCount maps a network error, an abort and a bad body to status 0` |
| AC-014-8 | `NotificationsPage.test.tsx`: `AC-014-8 signed out redirects to sign in`, `AC-014-8 the heading, caption and list in order`, `AC-014-8 every sentence in the table`, `AC-014-8 unread items show New and read ones don't`, `AC-014-8 renders every value as text and builds only ticket paths` |
| AC-014-9 | `NotificationsPage.test.tsx`: `AC-014-9 loading, empty and error states`, `AC-014-9 opening an unread item marks it read, then navigates`, `AC-014-9 a slow mark still navigates after 2 s`, `AC-014-9 a modified click marks nothing`, `AC-014-9 Mark all as read clears, announces and moves focus`, `AC-014-9 Mark all as read reloads and says when some are still unread`, `AC-014-9 Mark all as read failures` (including a failed reload after a `200`), `AC-014-9 has no axe violations` (both themes, both widths, unread, read, empty and error); `lib/notifications-api.test.ts`: `AC-014-9 markRead and markAllRead send same-origin JSON and map each status` |
| AC-014-10 | `e2e/notifications.spec.ts`: `AC-014-10 a requester hears about a reply and a state change`, `AC-014-10 opening one and marking all read update the bell`, `AC-014-10 signed out there's no bell and the page asks to sign in`, `AC-014-10 the top bar fits at 390 px`, with axe in both themes at both viewports |
| AC-003-41, -45 | `auth/tests/account.rs`: `ac_003_41_export_lists_notification_reads`, `ac_003_45_erasure_deletes_notification_reads` |
| AC-011-5 | `lib/legal-content.test.ts`: `AC-011-5 the policy says what notifications are, who sees them and how long read marks are kept` |

## Assignee notifications (CHG-058)

Built by CHG-058 (`changes/archive/CHG-058-assignee-notifications/`). Implementation: `apps/api/migrations/20261225000001_assignee_notifications.sql`; `apps/api/src/notifications.rs` (`FEED`'s three assignee parts, `Item.assigned` and `Item.by`, `is_item_id`); `apps/api/src/tickets/assign.rs` (a take writes `from_subject`); `apps/api/src/account/erase.rs` (`ticket_assignment_change.from_anonymized`), `account/registry.rs` and `account/export.rs`; `apps/web/src/lib/notifications-api.ts`; `apps/web/src/pages/NotificationsPage.tsx` (`Sentence`, `iconFor`); `apps/web/src/lib/legal-content.ts`; `apps/web/e2e/assignee-notifications.spec.ts`.

### Acceptance criteria (EARS)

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

### Modified

- **AC-014-1** (modified): the feed also holds AC-014-11's rows. "No `system:` subject is ever a recipient" still holds.
- **AC-014-2** (modified): items carry `assigned` and, when it's `true`, `by`; `kind` may be `assignment`; the tie order ends with `assignment` (AC-014-13).
- **AC-014-4** (modified): the id pattern adds `assignment` (AC-014-14).
- **AC-014-6** (modified): `notification_read.item_kind` also allows `assignment` (AC-014-12). Its read rows are pruned and erased like the others.
- **AC-014-8** (modified): the sentence table and icons add AC-014-15's rows. "An Agent names no one" extends to "Another Agent" and "The requester": a role, never a person.
- **AC-014-9** (modified): the empty state's second line is AC-014-15's.

### Design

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

### Security

`trust-boundary: true`. The feed now reads tickets the caller didn't write, a new column stores another account's subject, and the mark route accepts a new id kind.

| STRIDE | Threat | Mitigation | Test |
|---|---|---|---|
| Spoofing | A cross-site page marks an Agent's assignee items read | Unchanged: same-origin `Origin` first on both mark routes (AC-014-4) | `notifications/tests/mod.rs`: the existing `ac_014_4_cross_origin_is_403_before_anything_else`, `ac_014_5_cross_origin_is_403` |
| Tampering | A caller marks another account's `assignment` items read, or fills `notification_read` with made-up `assignment` ids | Marks only for ids in the caller's own feed, computed in the same transaction (AC-014-14); 50 ids and 4 KiB per request, unchanged | `notifications/tests/mod.rs`: `ac_014_14_assignment_ids_are_accepted_and_marked`, `ac_014_14_other_accounts_assignment_ids_are_skipped` |
| Tampering | A take writes a `from_subject` the caller chooses, or one that races another take | The body has no such field; it's read from `assignee_subject` under `SELECT … FOR UPDATE`, after the stale check (AC-006-134 steps 8 and 11) | `tickets/tests/assign.rs`: `ac_006_134_take_over_stores_the_previous_holder`, `ac_006_134_take_of_unassigned_and_release_store_no_previous_holder`, `ac_006_134_concurrent_takes_store_the_holder_each_one_replaced` |
| Repudiation | An Agent denies being told about a take-over | Not applicable: a notification records nothing about its reader. The take is recorded with its actor (CHG-056). | none |
| Information disclosure | The assignee learns a name, a subject, a note, a held reply or a pulled ticket; the previous holder learns who took over | Fixed fields only; `by` is a fixed word; held, pending and internal rows excluded; held-ticket parts need `published`; no name or subject in the `assignment` item | `notifications/tests/mod.rs`: `ac_014_11_internal_notes_held_replies_and_decisions_are_not_assignee_items`, `ac_014_11_pulled_tickets_give_no_assignee_items`, `ac_014_13_no_name_or_subject_in_assignee_or_assignment_items` |
| Information disclosure | Someone who doesn't hold the ticket (another Agent, a requester, a former holder) gets its assignee items | The held-ticket parts match `assignee_subject` to the caller by plain equality, and only items since the latest change count; a former holder's items go when the ticket does | `notifications/tests/mod.rs`: `ac_014_11_only_the_current_assignee_gets_held_ticket_items`, `ac_014_11_items_from_before_the_take_are_not_items`, `ac_014_11_releasing_or_being_taken_over_drops_held_ticket_items` |
| Information disclosure | An erased account's subject stays in `from_subject` | Erasure rewrites it to `system:deleted` (AC-003-45 as modified); it's never in a response or the export | `auth/tests/account.rs`: `ac_003_45_erasure_anonymizes_from_subject`; `ac_003_41_export_has_no_from_subject` |
| Denial of service | An Agent holding many tickets, or with a long history of takes, slows every count poll | Held-ticket parts start from the `ticket_assignee` partial index and use the changes' `(ticket_number, created_at, id)` index for the cutoff; `assignment` rows come from a new partial index cut at 30 days; the caps (50, 100, 500) and the 30/hour take limit are unchanged | `notifications/tests/mod.rs`: `ac_014_12_migration_replays_and_backfills`, `ac_014_13_caps_hold_with_assignee_items` |
| Elevation of privilege | Notifications give an Agent whose access was turned off a view they shouldn't have | The items name only a published ticket's number, which anyone can read (AC-006-6); a former Agent who still holds a ticket can still release it (CHG-056), so hearing about it is consistent | `notifications/tests/mod.rs`: `ac_014_11_turned_off_holder_still_hears_about_published_tickets` |

**Accepted:** unread assignee items about a ticket you let go, or that was taken over, vanish with it (the `assignment` item says why in the take-over case). An Agent turned off by an Admin keeps hearing about tickets they still hold until they release them, someone takes them over, or the account is erased; that's what Ticket Detail shows them too. The backfill trusts that the previous `take` on a ticket was its holder, which CHG-056's rules guarantee.

### Tests

- **API** (`notifications/tests/mod.rs`, `tickets/tests/assign.rs`, `auth/tests/account.rs`): each new row kind and its `by`; every exclusion (own actions, notes, held replies, decisions, scripted events, releases, before the take, pulled tickets, demo tickets); only the current holder; items leaving on release and take-over; no duplicates; order and ties; caps; fields and no names; the mark route with `assignment` ids; the migration's replay, backfill and constraint; `from_subject` on take, release and concurrent takes; export and erasure.
- **Web** (`NotificationsPage.test.tsx`, `lib/notifications-api.test.ts`, `lib/legal-content.test.ts`): every new sentence, the icon, the unknown-kind fallback, the empty-state line, the type, the policy statements, and axe in both themes at both widths.
- **E2E** (`e2e/assignee-notifications.spec.ts`): AC-014-16.

| AC | Tests |
|---|---|
| AC-014-11 | `notifications/tests/mod.rs`: `ac_014_11_requester_reply_and_state_change_reach_the_assignee`, `ac_014_11_another_agents_reply_and_state_change_reach_the_assignee`, `ac_014_11_by_is_requester_or_agent`, `ac_014_11_a_moderator_or_admin_with_employee_is_by_agent`, `ac_014_11_take_over_reaches_the_previous_holder`, `ac_014_11_only_the_current_assignee_gets_held_ticket_items`, `ac_014_11_items_from_before_the_take_are_not_items`, `ac_014_11_an_event_at_the_take_time_is_not_an_item`, `ac_014_11_releasing_or_being_taken_over_drops_held_ticket_items`, `ac_014_11_internal_notes_held_replies_and_decisions_are_not_assignee_items`, `ac_014_11_own_actions_releases_and_scripted_events_are_not_items`, `ac_014_11_pulled_tickets_give_no_assignee_items`, `ac_014_11_no_item_appears_twice`, `ac_014_11_older_than_30_days_drops_out`, `ac_014_11_turned_off_holder_still_hears_about_published_tickets` |
| AC-014-12 | `notifications/tests/mod.rs`: `ac_014_12_migration_replays_and_backfills`, `ac_014_12_read_marks_accept_assignment_and_reject_unknown_kinds`; `tickets/tests/assign.rs`: `ac_006_134_take_over_stores_the_previous_holder`, `ac_006_134_take_of_unassigned_and_release_store_no_previous_holder`, `ac_006_134_concurrent_takes_store_the_holder_each_one_replaced` |
| AC-014-13 | `notifications/tests/mod.rs`: `ac_014_13_fields_for_assignee_and_assignment_items`, `ac_014_13_tie_order_ends_with_assignment`, `ac_014_13_unread_counts_assignee_items`, `ac_014_13_caps_hold_with_assignee_items`, `ac_014_13_no_name_or_subject_in_assignee_or_assignment_items` |
| AC-014-14 | `notifications/tests/mod.rs`: `ac_014_14_is_item_id_accepts_assignment`, `ac_014_14_assignment_ids_are_accepted_and_marked`, `ac_014_14_other_accounts_assignment_ids_are_skipped`, `ac_014_14_read_all_marks_assignee_items` |
| AC-014-15 | `NotificationsPage.test.tsx`: `AC-014-15 every assignee and assignment sentence`, `AC-014-15 the assignment icon`, `AC-014-15 an unknown kind falls back`, `AC-014-15 the empty state mentions assigned tickets`, `AC-014-15 has no axe violations with assignee items` (both themes, both widths); `lib/notifications-api.test.ts`: `AC-014-15 the item type carries assigned and by` |
| AC-014-16 | `e2e/assignee-notifications.spec.ts`: `AC-014-16 the assignee hears the requester's reply and state change`, `AC-014-16 a take-over tells the previous holder and drops their items` (with axe in both themes) |
| AC-014-1, -2, -4, -6, -8, -9 | the existing `notifications/tests/mod.rs`, `NotificationsPage.test.tsx` and `notifications.spec.ts` tests, unchanged except that items now carry `assigned: false` |
| AC-006-134, -135 | the AC-014-12 tests above; the existing `tickets/tests/assign.rs` tests, unchanged |
| AC-003-41, -45 | `auth/tests/account.rs`: `ac_003_41_export_has_no_from_subject`, `ac_003_41_not_included_mentions_assigned_tickets`, `ac_003_45_erasure_anonymizes_from_subject` |
| AC-011-5 | `lib/legal-content.test.ts`: `AC-011-5 the policy says assignees are notified, take-overs name no one, and what's stored and erased` |

### Left out (Q554)

Telling the requester when an Agent takes or releases their ticket; telling an assignee about internal notes, Moderator decisions on the ticket, scripted events or a takedown; keeping assignee items after you let a ticket go; notifying Agents about tickets they don't hold, or every Agent about new tickets; telling an Agent when an Admin turns Agent off (Q485); naming the requester or the other Agent; grouping several replies on one ticket into one item; email, push or any outside delivery; notification preferences or muting a ticket; a "Notifications" filter for assigned items; an assignee mark in queue rows; assigning to someone else. Each is its own change.

## Modified by CHG-061

Moderation edits (SPEC-009, `changes/archive/CHG-061-moderation-edit/`).

- **AC-014-2** (modified): `decision` may also be `edit_approve`, `appeal_restore` or `appeal_keep`. They reach the author through the existing decision parts of `feed`, with no change to its SQL.
- **AC-014-8** (modified): the sentence table adds:

  | Item | Sentence |
  |---|---|
  | `decision` `edit_approve` | "A Moderator edited and published <your thing>." |
  | `decision` `appeal_restore` | "Your appeal was accepted: your original text on <your thing> is back." |
  | `decision` `appeal_keep` | "Your appeal was decided: the edit to <your thing> stands." |

| AC | Tests |
|---|---|
| AC-014-2 | `notifications/tests/mod.rs`: `ac_014_2_edit_and_edit_appeal_decisions_reach_the_author`; `moderation/tests/edits.rs`: `ac_014_2_edit_decisions_are_stored_for_the_feed` |
| AC-014-8 | `NotificationsPage.test.tsx`: `AC-014-8 sentences for edits and edit appeals` |

**Implementation (CHG-061):** `apps/web/src/lib/notifications-api.ts` (the decision type), `apps/web/src/pages/NotificationsPage.tsx` (the three sentences).
