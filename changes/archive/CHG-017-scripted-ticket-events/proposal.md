# CHG-017: Scripted ticket life events

- Spec: SPEC-006 (Tickets), `trust-boundary: false` for this change (SPEC-006 as a whole stays `true`; see Security)
- Status: implemented
- Depends on: CHG-015 (ticket replies and the Activity section, merged). No external API keys, no new services, no new crates, no migration and no gated paths.
- Decisions: Q114 (P1–P4 with live SLA countdowns), Q115 (states with deadpan labels), Q135 (SLA timers, state changes and escalations are scripted for comedy), Q206 (Activity layout and order), Q211 (this feature next), Q212 (computed on read from a seeded script), Q213 (the script), Q214 (the scripted state shows everywhere), Q215 (how system entries look), Q216 (the SLA meter)

## Why
Q135 says SLA timers, state changes and escalations are scripted for comedy. Today a filed ticket sits in "New" forever, with nothing in Activity until someone replies. The Penpot Ticket Detail boards already draw the scripted parts: the "Time to resolution" SLA meter (`01:42:17`, "72% elapsed · breach expected"), the state "Awaiting Human Feelings", and a system line in Activity, "SLA paused: affected human is at lunch." CHG-015 built the Activity feed, so the help desk can now post its own entries into it (Q202, Q211).

The joke is the help desk's process running with total sincerity against a human who doesn't cooperate. The ticket is acknowledged, triaged and worked. Then the SLA pauses because the human is at lunch, the state becomes "Awaiting Human Feelings", and the ticket escalates to Manager's Manager when the SLA breaches. Every line is about the humans, never the bot or the visitor (style guide §4, §5).

It needs no LLM, no moderation, no job and no table. The script is a pure function of data the server already owns (Q212).

## Delta (ADDED to SPEC-006)

**Scripted events API**
- **AC-006-30**: The API shall compute a ticket's script, its full schedule of up to 8 scripted events, as a pure function of the ticket's `number`, `priority` and creation time. It takes no other input: no clock, no OS randomness, no request data and no database state.
  - The same inputs always give the same script, on every server and every release that doesn't change this criterion.
  - The seed is the FNV-1a 64-bit hash (offset basis `0xcbf29ce484222325`, prime `0x100000001b3`) of the number's ASCII bytes. It seeds a SplitMix64 generator (increment `0x9E3779B97F4A7C15`, then the standard mixing steps with `0xBF58476D1CE4E5B9` and `0x94D049BB133111EB`; all arithmetic wraps).
  - Each choice is `next() % n`, drawn in this fixed order: (1) acknowledgement line, (2) triage offset, (3) triage line, (4) start-work offset, (5) start-work line, (6) pause start, (7) pause pair, (8) pause length, (9) waiting offset, (10) waiting line, (11) at-risk line, (12) breach line. An offset range `lo–hi` is `lo + next() % (hi − lo + 1)` whole minutes.
  - Reading a ticket never writes anything. There's no table, job or migration.
- **AC-006-31**: The script shall have these steps, in this order. "SLA minute" means minutes of SLA clock time since creation, which doesn't count the pause.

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
- **AC-006-32**: The SLA target shall come from the ticket's priority: P1 4 hours, P2 8 hours, P3 24 hours, P4 72 hours. At a moment `t` after creation, the elapsed SLA time is the wall-clock time since creation minus the part of the pause that has passed. While `t` is inside the pause, the SLA is paused and elapsed time doesn't grow. Elapsed time keeps growing after the target, so the SLA can be breached by any amount.
- **AC-006-33**: `GET /api/tickets/:number` shall add two fields for the readers AC-006-6 allows. "Now" is the database's `now()`, read in the same query as the ticket.
  - `events`: the script's steps whose time is at or before now, in step order. Each has `step` (1–8), `kind`, `at` (ISO 8601 UTC, as `createdAt`) and `text`. Steps that aren't due yet are never sent.
  - `sla`: `targetSeconds`, `elapsedSeconds` (at now, AC-006-32), and `pausedNote`. While the SLA is paused, `pausedNote` is the text of step 4, and otherwise it's `null`.

  Everyone else still gets the AC-006-6 `404`, and every response keeps `Cache-Control: no-store` and `Vary: Cookie`. Events never appear in the queue's rows, counts or `q` search, or on Home. Replies are unchanged.
- **AC-006-34**: While a ticket's stored state is `new`, the API shall report its scripted state: the `to` state of the latest due `state_changed` event, or `new` when none is due. That's the `state` in `GET /api/tickets/:number` and in each `GET /api/tickets` item, so Ticket Detail, the Ticket Queue and Home's My open tickets agree. When the stored state is anything else, the API reports the stored state. Nothing writes a state yet, so this rule only takes effect when a later change adds real state changes.
  - The queue's tabs, counts and `q` still filter on the stored column. Scripted states are all open states, so a ticket's tab never disagrees with the state it shows.
  - The queue reads now from the database in the same query, so its states agree with Ticket Detail at the same moment.

**Scripted events on Ticket Detail**
- **AC-006-35**: The Activity section (AC-006-25) shall show the ticket's `events` and `replies` in one list, oldest first by time. When an event and a reply share a time, the event comes first. A system entry is visibly different from a reply, and says it's automated:
  - it's an `article` without a card: a small decorative dot (`aria-hidden`) on a thin vertical rule, then the text in `text-small text-muted-foreground`
  - after the text, the caption "Automated" and the time in the style guide format inside `<time dateTime="…">` (Mono), separated by a middle dot
  - it never shows a name, an avatar, a role label or the reply form's controls

  Event text renders as React text only, never as HTML (as AC-006-28). "No replies yet." now shows after the last entry whenever the ticket has no replies, because every ticket has at least the acknowledgement.
- **AC-006-36**: Ticket Detail shall show an SLA meter (design-spec §6.1 and §11, Penpot "SLA"):
  - an H2 "Time to resolution" in the Overline style
  - the time remaining (`targetSeconds − elapsedSeconds`) in Mono Large: `HH:MM:SS` under 24 hours, `Nd HH:MM` from 24 hours, and with a leading `-` once breached (`-03:14:09`, `-1d 02:00`)
  - a progress bar (`role="progressbar"`, accessible name "SLA elapsed", `aria-valuemin` 0, `aria-valuemax` 100, `aria-valuenow` the elapsed percentage capped at 100)
  - a caption: the elapsed percentage, rounded down, then a middle dot and "on track" (under 50%), "breach expected" (50–99%) or "breached" (100% and over), for example "72% elapsed · breach expected". While paused, the caption ends with the `pausedNote` instead: "34% elapsed · SLA paused: affected human is at lunch."
  - tone: `success` under 50%, `warning` from 50%, `danger` from 100%, and `muted-foreground` while paused, on the timer and the bar. The caption always carries the state in words, so color is never the only signal.

  From 1280px it's the first card in the right rail, above Details. Below 1280px it comes after the ticket header and before the description (design-spec §3).
- **AC-006-37**: The SLA meter shall count down once a second from the response's snapshot: elapsed is `elapsedSeconds` plus the whole seconds since the response arrived. While `pausedNote` is set, it doesn't tick.
  - The page doesn't poll or refetch. A scripted event, pause or resume that falls due while the page is open shows on the next load.
  - The timer isn't announced as it ticks (`aria-live="off"`). When the meter crosses 50% or 100% while the page is open, a visually hidden polite live region says "SLA at risk." or "SLA breached." once.
  - The interval stops when the page unmounts.
- **AC-006-38** (E2E): The Playwright suite shall:
  - sign in as `user` and file a ticket. On its detail page, Activity starts with one system entry with "Automated" and a pool A line, the state badge says "New", and the SLA meter shows "Time to resolution", a `HH:MM:SS` timer and "0% elapsed · on track".
  - see the timer count down within a few seconds
  - send a reply and see it after the system entry
  - see the same state, "New", for the ticket on `/tickets`
  - run axe on the detail page with the system entry, the SLA meter and a reply, in both themes at both viewports

  Later steps need hours of wall-clock time, so the API tests cover them by backdating `created_at`, and the component tests cover them with fixtures.

## Design
- **Penpot, checked 2026-12-01:**
  - `A · Ticket Detail` (1440): the SLA card heads the right rail, above Details: "TIME TO RESOLUTION", `01:42:17` in amber Mono, a progress bar, then "72% elapsed · breach expected". The state badge is "Awaiting Human Feelings", and the stepper runs New, Triaged, In Progress, Awaiting Human Feelings, Resolved, Reopened Anyway. In Activity, between the Agent reply and the internal note, the system entry is a row with no card: a 12px grey dot on a 1px vertical rule, "SLA paused: affected human is at lunch." in 13px muted text, and "6 hours ago" on the right. The header has "Escalate to Manager's Manager" and "Resolve (Optimistically)" buttons, and Details has "Assignment group: Tier 2 Human Wrangling".
  - `M · Ticket Detail` (390): the SLA meter and the actions come before the stepper and the description. The same system line is the last item in Activity, as plain 12px muted text.
- **What's built from Penpot:** the SLA meter, the system entry row, the state badge (now scripted), and the "SLA paused: affected human is at lunch." line, which is in pool D.
- **What's left out:**
  - the state stepper: the badge already shows the state, and the stepper's Resolved and Reopened Anyway steps would show states the script never reaches
  - the "Escalate" and "Resolve" buttons: they're staff actions that write state, so they need their own change
  - assignment data ("Assigned to", "Assignment group"): the escalation lines name "Tier 2 Human Wrangling" as a callback instead
  - relative times: entries use ISO UTC, as replies do (Q206)
  - Penpot's right-aligned time: the caption sits after the text, which reflows at 390px
- **Copy** (`apps/api/src/tickets/script.rs`, the only copy of these lines). Style guide §3 says Activity is joke territory, as replies are, and the "Automated" caption states the fact plainly. Curly quotes in prose, no exclamation marks. A test checks each pool's length and that no line has `!` or `...`.
  - **A, acknowledgement (3):**
    1. "Ticket received. Estimated response: 4 business hours, paused during lunch."
    2. "Ticket received and added to the queue. The queue has been notified. The queue is not a person."
    3. "Ticket received. The affected human has been sent an email. They have 1,412 unread."
  - **B, triage (2):**
    1. "Triage took 0.4 seconds and one (1) keyword."
    2. "Rule 14 applied: anything involving a human is urgent, eventually."
  - **C, start work (2):**
    1. "An Agent has opened the ticket and is reading it slowly."
    2. "An Agent has added this ticket to a list. The list is also a ticket."
  - **D, pause and resume pairs (4):**
    1. "SLA paused: affected human is at lunch." / "SLA resumed: affected human has returned from lunch. Crumbs were detected on the keyboard."
    2. "SLA paused: affected human is in a meeting about meetings." / "SLA resumed: the meeting has ended. A follow-up meeting has been scheduled."
    3. "SLA paused: affected human is heads down." / "SLA resumed: affected human has looked up."
    4. "SLA paused: affected human stepped away for coffee." / "SLA resumed: coffee acquired. Productivity expected within 10 minutes."
  - **E, waiting (2):**
    1. "The affected human was asked how they feel about this. They said “fine.”"
    2. "A follow-up was sent to the affected human. Subject: “Per my last email.”"
  - **F, at risk (2):**
    1. "SLA at risk. Escalated to Tier 2 Human Wrangling."
    2. "SLA at risk. Escalated to a human with a longer job title."
  - **G, breached (2):**
    1. "SLA breached. Escalated to Manager's Manager. A meeting has been scheduled to discuss the delay."
    2. "SLA breached. Escalated to Manager's Manager. They have asked for a quick call."
- **API (`apps/api/src/tickets/script.rs`, new; called from `tickets.rs`):**
  - pure functions with no I/O:
    - `fnv1a64`, and `SplitMix64` with `next()`
    - `script(number, priority, created_epoch) -> Script` (the 8 steps with their epoch times, the pause window and the target)
    - `due_events(&Script, now_epoch)`
    - `sla_at(&Script, now_epoch) -> Sla`
    - `effective_state(stored_state, &Script, now_epoch)`
  - `get_ticket` and the queue's row query add `floor(extract(epoch FROM created_at))::bigint AS created_epoch` and `floor(extract(epoch FROM now()))::bigint AS now_epoch`, so there's no clock in Rust and no second query.
  - ISO formatting of event times is a small tested helper (days-to-civil-date). No new crate.
  - `TicketDto` gains `events: Vec<EventDto>` and `sla: SlaDto`. The queue's item `state` goes through `effective_state`. `TAB_WHERE`, the counts query and `q` don't change.
- **Web:**
  - `src/lib/tickets-api.ts`: the `TicketEvent` and `Sla` types, `events` and `sla` on `Ticket`, and `formatSlaRemaining(seconds)` and `slaStatus(elapsed, target)` as pure helpers.
  - `src/pages/ticket/TicketActivity.tsx`: merges `events` and `replies` into one list, with a `SystemEntry` next to `ActivityEntry`. The `article` carries `data-kind="system"` or `data-kind="reply"` for tests.
  - `src/pages/ticket/SlaMeter.tsx` (new) with `SlaMeter.test.tsx`, using fake timers. `TicketPage.tsx` places it in the grid: at `xl` the rail holds the meter, then Details. Below `xl`, the meter follows the header.
- **Out of scope:** the stepper, staff state actions (Resolve, Escalate, Reopen), assignment, scripted Agent replies (LLM, §6.2), notifications, live updates while the page is open, business hours or calendars (the SLA counts wall-clock time), repeat pauses, interpolating the affected human's name into lines, and SLA columns in the queue.

## Security
`trust-boundary: false` for this change. It adds no endpoint, accepts no new input, writes nothing, and makes no new authorization decision. Events and the SLA come from server-owned columns (`number`, `priority`, `created_at`, `state`) and the database clock, through the existing `GET /api/tickets/:number` read check. Visitor text never enters event text (AC-006-31). The checks below still get tests.

| Concern | Mitigation | Test |
|---|---|---|
| Events or the SLA leak a held ticket to someone who can't read it | They're added to the `GET /api/tickets/:number` response only after the AC-006-6 read check. The queue exposes only the state, which it already returned. `no-store` and `Vary: Cookie` are unchanged. | `ac_006_33_only_the_tickets_readers_see_events_and_sla` |
| Visitor text reaches event lines, so markup or a joke at a named person appears as system speech | Lines are fixed strings with no interpolation, and the web renders them as text. | `ac_006_31_event_text_never_includes_ticket_fields`, `TicketActivity.test.tsx` (AC-006-35: event text renders as text) |
| Cost per read | 12 draws and 8 steps per ticket, at most 20 per queue page, with no extra query | `ac_006_34_queue_states_come_from_one_query` |

## Test map (planned)
| AC | Tests |
|---|---|
| AC-006-30 | `ac_006_30_fnv1a64_and_splitmix64_match_known_vectors` (FNV-1a 64 of `""` is `cbf29ce484222325` and of `"a"` is `af63dc4c8601ec8c`; SplitMix64 from seed 0 first gives `e220a8397b1dcdaf`), `ac_006_30_the_script_is_a_pure_function_of_number_priority_and_time` (a pinned golden script for `INC0000001`), `ac_006_30_every_pool_line_and_offset_is_reachable` (over 1,000 numbers), `ac_006_30_reading_a_ticket_writes_nothing` |
| AC-006-31 | `ac_006_31_steps_are_in_order_at_distinct_times_for_every_priority`, `ac_006_31_the_script_never_reaches_a_closed_state`, `ac_006_31_event_text_never_includes_ticket_fields`, `ac_006_31_copy_pools_follow_the_style_guide` |
| AC-006-32 | `ac_006_32_sla_targets_follow_priority`, `ac_006_32_elapsed_time_skips_the_pause_and_runs_past_the_target` |
| AC-006-33 | `ac_006_33_only_due_events_are_returned` (with `created_at` backdated in the test database), `ac_006_33_sla_snapshot_and_paused_note`, `ac_006_33_only_the_tickets_readers_see_events_and_sla` |
| AC-006-34 | `ac_006_34_state_follows_the_script_while_stored_state_is_new`, `ac_006_34_a_stored_state_other_than_new_wins`, `ac_006_34_queue_and_detail_agree_and_tabs_are_unchanged`, `ac_006_34_queue_states_come_from_one_query` |
| AC-006-35 | `TicketActivity.test.tsx` (AC-006-35: events and replies merged by time, event first on a tie; system entry with "Automated" and time, no name or role; "No replies yet." after the entries; event text renders as text; axe in both themes) |
| AC-006-36 | `SlaMeter.test.tsx` (AC-006-36: heading, timer formats including `Nd HH:MM` and negative, progress bar values, captions for each state and paused; axe in both themes), `TicketPage` placement test (AC-006-36: meter before Details) |
| AC-006-37 | `SlaMeter.test.tsx` (AC-006-37: ticks with fake timers, frozen while paused, announces "SLA at risk." and "SLA breached." once each, stops on unmount) |
| AC-006-38 | `e2e/ticket-events.spec.ts` (AC-006-38: acknowledgement, New, meter counting down, reply after the system entry, same state on `/tickets`; axe 2 themes × 2 viewports) |

## Delta notes
- SPEC-006 gains AC-006-30 to AC-006-38, the Security rows above (as CHG-017 rows), and a Design entry for scripted events and the SLA meter.
- AC-006-25 is extended by AC-006-35: "No replies yet." shows after the entries when there are no replies. AC-006-6, AC-006-9 and AC-006-12 report the scripted state through AC-006-34.
- In SPEC-006's Scope: add scripted Activity events, the scripted state and the SLA meter to In. In Out, replace "SLA timers, state changes, … and scripted activity entries" with "staff state actions, the state stepper, and assignment".
- Add Q211 to Q216 to SPEC-006's `decisions`. `touches` stays `[api, web]`, and `trust-boundary` stays `true`.
- Update SPEC-006's Test map and History when built, and `docs/features.md` and `docs/architecture.md` (`tickets/script.rs`).
