# CHG-052: "Won't Do" on Ticket Detail

- Spec: SPEC-006 (Tickets), `touches: [api, web]`, `trust-boundary: true` (SPEC-006's, and this change sits on it: it changes who may write which state through CHG-050's `POST /api/tickets/:number/state`, the authorization table that route enforces). Adds AC-006-122 to AC-006-126. Modifies AC-006-113, AC-006-115 (one test's assertion only), AC-006-117, AC-006-119, AC-006-120 and AC-006-121. Modifies no SPEC-003, SPEC-011 or SPEC-014 criterion.
- Status: implemented. Touches no gated path (no `infra/`, no `.github/`, no IAM or secrets config, no Keycloak realm, no `compose.yaml` change), so the proposal and the build PR merge themselves once their checks pass. No new route, no migration, no new file outside the tests, no new dependency.
- Depends on: CHG-009 (Ticket Detail), CHG-010 and CHG-046 (the queue's tabs), CHG-017 (the script and the SLA meter), CHG-048 (the stepper) and CHG-050 (state actions, `ticket_state_change`, `state_targets` and `is_closed`), all merged. **Independent of CHG-051** (its build, issue #160, hasn't pushed a branch yet; it edits `main.rs`, `account/export.rs`, `account/erase.rs`, `auth/tests/account.rs`, `App.tsx`, `AppShell.tsx`, `legal-content.ts`, `e2e/a11y.spec.ts` and new notification files; this change edits none of them. Its feed reads `ticket_state_change` and shows `stateLabel(toState)`, so a "Won't Do" change shows up there as "An Agent changed INC… to Won't Do · Lovingly." with no edit on either side). **Independent of PR #159** (test tracing only), **CHG-030** (PR #72), **CHG-031** (waits on #72), **CHG-034** (PR #78), PR #63, PR #116 and the infra issues: it needs no cloud, no Keycloak change and no LLM call.
- Decisions: Q115 (state labels), Q116 (parody the genre), Q371 (Agent is self-serve), Q481 (Admins turn Agent off), Q487 and Q490 (the stepper and its off-path rule), Q499 to Q506 (state actions; Q500 and Q506 left `rejected` out), Q508 (state notifications), and Q516 to Q520 (this change).

## Why
CHG-050 lets an Agent move a ticket through every state in the style guide but one. `rejected` ("Denied · Obviously, or Won't Do · Lovingly", Q115) is in the database's `CHECK`s, the queue's Resolved tab already counts it (AC-006-13), and the stepper already has a rule for it (AC-006-109), but nothing can write it: Q500 kept it out because it had two labels, no stepper and no meaning yet, and Q506 named it as its own change.

- **It's the other half of closing a ticket.** Today an Agent who won't fix something can only call it "Resolved" or "Resolved (Allegedly)", which tells the requester it was fixed. Every help desk the parody copies (Q116) has a way to close a ticket without fixing it ("Won't Fix", "Declined", "Closed Incomplete"). The requester can still say "no, it isn't" with "Reopen", as on a resolved ticket.
- **It makes the last state label reachable.** "Won't Do · Lovingly" is one of the style guide's jokes, and the only state no ticket can show. It needs no new copy beyond the label and one caption.
- **It's small and contained.** One constant and one closed-state rule in the API, one label and one caption in the web app, and their tests. No new route, field, table, migration, policy text or export field: a change into `rejected` is a `ticket_state_change` row like any other, already exported (AC-003-41), anonymized on erasure (AC-003-45), covered by the Privacy Policy's "when you change a ticket's state" (AC-011-5) and, once CHG-051 ships, a state notification (Q508).
- **It shares no file with the CHG-051 build** or any open PR.

It's chosen over the other candidates (Q516). **Staff assignment**, which Q508 says staff notifications need, stores an assignee's subject, so it edits `account/export.rs`, `account/erase.rs` and `legal-content.ts`, three of the CHG-051 build's files, and its main payoff extends notifications; it follows CHG-051. **The theme toggle** (design-spec §4) sits in the top bar in `AppShell.tsx`, where the CHG-051 build adds the bell; it follows CHG-051 too. **Queue filters** by type, priority or state (Q433, Q479), **the CHG-044 and CHG-045 leftovers** (Q469, Q474) and the avatar menu's Profile and Settings items are refinements or unspecced screens with no broken or unreachable behavior behind them. **Issue #109**'s two Low items are a `fix:` PR, not a change, and its index waits on #85. Attachments and cookieless analytics (PR #72), the "Generated" badge, the app-side `acr`/`amr` check (CHG-031), notification extensions (CHG-051 first) and the infra follow-ups (#73, #75, #79, #85) wait on other work.

## What changes and what doesn't
- **Changed:** `apps/api/src/tickets/state.rs` (`rejected` as the Agent's last target from an open state, and the doc comment), `apps/api/src/tickets/script.rs` (`is_closed` includes `rejected`); `apps/web/src/lib/tickets-api.ts` (the `rejected` label), `apps/web/src/pages/ticket/SlaMeter.tsx` (a `state` prop and the closed caption), `apps/web/src/pages/TicketPage.tsx` (passes `state`); their tests; `apps/web/e2e/ticket-state.spec.ts`.
- **Unchanged:** the route, its check order, statuses, messages and limits (AC-006-115); who is an Agent or a requester (AC-006-112); `GET`'s fields and who gets them (AC-006-114); the stored row and its constraints (AC-006-116); the queue's query, tabs and counts (the Resolved tab already holds `rejected`, AC-006-13); Home's "My open tickets" (it reads the Open tab); the stepper (AC-006-109 already draws none for `rejected`); Activity's entry shape (AC-006-118); `StateActions.tsx` (its select and buttons already render any target and give a closed ticket "Reopen"); moderation (its own `rejected` moderation status and "Not approved" label are unrelated); export, erasure and the Privacy Policy; demo and generated tickets.

## Delta (ADDED: SPEC-006 Tickets)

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

## Delta (MODIFIED)
- **AC-006-113** (modified): the table and its notes follow AC-006-122: an Agent's open targets end with `rejected`; "closed" is `resolved`, `resolved_disputed` and `rejected`; "No one moves a ticket to `new` or `rejected`" becomes "No one moves a ticket to `new`, and only an Agent moves one to `rejected`"; "From `rejected` or any state not named here, the list is empty" becomes "From any state not named here, the list is empty".
- **AC-006-115** (modified): unchanged in rule (the route enforces `state_targets`), but its test `ac_006_115_new_rejected_and_unknown_are_refused` (`tickets/tests/state.rs`) sends an Agent's `new` → `rejected` and expects `409`, which AC-006-122 makes a `200`. The build drops `rejected` from that loop (keeping `new`, `reopened` and `scheduled` as `409` and the unknown string as `400`) and renames it `ac_006_115_new_and_unknown_are_refused`. SPEC-006's CHG-050 security table, whose Tampering row names that test and says anyone can't set `rejected`, gets the new name and "anyone sets `new`, a requester sets `rejected`". The `rejected` refusals move to `ac_006_122_requester_cant_set_rejected` and `ac_006_122_rejected_from_closed_is_409`.
- **AC-006-117** (modified): closed spans and `sla.stopped` also cover `rejected` (AC-006-123).
- **AC-006-119** (modified): the stopped caption depends on the state (AC-006-125).
- **AC-006-120** (modified): unchanged in rule; the Agent's select gains the "Won't Do · Lovingly" option last, and a `rejected` ticket gets "Reopen" like any closed one.
- **AC-006-121** (modified): unchanged; AC-006-126 adds its own test to the same spec file.

## Design

```mermaid
flowchart LR
  agent["Agent on an open ticket"] -- "select: Won't Do · Lovingly" --> post["POST /api/tickets/:number/state (unchanged)"]
  post -- "state_targets: rejected is the Agent's last open target" --> row["ticket.state = rejected; ticket_state_change row"]
  row --> closed["is_closed: SLA frozen, sla.stopped"]
  row --> tab["Resolved tab (already counts rejected)"]
  row --> label["stateLabel: Won't Do · Lovingly (badge, Activity, queue, palette)"]
  closed --> reopen["Agent or requester: Reopen"]
```

- **Agents only.** "Won't Do" is the help desk declining the work; a requester who no longer needs it already has "Mark Resolved". Agents get it from every open state, like "Resolved", because declining is a judgment made at any point, not a step on a path, and on every type, because every type can be declined.
- **A closed state, reopenable.** `rejected` is already in the Resolved tab and off the open counts (AC-006-13), so treating it as closed everywhere else (the SLA, the targets) keeps the queue, the meter and the actions agreeing. The requester can "Reopen" a declined ticket as they can a resolved one: that's their one way to say "no, it isn't", and it's the same answer to a self-serve Agent declining tickets in bulk (Q517).
- **One label, "Won't Do · Lovingly".** The style guide offers two. `stateLabel` takes only the state, and the badge, Activity, the queue, the palette and CHG-051's notifications all call it, so a per-type label would change its signature under the CHG-051 build. "Won't Do" reads right on all four types (a declined Incident, Request, Problem or Change), and "Lovingly" carries the joke; "Denied · Obviously" fits only a Request or Change. One label also keeps "State changed: In Progress → Won't Do · Lovingly." the same on every ticket.
- **No stepper for it.** CHG-048 kept `rejected` off the five steps because it ends a ticket off the path (Q487, Q490), and that's still true: drawing it as step 5 would mark Triaged, In Progress and the waiting step "completed" on a ticket that was declined while new. The badge, Activity and the stopped meter say it. The page already renders no stepper for it, so nothing in `StateStepper.tsx` changes.
- **"SLA stopped: ticket closed."** The meter's current caption would say "ticket resolved" on a ticket that wasn't. "Closed" is plain, true for the state, and doesn't repeat the joke label in a status caption (style guide §3). The meter needs the state to choose, and `TicketPage.tsx` already has it.
- **No note, as Q501.** An Agent who wants to say why writes a reply (moderated) or an internal note (staff only), which already exist.

## Security
`trust-boundary: true`: it widens what one role may write through an existing authorization table.

| STRIDE | Threat | Mitigation | Test |
|---|---|---|---|
| Spoofing | A cross-site page makes a signed-in Agent's browser close tickets as "Won't Do" | Unchanged: same-origin `Origin` first (AC-006-115 step 1) | `tickets/tests/state.rs`: `ac_006_115_cross_origin_is_403_before_anything_else` (existing) |
| Tampering | A requester declines their own ticket, an Agent sets `rejected` on a closed ticket, or anyone sets `new` | `state_targets` gives `rejected` only to an Agent and only from an open state; step 12 checks `to` against it under the row lock | `tickets/state.rs`: `ac_006_122_only_agents_get_rejected_and_only_from_open`, `ac_006_122_targets_for_every_state_type_and_capacity`; `tickets/tests/state.rs`: `ac_006_122_requester_cant_set_rejected`, `ac_006_122_rejected_from_closed_is_409` |
| Repudiation | An Agent denies declining a ticket | Unchanged: the change row stores actor, capacity and time; Moderators and Admins see the name | `tickets/tests/state.rs`: `ac_006_122_agent_sets_rejected_and_the_row_records_it` |
| Information disclosure | The new label or caption reveals anything beyond the state | None new: the label replaces a raw state string the reader already gets; no field, name or subject is added | `lib/tickets-api.test.ts`: `AC-006-124 rejected has its label` |
| Denial of service | A self-serve Agent declines many real tickets to bury them | Unchanged limits (30 per account per hour, 100 per ticket for each role, AC-006-115); each is one "Reopen" away for the requester; the Admin lever (CHG-047) | `tickets/tests/state.rs`: `ac_006_122_requester_reopens_a_rejected_ticket`, `ac_006_115_thirty_per_hour_then_429` (existing) |
| Elevation of privilege | A User, a Moderator or Admin without `employee`, or an Agent on their own ticket declines it | Unchanged: `capacity` (AC-006-112); an Agent on their own ticket is its requester and gets no `rejected` | `tickets/tests/state.rs`: `ac_006_122_agent_on_own_ticket_cant_set_rejected`, `ac_006_115_user_moderator_and_admin_are_403` (existing) |

**Accepted:** as for CHG-050, a self-serve Agent can close up to 30 real tickets an hour, now as "Won't Do" as well as "Resolved", before an Admin turns Agent off. The requester can reopen each, and the actor is named to Moderators and Admins.

## Test plan
- **API** (`tickets/state.rs` unit tests, `tickets/script.rs` unit tests, `tickets/tests/state.rs`): the full target table for every state, type and capacity with `rejected`; `rejected` closed for targets and the SLA; the route end to end for an Agent, a requester, an Agent on their own ticket and a closed ticket; `GET`'s `stateTargets` per reader on a `rejected` ticket; the queue tab.
- **Web** (`lib/tickets-api.test.ts`, `SlaMeter.test.tsx`, `StateActions.test.tsx`, `TicketActivity.test.tsx`): the label, the caption, the select option and the "Reopen" button, the Activity entry, axe in both themes at both widths.
- **E2E** (`e2e/ticket-state.spec.ts`): AC-006-126.

| AC | Tests |
|---|---|
| AC-006-122 | `tickets/state.rs`: `ac_006_122_only_agents_get_rejected_and_only_from_open`, `ac_006_122_targets_for_every_state_type_and_capacity` (replaces `ac_006_113_targets_for_every_state_type_and_capacity`), `ac_006_122_rejected_is_closed` (replaces `ac_006_113_rejected_and_unknown_have_no_targets`, keeping its unknown-state case), `ac_006_113_never_new_or_rejected` renamed `ac_006_113_never_new`, and `ac_006_115_new_rejected_and_unknown_are_refused` renamed `ac_006_115_new_and_unknown_are_refused` with `rejected` dropped from its loop (see AC-006-115 under Delta (MODIFIED)); `tickets/tests/state.rs`: `ac_006_122_agent_sets_rejected_and_the_row_records_it`, `ac_006_122_requester_cant_set_rejected`, `ac_006_122_agent_on_own_ticket_cant_set_rejected`, `ac_006_122_rejected_from_closed_is_409`, `ac_006_122_requester_reopens_a_rejected_ticket`, `ac_006_122_get_offers_reopen_on_a_rejected_ticket`, `ac_006_122_rejected_is_on_the_resolved_tab` |
| AC-006-123 | `tickets/script.rs`: `ac_006_123_rejected_is_a_closed_span`, `ac_006_123_stopped_while_rejected`, `ac_006_123_reopened_after_rejected_resumes` |
| AC-006-124 | `lib/tickets-api.test.ts`: `AC-006-124 rejected has its label`, `AC-006-124 stateSteps still has no stepper for rejected`; `StateActions.test.tsx`: `AC-006-124 an Agent's select ends with Won't Do`, `AC-006-124 a rejected ticket gets Reopen`; `TicketActivity.test.tsx`: `AC-006-124 a change to rejected shows its label` |
| AC-006-125 | `SlaMeter.test.tsx`: `AC-006-125 a stopped rejected meter says ticket closed`, `AC-006-125 a stopped resolved meter still says ticket resolved`, `AC-006-125 has no axe violations` (both themes) |
| AC-006-126 | `e2e/ticket-state.spec.ts`: `AC-006-126 an Agent closes a ticket as Won't Do and the requester reopens it`, with axe in both themes at both viewports |
| AC-006-113, -115, -117, -119, -120, -121 | the existing tests, updated where they assert `rejected` has no targets or is refused (the AC-006-113 unit tests and `ac_006_115_new_and_unknown_are_refused`, above) or the stopped caption, plus the tests above |

## Delta notes
- **SPEC-006:** a new section "Won't Do (CHG-052)" at the end, after CHG-050's section, with these criteria, the design notes, the security table, the test map and a "Modified" list. AC-006-113's table and notes in CHG-050's section get a "Modified by CHG-052" pointer, and its security table's Tampering row names `ac_006_115_new_and_unknown_are_refused` and reads "anyone sets `new`, a requester sets `rejected`" (AC-006-115 above). `touches` stays `[api, web, db]`; `trust-boundary` stays `true`. `decisions` adds Q516 to Q520.
- **Changed:** `apps/api/src/tickets/state.rs`, `apps/api/src/tickets/script.rs`, `apps/api/src/tickets/tests/state.rs`, `apps/web/src/lib/tickets-api.ts` and its test, `apps/web/src/pages/ticket/SlaMeter.tsx` and its test, `apps/web/src/pages/TicketPage.tsx`, `apps/web/src/pages/ticket/StateActions.test.tsx`, `apps/web/src/pages/ticket/TicketActivity.test.tsx`, `apps/web/e2e/ticket-state.spec.ts`. **New:** none.
- **Copy:** "Won't Do · Lovingly" (the style guide's label) and "SLA stopped: ticket closed." Everything else is CHG-050's.
- **`docs/features.md`:** CHG-052 moves to Shipped with the paths checked against the code. **`docs/architecture.md`:** no change (no route or table). **`docs/build-journal.md`:** the milestone.
- **Expected conflicts:** none in code. This PR and the build may meet the CHG-051 build in `docs/features.md` and `docs/discovery/decision-log.md` (rows after Q515) and `docs/build-journal.md`; keep both sides and every change's Shipped status.

## What this leaves out (Q520)
"Denied · Obviously" or any per-type label for `rejected`; a stepper or a sixth step for it; a requester withdrawing or declining their own ticket; a reason, note or canned response with "Won't Do"; a separate "Won't Do" tab, count or filter in the Ticket Queue; moving a `rejected` ticket straight to `resolved`; a time limit on reopening a declined ticket; telling the requester beyond CHG-051's state notification; "Won't Do" on demo or generated tickets; any change to moderation's own `rejected` status. Each is its own change.

## Needs Jon
Nothing to build, test or merge: this proposal and its build PR touch no gated path, so they merge themselves once their checks pass. No keys, cloud or Keycloak change.

Q516 to Q520 are logged 🟡 for you to override, in particular Q517 (Agents only, from any open state, and the requester can reopen) and Q518 (one label, "Won't Do · Lovingly", for every type, and no stepper).
