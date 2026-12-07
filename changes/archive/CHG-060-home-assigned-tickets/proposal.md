# CHG-060: "Assigned to you" on Home for Agents

- Spec: SPEC-004 (Home portal), `touches: [web, api]` (unchanged; this change touches `web` only), `trust-boundary: false` (as SPEC-004 has always been; this change stays off the boundary because it adds no route, no query parameter, no response field, no input and no stored data: it sends a request an Agent can already send from the Ticket Queue's "Assigned to me" menu, `GET /api/tickets?tab=open&assignee=me&page=1`, whose scope and binding are SPEC-006's, AC-006-136). Adds AC-004-32 to AC-004-35. Modifies AC-004-15, AC-004-20, AC-004-21, AC-004-22 and AC-004-23. Modifies no other spec's criterion.
- Status: implemented. Touches no gated path (no `infra/`, no `.github/`, no IAM or secrets config, no Keycloak realm, no `compose.yaml` change), so the proposal and the build PR merge themselves once their checks pass. No new route, no migration, no new dependency (the rows, skeleton, buttons and links are existing components).
- Depends on: CHG-012 (Home's "My open tickets" and `HomeTicketRow`), CHG-014 (the desktop row), CHG-022 (Recent public tickets in the same slot signed out), CHG-032 (account types, for the E2E's fresh Agent), CHG-040 (the row's badge) and CHG-056 (`assignee=me` on `GET /api/tickets`, AC-006-136, "Assign to Me" on Ticket Detail and the queue's Assignee menu, AC-006-139), all merged. **Independent of CHG-058** (issue #186, the build of assignee notifications: it edits `notifications.rs`, `notifications/tests.rs`, `tickets/assign.rs`, `tickets/tests/assign.rs`, `account/erase.rs`, `account/export.rs`, `auth/tests/account.rs`, a new migration, `notifications-api.ts`, `NotificationsPage.tsx`, the bell, `legal-content.ts`, a new `e2e/assignee-notifications.spec.ts`, SPEC-014, SPEC-006, SPEC-003 and SPEC-011; this build edits none of those files). **Independent of CHG-059** (issue #188, the build of the queue's Assignee column: `tickets.rs`, `tickets/tests/public.rs`, a new `tickets/tests/queue_assignee.rs`, `tickets-api.ts` and its test, `TicketQueuePage.tsx` and its test, a new `e2e/queue-assignee.spec.ts` and SPEC-006; this build edits none of them, and reads `fetchTicketQueue` and `QueueItem` from `tickets-api.ts` as they are on `main`). **Independent of CHG-030** (PR #72), **CHG-031** (waits on #72), **CHG-034** (PR #78), PR #63, PR #116, issue #109 and the infra issues: it needs no cloud, no Keycloak change and no LLM call. The build can start from `main` now.
- Decisions: Q194 (My open tickets lists the account's own tickets), Q199 to Q201 (the desktop row), Q371 (Agent is self-serve), Q451 (axe in a change's own E2E file), Q538 to Q540 (self-assignment, what readers see, the Assignee menu), Q559 (CHG-059 left the assignee on Home out), and Q560 to Q564 (this change).

## Why
CHG-056 lets an Agent press "Assign to Me", and CHG-058 will tell them when the requester answers. But Home, the page every sign-in lands on, still shows an Agent only the tickets they filed themselves ("My open tickets", `mine=true`, Q194). The tickets they've taken on are two clicks away: open the Ticket Queue, choose "Assigned to me" in a menu. An Agent who held three tickets yesterday has to remember to look.

- **It's the Agent's front door.** Every help desk the site parodies opens an agent's home on "My work" or "Assigned to me". Home already does this for requesters; this gives Agents the same view of the tickets they're working.
- **It adds nothing new to know.** The list is exactly what the queue's "Assigned to me" shows the same Agent on the Open tab (AC-006-136, AC-006-139): same request, same scope, same rows. No route, parameter or field changes, so the change stays off the trust boundary.
- **It's contained and on no in-progress build's code.** One component, one line in `HomePage.tsx`, its tests and one E2E file. It shares no code file with the CHG-058 or CHG-059 builds, so all three can build at once.

**It's chosen over the other candidates (Q560).** The Moderation "edit" action finishes design-spec §5's Moderation row, but it changes another account's words, needs a revision record and a Content Policy line in `legal-content.ts` (which the CHG-058 build edits), and touches the export and erasure (which CHG-058 also edits), so its build would have to wait for CHG-058; it's the strongest candidate once CHG-058 merges. The search palette's gaps (Q496: badges on ticket options, a "/" shortcut, recent searches) are polish on a feature that works. The CHG-044 and CHG-045 leftovers (Q469: a notes-only Activity filter, a mark on the appeal card, note editing; Q474: "This didn't help" and vote counts) finish nothing approved. The design spec's §7 loading line ("Contacting the human…" on full-page loads over 1 s) is real but small, and the accessibility sweep found no gap to fix: every skeleton is stilled by `index.css`'s global `prefers-reduced-motion` rule, and the SLA meter already announces only threshold crossings (§8). Excluded as before: the app-side `acr`/`amr` check, anything needing PR #72, the infra issues, the "Generated" badge, assigning tickets to others, and streamed Agent replies (they need a product call, Q555).

## What changes and what doesn't
- **Changed:** a new `apps/web/src/pages/home/AssignedTickets.tsx` (the section) and its test; `apps/web/src/pages/HomePage.tsx` (the row's main column becomes one wrapper holding "My open tickets" and, for Agents, "Assigned to you"; `HumanStatus` keeps spanning the row when the wrapper is empty) and `HomePage.test.tsx`; `apps/web/src/pages/home/HumanStatus.tsx` (only its spanning class, if the build needs it, see Design); a new `apps/web/e2e/home-assigned.spec.ts`; SPEC-004.
- **Unchanged:** `GET /api/tickets` and everything in `apps/api`; `lib/tickets-api.ts` (`fetchTicketQueue` already takes `assignee`, CHG-056); `HomeTicketRow.tsx` and its badge rule (AC-004-29); "My open tickets", its request, copy and states (AC-004-10 to AC-004-13); "Recent public tickets"; "Human status"'s content; "Trending articles"; the chat banner; the Ticket Queue, its Assignee menu and its page; Ticket Detail; `e2e/home-row.spec.ts` and `e2e/a11y.spec.ts`.

## Delta (ADDED: SPEC-004 Home)

**The section (Q561)**
- **AC-004-32**: While the visitor is signed in and holds `employee` (an Agent, `useMe().roles`), Home shall show an "Assigned to you" section (H2) right after "My open tickets" and before "Human status". It contains:
  - the open count from `GET /api/tickets?tab=open&assignee=me&page=1`, as a caption in tabular figures ("2 open"), from `counts.open`
  - the 5 newest tickets from that response, newest first (the API's default order), each drawn by `HomeTicketRow` with the badge on (AC-004-11, AC-004-29): number, priority chip, summary link to `/tickets/:number`, state label with its one badge, created time. No assignee mark: every row is the reader's.
  - a "Go to Ticket Queue" link to `/tickets?assignee=me`, which opens the queue on the Open tab with "Assigned to me" chosen (AC-006-139), so it lists the same tickets

  For anyone else (signed out, sign-in status loading, a User, or a Moderator or Admin without `employee`) Home renders no "Assigned to you" section, heading or placeholder, and sends no `assignee` request. Home sends the request once per page load, with no polling; the section fetches it itself, so its Retry reloads only it.

**Its states (Q562)**
- **AC-004-33**: The section shall have its own states (§7):
  - **Loading:** 3 skeleton rows, `aria-hidden`, with a visually hidden status "Loading your assigned tickets…" and no shimmer under `prefers-reduced-motion`, as "My open tickets" has (AC-004-12)
  - **Empty:** "No tickets assigned to you. The humans are managing on their own, for now." and a secondary button "Find Unassigned Tickets" linking to `/tickets?assignee=none`
  - **Error:** "We couldn't load your assigned tickets." and "Check your connection and try again.", with a Retry button that refetches only this section
  - **`401`** (the session ended): the section disappears and shows no error, as AC-004-13

  The heading and the "Go to Ticket Queue" link show in every state but the `401`. The count shows once the list has loaded, empty included ("0 open"), and not while loading or on an error.

  Summaries and every other value render as React text only. A ticket whose text was deleted shows `DELETED_TEXT.ticketTitle`, as `HomeTicketRow` already does.

**The layout (Q562)**
- **AC-004-34**: The row's main column (AC-004-20) shall hold one wrapper with the tickets sections in DOM order, "My open tickets" then "Assigned to you", stacked with a `space-10` (40 px) gap at every width, the same gap the row uses below 1280 px. At 1280 px and up the wrapper is the left column and "Human status" stays in the 352 px rail, both top-aligned. When the wrapper renders nothing (both sections hidden by a `401`), "Human status" spans the full width, with no empty column or gap. Nothing reorders with CSS. `/` has no horizontal scroll at 390 or 1440 px for an Agent with both sections showing.

**The suite (Q563)**
- **AC-004-35** (E2E): The Playwright suite (`e2e/home-assigned.spec.ts`), at both viewports, shall:
  - with a fresh account created for the test (`createFreshAccount`, choosing Agent at first sign-in), so no other spec's assignments reach its list, open `/` and see "Assigned to you" with the empty state and "0 open"; follow "Find Unassigned Tickets" to `/tickets?assignee=none` with "Unassigned" chosen in the Assignee menu
  - sign in as `user` and file a ticket with a unique summary; as the fresh Agent, open it once it's published, press "Assign to Me", then open `/` and see the ticket under "Assigned to you", found by its summary, with "1 open"; and not under "My open tickets"
  - follow "Go to Ticket Queue" in "Assigned to you" to `/tickets?assignee=me`, see "Assigned to me" chosen and the ticket listed
  - at 1440, see "Assigned to you" start below "My open tickets" with the same left edge and width, and "Human status" start at or right of their right edge; at 390, see "My open tickets", "Assigned to you" and "Human status" stacked in that order; at both, the page's `scrollWidth` is no wider than the viewport
  - run axe on `/` with the section loaded, empty and with a row, in both themes
  - sign in as `user`, open `/`, and see no "Assigned to you" section
  - as the fresh Agent, press "Unassign" on the ticket, then delete the account (`deleteAccount`) in `finally`

  Axe runs in this file, not `e2e/a11y.spec.ts` (Q451).

## Delta (MODIFIED: SPEC-004 Home)
- **AC-004-15** (modified): "Human status" comes after the tickets sections that show ("My open tickets" and, for an Agent, "Assigned to you", or "Recent public tickets") and before "Trending articles". Its content is unchanged.
- **AC-004-20** (modified): the row's main column is the tickets-sections wrapper (AC-004-34), not "My open tickets" alone. The rail, gap and alignment are unchanged.
- **AC-004-21** (modified): below 1280 px the order is "My open tickets", "Assigned to you" (for an Agent), "Human status", then "Trending articles"; signed out, "Recent public tickets" comes first as before.
- **AC-004-22** (modified): "Human status" spans the full width only while no tickets section shows (sign-in status is loading, or a `401` has hidden every signed-in tickets section).
- **AC-004-23** (modified): the DOM order is "My open tickets", "Assigned to you" (for an Agent), "Human status", "Trending articles". The no-horizontal-scroll check also covers an Agent's Home with both tickets sections (AC-004-35).

## Design

```mermaid
flowchart LR
  H[Home /] --> M[My open tickets<br/>mine=true]
  H --> A[Assigned to you<br/>Agents only<br/>assignee=me]
  H --> S[Human status<br/>rail]
  A -- Go to Ticket Queue --> Q[/tickets?assignee=me]
  A -- empty: Find Unassigned Tickets --> U[/tickets?assignee=none]
  A -- row --> T[/tickets/:number]
```

- **Its own section, not a merged list.** An Agent can't take a ticket they filed (AC-006-132), so the two lists never share a ticket, and they answer different questions: "what am I waiting on" and "what is waiting on me". One list with a "role" column would need a second request merged on the client and a sort rule across them.
- **After "My open tickets", not before it.** "My open tickets" has held the first slot since CHG-012, and every existing Home criterion, test and E2E reads it there. Putting the new section second changes none of them, and keeps one rule for every role: the account's own tickets first. An Agent with nothing filed sees "My open tickets"' empty state, one short card, above their assignments.
- **Agents only, like the queue's menu.** AC-006-139 shows the Assignee menu only to `employee`; Home follows the same rule, so the section and its link never disagree. A Moderator or Admin without `employee` can't take tickets (AC-006-132). An account whose Agent was turned off still holds its tickets until it presses "Unassign" on each (AC-006-132's `release`), but sees neither the menu nor this section: that's CHG-056's rule, and widening it is left out (Q564).
- **The Open tab and the API's order.** Home's sections list open work; a resolved ticket an Agent still holds isn't work. Newest first is the queue's default and "My open tickets"' order, so "Go to Ticket Queue" opens on the same first five.
- **An empty state that points at work.** "Find Unassigned Tickets" opens the queue on `assignee=none`, the one view where an Agent finds something to take. The dry line is in the style guide's voice (§8); the button is verb-first Title Case.
- **The layout.** The row's first child becomes a wrapper (`flex flex-col gap-10`) that renders `MyOpenTickets` and, for an Agent, `AssignedTickets`. Today `HumanStatus` spans the row with `xl:only:col-span-full`, which a wrapper whose children both returned `null` would break (the wrapper is still a child). The build keeps the rule with the wrapper rendered only when `useMe()` has an account, `empty:hidden` on it, and `HumanStatus` also spanning when its previous sibling is empty (for example `xl:[:empty+&]:col-span-full`, which needs the wrapper to hold no text or comment nodes when both sections return `null`), or any equivalent that passes AC-004-34's lone-section tests. No section passes state to another.

## Security
`trust-boundary: false`. No route, parameter, field, input, query or stored data is added: Home sends a request the queue already sends for the same Agent, so no STRIDE category gains a new threat. The ones that touch the page:

| STRIDE | Threat | Mitigation | Test |
|---|---|---|---|
| Information disclosure | Home shows a reader tickets they couldn't already see, or another account's assignments | The section uses `assignee=me`, which the API binds to the session's own subject and ANDs after the reader's scope (AC-006-136); the rows are the ones the queue's "Assigned to me" shows the same reader; no subject or name is shown | `AssignedTickets.test.tsx`: `AC-004-32 asks for tab=open, assignee=me and page 1 only`; the existing `ac_006_136_me_never_lists_another_accounts_assignments` and `ac_006_136_assignee_only_narrows_every_scope` API tests |
| Information disclosure | A User's, Moderator's or signed-out Home probes `assignee=me` | The section renders, and the request is sent, only for `employee` | `HomePage.test.tsx`: `AC-004-32 a User, a Moderator without employee and a signed-out visitor send no assignee request` |
| Tampering | A crafted summary reaches the page as markup | Every value is React text through `HomeTicketRow` (AC-004-11) | `AssignedTickets.test.tsx`: `AC-004-33 a summary with markup renders as text` |
| Denial of service | The section adds load to the queue route | One request per Home load for Agents only, no polling; the route's existing limits apply | `AssignedTickets.test.tsx`: `AC-004-32 sends one request and no more` |

## Test plan
- **Web, unit** (`pages/home/AssignedTickets.test.tsx`, `pages/HomePage.test.tsx`): the request; the heading, count, rows, order, badge and link; each state, Retry and the `401`; markup as text; who sees it; the wrapper's layout classes, DOM order and the lone-section cases; axe in both themes at both widths.
- **E2E** (`e2e/home-assigned.spec.ts`): AC-004-35, with a fresh Agent account. The existing Home specs (`home.spec.ts`, `home-my-tickets.spec.ts`, `home-row.spec.ts`, `public-tickets.spec.ts`) open `/` signed out or as `user`, apart from `home-my-tickets.spec.ts`'s AC-004-14 `employee` test, which looks only inside "My open tickets": they pass unchanged.

| AC | Tests |
|---|---|
| AC-004-32 | `AssignedTickets.test.tsx`: `AC-004-32 asks for tab=open, assignee=me and page 1 only`, `AC-004-32 shows the heading, the open count and the 5 newest rows`, `AC-004-32 each row is a HomeTicketRow with its badge`, `AC-004-32 Go to Ticket Queue opens Assigned to me`, `AC-004-32 sends one request and no more`; `HomePage.test.tsx`: `AC-004-32 an Agent sees Assigned to you after My open tickets`, `AC-004-32 a User, a Moderator without employee and a signed-out visitor send no assignee request`, `AC-004-32 nothing while sign-in status is loading` |
| AC-004-33 | `AssignedTickets.test.tsx`: `AC-004-33 shows 3 skeleton rows and a hidden status while loading`, `AC-004-33 the empty state links to Unassigned and keeps the heading and 0 open`, `AC-004-33 the error state retries only this section`, `AC-004-33 a 401 hides the section with no error`, `AC-004-33 a summary with markup renders as text`, `AC-004-33 a deleted summary shows the deleted text`, `AC-004-33 has no axe violations` (each state, both themes, both widths) |
| AC-004-34 | `HomePage.test.tsx`: `AC-004-34 the main column holds My open tickets then Assigned to you`, `AC-004-34 Human status spans the row when both sections are hidden`, `AC-004-34 Human status stays in the rail when only Assigned to you shows`, `AC-004-34 nothing reorders with CSS` |
| AC-004-35 | `e2e/home-assigned.spec.ts`: `AC-004-35 an Agent with nothing assigned sees the empty state and finds Unassigned tickets`, `AC-004-35 a ticket the Agent takes shows under Assigned to you and in the queue`, `AC-004-35 the layout at both widths`, `AC-004-35 axe on Home with the section empty and with a row`, `AC-004-35 a User sees no Assigned to you`, at both viewports |
| AC-004-15, AC-004-20 to AC-004-23 | `HomePage.test.tsx`: the existing AC-004-15 and AC-004-20 to AC-004-23 tests, reworked only where they read the row's children: the main-column class assertions move from `MyOpenTickets`'s section to the wrapper, and `AC-004-22: when the list returns 401, …` asserts the wrapper empty and hidden and "Human status" spanning, instead of "Human status" as the row's only child (the loading test, with no wrapper rendered, is unchanged); plus the AC-004-34 tests; `e2e/home-row.spec.ts` (AC-004-24), unchanged and passing |

## Delta notes
- **SPEC-004:** a new section "Assigned to you (CHG-060)" at the end, with AC-004-32 to AC-004-35, a "Delta (MODIFIED)" list for AC-004-15 and AC-004-20 to AC-004-23, the design notes, the security table, the test map and an "Implementation (CHG-060)" line. The Scope's "In" adds "for an Agent, Assigned to you (CHG-060)". `decisions` adds Q560 to Q564. SPEC-006 isn't edited: AC-006-136 and AC-006-139 already say what the request returns and what the link opens.
- **Design spec:** §5's Home Portal row: "Key components" adds "Assigned to you (Agents)", and "Notes" adds "Agents also see Assigned to you, their open assigned tickets".
- **New:** `apps/web/src/pages/home/AssignedTickets.tsx` and its test, `apps/web/e2e/home-assigned.spec.ts`. **Changed:** `HomePage.tsx` and its test, and `home/HumanStatus.tsx` only if the spanning class moves there.
- **Copy:** "Assigned to you", "<n> open", "Go to Ticket Queue", "Loading your assigned tickets…", "No tickets assigned to you. The humans are managing on their own, for now.", "Find Unassigned Tickets", "We couldn't load your assigned tickets.", "Check your connection and try again.", "Retry".
- **`docs/features.md`:** CHG-060 moves to Shipped with the paths checked against the code. **`docs/architecture.md`:** no change (no new module or convention). **`docs/build-journal.md`:** the milestone.
- **Expected conflicts:** none in code with the CHG-058 or CHG-059 builds. Shared docs only: `docs/features.md` and the decision log (each adds its own rows; keep every change's status), and the design spec's §5 if another change edits the Home row. If the CHG-059 build merges first, `QueueItem` gains `assignee` and `assigneeName`; this build ignores them (every row is "You").

## What this leaves out (Q564)
The section for accounts whose Agent was turned off but still hold tickets; resolved or every-state assigned tickets; sorting the section by SLA, priority or age, or showing SLA timers; an assignee mark on Home's other rows (Q559); a count badge in the nav or on "Ticket Queue"; "Assign to Me" or "Unassign" from Home; tickets assigned to other Agents, or a team view; moving "Assigned to you" first or hiding "My open tickets" for Agents; remembering a collapsed section; polling or refreshing the section on a notification. Each is its own change.

## Needs Jon
Nothing to build, test or merge: this proposal and its build PR touch no gated path, so they merge themselves once their checks pass. No keys, cloud or Keycloak change. The build waits on no other PR.

Q560 to Q564 are logged 🟡 for you to override, in particular Q560 (Home's "Assigned to you" over the Moderation "edit" action, whose build would have to wait for CHG-058) and Q561 (the section comes after "My open tickets", not before it).
