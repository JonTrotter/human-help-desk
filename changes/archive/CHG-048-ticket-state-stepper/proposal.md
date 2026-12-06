# CHG-048: A state stepper on Ticket Detail

- Spec: SPEC-006 (Tickets), `touches: [web]`, `trust-boundary: true` (set since CHG-010; this change doesn't sit on it: it adds no route, parameter, field or storage, and it draws only the `state` every reader of the ticket already gets in `GET /api/tickets/:number` and already sees in the state badge). Adds AC-006-109 to AC-006-111. Modifies AC-006-9 and AC-006-36.
- Status: implemented. Touches no gated path (no `infra/`, no `.github/`, no IAM or secrets config, no Keycloak realm, no `compose.yaml` change), so the proposal and the build PR merge themselves once their checks pass. No API change, no migration, no new route and no new field in any response.
- Depends on: CHG-009 (Ticket Detail), CHG-017 (the scripted state, AC-006-34) and CHG-022 (signed-out Ticket Detail for public tickets), all merged. **Independent of CHG-047** (PR #138, open: it edits `apps/api/src/auth.rs`, the account and admin routes, `AppShell.tsx`, `App.tsx`, `legal-content.ts`, SPEC-002, SPEC-003 and SPEC-011; this change edits none of them). **Independent of CHG-030** (PR #72, open), **CHG-031** (specced, waits on #72), **CHG-034** (PR #78, open: it edits AC-011-5, which this change doesn't touch), PR #63, PR #116 and the infra issues: it needs no cloud, no Keycloak change and no LLM call. No open PR edits `apps/web/src/pages/TicketPage.tsx`, `apps/web/src/lib/tickets-api.ts` or SPEC-006.
- Decisions: Q115 (the deadpan state labels), Q116 (parody the genre), Q206 (Activity oldest first), Q213 and Q214 (CHG-017's scripted path and where the scripted state shows), and Q486 to Q490 (this change).

## Why
The design spec's Ticket Detail (§5) is "Breadcrumb, ID, H1, badges, actions, state stepper, SLA meter, description, Details panel, Activity", §6.1 says "The stepper shows the canonical path: New → Triaged → In Progress → (waiting state) → Resolved", and §11 lists "Stepper Step" in the component inventory. CHG-009 built the header and Details, CHG-015 Activity, CHG-017 the scripted state and the SLA meter, CHG-022 the signed-out view, and the stepper is the one piece of the approved Ticket Detail design still missing. SPEC-006's Scope lists "the state stepper" as out, and no earlier round weighed it.

- **It's how help desks show a ticket.** Every help desk the site parodies (Q116) puts the workflow above the description, so a requester sees where the ticket is and how far it has to go. Today the state is one badge among three, and nothing says that "Awaiting Human Feelings" comes after "In Progress" and before "Resolved".
- **It carries the joke.** CHG-017 moves every ticket through New, Triaged, In Progress and Awaiting Human Feelings over its first two hours, and then the script stops (AC-006-31: it never reaches Resolved). A row of steps with "Resolved" always ahead and never reached says that in one glance, in the deadpan voice the style guide wants (Q115), without a new line of copy.
- **It reaches every reader.** Every ticket page shows it: the author, staff, and signed out on every public ticket, including the 12 demo tickets (CHG-024), most of which are already at Awaiting Human Feelings.
- **It's small and contained.** It's web only and reads one field the page already has. No API, migration, route, Privacy Policy or Keycloak change, and no file shared with any open PR.

It's chosen over the other candidates (Q486). Staff state actions (SPEC-006's other "Out" item next to the stepper) would make tickets resolvable, but they need a decision on who may change a state now that Agent is self-serve (Q371), they should follow the Admin lever CHG-047 adds (PR #138, not yet merged), and they'd edit `auth.rs`, which #138 edits. Global search with the Ctrl/⌘ K palette and Notifications live in the top bar, `AppShell.tsx`, which #138 edits, and each needs a new API. Attachments need file storage, scanning and image moderation, so a cloud bucket (PR #72). Cookieless analytics (Q154) still has no vendor and no production traffic before PR #72, and it changes the Privacy Policy (`legal-content.ts`, SPEC-011), which #138 edits. The CHG-044, CHG-045 and CHG-046 leftovers (Q469, Q474, Q479) are refinements; issue #109's last items wait on scale and the AWS edge (#85). The "Generated" badge, the app-side `acr`/`amr` check and the infra follow-ups (#73, #75, #79, #85) wait on other work.

## What changes and what doesn't
- **Changed:** `apps/web/src/lib/tickets-api.ts` (`stateSteps`, a pure function from a state to the five steps or `null`), a new `apps/web/src/pages/ticket/StateStepper.tsx`, `apps/web/src/pages/TicketPage.tsx` (renders it after the moderation note, before the SLA meter and description), their tests; `apps/web/e2e/ticket-events.spec.ts`.
- **Unchanged:** the API, `GET /api/tickets/:number` and every field in it; the scripted state and its rules (AC-006-30 to AC-006-34); the state badge (AC-006-9 still shows it); the SLA meter's content and behavior (AC-006-36, AC-006-37); Activity and its "State changed" entries (AC-006-35); the Ticket Queue and Home, which show no stepper; the database; the Privacy Policy (nothing new is stored or sent).

## Delta (ADDED: SPEC-006 Tickets)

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

## Delta (MODIFIED: SPEC-006 Tickets)
- **AC-006-9** (modified): the page also shows the state stepper (AC-006-109, AC-006-110) after the badges and the moderation note or caption.
- **AC-006-36** (modified): below 1280px the SLA meter comes after the state stepper, which ends the ticket header, and before the description. From 1280px it's unchanged.

## Design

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

## Security
`trust-boundary: true` for SPEC-006, but this change doesn't sit on it: no route, parameter, field or storage is added, and the API isn't touched.

| STRIDE | Threat | Mitigation | Test |
|---|---|---|---|
| Information disclosure | The stepper tells a reader more than the ticket already does: a future step's time, the script's schedule, or a state from outside the reader's view | It reads only `state`, which the same reader already gets and sees in the badge; the five steps and their labels are the same fixed path for every ticket; it never reads `events` or `sla` and shows no times (AC-006-109) | `lib/tickets-api.test.ts`: `AC-006-109 stateSteps depends on the state alone`; `StateStepper.test.tsx`: `AC-006-109 shows no times` |
| Tampering | An unexpected `state` string (a newer server, or a bad response) is drawn as a step or rendered as markup | `stateSteps` looks the state up in a fixed table and returns `null` for anything else, so the stepper isn't rendered; labels are React text from the fixed table, never the raw string (AC-006-109) | `lib/tickets-api.test.ts`: `AC-006-109 rejected and unknown states have no steps`; `StateStepper.test.tsx`: `AC-006-109 an unknown state renders nothing` |

Spoofing, repudiation, denial of service and elevation of privilege: unchanged. The read check (AC-006-6), the `404` for unreadable tickets, `Cache-Control: no-store` and `Vary: Cookie` are untouched, and the page makes no new request.

## Test plan
- **Web** (`lib/tickets-api.test.ts`, `pages/ticket/StateStepper.test.tsx`, `pages/NewTicketPage.test.tsx`, where Ticket Detail's tests live): the mapping for every state in the style guide, `rejected` and unknown states, labels, statuses and `aria-current`, the visually hidden status text, no times, the row and stacked layouts, the placement after the moderation note and before the SLA meter, and axe in both themes at both widths.
- **E2E** (`e2e/ticket-events.spec.ts`): AC-006-111.
- **API:** none; the API doesn't change, and the existing AC-006-34 tests keep the reported state honest.

| AC | Tests |
|---|---|
| AC-006-109 | `lib/tickets-api.test.ts`: `AC-006-109 each state maps to its current step`, `AC-006-109 waiting and resolved steps take the state's label`, `AC-006-109 rejected and unknown states have no steps`, `AC-006-109 stateSteps depends on the state alone`; `StateStepper.test.tsx`: `AC-006-109 renders five steps with completed, current and not started`, `AC-006-109 an unknown state renders nothing`, `AC-006-109 shows no times`; `NewTicketPage.test.tsx`: `AC-006-109 the stepper shows signed out and on a ticket with deleted text` |
| AC-006-110 | `StateStepper.test.tsx`: `AC-006-110 is an ordered list named Ticket progress`, `AC-006-110 the current step has aria-current and each step its hidden status`, `AC-006-110 markers differ by shape and are hidden from assistive tech`, `AC-006-110 is a row from 1024px and a stack below`, `AC-006-110 nothing in it is focusable`, `AC-006-110 has no axe violations` (both themes, both widths); `NewTicketPage.test.tsx`: `AC-006-110 the stepper sits after the moderation note and before the SLA meter` |
| AC-006-111 | `e2e/ticket-events.spec.ts`: `AC-006-111 a new ticket is at New and a demo ticket awaits human feelings`, with axe in both themes at both viewports |
| AC-006-9 | the existing `AC-006-9` tests in `NewTicketPage.test.tsx`, unchanged; the AC-006-110 placement test |
| AC-006-36 | the existing `TicketActivity.test.tsx` test that the SLA meter comes before the description and Details, unchanged; the AC-006-110 placement test |

## Delta notes
- **SPEC-006:** a new section "State stepper (CHG-048)" at the end, after CHG-046's section, with these criteria, the design notes, the security table and the test map, and a "Modified" list. The Scope's "In" names the state stepper on Ticket Detail; its "Out" drops "the state stepper" and keeps "staff state actions". `touches` stays `[api, web, db]`; `trust-boundary` stays `true`. `decisions` adds Q486 to Q490.
- **Changed:** `apps/web/src/lib/tickets-api.ts`, `apps/web/src/lib/tickets-api.test.ts`, `apps/web/src/pages/ticket/StateStepper.tsx` (new), `apps/web/src/pages/ticket/StateStepper.test.tsx` (new), `apps/web/src/pages/TicketPage.tsx`, `apps/web/src/pages/NewTicketPage.test.tsx`, `apps/web/e2e/ticket-events.spec.ts`.
- **Copy:** "Ticket progress", ", completed", ", current", ", not started". The step labels are the style guide's existing state labels; no new jokes.
- **`docs/features.md`:** CHG-048 moves to Shipped with the paths checked against the code. **`docs/build-journal.md`:** the milestone.

## What this leaves out (Q490)
Times or durations on steps; a step history with every state the ticket passed through; a stepper for `rejected` or a separate path per ticket type; clickable steps or any state change from the stepper (staff state actions are their own change); the stepper on the Ticket Queue, Ticket Cards or Home; showing how long until the script's next step; animation between steps; adding `rejected`'s label to `stateLabel`. Each is its own change.

## Needs Jon
Nothing to build, test or merge: this proposal and its build PR touch no gated path, so they merge themselves once their checks pass. No keys, cloud or Keycloak change.

Q486 to Q490 are logged 🟡 for you to override, in particular Q486 (the state stepper next, over staff state actions, global search, notifications, attachments, cookieless analytics and the CHG-044 to CHG-046 leftovers) and Q487 (the canonical path from `state` alone, with no times and no stepper for `rejected`).
