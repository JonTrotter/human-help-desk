# CHG-065: Badges on the search palette's ticket options

- Spec: SPEC-002 (Accessibility and end-to-end quality), `touches: [web, api]` (unchanged; this change touches `web` only), `trust-boundary: false` (as SPEC-002 has always been; this change stays off the boundary because it adds no route, no request, no query parameter, no response field, no input and no stored data: it shows three fields `GET /api/tickets` already sends the same reader, in the same response the palette already reads, Q593). Adds AC-002-47 to AC-002-49, after CHG-064's AC-002-43 to AC-002-46. Modifies AC-002-23 and AC-002-25.
- Status: implemented. Touches no gated path (no `infra/`, no `.github/`, no IAM or secrets config, no Keycloak realm, no `compose.yaml` change), so the proposal and the build PR merge themselves once their checks pass. No new route, no migration, no new dependency.
- Depends on: CHG-049 (the search palette), CHG-010 (the queue's priority chip), CHG-037 (the "Public" badge), CHG-038 (each queue item's `moderation` and the one-badge rule) and CHG-040 (the shared `StateWithBadge` in `pages/ticket/TicketBadge.tsx`), all merged. **Independent of CHG-061** (PR #203): that build edits `moderation*`, `tickets.rs`, `tickets/replies.rs`, `account/*`, a migration, `moderation-api.ts`, `notifications-api.ts`, `tickets-api.ts`, `legal-content.ts`, the Moderation, Notifications, Ticket Detail and Submit a Ticket pages and tests, `pages/ticket/AppealForm.tsx`, `ModeratorEditNote.tsx`, `TicketActivity.tsx` and their tests, the appeal card and `e2e/moderation-edit.spec.ts`; this build edits none of them. It *imports* `tickets-api.ts` (`PRIORITY_LABELS`, `PRIORITY_BADGE`, as `SearchPalette.tsx` already imports `stateLabel` and `DELETED_TEXT` from it) and `pages/ticket/TicketBadge.tsx` (`StateWithBadge`), and PR #203 changes neither export. **Independent of PR #209** (issue #208): that PR edits `AppShell.tsx`, `ServerErrorPage.tsx`, `components/app/error-page-context.ts`, their tests and `SettingsPage.test.tsx`; this build edits none of them, and needs no change to how the shell opens the palette (it reads "signed in" from the `roles` prop the shell already passes, Q593). **Independent of CHG-063** (`changes/CHG-063-loading-line/`): that build edits the pages' waiting states (`TicketQueuePage.tsx` among them), `components/app/LoadingLine.tsx`, `pages/loading-line.test.tsx` and `e2e/loading-line.spec.ts`, and leaves the search palette unchanged by name; this build edits none of those, which is why it doesn't move the queue's `PriorityChip` out of `TicketQueuePage.tsx` (Q593). **Independent of CHG-030** (PR #72), **CHG-031** (waits on #72), **CHG-034** (PR #78), PR #63, PR #116, issue #109 and the infra issues: it needs no cloud, no Keycloak change and no LLM call. The build can start from `main` now.
- Decisions: Q431 (the "Public" badge), Q435 and Q436 (the queue's `moderation` field and badges), Q443 to Q446 (the same badges on Home), Q451 (axe in a change's own E2E file), Q493 to Q496 (the palette, and Q496's "badges on ticket options" left out of CHG-049), Q585 (this change named the runner-up), and Q592 to Q595 (this change).

## Why
The palette's ticket options show the summary, the number and the state ("INC0001234 · New"), and nothing else (AC-002-23). Everywhere else a ticket appears in a list, it shows more: the Ticket Queue's rows and cards and Home's rows show a priority chip, and, signed in, at most one badge after the state ("Public", or the moderation badge "Checking", "Pending review" or "Not approved", AC-006-90, AC-006-95, AC-004-29). The palette is the one list that drops them, so the same ticket reads differently depending on where you find it.

- **A held or rejected ticket looks fine in the palette.** An author who searches for their own ticket sees it listed like any other, with no hint that nobody but a Moderator can read it yet, or that it wasn't approved and can be appealed. The queue and Home have said so since CHG-038 and CHG-040; CHG-049 left the palette out (Q496).
- **A public ticket looks private.** Signed in, the queue marks public tickets; the palette doesn't, so a reader can't tell from the results which ticket anyone can see.
- **Priority is what an Agent scans for.** Searching "printer" and getting five tickets, the P1 is the one to open first. The queue shows it at a glance; the palette makes the Agent open each one.
- **It costs nothing on the wire.** `GET /api/tickets` already sends `priority`, `isPublic` and `moderation` for every item, under the reader's own scope (AC-006-93, AC-006-94), and the palette already reads that response. The build shows what it already has, with the queue's own words, rule and component.
- **It's independent of everything in flight.** The work is in `components/app/SearchPalette.tsx`, its test file and one new E2E file. None of those is in PR #203, PR #209 or CHG-063's build. The pipeline is otherwise waiting on Jon, and this build can run now.

**It's chosen over the other candidates (Q592).** Q585 named it the runner-up, buildable now. The other candidates haven't moved: the palette's other gaps (Q496) collide with in-flight work (the "/" shortcut edits `AppShell.tsx` with PR #209, recent searches edit `legal-content.ts` with PR #203); the Admin area's next pieces (Q485: a deletion-requests page, finding an account) need a product call and touch `account/erase.rs` with PR #203; KB improvements land in the KB pages CHG-063 edits, and KB vote counts and "This didn't help" (Q474) finish nothing approved; the CHG-044 leftovers (Q469) are in Ticket Detail's Activity and the appeal card, PR #203's files; issue #109's last items wait on scale or on the AWS edge; Built by Bots (CHG-011) waits on a gated CI change. No API-only hardening item is open outside those. Excluded as before: the app-side `acr`/`amr` check, anything needing PR #72, the infra issues, the "Generated" badge, assigning tickets to others, and streamed Agent replies.

## What changes and what doesn't
- **Changed:** `apps/web/src/components/app/SearchPalette.tsx` (a ticket option's second line: the number, a priority chip, and the state label with its one badge through `StateWithBadge`); `apps/web/src/components/app/SearchPalette.test.tsx` (new `AC-002-47` and `AC-002-48` tests; the existing tests unchanged); a new `apps/web/e2e/search-palette-badges.spec.ts`; SPEC-002.
- **Unchanged:** the palette's groups, order, limits, requests, debounce, keyboard model, status message, focus return, layout and what it keeps (AC-002-22 to AC-002-26, apart from the two modified sentences); the main text of every option (the summary, or "Ticket text deleted"); the Knowledge Base, Bots, Pages and "See all" options; `lib/site-search.ts`; `lib/tickets-api.ts` and `pages/ticket/TicketBadge.tsx` (imported, not edited); `TicketQueuePage.tsx` and its private `PriorityChip`; `HomeTicketRow.tsx`; `AppShell.tsx`; `e2e/global-search.spec.ts` (its option lookups use a number or summary in a regular expression, which still match); the API.

## Delta (ADDED: SPEC-002 Accessibility and end-to-end quality)

**What a ticket option shows (Q593)**
- **AC-002-47**: Each ticket option in the palette's "Tickets" group (not "See all matching tickets") shall show, under its main text, in this order:
  - the ticket's number
  - a priority chip: the priority code in Mono and its label (`P1 Critical`, `P2 High`, `P3 Moderate`, `P4 Low`, from `PRIORITY_LABELS`), as the Ticket Queue shows it (AC-006-15), for every reader, signed in or out; an item whose `priority` isn't one of the four shows no chip
  - the state's label (`stateLabel`), as today
  - while the reader is signed in, at most one badge right after the state label, by the queue's rule (AC-006-90, AC-006-95, AC-004-29): if the item's `moderation` is `pending`, `held` or `rejected`, the neutral moderation badge with `MODERATION_LABEL`'s words ("Checking", "Pending review", "Not approved", AC-009-18); otherwise, if `isPublic` is `true`, the "Public" badge; otherwise none. Never both. A missing or unknown `moderation` reads as `published`.

  "Signed in" is the `roles` the shell passes the palette being defined (AC-002-23's `navFor` input): signed out, or while sign-in status is loading, it's `undefined` and no badge shows, as in the queue (every ticket a signed-out reader can find is public and published). The badges are `StateWithBadge` from `pages/ticket/TicketBadge.tsx`, the queue's and Home's own component, so the three can't disagree. A deleted ticket (`contentDeleted`, AC-009-38) shows its chip, state and badge like any other. The values come from the `GET /api/tickets` response the palette already reads (AC-002-23); no request, field or parameter is added.

**How it looks (Q593)**
- **AC-002-48**: A ticket option's second line shall be a row that wraps (`flex flex-wrap items-center`, `gap-x-2 gap-y-1`), in `text-small text-muted-foreground`:
  - the number and the state label keep AC-002-25's `text-small text-muted-foreground`; the chip is the queue's (`rounded-full px-2 py-0.5 text-caption`, `PRIORITY_BADGE`'s `priority-p1`…`p4` tokens, the code in `text-mono`), and the badge keeps `StateWithBadge`'s own styles; every chip and badge names itself in words, never color alone
  - at every width the line wraps inside the option rather than overflowing it: at 390px the palette has no horizontal scroll, and the option keeps AC-002-25's 44 px minimum height and grows to fit
  - the chip and badge are plain text inside the option, so the option's accessible name gains them (for example "Printer on fire INC0001234 P1 Critical New Public"); the option stays a `role="option"` with no focusable or interactive child, and its icon stays `aria-hidden`
  - tokens only, no animation; axe reports no violations in either theme at either width with chips and both kinds of badge showing, on an inactive and the active option

**The suite (Q594)**
- **AC-002-49** (E2E): The Playwright suite (`e2e/search-palette-badges.spec.ts`), at both viewports, shall:
  - signed out on `/`, open the palette and type the demo ticket's summary "Human will not boot before coffee, again"; its option, found by that summary, shows a priority chip whose text is a code and its label (`/^P[1-4] (Critical|High|Moderate|Low)$/`), and none of "Public", "Checking", "Pending review" or "Not approved"
  - signed in as `user`, do the same and see "Public" on that option, and no moderation badge
  - signed in as `user`, file a ticket whose summary has a unique word and whose description has `spicy-hold`; open the palette, type the word, and, closing and reopening the palette until the worker has decided (at most 20 s), see "Pending review" on its option, found by its number, and no "Public"
  - with the "Public" and "Pending review" options showing, run axe on the open palette in both themes

  Axe runs in this file, not `e2e/a11y.spec.ts` (Q451).

## Delta (MODIFIED: SPEC-002 Accessibility and end-to-end quality)
- **AC-002-23** (modified): in the "Tickets" bullet, "each showing the number, the summary (or "Ticket text deleted" when `contentDeleted`, AC-009-38) and the state's label (`stateLabel`)" becomes "each showing the summary (or "Ticket text deleted" when `contentDeleted`, AC-009-38), then the number, a priority chip and the state's label with, signed in, its one badge (AC-002-47)". The rest is unchanged.
- **AC-002-25** (modified): "its second text (number, state, role) `text-small text-muted-foreground`" becomes "its second text (number, state, role) `text-small text-muted-foreground`, and a ticket option's chip and badge as in AC-002-48". The rest is unchanged.

## Design

```mermaid
flowchart LR
  R[GET /api/tickets?tab=all&q=&page=1<br/>already sent, AC-002-23] --> I[QueueItem:<br/>number, priority, state,<br/>isPublic, moderation]
  I --> O[Ticket option]
  O --> M[summary]
  O --> L[second line]
  L --> N[number]
  L --> C[priority chip<br/>PRIORITY_LABELS, PRIORITY_BADGE]
  L --> S["StateWithBadge<br/>badge = roles !== undefined"]
```

- **The queue's rule and component (Q593).** `StateWithBadge` already decides "moderation badge, else Public, else nothing" for the queue and Home, and owns the words and styles. The palette passes it the item and `badge = roles !== undefined`. A second copy of the rule could drift; this can't.
- **"Signed in" from `roles`.** The shell passes `me?.roles` (`SearchHost` in `AppShell.tsx`): an array when signed in, `undefined` when signed out (`me` is `null`) or still loading (`me` is `undefined`). That's exactly the queue's `badge={!!me}`. Passing `me` itself would edit `AppShell.tsx`, which PR #209 edits.
- **The chip is the palette's own, for now.** The queue's `PriorityChip` is a private function in `TicketQueuePage.tsx`, which CHG-063's build edits. Moving it to a shared file now would put this build on CHG-063's file. The palette renders the same three lines from the same two exports in `tickets-api.ts` (`PRIORITY_BADGE`, `PRIORITY_LABELS`), with a guard for a value that isn't `P1`–`P4` (the queue has none, and `PRIORITY_BADGE` would give `undefined`). A later change can move both into `TicketBadge.tsx` once CHG-063 has merged; the unit test pins the chip's classes so the two can't drift silently.
- **Code and label, not the code alone.** Home's rows show `P2` alone (AC-004-11); the queue and Ticket Detail show `P2 High`. The palette follows the queue: it's the list it stands in for ("See all matching tickets" goes there), its options already have a second line with room, and "P2 High" reads better to a screen reader than "P2" in an option's name.
- **No separator dots.** Today's "INC0001234 · New" becomes a wrapping row of the number, chip, state and badge with gaps, as the queue's mobile cards lay them out. The chips mark their own edges, and dots between pills would read as noise.
- **One `import` from `pages/`.** `components/app/SearchPalette.tsx` importing from `pages/ticket/TicketBadge.tsx` points from a shell component into a page folder. Home's `pages/home/HomeTicketRow.tsx` already imports it; moving `TicketBadge.tsx` to `components/` would edit `TicketQueuePage.tsx` (CHG-063) and `HomeTicketRow.tsx` for no behavior change. It's noted for the same later change as the chip.

## Security
`trust-boundary: false`. No route, request, parameter, field, input or stored data is added. The palette shows three more fields from a response it already reads, under the reader's own scope, so the table covers who sees them and how they render:

| STRIDE | Threat | Mitigation | Test |
|---|---|---|---|
| Information disclosure | The palette shows a reader a ticket's moderation status or visibility they couldn't see elsewhere | The values come only from `GET /api/tickets`, which already returns them to this reader under `scope_for` (AC-006-93, AC-006-94), and the queue already shows them to the same reader; the palette adds no request (AC-002-23). Badges show only signed in, by the queue's rule (AC-002-47) | `SearchPalette.test.tsx`: `AC-002-47 signed out or loading, no Public or moderation badge`, and CHG-049's `AC-002-23 makes one request per group per query and none on open`, unchanged |
| Tampering | A crafted `priority`, `moderation` or `state` value injects markup or a class | The chip's text and class come from fixed maps keyed by the value, and a value outside `P1`–`P4` shows no chip; `moderationLabel` returns `null` for an unknown value; `stateLabel` and the number render as React text (AC-002-26) | `SearchPalette.test.tsx`: `AC-002-47 unknown priority and moderation values show nothing extra` |
| Spoofing, Repudiation, Denial of service, Elevation of privilege | None: no identity is read beyond the existing `roles` prop, nothing is written, and no request is added | No change | None needed |

## Test plan
- **Web, unit** (`components/app/SearchPalette.test.tsx`, new tests beside CHG-049's, with their own ticket fixtures carrying `priority`, `isPublic` and `moderation`): the chip's text and classes for each priority; signed out and loading (`roles` `undefined`) show no badge; signed in (`roles` `['user']`) shows "Public", each moderation label in its place, and never both; unknown values; a deleted ticket; the option's accessible name; the wrapping row's classes; axe at both widths in both themes with badges. The existing tests stay as they are: their fixture's `priority: 'p3'` isn't one of the four, so it shows no chip, and their text checks still find the number and the state.
- **E2E** (`e2e/search-palette-badges.spec.ts`): AC-002-49. `e2e/global-search.spec.ts` passes unchanged.

| AC | Tests |
|---|---|
| AC-002-47 | `SearchPalette.test.tsx`: `AC-002-47 a ticket option shows its number, priority chip and state, signed out or in`, `AC-002-47 signed out or loading, no Public or moderation badge`, `AC-002-47 signed in, Public on a public ticket and the moderation badge in its place`, `AC-002-47 a deleted ticket keeps its chip, state and badge`, `AC-002-47 unknown priority and moderation values show nothing extra`, `AC-002-47 See all matching tickets has no chip or badge` |
| AC-002-48 | `SearchPalette.test.tsx`: `AC-002-48 the chip uses the queue's classes and names the priority in words`, `AC-002-48 the second line wraps`, `AC-002-48 the option's name includes the chip and badge and it has no focusable child`, `AC-002-48 has no axe violations with chips and badges` (both themes, both widths, active and inactive options) |
| AC-002-49 | `e2e/search-palette-badges.spec.ts`: `AC-002-49 signed out, a public ticket shows its priority and no badge`, `AC-002-49 signed in, a public ticket shows Public`, `AC-002-49 signed in, your held ticket shows Pending review`, `AC-002-49 axe with chips and badges showing, in both themes`, at both viewports |
| AC-002-23, AC-002-25 | `SearchPalette.test.tsx`: CHG-049's `AC-002-23 shows up to 5 per group in order with See all`, `AC-002-23 a deleted ticket shows Ticket text deleted` and `AC-002-25 has no axe violations`, unchanged and passing; `e2e/global-search.spec.ts`: `AC-002-27 signed in, find your own ticket by keyboard`, unchanged and passing |

## Delta notes
- **SPEC-002:** a new section "Badges on the search palette's ticket options (CHG-065)" with AC-002-47 to AC-002-49, a "Delta (MODIFIED)" list for AC-002-23 and AC-002-25, the design notes, the security table, the test map and an "Implementation (CHG-065)" line. Scope is unchanged ("the top bar's global search and its Ctrl/⌘ K palette" already covers it). `decisions` adds Q592 to Q595. The "Delta" list gains a CHG-065 line.
- **New:** `apps/web/e2e/search-palette-badges.spec.ts`. **Changed:** `apps/web/src/components/app/SearchPalette.tsx` and `SearchPalette.test.tsx`.
- **Copy:** none new. The chip's and badges' words are the queue's (`PRIORITY_LABELS`, `MODERATION_LABEL`, "Public").
- **`docs/features.md`:** CHG-065 moves to Shipped with the paths checked against the code; CHG-049's section notes the ticket options' chip and badge (CHG-065). **`docs/architecture.md`:** no change (no new module, route or convention). **`docs/build-journal.md`:** the milestone.
- **Expected conflicts:** none in code with PR #203, PR #209 or CHG-063's build. Shared docs only: `docs/features.md`, the decision log (PR #209 adds Q591 after Q590; this adds Q592 to Q595 after it; whichever merges second keeps both), `docs/build-journal.md` and SPEC-002 (PR #209 and CHG-063 edit their own sections; each keeps its own; keep every change's status). If PR #203 merges first, it changes no export this build imports.

## What this leaves out (Q595)
Moving the queue's `PriorityChip` and `TicketBadge.tsx` into one shared component under `components/` (after CHG-063 merges); the assignee ("Assigned to you", an Agent's name) on ticket options; the ticket type, created time or affected human; an "Edited by a moderator" mark (PR #203's field isn't on queue items); badges or a status on Knowledge Base options (the palette lists published articles only) or on Bots options; the code-only chip Home uses; sorting or grouping results by priority; any change to the queue, Home or Ticket Detail. Each is its own change.

## Needs Jon
Nothing to build, test or merge: this proposal and its build PR touch no gated path, so they merge themselves once their checks pass. No keys, cloud or Keycloak change. The build waits on no other PR.

Q592 to Q595 are logged 🟡 for you to override, in particular Q592 (this change over the remaining candidates, all of which collide with in-flight work or need a product call) and Q593 (the queue's chip with code and label, not Home's code alone, and the palette's own copy of the chip until CHG-063 has merged).
