# CHG-077: "Clear filters" on the Ticket Queue

- Spec: SPEC-006 (Tickets), `touches: [api, web, db]` (unchanged; this change touches `web` only), `trust-boundary: true` (unchanged, Q674: no route, parameter, field, request kind or stored value is added; the button only removes query parameters the page already reads and sends). Adds AC-006-144 to AC-006-146, after CHG-059's AC-006-143. Modifies AC-006-17, AC-006-44 and AC-006-129 (one sentence each). SPEC-006's Scope "In" gains "the queue's "Clear filters" button (CHG-077)".
- Status: implemented. Touches no gated path (no `infra/`, no `.github/`, no `Dockerfile`, no IAM or secrets config, no Keycloak realm, no `compose.yaml` change), so the proposal and the build PR merge themselves once their checks pass. No route, no API change, no migration, no new dependency, no new stored value and no Privacy Policy change.
- Depends on: CHG-010 (the queue, AC-006-15 to AC-006-17), CHG-022 (the signed-out queue and its empty state, AC-006-43, AC-006-44), CHG-037 (Show, AC-006-89 to AC-006-91), CHG-046 (Sort, AC-006-107), CHG-054 (Type and Priority, the menu row and the filtered empty lines, AC-006-129, AC-006-130) and CHG-056 (Assignee for Agents, AC-006-139), all merged. **The build can start now, from `main`, beside every open build.** It edits `apps/web/src/pages/TicketQueuePage.tsx`, its test, `apps/web/e2e/ticket-queue.spec.ts` (one helper, see "What changes") and a new `apps/web/e2e/queue-clear-filters.spec.ts`, and SPEC-006. The CHG-074 build (PR #256: `AppShell.tsx`, `SidebarIdentity.tsx`, their tests, `test/inline-spans.ts`, SPEC-003) has merged and touched none of these files. **Independent of the CHG-075 build** (PR #260: `App.tsx`, `lib/lazy-page.ts`, `PageLoading.tsx`, `vite.config.ts`, `tsconfig.node.json`, `chunk-budget.ts`, `test/setup.ts`, `test/code-splitting.test.tsx`, SPEC-002): `App.tsx` imports `TicketQueuePage` and CHG-075 moves that import to `lazyPage`, but this change doesn't touch `App.tsx` or the page's export, so either can merge first. **Independent of CHG-076** (queued: `spa.rs`, `main.rs` tests, SPEC-002). None of those builds edits SPEC-006 or any file this one edits. **Independent of CHG-030** (PR #72), **CHG-031**, **CHG-034**, the infra issues, issue #218 and issue #244: it needs no cloud, no Keycloak change and no LLM call.
- Decisions: Q108 (WCAG 2.2 AA with axe), Q430 (a menu applies on change, WCAG 3.2.2), Q451 (axe in a change's own E2E file), Q528 to Q530 (the Type and Priority menus, and "Clear filters" left out of CHG-054), Q539 to Q543 (the Assignee menu), and Q672 to Q676 (this change).

## Why
The Ticket Queue has five ways to narrow the list: the filter text (`q`), Show (signed in), Assignee (Agents), Type and Priority. Since CHG-054 each one is kept across tabs, pages, "Load more" and every other menu (AC-006-129), which is right while you're working through a view, but there's no way back to the whole list except undoing each one.

- **Getting back takes up to five actions and five list loads.** An Agent on `/tickets?show=public&assignee=me&type=incident&priority=P1&q=printer` has to reset four menus and empty the field, and each step reloads the list and adds a history entry (AC-006-129). One button does it in one load.
- **The filtered empty state points the wrong way.** When filters leave nothing, the panel says so ("No tickets in this tab match these filters.", AC-006-130) and offers one action, "Submit a Ticket". Filing a ticket is rarely what a reader who over-filtered wants. The design spec's empty state is "the fact, the next action" (§7), and the Knowledge Base list already offers "Clear search" in its empty state (AC-001-11). The queue should do the same.
- **CHG-054 left it out on purpose (Q530)**, as its own change, together with chips for active filters and a "Filters" disclosure. "Clear filters" is the smallest of those with a reason today: chips repeat what the menus already show, and a disclosure would hide them.
- **It's small and it builds now.** One page file, its test, one E2E file and a one-word fix to an E2E helper. No API, no request kind, nothing stored. It shares no file and no spec with the CHG-075 build in flight or the queued CHG-076 build.

It's chosen over the other candidates (Q672): a dropdown panel on the bell (Q515; a larger design call, and the bell sits in `AppShell.tsx`, the shell every page shares); "Load more" on Bot Profile's activity (Q525; no persona has more than 10 public items); status-check pruning and issue #225 (no measured need, Q622, Q628); the Admin area (Q485, a product call and a staff route); palette highlighting (rejected in Q628); a keyboard-shortcuts list or another one-key shortcut (Q638); a favicon badge (Q632; the CSP's `img-src 'self'`); "sign out everywhere" (little gain with 8-hour sessions); issue #244 and issue #218 (fix-branch items); request IDs and logs (CHG-034); "This didn't help" in the chat's Knowledge Base card (Q648; a "no" from a reader who may not have opened the article is a weaker signal than the article page's own, and two buttons per article is a design call); a `theme-color` meta tag (Q535; it edits `index.html` and the theme code under SPEC-002, which the CHG-075 and CHG-076 builds are changing); CHG-074's leftovers (Q653: the identity in the drawer or the top bar, the role on the avatar: design calls on a shell CHG-074 has only just changed); CHG-075's leftovers (Q666: prefetching, vendor chunks and a bundle report have no measured need until its files are live, and they're in its files); CHG-076's leftovers (Q671: compression and keeping old files are in `spa.rs` or the stack; `Cache-Control` on the KB's `/api` answers has no measured need). Excluded as before: the app-side `acr`/`amr` check, anything needing PR #72, the infra issues, the "Generated" badge, assigning tickets to others, streamed Agent replies.

## What changes and what doesn't
- **Changed:** `apps/web/src/pages/TicketQueuePage.tsx` (a `filtersApplied` check, a `clearFilters` handler over the existing `update`, the button at the end of the menu row, the button in both empty panels, a ref to the first menu for focus); `apps/web/src/pages/TicketQueuePage.test.tsx` (new tests); a new `apps/web/e2e/queue-clear-filters.spec.ts`; `apps/web/e2e/ticket-queue.spec.ts` (its `filter` helper's `getByRole('button', { name: 'Filter' })` gets `exact: true`: Playwright matches a string name as a case-insensitive substring, so "Filter" would also match "Clear filters" and fail strict mode once a menu is set, as in AC-006-131's test); SPEC-006.
- **Existing tests that change:** none of their assertions. The unit tests find "Filter" with Testing Library, which matches names exactly. The AC-006-129 test that lists the menu row's controls reads `combobox`es only, so a button at the end doesn't change it. No other E2E spec presses the queue's "Filter" button (`admin-agents.spec.ts` presses Agent Access's, a different page with no "Clear filters").
- **Unchanged:** `GET /api/tickets` and every parameter, response and header; `lib/tickets-api.ts`; the tabs, their counts and links; every menu's options, order and behavior; the filter field and "Filter"; the empty states' headings and lines (AC-006-17, -44, -91, -130); "Submit a Ticket"; pagination and "Load more"; the skeleton, error and sign-in states; Home, the search palette and every other page; `App.tsx`.

## Delta (ADDED: SPEC-006 Tickets)

**The button in the menu row (Q673, Q674)**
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

**The button in the empty states (Q673)**
- **AC-006-145**: When the list is empty and at least one filter is applied (AC-006-144), the empty panel shall also show a "Clear filters" button (the `secondary` variant), before "Submit a Ticket", that does exactly what AC-006-144's does. This holds signed in (AC-006-17's panel, with AC-006-91's or AC-006-130's line, or the `q` line) and signed out (AC-006-44's panel, with AC-006-130's text or, with only `q`, AC-006-44's). The heading, the line, the mascot and "Submit a Ticket" are unchanged. With no filter applied (an empty Open tab, a new account), the panel is unchanged and has no "Clear filters".

**The suite (Q675)**
- **AC-006-146** (E2E): The Playwright suite (`e2e/queue-clear-filters.spec.ts`), at both viewports, shall:
  - signed out, open `/tickets?tab=all&sort=oldest&type=change&priority=P1&q=no-ticket-has-this-summary`, see "No matching public tickets." with "Clear filters" in the menu row and in the panel; press the panel's; see the URL become `/tickets?tab=all&sort=oldest`, Type "All types", Priority "All priorities", Sort still "Oldest first", the filter field empty, the last queue request with no `q`, `type` or `priority`, tickets listed (the demo tickets), focus on the Type menu, and no "Clear filters"; go Back and see the three filters and the empty panel again
  - as `employee`, open `/tickets?tab=all&show=public&assignee=me&type=incident`, press the menu row's "Clear filters", and see the URL become `/tickets?tab=all`, Show "All tickets", Assignee "Anyone", Type "All types", and focus on the Show menu
  - at 390 px, as `employee` with every menu and the button shown, see no horizontal scroll
  - run axe (the AC-002-2 tags) on the signed-out filtered empty state, with both buttons shown, in both themes

  Axe runs in this file, not `e2e/a11y.spec.ts` (Q451). The spec filters by a text no ticket has or reads the menus and the URL, so specs running in parallel with the same seeded accounts don't change what it sees.

## Delta (MODIFIED: SPEC-006 Tickets)
- **AC-006-17** (modified): the signed-in empty state also has AC-006-145's "Clear filters" when a filter is applied.
- **AC-006-44** (modified): the signed-out empty panel also has AC-006-145's "Clear filters" when a filter is applied.
- **AC-006-129** (modified): the menu row ends with AC-006-144's "Clear filters" after Sort while a filter is applied. The menus, their order and their behavior are unchanged.

## Design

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

## Security
`trust-boundary: true` (SPEC-006's). This change adds no parameter, field, route or request kind: the button removes parameters the page already reads, and the page then sends the same `GET /api/tickets` it sends for the default view.

| STRIDE | Threat | Mitigation | Test |
|---|---|---|---|
| Elevation of privilege | Clearing sends `assignee` for a non-Agent, or leaves one in the URL that a later sign-in as an Agent would apply | `clearFilters` removes `assignee` for every reader; the request is built from the cleared values, and the page still sends `assignee` only for Agents (AC-006-139) | `TicketQueuePage.test.tsx`: `AC-006-144 clearing removes every filter from the URL and the request` (an Agent and a User) |
| Tampering | A crafted URL makes the button appear with nothing to clear, or keeps a value after a press | The button reads the parsed values (unknown ones are already dropped, AC-006-129); the new URL is built by `queueHref` from fixed defaults, not from the old query string | `TicketQueuePage.test.tsx`: `AC-006-144 ignored values don't show the button`, `AC-006-144 clearing removes every filter from the URL and the request` |
| Denial of service | A press sends more than one list request | One `update` call, one URL change, one effect run for the new key | `TicketQueuePage.test.tsx`: `AC-006-144 one press loads the list once` |
| Spoofing, Repudiation, Information disclosure | None: nothing is sent, stored or shown that the default view doesn't already send or show | No change | None needed |

## Test plan
- **Web, unit** (`TicketQueuePage.test.tsx`): no button on `/tickets`, `/tickets?tab=resolved` or `/tickets?sort=oldest`; the button for each of `q`, `show`, `type`, `priority` and (an Agent) `assignee`; none for `type=bogus`, `priority=p1`, `show=everything`, or `assignee=me` for a User and signed out; it's last in `queue-menus`, after the Sort menu, a `button` with `type="button"`; pressing it gives `/tickets?tab=<tab>&sort=<sort>` (and `/tickets` from defaults), keeps the tab and Sort, empties the field (typed text included), sends one list request with none of the five parameters, and focuses Show (signed in) or Type (signed out); Back (a `MemoryRouter` history step) restores the filters; the empty panel has "Clear filters" before "Submit a Ticket" for each kind of filtered empty state, signed in and out, and none when unfiltered; the panel's button does the same; axe with the button shown, both themes, desktop true and false.
- **E2E** (`e2e/queue-clear-filters.spec.ts`, new): AC-006-146. `e2e/ticket-queue.spec.ts`'s `filter` helper gets `exact: true`; every other spec passes unchanged.

| AC | Tests |
|---|---|
| AC-006-144 | `TicketQueuePage.test.tsx`: `AC-006-144 no button without a filter`, `AC-006-144 each applied filter shows the button`, `AC-006-144 ignored values don't show the button`, `AC-006-144 the button is last in the menu row and doesn't submit`, `AC-006-144 clearing removes every filter from the URL and the request`, `AC-006-144 clearing keeps the tab and Sort`, `AC-006-144 clearing empties typed text`, `AC-006-144 one press loads the list once`, `AC-006-144 focus moves to the first menu`, `AC-006-144 Back restores the filters`, `AC-006-144 has no axe violations with the button shown` (both themes, desktop true and false); `e2e/queue-clear-filters.spec.ts`: `AC-006-146 an Agent clears every menu from the row`, `AC-006-146 no horizontal scroll at 390 px with the button` |
| AC-006-145 | `TicketQueuePage.test.tsx`: `AC-006-145 a filtered empty panel offers Clear filters before Submit a Ticket` (signed in: `q`, Show, Type and Priority, Assignee; signed out: `q`, Type and Priority), `AC-006-145 an unfiltered empty panel has no Clear filters`, `AC-006-145 the panel's button clears like the row's`; `e2e/queue-clear-filters.spec.ts`: `AC-006-146 signed out, clear an empty filtered view` |
| AC-006-146 | `e2e/queue-clear-filters.spec.ts`: `AC-006-146 signed out, clear an empty filtered view`, `AC-006-146 an Agent clears every menu from the row`, `AC-006-146 no horizontal scroll at 390 px with the button`, `AC-006-146 the filtered empty state has no WCAG 2.2 AA axe violations in the light theme` and `… dark theme` |
| AC-006-17, -44, -129 | the AC-006-144 and AC-006-145 tests; the existing `AC-006-17`, `AC-006-44`, `AC-006-129` and `AC-006-130` tests, unchanged and passing |

## Delta notes
- **SPEC-006:** a new section "Clear filters on the queue (CHG-077)" after CHG-059's section, with AC-006-144 to AC-006-146, a "Modified" list for AC-006-17, AC-006-44 and AC-006-129 (and a "Modified by CHG-077" note beside each), the design notes, the security table, the test map and a "Left out (Q676)" line; Scope "In" gains "the queue's "Clear filters" button (CHG-077)"; a CHG-077 line in its History; `decisions` adds Q672 to Q676.
- **New:** `apps/web/e2e/queue-clear-filters.spec.ts`. **Changed:** `apps/web/src/pages/TicketQueuePage.tsx`, `apps/web/src/pages/TicketQueuePage.test.tsx`, `apps/web/e2e/ticket-queue.spec.ts` (the helper only).
- **Copy:** "Clear filters" (verb first, style guide). No other text changes.
- **`docs/features.md`:** CHG-077 moves to Shipped with the paths checked against the code; CHG-054's section notes "Clear filters". **`docs/architecture.md`:** no change (no new component, module or convention). **`docs/build-journal.md`:** the milestone.
- **Expected conflicts:** none in code. Shared docs only: `docs/features.md` (every change adds a row and a section; keep every change's status), the decision log (this adds Q672 to Q676; Q654 to Q657 are taken on `factory/CHG-030`, PR #72; if they collide, renumber this change's) and `docs/build-journal.md`.

## What this leaves out (Q676)
Chips for each active filter or a count of them; a "Filters" disclosure; clearing one filter at a time from the button; resetting the tab or Sort; "Clear filters" on Home, the Knowledge Base list, the Bot Directory, Agent Access or the moderation queue; remembering filters or a saved view; a keyboard shortcut; announcing "Filters cleared"; any change to the menus, the filter field, the API or the empty states' text. Each is its own change.

## Needs Jon
Nothing to build, test or merge for this proposal: it touches no gated path, so it merges itself once its checks pass. No keys, cloud or Keycloak change.

The build can start as soon as this merges, beside the CHG-075 and CHG-076 builds: it shares no file or spec with them. The factory's build queue is one deep, so its build issue gets `factory:build` when the queue has room; the build merges itself.

Q672 to Q676 are logged 🟡 for you to override, in particular Q672 (this change next: one press back to the whole queue, and a next action in the filtered empty state) and Q673 (it clears the filter text, Show, Assignee, Type and Priority, and keeps the tab and Sort).
