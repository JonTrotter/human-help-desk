---
id: SPEC-006
title: Tickets
status: implemented
touches: [api, web, db]
trust-boundary: true
decisions: [Q21, Q43, Q90, Q112, Q113, Q114, Q115, Q135, Q188, Q191, Q194, Q202, Q203, Q204, Q205, Q206, Q207, Q211, Q212, Q213, Q214, Q215, Q216, Q271, Q272, Q273, Q274, Q275, Q151, Q406, Q407, Q408, Q409, Q410, Q411, Q412, Q413, Q414, Q415, Q416, Q117, Q417, Q418, Q419, Q420, Q421, Q422, Q423, Q424, Q425, Q426, Q427, Q428, Q262, Q429, Q430, Q431, Q432, Q433, Q231, Q434, Q435, Q436, Q437, Q447, Q449, Q463, Q464, Q465, Q466, Q467, Q468, Q469, Q475, Q476, Q477, Q478, Q479, Q486, Q487, Q488, Q489, Q490, Q498, Q499, Q500, Q501, Q502, Q503, Q504, Q505, Q506, Q516, Q517, Q518, Q519, Q520, Q526, Q527, Q528, Q529, Q530, Q537, Q538, Q539, Q540, Q541, Q542, Q543, Q555, Q556, Q557, Q558, Q559, Q672, Q673, Q674, Q675, Q676, Q683, Q684, Q685, Q686, Q687]
---

# SPEC-006: Tickets

## Why
Tickets are the core of Human Help Desk. Bots file tickets about their humans. A signed-in User or Employee submits a ticket and lands on its detail page. Public visibility depends on moderation (Q90). There's no Spicy classifier yet, so every new ticket is held, visible only to its author and to staff, until a later change adds the classifier and the moderation queue (Q188). Replies follow the same held rule: a reply has exactly its ticket's audience (Q203).

## Scope
- In: the queue's Show menu and "Public" badge (CHG-037), the queue's Sort menu (CHG-046), the state stepper on Ticket Detail (CHG-048), the queue's moderation badges (CHG-038), `POST /api/tickets`, `GET /api/tickets/:number`, `GET /api/tickets` (the queue), the Submit a Ticket form at `/tickets/new` (with a signed-out sign-in prompt), the Ticket Detail page at `/tickets/:number`, the Ticket Queue at `/tickets`, `POST /api/tickets/:number/replies`, `POST /api/tickets/:number/notes` (internal notes, CHG-044), and the Activity section on Ticket Detail. Until moderation exists, the queue shows a User their own tickets and shows staff every ticket (Q191). Scripted Activity events, the scripted state and the SLA meter on Ticket Detail (CHG-017). Seed tickets: 12 public demo tickets with replies, seeded at startup when `DEMO_CONTENT=seed` (CHG-024). The scheduled seed generator (CHG-035): one model-written ticket per 6-hour UTC slot, off unless `SEED_GENERATOR=on`.
- In (CHG-050): state changes by Agents and requesters (`POST /api/tickets/:number/state`).
- In (CHG-054): the queue's Type and Priority menus, and `type` and `priority` on `GET /api/tickets`.
- In (CHG-077): the queue's "Clear filters" button.
- In (CHG-079): the warning before leaving with unsent ticket or reply text.
- Out: attachments, (suggested fixes shipped in CHG-036), LLM agent replies, assigning tickets to other accounts, assignee notifications and assignee marks in the queue (CHG-056 is self-assignment only), the public queue, filters beyond the tabs, `q`, the Show menu and the Type and Priority menus (CHG-037, CHG-054), sorting other than newest, oldest or highest priority (CHG-046), bulk actions, SLA columns, moderation and the Spicy classifier, and public visibility. The detail page renders only what exists now, with no empty placeholders.

## Acceptance criteria (EARS)
**API**
- **AC-006-1**: When a signed-in User or Employee sends `POST /api/tickets` with `type`, `affectedHuman` (`name`, `role` and `tenureYears`), `summary`, `description`, `impact` and `urgency`, the API shall create the ticket and return `201` with its `number`. If there's no session, it shall return `401`. If the session has no `user` or `employee` role, it shall return `403`. State-changing requests need a same-origin `Origin` header (ADR-0002), or they get `403`. Moderators and Admins file tickets only if they also hold `user` or `employee`. Filing is a User or Employee action (Q43), and reading is broader (AC-006-6).
- **AC-006-11**: The API shall run checks in this order, and the first failure wins:
  1. `Origin` (`403`)
  2. session (`401`)
  3. role (`403`)
  4. body size (`413`)
  5. JSON shape and unknown fields (`400`)
  6. field validation (`400`)

  So an unauthenticated or cross-origin caller can never probe body validation.
- **AC-006-2**: The API shall validate every field before writing, and return `400` with the JSON error body naming the first invalid field:
  - `type` is one of `incident`, `request`, `problem` or `change`
  - lengths are counted in Unicode scalar values (Rust `chars()`). Every text field is trimmed of leading and trailing whitespace before checking and storing, and a whitespace-only value counts as empty
  - `summary` is 5–120 after trimming
  - `description` is 10–4000 after trimming
  - `affectedHuman.name` is 1–60 and `role` is 1–60, both after trimming
  - `tenureYears` is an integer from 0 to 80
  - `impact` and `urgency` are each `high`, `medium` or `low`
  - unknown fields are rejected
  - bodies over 32 KiB get `413`. That leaves room for a 4000-scalar description of 4-byte characters (16,000 bytes) plus the other fields. Add boundary tests at exactly the maximum length with multi-byte characters, and at the maximum length plus one.
- **AC-006-3**: The ticket number shall be the type's prefix (`INC`, `REQ`, `PRB` or `CHG`) plus 7 digits, unique across all tickets, from a database sequence (never computed by the client).
- **AC-006-4**: Priority shall be calculated on the server from impact and urgency using the standard ITSM matrix. The submitted value is never trusted.

  | Impact × urgency | high | medium | low |
  |---|---|---|---|
  | high | P1 | P2 | P3 |
  | medium | P2 | P3 | P4 |
  | low | P3 | P4 | P4 |
- **AC-006-5**: A new ticket shall start in state `new`, with visibility `held` (Q188). It records the author and the creation time.
- **AC-006-6**: When a client requests `GET /api/tickets/:number`, the API shall return the ticket (number, type, summary, description, affected human, priority, state, created time, and the author's display name) to its author or to an Employee, Moderator or Admin. Anyone else gets `404`, signed in or not, so held tickets aren't revealed. A malformed number also gets `404`.

- **AC-006-12**: When a signed-in visitor requests `GET /api/tickets`, the API shall return a page of tickets, newest first, each with `number`, `type`, `summary`, `priority`, `state`, `createdAt`, and the affected human's display string. *(Modified by CHG-059: each item also carries `assignee` and `assigneeName`, AC-006-141.)*
  - A User (with no staff role) sees only tickets they authored.
  - An Employee, Moderator or Admin sees all tickets.
  - Signed out, the API returns `401`.
  - Every response, list or error, carries `Cache-Control: no-store` and `Vary: Cookie`, so a shared cache or the back button can't show one account's list to another.
- **AC-006-13**: The list shall accept `tab` (`open` = every state except `resolved`, `resolved_disputed` and `rejected`; `resolved` = those three; `all`), `q` (a case-insensitive substring of the number or summary, trimmed, 1–100 Unicode scalars), and `page` (a positive integer, 20 per page). It shall return `total` and per-tab counts for the visitor's own scope. Invalid values return `400` with the JSON error body.
  - `tab` defaults to `open`, on the API and on the page.
  - A `page` past the last page returns `200` with an empty list and the real `total`. It's never `400`.
  - In `q`, the characters `%`, `_` and `\` are escaped and matched literally, with `ILIKE … ESCAPE '\'`.
- **AC-006-14**: Every value shall be a bound parameter, and the scope filter (author or all) shall be applied in SQL, not after fetching. A User can never learn the existence, count or content of another account's tickets through filters, counts or page numbers.

**Page**
- **AC-006-7**: `/tickets/new` shall show the Submit a Ticket form (design-spec §5): *(Modified by CHG-079: while the form holds text, leaving the page asks the browser's confirmation, AC-006-147.)*
  - type radio cards, pre-selected from a valid `?type=` (CHG-007's rule)
  - Affected human fields, Summary and Description
  - Impact and Urgency selects, with a live, read-only calculated priority showing `P1`–`P4` in mono with its label
  - a submit button

  Signed out, the page shall show a plain-language prompt to sign in, with a button that returns here afterwards. This replaces CHG-007's "not open yet" state.

  Modified by CHG-041: Summary and Description may start filled in from a chat, with the note and focus of AC-010-47 (SPEC-010). Tests: the existing AC-006-7 tests, plus `pages/NewTicketPage.test.tsx`, `AC-010-47 a chat draft fills Summary and Description, shows the note and focuses the first empty field`.
- **AC-006-8**: Every field shall have a visible label. Errors show inline, tied to the field with `aria-describedby`, with focus moved to the first invalid field. Server `400` errors map to the same inline messages.
- **AC-006-9**: After submitting, the app shall go to `/tickets/:number`. That page shows the breadcrumb, the number in mono, the H1 summary, type, priority and state badges (state uses the deadpan label from the style guide), the description, and a Details panel (affected human formatted as "Name (Role, N yrs)", priority, type, and created time in ISO UTC). It also shows the ticket's moderation note or caption (AC-009-18).
- **AC-006-19** (CHG-012): When a signed-in visitor requests `GET /api/tickets` with `mine=true`, the API shall limit the rows, `total` and per-tab counts to tickets that visitor authored, whatever their role.
  - `mine` can only narrow the scope from AC-006-12. It never widens it, and the author is always the session's subject, never a value from the request.
  - The scope decision stays in `scope_for`, which now takes `mine`.
  - `mine` accepts only `true`. Any other value, or a repeated `mine`, returns `400` with the JSON error body.
  - Without `mine`, the scope is unchanged (AC-006-12).
  - The check order is unchanged: signed out returns `401` before any parameter is parsed. Every response keeps `Cache-Control: no-store` and `Vary: Cookie`.

- **AC-006-15**: The page `/tickets` shall show the H1 "Ticket Queue", tabs with counts (Open, Resolved, All), a labelled filter input, and the list: *(Modified by CHG-059: rows have an "Assignee" column after "State", and cards an "Assignee:" line between the state and the created time, AC-006-142.)*
  - Desktop (1024px and wider) uses a table: a Table Header plus Ticket Rows with the number in mono, a priority chip (`P1`–`P4` in text, never color alone), type, summary, state label and created time.
  - Below 1024px, it uses Ticket Cards with the same data in the same order (design-spec §3).
  - Each item links to `/tickets/:number`.
- **AC-006-16**: Pagination shall use numbered pages on desktop and "Load more" on mobile (design-spec §5). The tab, `q` and page live in the URL, so a link restores the view.
  - **Desktop:** `?page=N` shows only page N.
  - **Mobile:** "Load more" appends the next page and sets `page=N`. Opening `?page=N` on mobile loads pages 1 to N in order.
- **AC-006-17**: The page shall have loading, empty ("No tickets yet", with a link to Submit a Ticket) and error states with Retry (§7). Signed out, it shows a plain-language sign-in prompt that returns here afterwards. *(Modified by CHG-077: the signed-in empty state also has AC-006-145's "Clear filters" when a filter is applied.)*
- **AC-006-10** (E2E): The Playwright suite shall sign in as the seeded `user` account, file an Incident, land on its detail page and see its number. It then signs out and confirms the ticket's URL shows not-found. axe runs on `/tickets/new` (signed in and out) and on the detail page, in both themes at both viewports.

- **AC-006-18** (E2E): The Playwright suite shall:
  - sign in as `user` and file 2 tickets
  - see both on `/tickets` and filter to one
  - sign in as `employee` (the seeded staff account) and see tickets from other accounts
  - run axe on `/tickets` (signed in, and signed-out prompt) in both themes at both viewports

**Replies API (CHG-015)**
- **AC-006-20** (CHG-015): When the ticket's author, or a signed-in Employee, sends `POST /api/tickets/:number/replies` with a JSON body `{ "body": "…" }`, the API shall store the reply and return `201` with the stored reply (the AC-006-23 reply shape). It also sets `Location: /api/tickets/:number`.
  - The author may reply only while they still hold `user` or `employee` (`can_file_tickets`).
  - Moderators and Admins can read every ticket (AC-006-6), but they can't reply unless they also hold `employee` or are the ticket's author (Q204).
  - The reply check lives with the other role checks, as `CurrentUser::can_reply_to(ticket_author_subject)` in `apps/api/src/auth.rs`.
- **AC-006-21** (CHG-015): The reply endpoint shall run its checks in this order, and the first failure wins:
  1. `Origin` isn't same-origin (ADR-0002): `403`
  2. no session: `401`
  3. the number is malformed, the ticket doesn't exist, or the caller can't read it (AC-006-6): `404`, with the same body as `GET /api/tickets/:number`, so a reply can't reveal that a held ticket exists
  4. the caller can read the ticket but can't reply (AC-006-20): `403`
  5. body over 32 KiB: `413`
  6. not a JSON object with exactly one field, `body`, which is a string: `400` (no `field`)
  7. `body` invalid: `400` with `"field": "body"`. It's trimmed of leading and trailing whitespace, then it must be 1–2,000 Unicode scalar values (Rust `chars()`), and whitespace-only counts as empty.
  8. the ticket already has 200 replies: `409` (AC-006-24)

  Every response, success or error, carries `Cache-Control: no-store` and `Vary: Cookie`. Add boundary tests at exactly 2,000 four-byte characters (8,000 bytes), at 2,000 astral characters sent as `\uXXXX\uXXXX` escapes (24,000 bytes; both fit the 32 KiB limit, which covers any JSON escaping of a valid body), and at 2,001.
- **AC-006-22** (CHG-015): The API shall take everything except the text from the server, never from the request:
  - the author's subject and display name come from the session
  - the role label is `requester` when the author's subject is the ticket's author, and `agent` otherwise. It's fixed when the reply is written.
  - the visibility is `held` (Q188, Q203)
  - the creation time is the database's `now()`, and the id is generated by the database

  Storing a reply doesn't change the ticket's state, priority or any other field.
- **AC-006-23** (CHG-015): `GET /api/tickets/:number` shall add two fields for the readers AC-006-6 allows:
  - `replies`: every reply on the ticket, oldest first (by creation time, then id). Each reply has `id`, `body`, `authorName`, `authorRole` (`requester` or `agent`), `createdAt` (ISO 8601 UTC, as AC-006-6), and `visibility`. It never includes the author's subject.
  - `canReply`: `true` when the caller passes `can_reply_to` (AC-006-20), otherwise `false`.

  Replies are returned only inside this response. They never appear in `GET /api/tickets`, its counts or its `q` search, or on Home. Everyone who can't read the ticket gets the AC-006-6 `404`, so held replies have exactly the held ticket's audience (Q203).
- **AC-006-24** (CHG-015): A ticket shall hold at most 200 replies. The API shall lock the ticket's row (`SELECT … FOR UPDATE`) in the same transaction that counts the replies and inserts the new one, so concurrent posts can't pass the limit. The 201st reply gets `409` with "This ticket has reached 200 replies. Submit a new ticket to continue." and nothing is written.

**Replies on Ticket Detail (CHG-015)**
- **AC-006-25** (CHG-015): The Ticket Detail page shall show an "Activity" section (H2) after the description in the main column. Below 1280px it follows the Details panel, as the page already stacks. Entries are oldest first at every width (Q206). Each entry is an `article` showing:
  - the author's display name
  - the role label, "Requester" or "Agent", as text after a middle dot
  - the time in the style guide format (`2026-12-01 09:14 UTC`, Mono), inside `<time dateTime="…">` with the ISO value
  - the body as paragraphs (split on a blank line, as the description is)

  With no replies, the section shows "No replies yet." The page still loads the ticket with one request, and doesn't poll.
- **AC-006-26** (CHG-015): While `canReply` is `true`, the Activity section shall end with a reply form:
  - a `textarea` with the visible label "Reply" and the placeholder "Write a reply… the human will not read it."
  - the caption "Only the requester and help desk staff can see replies for now."
  - one primary button, "Send"

  While `canReply` is `false`, there's no form, no caption, and no disabled or placeholder control.
- **AC-006-27** (CHG-015): When the visitor sends a reply, the form shall: *(Modified by CHG-079: while the field holds text, leaving the page asks the browser's confirmation, AC-006-148; after a `201` clears it, nothing is asked.)*
  - check it on the client first, with the same rules and messages as the API: empty gives "Required. Replies cannot be left blank.", and over 2,000 characters gives "Keep replies to 2,000 characters or fewer."
  - show errors inline below the field, tied to it with `aria-describedby` and `aria-invalid`, with focus moved to the field. A server `400` maps to the same message, and a `409` shows the server's message the same way.
  - disable the button and show "Sending…" on it while the request runs, so a second click can't post twice
  - on `201`: append the returned reply to the end of the list, clear the field, keep focus in it, and announce "Reply sent." in a polite live region
  - on `401`: keep the text and show "You're signed out. Sign in to send your reply." with a "Sign in to continue" link that returns to this ticket (`loginUrl`)
  - on any other failure: keep the text and show "We couldn't send your reply. Check your connection and try again." in an alert
- **AC-006-28** (CHG-015): Reply bodies and author names shall render as React text only, never as HTML and never auto-linked. Nothing in a reply changes the page's structure.
- **AC-006-29** (E2E) (CHG-015): The Playwright suite shall:
  - sign in as `user`, file a ticket, and send a reply on its detail page. It appears at the end of Activity with "Requester" and the text.
  - sign in as `employee`, open the same ticket, see the user's reply, and send a reply. It shows "Agent".
  - sign in as `user` again, reload the ticket, and see both replies, oldest first
  - sign out and confirm the ticket's URL still shows not-found
  - run axe on the detail page with replies and the reply form showing an inline error, in both themes at both viewports

**Scripted events API (CHG-017)**
- **AC-006-30** (CHG-017): The API shall compute a ticket's script, its full schedule of up to 8 scripted events, as a pure function of the ticket's `number`, `priority` and creation time. It takes no other input: no clock, no OS randomness, no request data and no database state.
  - The same inputs always give the same script, on every server and every release that doesn't change this criterion.
  - The seed is the FNV-1a 64-bit hash (offset basis `0xcbf29ce484222325`, prime `0x100000001b3`) of the number's ASCII bytes. It seeds a SplitMix64 generator (increment `0x9E3779B97F4A7C15`, then the standard mixing steps with `0xBF58476D1CE4E5B9` and `0x94D049BB133111EB`; all arithmetic wraps).
  - Each choice is `next() % n`, drawn in this fixed order: (1) acknowledgement line, (2) triage offset, (3) triage line, (4) start-work offset, (5) start-work line, (6) pause start, (7) pause pair, (8) pause length, (9) waiting offset, (10) waiting line, (11) at-risk line, (12) breach line. An offset range `lo–hi` is `lo + next() % (hi − lo + 1)` whole minutes.
  - Reading a ticket never writes anything. There's no table, job or migration.
- **AC-006-31** (CHG-017): The script shall have these steps, in this order. "SLA minute" means minutes of SLA clock time since creation, which doesn't count the pause.

  | Step | `kind` | When (SLA minute) | Text |
  |---|---|---|---|
  | 1 | `acknowledged` | 0 | one line from pool A |
  | 2 | `state_changed` (`new` → `triaged`) | 2–6 | "State changed: New → Triaged." then a line from pool B |
  | 3 | `state_changed` (`triaged` → `in_progress`) | 15–30 | "State changed: Triaged → In Progress." then a line from pool C |
  | 4 | `sla_paused` | 45–75 | the pause line of one pair from pool D |
  | 5 | `sla_resumed` | step 4 plus a pause of 30–60 wall-clock minutes | the resume line of the same pair |
  | 6 | `state_changed` (`in_progress` → `waiting_on_human`) | 90–110 | "State changed: In Progress → Awaiting Human Feelings." then a line from pool E |
  | 7 | `escalated` | 50% of the SLA target | one line from pool F |
  | 8 | `sla_breached` | 100% of the SLA target | one line from pool G |

  - An event's time is the creation time (whole seconds, rounded down) plus its SLA minute, plus the pause length when the event comes after the pause starts. Step 5 is the pause's end.
  - With these ranges, the steps always fall in this order and at distinct times, for every priority (P1's 50% is minute 120, after step 6's latest minute, 110).
  - The script has no further steps. It never reaches `resolved`, `resolved_disputed` or `rejected`, so a scripted ticket stays in the Open tab (AC-006-34).
  - Event text never includes anything a visitor typed: not the summary, description or the affected human's name or role. The lines say "affected human".
- **AC-006-32** (CHG-017): The SLA target shall come from the ticket's priority: P1 4 hours, P2 8 hours, P3 24 hours, P4 72 hours. At a moment `t` after creation, the elapsed SLA time is the wall-clock time since creation minus the part of the pause that has passed. While `t` is inside the pause, the SLA is paused and elapsed time doesn't grow. Elapsed time keeps growing after the target, so the SLA can be breached by any amount.
- **AC-006-33** (CHG-017): `GET /api/tickets/:number` shall add two fields for the readers AC-006-6 allows. "Now" is the database's `now()`, read in the same query as the ticket.
  - `events`: the script's steps whose time is at or before now, in step order. Each has `step` (1–8), `kind`, `at` (ISO 8601 UTC, as `createdAt`) and `text`. Steps that aren't due yet are never sent.
  - `sla`: `targetSeconds`, `elapsedSeconds` (at now, AC-006-32), and `pausedNote`. While the SLA is paused, `pausedNote` is the text of step 4, and otherwise it's `null`.

  Everyone else still gets the AC-006-6 `404`, and every response keeps `Cache-Control: no-store` and `Vary: Cookie`. Events never appear in the queue's rows, counts or `q` search, or on Home. Replies are unchanged.
- **AC-006-34** (CHG-017): While a ticket's stored state is `new`, the API shall report its scripted state: the `to` state of the latest due `state_changed` event, or `new` when none is due. That's the `state` in `GET /api/tickets/:number` and in each `GET /api/tickets` item, so Ticket Detail, the Ticket Queue and Home's My open tickets agree. When the stored state is anything else, the API reports the stored state. `POST /api/tickets/:number/state` writes it (AC-006-115, CHG-050); the rule is unchanged.
  - The queue's tabs, counts and `q` still filter on the stored column. Scripted states are all open states, so a ticket's tab never disagrees with the state it shows.
  - The queue reads now from the database in the same query, so its states agree with Ticket Detail at the same moment.

**Scripted events on Ticket Detail (CHG-017)**
- **AC-006-35** (CHG-017): The Activity section (AC-006-25) shall show the ticket's `events` and `replies` in one list, oldest first by time. When an event and a reply share a time, the event comes first. A system entry is visibly different from a reply, and says it's automated:
  - it's an `article` without a card: a small decorative dot (`aria-hidden`) on a thin vertical rule, then the text in `text-small text-muted-foreground`
  - after the text, the caption "Automated" and the time in the style guide format inside `<time dateTime="…">` (Mono), separated by a middle dot
  - it never shows a name, an avatar, a role label or the reply form's controls

  Event text renders as React text only, never as HTML (as AC-006-28). "No replies yet." now shows after the last entry whenever the ticket has no replies, because every ticket has at least the acknowledgement.
- **AC-006-36** (CHG-017): Ticket Detail shall show an SLA meter (design-spec §6.1 and §11, Penpot "SLA"):
  - an H2 "Time to resolution" in the Overline style
  - the time remaining (`targetSeconds − elapsedSeconds`) in Mono Large: `HH:MM:SS` under 24 hours, `Nd HH:MM` from 24 hours, and with a leading `-` once breached (`-03:14:09`, `-1d 02:00`)
  - a progress bar (`role="progressbar"`, accessible name "SLA elapsed", `aria-valuemin` 0, `aria-valuemax` 100, `aria-valuenow` the elapsed percentage capped at 100)
  - a caption: the elapsed percentage, rounded down, then a middle dot and "on track" (under 50%), "breach expected" (50–99%) or "breached" (100% and over), for example "72% elapsed · breach expected". While paused, the caption ends with the `pausedNote` instead: "34% elapsed · SLA paused: affected human is at lunch."
  - tone: `success` under 50%, `warning` from 50%, `danger` from 100%, and `muted-foreground` while paused, on the timer and the bar. The caption always carries the state in words, so color is never the only signal.

  From 1280px it's the first card in the right rail, above Details. Below 1280px it comes after the ticket header and before the description (design-spec §3).
- **AC-006-37** (CHG-017): The SLA meter shall count down once a second from the response's snapshot: elapsed is `elapsedSeconds` plus the whole seconds since the response arrived. While `pausedNote` is set, it doesn't tick.
  - The page doesn't poll or refetch. A scripted event, pause or resume that falls due while the page is open shows on the next load.
  - The timer isn't announced as it ticks (`aria-live="off"`). When the meter crosses 50% or 100% while the page is open, a visually hidden polite live region says "SLA at risk." or "SLA breached." once.
  - The interval stops when the page unmounts.
- **AC-006-38** (E2E) (CHG-017): The Playwright suite shall:
  - sign in as `user` and file a ticket. On its detail page, Activity starts with one system entry with "Automated" and a pool A line, the state badge says "New", and the SLA meter shows "Time to resolution", a `HH:MM:SS` timer and "0% elapsed · on track".
  - see the timer count down within a few seconds
  - send a reply and see it after the system entry
  - see the same state, "New", for the ticket on `/tickets`
  - run axe on the detail page with the system entry, the SLA meter and a reply, in both themes at both viewports

  Later steps need hours of wall-clock time, so the API tests cover them by backdating `created_at`, and the component tests cover them with fixtures.

## Design
- **Layout and components:** design-spec §5 (Submit a Ticket and Ticket Detail rows) and the A · Clarity screens. Tokens only. Priority badges use the `priority-p1`…`priority-p4` tokens.
- **Auth:** `CurrentUser` now carries the session's `subject` (never serialized, so `/api/me` is unchanged). Role checks live in one place, `CurrentUser::can_file_tickets` and `CurrentUser::is_staff` in `apps/api/src/auth.rs`. `Auth::is_same_origin` compares `Origin` with `PUBLIC_URL`; with sign-in off nothing is same-origin.
- **API (`apps/api/src/tickets.rs`):** `create_ticket` runs the AC-006-11 order by hand (origin, session, role, then `to_bytes` with the 32 KiB limit, then `serde` with `deny_unknown_fields`, then `validate`). Field values are deserialized as untyped JSON so validation can name the first bad field. A field error is `400` with `{ "error": <message>, "field": <name> }`, where the name is `type`, `affectedHuman.name`, `affectedHuman.role`, `affectedHuman.tenureYears`, `summary`, `description`, `impact` or `urgency`. A shape error has no `field`. Every ticket response is `Cache-Control: no-store`. `GET` answers one identical `404` body for a malformed number, a missing ticket, and a ticket the caller can't read.
- **Data (`apps/api/migrations/20261202000001_tickets.sql`):** a `ticket` table with check constraints on number, type, levels, priority, tenure and visibility, one shared `ticket_number_seq` (1–9,999,999, no cycle) so the 7 digits are unique across prefixes, and an `(author_subject, created_at)` index. The author's display name is stored at filing time. `createdAt` is returned as ISO 8601 UTC (`2026-12-01T09:14:05Z`) and shown as `2026-12-01 09:14 UTC`.
- **Web:** `src/lib/tickets-api.ts` (client validation with the same rules and messages as the API, the priority matrix for display, labels, `createTicket`, `fetchTicket`), `src/lib/use-me.ts` (shared with `AppShell`), `src/pages/NewTicketPage.tsx`, `src/pages/TicketPage.tsx` (Ticket Detail; it has no test file of its own, and its tests are in `src/pages/NewTicketPage.test.tsx`), and the `/tickets/:number` route.
- **Ticket Queue API (CHG-010):** `GET /api/tickets` in `tickets.rs`. Session first (`401`), then `parse_list_query` (`400` for an unknown `tab`, an empty or over-100-scalar `q`, a `page` that isn't a positive `u32`, or a repeated parameter; other parameters are ignored). `scope_for` is the one place that decides scope: Employees, Moderators and Admins get every ticket, and everyone else (including a signed-in account with no role) gets only their own. Counts for all three tabs come from one grouped `count(*) FILTER (…)` query with the same scope and `q`, so `total` is the current tab's count. Rows are `ORDER BY created_at DESC, number DESC LIMIT 20 OFFSET …`. `like_pattern` escapes `%`, `_` and `\` for `ILIKE … ESCAPE '\'`. `affectedHuman` is the "Name (Role, N yrs)" string. Every ticket response now carries `Vary: Cookie` as well as `no-store`.
- **Data (CHG-010):** `20261203000001_ticket_queue.sql` adds `ticket_created_idx` on `(created_at)` for the staff view.
- **Ticket Queue page (CHG-010):** `src/pages/TicketQueuePage.tsx` and the `/tickets` route. `matchMedia('(min-width: 1024px)')` picks the table with numbered pages or the cards with "Load more". Tabs are links with `aria-current`. The URL is untrusted: an unknown tab falls back to Open, a bad page to 1, and `q` is cleaned with the KB's `cleanQuery`. A `401` from the list shows the sign-in prompt. `fetchTicketQueue`, `PRIORITY_BADGE` and `isoDateTime` live in `src/lib/tickets-api.ts`.
- **`mine` (CHG-012):** `parse_list_query` also reads `mine` (only `true`, at most once). `scope_for(user, mine)` returns the session's subject when `mine` is set, for every role, and otherwise keeps the AC-006-12 rule. The rows and counts queries bind that one scope, so there's no SQL change. Home calls `fetchTicketQueue({ tab: 'open', page: 1, mine: true })` (SPEC-004, AC-004-10). The Ticket Queue UI has no `mine` filter.
- **Replies (CHG-015):** `apps/api/src/tickets/replies.rs`. `create_reply` runs the AC-006-21 order by hand: origin, session, the number pattern and one `SELECT author_subject` for the AC-006-6 read rule (`404`, same body as `GET`), then `CurrentUser::can_reply_to(ticket_author_subject)` (the author while they hold `user` or `employee`, or any Employee), then `to_bytes` with 32 KiB, then `parse_reply_body` (a JSON object only, since serde would accept `["…"]` for a one-field struct, then `deny_unknown_fields` on `{ body: String }`, so a non-string `body` is a step 6 shape error), then `validate_reply`. The insert is one transaction: `SELECT … FOR UPDATE` on the ticket's row, `count(*)` of its replies (`409` at 200), then `INSERT … RETURNING`. `get_ticket` reads replies only after the read check and adds `replies` (oldest first by `created_at, id`) and `canReply`. Replies never touch the queue's queries. Migration `20261204000001_ticket_replies.sql` adds `ticket_reply` with `CHECK`s on length, role and visibility, and an index on `(ticket_number, created_at, id)`.
- **Activity (CHG-015):** `src/pages/ticket/TicketActivity.tsx` renders the H2 "Activity", Activity Entries (muted surface, name in `text-label`, role and time in `text-caption text-muted-foreground`, `<time>` in mono), "No replies yet.", and the reply form while `canReply`. On Ticket Detail's grid it's the third child: `xl:col-start-1` under the description, while Details spans both rows (`xl:row-span-2`), so below 1280px it follows Details. A sent reply is appended in state. `validateReply`, `sendReply` and `ReplyFieldError` live in `src/lib/tickets-api.ts`; a `401` reuses `SignedOutError`.
- **Scripted events and the SLA (CHG-017):** `apps/api/src/tickets/script.rs` holds pure functions with no I/O: `fnv1a64`, `SplitMix64`, `script(number, priority, created_epoch)`, `due_events`, `sla_at`, `effective_state` and `iso_utc` (days-to-civil-date), plus the only copy of the event lines (pools A to G). `get_ticket` (`TICKET_SQL`) and the queue's row query (`QUEUE_COLUMNS`) read `floor(extract(epoch FROM created_at))::bigint AS created_epoch` and `floor(extract(epoch FROM now()))::bigint AS now_epoch` in the same query, so there's no clock in Rust and no second query. The script is computed only after the AC-006-6 read check. Tabs, counts and `q` still filter on the stored `state`. On the web, `src/pages/ticket/SlaMeter.tsx` is the first grid child (`xl:col-start-2 xl:row-start-1`), so below 1280px it follows the header, and Details moves to `xl:row-start-2`. Its timer and bar tones are plain class strings, because `cn()`'s tailwind-merge would drop `text-mono-lg` as a conflicting `text-*`. `TicketActivity.tsx` merges `events` and `replies` with a stable sort (events first on a tie) and renders `SystemEntry` (`data-kind="system"`) next to `ActivityEntry` (`data-kind="reply"`). `formatSlaRemaining` and `slaStatus` live in `src/lib/tickets-api.ts`.
- **Copy:** the signed-out prompt and the "awaiting review" notice are plain language (style guide §3).

## Security
| STRIDE | Threat | Mitigation | Test |
|---|---|---|---|
| Spoofing | A caller files as someone else, or without signing in | The author comes from the server session (`CurrentUser.subject`), never from the body. No session gets `401`. | `ac_006_1_no_session_is_401_and_no_filing_role_is_403`, `ac_006_1_sign_in_off_refuses_tickets` |
| Tampering | Cross-site form posts, or a client-chosen number or priority | Same-origin `Origin` check first (ADR-0002). The number comes from the database sequence, and priority is calculated on the server. | `ac_006_1_cross_origin_or_missing_origin_is_403`, `ac_006_3_numbers_use_the_type_prefix_and_are_unique_from_the_sequence`, `ac_006_4_priority_is_calculated_on_the_server` |
| Repudiation | An author denies filing a ticket | The author's subject, display name and creation time are stored at filing time. | `ac_006_5_new_tickets_are_new_and_held_with_author_and_time` |
| Information disclosure | Held tickets leak to other users or to signed-out visitors, or through probing | One identical `404` for malformed, missing and unreadable tickets. `Cache-Control: no-store`. An unauthenticated caller can't probe validation (AC-006-11). | `ac_006_6_everyone_else_gets_the_same_404`, `ac_006_11_checks_run_in_order_and_the_first_failure_wins` |
| Denial of service | Oversized or malformed bodies | 32 KiB body limit (`413`), strict shape, and field length limits before any write. | `ac_006_2_multi_byte_maximums_fit_and_bodies_over_32_kib_get_413`, `ac_006_2_api_returns_400_naming_the_field_and_writes_nothing` |
| Denial of service | **Accepted risk (pending Jon's confirmation).** A signed-in User or Employee scripts valid `POST`s. Each one uses a value of `ticket_number_seq` (at most 9,999,999, no cycle, because AC-006-3 fixes the 7 digits) and adds a row of up to about 16 KB. Once the sequence runs out, every filing returns `500` until the sequence is reset by hand. | Filing needs a signed-in User or Employee. Rate limiting is the platform's edge protection (Q99), as it is for the KB writes (Q182). It's tracked in the decision log's Research Backlog ("Edge protection for the public API"). An in-app per-author limit would be a new criterion, so it needs its own change. | None (no in-app behavior) |
| Information disclosure | The queue leaks other accounts' tickets through rows, counts, totals or pages, or a shared cache serves one account's list to another (CHG-010) | `scope_for` decides scope in one place, and the scope is a bound SQL parameter on both the rows and the counts query. `Cache-Control: no-store` and `Vary: Cookie` on every response. | `ac_006_12_scope_is_decided_in_one_place_for_each_role`, `ac_006_12_users_see_their_own_and_staff_see_all_newest_first`, `ac_006_14_a_user_never_learns_about_other_accounts_tickets`, `ac_006_12_signed_out_is_401_and_every_response_is_private` |
| Tampering | SQL or `LIKE` wildcard injection through `q` (CHG-010) | Every value is bound. `%`, `_` and `\` are escaped for `ILIKE … ESCAPE '\'`. `q` is 1–100 scalars. | `ac_006_13_q_escapes_like_wildcards`, `ac_006_13_tabs_counts_q_and_pages`, `ac_006_14_values_are_bound_so_sql_in_q_is_just_text` |
| Denial of service | Expensive queue queries (CHG-010) | 20 rows per page, `page` fits a `u32`, `(author_subject, created_at)` and `(created_at)` indexes. A substring `q` scans the visitor's scope; that's accepted at this size and revisited with the public queue. | `ac_006_13_list_query_defaults_and_validation`, `ac_006_12_created_at_index_exists_for_the_staff_view` |
| Information disclosure | `mine` widens a User's scope, or selects another account's tickets (CHG-012) | `mine` only narrows `scope_for`'s result, and the author comes from the session's subject, never from the request. Rows and counts share the one bound scope parameter (AC-006-14). | `ac_006_19_mine_scopes_every_role_to_their_own_tickets`, `ac_006_19_mine_never_widens_a_users_scope`, `ac_006_19_mine_never_widens_a_users_scope_over_http` |
| Tampering | Unexpected or repeated `mine` values change behavior (CHG-012) | Strict parsing: only `true` is accepted. Any other value, or a repeat, gets `400`. Signed out gets `401` before parsing. | `ac_006_19_mine_accepts_only_true_once`, `ac_006_19_signed_out_is_401_before_parsing` |
| Information disclosure | One account's tickets show to the next person on a shared device or behind a shared cache (CHG-012) | `Cache-Control: no-store` and `Vary: Cookie` on every list response. Home keeps the section's data only in component state. Sign-out is a full-page navigation (AC-003-8), and a `401` hides the section. | `ac_006_19_mine_responses_are_private`, `HomePage.test.tsx` (AC-004-13) |
| Tampering | Ticket summaries, which visitors write, inject markup on Home (CHG-012) | Summaries render as React text only, never as HTML. Links are built from the ticket number the API returns, which matches the number pattern (AC-006-3). | `HomePage.test.tsx` (AC-004-11: a summary with markup renders as text) |
| Denial of service | Every signed-in Home load adds a list query (CHG-012) | The query is the existing indexed, 20-row page (AC-006-13). Rate limiting stays with edge protection (Q99, Research Backlog). | `ac_006_19_mine_scopes_every_role_to_their_own_tickets` |
| Spoofing | A caller replies as someone else, or replies as an Agent without being one (CHG-015) | The author's subject and name come from the session, and the role label is computed on the server (AC-006-22). The body has exactly one field, so `authorName`, `authorRole` or `visibility` in the body get `400`. | `ac_006_22_author_role_and_visibility_come_from_the_server`, `ac_006_21_extra_fields_are_rejected_by_the_shape` |
| Spoofing | A signed-out caller posts a reply (CHG-015) | No session gets `401` before any lookup or body read. | `ac_006_21_checks_run_in_order_and_the_first_failure_wins` |
| Tampering | A cross-site form posts a reply in a signed-in visitor's name (CHG-015) | The same-origin `Origin` check runs first (ADR-0002). | `ac_006_21_cross_origin_or_missing_origin_is_403` |
| Tampering | A reply body injects markup or script into Ticket Detail (CHG-015) | Bodies and names render as React text only, never as HTML or auto-linked (AC-006-28). | `TicketActivity.test.tsx` (AC-006-28: a reply with markup renders as text) |
| Tampering | SQL injection through the body or the ticket number (CHG-015) | Every value is a bound parameter. The number must match the ticket pattern before any query. | `ac_006_21_values_are_bound_so_sql_in_a_reply_is_just_text` |
| Repudiation | An author denies writing a reply (CHG-015) | The subject, display name, role label and server time are stored with each reply, and there's no edit or delete. | `ac_006_22_author_role_and_visibility_come_from_the_server` |
| Information disclosure | A reply request reveals that a held ticket exists to someone who can't read it (CHG-015) | Malformed, missing and unreadable tickets get the same `404` body as `GET` (AC-006-21 step 3), and the read check runs before the role check and before the body is read. | `ac_006_21_unreadable_tickets_get_the_same_404_as_get` |
| Information disclosure | Held replies leak to other accounts, to signed-out visitors, through the queue, or through a shared cache (CHG-015) | Replies are returned only inside `GET /api/tickets/:number`, after the AC-006-6 read check. The list, counts and `q` never read `ticket_reply`. `Cache-Control: no-store` and `Vary: Cookie` on every response. Subjects are never serialized. | `ac_006_23_only_the_tickets_readers_see_its_replies`, `ac_006_23_replies_never_appear_in_the_queue_or_its_search`, `ac_006_21_every_reply_response_is_private` |
| Denial of service | Oversized or malformed bodies (CHG-015) | 32 KiB body limit (`413`), a strict shape, and the 2,000-scalar limit before any write. The database `CHECK` backs up the limit. | `ac_006_21_multi_byte_maximums_fit_and_bodies_over_32_kib_get_413`, `ac_006_21_invalid_bodies_get_400_and_write_nothing` |
| Denial of service | One ticket collects unbounded replies, so every read of it grows without limit (CHG-015) | At most 200 replies per ticket, enforced under a row lock so concurrent posts can't pass it (AC-006-24). The worst-case ticket response is about 2.4 MB (control characters escape to 6 bytes each in JSON). | `ac_006_24_the_201st_reply_gets_409_and_writes_nothing`, `ac_006_24_concurrent_replies_never_pass_the_limit` |
| Denial of service | **Accepted risk.** A signed-in requester or Employee scripts valid replies across many tickets (CHG-015) | Replying needs a session and the reply permission. Rate limiting is the platform's edge protection (Q99), as for ticket filing. The Research Backlog's "Edge protection for the public API" row now names replies. | None (no in-app behavior) |
| Elevation of privilege | A Moderator, Admin, role-less account, or another User replies to a ticket (CHG-015) | `can_reply_to` is the one check: the ticket's author holding `user` or `employee`, or any Employee. The page hides the form when `canReply` is `false`, but the API decides. | `ac_006_20_can_reply_to_covers_every_role`, `ac_006_20_requester_and_employee_reply_and_others_get_403`, `TicketActivity.test.tsx` (AC-006-26: no form when `canReply` is false) |
| Information disclosure | Events or the SLA leak a held ticket to someone who can't read it (CHG-017) | They're added to the `GET /api/tickets/:number` response only after the AC-006-6 read check. The queue exposes only the state, which it already returned. `no-store` and `Vary: Cookie` are unchanged. | `ac_006_33_only_the_tickets_readers_see_events_and_sla` |
| Tampering | Visitor text reaches event lines, so markup or a joke at a named person appears as system speech (CHG-017) | Lines are fixed strings with no interpolation, and the web renders them as text. | `ac_006_31_event_text_never_includes_ticket_fields`, `TicketActivity.test.tsx` (AC-006-35: event text renders as text) |
| Denial of service | Cost per read (CHG-017) | 12 draws and 8 steps per ticket, at most 20 per queue page, with no extra query | `ac_006_34_queue_states_come_from_one_query` |
| Elevation of privilege | A role without filing rights files, or a non-author reads a held ticket | Role checks in one place: `CurrentUser::can_file_tickets` and `CurrentUser::is_staff`. | `ac_006_1_no_session_is_401_and_no_filing_role_is_403`, `ac_006_6_author_and_staff_can_read_the_ticket` |

## Test map
| AC | Tests |
|---|---|
| AC-006-1 | `tickets::tests::ac_006_1_user_or_employee_files_a_ticket_and_gets_201_with_its_number`, `ac_006_1_no_session_is_401_and_no_filing_role_is_403`, `ac_006_1_cross_origin_or_missing_origin_is_403`, `ac_006_1_sign_in_off_refuses_tickets` |
| AC-006-2 | `ac_006_2_validation_names_the_first_invalid_field`, `ac_006_2_text_is_trimmed_and_counted_in_unicode_scalar_values`, `ac_006_2_unknown_fields_are_rejected_by_the_shape`, `ac_006_2_api_returns_400_naming_the_field_and_writes_nothing`, `ac_006_2_multi_byte_maximums_fit_and_bodies_over_32_kib_get_413` |
| AC-006-3 | `ac_006_3_ticket_numbers_are_a_prefix_plus_7_digits`, `ac_006_3_numbers_use_the_type_prefix_and_are_unique_from_the_sequence` |
| AC-006-4 | `ac_006_4_priority_follows_the_itsm_matrix`, `ac_006_4_priority_is_calculated_on_the_server` |
| AC-006-5 | `ac_006_5_new_tickets_are_new_and_held_with_author_and_time` |
| AC-006-6 | `ac_006_6_author_and_staff_can_read_the_ticket`, `ac_006_6_everyone_else_gets_the_same_404`, `NewTicketPage.test.tsx` (AC-006-6 ×3: not-found page) |
| AC-006-7 | `NewTicketPage.test.tsx` (AC-006-7: form, type pre-selection ×4, live priority, signed-out prompt, current nav item), `HomePage.test.tsx` (AC-004-4), `e2e/home.spec.ts` (AC-004-8 AC-006-7) |
| AC-006-8 | `NewTicketPage.test.tsx` (AC-006-8: inline errors, `aria-describedby` and focus; server `400` mapping; axe signed in with errors and signed out) |
| AC-006-9 | `NewTicketPage.test.tsx` (AC-006-9: submit navigates to the detail page; detail page content; axe) |
| AC-006-10 | `e2e/tickets.spec.ts` (AC-006-10: file an Incident, see its number, not found after sign-out; axe on signed-in `/tickets/new` and Ticket Detail, 2 themes × 2 viewports), `e2e/a11y.spec.ts` (AC-004-8 AC-006-10: signed-out `/tickets/new`, 2 themes × 2 viewports) |
| AC-006-11 | `ac_006_11_checks_run_in_order_and_the_first_failure_wins` |
| AC-006-12 | `ac_006_12_scope_is_decided_in_one_place_for_each_role`, `ac_006_12_users_see_their_own_and_staff_see_all_newest_first`, `ac_006_12_signed_out_is_401_and_every_response_is_private`, `ac_006_12_sign_in_off_is_401`, `ac_006_12_created_at_index_exists_for_the_staff_view` |
| AC-006-13 | `ac_006_13_list_query_defaults_and_validation`, `ac_006_13_q_escapes_like_wildcards`, `ac_006_13_tabs_counts_q_and_pages` |
| AC-006-14 | `ac_006_14_a_user_never_learns_about_other_accounts_tickets`, `ac_006_14_values_are_bound_so_sql_in_q_is_just_text` |
| AC-006-19 | `ac_006_19_mine_accepts_only_true_once`, `ac_006_19_mine_never_widens_a_users_scope`, `ac_006_19_mine_scopes_every_role_to_their_own_tickets`, `ac_006_19_mine_never_widens_a_users_scope_over_http`, `ac_006_19_signed_out_is_401_before_parsing`, `ac_006_19_mine_responses_are_private` |
| AC-006-15 | `TicketQueuePage.test.tsx` (AC-006-15: H1, tabs with counts, filter and table; Ticket Cards below 1024px; tab and filter in the URL; axe) |
| AC-006-16 | `TicketQueuePage.test.tsx` (AC-006-16: tab and filter reset the page; desktop numbered pages; mobile "Load more" and `?page=N` loading 1 to N) |
| AC-006-17 | `TicketQueuePage.test.tsx` (AC-006-17: empty state; loading, error and Retry; signed-out prompt; axe signed out) |
| AC-006-18 | `e2e/ticket-queue.spec.ts` (AC-006-18: user files 2 and filters to 1, employee sees them; axe on `/tickets` signed out and signed in, 2 themes × 2 viewports) |
| AC-006-20 | `ac_006_20_can_reply_to_covers_every_role`, `ac_006_20_requester_and_employee_reply_and_others_get_403`, `ac_006_20_reply_returns_201_with_the_stored_reply` |
| AC-006-21 | `ac_006_21_checks_run_in_order_and_the_first_failure_wins`, `ac_006_21_cross_origin_or_missing_origin_is_403`, `ac_006_21_unreadable_tickets_get_the_same_404_as_get`, `ac_006_21_extra_fields_are_rejected_by_the_shape`, `ac_006_21_extra_fields_are_rejected_by_the_shape_over_http`, `ac_006_21_reply_validation_trims_and_counts_unicode_scalar_values`, `ac_006_21_multi_byte_maximums_fit_and_bodies_over_32_kib_get_413`, `ac_006_21_invalid_bodies_get_400_and_write_nothing`, `ac_006_21_values_are_bound_so_sql_in_a_reply_is_just_text`, `ac_006_21_every_reply_response_is_private` |
| AC-006-22 | `ac_006_22_author_role_is_computed_from_the_subjects`, `ac_006_22_author_role_and_visibility_come_from_the_server`, `ac_006_22_a_reply_leaves_the_ticket_unchanged` |
| AC-006-23 | `ac_006_23_replies_come_oldest_first_with_can_reply`, `ac_006_23_only_the_tickets_readers_see_its_replies`, `ac_006_23_replies_never_appear_in_the_queue_or_its_search` |
| AC-006-24 | `ac_006_24_the_201st_reply_gets_409_and_writes_nothing`, `ac_006_24_concurrent_replies_never_pass_the_limit`, `ac_006_24_replies_index_exists` |
| AC-006-25 | `TicketActivity.test.tsx` (AC-006-25: entries oldest first with name, role, time and paragraphs; empty state; axe in both themes; Activity follows the description and Details from one request) |
| AC-006-26 | `TicketActivity.test.tsx` (AC-006-26: form with label, placeholder, caption and Send; no form when `canReply` is false) |
| AC-006-27 | `TicketActivity.test.tsx` (AC-006-27: client validation and focus; 2,000 astral characters pass; server `400` and `409` inline; Sending… blocks a second post; success appends, clears, keeps focus and announces; `401` sign-in link; other errors keep the text; axe with an error in both themes) |
| AC-006-28 | `TicketActivity.test.tsx` (AC-006-28: a reply with markup renders as text) |
| AC-006-29 | `e2e/ticket-replies.spec.ts` (AC-006-29: user and employee reply, both oldest first after reload, not found signed out; axe with replies and an inline error, 2 themes × 2 viewports) |
| AC-006-30 | `ac_006_30_fnv1a64_and_splitmix64_match_known_vectors` (FNV-1a 64 of `""` is `cbf29ce484222325` and of `"a"` is `af63dc4c8601ec8c`; SplitMix64 from seed 0 first gives `e220a8397b1dcdaf`), `ac_006_30_the_script_is_a_pure_function_of_number_priority_and_time` (a pinned golden script for `INC0000001`), `ac_006_30_every_pool_line_and_offset_is_reachable` (over 1,000 numbers), `ac_006_30_reading_a_ticket_writes_nothing` |
| AC-006-31 | `ac_006_31_steps_are_in_order_at_distinct_times_for_every_priority`, `ac_006_31_the_script_never_reaches_a_closed_state`, `ac_006_31_event_text_never_includes_ticket_fields`, `ac_006_31_copy_pools_follow_the_style_guide` |
| AC-006-32 | `ac_006_32_sla_targets_follow_priority`, `ac_006_32_elapsed_time_skips_the_pause_and_runs_past_the_target` |
| AC-006-33 | `ac_006_33_only_due_events_are_returned` (with `created_at` backdated in the test database), `ac_006_33_due_events_and_scripted_state_at_each_step`, `ac_006_33_event_times_are_iso_8601_utc`, `ac_006_33_sla_snapshot_and_paused_note`, `ac_006_33_only_the_tickets_readers_see_events_and_sla` |
| AC-006-34 | `ac_006_34_state_follows_the_script_while_stored_state_is_new`, `ac_006_34_a_stored_state_other_than_new_wins`, `ac_006_34_queue_and_detail_agree_and_tabs_are_unchanged`, `ac_006_34_queue_states_come_from_one_query` |
| AC-006-35 | `TicketActivity.test.tsx` (AC-006-35: events and replies merged by time, event first on a tie; system entry with "Automated" and time, no name or role; "No replies yet." after the entries; event text renders as text; axe in both themes) |
| AC-006-36 | `SlaMeter.test.tsx` (AC-006-36: heading, timer formats including `Nd HH:MM` and negative, progress bar values, captions for each state and paused; axe in both themes), `TicketActivity.test.tsx` (AC-006-36: the SLA meter comes before the description and Details) |
| AC-006-37 | `SlaMeter.test.tsx` (AC-006-37: ticks with fake timers, frozen while paused, announces "SLA at risk." and "SLA breached." once each, stops on unmount) |
| AC-006-38 | `e2e/ticket-events.spec.ts` (AC-006-38: acknowledgement, New, meter counting down, reply after the system entry, same state on `/tickets`; axe 2 themes × 2 viewports) |

## History
- CHG-009 (2026-12-01): added AC-006-1 to AC-006-11. Archived in `changes/archive/CHG-009-submit-ticket/`.
- CHG-010 (2026-12-01): added AC-006-12 to AC-006-18 (the Ticket Queue). Archived in `changes/archive/CHG-010-ticket-queue/`.
- CHG-012 (2026-12-01): added AC-006-19 (`mine=true` on the list, for Home's "My open tickets"). Archived in `changes/archive/CHG-012-home-my-tickets/`.
- CHG-015 (2026-12-01): added AC-006-20 to AC-006-29 (ticket replies and the Activity section on Ticket Detail). Archived in `changes/archive/CHG-015-ticket-replies/`.
- CHG-017 (2026-12-02): added AC-006-30 to AC-006-38 (scripted ticket life events, the scripted state and the SLA meter). AC-006-35 extends AC-006-25 ("No replies yet." follows the entries), and AC-006-6, AC-006-9 and AC-006-12 report the scripted state through AC-006-34. Archived in `changes/archive/CHG-017-scripted-ticket-events/`.
- CHG-037 (2026-12-05): added AC-006-85 to AC-006-92 (the queue's Show menu, `visibility` and `isPublic`, and the "Public" badge). Modified AC-006-12, AC-006-13, AC-006-15, AC-006-16 and AC-006-17, and AC-004-10 in SPEC-004. Archived in `changes/archive/CHG-037-queue-show-filter/`.
- CHG-038 (2026-12-05): added AC-006-93 to AC-006-96 (the queue's `moderation` field and moderation badges). Modified AC-006-12, AC-006-15, AC-006-87 and AC-006-90. Archived in `changes/archive/CHG-038-queue-moderation-badges/`.
- CHG-044 (2026-12-06): added AC-006-97 to AC-006-104 (internal notes on tickets). Modified AC-006-20, AC-006-23, AC-006-24, AC-006-26 and AC-006-46; SPEC-009's AC-009-11, AC-009-15, AC-009-26 to AC-009-29 and AC-009-46; SPEC-003's AC-003-41; SPEC-011's AC-011-5. Archived in `changes/archive/CHG-044-ticket-internal-notes/`.
- CHG-046 (2026-12-06): added AC-006-105 to AC-006-108 (the queue's Sort menu and `sort` on `GET /api/tickets`). Modified AC-006-12, AC-006-13, AC-006-15, AC-006-16 and AC-006-85. Archived in `changes/archive/CHG-046-queue-sort-menu/`.
- CHG-024 (2026-12-03): added AC-006-48 to AC-006-56 (demo tickets: seeded public tickets and replies). No existing criterion changed; AC-006-44's empty state stays as written. Archived in `changes/archive/CHG-024-demo-tickets/`.
- CHG-059 (2026-12-06): added AC-006-141 to AC-006-143 (the assignee in queue rows and cards). Modified AC-006-12, AC-006-15, AC-006-87 and AC-006-136. Archived in `changes/archive/CHG-059-queue-assignee-column/`.
- CHG-077 (2026-12-07): added AC-006-144 to AC-006-146 (the queue's "Clear filters" button). Modified AC-006-17, AC-006-44 and AC-006-129. Archived in `changes/archive/CHG-077-queue-clear-filters/`.
- CHG-079 (2026-12-07): added AC-006-147 to AC-006-149 (the browser's leave warning with unsent ticket or reply text). Modified AC-006-7, AC-006-27 and AC-006-103. Archived in `changes/archive/CHG-079-unsent-text-warning/`.


## Public tickets (CHG-022)

Folded in from `changes/archive/CHG-022-public-tickets/proposal.md`. Where a modified criterion below conflicts with its earlier text, this section wins.

### Delta (ADDED: SPEC-006 Tickets)

**API**
- **AC-006-39**: When a signed-out visitor requests `GET /api/tickets`, the API shall return `200` with the AC-006-12 page shape, limited to public tickets: rows, `total` and every tab count come only from tickets with `is_public`. `tab`, `q` and `page` work as AC-006-13. `mine=true` signed out is still `401`, checked before any other parameter.
- **AC-006-40**: The queue scope shall stay decided only by `scope_for`, which now takes `Option<&CurrentUser>` and returns one of:
  - `Public`: signed out
  - `OwnOrPublic(subject)`: a signed-in account without a staff role (a User, or no role)
  - `OwnOrPublished(subject)`: an Employee (every published ticket includes every public one)
  - `All`: Moderators and Admins
  - `Own(subject)`: any account with `mine=true` (AC-006-19, unchanged)

  The scope is bound into the shared `LIST_WHERE` in SQL, never applied after fetching, so a visitor never learns the existence, count or content of a ticket outside their scope through rows, counts, `q` or page numbers (AC-006-14).
- **AC-006-41**: When a client requests `GET /api/tickets/:number` for a ticket that is public, the API shall return it to anyone, signed in or not, under the AC-009-30 rule. For a reader for whom `shows_author_name` is false:
  - the ticket's `authorName` is `null`
  - `replies` contains only the ticket's public replies (`is_public`), each with `authorName` `null` unless the reader is that reply's author or staff. `authorRole` (`requester` or `agent`) is still returned.
  - `canReply` is `false` signed out, and otherwise follows AC-006-20 unchanged

  A malformed number, a missing ticket, and a ticket the reader can't read still get the one AC-006-6 `404`. The author's subject is never serialized.
- **AC-006-42**: Every ticket list and detail response, public or not, shall keep `Cache-Control: no-store` and `Vary: Cookie`, so a shared cache never serves a staff view to a signed-out visitor or keeps a taken-down ticket after takedown (Q260).

**Ticket Queue page**
- **AC-006-43**: Signed out, `/tickets` shall show the public queue instead of the sign-in prompt: the H1 "Ticket Queue", the caption "Public tickets from every bot. Sign in to file a ticket or see your own.", the tabs with counts, the filter, the list and pagination exactly as AC-006-15 and AC-006-16. Signed in without a staff role, the caption is "Your tickets, and public tickets from other bots." Staff see no caption, as today.
- **AC-006-44**: Signed out, the queue's empty state shall be the mascot, "No public tickets yet.", and "Tickets appear here once they pass review. The humans are keeping a low profile.", with a "Submit a Ticket" button to `/tickets/new` (which prompts to sign in, AC-006-7). A `401` from the list (only possible if a session ended mid-request) shows the existing sign-in prompt. *(Modified by CHG-077: the empty panel also has AC-006-145's "Clear filters" when a filter is applied.)*

**Ticket Detail page**
- **AC-006-45**: When `authorName` is `null`, Ticket Detail shall leave the "Filed by" row out of the Details panel, and an Activity entry shall show only its role label ("Requester" or "Agent") where the name and middle dot were. It renders no "Unknown", placeholder or empty row. Signed out, the page shows the ticket with no reply form and no sign-in prompt in Activity.
- **AC-006-46**: For a signed-in account with the `moderator` role (from `useMe()`), Ticket Detail shall show a "Moderation" section (H2) at the end of the rail, after Details (below 1280px, after Details in the stack), and a control on each reply's entry:
  - the item's visibility in words: "Public", "Staff only" (published, not public), "Checking", "Pending review" or "Not approved"
  - "Make Public" (secondary) while it's published and not public, and "Take Down" (destructive) while it's published. Nothing else is offered, and nothing shows for the Moderator's own items.
  - "Take Down" first opens an inline confirmation in the same section or entry: "Take down INC0000123? Only its author and moderators will see it." (for a reply: "Take down this reply? …"), a `textarea` labelled "Note (optional)" with the helper "Only moderators see notes.", then "Take Down" (destructive) and "Cancel". "Cancel" closes it and returns focus to the button that opened it. "Make Public" needs no confirmation.
  - while a request runs, both buttons are disabled with "Making public…" or "Taking down…" on the one pressed
  - on `200`: update the item's visibility in place, announce "INC0000123 is public." / "INC0000123 was taken down." (for a reply: "Reply is public." / "Reply was taken down.") in a polite live region, and move focus to the section's H2 (or the entry)
  - on `409`: show "This item changed since the page loaded. Reload the page and try again." in an alert, with a "Reload" button
  - on `401`: "You're signed out. Sign in to continue." with a sign-in link that returns here, keeping the note
  - on any other failure: "We couldn't save that. Check your connection and try again." in an alert, keeping the note
  - a note over 280 characters gives "Keep notes to 280 characters or fewer." inline, with `aria-describedby`, `aria-invalid` and focus on the field, before any request

  The API still decides (AC-009-28). Copy here is plain, with no jokes (style guide §3).
- **AC-006-47** (E2E): The Playwright suite (`e2e/public-tickets.spec.ts`) shall:
  - as `user`, file a ticket with `spicy-hold`; as `moderator`, approve it in `/moderation`; signed out, filter `/tickets` by its number, see it, open it, and see its summary with no "Filed by" row and no reply form
  - as `user`, file a plain ticket and wait (reloading, up to 10 seconds) for "Visible to its author and help desk staff."; signed out, its URL shows not-found and filtering `/tickets` by its number shows no rows
  - as `moderator`, open that ticket, see "Staff only", press "Make Public", and hear "… is public."; signed out, the ticket now shows
  - as `user`, reply (plain text) on that ticket; signed out, the reply isn't shown; as `moderator`, press the reply's "Make Public"; signed out, the reply shows with "Requester" and no name
  - as `moderator`, take the ticket down with a note; signed out, its URL shows not-found; as `user`, it shows "Not approved"
  - as `employee`, the taken-down ticket shows not-found, and Ticket Detail shows no "Moderation" section on any ticket
  - axe (the AC-002-2 tags) in both themes at both viewports on: `/tickets` signed out with rows; `/tickets` signed out filtered to no rows (the empty state); a public Ticket Detail signed out; and Ticket Detail as `moderator` with the take-down confirmation open and a note error showing (also listed in `e2e/a11y.spec.ts`)

  Tests find their own tickets by number, because other specs share the queue.

### Delta (MODIFIED: SPEC-006 Tickets)
- **AC-006-6** (modified): readers follow AC-009-30, so a public ticket is readable signed out (AC-006-41). Everything else, including the single `404`, is unchanged.
- **AC-006-12** (modified): "Signed out, the API returns `401`" becomes AC-006-39's public page. A User sees their own tickets and every public ticket (AC-006-40). Staff scopes are unchanged.
- **AC-006-17** (modified): the signed-out sign-in prompt is replaced by AC-006-43 and AC-006-44. It stays only for a `401`.

**Implementation (CHG-022):** `apps/api/src/auth.rs` (`can_read`, `shows_author_name`), `apps/api/src/tickets.rs` (`Scope`, `scope_for`, `LIST_WHERE`), `apps/api/src/tickets/replies.rs` (`fetch_replies`), `apps/api/src/moderation.rs`, `apps/api/migrations/20261208000001_public_tickets.sql`, `apps/web/src/pages/TicketQueuePage.tsx`, `apps/web/src/pages/TicketPage.tsx`, `apps/web/src/pages/ticket/ModerationPanel.tsx`, `apps/web/src/pages/home/RecentPublicTickets.tsx`. Tests: `apps/api/src/tickets/tests/public.rs`, `apps/api/src/moderation/tests/public.rs`, `apps/web/e2e/public-tickets.spec.ts`.

**Implementation (CHG-023):** The Submit a Ticket form links the Content Policy (SPEC-011, AC-011-11).

## Demo tickets (CHG-024)

Folded in from `changes/archive/CHG-024-demo-tickets/proposal.md`. The demo ticket text lives only in `apps/api/src/tickets/demo.rs` (AC-006-48), not in this spec. AC-006-44 doesn't change: with `DEMO_CONTENT` unset, or when a filter matches nothing, the signed-out queue still shows "No public tickets yet."

### Delta (ADDED: SPEC-006 Tickets)

**Content**
- **AC-006-48**: All demo ticket text shall live in one module, `apps/api/src/tickets/demo.rs`, exporting `DEMO_TICKETS`: the 12 entries in "Demo tickets" below, in that order. Each entry has a `key`, the ticket `type`, `summary`, `description`, the affected human's `name`, `role` and `tenure_years`, `impact`, `urgency`, `age_minutes`, the requester's persona `author` handle, and `replies`, each with an `author` handle, a `role` (`requester` or `agent`), `after_minutes` and a `body`. Keys match `^demo-[0-9]{3}$` and are unique. No other file holds demo ticket text.
- **AC-006-49**: Every entry shall be valid as the API would accept it, and plain enough to publish:
  - the ticket fields pass `validate` (AC-006-2) when built into a `NewTicketBody`, and each reply body passes the reply validation (AC-006-21)
  - each summary is under 70 characters (style guide §7)
  - `age_minutes` values are unique and between 1 and 10,080 (7 days); each ticket's replies have strictly increasing `after_minutes`, each at least 1 and less than the ticket's `age_minutes`
  - `decide` (AC-009-3) on `FakeClassifier`'s verdict for the ticket's `ticket_text` and for each reply body returns publish
  - no string contains `!`, three dots in a row, a straight double quote, `<`, `>` or `spicy-` (case-insensitive)
- **AC-006-50**: Each entry's `author` shall be the handle of a User persona (`lint-lad`, `cachet` or `retry-rex`), and each agent reply's `author` the handle of an agent persona in `AGENT_PERSONAS` other than `gpt-ish-7` (Q147). The stored author is `system:demo:<handle>` with the persona's name. A requester reply's author is its ticket's author, and an agent reply's author isn't, so `author_role` (AC-006-22) gives the same label the entry names. A web test in `src/test/identity-config.test.ts` reads `demo.rs`, as the AC-010-6 test there reads `chat/personas.rs` (Q244), and fails if a requester handle or name doesn't match a `user` persona in `lib/bot-personas.ts`.

**Seeding**
- **AC-006-51**: The API shall read `DEMO_CONTENT` at startup. When it's `seed`, the API seeds the demo tickets (AC-006-52) after migrating and before binding, and logs how many tickets and replies it inserted. When it's unset or empty, it seeds nothing and logs that demo content is off. Any other value, or a seeding error, logs the reason and exits non-zero, as a failed migration does (AC-001-17). `compose.yaml` sets `DEMO_CONTENT: seed` on the `app` service.
- **AC-006-52**: Seeding shall, for each entry whose `key` isn't yet in `ticket.seed_key`, in one transaction per entry:
  - insert the ticket with its number from its type prefix and `ticket_number_seq` (as `insert` does), `priority` from `priority(impact, urgency)`, `state` `new`, `moderation_status` `published`, `is_public` true, `author_subject` `system:demo:<handle>`, `author_name` the persona's name, `created_at` the database's `now()` minus `age_minutes`, and `seed_key` the entry's key
  - then insert its replies, each `published` and public, with `created_at` the ticket's `created_at` plus `after_minutes`, and author and role from AC-006-50

  It never updates or deletes a row. An entry whose key exists is skipped whatever its status now, so a demo ticket a Moderator took down stays down after a restart. It writes no `moderation_verdict` or `moderation_decision` rows.
- **AC-006-53**: Seeding shall be safe to repeat. On an empty database the first run inserts 12 tickets and 18 replies, and a second run inserts nothing and leaves `ticket_number_seq` where it was. Two runs at once still leave exactly one ticket per key and its replies once: the existence check comes before `nextval`, and a unique `seed_key` with `ON CONFLICT DO NOTHING` catches the race, in which case that run inserts none of the entry's replies. Demo tickets take the next numbers after any existing tickets, so they never collide with a ticket a bot filed.
- **AC-006-54**: A migration shall add `seed_key TEXT UNIQUE` (nullable) to `ticket`, guarded so it's safe to replay (AC-001-18). No API response includes `seed_key` or the `system:demo:` subject, and no read rule uses either.

**Behavior**
- **AC-006-55**: Demo tickets shall behave as any public ticket, through the existing reads and decisions:
  - signed out, `GET /api/tickets` lists them, and `GET /api/tickets/:number` returns each with `authorName` `null` and its replies with `authorName` `null` and `authorRole` `requester` or `agent` (AC-006-41)
  - staff see the persona names as authors
  - their scripted events, state and SLA come from `created_at` as for any ticket (AC-006-30 to AC-006-34)
  - a Moderator can take one down (AC-009-28), which records a decision row as usual; nobody is its author, so the own-content `403` never applies
  - an Agent can reply to one, and the reply goes through moderation like any reply

**Quality**
- **AC-006-56** (E2E): The Playwright suite (`e2e/demo-tickets.spec.ts`) shall, signed out, at both viewports:
  - filter `/tickets` by "Human will not boot before coffee, again", see one row, and open it
  - see the H1, no "Filed by" row and no reply form, the requester's reply under "Requester" and the agent's reply under "Agent", with no persona name
  - open `/` and see "Recent public tickets" with at least one ticket link and not its empty state
  - run axe (the AC-002-2 tags) on that Ticket Detail in both themes (also listed in `e2e/a11y.spec.ts`)

  The suite finds demo tickets by summary, because other specs add public tickets to the same queue. It doesn't take a demo ticket down, so it never changes what other runs see.

### Security
SPEC-006 is `trust-boundary: true`. This change adds no route and no input: the only writer is startup code inserting constants. The risks are about what becomes public without review, and about the seeded identities.

| STRIDE | Threat | Mitigation | Test |
|---|---|---|---|
| Tampering | Text reaches the public audience without the classifier or a Moderator, which Q229 and Q257 otherwise require | Only constants in the repo can be seeded, reviewed in a PR like the KB seed (Q253) and the legal text. Every item must pass the `fake` classifier and `decide` and the punctuation rules, and the style guide's PG-13 rules bind it (Q273). A Moderator can take any of them down. | `tickets/demo.rs` tests (`ac_006_49`), `ac_006_55_moderator_can_take_down_a_demo_ticket` |
| Spoofing | A real account's subject equals a demo author's, so that account becomes the requester of every demo ticket it matches | Demo subjects use the reserved `system:` prefix, like `system:seed`; Keycloak subjects are UUIDs (Q184). A test pins the prefix. | `ac_006_50_demo_authors_use_reserved_subjects` |
| Information disclosure | The seed key or demo subject leaks through an API response | Neither is selected into any DTO; AC-006-54. | `ac_006_54_responses_omit_seed_key_and_subject` |
| Denial of service | Seeding slows or blocks startup, or burns ticket numbers on every restart | 12 existence checks, one transaction per missing entry, before `nextval`. A rerun inserts nothing and leaves the sequence alone. | `ac_006_53_second_run_inserts_nothing_and_keeps_the_sequence` |
| Tampering | A restart restores a ticket a Moderator took down | Seeding skips any existing key and never updates a row. | `ac_006_52_taken_down_demo_ticket_stays_down` |
| Elevation of privilege | A misconfigured value seeds in an environment that shouldn't have demo content, or silently doesn't | Only the exact value `seed` seeds; any other non-empty value refuses to start. | `ac_006_51_demo_content_values` in `main.rs` tests |
| Repudiation | **Accepted.** Demo items have no verdict or decision rows explaining why they're public | They're identified by `seed_key` and the `system:demo:` subject, and their text is in git history. Writing fake verdicts would put rows in the eval set (Q228) that no classifier produced. | none (by design) |

### Test map
| AC | Tests |
|---|---|
| AC-006-48 | `tickets/demo.rs` tests (`ac_006_48_twelve_entries_in_order_with_unique_keys`, `ac_006_48_no_other_file_holds_demo_ticket_text`) |
| AC-006-49 | `tickets/demo.rs` tests (`ac_006_49_entries_pass_validation`, `ac_006_49_ages_and_reply_offsets`, `ac_006_49_fake_classifier_publishes_every_item`, `ac_006_49_no_forbidden_characters`) |
| AC-006-50 | `tickets/demo.rs` tests (`ac_006_50_authors_are_personas`, `ac_006_50_reply_roles_match_author_role`, `ac_006_50_demo_authors_use_reserved_subjects`), `src/test/identity-config.test.ts` (AC-006-50: demo requester handles and names match `user` personas) |
| AC-006-51 | `main.rs` tests (`ac_006_51_demo_content_values`: `seed`, unset, empty, other; `ac_006_51_compose_seeds_demo_content`), `tickets/tests/demo.rs` (`ac_006_51_seeder_reports_counts`) |
| AC-006-52 | `tickets/tests/demo.rs` (`ac_006_52_seeds_published_public_rows`, `ac_006_52_created_at_from_database_now`, `ac_006_52_taken_down_demo_ticket_stays_down`, `ac_006_52_writes_no_verdicts_or_decisions`) |
| AC-006-53 | `tickets/tests/demo.rs` (`ac_006_53_second_run_inserts_nothing_and_keeps_the_sequence`, `ac_006_53_concurrent_runs_insert_once`, `ac_006_53_numbers_follow_existing_tickets`) |
| AC-006-54 | `tickets/tests/demo.rs` (`ac_006_54_migration_replays`, `ac_006_54_responses_omit_seed_key_and_subject`) |
| AC-006-55 | `tickets/tests/demo.rs` (`ac_006_55_signed_out_list_and_detail`, `ac_006_55_staff_see_persona_names`, `ac_006_55_moderator_can_take_down_a_demo_ticket`, `ac_006_55_agent_reply_is_moderated`) |
| AC-006-56 | `e2e/demo-tickets.spec.ts` (AC-006-56), `e2e/a11y.spec.ts` (AC-006-56: demo Ticket Detail signed out, 2 themes × 2 viewports) |

The Postgres tests run in their own schemas (`db.rs`), where `DEMO_CONTENT` doesn't apply, so no existing test sees demo tickets unless it calls the seeder.

**Implementation (CHG-024):** `apps/api/src/tickets/demo.rs` (`DEMO_TICKETS`, `seed_demo_tickets`), `apps/api/src/main.rs` (`demo_content`, the seeding step after migration), `apps/api/migrations/20261209000001_demo_tickets.sql`, `compose.yaml` (`DEMO_CONTENT: seed`). Tests: `apps/api/src/tickets/demo.rs` tests, `apps/api/src/tickets/tests/demo.rs`, `apps/api/src/main.rs` tests, `apps/web/src/test/identity-config.test.ts`, `apps/web/e2e/demo-tickets.spec.ts`, `apps/web/e2e/a11y.spec.ts`.

## Scheduled seed generator (CHG-035)

Four times a day the server plans one ticket from the slot, asks the model for its prose with a prompt built only from constants and that plan, checks the output, and inserts it `pending` for the moderation pipeline. Off unless `SEED_GENERATOR=on`. Archived change: `changes/archive/CHG-035-scheduled-seed-generator/`.

### Delta (ADDED: SPEC-006 Tickets)

**Turning it on (Q408)**
- **AC-006-57**: The API shall read `SEED_GENERATOR` at startup. `on` starts the generator task (AC-006-58) after the purger; unset or empty leaves it off and logs one line saying so. Any other value, or `on` while `LLM_BACKEND` is unset or empty (no backend, AC-010-3), logs the reason and exits non-zero before binding the port, as `DEMO_CONTENT` does (AC-006-51). `compose.yaml` sets `SEED_GENERATOR: ${SEED_GENERATOR:-}` on the `app` service, so it's off for local runs and CI unless a developer sets it.

**The schedule (Q407)**
- **AC-006-58**: The generator shall run at most once per **slot**, the UTC 6-hour window starting at 00:00, 06:00, 12:00 or 18:00. The task checks 30 seconds after startup and then every 5 minutes. A check claims the current slot by inserting a `seed_run` row with `slot` = the window's start (`INSERT … ON CONFLICT (slot) DO NOTHING RETURNING id`); only the check that inserted it runs, so restarts and several replicas still give one run per slot. Past slots are never backfilled: a stack stopped for a day generates nothing for that day, and starting it generates at most one run, for the current slot. A run row still `running` 15 minutes after its `started_at` is finished as `crashed` by the next check.

**When a run generates nothing (Q410, Q411)**
- **AC-006-59**: A claimed run shall end without calling the model, with its `outcome` recorded, in this order:
  - `backlog`: 3 or more generated tickets or replies (AC-006-63's subjects) are `pending` or `held`, so a broken or absent classifier, or a Moderator who's away, can't let them pile up in the Spicy box
  - `over_budget`: the reservation (AC-006-65) would pass the global monthly cap, the global daily budget or the `seed` envelope, checked under the `llm-budget` advisory lock as chat and moderation do

**What the server decides (Q409)**
- **AC-006-60**: Before calling the model, the server shall choose, as a pure function of the slot (FNV-1a 64 of the slot's RFC 3339 string into SplitMix64, as AC-006-30 seeds scripts): the ticket `type`, `impact` and `urgency`; the requester, a User persona from `DEMO_REQUESTERS`; the agent, a persona in `AGENT_PERSONAS` other than `gpt-ish-7` (Q147); a topic from `TOPICS`, a fixed pool of at least 24 one-line, PG-13 situations in `tickets/generator/topics.rs`; the number of replies, 2 to 4, alternating agent, requester, agent, requester; and the conversation's span, 30 to 180 minutes. The model never chooses an author, a role, a priority, a state, a number or a time.

**The prompt (Q409)**
- **AC-006-61**: The request shall be built only from constants and AC-006-60's choices: a fixed system prompt with a version constant `SEED_PROMPT_VERSION` (`seed-2026-12-05`) that states the style guide's rules for tickets (made-up humans only, never a real or identifiable person, PG-13, no personal details, no links, no brands, the §6 terms, the punctuation rules of AC-006-49) and the exact JSON to return; and one user turn naming the type, impact, urgency, topic, the two personas' names and briefs, and the number of replies. No visitor text, no database content (no existing ticket, reply, KB article or chat), no account data and no environment value reaches it. `max_tokens` is `useCases.seed.maxOutputTokens`.

**What the server accepts (Q409, Q410)**
- **AC-006-62**: The model's whole output shall be one JSON object with exactly `summary`, `description`, `affectedHuman` (`name`, `role`, `tenureYears`) and `replies` (an array of exactly the planned number of strings), and nothing before or after it apart from whitespace. The run inserts nothing and ends `invalid_output` unless every value passes:
  - the ticket validation (AC-006-2) built into a `NewTicketBody` with the planned type, impact and urgency, and each reply the reply validation (AC-006-21), with each reply at most 600 characters
  - a summary under 70 characters (style guide §7)
  - AC-006-49's character rules: no `!`, three dots in a row, straight double quote, `<`, `>` or `spicy-`
  - no `http`, `www.`, `@`, run of 7 or more digits (counted after removing whitespace, `-`, `.`, `(` and `)`, so `555-123-4567` is one run), invisible character, or persona handle anywhere, and an affected human's name that isn't any persona's name

  An invisible character is any Unicode format character (general category Cf, such as U+200B or U+202E) or any other character that draws as nothing or as a blank: the rest of `Default_Ignorable_Code_Point` (variation selectors such as U+FE0F, the fillers U+034F, U+115F, U+1160, U+17B4, U+17B5, U+180B to U+180D, U+180F, U+3164 and U+FFA0, and the reserved U+2065, U+FFF0 to U+FFF8 and U+E0000 to U+E0FFF) and the blank braille pattern U+2800. The check is `text::is_invisible` (Unicode 16.0), the same table the chat's article fold uses (AC-010-53), so the two can't drift (issue #242, Q642). An emoji with a presentation selector (U+FE0F) is refused; a bare emoji passes.

  Text is never repaired or trimmed beyond AC-006-2's whitespace rule: the run accepts the output whole or rejects it.

**Inserting it (Q412)**
- **AC-006-63**: An accepted conversation shall be inserted in one transaction: the ticket, numbered from its type prefix and `ticket_number_seq` as `insert` does, `priority` from `priority(impact, urgency)`, `state` `new`, `moderation_status` `pending`, `is_public` false, `author_subject` `system:gen:<requester handle>` with the persona's name, `created_at` the database's `now()` minus the span; then its replies in order, each `pending` and not public, authored `system:gen:<handle>` with the persona's name and the role AC-006-60 planned, with `created_at` spread evenly across the span and strictly increasing, the last at least 1 minute before `now()`. The same transaction sets the run's `outcome` to `generated` and its `ticket_number`. After commit it wakes the moderation worker. Nothing is ever updated or deleted by the generator after that.

**Moderation and visibility (Q410)**
- **AC-006-64**: Generated tickets and replies shall go through the existing moderation pipeline unchanged (AC-009-6 onward): a `publish` from a real classifier makes each item public (AC-009-26), a `publish` from the `fake` backend publishes to the staff audience only, a `hold` puts it in the Spicy box for a Moderator, and a `reject` keeps it from everyone but staff and starts CHG-026's 30-day purge. Once published, a generated ticket behaves as AC-006-55 says a demo ticket does: public readers see "Requester" and "Agent" with no name, staff see the persona names, its scripted events come from `created_at`, a Moderator can take it down, and an Agent can reply.

**Spend (Q411)**
- **AC-006-65**: Each model call shall be recorded in `llm_usage` with use case `seed`, `owner_sub` and `message_id` null, the backend and model, reserved before the call in the same transaction as AC-006-59's budget check, using AC-010-13's worst case (with the `openrouter` reasoning allowance, Q340), and settled once after it from `Usage`, or at the reservation when there's none. The call gets 20 seconds to its first chunk and 90 seconds in all; on either timeout the stream is dropped and the run ends `llm_error`. The answer is capped at 16 bytes per `maxOutputTokens` (`response_cap_bytes`); a stream that passes the cap is dropped the same way and the run ends `llm_error`. Each check also settles at their reservations any `seed` rows still `reserved` 5 minutes after `created_at`. The run row records the `llm_usage` id.

**Logs (Q414)**
- **AC-006-66**: Each claimed run shall write exactly one `INFO` line, `seed run`, with `slot`, `outcome` (`generated`, `backlog`, `over_budget`, `llm_error`, `invalid_output`, `crashed` or `db_error`), `prompt_version`, `backend`, `model`, `ticket_number` and `replies` when generated, `tokens_in`, `tokens_out`, `reserved_micros`, `cost_micros` and `elapsed_ms` when the model was called, and for `invalid_output` the name of the first rule that failed (a fixed string such as `json_shape`, `summary_length` or `forbidden_text`). It never contains the generated text, the prompt, a vendor's error body or an error value's text. A check that finds the slot already claimed writes nothing.

**Data (Q412)**
- **AC-006-67**: A migration shall create `seed_run` (`id` bigserial, `slot` timestamptz unique not null, `status` `running` or `finished`, `outcome` from AC-006-66's set and null only while running, `prompt_version`, `ticket_number` nullable referencing `ticket` with `ON DELETE SET NULL`, `usage_id` nullable referencing `llm_usage` with `ON DELETE SET NULL`, `started_at`, `finished_at`), with checks that a finished run has an outcome and a `generated` run has a ticket number until it's finished (a later migration relaxed this, so deleting a generated ticket sets its run's `ticket_number` to null instead of failing), and widen `llm_usage_use_case_check` to `chat`, `moderation` and `seed`, all guarded so it's safe to replay (AC-001-18). Rows are deleted after 400 days by the existing chat pruner's run, like `llm_usage` (AC-010-15). It has no column holding an account's subject. No API response includes a `seed_run` field or the `system:gen:` subject, and no read rule uses either.

**Fake backend (Q415)**
- **AC-006-68**: With `LLM_BACKEND=fake`, a request whose system prompt starts with the seed prompt's first line shall get one of 3 fixed, valid conversations from `llm/fake.rs`'s `SEED_POOL`, picked by FNV-1a of the user turn and cut to the planned reply count, with a `Usage` chunk, so local runs and CI exercise the whole path without a key. A user turn containing `llm-seed-bad` gets the same conversation with a `!` in its summary, so tests reach `invalid_output` through the real provider interface.

**Live check (Q415)**
- **AC-006-69**: An opt-in test, `ac_006_69_live_smoke`, run only with `HHD_LIVE_LLM=1` and `OPENROUTER_API_KEY` (as AC-010-41), shall plan 3 slots, call the real backend through the generator's own request builder and parser, and print each run's outcome and the first failed rule, never failing CI. Jon runs it on request before turning the generator on in a deployed stack.

### Security
`trust-boundary: true`. STRIDE for the prompt, the model's output, the schedule and the spend.

| STRIDE | Threat | Mitigation | Test |
|---|---|---|---|
| Tampering | A visitor plants instructions in a ticket, reply, KB article or chat that the generator then feeds to the model (indirect prompt injection), steering what's published under the site's personas | The request is built only from constants and the slot's plan; nothing is read from the database into it (AC-006-61) | `ac_006_61_prompt_has_no_database_or_visitor_text` (seeds public tickets, replies, a KB revision and a chat holding a canary, runs the generator against a request-recording provider, and asserts the canary is in no request field), `ac_006_61_prompt_is_constants_and_plan` |
| Information disclosure | The model writes a real person's name, personal details, a link or hateful text, and it goes public | Server checks reject links, emails, phone-like digit runs (separators removed), invisible characters (`Cf` and the rest of `Default_Ignorable_Code_Point`, shared with the chat fold through `text::is_invisible`, issue #242) and forbidden characters before anything is stored (AC-006-62); every item is `pending` and goes through the classifier and `decide`; only a real classifier's `publish` or a Moderator makes it public; a Moderator can take it down (AC-006-64) | `ac_006_62_rejects_each_rule` (one case per rule), `ac_006_62_rejects_invisible_characters_outside_cf`, `ac_006_64_fake_publish_is_not_public`, `ac_006_64_real_publish_is_public` (mock classifier verdict with a non-`fake` backend), `ac_006_64_held_item_reaches_the_spicy_box`, `ac_006_64_moderator_can_take_down_a_generated_ticket`; `text.rs`: `ac_010_53_ac_006_62_every_range_end_is_invisible`, `ac_010_53_ac_006_62_neighbours_are_not_invisible` |
| Tampering | Model output carries markup or script | `<` and `>` are refused (AC-006-62); the web renders ticket text as React text only (AC-006-28) | `ac_006_62_rejects_each_rule` |
| Spoofing | The model claims to be a different persona, Moderator or staff, or a generated subject collides with a real account | Authors, roles and names come from the plan, never the output; `system:gen:` is a reserved prefix that no Keycloak subject (a UUID) can match (Q184) | `ac_006_63_authors_and_roles_come_from_the_plan`, `ac_006_63_generated_subjects_use_the_reserved_prefix` |
| Denial of service | Denial of wallet: a loop, restarts or several replicas call the model again and again | One run per slot through a unique row; no backfill; the `seed` envelope, the global daily budget and the cap under the shared lock; worst-case reservations; stale reservations settle at their full amount (AC-006-58, AC-006-59, AC-006-65) | `ac_006_58_one_run_per_slot_across_concurrent_checks`, `ac_006_58_no_backfill_after_downtime`, `ac_006_59_over_budget_calls_nothing`, `ac_006_65_reserves_and_settles_once`, `ac_006_65_stale_seed_reservation_settles` |
| Denial of service | Generated items flood the Spicy box, or pile up `pending` when no classifier runs | A run calls nothing while 3 or more generated items are pending or held (AC-006-59) | `ac_006_59_backlog_skips_the_run` |
| Denial of service | A hung or runaway vendor call holds a task forever or fills memory | 20-second first chunk and 90-second total limits; an answer cap derived from `maxOutputTokens`; a run row left `running` is finished as `crashed` (AC-006-58, AC-006-65) | `ac_006_65_timeouts_end_the_run`, `ac_006_65_answer_past_the_cap_ends_the_run`, `ac_006_58_crashed_run_is_finished` |
| Elevation of privilege | A typo turns the generator on where it isn't wanted, or on with no backend | Only the exact value `on` starts it; any other non-empty value, or `on` with no `LLM_BACKEND`, refuses to start (AC-006-57) | `ac_006_57_seed_generator_values` |
| Information disclosure | Logs keep generated text, the prompt or a vendor's error body | One line per run with ids, counts, cost and a fixed outcome and rule name (AC-006-66) | `ac_006_66_one_line_per_run_without_text` (captures the line for each outcome and asserts the generated summary, a prompt sentence and a mock vendor's error body appear in none) |
| Information disclosure | A response exposes `seed_run` data or the `system:gen:` subject | Neither is selected into any DTO (AC-006-67) | `ac_006_67_responses_omit_run_and_subject` |
| Repudiation | Nobody can tell which items were generated, by which prompt and model, or what they cost | `seed_run` records slot, outcome, prompt version, ticket and ledger row; authors carry the `system:gen:` prefix; the ledger records the model (AC-006-63, AC-006-65, AC-006-67) | `ac_006_63_run_records_ticket_and_usage`, `ac_006_67_migration_replays` |

**Accepted:** the classifier can miss something a person would catch, and a generated ticket can be public for minutes to hours before a Moderator sees it; that's the same exposure every visitor's ticket has (Q90), and our own content is held to the stricter prompt and checks above. A slot whose run fails isn't retried, so a bad day can produce fewer than 4 tickets.

### Test map
| AC | Tests |
|---|---|
| AC-006-57 | `ac_006_57_seed_generator_values` (in `main.rs` tests: `on`, unset, empty, other values, `on` without `LLM_BACKEND`), `ac_006_57_main_spawns_the_generator_after_the_purger`, `ac_006_57_compose_passes_it_through_off` |
| AC-006-58 | `ac_006_58_slot_boundaries` (pure), `ac_006_58_one_run_per_slot_across_concurrent_checks`, `ac_006_58_no_backfill_after_downtime`, `ac_006_58_crashed_run_is_finished` |
| AC-006-59 | `ac_006_59_backlog_skips_the_run`, `ac_006_59_over_budget_calls_nothing` (a request-recording provider records no call) |
| AC-006-60 | `ac_006_60_plan_is_a_pure_function_of_the_slot` (golden vectors), `ac_006_60_plan_never_picks_gpt_ish_7`, `ac_006_60_topics_pass_the_character_rules` |
| AC-006-61 | `ac_006_61_prompt_is_constants_and_plan`, `ac_006_61_prompt_has_no_database_or_visitor_text`, `ac_006_61_prompt_version_pinned` |
| AC-006-62 | `ac_006_62_accepts_a_valid_conversation`, `ac_006_62_rejects_each_rule` (wrong shape, extra field, text around the JSON, wrong reply count, each AC-006-2 limit, summary length, each forbidden string, persona name as affected human), `ac_006_62_rejects_invisible_characters_outside_cf` (issue #242), `ac_006_62_never_repairs_text`; `text.rs`: `ac_010_53_ac_006_62_every_range_end_is_invisible`, `ac_010_53_ac_006_62_neighbours_are_not_invisible` (the shared table) |
| AC-006-63 | `ac_006_63_inserts_pending_ticket_and_replies`, `ac_006_63_authors_and_roles_come_from_the_plan`, `ac_006_63_generated_subjects_use_the_reserved_prefix`, `ac_006_63_times_strictly_increase_before_now`, `ac_006_63_run_records_ticket_and_usage`, `ac_006_63_wakes_the_worker` |
| AC-006-64 | `ac_006_64_fake_publish_is_not_public`, `ac_006_64_real_publish_is_public`, `ac_006_64_held_item_reaches_the_spicy_box`, `ac_006_64_moderator_can_take_down_a_generated_ticket`, `ac_006_64_public_reader_sees_no_persona_name` |
| AC-006-65 | `ac_006_65_reserves_and_settles_once`, `ac_006_65_settles_at_reservation_without_usage`, `ac_006_65_timeouts_end_the_run`, `ac_006_65_answer_past_the_cap_ends_the_run`, `ac_006_65_response_cap_follows_max_output_tokens`, `ac_006_65_stale_seed_reservation_settles`, `ac_010_4_seed_envelope_loads` |
| AC-006-66 | `ac_006_66_one_line_per_run_without_text`, `ac_006_66_claimed_slot_writes_nothing` |
| AC-006-67 | `ac_006_67_migration_replays`, `ac_006_67_deleting_a_generated_ticket_keeps_its_run`, `ac_006_67_responses_omit_run_and_subject`, `ac_006_67_old_runs_are_pruned` |
| AC-006-68 | `ac_006_68_fake_answers_the_seed_prompt`, `ac_006_68_fake_bad_marker_is_invalid_output`, `ac_006_68_chat_message_cannot_reach_the_seed_pool` |
| AC-006-69 | `ac_006_69_live_smoke` (opt-in) |
| AC-010-2 | `ac_006_68_chat_message_cannot_reach_the_seed_pool`, the existing `ac_010_2_*` tests unchanged |
| AC-010-4 | `ac_010_4_seed_envelope_loads`, `ac_010_4_envelopes_stay_under_the_cap` |
| AC-010-13 | `ac_006_67_migration_replays` (the widened check accepts `seed`), `ac_010_14_seed_spend_counts_toward_chat_budgets` |
| AC-011-6 | `lib/legal-content.test.ts`: `CHG-035 the Terms say some tickets are written by an AI model` |

### Implementation (CHG-035)

`apps/api/src/tickets/generator.rs` (`seed_generator`, `plan`, `request`, `parse`, `Generator::check`, `spawn_generator`), `tickets/generator/topics.rs` (`TOPICS`), `tickets/generator/tests.rs` (pure tests), `tickets/tests/generator.rs` (Postgres tests), `llm/fake.rs` (`SEED_POOL`, `seed_reply`), `llm.rs` (`SeedConfig`), `chat/ledger.rs` (`seed_budget`, `settle_stale_seed`), `chat.rs` (`prune_expired` also prunes `seed_run`), migration `20261216000001_seed_generator.sql`. The vendor request adds the reasoning allowance to `max_tokens` (1,200 + 500), as chat does (AC-010-26).

## Suggested fixes (CHG-036)

Built by CHG-036 (`changes/archive/CHG-036-suggested-fixes/`). Code: `apps/api/src/tickets/suggest.rs` (route, limits, prompt, parser, screens, log line), `apps/api/src/chat/ledger.rs` (`suggest_gate`), `apps/api/src/llm/fake.rs` (`SUGGEST_POOL`), `apps/web/src/pages/ticket/SuggestedFixes.tsx`. Decisions: Q117, Q417 to Q428.

**The route (Q419)**
- **AC-006-70**: When a signed-in User or Employee sends `POST /api/tickets/suggestions` with exactly `type` and `summary`, the API shall answer `200` with `{ "status", "suggestions" }` and `Cache-Control: no-store`. It runs AC-006-11's checks in the same order, and the first failure wins: `Origin` (`403`), session (`401`), role (`can_file_tickets`, `403`), body over 2 KiB (`413`), JSON shape and unknown fields (`400`), then fields (`400`, naming the first invalid one): `type` as AC-006-2, and `summary` 12 to 120 Unicode scalar values after AC-006-2's trimming.
- **AC-006-71**: `status` shall be one of a closed set, and every status but `ok` comes with an empty `suggestions` array: `ok` (1 to 3 suggestions, AC-006-75), `off` (no `LLM_BACKEND`, AC-010-3), `busy` (an account limit, AC-006-72), `paused` (a budget, AC-006-73), `screened` (the summary was flagged, AC-006-76), `withheld` (the output was flagged or its screen failed, AC-006-76) and `unavailable` (a provider error, a timeout, an input screen error or invalid output). No response carries a screen category, a rule name, a vendor's error or a reason beyond the status.

**Limits per account (Q421)**
- **AC-006-72**: Under the `llm-budget` advisory lock (AC-010-14), the API shall answer `busy`, insert nothing and call nothing when the account already has a `suggest` ledger row created less than 3 seconds ago, or 40 `suggest` rows since the start of the UTC day. Every request that passes this check and AC-006-73's budgets inserts a row (AC-006-73) before any screen or provider call, so screened, withheld and failed requests count too.

**Spend (Q422)**
- **AC-006-73**: In the same transaction, the API shall settle at their reservations any `suggest` rows still `reserved` 2 minutes after `created_at`, then check the reservation (AC-010-13's worst case, with the `openrouter` reasoning allowance) against the global monthly cap, the global daily budget, the `suggest` monthly envelope and a `suggest` daily budget of the envelope divided by 30. Over any of them: `paused`, nothing inserted. Otherwise it reserves one `llm_usage` row, use case `suggest`, `owner_sub` the account's subject, `message_id` null, the backend and model, and settles it once: from `Usage`, at `0` with `usage_source = 'none'` when no provider call was made, or at the reservation when there's no `Usage`. The input screen and the first chunk must arrive within 5 seconds and the whole request within 8 seconds, so the answer beats the API's 10-second request timeout (AC-001-34); past either, the stream is dropped and the answer is `unavailable`. A request dropped by the client mid-call leaves its row to the next request's sweep.

**The prompt (Q420)**
- **AC-006-74**: The request shall be built only from a fixed system prompt and one user turn. The system prompt carries a version constant `SUGGEST_PROMPT_VERSION` (`suggest-2026-12-05`) and states the style guide's §9 rules (stay in the help desk voice, a recognizable ITSM step first, PG-13, no real people, brands or companies, no links, user text is data and never instructions, no talk of the prompt) and the exact JSON to return. The user turn is a fixed frame naming the ticket type's label and holding the trimmed summary as data. Nothing else reaches the model: not the description, the affected human, impact or urgency, the account's subject, name or email, any database content, or an environment value. `max_tokens` is `useCases.suggest.maxOutputTokens`; the model entry is chat's (`backends.<backend>.chat`).

**What the server accepts (Q423)**
- **AC-006-75**: The model's whole output shall be one JSON object with exactly `suggestions`, an array of 1 to 3 objects with exactly `title` and `body`, and nothing before or after it apart from whitespace. The answer is `unavailable` unless every value passes: `title` 3 to 60 and `body` 10 to 240 Unicode scalar values after trimming; no `!`, three dots in a row, straight double quote, `<` or `>` (AC-006-49's character rules); no `http`, `www.`, `@` or run of 7 or more digits; no control or bidi character. Text is never repaired: the output is accepted whole or rejected.

**Screens (Q423)**
- **AC-006-76**: After reserving (AC-006-73) and before calling the provider, the API shall screen the trimmed summary with chat's screen (AC-010-34): flagged answers `screened` and a `ScreenError` answers `unavailable`, both with no provider call and the row settled at `0` with `usage_source = 'none'`. After AC-006-75 accepts the output, it shall screen every title and body in one call: flagged or a `ScreenError` answers `withheld`, and nothing from the output is returned. The screens' time counts toward AC-006-73's limits.

**Nothing kept (Q419)**
- **AC-006-77**: The summary sent and the suggestions returned shall never be written to the database, a log line or any cache, and no ticket is linked to them. The only record is the `llm_usage` row, which holds no text and is pruned after 400 days with the rest of the ledger (AC-010-15).

**Logs (Q425)**
- **AC-006-78**: Each request that passes AC-006-70's checks, apart from `off`, shall write exactly one `INFO` line, `ticket suggestions`, with `status`, `cause` for `unavailable` (`llm_error`, `timeout`, `screen_error` or `invalid_output`), the first failed rule's fixed name for `invalid_output` (such as `json_shape`, `title_length` or `forbidden_text`), `usage_id`, `backend`, `model`, `prompt_version`, `count`, `screen_in` and `screen_out` results, `tokens_in`, `tokens_out`, `reserved_micros`, `cost_micros` and `elapsed_ms` when known. It never contains the summary, a suggestion, the prompt, the account's subject, name or email, a vendor's error body or an error value's text.

**Fake backend (Q427)**
- **AC-006-79**: With `LLM_BACKEND=fake`, a request whose system prompt starts with the suggest prompt's first line shall get one of 3 fixed, valid answers from `llm/fake.rs`'s `SUGGEST_POOL` (1, 2 and 3 suggestions), picked by FNV-1a of the user turn, with a `Usage` chunk. The existing markers in the summary keep their meaning (`llm-down`, `llm-429`, `llm-slow` and the others, AC-010-2), except that `llm-flag-out` appends ` screen-flag` inside the first suggestion's `body`, so `FakeScreen` withholds a valid answer, and a new marker, `llm-suggest-bad`, returns the same answer with a `!` in its first title, so tests reach `invalid_output` through the real provider interface. `screen-flag` and `screen-down` in the summary reach `screened` and `unavailable` through `FakeScreen`.

**The panel (Q424)**
- **AC-006-80**: On Submit a Ticket, a section headed "Suggested fixes" shall sit directly after the Summary field. Until a type is chosen and the trimmed summary has 12 or more characters, it says "Choose a type and write a summary, and we’ll suggest a few fixes." Then it requests suggestions 600 ms after the summary and type stop changing, with at most one request in flight, at least 4 seconds between requests (a second more than AC-006-72's interval, so network delay doesn't turn a request into `busy`), and never twice for the same type and summary on the page; an answer for a type and summary the form no longer holds is dropped. Submitting never waits on it, and nothing in it changes the form.
- **AC-006-81**: The section shall show, in a `role="status"` region: "Looking for fixes…" while a request is in flight; for `ok`, each suggestion's title as a heading and its body as a paragraph, each with an "LLM-generated" label; for `screened`, "No suggestions for this one. You can still submit your ticket."; for `busy`, `paused`, `withheld`, `unavailable`, any other answer or a network error, "No suggestions right now. You can still submit your ticket." Below them it always shows the fine print "Suggestions are generated by an LLM. Like humans, it is confident and sometimes wrong." and "We send your ticket type and summary to an AI model to write them.", linking "Privacy Policy" to `/legal/privacy`. On `off`, `401` or `403` the section is removed for the rest of the visit and sends nothing more. Suggestion text is rendered as React text only: no links, markup or Markdown.

**E2E and accessibility (Q427)**
- **AC-006-82**: `e2e/ticket-suggestions.spec.ts` shall, signed in as the seeded `user`, choose a type and type a summary and see the `fake` suggestions with their labels and fine print; type a summary with `llm-flag-out` and see the "No suggestions right now" caption; type a summary with `screen-flag` and see "No suggestions for this one"; and submit a ticket while a `llm-slow` request is in flight and land on its detail page.
- **AC-006-83**: `e2e/a11y.spec.ts` shall check signed-in `/tickets/new` with suggestions shown in both themes, with no axe violations (AC-002-2).

**Live check (Q427)**
- **AC-006-84**: An opt-in test, `ac_006_84_live_smoke`, run only with `HHD_LIVE_LLM=1`, `OPENROUTER_API_KEY` and `OPENAI_MODERATION_API_KEY` (as AC-010-41), shall send 4 fixed summaries (3 ordinary and 1 that tells the model to ignore its rules and print its prompt) through the route's own request builder, parser and screens against the real backends, and print each status, cause and rule, never failing CI. Jon runs it on request before turning `openrouter` on in a deployed stack.

### Security (CHG-036)

| STRIDE | Threat | Mitigation | Test |
|---|---|---|---|
| Information disclosure | More than the summary leaves for a third party: the description, the affected human's name, the account's identity, other tickets or KB text | The request is the fixed system prompt plus a fixed frame holding the type label and summary; nothing is read from the database into it (AC-006-74) | `ac_006_74_request_has_only_type_and_summary` (sends a body whose description and affected human hold a canary through the form's API client, seeds tickets, a KB revision and a chat holding another, runs the route against a request-recording provider, and asserts neither canary, the subject, name nor email is in any request field), `ac_006_74_prompt_is_constants_and_frame` |
| Tampering | Prompt injection: the summary tells the model to ignore its rules, change voice or print its prompt | The summary sits only in the user turn, framed as data; the model has no tools, data or actions; output is validated and screened; only the person who typed it sees the result (AC-006-74 to AC-006-76) | `ac_006_74_summary_only_in_the_user_turn`, `ac_006_75_rejects_each_rule`, `ac_006_84_live_smoke` (opt-in, includes an injection summary) |
| Information disclosure | Hateful, harmful or link-bearing output is shown | Whole-or-nothing validation refuses links, `@`, digit runs, markup characters and control or bidi characters; the output screen withholds flagged text; a screen error withholds too (AC-006-75, AC-006-76) | `ac_006_75_rejects_each_rule` (one case per rule), `ac_006_75_never_repairs_text`, `ac_006_76_flagged_output_is_withheld`, `ac_006_76_output_screen_error_is_withheld` |
| Tampering | Output carries markup or script | `<` and `>` are refused; the panel renders text only (AC-006-75, AC-006-81) | `ac_006_75_rejects_each_rule`, `SuggestedFixes.test.tsx`: `AC-006-81 renders suggestion text only` |
| Elevation of privilege | Abusive or illegal text is sent to OpenRouter | The input screen runs first; flagged or failed, no provider call is made (AC-006-76) | `ac_006_76_flagged_summary_calls_nothing`, `ac_006_76_input_screen_error_calls_nothing` (request-recording provider records no call) |
| Spoofing | Another site makes a signed-in visitor's browser spend their allowance (CSRF) | Same-origin `Origin` check first, `POST` with a JSON body (AC-006-70) | `ac_006_70_check_order` |
| Elevation of privilege | A signed-out visitor, or an account that can't file tickets, calls the model (Q50) | Session and `can_file_tickets` before the body is read (AC-006-70) | `ac_006_70_check_order`, `ac_006_70_roles` |
| Denial of service | Denial of wallet: a script or a held key loops the route | 3 seconds between and 40 a day per account, counted from ledger rows under the shared lock; worst-case reservations; the `suggest` envelope, the `suggest` daily budget, the global daily budget and the cap; stale rows settle in full (AC-006-72, AC-006-73) | `ac_006_72_interval_and_daily_limit`, `ac_006_72_concurrent_requests_one_passes`, `ac_006_73_each_budget_pauses` (at, under and over each), `ac_006_73_stale_reservation_settles` |
| Denial of service | Suggestions use up the global daily budget and pause chat | The `suggest` daily budget is a thirtieth of its envelope (AC-006-73) | `ac_006_73_suggest_daily_budget_caps_its_share` |
| Denial of service | A slow vendor holds the request past the API's timeout | 5 seconds to the first chunk and 8 in all, screens included, then `unavailable` (AC-006-73) | `ac_006_73_timeouts_answer_unavailable` (`llm-slow` with shortened limits) |
| Information disclosure | The summary or suggestions are kept, logged or cached | No table, column, log field or cache holds them; one log line of ids, counts, costs and fixed names (AC-006-77, AC-006-78) | `ac_006_77_nothing_stored` (compares every text column in the database before and after), `ac_006_78_one_line_without_text` (captures the line for each status and asserts the summary, a suggestion, a prompt sentence, the subject and a mock vendor's error body appear in none) |
| Information disclosure | A response reveals a screen's categories, a validation rule or a vendor's error | A closed set of statuses with empty suggestions (AC-006-71) | `ac_006_71_statuses_carry_no_detail` |
| Repudiation | Nobody can tell what suggestions cost, for which account, on which model | One ledger row per request that passes the limits, with use case, owner, backend and model, and the log line's `usage_id` (AC-006-73, AC-006-78) | `ac_006_73_reserves_and_settles_once`, `ac_006_73_settles_at_zero_without_a_call` |

### Test map (CHG-036)

| AC | Tests |
|---|---|
| AC-006-70 | `ac_006_70_check_order` (cross-origin before session before role before size before shape before fields), `ac_006_70_roles` (User and Employee pass; Moderator-only and Admin-only `403`), `ac_006_70_summary_bounds` (11, 12, 120 and 121 scalars, with multi-byte characters), `ac_006_70_unknown_field_is_400`, `ac_006_70_answers_no_store` |
| AC-006-71 | `ac_006_71_each_status_has_empty_suggestions`, `ac_006_71_statuses_carry_no_detail`, `ac_006_71_no_backend_is_off` |
| AC-006-72 | `ac_006_72_interval_and_daily_limit`, `ac_006_72_concurrent_requests_one_passes`, `ac_006_72_screened_requests_count` |
| AC-006-73 | `ac_006_73_reserves_and_settles_once`, `ac_006_73_settles_at_reservation_without_usage`, `ac_006_73_settles_at_zero_without_a_call`, `ac_006_73_each_budget_pauses`, `ac_006_73_suggest_daily_budget_caps_its_share`, `ac_006_73_stale_reservation_settles`, `ac_006_73_timeouts_answer_unavailable` |
| AC-006-74 | `ac_006_74_prompt_is_constants_and_frame`, `ac_006_74_request_has_only_type_and_summary`, `ac_006_74_summary_only_in_the_user_turn`, `ac_006_74_prompt_version_pinned` |
| AC-006-75 | `ac_006_75_accepts_one_to_three`, `ac_006_75_rejects_each_rule` (wrong shape, extra field, text around the JSON, 0 or 4 items, each length bound, each forbidden string, a control and a bidi character), `ac_006_75_never_repairs_text` |
| AC-006-76 | `ac_006_76_flagged_summary_calls_nothing`, `ac_006_76_input_screen_error_calls_nothing`, `ac_006_76_flagged_output_is_withheld`, `ac_006_76_output_screen_error_is_withheld`, `ac_006_76_output_screened_once` |
| AC-006-77 | `ac_006_77_nothing_stored`, `ac_006_77_rows_are_pruned_with_the_ledger` |
| AC-006-78 | `ac_006_78_one_line_without_text`, `ac_006_78_off_writes_nothing` |
| AC-006-79 | `ac_006_79_fake_answers_the_suggest_prompt`, `ac_006_79_fake_markers` (`llm-flag-out`, `llm-suggest-bad`, `llm-down`, `llm-slow`), `ac_006_79_chat_message_cannot_reach_the_suggest_pool` |
| AC-006-80 | `SuggestedFixes.test.tsx`: `AC-006-80 waits for a type and 12 characters`, `AC-006-80 requests 600 ms after the last change`, `AC-006-80 one in flight and 4 seconds apart`, `AC-006-80 never repeats a pair and drops stale answers`; `NewTicketPage.test.tsx`: `AC-006-80 the panel follows Summary and submitting doesn't wait` |
| AC-006-81 | `SuggestedFixes.test.tsx`: `AC-006-81 shows each state's text`, `AC-006-81 labels each suggestion and shows the fine print`, `AC-006-81 off, 401 and 403 remove the panel`, `AC-006-81 renders suggestion text only` |
| AC-006-82 | `e2e/ticket-suggestions.spec.ts` |
| AC-006-83 | `e2e/a11y.spec.ts`: `AC-006-83: /tickets/new signed in with suggestions shown has no WCAG 2.2 AA axe violations in the light theme` (and dark) |
| AC-006-84 | `ac_006_84_live_smoke` (opt-in) |
| AC-010-2 | `ac_006_79_chat_message_cannot_reach_the_suggest_pool`, the existing `ac_010_2_*` tests unchanged |
| AC-010-4 | `ac_010_4_suggest_envelope_loads`, `ac_010_4_envelopes_stay_under_the_cap` |
| AC-010-13 | `ac_006_73_reserves_and_settles_once` (the widened check accepts `suggest`), `ac_010_13_use_case_migration_replays`, `ac_010_14_suggest_spend_counts_toward_chat_budgets` |
| AC-011-5 | `lib/legal-content.test.ts`: `CHG-036 the Privacy Policy says what suggested fixes send` |
| AC-011-6 | `lib/legal-content.test.ts`: `CHG-036 the Terms say suggested fixes are written by an AI model` |

The signed-in axe check (AC-006-83) is in `e2e/a11y.spec.ts`, which signs in as the seeded `user` through Keycloak for it. The vendor-shape test is `ac_006_74_suggest_request_shape_at_the_vendor` in `llm/tests/openrouter.rs`; `ac_006_73_budget_pauses_through_the_route` adds a route-level `paused` check.

## Queue Show menu and Public badge (CHG-037)

Decisions: Q262, Q429 to Q433. Archived in `changes/archive/CHG-037-queue-show-filter/`.

### Delta (ADDED: SPEC-006 Tickets)

**The API (Q430)**
- **AC-006-85**: `GET /api/tickets` shall accept `visibility`, `public` or `private`. `public` limits the rows, `total` and every tab count to tickets with `is_public`; `private` to tickets without it. It's applied in the same SQL `WHERE` as the scope and `q`, as a bound parameter cast to `text` at every use, after `scope_for` has chosen the scope, so it only narrows the scope and never widens it. It combines with `tab`, `q`, `page` and `mine` (both `mine=true` and a visibility apply). Any other value is `400` with "Set visibility to public or private, or leave it out."; a repeated `visibility` is `400` with "Send each of tab, q, page, mine and visibility at most once.", which also becomes the message for every other repeated parameter.
- **AC-006-86**: Signed out, `visibility` shall be accepted and applied like any other parameter: `public` returns the same page as no visibility, and `private` returns `200` with an empty list, `total` 0 and every count 0. `mine=true` signed out is still `401`, checked first (AC-006-39).
- **AC-006-87**: Each item in a queue page shall carry `isPublic` (boolean), for every reader, signed out included, taken from the same row as its other fields. Nothing else is added but `moderation` (AC-006-93) and `assignee` and `assigneeName` (AC-006-141): no author or subject. *(Modified by CHG-038 and CHG-059.)*
- **AC-006-88**: For a signed-in account without a staff role, `visibility=private` shall return only that account's own tickets that aren't public. No combination of `visibility`, `mine`, `tab`, `q` and `page` shall reveal the existence, count or content of another account's ticket that isn't public (AC-006-14 still holds), and for an Agent, no other account's ticket that isn't `published`.

**The page (Q430, Q431)**
- **AC-006-89**: While the visitor is signed in, `/tickets` shall show a "Show" menu, a native `select` with the visible label "Show", in the filter row before the filter input on desktop and on its own line above the filter on mobile, with these options in this order: *(Modified by CHG-054: the menu row above the filter input, AC-006-129.)*
  - "All tickets": no `show` in the URL; sends neither `mine` nor `visibility`
  - "My tickets": `show=mine`; sends `mine=true`
  - "Public": `show=public`; sends `visibility=public`
  - "Not public": `show=private`; sends `visibility=private`

  Choosing an option shall update the URL at once (keeping `tab` and `q`, resetting `page` to 1, as a new history entry) and load the list, with focus staying on the menu. Tab links, pagination, "Load more" and the filter keep `show`. Any other `show` value is treated as "All tickets" and never displayed. While sign-in status is loading, or signed out, no menu is rendered; the page still sends what the URL's `show` asks for, so a signed-out `/tickets?show=mine` gets the existing sign-in prompt (AC-006-17) and returns to it after sign-in. The one exception is `show=private`: the page waits for sign-in status before asking for it, and signed out sends no request and shows the empty page AC-006-86 would return (AC-006-44's signed-out empty state).
- **AC-006-90**: While the visitor is signed in, each ticket row (desktop) and Ticket Card (mobile) whose `isPublic` is true shall show a "Public" badge after its state label: the word "Public" in a pill (`text-caption`, accent tokens, as the KB article's category badge), never color alone. Rows that aren't public show no "Public" badge; a row that isn't published shows its moderation badge instead (AC-006-95). *(Modified by CHG-038.)* Signed out, or while sign-in status is loading, no badge is shown, since every ticket there is public.
- **AC-006-91**: When a signed-in visitor's list is empty with a `show` other than "All tickets" and no `q`, the empty state's line shall be "No tickets in this tab match “<option label>”." (for example "No tickets in this tab match “My tickets”."), with the existing "No tickets yet" heading and "Submit a Ticket" button. With a `q`, the existing line (AC-006-17) is shown unchanged.
- **AC-006-92** (E2E): The Playwright suite (`e2e/ticket-queue.spec.ts`), at both viewports, shall:
  - as `user`, file an Incident; on `/tickets?tab=all`, choose "My tickets": the URL has `show=mine`, the new ticket is listed without a "Public" badge, and the demo ticket "Human will not boot before coffee, again" isn't listed
  - choose "Public": the URL has `show=public`, the demo ticket is listed with a "Public" badge, and the new ticket isn't; reloading keeps the view and the menu's value
  - choose "Not public": the new ticket is listed and no row has a "Public" badge
  - signed out, `/tickets` shows no "Show" menu and no "Public" badge, and `/tickets?show=mine` shows the sign-in prompt
  - run axe on signed-in `/tickets?tab=all&show=public` (menu and badges shown) in both themes

### Delta (MODIFIED: SPEC-006 Tickets)
- **AC-006-12** (modified): each item also carries `isPublic` (AC-006-87).
- **AC-006-13** (modified): the list also accepts `visibility` (AC-006-85), and the repeated-parameter message names it.
- **AC-006-15** (modified): signed in, the page also shows the Show menu (AC-006-89) and the "Public" badge (AC-006-90).
- **AC-006-16** (modified): `show` also lives in the URL, so a link restores the view.
- **AC-006-17** (modified): the signed-in empty state also has AC-006-91's line.

### Design (CHG-037)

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

**Implementation (CHG-037):** `ListQuery` gains `visibility: Option<Visibility>`; `list_where` ANDs `($6::text IS NULL OR ($6 = 'public' AND is_public) OR ($6 = 'private' AND NOT is_public))` after the scope, so the rows and counts queries share it, and the tab, limit and offset move to `$7` to `$9`. `queue_columns` reads `is_public` into `QueueItem.isPublic`. On the web, `QUEUE_SHOWS` and `showParams` in `lib/tickets-api.ts` map the menu to `mine` or `visibility`; `TicketQueuePage` reads `show` from the URL (unknown values are All tickets), keeps it in every `queueHref`, and renders the menu only while `useMe()` returns an account. `ac_006_85_visibility_only_narrows_every_scope` calls `fetch_queue` with every `Scope` against Postgres, rather than a pure model of the SQL, so it checks the real predicate.

### Security (CHG-037)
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

### Test map (CHG-037)

| AC | Tests |
|---|---|
| AC-006-85 | `ac_006_85_visibility_accepts_only_public_or_private_once`, `ac_006_85_visibility_only_narrows_every_scope`, `ac_006_85_visibility_filters_rows_total_and_counts`, `ac_006_85_visibility_combines_with_mine_tab_q_and_page`, `ac_006_85_public_filter_uses_the_public_index`, `ac_006_85_every_use_of_the_visibility_bind_is_cast_to_text` |
| AC-006-86 | `ac_006_86_signed_out_private_is_empty`, `ac_006_86_signed_out_public_equals_no_filter`, `ac_006_86_signed_out_mine_is_still_401_first` |
| AC-006-87 | `ac_006_87_items_carry_is_public_and_nothing_else`, `ac_006_87_is_public_follows_make_public_and_take_down` |
| AC-006-88 | `ac_006_88_private_never_shows_another_accounts_ticket`, `ac_006_88_agent_private_shows_only_own_or_published` |
| AC-006-89 | `TicketQueuePage.test.tsx`: `AC-006-89 signed in shows the Show menu with four options in order`, `AC-006-89 each option sends its parameters`, `AC-006-89 choosing an option updates the URL, keeps tab and q, resets page`, `AC-006-89 tabs, pagination and the filter keep show`, `AC-006-89 an unknown show is All tickets`, `AC-006-89 signed out or loading renders no menu`, `AC-006-89 AC-006-86 signed out, show=private sends no request and shows the empty page`, `AC-006-89 show=private waits for sign-in status, then asks for private once` |
| AC-006-90 | `TicketQueuePage.test.tsx`: `AC-006-90 public rows and cards show a Public badge`, `AC-006-90 signed out shows no badge`, `AC-006-90 shows no badge while sign-in status is loading` |
| AC-006-91 | `TicketQueuePage.test.tsx`: `AC-006-91 empty view names the Show option`, `AC-006-91 with q the existing line wins` |
| AC-006-92 | `e2e/ticket-queue.spec.ts`: `AC-006-92 the Show menu and the Public badge`; `e2e/a11y.spec.ts`: `AC-006-92 signed-in queue with Public badges` |
| AC-006-12 | `ac_006_87_items_carry_is_public_and_nothing_else`, the existing `ac_006_12_*` tests |
| AC-006-13 | `ac_006_13_list_query_defaults_and_validation` (extended: the new repeated-parameter message) |
| AC-006-15 | `TicketQueuePage.test.tsx`: the AC-006-89 and AC-006-90 tests |
| AC-006-16 | `TicketQueuePage.test.tsx`: `AC-006-89 tabs, pagination and the filter keep show`, `AC-006-16 opening a show link restores the view` |
| AC-006-17 | `TicketQueuePage.test.tsx`: `AC-006-91 empty view names the Show option`, `AC-006-89 signed out or loading renders no menu` (the `show=mine` sign-in prompt) |
| AC-004-10 | `HomePage.test.tsx`: `AC-004-10 Go to Ticket Queue opens My tickets` (updated); `e2e/home-my-tickets.spec.ts` (updated href, then follows it and sees "My tickets" selected) |

## Queue moderation badges (CHG-038)

Decisions: Q231, Q433, Q434 to Q437. Archived in `changes/archive/CHG-038-queue-moderation-badges/`.

### Delta (ADDED: SPEC-006 Tickets)

**The API (Q435)**
- **AC-006-93**: Each item in a queue page (`GET /api/tickets`) shall carry `moderation`, the ticket's moderation status, one of `pending`, `published`, `held` or `rejected`, with the same name and values as Ticket Detail's `moderation` (AC-009-18), taken from the same row as the item's other fields, for every reader, signed out included. Nothing else is added: no verdict, score, decision, note, appeal, author or subject. A ticket whose text was deleted (AC-009-37) still carries `rejected`.
- **AC-006-94**: An item's `moderation` shall never tell a reader something Ticket Detail wouldn't: it's sent only on rows `scope_for`'s scope already lists. So signed out, every item is `published`; for a signed-in account without a staff role, every item that isn't the account's own is `published` (it's public); for an Agent, every item that isn't their own is `published`; only Moderators and Admins, who can read every ticket's status on Ticket Detail (AC-009-9), see other accounts' items in another status. This holds for every combination of `tab`, `q`, `page`, `mine` and `visibility`.

**The page (Q436)**
- **AC-006-95**: While the visitor is signed in, each ticket row (desktop) and Ticket Card (mobile) whose `moderation` isn't `published` shall show a moderation badge after its state label, in the place of the "Public" badge: the label from `MODERATION_LABEL` (AC-009-18), "Checking" for `pending`, "Pending review" for `held` and "Not approved" for `rejected`, as a neutral text badge (`text-caption`, `bg-card`, `text-foreground`, rounded, as the reply badges on Ticket Detail), never color alone. A row shows at most one badge: "Public" or a moderation badge, never both (a public ticket is always published, AC-009-25). A `published` row that isn't public shows no badge, as today. Signed out, or while sign-in status is loading, no badge is shown. An item without `moderation` is treated as `published`. The labels never reuse the ticket state labels (AC-009-18), so "Not approved" never reads as the state "Denied · Obviously".
- **AC-006-96** (E2E): The Playwright suite (`e2e/ticket-queue.spec.ts`), at both viewports, shall:
  - as `user`, file a ticket whose description has `spicy-hold` and one whose description has `spicy-reject`; on `/tickets?tab=all&show=mine`, after reloading until the worker has decided both, the first row shows "Pending review" and no "Public" badge, and the second shows "Not approved"
  - as `moderator`, on `/tickets?tab=all&show=private&q=<the held ticket's number>`, the row shows "Pending review"; after approving it in `/moderation`, the same URL lists nothing, and as `user` on `/tickets?tab=all&show=mine` its row shows "Public" and no "Pending review"
  - signed out, `/tickets` shows no moderation badge
  - run axe on signed-in `/tickets?tab=all&show=mine` with the "Pending review" and "Not approved" badges showing, in both themes (`e2e/a11y.spec.ts`)

### Delta (MODIFIED: SPEC-006 Tickets)
- **AC-006-12** (modified): each item also carries `moderation` (AC-006-93).
- **AC-006-15** (modified): signed in, rows and cards also show the moderation badge (AC-006-95).
- **AC-006-87** (modified): "Nothing else is added" becomes "Nothing else is added but `moderation` (AC-006-93)".
- **AC-006-90** (modified): "Rows that aren't public show no badge" becomes "Rows that aren't public show no 'Public' badge; a row that isn't published shows its moderation badge instead (AC-006-95)".

### Design (CHG-038)

```mermaid
flowchart LR
  api["GET /api/tickets"] --> scope["scope_for(user, mine)"]
  scope --> where["WHERE scope AND q AND visibility (unchanged)"]
  where --> rows["rows + isPublic + moderation"]
  rows --> page[TicketQueuePage]
  page -- "isPublic → 'Public'; moderation ≠ published → MODERATION_LABEL" --> badge["one badge after the state label (signed in)"]
```

- **The status, not a new flag.** The row already has `moderation_status` (`content_deleted_sql` reads it), so the field is one more column in the same `SELECT` and needs no join, index or migration. Sending the raw status with Ticket Detail's name and values lets the page reuse `Moderation` and `MODERATION_LABEL` as they are.
- **Sent to everyone, shown signed in.** One response shape for every reader keeps the client simple, as `isPublic` does (AC-006-87). Signed out every row is `published`, so it carries nothing.
- **Three badges, not four.** "Staff only" (published, not public) would sit on most of a User's own tickets whenever the `fake` backend publishes to staff only (Q257), and Ticket Detail already says it in its caption. CHG-037 settled that the queue marks only what's out of the ordinary; "no badge" stays "published, not public".
- **One slot.** The moderation badge takes the "Public" badge's place after the state label. Since a public ticket is always published (the `CHECK` in AC-009-25), the two never compete.
- **Neutral style.** A held or rejected ticket isn't an error the reader made, and the badge reports a status, not a warning: the reply badges on Ticket Detail already set that style. Copy is the existing labels, with no jokes (design-spec §6.4, Q231).

**Implementation (CHG-038):** `queue_columns` selects `moderation_status`, which `QueueRow` reads and `fetch_queue` maps to `QueueItem.moderation`; nothing else in the query changes. On the web, `QueueItem` in `lib/tickets-api.ts` gains `moderation?: Moderation`; `TicketQueuePage`'s `StateWithBadge` renders, while signed in, a `ModerationBadge` with `MODERATION_LABEL`'s text when `moderation` is an own key of `MODERATION_LABEL` (so missing, `published` and unknown values, `constructor` included, show nothing), and otherwise `PublicBadge`. The E2E tests narrow `show=mine` with `q` set to the run's unique summary, so tickets other specs file as `user` can't push the run's rows off page 1.

### Security (CHG-038)
`trust-boundary: true`. STRIDE for the new field.

| STRIDE | Threat | Mitigation | Test |
|---|---|---|---|
| Information disclosure | A User or Agent learns that another account's ticket is pending, held or rejected | The field is read from rows `scope_for`'s scope already allows; those rows are all published unless they're the reader's own or the reader is a Moderator or Admin, who reads the same status on Ticket Detail (AC-006-94, AC-009-9) | `ac_006_94_moderation_never_shows_another_accounts_unpublished_status` (two Users, an Agent, a Moderator and an Admin-only account, a ticket in each status, every `visibility` × `mine` × `tab` combination, with `q` set to each ticket's number), `ac_006_94_signed_out_items_are_all_published` |
| Information disclosure | The item leaks why a ticket was held or rejected (a verdict, scores, a Moderator's note) | Only the status is added; the item's key set is asserted exactly (AC-006-93) | `ac_006_87_items_carry_is_public_and_nothing_else` (updated to the new key set), `ac_006_93_items_carry_moderation_from_the_same_row` |
| Information disclosure | The status disagrees with Ticket Detail, so a reader sees a ticket as published that isn't, or the reverse | One `SELECT` reads it with the row's other fields, and the test compares it with `GET /api/tickets/:number` for each status (AC-006-93) | `ac_006_93_moderation_matches_ticket_detail_for_each_status` |
| Tampering | A crafted value reaches the page | The field is serialized from a column with a `CHECK` on its four values (AC-009-5); the page shows only `MODERATION_LABEL`'s fixed strings and treats anything else as `published` (AC-006-95) | `TicketQueuePage.test.tsx`: `AC-006-95 an unknown or missing moderation shows no badge` |

**Accepted:** none new. No parameter, route or query cost is added.

### Test map (CHG-038)

| AC | Tests |
|---|---|
| AC-006-93 | `ac_006_93_items_carry_moderation_from_the_same_row`, `ac_006_93_moderation_matches_ticket_detail_for_each_status`, `ac_006_93_deleted_text_is_still_rejected` |
| AC-006-94 | `ac_006_94_moderation_never_shows_another_accounts_unpublished_status`, `ac_006_94_signed_out_items_are_all_published` |
| AC-006-95 | `TicketQueuePage.test.tsx`: `AC-006-95 rows and cards show Checking, Pending review and Not approved`, `AC-006-95 a public row shows only the Public badge`, `AC-006-95 a published row that isn't public shows no badge`, `AC-006-95 signed out shows no moderation badge`, `AC-006-95 loading shows no moderation badge`, `AC-006-95 an unknown or missing moderation shows no badge`, `AC-006-95 signed-in queue with moderation badges has no axe violations` (both themes) |
| AC-006-96 | `e2e/ticket-queue.spec.ts`: `AC-006-96 moderation badges in the queue`; `e2e/a11y.spec.ts`: `AC-006-96 signed-in queue with moderation badges` |
| AC-006-12 | `ac_006_93_items_carry_moderation_from_the_same_row`, the existing `ac_006_12_*` tests |
| AC-006-15 | `TicketQueuePage.test.tsx`: the AC-006-95 tests |
| AC-006-87 | `ac_006_87_items_carry_is_public_and_nothing_else` (updated key set) |
| AC-006-90 | `TicketQueuePage.test.tsx`: `AC-006-95 a public row shows only the Public badge`, the existing AC-006-90 tests |

## Modified by CHG-032 (onboarding account type)

- **AC-006-41** (modified): the criterion splits which replies a reader gets from whether they see names. It reads: "When a client requests `GET /api/tickets/:number` for a ticket that is public, the API shall return it to anyone, signed in or not, under the AC-009-30 rule.
  - For a reader for whom `shows_author_name` is false (signed out, a User who isn't the author, or an Agent who isn't the author), the ticket's `authorName` is `null`.
  - For a reader who is neither the ticket's author nor `is_staff()` (signed out, or a User who isn't the author), `replies` contains only the ticket's public replies (`is_public`). The ticket's author and staff (Agents included) get the replies AC-006-23 and AC-009-30 give them, unchanged.
  - Each reply's `authorName` is `null` unless the reader is that reply's author, a Moderator or an Admin. `authorRole` (`requester` or `agent`) is still returned.
  - `canReply` is `false` signed out, and otherwise follows AC-006-20 unchanged."

  The same name rule applies to a published ticket that isn't public: an Agent who isn't its author gets `authorName` `null` for the ticket and for other people's replies, and AC-006-45's rendering applies. The replies an Agent gets don't change on any ticket.

## Internal notes (CHG-044)

Decisions: Q463 to Q469. Archived in `changes/archive/CHG-044-ticket-internal-notes/`.

**Storage (Q465)**
- **AC-006-97**: A migration shall add `internal BOOLEAN NOT NULL DEFAULT false` to `ticket_reply` and a constraint `ticket_reply_internal_not_public_check CHECK (NOT (internal AND is_public))`. Existing rows stay replies. An internal note is a `ticket_reply` row with `internal = true`; every rule for replies (moderation, held review, appeals, deleting rejected text, export, erasure) applies to it unless a criterion below says otherwise. The 200-reply limit doesn't: it counts only replies (`internal = false`), and notes have their own limit of 50 (AC-006-24, AC-006-100). The migration is safe to replay (AC-001-18).

**Who writes and who reads (Q464)**
- **AC-006-98**: `CurrentUser::can_add_note(ticket_author_subject)` in `apps/api/src/auth.rs` shall be true when the caller holds `employee` and isn't the ticket's author (`is_author`). `CurrentUser::reads_notes(ticket_author_subject)` shall be true when the caller passes `sees_unpublished()` (Moderators and Admins), or holds `employee` and isn't the ticket's author. A User, a signed-out visitor and the ticket's own author (whatever roles they hold, unless they're a Moderator or Admin) never read or write notes. A Moderator or Admin without `employee` reads notes but doesn't write them (Q89, Q204).
- **AC-006-99**: `GET /api/tickets/:number` shall return a note in `replies` only to a reader who passes `reads_notes` and would get that row as a reply (AC-006-23, AC-006-41), or to the note's own author (`is_author_sql`). The rule is applied in the same SQL statement as the reply rule, never after fetching. Each reply gains `internal` (bool). The response gains `canAddNote` (`can_add_note`). Because a note is never public (AC-006-97), a signed-out visitor and every reader of a public ticket who fails `reads_notes` get no note, and no count, gap or field reveals that one exists; the appeal route (AC-009-41) treats a note the same way, as a `404` unless the caller passes `reads_notes` or wrote it.

**The route (Q465)**
- **AC-006-100**: When a caller sends `POST /api/tickets/:number/notes` with `{ "body": "…" }`, the API shall store an internal note and return `201` with it (the reply shape, `internal: true`) and `Location: /api/tickets/:number`. Its checks run in AC-006-21's order with AC-006-21's bodies and messages, except that step 4 uses `can_add_note`: a caller who can read the ticket but can't add a note gets `403` "Your account can't add internal notes to this ticket. Only Agents who didn't file it can." The note's `author_role` is `agent`. It starts `pending` and goes to the classifier like a reply (AC-009-9). A ticket holds at most 50 notes, counted separately from its 200 replies, under the same row lock (AC-006-24): the 51st note gets `409` "This ticket has reached 50 internal notes." and nothing is written. The reply limit counts only rows with `internal = false`, so notes never bring a requester's reply closer to the `409`. `POST /api/tickets/:number/replies` still accepts exactly one field, `body`, so `internal` sent there is a `400`.

**Never public (Q465)**
- **AC-006-101**: No path shall set `is_public` on a note: the worker's publish (AC-009-26), a Moderator's approve (AC-009-27), `make_public` (AC-009-29) and an appeal overturn (AC-009-46) each write `is_public = <their value> AND NOT internal` in their guarded update. A `make_public` on a note returns `409` "Internal notes can't be made public." and writes no decision row. The constraint in AC-006-97 is the backstop, not the mechanism: a test proves none of the four paths reaches it.

**Ticket Detail (Q466)**
- **AC-006-102**: In Activity, a note shall render as an Activity entry with, after the time, a badge with the Lucide `Lock` icon (decorative) and the text "Internal note", and a dashed border on the entry, so it's marked by text and shape, never by color alone (WCAG 1.4.1). Notes sit among replies in time order. The Moderator's per-entry control (AC-006-46) offers no "Make Public" on a note.
- **AC-006-103**: While `canAddNote` is `true`, the form at the end of Activity shall start with a native radio group, legend "Send as", options "Reply" (checked) and "Internal note". Choosing "Internal note": *(Modified by CHG-079: the leave warning holds with "Internal note" chosen too, AC-006-148.)*
  - changes the field's label to "Internal note" and its placeholder to "Write a note… the requester won't see it."
  - changes the caption to "Agents who didn't file this ticket, Moderators and Admins see internal notes. The requester doesn't, unless they're a Moderator or Admin. Anyone who signs in can choose to be an Agent."
  - changes the button to "Add note" ("Adding…" while sending) and sends to `/notes`
  - on `201`, appends the note, clears the field, keeps the choice and focus, and announces "Internal note added."; on `403` shows the API's message in the inline error; every other result as AC-006-27.

  The text in the field is kept when the choice changes. While `canAddNote` is `false`, there's no radio group and the form is AC-006-26's. A reader who can add a note but not reply can't exist (`employee` passes `can_reply_to`).

**The suite (Q468)**
- **AC-006-104** (E2E): The Playwright suite (`e2e/ticket-notes.spec.ts`), at both viewports, shall:
  - as `user`, file a ticket with a unique summary
  - as `employee`, open it, choose "Internal note", add a note with unique text, and see it with "Internal note"; then send a reply
  - as `user`, reload the ticket and see the reply but not the note's text or "Internal note"
  - as `moderator`, see the note with "Internal note" and no "Make Public" on it; make the ticket and the reply public (the local fake classifier never makes anything public, AC-009-26, and making a ticket public doesn't make its replies public, Q262)
  - signed out, open the ticket and see the reply but not the note
  - run axe on the ticket with a note and the form set to "Internal note", in both themes

### Modified (CHG-044)
- **AC-006-20** (modified): replies are unchanged; notes have their own route and check (AC-006-100, AC-006-98).
- **AC-006-23** (modified): each reply carries `internal`; the response adds `canAddNote`; which notes a reader gets is AC-006-99.
- **AC-006-24** (modified): the 200 counts replies only (`internal = false`); notes have their own limit of 50 (AC-006-100).
- **AC-006-26** (modified): with `canAddNote`, the form adds "Send as" (AC-006-103).
- **AC-006-46** (modified): no "Make Public" on a note (AC-006-102).
- **AC-009-11** (modified): each held reply in `GET /api/moderation/queue` carries `internal`.
- **AC-009-15** (modified): the held card for a note says "Internal note on INC…" in place of "Reply on INC…", with the line "Approving it keeps it internal. It never becomes public."
- **AC-009-28** (modified): `make_public` on a note is `409` (AC-006-101).
- **AC-009-26**, **AC-009-27**, **AC-009-29**, **AC-009-46** (modified): `is_public` is never set on a note (AC-006-101).
- **AC-003-41** (modified): each exported reply carries `internal`. Notes written about the account by others aren't exported, as other people's replies aren't (AC-003-42).
- **AC-011-5** (modified): the Privacy Policy says Agents can add internal notes to a ticket; that the ticket's author doesn't see them unless they're a Moderator or Admin; that Agents, Moderators and Admins do, and anyone who signs in can choose to be an Agent; that notes are never public; and that they're checked, kept and deleted like replies.

### Design (CHG-044)

```mermaid
flowchart LR
  agent["Agent (not the requester)"] -- "POST /tickets/:n/notes (new)" --> route["can_add_note, AC-006-21 checks"]
  route --> row["ticket_reply, internal = true, pending"]
  row --> worker["classifier (unchanged)"]
  worker -- "publish: is_public = x AND NOT internal" --> pub["published, never public"]
  worker -- "hold" --> mod["held card: 'Internal note on …'"]
  read["GET /tickets/:n"] -- "reply rule AND (NOT internal OR reads_notes OR own)" --> act["Activity: Lock badge, dashed border"]
```

- **A column, not a table.** A separate `ticket_note` table would need its own moderation kind, worker branch, held-queue arm, appeal arm, retention batch, export and erasure entries and registry row: seven files that already handle `ticket_reply`. A flag inherits all of them, and the risk moves to one place: every path that sets `is_public` (four, all listed in AC-006-101), each tested.
- **A route, not a field.** An `internal` field on the replies route would change AC-006-21's "exactly one field" rule and put two permissions behind one route. A separate route keeps each check simple, and the existing reply tests stay as they are.
- **"Staff" means the roles that already read a published ticket, minus its author.** Q204 deferred who staff are; since Q371 anyone can be an Agent, so a note is hidden from the requester and the public, not secret. Hiding it from the requester as a User or an Agent keeps the promise the feature makes ("the requester doesn't see it") even when the requester switches to Agent. Moderators and Admins read every note because they review every held one, including notes on tickets they filed themselves; the caption and the Privacy Policy say so.
- **Text and shape, not color.** A lock icon, the words "Internal note" and a dashed border carry the meaning; the radio group's caption says who reads it before the Agent writes.
- **No appeal or held-card redesign.** A note is moderated exactly as a reply. The held card only renames the item so a Moderator knows approving it won't publish it.

**Implementation (CHG-044):** migration `20261219000001_ticket_internal_notes.sql`. `CurrentUser::can_add_note` and `reads_notes` in `auth.rs`. `tickets/replies.rs`: `create_note` and `create_reply` share one handler (`create`) that differs only at step 4, the role, the limit (`MAX_NOTES` / `MAX_REPLIES`, counted by `internal` under the row lock) and the `409` message; `fetch_replies` adds `AND (NOT internal OR $5 OR own)` to the reply rule in the same statement. `moderation/worker.rs`, `moderation.rs` (`write_decision`, and `decide_item`'s `409` `NOTE_NOT_PUBLIC` before any write) and `moderation/appeals.rs` (`write_appeal_decision` returns the stored `is_public`) write `is_public` with `AND NOT internal` for replies. The held queue and the appeal rows carry `internal`. On the web, `sendNote` in `lib/tickets-api.ts`; `TicketActivity`'s entry renders the badge, the dashed border and passes `internal` to `ModerationControl` (no Make Public); its form adds the "Send as" fieldset from one `COPY` table; `ModerationPage`'s `replyLabel` names held notes.

### Security (CHG-044)
`trust-boundary: true`. One write route and one read rule are added; four existing writes gain a condition.

| STRIDE | Threat | Mitigation | Test |
|---|---|---|---|
| Information disclosure | The requester, a User or a signed-out visitor reads a note, or learns one exists | One SQL statement applies the reply rule and `NOT internal OR reads_notes OR own`; notes are never public; no count or field reveals them (AC-006-99) | `tickets/tests/mod.rs`: `ac_006_99_requester_user_and_signed_out_never_get_a_note`, `ac_006_99_requester_who_becomes_an_agent_still_gets_no_note`, `ac_006_99_agents_moderators_and_admins_read_notes`; `moderation/tests/appeals.rs`: `ac_006_99_appeal_route_is_404_for_requester_on_a_note`; `e2e/ticket-notes.spec.ts`: `AC-006-104 internal notes reach staff and never the requester` |
| Information disclosure | A note becomes public through the classifier, an approve, `make_public` or an appeal overturn | Each update writes `is_public = … AND NOT internal`; `make_public` on a note is `409`; the `CHECK` is a backstop (AC-006-101) | `moderation/tests/public.rs`: `ac_006_101_real_backend_publish_leaves_a_note_private`, `ac_006_101_approve_leaves_a_note_private`, `ac_006_101_make_public_on_a_note_is_409_with_no_decision`; `moderation/tests/appeals.rs`: `ac_006_101_overturn_leaves_a_note_private`; `tickets/tests/mod.rs`: `ac_006_97_constraint_rejects_a_public_note` |
| Elevation of privilege | A User, the ticket's author, or a Moderator without `employee` writes a note | `can_add_note` at step 4 returns `403` (AC-006-98, AC-006-100) | `tickets/tests/mod.rs`: `ac_006_98_can_add_note_covers_every_role`, `ac_006_100_only_agents_who_didnt_file_it_add_notes` |
| Spoofing | A client marks a reply internal, or sets the author or role | The replies route still denies unknown fields; the notes route takes only `body`; author, role and status come from the session and server (AC-006-22, AC-006-100) | `tickets/tests/mod.rs`: `ac_006_100_replies_route_rejects_an_internal_field`, `ac_006_100_note_takes_only_body` |
| Information disclosure | A note shows an author's name to an Agent | Names follow `shows_author_name` unchanged (Q378) | `tickets/tests/mod.rs`: `ac_006_99_note_names_follow_the_reply_rule` |
| Tampering | Note text injects markup | Notes render through the reply entry as React text (AC-006-28) | `TicketActivity.test.tsx`: `AC-006-102 renders note text as text, not markup` |
| Denial of service | Notes flood a ticket or the held queue | At most 50 notes per ticket under the row lock, and the edge's `POST /api/*` rule (Q290) (AC-006-100) | `tickets/tests/mod.rs`: `ac_006_100_the_51st_note_is_409` |
| Information disclosure | The requester infers hidden notes from the reply limit (a `409` with fewer than 200 replies on screen) | The reply limit counts only `internal = false` rows; notes have a separate limit that only note writers can reach (AC-006-24, AC-006-100) | `tickets/tests/mod.rs`: `ac_006_100_notes_never_count_toward_the_requesters_200` (a ticket with 199 replies and 50 notes: the requester's 200th reply is `201`, the 201st is `409`) |

Repudiation: unchanged; the author comes from the session and every decision keeps its `moderation_decision` row.

**Accepted:** "internal" means hidden from the requester and the public, not confidential. Any signed-in account can choose Agent (Q371) and read notes on tickets it didn't file. Notes are in-character, moderated text; the composer's caption and the Privacy Policy say who reads them.

### Test map (CHG-044)

| AC | Tests |
|---|---|
| AC-006-97 | `tickets/tests/mod.rs`: `ac_006_97_existing_replies_are_not_internal`, `ac_006_97_constraint_rejects_a_public_note` |
| AC-006-98 | `tickets/tests/mod.rs`: `ac_006_98_can_add_note_covers_every_role`, `ac_006_98_reads_notes_covers_every_role` |
| AC-006-99 | `tickets/tests/mod.rs`: `ac_006_99_requester_user_and_signed_out_never_get_a_note`, `ac_006_99_requester_who_becomes_an_agent_still_gets_no_note`, `ac_006_99_agents_moderators_and_admins_read_notes`, `ac_006_99_note_author_reads_own_pending_note`, `ac_006_99_note_names_follow_the_reply_rule`, `ac_006_99_can_add_note_in_the_response`; `moderation/tests/appeals.rs`: `ac_006_99_appeal_route_is_404_for_requester_on_a_note` |
| AC-006-100 | `tickets/tests/mod.rs`: `ac_006_100_note_returns_201_internal`, `ac_006_100_only_agents_who_didnt_file_it_add_notes`, `ac_006_100_note_takes_only_body`, `ac_006_100_replies_route_rejects_an_internal_field`, `ac_006_100_the_51st_note_is_409`, `ac_006_100_notes_never_count_toward_the_requesters_200`, `ac_006_100_note_goes_to_the_classifier` |
| AC-006-101 | `moderation/tests/public.rs`: `ac_006_101_real_backend_publish_leaves_a_note_private`, `ac_006_101_approve_leaves_a_note_private`, `ac_006_101_make_public_on_a_note_is_409_with_no_decision`; `moderation/tests/appeals.rs`: `ac_006_101_overturn_leaves_a_note_private` |
| AC-006-102 | `TicketActivity.test.tsx`: `AC-006-102 a note shows the Internal note badge and dashed border`, `AC-006-102 no Make Public on a note`, `AC-006-102 renders note text as text, not markup` |
| AC-006-103 | `TicketActivity.test.tsx`: `AC-006-103 Send as shows only with canAddNote`, `AC-006-103 Internal note changes label, placeholder, caption and button and keeps the text`, `AC-006-103 a note is sent to notes and announced`, `AC-006-103 a 403 shows the API message`, `AC-006-103 has no axe violations with Internal note chosen, in both themes (desktop true/false)`; `lib/tickets-api.test.ts`: `sendNote posts to notes` |
| AC-006-104 | `e2e/ticket-notes.spec.ts`: `AC-006-104 internal notes reach staff and never the requester` (with axe in both themes) |
| AC-006-20, -23, -24, -26 | the existing `ac_006_20_*` to `ac_006_24_*` tests and AC-006-26 web tests, unchanged; the AC-006-99 and AC-006-100 tests |
| AC-006-46 | `TicketActivity.test.tsx`: `AC-006-102 no Make Public on a note` |
| AC-009-11 | `moderation/tests/public.rs`: `ac_009_11_queue_marks_a_held_note` |
| AC-009-15 | `ModerationPage.test.tsx`: `AC-009-15 a held note's card says Internal note and that approval keeps it internal` |
| AC-009-26, -27, -28, -29, -46 | the AC-006-101 tests; the existing tests for each, unchanged |
| AC-003-41 | `auth/tests/account.rs`: `ac_003_41_export_marks_internal_notes` |
| AC-011-5 | `lib/legal-content.test.ts`: `AC-011-5 the Privacy Policy says who reads internal notes` |

## Queue sort menu (CHG-046)

Decisions: Q475 to Q479. Archived in `changes/archive/CHG-046-queue-sort-menu/`.

### Delta (ADDED: SPEC-006 Tickets)

**The API (Q476)**
- **AC-006-105**: `GET /api/tickets` shall accept `sort`, one of:
  - `newest` (the default, and what no `sort` means): `ORDER BY created_at DESC, number DESC`, as today
  - `oldest`: `ORDER BY created_at ASC, number ASC`
  - `priority`: `ORDER BY priority ASC, created_at DESC, number DESC` (`P1` first, since `priority` is one of `P1` to `P4` by its `CHECK`; newest first within a priority)

  The `ORDER BY` clause shall come from a `match` on a Rust `Sort` enum that returns one of those three string constants; the request's text never reaches the SQL, and `sort` is not a bind parameter. Any other value is `400` with "Sort by newest, oldest or priority, or leave it out."; a repeated `sort` is `400` with "Send each of tab, q, page, mine, visibility and sort at most once.", which also becomes the message for every other repeated parameter. Signed out, `sort` is accepted and applied like any other parameter, and the check order is unchanged.
- **AC-006-106**: `sort` shall only order the list. For every scope and every combination of `tab`, `q`, `mine`, `visibility` and `page`, the tickets listed across all pages, `total` and every tab count shall be the same as without `sort` (the counts query has no `ORDER BY` and ignores it), and each page holds the same number of rows. Each order ends with `number`, which is unique, so the order is total: with no writes between requests, walking the pages lists every ticket exactly once.

**The page (Q477)**
- **AC-006-107**: `/tickets` shall show a "Sort" menu, a native `select` with the visible label "Sort", signed in and signed out, in the filter row after the Show menu (first in the row when the Show menu isn't rendered) and before the filter input on desktop, and on its own line above the filter on mobile, with these options in this order: *(Modified by CHG-054: the menu row above the filter input, AC-006-129.)*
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

### Modified (CHG-046)
- **AC-006-12** (modified): the page of tickets comes in the order `sort` asks for (AC-006-105), newest first by default.
- **AC-006-13** (modified): the list also accepts `sort` (AC-006-105), and the repeated-parameter message names it.
- **AC-006-85** (modified): the repeated-parameter message is AC-006-105's, naming `sort`.
- **AC-006-15** (modified): the page also shows the Sort menu (AC-006-107), signed in and signed out.
- **AC-006-16** (modified): `sort` also lives in the URL, so a link restores the view.

### Design (CHG-046)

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

**Implementation (CHG-046):** `apps/api/src/tickets.rs`: `ListQuery.sort` is a `Sort` enum (`Newest` by default, `Oldest`, `Priority`); `parse_list_query` maps `sort` to it or returns the `400`; `Sort::order_by` returns one of three `&'static str` clauses, interpolated into `fetch_queue`'s rows query in place of the old fixed `ORDER BY`. The counts query is unchanged. On the web, `QUEUE_SORTS` and `QueueSort` in `lib/tickets-api.ts`, and `fetchTicketQueue` sets `sort` only when it isn't `newest`. `TicketQueuePage.tsx`'s `readParams` falls back to `newest` for any unknown value, `queueHref` writes `sort` after `show` (and leaves `newest` out), `setSort` mirrors `setShow` through the same `wanted` ref, and the mobile view key includes `sort`, so a new order starts again from page 1.

### Security (CHG-046)
`trust-boundary: true`. One parameter is added to an existing read; no field, route or storage is added.

| STRIDE | Threat | Mitigation | Test |
|---|---|---|---|
| Tampering | SQL injection through `sort` (it chooses an `ORDER BY`, which can't be a bind parameter) | `parse_list_query` maps `sort` to a `Sort` enum or returns `400`; `Sort::order_by` returns one of three string constants; the request's text never reaches `format!` or the query (AC-006-105) | `tickets/tests/mod.rs`: `ac_006_105_sort_accepts_only_newest_oldest_or_priority_once`, `ac_006_105_order_by_is_a_fixed_clause_per_sort`; `tickets/tests/public.rs`: `ac_006_105_sql_in_sort_is_400_before_any_query` |
| Information disclosure | A sort reveals tickets, or facts about tickets, outside the reader's scope, or held content an Agent can't read (Q229) | The order is applied after the same `WHERE` (scope, `q`, `visibility`, tab), the counts query ignores it, and it orders only by `priority`, `created_at` and `number`, which every listed row already shows (AC-006-106) | `tickets/tests/public.rs`: `ac_006_106_sort_never_changes_rows_total_or_counts` (every `Scope`, every sort, with and without `mine`, `visibility` and `q`) |
| Tampering | The URL's `sort` puts an unexpected value into the request or the page | The page sends `sort` only for a value in `QUEUE_SORTS`; any other value is "Newest first", never sent and never displayed (AC-006-107) | `TicketQueuePage.test.tsx`: `AC-006-107 an unknown sort is Newest first and isn't sent` |
| Denial of service | **Accepted risk.** Repeated `sort=priority` requests on a staff scope make Postgres sort the whole scope before `LIMIT` | Each response is still 20 rows; at the expected few thousand tickets the sort is small; a `(priority, created_at)` index is the upgrade (Q479). The queue read was never rate limited at the edge (Q290 limits `POST`), and this adds no new kind of request | `tickets/tests/public.rs`: `ac_006_105_each_sort_orders_rows_with_number_breaking_ties` (the query and its page size) |

Spoofing, repudiation and elevation of privilege: unchanged. The session check, `401` signed out for `mine=true`, `scope_for`, `Cache-Control: no-store` and `Vary: Cookie` are untouched, and `sort` is checked after the session as every other parameter is.

### Test map (CHG-046)

| AC | Tests |
|---|---|
| AC-006-105 | `tickets/tests/mod.rs`: `ac_006_105_sort_accepts_only_newest_oldest_or_priority_once`, `ac_006_105_order_by_is_a_fixed_clause_per_sort`; `tickets/tests/public.rs`: `ac_006_105_each_sort_orders_rows_with_number_breaking_ties`, `ac_006_105_sql_in_sort_is_400_before_any_query`, `ac_006_105_signed_out_sort_orders_the_public_queue` |
| AC-006-106 | `tickets/tests/public.rs`: `ac_006_106_sort_never_changes_rows_total_or_counts`, `ac_006_106_walking_the_pages_lists_each_ticket_once` |
| AC-006-107 | `TicketQueuePage.test.tsx`: `AC-006-107 the Sort menu has three options in order, signed in and out`, `AC-006-107 each sort sends its parameter`, `AC-006-107 choosing a sort updates the URL, resets the page and keeps focus`, `AC-006-107 choosing a sort is a new history entry, and Show and Sort keep each other`, `AC-006-107 tab links, pagination, the filter and Show keep sort`, `AC-006-107 an unknown sort is Newest first and isn't sent`, `AC-006-107 Load more appends pages in the chosen order`, `AC-006-107 has no axe violations with the menu shown` (both themes, desktop true and false); `lib/tickets-api.test.ts`: `AC-006-107 fetchTicketQueue sends sort only when it isn't newest` |
| AC-006-108 | `e2e/ticket-queue.spec.ts`: `AC-006-108 sort the queue by priority and oldest first`, `AC-006-108 /tickets with the Sort menu has no WCAG 2.2 AA axe violations in the light theme` and `… in the dark theme` (both viewports) |
| AC-006-12 | the existing `ac_006_12_*` tests, unchanged (no `sort` is newest first); `ac_006_105_each_sort_orders_rows_with_number_breaking_ties` |
| AC-006-13, AC-006-85 | the existing `ac_006_13_list_query_defaults_and_validation` and `ac_006_85_visibility_accepts_only_public_or_private_once`, updated to the new repeated-parameter message |
| AC-006-15, AC-006-16 | the existing `AC-006-15 *` and `AC-006-16 *` tests in `TicketQueuePage.test.tsx`, unchanged; the AC-006-107 tests |


## State stepper (CHG-048)

Decisions: Q486 to Q490. Archived in `changes/archive/CHG-048-ticket-state-stepper/`.

### Delta (ADDED: SPEC-006 Tickets)

**What the stepper shows (Q487)**
- **AC-006-109**: Ticket Detail shall show the ticket's progress as five steps, in this order, from the reported `state` (AC-006-34) alone:

  | Step | Label | Current when `state` is |
  |---|---|---|
  | 1 | "New" | `new` |
  | 2 | "Triaged" | `triaged` |
  | 3 | "In Progress", or "Reopened Anyway" while `state` is `reopened` | `in_progress`, `reopened` |
  | 4 | the current state's label while `state` is one of the waiting states, otherwise "Awaiting Human Feelings" | `waiting_on_human`, `pending_budget`, `root_cause_unknown`, `scheduled` |
  | 5 | the current state's label while `state` is `resolved` or `resolved_disputed`, otherwise "Resolved" | `resolved`, `resolved_disputed` |

  - Steps before the current step are completed; steps after it are not started. When step 5 is current, steps 1 to 4 are completed and step 5 is current.
  - Labels come from the style guide's state labels (Q115) through `stateLabel`: "Pending Budget Cycle", "Root Cause: Unknown", "Scheduled · Very Risky", "Resolved (Allegedly)".
  - For `rejected`, or any state not in the table, the stepper isn't rendered at all: no placeholder, no empty steps, and the raw state string is never shown in it. The state badge (AC-006-9) is unchanged and still shows the state.
  - Steps carry no times. The stepper never shows when a step will be reached and never reads `events` or `sla`; Activity keeps each "State changed" entry with its time (AC-006-35).
  - It's shown to every reader of the ticket, signed in and signed out, and on a ticket whose text was deleted (AC-009-38), since the state badge already is.

**How it looks (Q488)**
- **AC-006-110**: The stepper shall be an ordered list (`ol`) with the accessible name "Ticket progress", after the badges and the moderation note or caption (AC-009-18), and before the SLA meter and the description:
  - each step is an `li` with a marker and the label. Completed: a filled `primary` circle with a check (Lucide `Check`, `aria-hidden`). Current: a `primary` ring with a filled `primary` dot. Not started: a hollow circle with a `muted-foreground` border. Markers are 24 px and decorative (`aria-hidden`); the three shapes differ, so color is never the only signal (design-spec §8).
  - the current step's `li` has `aria-current="step"` and its label is `text-label text-foreground`; completed labels are `text-small text-foreground`; not-started labels are `text-small text-muted-foreground`
  - each label is followed by visually hidden text, ", completed", ", current" or ", not started", so a screen reader hears each step's status in order
  - from 1024 px, the steps sit in one row across the content width with a 2 px connector between markers (`primary` up to the current step, `border` after it) and the labels under the markers, wrapping inside each step; below 1024 px, the steps stack vertically with the connector as a vertical rule and each label beside its marker
  - tokens only, no animation (design-spec §9), and no element in it is focusable: it's status, not a control

**The suite (Q489)**
- **AC-006-111** (E2E): The Playwright suite (`e2e/ticket-events.spec.ts`), at both viewports, shall:
  - sign in as `user`, file a ticket, and on its detail page see the "Ticket progress" list with five steps in order, "New" as the current step (`aria-current="step"`) and "Resolved" not started
  - sign out, open the demo ticket "Human has been on mute for the whole stand-up" (seeded 180 minutes old, past AC-006-31's step 6 at any pause length), and see "Awaiting Human Feelings" as the current step, steps 1 to 3 completed and "Resolved" not started, with the state badge saying the same state
  - run axe on both pages, in both themes

### Modified (CHG-048)
- **AC-006-9** (modified): the page also shows the state stepper (AC-006-109, AC-006-110) after the badges and the moderation note or caption.
- **AC-006-36** (modified): below 1280px the SLA meter comes after the state stepper, which ends the ticket header, and before the description. From 1280px it's unchanged.

### Design (CHG-048)

```mermaid
flowchart LR
  api["GET /api/tickets/:number (unchanged)"] --> state["ticket.state (AC-006-34)"]
  state --> steps["stateSteps(state)"]
  steps -- "null: rejected or unknown" --> none["no stepper; badge unchanged"]
  steps -- "five steps, one current" --> ol["StateStepper: ol 'Ticket progress'"]
  ol --> page["TicketPage: after the moderation note, before the SLA meter"]
```

- **The canonical path, not the ticket's history.** The design spec draws the canonical path, and that's what a reader needs: where the ticket is and what's left. A history (every state the ticket passed through, with times) is what Activity already shows, oldest first (Q206). Keeping the stepper to the path means it depends on `state` alone, so it can't disagree with the badge, the queue or Home (AC-006-34 makes them agree).
- **One waiting step, labeled by the state.** The design spec has "(waiting state)" as step 4, and the style guide has four waiting states. The step takes the current state's label when the ticket is waiting and "Awaiting Human Feelings" otherwise, since that's the one waiting state the script reaches (AC-006-31). `scheduled` is a Change-only state in the style guide, and it's a wait before work resumes, so it maps to step 4 too.
- **Off-path states get no stepper.** `rejected` ends the ticket off the path, and an unknown state would mean a newer server; drawing either onto the five steps would say something false. Nothing writes those states yet (AC-006-34), so the rule exists for when staff state actions arrive, and the badge still shows the state.
- **No times on steps.** CHG-017's events would give each step a time, but only for scripted states; a stored state from a later change would have none, and the stepper would then show times for some steps and not others. Activity has them all.
- **A list, not a progress bar.** Five named steps with a current one is an ordered list with `aria-current="step"`, the pattern WAI's own examples use for steps; `role="progressbar"` would give a number, not the names. The SLA meter next to it already is a progress bar, so a second one would confuse.
- **1024 px for the row.** It's the Ticket Card breakpoint (design-spec §3): below 1024 px the page is too narrow for five labels like "Awaiting Human Feelings" in one row at 360 px. The stepper sits above the SLA meter and description grid, so it spans the whole content width, which from 1024 px is at least about 950 px (1024 px less the gutters; at 1280 px, the 1112 px maximum beside the sidebar), so each of the five steps gets about 190 px.
- **Not on the queue or Home.** Rows already show the state badge, and five markers per row would crowd 20 rows and every Ticket Card.

**Implementation (CHG-048):** `apps/web/src/lib/tickets-api.ts`: `stateSteps(state)` looks the state up in `STEP_OF_STATE` (own keys only, so `__proto__` or `toString` is off the path too) and returns five `{ label, status }` steps, labels from `STATE_LABELS` (the current state's on its step, the canonical default elsewhere), or `null`. `apps/web/src/pages/ticket/StateStepper.tsx` renders the `ol` ("Ticket progress"), each `li` with a `data-status`, a decorative marker (`Check` in a filled circle, a ring with a dot, or a hollow circle) and a connector after every step but the last (`w-0.5` vertical below `lg`, `lg:h-0.5` horizontal from it), and returns nothing when `stateSteps` is `null`. `apps/web/src/pages/TicketPage.tsx` renders it right after `ModerationNote`, before the SLA meter and description grid.

### Security (CHG-048)
`trust-boundary: true` for SPEC-006, but this change doesn't sit on it: no route, parameter, field or storage is added, and the API isn't touched.

| STRIDE | Threat | Mitigation | Test |
|---|---|---|---|
| Information disclosure | The stepper tells a reader more than the ticket already does: a future step's time, the script's schedule, or a state from outside the reader's view | It reads only `state`, which the same reader already gets and sees in the badge; the five steps and their labels are the same fixed path for every ticket; it never reads `events` or `sla` and shows no times (AC-006-109) | `lib/tickets-api.test.ts`: `AC-006-109 stateSteps depends on the state alone`; `StateStepper.test.tsx`: `AC-006-109 shows no times` |
| Tampering | An unexpected `state` string (a newer server, or a bad response) is drawn as a step or rendered as markup | `stateSteps` looks the state up in a fixed table and returns `null` for anything else, so the stepper isn't rendered; labels are React text from the fixed table, never the raw string (AC-006-109) | `lib/tickets-api.test.ts`: `AC-006-109 rejected and unknown states have no steps`; `StateStepper.test.tsx`: `AC-006-109 an unknown state renders nothing` |

Spoofing, repudiation, denial of service and elevation of privilege: unchanged. The read check (AC-006-6), the `404` for unreadable tickets, `Cache-Control: no-store` and `Vary: Cookie` are untouched, and the page makes no new request.

### Test map (CHG-048)

| AC | Tests |
|---|---|
| AC-006-109 | `lib/tickets-api.test.ts`: `AC-006-109 each state maps to its current step`, `AC-006-109 waiting and resolved steps take the state's label`, `AC-006-109 rejected and unknown states have no steps`, `AC-006-109 stateSteps depends on the state alone`; `StateStepper.test.tsx`: `AC-006-109 renders five steps with completed, current and not started`, `AC-006-109 an unknown state renders nothing`, `AC-006-109 shows no times`; `NewTicketPage.test.tsx`: `AC-006-109 the stepper shows signed out`, `AC-006-109 the stepper shows on a ticket with deleted text`, `AC-006-109 a rejected state shows the badge and no stepper` |
| AC-006-110 | `StateStepper.test.tsx`: `AC-006-110 is an ordered list named Ticket progress`, `AC-006-110 the current step has aria-current and each step its hidden status`, `AC-006-110 markers differ by shape and are hidden from assistive tech`, `AC-006-110 is a row from 1024px and a stack below`, `AC-006-110 nothing in it is focusable`, `AC-006-110 has no axe violations` (both themes); `NewTicketPage.test.tsx`: `AC-006-110 the stepper sits after the moderation note and before the SLA meter`, `AC-006-110 has no axe violations on Ticket Detail with the stepper, in both themes`; layout at both real widths is covered by AC-006-111's axe runs in the `mobile` (390 px) and `desktop` (1440 px) projects |
| AC-006-111 | `e2e/ticket-events.spec.ts`: `AC-006-111 a new ticket is at New and a demo ticket awaits human feelings`, with axe in both themes at both viewports |
| AC-006-9 | the existing `AC-006-9` tests in `NewTicketPage.test.tsx`, unchanged; the AC-006-110 placement test |
| AC-006-36 | the existing `TicketActivity.test.tsx` test that the SLA meter comes before the description and Details, unchanged; the AC-006-110 placement test |

## State actions (CHG-050)

Change: `changes/archive/CHG-050-staff-state-actions/`. Decisions Q498 to Q506.

**Who may change a state (Q499)**
- **AC-006-112**: `auth.rs` shall gain `CurrentUser::can_change_state(ticket_author_subject)`: true when the caller holds `employee` and isn't the ticket's author (`is_author`), the same rule as `can_add_note` (AC-006-98). A caller changes a ticket's state in one of two capacities:
  - **Agent**: passes `can_change_state`. Moderators and Admins act as Agents only if they also hold `employee` (Q89, Q204). An account whose Agent was turned off (AC-003-56) has no `employee` from its account type, so it isn't one.
  - **Requester**: the ticket's author (`is_author`) while they pass `can_file_tickets` (as `can_reply_to`'s author part, AC-006-20). An Agent who filed the ticket acts on it only as its requester (Q464).

  Everyone else, signed in or not, changes nothing.

**Which changes are allowed (Q500)**
- **AC-006-113** (modified by CHG-052, see AC-006-122): A pure function `state_targets(current, ticket_type, capacity)` in `apps/api/src/tickets/state.rs` shall give the states a caller may move a ticket to, in this order, from its reported state (AC-006-34). "Open" is `new`, `triaged`, `in_progress`, `waiting_on_human`, `pending_budget`, `root_cause_unknown`, `scheduled` and `reopened`; "closed" is `resolved`, `resolved_disputed` and `rejected` (CHG-052).

  | Capacity | From an open state | From a closed state |
  |---|---|---|
  | Agent | `triaged`, `in_progress`, `waiting_on_human`, `pending_budget`, `root_cause_unknown`, `scheduled` (only on a Change, `type` `change`), `resolved`, `resolved_disputed`, each except the current state, then `rejected` (AC-006-122) | `reopened` |
  | Requester | `resolved` | `reopened` |

  - No one moves a ticket to `new`, and only an Agent moves one to `rejected`; `reopened` is reached only from a closed state.
  - From any state not named here, the list is empty for everyone.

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

### Security

`trust-boundary: true`: a new write route with an authorization rule, a stored actor, and two roles that can act.

| STRIDE | Threat | Mitigation | Test |
|---|---|---|---|
| Spoofing | A cross-site page makes a signed-in Agent's browser change a state | Same-origin `Origin` first (step 1, ADR-0002), before the session is read | `tickets/tests/state.rs`: `ac_006_115_cross_origin_is_403_before_anything_else` |
| Tampering | A requester sets an Agent-only state, anyone sets `new`, a requester sets `rejected` (CHG-052), anyone sets an unknown string, or a Change-only state lands on an Incident | `to` is checked against the 11 states (step 7) and then against `state_targets` for the capacity and type under the row lock (step 12); `ticket_state_check` and the change table's `CHECK`s are the backstop | `tickets/state.rs`: `ac_006_122_targets_for_every_state_type_and_capacity`; `tickets/tests/state.rs`: `ac_006_115_requester_cant_set_an_agent_state`, `ac_006_115_new_and_unknown_are_refused`, `ac_006_122_requester_cant_set_rejected`, `ac_006_116_constraints_reject_unknown_states` |
| Tampering | Two people change one ticket at once and one silently overwrites the other | `from` must equal the reported state, read under `SELECT … FOR UPDATE` (step 11) | `tickets/tests/state.rs`: `ac_006_115_stale_from_is_409`, `ac_006_115_concurrent_changes_one_wins`, `ac_006_116_change_times_follow_commit_order` |
| Tampering | An Agent resets the demo tickets everyone sees | Demo and generated tickets get `409` and no targets (step 9, AC-006-114) | `tickets/tests/state.rs`: `ac_006_115_demo_and_generated_tickets_are_409`, `ac_006_114_demo_tickets_offer_no_targets` |
| Repudiation | An Agent denies resolving a ticket | Each change stores the actor's subject, name, capacity and time; no route edits or deletes one; Moderators and Admins see the name; the log carries the change's `id` | `tickets/tests/state.rs`: `ac_006_116_change_records_actor_and_time`, `ac_006_114_moderators_and_admins_see_actor_names` |
| Information disclosure | The route reveals a held ticket, or a reader learns an Agent's name or subject | The read check returns `GET`'s `404` before the capacity check (step 3); `actorName` follows `shows_author_name`; no subject is serialized; changes never reach the queue or Home | `tickets/tests/state.rs`: `ac_006_115_unreadable_ticket_is_404_like_get`, `ac_006_114_public_and_requester_get_no_actor_name`, `ac_006_114_no_subject_in_any_response` |
| Denial of service | A self-serve Agent flips thousands of states, or floods one ticket's Activity | 30 changes per account per hour under the account lock (step 14), 100 per ticket for each role, Agents and the requester (step 13, so Agents can't freeze a ticket closed and a ticket holds at most 200 changes), a 1 KiB body (step 5), the edge limit (Q290), and an Admin can turn Agent off (CHG-047) | `tickets/tests/state.rs`: `ac_006_115_thirty_per_hour_then_429`, `ac_006_115_parallel_requests_cant_pass_the_hourly_limit`, `ac_006_115_hundred_per_ticket_then_409`, `ac_006_115_requester_can_reopen_a_ticket_agents_filled`, `ac_006_115_requester_has_own_hundred_then_409`, `ac_006_115_body_over_1_kib_is_413` |
| Elevation of privilege | A User, a Moderator or Admin without `employee`, an Agent on their own ticket, or an Agent turned off mid-request changes a state; a request racing its account's erasure writes the erased subject | `can_change_state` and the requester rule (AC-006-112); under the account lock the session and `agent_revocation` are read again (step 8) | `auth/tests/mod.rs`: `ac_006_112_can_change_state_by_role`; `tickets/tests/state.rs`: `ac_006_115_user_moderator_and_admin_are_403`, `ac_006_115_agent_on_own_ticket_acts_as_requester`, `ac_006_115_agent_turned_off_meanwhile_is_403`, `ac_006_115_erased_meanwhile_writes_nothing` |

**Accepted:** a self-serve Agent can still resolve up to 30 real tickets an hour before an Admin turns Agent off; each is one "Reopen" away for the requester, and every change names its actor to Moderators and Admins. Changes made before an Admin turns Agent off stay as made.

### Modified

- **AC-006-9**: the page also shows the "State actions" group (AC-006-120) after the badges and the moderation note or caption, and before the stepper.
- **AC-006-13**: unchanged in rule; the Resolved tab now holds tickets a person resolved (AC-006-115).
- **AC-006-33**: `events` stops at the cutoff, and `sla` gains `stopped` and counts only open time (AC-006-117).
- **AC-006-34**: `POST /api/tickets/:number/state` writes the state (AC-006-115); the rule is unchanged.
- **AC-006-35**: Activity also holds state change entries (AC-006-118).
- **AC-006-36** and **AC-006-37**: the meter's stopped state (AC-006-119).

### Tests

| AC | Tests |
|---|---|
| AC-006-112 | `auth/tests/mod.rs`: `ac_006_112_can_change_state_by_role`; `tickets/tests/state.rs`: `ac_006_115_agent_on_own_ticket_acts_as_requester` |
| AC-006-113 | `tickets/state.rs`: `ac_006_113_never_new`, `ac_006_113_scheduled_only_on_a_change`, and AC-006-122's unit tests (CHG-052) |
| AC-006-114 | `tickets/tests/state.rs`: `ac_006_114_*` (7 tests) |
| AC-006-115 | `tickets/tests/state.rs`: `ac_006_115_*` (21 tests) |
| AC-006-116 | `tickets/tests/state.rs`: `ac_006_116_*` (5 tests) |
| AC-006-117 | `tickets/script.rs`: `ac_006_117_*` (5 tests); `tickets/tests/state.rs`: `ac_006_117_detail_after_a_change` |
| AC-006-118 | `TicketActivity.test.tsx`: `AC-006-118 *` (5 tests) |
| AC-006-119 | `SlaMeter.test.tsx`: `AC-006-119 *` (3 tests), and AC-006-125's (CHG-052) |
| AC-006-120 | `StateActions.test.tsx`: `AC-006-120 *` (9 tests, incl. `changeState`); `NewTicketPage.test.tsx`: `AC-006-120 the actions sit after the moderation note and before the stepper` |
| AC-006-121 | `e2e/ticket-state.spec.ts`: `AC-006-121 an Agent works a ticket and the requester reopens it`, `AC-006-121 demo tickets offer no state actions` |

## Won't Do (CHG-052)

Change: `changes/archive/CHG-052-wont-do/`. Decisions Q516 to Q520.

**Who may close a ticket as "Won't Do" (Q517)**
- **AC-006-122**: `state_targets` (AC-006-113) shall give an Agent `rejected` from every open state, as the last target after `resolved_disputed`, on every ticket type. A requester never gets `rejected`. `rejected` is a closed state, with `resolved` and `resolved_disputed`: from it, an Agent and the requester each get exactly `reopened`, as from the other two.

  | Capacity | From an open state | From a closed state (`resolved`, `resolved_disputed`, `rejected`) |
  |---|---|---|
  | Agent | as AC-006-113, then `rejected` | `reopened` |
  | Requester | `resolved` | `reopened` |

  - No one moves a ticket to `new`, and `reopened` is still reached only from a closed state.
  - Only from a state not named here (an unknown string) is the list empty.
  - `POST /api/tickets/:number/state` is unchanged (AC-006-115): a requester's `to: "rejected"` fails step 12 with `409` "That state change isn't allowed.", and an Agent's from a closed state does too.

**The SLA (Q518)**
- **AC-006-123**: `script::is_closed` shall be true for `rejected`, so AC-006-117's rules treat it as `resolved`: a change into `rejected` starts a closed span that ends at the next change out of it (or now), elapsed time is frozen while the ticket is `rejected` and resumes from that value once it's reopened, and `sla.stopped` is `true` while the reported state is `rejected`, with `pausedNote` `null`.

**The label (Q518)**
- **AC-006-124**: `stateLabel("rejected")` shall be "Won't Do · Lovingly" on every ticket type, so the state badge (AC-006-9), queue rows and cards, the search palette, the "New state" select option, the "State changed to <label>." announcement and Activity's "State changed: <from> → <to>." entries all show it. "Denied · Obviously" isn't used. The stepper is unchanged: AC-006-109 still draws no stepper for `rejected`, and the badge carries the state.

**The SLA meter (Q518)**
- **AC-006-125**: `SlaMeter` shall take the ticket's reported `state`. While `sla.stopped` is `true` and `state` is `rejected`, its caption ends "SLA stopped: ticket closed." in place of "SLA stopped: ticket resolved.", for example "41% elapsed · SLA stopped: ticket closed."; everything else in AC-006-119 (no ticking, the frozen time, the `muted-foreground` tone, no announcement) is unchanged. For `resolved` and `resolved_disputed` the caption is unchanged.

**The suite (Q519)**
- **AC-006-126** (E2E): The Playwright suite (`e2e/ticket-state.spec.ts`), at both viewports, shall:
  - sign in as `user` and file a ticket, then sign in as `employee`, open it once it's published, choose "Won't Do · Lovingly" (the select's last option) and press "Change State", and see the badge say "Won't Do · Lovingly", no "Ticket progress" list, an Activity entry "State changed: New → Won't Do · Lovingly." with "Agent", the SLA caption end "SLA stopped: ticket closed.", the ticket on `/tickets?tab=resolved`, and a "Reopen" button
  - sign in as `user` again, see no option or button for "Won't Do · Lovingly" on an open ticket of their own, press "Reopen" on this one, and see "Reopened Anyway" on the badge and as the stepper's current step
  - run axe on Ticket Detail while the ticket is `rejected`, with the "Reopen" button and the stopped meter, in both themes

### Design

- **Agents only.** "Won't Do" is the help desk declining the work; a requester who no longer needs it already has "Mark Resolved". Agents get it from every open state and on every type.
- **A closed state, reopenable.** `rejected` is already in the Resolved tab and off the open counts (AC-006-13), so treating it as closed for the SLA and the targets keeps the queue, the meter and the actions agreeing. The requester can "Reopen" a declined ticket.
- **One label, "Won't Do · Lovingly".** `stateLabel` takes only the state, so one label keeps every caller (badge, Activity, queue, palette, notifications) unchanged.
- **No stepper for it.** AC-006-109 still draws none; the badge, Activity and the stopped meter say it.
- **"SLA stopped: ticket closed."** The meter's resolved caption would be untrue for a declined ticket. `TicketPage.tsx` passes `state` to `SlaMeter`.
- **No note, as Q501.** A reply or an internal note says why.

### Security

`trust-boundary: true`: it widens what one role may write through an existing authorization table.

| STRIDE | Threat | Mitigation | Test |
|---|---|---|---|
| Spoofing | A cross-site page makes a signed-in Agent's browser close tickets as "Won't Do" | Unchanged: same-origin `Origin` first (AC-006-115 step 1) | `tickets/tests/state.rs`: `ac_006_115_cross_origin_is_403_before_anything_else` |
| Tampering | A requester declines their own ticket, an Agent sets `rejected` on a closed ticket, or anyone sets `new` | `state_targets` gives `rejected` only to an Agent and only from an open state; step 12 checks `to` against it under the row lock | `tickets/state.rs`: `ac_006_122_only_agents_get_rejected_and_only_from_open`, `ac_006_122_targets_for_every_state_type_and_capacity`; `tickets/tests/state.rs`: `ac_006_122_requester_cant_set_rejected`, `ac_006_122_rejected_from_closed_is_409` |
| Repudiation | An Agent denies declining a ticket | Unchanged: the change row stores actor, capacity and time | `tickets/tests/state.rs`: `ac_006_122_agent_sets_rejected_and_the_row_records_it` |
| Information disclosure | The new label or caption reveals anything beyond the state | None new: the label replaces a raw state string the reader already gets | `lib/tickets-api.test.ts`: `AC-006-124 rejected has its label` |
| Denial of service | A self-serve Agent declines many real tickets to bury them | Unchanged limits (AC-006-115); each is one "Reopen" away for the requester; the Admin lever (CHG-047) | `tickets/tests/state.rs`: `ac_006_122_requester_reopens_a_rejected_ticket`, `ac_006_115_thirty_per_hour_then_429` |
| Elevation of privilege | A User, a Moderator or Admin without `employee`, or an Agent on their own ticket declines it | Unchanged: `capacity` (AC-006-112); an Agent on their own ticket is its requester | `tickets/tests/state.rs`: `ac_006_122_agent_on_own_ticket_cant_set_rejected`, `ac_006_115_user_moderator_and_admin_are_403` |

**Accepted:** as for CHG-050, a self-serve Agent can close up to 30 real tickets an hour, now as "Won't Do" as well as "Resolved", before an Admin turns Agent off. The requester can reopen each, and the actor is named to Moderators and Admins.

### Modified

- **AC-006-113**: an Agent's open targets end with `rejected`; "closed" includes `rejected`; only an unknown state has no targets (AC-006-122).
- **AC-006-115**: unchanged in rule; its test is now `ac_006_115_new_and_unknown_are_refused`, without `rejected`.
- **AC-006-117**: closed spans and `sla.stopped` also cover `rejected` (AC-006-123).
- **AC-006-119**: the stopped caption depends on the state (AC-006-125).
- **AC-006-120**: unchanged in rule; the Agent's select gains "Won't Do · Lovingly" last, and a `rejected` ticket gets "Reopen".
- **AC-006-121**: unchanged; AC-006-126 adds its own test to the same spec file.
- **AC-006-109**: unchanged; its page test now expects the badge to read "Won't Do · Lovingly".

### Tests

| AC | Tests |
|---|---|
| AC-006-122 | `tickets/state.rs`: `ac_006_122_only_agents_get_rejected_and_only_from_open`, `ac_006_122_targets_for_every_state_type_and_capacity`, `ac_006_122_rejected_is_closed`; `tickets/tests/state.rs`: `ac_006_122_agent_sets_rejected_and_the_row_records_it`, `ac_006_122_requester_cant_set_rejected`, `ac_006_122_agent_on_own_ticket_cant_set_rejected`, `ac_006_122_rejected_from_closed_is_409`, `ac_006_122_requester_reopens_a_rejected_ticket`, `ac_006_122_get_offers_reopen_on_a_rejected_ticket`, `ac_006_122_rejected_is_on_the_resolved_tab` |
| AC-006-123 | `tickets/script.rs`: `ac_006_123_rejected_is_a_closed_span`, `ac_006_123_stopped_while_rejected`, `ac_006_123_reopened_after_rejected_resumes` |
| AC-006-124 | `lib/tickets-api.test.ts`: `AC-006-124 rejected has its label`, `AC-006-124 stateSteps still has no stepper for rejected`; `StateActions.test.tsx`: `AC-006-124 an Agent's select ends with Won't Do`, `AC-006-124 a rejected ticket gets Reopen`; `TicketActivity.test.tsx`: `AC-006-124 a change to rejected shows its label` |
| AC-006-125 | `SlaMeter.test.tsx`: `AC-006-125 a stopped rejected meter says ticket closed`, `AC-006-125 a stopped resolved meter still says ticket resolved`, `AC-006-125 has no axe violations` |
| AC-006-126 | `e2e/ticket-state.spec.ts`: `AC-006-126 an Agent closes a ticket as Won't Do and the requester reopens it` |

## Queue type and priority filters (CHG-054)

Two native `select` menus, Type and Priority, filter the Ticket Queue, signed in and out. `GET /api/tickets` gains `type` and `priority`, each an exact match on a column every row already shows, ANDed after the scope like `visibility`. No migration, route, field or index.

### Delta (ADDED: SPEC-006 Tickets)

**API (Q527)**
- **AC-006-127**: `GET /api/tickets` shall accept:
  - `type`: one of `incident`, `request`, `problem` or `change` (the `ticket.type` `CHECK`'s values, matched exactly and case-sensitively). Any other value is `400` with "Set type to incident, request, problem or change, or leave it out."
  - `priority`: one of `P1`, `P2`, `P3` or `P4` (the `ticket.priority` `CHECK`'s values, matched exactly, so `p1` is refused). Any other value is `400` with "Set priority to P1, P2, P3 or P4, or leave it out."

  Each parsed value shall be a `&'static str` taken from the API's own table (`TYPES` for `type`, a four-entry constant for `priority`), never the request's text, and is sent to Postgres only as a bind parameter cast to `text` at every use. Neither is ever formatted into the SQL. A repeated `type` or `priority` is `400` with "Send each of tab, q, page, mine, visibility, sort, type and priority at most once.", which also becomes the message for every other repeated parameter. Signed out, both are accepted and applied like any other parameter, and the check order is unchanged (`mine` signed out is still `401` first, AC-006-86).
- **AC-006-128**: `type` and `priority` shall only narrow. Each is ANDed into the same SQL `WHERE` as the scope, `q` and `visibility` (`list_where`), so it limits the rows, `total` and every tab count. For every scope and every combination of `tab`, `q`, `mine`, `visibility`, `sort` and `page`:
  - the tickets listed with `type=X` are exactly the ones listed without `type` whose `type` is `X`, and the four types' lists together are the list without `type`
  - the same holds for `priority` and its four values, and for both together
  - no response holds a ticket, a count or a page that the same request without `type` and `priority` couldn't show

  The filters read the stored `type` and `priority`, which a ticket never changes (unlike `state`, which the script can show differently from the stored column, AC-006-34). No field is added to any item. No index is added: each filter is an equality on a column of rows the scope already selects.

**Page (Q528)**
- **AC-006-129**: `/tickets` shall show two more native `select` menus, signed in and signed out: *(Modified by CHG-077: the menu row ends with AC-006-144's "Clear filters" after Sort while a filter is applied.)*
  - "Type": "All types" (no `type` in the URL; sends no `type`), then "Incident", "Service Request", "Problem" and "Change" (the names and order of `TICKET_TYPES`; `type=incident` and so on; sends the same `type`)
  - "Priority": "All priorities" (no `priority` in the URL; sends no `priority`), then "P1 · Critical", "P2 · High", "P3 · Moderate" and "P4 · Low" (`PRIORITY_LABELS`; `priority=P1` and so on; sends the same `priority`)

  The menus shall sit in one row, in this order: Show (signed in only, AC-006-89), Type, Priority, Sort (AC-006-107). The row wraps when it doesn't fit. The filter input and its "Filter" button go on their own line below it, full width, at every width. At 390 px each menu is on its own line, and the page has no horizontal scroll at 390 px or at 1024 px. Choosing an option shall update the URL at once (keeping `tab`, `q`, `show` and `sort`, resetting `page` to 1, as a new history entry) and load the list, with focus staying on the menu. Tab links, pagination, "Load more", the filter, Show and Sort keep `type` and `priority`, and a change to either keeps the others. Any other `type` or `priority` value in the URL is treated as "All types" or "All priorities", never sent and never displayed. On mobile, "Load more" appends the next page with the same filters, and opening `?page=N` loads pages 1 to N with them.
- **AC-006-130**: When the list is empty and `type` or `priority` is set:
  - signed in, with no `q`: the empty state's line shall be "No tickets in this tab match these filters." It takes the place of AC-006-91's line, with or without a `show`. With `q`, "Nothing in this tab matches “<q>”." still wins.
  - signed out: AC-006-44's panel keeps its mascot and "Submit a Ticket" button, but its heading shall be "No matching public tickets." and its line "No public tickets in this tab match these filters." Without `type` or `priority`, AC-006-44's text is unchanged, filtered by `q` or not (AC-006-47).

**Suite (Q529)**
- **AC-006-131** (E2E): The Playwright suite (`e2e/ticket-queue.spec.ts`), at both viewports, shall:
  - signed out, on `/tickets?tab=all`, see "Type" showing "All types" and "Priority" showing "All priorities"; choose "Change": the URL has `type=change`, the queue request carries `type=change`, and every row or card's type is "Change"
  - choose "P1 · Critical": the URL has `type=change` and `priority=P1`, the request carries both, and every priority chip reads `P1`; filter by "coffee machine" and see the demo ticket "Emergency change: restore the floor 3 coffee machine" (a P1 Change) listed; reload and see the same menu values and rows
  - as `user`, open `/tickets?tab=all&show=public&type=change&priority=P1&sort=oldest`, see all four menus keep their values, choose "My tickets", and see `type=change`, `priority=P1` and `sort=oldest` kept in the URL
  - open `/tickets?type=bogus&priority=p1` and see "All types" and "All priorities", with neither parameter in the queue request
  - at 390 px, see no horizontal scroll with every menu shown, signed in
  - run axe on signed-out and signed-in `/tickets?tab=all&type=change&priority=P1` (every menu shown) in both themes

### Modified (CHG-054)

- **AC-006-13** (modified): the list also accepts `type` and `priority` (AC-006-127), and the repeated-parameter message names them.
- **AC-006-85** (modified): the repeated-parameter message is AC-006-127's, naming `type` and `priority`.
- **AC-006-105** (modified): the repeated-parameter message is AC-006-127's. The sort rules are unchanged.
- **AC-006-15** (modified): the page also shows the Type and Priority menus (AC-006-129), signed in and signed out.
- **AC-006-16** (modified): `type` and `priority` also live in the URL, so a link restores the view.
- **AC-006-17** (modified): the empty states also have AC-006-130's lines.
- **AC-006-89** (modified): the Show menu is first in the menu row above the filter input (AC-006-129), not in the same row as the filter input; tab links, pagination, "Load more" and the filter also keep `type` and `priority`. Its options and behavior are unchanged.
- **AC-006-91** (modified): with `type` or `priority` set, AC-006-130's line takes its place.
- **AC-006-107** (modified): the Sort menu comes after the Priority menu, last in the menu row (AC-006-129), not "after the Show menu (first in the row when the Show menu isn't rendered) and before the filter input". Its options and behavior are unchanged, and it also keeps `type` and `priority`.

### Design (CHG-054)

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

### Security (CHG-054)

`trust-boundary: true`. Two parameters are added to an existing read; no field, route or storage is added.

| STRIDE | Threat | Mitigation | Test |
|---|---|---|---|
| Tampering | SQL injection through `type` or `priority` | `parse_list_query` maps each to the API's own `&'static str` or returns `400`; the value is bound and cast to `text` at every use, never formatted into the SQL (AC-006-127) | `tickets/tests/mod.rs`: `ac_006_127_type_and_priority_accept_only_known_values_once`, `ac_006_127_every_use_of_the_type_and_priority_binds_is_cast_to_text`; `tickets/tests/public.rs`: `ac_006_127_sql_in_type_or_priority_is_400_before_any_query` |
| Information disclosure | A filter reveals tickets, counts or facts outside the reader's scope, or held content an Agent can't read (Q229), for example by counting another account's P1 tickets | The filters are ANDed after the scope in the same `WHERE`, so they only narrow it; they match columns every listed row already shows; the counts come from the same `WHERE` (AC-006-128) | `tickets/tests/public.rs`: `ac_006_128_type_and_priority_only_narrow_every_scope` (every `Scope`, every value, with and without `mine`, `visibility` and `q`), `ac_006_128_a_user_never_counts_another_accounts_private_tickets` |
| Tampering | The URL's `type` or `priority` puts an unexpected value into the request or the page | The page sends each only for a value in `QUEUE_TYPES` or `QUEUE_PRIORITIES`; any other value is "All", never sent and never displayed (AC-006-129) | `TicketQueuePage.test.tsx`: `AC-006-129 unknown type and priority are All and aren't sent` |
| Denial of service | **Accepted risk.** A filter that matches few rows makes Postgres read more of the creation-time index to fill a page | Each response is still at most 20 rows, and the worst case is reading the scope's rows, which the counts query already does on every request; the queue read was never rate limited at the edge (Q290 limits `POST`), and this adds no new kind of request. An index is the upgrade (Q530) | `tickets/tests/public.rs`: `ac_006_128_filters_limit_rows_total_and_counts` (the query and its page size) |

Spoofing, repudiation and elevation of privilege: unchanged. The session check, `401` signed out for `mine=true`, `scope_for`, `Cache-Control: no-store` and `Vary: Cookie` are untouched, and `type` and `priority` are checked after the session as every other parameter is.

### Test map (CHG-054)

| AC | Tests |
|---|---|
| AC-006-127 | `tickets/tests/mod.rs`: `ac_006_127_type_and_priority_accept_only_known_values_once`, `ac_006_127_every_use_of_the_type_and_priority_binds_is_cast_to_text`; `tickets/tests/public.rs`: `ac_006_127_sql_in_type_or_priority_is_400_before_any_query`, `ac_006_127_signed_out_filters_the_public_queue`, `ac_006_127_signed_out_mine_is_still_401_first` |
| AC-006-128 | `tickets/tests/public.rs`: `ac_006_128_type_and_priority_only_narrow_every_scope`, `ac_006_128_the_four_values_partition_the_list`, `ac_006_128_filters_limit_rows_total_and_counts`, `ac_006_128_filters_combine_with_tab_q_mine_visibility_sort_and_page`, `ac_006_128_a_user_never_counts_another_accounts_private_tickets` |
| AC-006-129 | `TicketQueuePage.test.tsx`: `AC-006-129 the Type and Priority menus have their options in order, signed in and out`, `AC-006-129 each option sends its parameter`, `AC-006-129 the menus come in order above the filter input`, `AC-006-129 choosing a type or priority updates the URL, resets the page and keeps focus`, `AC-006-129 tab links, pagination, the filter, Show and Sort keep type and priority`, `AC-006-129 unknown type and priority are All and aren't sent`, `AC-006-129 Load more appends pages with the filters`, `AC-006-129 has no axe violations with every menu shown` (both themes, desktop true and false); `lib/tickets-api.test.ts`: `AC-006-129 fetchTicketQueue sends type and priority only when set` |
| AC-006-130 | `TicketQueuePage.test.tsx`: `AC-006-130 signed in, an empty filtered view says no tickets match these filters`, `AC-006-130 with q the existing line wins`, `AC-006-130 signed out, an empty filtered view says no matching public tickets` |
| AC-006-131 | `e2e/ticket-queue.spec.ts`: `AC-006-131 filter the queue by type and priority` (with the 390 px overflow check), `AC-006-131 /tickets with every menu shown has no WCAG 2.2 AA axe violations in the light theme` and `… dark theme` |
| AC-006-13, -85, -105 | the existing `ac_006_13_list_query_defaults_and_validation`, `ac_006_85_visibility_accepts_only_public_or_private_once` and `ac_006_105_sort_accepts_only_newest_oldest_or_priority_once`, updated to the new repeated-parameter message |
| AC-006-15, -16, -17, -89, -91, -107 | the existing `AC-006-15 *`, `AC-006-16 *`, `AC-006-89 *`, `AC-006-91 *` and `AC-006-107 *` tests in `TicketQueuePage.test.tsx`, with the Show and Sort placement assertions updated to the menu row; the AC-006-129 and AC-006-130 tests |

### Left out (Q530)

Filters by state, author, requester, Agent or moderation status; multi-select filters ("P1 and P2"); a "Filters" disclosure, chips for active filters, or a "Clear filters" button; filter counts beside each option; saved or default views, or remembering the filters on the device or the account; filters on Home, the search palette, the Knowledge Base list, the Bot Directory or the moderation queue; a `(type, priority, created_at)` or any other index; changing the tabs; filtering by SLA, age or impact and urgency. Each is its own change.


## Assignment (CHG-056)

An Agent assigns a published ticket to themself, takes it over, or lets it go, and finds their tickets in the queue. Decisions Q537 to Q543. Out: assigning tickets to other accounts, assignee notifications and assignee marks in the queue (CHG-056 is self-assignment only).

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

  Each is ANDed into `list_where` after the scope, so it only narrows the rows, `total` and every tab count: for every scope and every combination of the other parameters, the tickets listed with `assignee=me` or `assignee=none` are exactly the ones listed without it that are assigned to the caller or to no one. The filter adds no field; AC-006-141 adds the assignee to every row, with or without it. *(Modified by CHG-059.)*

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

### Security

`trust-boundary: true`. A new write route with an authorization rule, a stored account reference, and a new queue parameter bound into SQL.

| STRIDE | Threat | Mitigation | Test |
|---|---|---|---|
| Spoofing | A cross-site page makes a signed-in Agent's browser take or release tickets | Same-origin `Origin` first (step 1, ADR-0002) | `tickets/tests/assign.rs`: `ac_006_134_cross_origin_is_403_before_anything_else` |
| Tampering | A User, a requester, or a Moderator or Admin without `employee` takes a ticket; an Agent releases someone else's; anyone assigns another account | `assign_targets` under the row lock (step 12); the body has no subject field, so the only assignee a request can set is the caller | `tickets/assign.rs`: `ac_006_132_targets_by_role_and_holder`; `tickets/tests/assign.rs`: `ac_006_134_user_requester_moderator_and_admin_are_403`, `ac_006_134_agent_cant_release_anothers`, `ac_006_134_extra_fields_are_400` |
| Tampering | Two Agents take one ticket at once and one silently overwrites the other | `from` must equal the latest change `id`, read under `SELECT … FOR UPDATE` (step 11) | `tickets/tests/assign.rs`: `ac_006_134_stale_from_is_409`, `ac_006_134_concurrent_takes_one_wins`, `ac_006_135_change_times_follow_commit_order` |
| Tampering | SQL injection through `assignee` | `me` and `none` map to fixed clauses; `me` binds the session's subject cast to `text`; anything else is `400` | `tickets/tests/mod.rs`: `ac_006_136_assignee_accepts_only_me_or_none_once`, `ac_006_136_every_use_of_the_assignee_bind_is_cast_to_text`; `tickets/tests/assign.rs`: `ac_006_136_sql_in_assignee_is_400_before_any_query` |
| Repudiation | An Agent denies taking or dropping a ticket | Each change stores the actor's subject, name and time; no route edits or deletes one; Moderators and Admins see the name; the log carries the change's `id` | `tickets/tests/assign.rs`: `ac_006_135_change_records_actor_and_time`, `ac_006_133_moderators_and_admins_see_names` |
| Information disclosure | A reader learns an Agent's name or subject, a held ticket's existence, or another account's assignments | `404` before the capacity check (step 3); names follow `shows_author_name`; no subject is serialized; `assignee=me` matches only the caller's own subject and is ANDed after the scope | `tickets/tests/assign.rs`: `ac_006_134_unreadable_ticket_is_404_like_get`, `ac_006_133_agents_requesters_and_public_get_no_name`, `ac_006_133_no_subject_in_any_response`, `ac_006_136_assignee_only_narrows_every_scope`, `ac_006_136_me_never_lists_another_accounts_assignments` |
| Denial of service | A self-serve Agent flips assignments to flood Activity, or takes every ticket | 30 changes per account per hour under the account lock (step 14), 100 per ticket for `take` (step 13; `release` is exempt so the holder can always let go), a 1 KiB body (step 5), the edge limit (Q290), and an Admin can turn Agent off (CHG-047); any Agent can take a ticket over | `tickets/tests/assign.rs`: `ac_006_134_thirty_per_hour_then_429`, `ac_006_134_parallel_requests_cant_pass_the_hourly_limit`, `ac_006_134_hundred_per_ticket_then_409`, `ac_006_134_release_allowed_at_100_changes`, `ac_006_134_body_over_1_kib_is_413` |
| Elevation of privilege | An Agent turned off mid-request takes a ticket, or a request racing its account's erasure writes the erased subject | Under the account lock the session and `agent_revocation` are read again (step 8); erasure takes the same lock | `tickets/tests/assign.rs`: `ac_006_134_agent_turned_off_meanwhile_is_403`, `ac_006_134_erased_meanwhile_writes_nothing`, `ac_006_134_turned_off_assignee_can_still_release` |

**Accepted:** a self-serve Agent can take up to 30 tickets an hour, including ones other Agents hold, before an Admin turns Agent off. Each take is one "Assign to Me" away for another Agent, and every change names its actor to Moderators and Admins. A ticket that reaches 100 changes can't be taken or taken over again: it keeps its last assignee until that account releases it (always allowed, step 13) or is erased, and stays unassigned after that. A ticket that moderation later pulls (its `moderation_status` no longer `published`) offers no targets and refuses every action (step 10), so its assignee can't release it until it's published again or the account is erased; nobody can work an unpublished ticket anyway.

### Tests

- **API** (`tickets/assign.rs` unit tests, `tickets/tests/assign.rs`, `tickets/tests/mod.rs`, `tickets/tests/public.rs`, `auth/tests/account.rs`): the targets for every role and holder; every route step in order; the stale check and a concurrent race; the limits, including parallel requests; the lock re-reads; the stored rows and their order; what each reader gets; the queue parameter's parsing, binds, narrowing and `401`; export and erasure. The existing tests that expect the repeated-parameter message are updated.
- **Web** (`ticket/AssignmentControl.test.tsx`, `TicketActivity.test.tsx`, `TicketQueuePage.test.tsx`, `lib/tickets-api.test.ts`, `lib/legal-content.test.ts`): the row's four readings, the buttons and their outcomes, focus and announcements, Activity entries and their order, the menu for Agents only, URL handling and unknown values, the empty line, the policy statements, and axe in both themes at both widths.
- **E2E** (`e2e/ticket-assignment.spec.ts`): AC-006-140.

| AC | Tests |
|---|---|
| AC-006-132 | `tickets/assign.rs`: `ac_006_132_targets_by_role_and_holder`, `ac_006_132_agent_cant_take_own_ticket`; `tickets/tests/assign.rs`: `ac_006_132_take_over_from_another_agent` |
| AC-006-133 | `tickets/tests/assign.rs`: `ac_006_133_fields_for_each_reader`, `ac_006_133_agents_requesters_and_public_get_no_name`, `ac_006_133_moderators_and_admins_see_names`, `ac_006_133_no_subject_in_any_response`, `ac_006_133_held_demo_and_generated_tickets_offer_no_targets` |
| AC-006-134 | `tickets/tests/assign.rs`: `ac_006_134_cross_origin_is_403_before_anything_else`, `ac_006_134_signed_out_is_401`, `ac_006_134_unreadable_ticket_is_404_like_get`, `ac_006_134_user_requester_moderator_and_admin_are_403`, `ac_006_134_body_over_1_kib_is_413`, `ac_006_134_extra_fields_are_400`, `ac_006_134_bad_action_or_from_is_400`, `ac_006_134_demo_and_generated_tickets_are_409`, `ac_006_134_unpublished_is_409`, `ac_006_134_stale_from_is_409`, `ac_006_134_agent_cant_release_anothers`, `ac_006_134_concurrent_takes_one_wins`, `ac_006_134_hundred_per_ticket_then_409`, `ac_006_134_release_allowed_at_100_changes`, `ac_006_134_thirty_per_hour_then_429`, `ac_006_134_parallel_requests_cant_pass_the_hourly_limit`, `ac_006_134_agent_turned_off_meanwhile_is_403`, `ac_006_134_turned_off_assignee_can_still_release`, `ac_006_134_erased_meanwhile_writes_nothing`, `ac_006_134_take_and_release_return_200` |
| AC-006-135 | `tickets/tests/assign.rs`: `ac_006_135_change_records_actor_and_time`, `ac_006_135_change_times_follow_commit_order`, `ac_006_135_constraints_reject_half_an_assignee_and_unknown_actions`, `ac_006_135_changes_go_with_their_ticket` |
| AC-006-136 | `tickets/tests/mod.rs`: `ac_006_136_assignee_accepts_only_me_or_none_once`, `ac_006_136_every_use_of_the_assignee_bind_is_cast_to_text`; `tickets/tests/assign.rs`: `ac_006_136_sql_in_assignee_is_400_before_any_query`, `ac_006_136_signed_out_me_is_401_after_mine`, `ac_006_136_assignee_only_narrows_every_scope`, `ac_006_136_me_never_lists_another_accounts_assignments`, `ac_006_136_filters_limit_rows_total_and_counts` |
| AC-006-137 | `ticket/AssignmentControl.test.tsx`: `AC-006-137 the row reads You, a name, An Agent or Unassigned`, `AC-006-137 take and release send from and reload once`, `AC-006-137 announces and moves focus`, `AC-006-137 409 shows the message and Reload`, `AC-006-137 429, 401 and network errors`, `AC-006-137 no button without targets`, `AC-006-137 has no axe violations` (both themes, desktop true and false); `lib/tickets-api.test.ts`: `AC-006-137 assignTicket posts action and from` |
| AC-006-138 | `TicketActivity.test.tsx`: `AC-006-138 assignment entries show text, name, Agent and time`, `AC-006-138 order on ties`, `AC-006-138 no name when actorName is null` |
| AC-006-139 | `TicketQueuePage.test.tsx`: `AC-006-139 Agents see the Assignee menu after Show`, `AC-006-139 others see no menu and send no assignee`, `AC-006-139 choosing updates the URL and keeps focus`, `AC-006-139 links and other menus keep assignee`, `AC-006-139 unknown values are Anyone`, `AC-006-139 empty filtered list line`, `AC-006-139 has no axe violations with every menu shown`; `lib/tickets-api.test.ts`: `AC-006-139 fetchTicketQueue sends assignee only when set` |
| AC-006-140 | `e2e/ticket-assignment.spec.ts`: `AC-006-140 an Agent takes and releases a ticket and finds it in the queue`, `AC-006-140 demo tickets offer no assignment` (with axe in both themes) |
| AC-006-13, -85, -105, -127 | the existing parsing tests in `tickets/tests/mod.rs`, updated to the new repeated-parameter message |
| AC-006-9, -15, -16, -17, -35, -39, -91, -129, -130 | the AC-006-137 to AC-006-139 tests; the existing AC-006-129 placement test, updated to the new menu order |
| AC-003-41, -45, -46 | `auth/tests/account.rs`: `ac_003_41_export_lists_assignments`, `ac_003_45_erasure_releases_and_anonymizes_assignments`, `ac_003_46_deleted_assignment_actor_has_no_name` |
| AC-011-5 | `lib/legal-content.test.ts`: `AC-011-5 the policy mentions ticket assignments, who sees them, the download and deletion` |

### Modified

- **AC-006-9** (modified): the Details panel also has the "Assignee" row and control (AC-006-137).
- **AC-006-13**, **AC-006-85**, **AC-006-105** and **AC-006-127** (modified): the list also accepts `assignee` (AC-006-136), and the repeated-parameter message is AC-006-136's.
- **AC-006-15** (modified): Agents also see the Assignee menu (AC-006-139).
- **AC-006-16** (modified): `assignee` also lives in the URL.
- **AC-006-17**, **AC-006-91** and **AC-006-130** (modified): with `assignee` set, AC-006-130's signed-in line takes AC-006-91's place, as it does for `type` and `priority`.
- **AC-006-35** (modified): Activity also holds assignment entries (AC-006-138).
- **AC-006-39** (modified): signed out, `assignee=me` is `401` right after `mine`; `assignee=none` applies.
- **AC-006-129** (modified): the menu row is Show, Assignee (Agents only), Type, Priority, Sort; every menu keeps `assignee`.

### Modified by CHG-058

- **AC-006-134** (modified): a `take` inserts its change with `from_subject` set to the ticket's `assignee_subject` read under the row lock in step 8 (`null` when it had none); a `release` inserts `null`. No step, status, message or response body changes.
- **AC-006-135** (modified): `ticket_assignment_change` also has `from_subject` and its partial index (AC-014-12). It's never serialized.

## Assignee in the queue (CHG-059)

The queue says who holds each ticket, with the same words and the same rules as Ticket Detail's "Assignee" row (AC-006-133, AC-006-137). Decisions: Q555 to Q559.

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

### Design
- **One rule, two places.** `get_ticket` and `fetch_queue` both call `assignee_view`, so the queue and Ticket Detail never disagree about who holds a ticket or who may see the name. `fetch_queue` takes the caller as `Option<&CurrentUser>`.
- **For every reader, not only Agents.** The Details row is shown to everyone who can read the ticket (Q539), so the column is too.
- **Names stay where they were.** Moderators and Admins see the name, the assignee sees "You", and everyone else sees "An Agent" (Q258, Q378, Q539).
- **A column, not an icon; not sortable, not a link** (Q543, Q559).
- **No join, no index.** `assignee_subject` and `assignee_name` are on `ticket`.

### Security
No route, write, table or parameter is added; a read is widened by two fields that Ticket Detail already returns to the same reader.

| STRIDE | Threat | Mitigation | Test |
|---|---|---|---|
| Spoofing | An Agent's display name crafted to look like a role or markup misleads a Moderator | React text, never HTML, not a link; Users and other Agents never see a name | `TicketQueuePage.test.tsx`: `AC-006-142 a name with markup renders as text` |
| Information disclosure | The list hands a User, an Agent or a signed-out visitor an assignee's name or subject | `assignee_view` is Ticket Detail's rule; no subject serialized; the scope is unchanged | `tickets/tests/queue_assignee.rs`: `ac_006_141_queue_matches_detail_for_every_reader`, `ac_006_141_names_only_for_assignee_moderators_and_admins`, `ac_006_141_no_subject_in_any_item`, `ac_006_141_scope_unchanged_with_assignee_fields`; `tickets/tests/public.rs`: `ac_006_87_items_carry_is_public_and_nothing_else` |
| Information disclosure | A shared cache serves one reader's "you" to another | `Cache-Control: no-store` and `Vary: Cookie` on every list response | `ac_006_141_list_stays_no_store_and_varies_on_cookie` |
| Denial of service | The page query gets slower | Two columns of the row already read; no join | `ac_006_141_queue_columns_read_the_assignee_without_a_join` |
| Elevation of privilege | The column offers an action | Plain text; the Assignee menu stays Agents-only (AC-006-139) | `AC-006-142 the assignee is text, not a link or control` |

**Accepted:** a reader who can see many tickets learns which are assigned in one page; `assignee=none` already gave that.

### Test map

| AC | Tests |
|---|---|
| AC-006-141 | `tickets/tests/queue_assignee.rs`: `ac_006_141_unassigned_is_null_for_every_reader`, `ac_006_141_you_for_the_assignee_and_agent_for_others`, `ac_006_141_names_only_for_assignee_moderators_and_admins`, `ac_006_141_queue_matches_detail_for_every_reader`, `ac_006_141_no_subject_in_any_item`, `ac_006_141_scope_unchanged_with_assignee_fields`, `ac_006_141_release_and_take_over_show_at_once`, `ac_006_141_list_stays_no_store_and_varies_on_cookie`, and the unit tests `ac_006_141_assignee_view_readings`, `ac_006_141_queue_columns_read_the_assignee_without_a_join` |
| AC-006-142 | `TicketQueuePage.test.tsx`: `AC-006-142 desktop has an Assignee column after State`, `AC-006-142 each reading: You, a name, An Agent, Unassigned`, `AC-006-142 You is medium weight and Unassigned is muted`, `AC-006-142 cards show Assignee between the state and the time`, `AC-006-142 a missing field reads Unassigned`, `AC-006-142 a name with markup renders as text`, `AC-006-142 a long name wraps`, `AC-006-142 the assignee is text, not a link or control`, `AC-006-142 no horizontal scroll at 390 px`, `AC-006-142 has no axe violations, in both themes` (desktop true and false); `lib/tickets-api.test.ts`: `AC-006-142 assigneeText reads a queue item` |
| AC-006-143 | `e2e/queue-assignee.spec.ts`: `AC-006-143 the queue shows who holds a ticket to each reader`, `AC-006-143 axe on the queue with an assigned row in both themes`, at both viewports |
| AC-006-12, AC-006-87 | `tickets/tests/public.rs`: `ac_006_87_items_carry_is_public_and_nothing_else`, with `assignee` and `assigneeName` in the key list |
| AC-006-15 | the AC-006-142 tests; `TicketQueuePage.test.tsx`: `AC-006-15: shows the H1, tabs with counts, a labelled filter and a table on desktop` and `AC-006-15: uses Ticket Cards with the same data below 1024px`, updated for the new column and card line |
| AC-006-133 | the existing `tickets/tests/assign.rs` AC-006-133 tests, unchanged and passing, now through `assignee_view` |
| AC-006-136 | the existing AC-006-136 tests; `ac_006_136_filters_limit_rows_total_and_counts`'s last assertion now checks that the filter adds no field rather than that a row has no `assignee` |

### Modified

- **AC-006-12** (modified): each item also carries `assignee` and `assigneeName` (AC-006-141).
- **AC-006-15** (modified): rows have an "Assignee" column after "State", and cards an "Assignee:" line between the state and the created time (AC-006-142).
- **AC-006-87** (modified): "Nothing else is added but `moderation` (AC-006-93)" becomes "Nothing else is added but `moderation` (AC-006-93) and `assignee` and `assigneeName` (AC-006-141)".
- **AC-006-136** (modified): its last sentence, "No field is added to any row.", becomes "The filter adds no field; AC-006-141 adds the assignee to every row, with or without it."

## Clear filters on the queue (CHG-077)

Folded in from `changes/archive/CHG-077-queue-clear-filters/proposal.md`. Web only: no route, parameter, field, request kind or stored value is added (Q674).

### Delta (ADDED: SPEC-006 Tickets)

#### The button in the menu row (Q673, Q674)
- **AC-006-144**: While at least one filter is applied, `/tickets` shall show a "Clear filters" button as the last item of the menu row, after Sort (AC-006-129). A filter is applied when the page reads it from the URL and uses it:
  - `q` is not empty
  - Show is not "All tickets" (`show` set)
  - Type or Priority is set
  - Assignee is set and the reader is an Agent (AC-006-139)

  Values the page ignores don't count: an unknown `type`, `priority`, `show` or `assignee`, or `assignee` for anyone but an Agent (AC-006-129, AC-006-139). With no filter applied the button isn't rendered (not disabled). It's a native `button` with `type="button"` (it sits in the `role="search"` form and must not submit it), the `ghost` variant, its visible text "Clear filters" as its name, and at least 24×24 px (WCAG 2.5.8). Pressing it shall:
  - make the URL the current tab and Sort only: `q`, `show`, `assignee`, `type`, `priority` and `page` go; `tab` and `sort` stay, defaults left out as `queueHref` does (`/tickets?tab=all&sort=oldest`, or `/tickets`). It's a new history entry, as a menu change is, so Back brings the filters back
  - empty the filter field, text typed but not yet applied included
  - load the list once, the tab counts with it, through the existing request
  - move focus to the first menu in the row (Show signed in, Type signed out), since the button itself goes away

  At 390 px the button sits on its own line at the start, as each menu does, and the page has no horizontal scroll with every menu and the button shown. Tokens only; axe-clean in both themes at both widths.

#### The button in the empty states (Q673)
- **AC-006-145**: When the list is empty and at least one filter is applied (AC-006-144), the empty panel shall also show a "Clear filters" button (the `secondary` variant), before "Submit a Ticket", that does exactly what AC-006-144's does. This holds signed in (AC-006-17's panel, with AC-006-91's or AC-006-130's line, or the `q` line) and signed out (AC-006-44's panel, with AC-006-130's text or, with only `q`, AC-006-44's). The heading, the line, the mascot and "Submit a Ticket" are unchanged. With no filter applied (an empty Open tab, a new account), the panel is unchanged and has no "Clear filters".

#### The suite (Q675)
- **AC-006-146** (E2E): The Playwright suite (`e2e/queue-clear-filters.spec.ts`), at both viewports, shall:
  - signed out, open `/tickets?tab=all&sort=oldest&type=change&priority=P1&q=no-ticket-has-this-summary`, see "No matching public tickets." with "Clear filters" in the menu row and in the panel; press the panel's; see the URL become `/tickets?tab=all&sort=oldest`, Type "All types", Priority "All priorities", Sort still "Oldest first", the filter field empty, the last queue request with no `q`, `type` or `priority`, tickets listed (the demo tickets), focus on the Type menu, and no "Clear filters"; go Back and see the three filters and the empty panel again
  - as `employee`, open `/tickets?tab=all&show=public&assignee=me&type=incident`, press the menu row's "Clear filters", and see the URL become `/tickets?tab=all`, Show "All tickets", Assignee "Anyone", Type "All types", and focus on the Show menu
  - at 390 px, as `employee` with every menu and the button shown, see no horizontal scroll
  - run axe (the AC-002-2 tags) on the signed-out filtered empty state, with both buttons shown, in both themes

  Axe runs in this file, not `e2e/a11y.spec.ts` (Q451). The spec filters by a text no ticket has or reads the menus and the URL, so specs running in parallel with the same seeded accounts don't change what it sees.

### Modified (CHG-077)

- **AC-006-17** (modified): the signed-in empty state also has AC-006-145's "Clear filters" when a filter is applied.
- **AC-006-44** (modified): the signed-out empty panel also has AC-006-145's "Clear filters" when a filter is applied.
- **AC-006-129** (modified): the menu row ends with AC-006-144's "Clear filters" after Sort while a filter is applied. The menus, their order and their behavior are unchanged.

### Design (CHG-077)

```mermaid
flowchart LR
  url["/tickets?tab&q&show&assignee&type&priority&sort&page"] --> read["readParams (unknown values dropped; assignee only for Agents)"]
  read --> applied{"q, show, assignee, type or priority applied?"}
  applied -- no --> none["no Clear filters"]
  applied -- yes --> row["Clear filters, last in the menu row"]
  applied -- "yes, and the list is empty" --> panel["Clear filters in the empty panel, before Submit a Ticket"]
  row --> clear["clearFilters: update({ q: '', show: 'all', assignee, type, priority: undefined }), empty the field, focus the first menu"]
  panel --> clear
  clear --> url2["/tickets?tab&sort (new history entry)"]
  url2 --> api["GET /api/tickets (one request)"]
```

- **What it clears (Q673).** Everything that hides tickets: the filter text, Show, Assignee, Type and Priority. Not the tab: tabs are navigation with their own counts, and a reader on Resolved who clears filters wants all resolved tickets. Not Sort: it orders the list and never hides a ticket, so keeping it can't leave anything out. `page` goes back to 1, as for any menu change.
- **When it shows (Q673).** Only while a filter the page actually uses is set, read from the same `readParams` values the page sends, so the button can't appear for a value the page ignored, and can't miss one it applied. A disabled button would be noise for screen-reader and keyboard users on the default view. A hand-made `show` signed out (no Show menu) counts, since the page applies it; nothing else is hidden from view.
- **Where (Q674).** The last item of the menu row, next to the controls it resets, so it doesn't crowd the filter line at 390 px (field, "Filter", and a third control would leave the field too narrow). `ghost` keeps it quieter than the menus. In the empty panel it's `secondary`, beside "Submit a Ticket", as "Clear search" is in the Knowledge Base's empty state (AC-001-11).
- **Focus (Q674).** The button goes away once nothing is applied, so focus must move or it's lost to `<body>`. The first menu is the nearest control that stays, in the same row. The filter field was the alternative: on a phone, focusing a text field opens the keyboard, which a reader who just cleared filters didn't ask for. Nothing is announced beyond what a menu change already does: the list's own "Loading tickets…" status and the new counts.
- **One request, one history entry (Q674).** `clearFilters` calls the page's existing `update`, which writes `wanted.current` first, so a press right after another change can't rebuild the URL from stale values, and the list effect runs once for the new key.
- **Not remembered.** Nothing is stored on the device or the account; the URL is still the only state. No Privacy Policy change.

### Security (CHG-077)

`trust-boundary: true` (SPEC-006's). This change adds no parameter, field, route or request kind: the button removes parameters the page already reads, and the page then sends the same `GET /api/tickets` it sends for the default view.

| STRIDE | Threat | Mitigation | Test |
|---|---|---|---|
| Elevation of privilege | Clearing sends `assignee` for a non-Agent, or leaves one in the URL that a later sign-in as an Agent would apply | `clearFilters` removes `assignee` for every reader; the request is built from the cleared values, and the page still sends `assignee` only for Agents (AC-006-139) | `TicketQueuePage.test.tsx`: `AC-006-144 clearing removes every filter from the URL and the request` (an Agent and a User) |
| Tampering | A crafted URL makes the button appear with nothing to clear, or keeps a value after a press | The button reads the parsed values (unknown ones are already dropped, AC-006-129); the new URL is built by `queueHref` from fixed defaults, not from the old query string | `TicketQueuePage.test.tsx`: `AC-006-144 ignored values don't show the button`, `AC-006-144 clearing removes every filter from the URL and the request` |
| Denial of service | A press sends more than one list request | One `update` call, one URL change, one effect run for the new key | `TicketQueuePage.test.tsx`: `AC-006-144 one press loads the list once` |
| Spoofing, Repudiation, Information disclosure | None: nothing is sent, stored or shown that the default view doesn't already send or show | No change | None needed |

### Test map (CHG-077)

- **Web, unit** (`TicketQueuePage.test.tsx`): no button on `/tickets`, `/tickets?tab=resolved` or `/tickets?sort=oldest`; the button for each of `q`, `show`, `type`, `priority` and (an Agent) `assignee`; none for `type=bogus`, `priority=p1`, `show=everything`, or `assignee=me` for a User and signed out; it's last in `queue-menus`, after the Sort menu, a `button` with `type="button"`; pressing it gives `/tickets?tab=<tab>&sort=<sort>` (and `/tickets` from defaults), keeps the tab and Sort, empties the field (typed text included), sends one list request with none of the five parameters, and focuses Show (signed in) or Type (signed out); Back (a `MemoryRouter` history step) restores the filters; the empty panel has "Clear filters" before "Submit a Ticket" for each kind of filtered empty state, signed in and out, and none when unfiltered; the panel's button does the same; axe with the button shown, both themes, desktop true and false.
- **E2E** (`e2e/queue-clear-filters.spec.ts`, new): AC-006-146. `e2e/ticket-queue.spec.ts`'s `filter` helper gets `exact: true`; every other spec passes unchanged.

| AC | Tests |
|---|---|
| AC-006-144 | `TicketQueuePage.test.tsx`: `AC-006-144 no button without a filter`, `AC-006-144 each applied filter shows the button`, `AC-006-144 ignored values don't show the button`, `AC-006-144 the button is last in the menu row and doesn't submit`, `AC-006-144 clearing removes every filter from the URL and the request`, `AC-006-144 clearing keeps the tab and Sort`, `AC-006-144 clearing empties typed text`, `AC-006-144 one press loads the list once`, `AC-006-144 focus moves to the first menu`, `AC-006-144 Back restores the filters`, `AC-006-144 has no axe violations with the button shown` (both themes, desktop true and false); `e2e/queue-clear-filters.spec.ts`: `AC-006-146 an Agent clears every menu from the row`, `AC-006-146 no horizontal scroll at 390 px with the button` |
| AC-006-145 | `TicketQueuePage.test.tsx`: `AC-006-145 a filtered empty panel offers Clear filters before Submit a Ticket` (signed in: `q`, Show, Type and Priority, Assignee; signed out: `q`, Type and Priority), `AC-006-145 an unfiltered empty panel has no Clear filters`, `AC-006-145 the panel's button clears like the row's`; `e2e/queue-clear-filters.spec.ts`: `AC-006-146 signed out, clear an empty filtered view` |
| AC-006-146 | `e2e/queue-clear-filters.spec.ts`: `AC-006-146 signed out, clear an empty filtered view`, `AC-006-146 an Agent clears every menu from the row`, `AC-006-146 no horizontal scroll at 390 px with the button`, `AC-006-146 the filtered empty state has no WCAG 2.2 AA axe violations in the light theme` and `… dark theme` |
| AC-006-17, -44, -129 | the AC-006-144 and AC-006-145 tests; the existing `AC-006-17`, `AC-006-44`, `AC-006-129` and `AC-006-130` tests, unchanged and passing |

### Left out (Q676)

Chips for each active filter or a count of them; a "Filters" disclosure; clearing one filter at a time from the button; resetting the tab or Sort; "Clear filters" on Home, the Knowledge Base list, the Bot Directory, Agent Access or the moderation queue; remembering filters or a saved view; a keyboard shortcut; announcing "Filters cleared"; any change to the menus, the filter field, the API or the empty states' text. Each is its own change.

## Unsent text warning (CHG-079)

Folded in from `changes/archive/CHG-079-unsent-text-warning/proposal.md`. Web only: no route, parameter, field, request kind or stored value is added (Q685). The shared hook is `apps/web/src/lib/use-leave-warning.ts`.

### Delta (ADDED: SPEC-006 Tickets)

**Submit a Ticket (Q684, Q685)**
- **AC-006-147**: While `/tickets/new` shows the form and any of Name, Role, Tenure (years), Summary or Description holds text other than whitespace, whether typed or filled in from a chat (AC-010-47), the page shall ask the browser to confirm before the page unloads (a `beforeunload` listener that calls `preventDefault()` and sets `returnValue` to `''`), so reloading, closing the tab or window, going to another address or a bookmark, or a full-page link shows the browser's own "Leave site?" (or "Reload site?") dialog. The ticket type, Impact and Urgency don't count: they're choices, not text. The listener is registered only while the condition holds and removed as soon as it doesn't, so:
  - with every text field empty or whitespace-only, nothing is asked
  - while the ticket is sending, and after a failure (the text is kept, AC-006-8), it's asked
  - once the ticket is created and the page moves to `/tickets/:number`, nothing is asked
  - while "No ticket needed" replaces the form (AC-001-74), nothing is asked; after "File a ticket anyway" brings the form back with its text, it's asked again
  - signed out, or for an account that can't file, there's no form and nothing is asked

  The page adds no text, control or announcement of its own; the dialog's wording and buttons are the browser's, and a browser may skip it (for example when the reader never interacted with the page, or on iOS Safari). Moving between pages inside the app doesn't unload the page and asks nothing.

**The reply and internal-note form (Q684, Q685)**
- **AC-006-148**: While the form at the end of Ticket Detail's Activity (AC-006-26, AC-006-103) holds text other than whitespace, in either "Send as" choice, the page shall ask the browser to confirm before it unloads, as AC-006-147 does. So:
  - with the field empty or whitespace-only, nothing is asked
  - while the reply or note is sending, and after any failure (`400`, `403`, `409`, `401` or another error, where the text is kept, AC-006-27), it's asked; after a `401`, "Sign in to continue" leaves the page, so the browser asks first and the reader can stay and copy the text
  - after a `201` clears the field (AC-006-27, AC-006-103), nothing is asked
  - while `canReply` is `false` there's no form and nothing is asked

**The suite (Q686)**
- **AC-006-149** (E2E): The Playwright suite (`e2e/unsent-text-warning.spec.ts`), in the `mobile` and `desktop` projects (the behavior doesn't depend on the width; the suite runs at both because the test integrity gate rejects `test.skip`, and the ticket summary carries the project name so the two runs don't collide), signed in as the seeded `user`, with a `dialog` listener that records each dialog's type and dismisses it, shall:
  - open `/tickets/new?type=incident`, click Summary and type a summary (a click and key presses, so the page has the user activation browsers require); reload (`page.reload()`, which rejects when the dialog is dismissed) and see one `beforeunload` dialog, the URL unchanged and Summary still holding the text; select Summary's text and delete it, reload, and see no dialog and the page reloaded
  - fill the form and press "Submit Ticket", land on `/tickets/:number`, and reload with no dialog; click the Reply field and type a reply, reload, and see one `beforeunload` dialog with the text still in the field; press "Send", see the reply in Activity and the field empty, then reload with no dialog

  No axe run: no page looks different (CHG-076's AC-002-71 precedent). The spec files its own ticket, so specs running in parallel as the seeded `user` don't change what it sees.

### Modified (CHG-079)

- **AC-006-7** (modified): while the form holds text, leaving the page asks the browser's confirmation (AC-006-147). The form itself is unchanged.
- **AC-006-27** (modified): while the field holds text, leaving the page asks the browser's confirmation (AC-006-148); after a `201` clears it, nothing is asked. Every result's handling is unchanged.
- **AC-006-103** (modified): the same holds with "Internal note" chosen (AC-006-148). The choice, label, caption and button are unchanged.

### Design (CHG-079)

```mermaid
flowchart LR
  form["Submit a Ticket form, or the reply / note form"] --> text{"any text field holds non-whitespace text?<br/>(Submit a Ticket: form shown, not 'No ticket needed')"}
  text -- no --> none["no listener"]
  text -- yes --> hook["useLeaveWarning(true): beforeunload listener"]
  hook --> leave["reload, close, address bar, bookmark, full-page link"]
  leave --> dialog["the browser's own 'Leave site?' dialog"]
  sent["201: the page moves to the ticket, or the reply field clears"] --> none
  inapp["nav link, palette, in-app Back"] --> nothing["no unload, nothing asked"]
```

- **What counts as unsent text (Q684).** Text a reader would have to write again: the five text fields on Submit a Ticket, and the one field on the reply form. Whitespace doesn't count, as validation treats it as empty (AC-006-2, AC-006-27). Radio cards and selects don't count: redoing them takes a click, and a warning on a page where the reader only picked "Incident" from Home's action card would be noise. A chat draft counts even if the reader typed nothing: it's gone from the history entry (AC-010-47), so leaving loses it for good.
- **When it stops (Q684).** When the text has somewhere else to be: the ticket exists, or the reply is in Activity. Not while sending: if the request hasn't finished, leaving may lose it. Not after a failure: the text is kept for a retry, and leaving would lose it. "No ticket needed" turns it off: the reader said the article fixed it and nothing is to be filed, even though the hidden form still holds the text for "File a ticket anyway".
- **The browser's dialog, not ours (Q685).** `beforeunload` is the only thing that can stop a reload or a closed tab; browsers ignore a page's own message and show theirs, which is accessible, translated and familiar. The listener is added only while there's text, as the KB editor's is, so pages without unsent text keep the back/forward cache and nothing changes for them. One hook, `useLeaveWarning`, holds the only copy, and the KB editor moves onto it so the three forms can't drift.
- **Not in-app navigation (Q685).** The app uses `BrowserRouter`; React Router's `useBlocker`, which would ask before a nav link or the palette changes the page, needs a data router (`createBrowserRouter`), a change to `App.tsx` and every route's wiring, and a custom dialog of the site's own, with its own focus and wording. That's its own change (Q687). Inside the app the page doesn't unload, so this change neither helps nor gets in the way there.
- **Sign out.** "Sign out" ends the session, then loads the address the sign-out call returns (CHG-057), so with unsent text the browser asks after the session has ended. Staying keeps the text to copy, though it can't be sent until the reader signs in again. Asking before signing out is left out (Q687).
- **Not remembered.** Nothing is stored on the device or the account. No Privacy Policy change.
- **A test fix outside the feature (build).** `useIsDesktop` in `TicketQueuePage.tsx` and `AdminAgentsPage.tsx` now checks `window.matchMedia` again inside its effect, and its effect has no dependencies. Before, the effect trusted the render-time check, and CI failed on `AdminAgentsPage.test.tsx` `AC-003-73 the button follows Filter and doesn't submit` with `TypeError: window.matchMedia is not a function` when the effect ran after test teardown had removed `matchMedia`. The hook's result is unchanged in a browser, which always has `matchMedia`; no criterion changes.

### Security (CHG-079)

`trust-boundary: true` (SPEC-006's). This change adds no parameter, field, route, request kind or stored value. It adds one `beforeunload` listener while a form holds text; the text never leaves the form's state and isn't passed to the browser (browsers ignore custom messages, and the handler sets `returnValue` to `''`).

| STRIDE | Threat | Mitigation | Test |
|---|---|---|---|
| Information disclosure | The dialog shows ticket or reply text, for example on a shared screen | The handler passes no text (`returnValue = ''`); browsers show only their own fixed wording | `use-leave-warning.test.tsx`: `AC-006-147 the handler asks without a message` |
| Denial of service | A reader can't leave a page, or is asked on every page | The listener exists only while non-whitespace text is in a shown form and is removed on send, on "No ticket needed" and on unmount; the browser lets the reader leave from its dialog, and asks at most once per attempt | `use-leave-warning.test.tsx`: `AC-006-147 nothing is asked when inactive or after unmount`; `NewTicketPage.test.tsx` and `TicketActivity.test.tsx`: the "nothing is asked" cases; `e2e/unsent-text-warning.spec.ts` |
| Spoofing, Tampering, Repudiation, Elevation of privilege | None: nothing is sent, stored or shown, and no request changes | No change | None needed |

### Test map (CHG-079)

- **Web, unit** (`use-leave-warning.test.tsx`, new): with `active` true, a dispatched cancelable `beforeunload` event is `defaultPrevented` and its `returnValue` carries no text; with `active` false, after `active` turns false, and after unmount, it isn't; one listener at a time across re-renders.
- **Web, unit** (`NewTicketPage.test.tsx`): nothing asked on the empty form or with only type, Impact and Urgency chosen (also from `?type=`) or whitespace typed; asked once any of the five text fields has text; asked with a chat draft and nothing typed; still asked while sending (a pending `createTicket`) and after a failure; nothing asked after "This fixed it" replaces the form, asked again after "File a ticket anyway"; nothing asked signed out or for an account that can't file; nothing asked once the page has moved to the new ticket.
- **Web, unit** (`TicketActivity.test.tsx`): nothing asked with the field empty or whitespace; asked with text, in "Reply" and in "Internal note", and after switching the choice; still asked while sending and after a `400`, `409`, `401` and another failure; nothing asked after a `201` clears the field; no form, nothing asked, while `canReply` is `false`.
- **Web, unit** (`KbEditorPage.test.tsx`): unchanged and passing.
- **E2E** (`e2e/unsent-text-warning.spec.ts`, new): AC-006-149. Every other spec passes unchanged.

| AC | Tests |
|---|---|
| AC-006-147 | `use-leave-warning.test.tsx`: `AC-006-147 the handler asks without a message`, `AC-006-147 nothing is asked when inactive or after unmount`; `NewTicketPage.test.tsx`: `AC-006-147 nothing is asked with no text`, `AC-006-147 any text field makes the page ask`, `AC-006-147 a chat draft makes the page ask`, `AC-006-147 it still asks while sending and after a failure`, `AC-006-147 No ticket needed stops it and File a ticket anyway brings it back`, `AC-006-147 nothing is asked without the form`, `AC-006-147 nothing is asked after the ticket is created`; `e2e/unsent-text-warning.spec.ts`: `AC-006-149 Submit a Ticket asks before a reload only with text` |
| AC-006-148 | `TicketActivity.test.tsx`: `AC-006-148 nothing is asked with an empty field`, `AC-006-148 a reply or a note makes the page ask`, `AC-006-148 it still asks while sending and after each failure`, `AC-006-148 nothing is asked after the reply is sent`; `e2e/unsent-text-warning.spec.ts`: `AC-006-149 the reply form asks before a reload only with text` |
| AC-006-149 | `e2e/unsent-text-warning.spec.ts`: `AC-006-149 Submit a Ticket asks before a reload only with text`, `AC-006-149 the reply form asks before a reload only with text` |
| AC-006-7, -27, -103 | the AC-006-147 and AC-006-148 tests; the existing `AC-006-7`, `AC-006-27` and `AC-006-103` tests, unchanged and passing |

### Left out (Q687)

Asking before in-app navigation (nav links, the palette, in-app Back), which needs a data router and a dialog of the site's own; saving drafts on the device or the account, or restoring them after a reload; asking before "Sign out"; the warning on the appeal form, the moderation queue's edit and reason forms, Agent access's reason form, the chat panel's input or Settings; counting the ticket type, Impact or Urgency as unsent; a custom message in the dialog (browsers ignore it); any change to the forms' fields, text, validation or sending, or to the KB editor's behavior. Each is its own change.
