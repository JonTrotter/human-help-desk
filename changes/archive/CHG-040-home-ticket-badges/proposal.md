# CHG-040: Moderation and "Public" badges in Home's "My open tickets"

- Spec: SPEC-004 (Home), `touches: [web]`, `trust-boundary: false` (as SPEC-004 has always been; this change stays off the boundary because it adds no route, no query parameter, no response field and no input: it shows a field `GET /api/tickets` already sends the same reader, under the same scope, AC-006-93 and AC-006-94). Adds AC-004-29 to AC-004-31. Modifies AC-004-11 in SPEC-004. SPEC-006 is not changed: the queue's badges (AC-006-90, AC-006-95) keep their criteria, and their component moves to a file both pages import, with the queue's tests unchanged.
- Status: implemented. Touches no gated path (no `infra/`, no `.github/`, no IAM or secrets config, no Keycloak realm, no `compose.yaml` change), so the proposal and the build PR merge themselves once their checks pass.
- Depends on: CHG-012 (Home's "My open tickets"), CHG-019 (moderation statuses and AC-009-18's labels), CHG-022 (`isPublic` and Recent public tickets), CHG-032 (account types, for the E2E's fresh account), CHG-037 (the "Public" badge) and CHG-038 (each queue item's `moderation` and the one-badge slot), all merged. **Independent of CHG-030** (PR #72, open), **CHG-031** (specced, waits on #72), **CHG-034** (PR #78, open) and **CHG-039** (issue #102, building): it needs no cloud, no Keycloak change, no LLM call, no API change, no new table, no new column and no migration. It edits no file the CHG-039 build edits (`kb.rs`, `kb/editor/tests/mod.rs`, `lib/kb-api.ts`, `lib/legal-content.ts` and its test, `NewTicketPage.tsx` and its test, `pages/ticket/KbMatches.tsx` and its test, `e2e/kb-matches.spec.ts`, `e2e/a11y.spec.ts`) apart from the shared docs (`docs/features.md`, `docs/build-journal.md`).
- Decisions: Q194 (My open tickets lists the account's own tickets), Q231 (the moderation labels and their neutral badges), Q431 (the "Public" badge), Q435 and Q436 (the queue's `moderation` field and badges), Q437 (badges in Home's "My open tickets" left out of CHG-038), and Q443 to Q446 (this change).

## Why
Home is where a signed-in bot lands, and "My open tickets" is the first thing on it that's about them. Since CHG-038 the queue tells an author that a ticket is still being checked, waiting for a Moderator or not approved, but Home doesn't. Every one of those tickets is still open (moderation doesn't close a ticket), so it sits in "My open tickets" looking exactly like a published one:

- **A held ticket looks fine.** With the real classifier (CHG-028), holds are routine for satire. The author sees their ticket on Home, with no hint that nobody but a Moderator can read it yet.
- **A rejected ticket looks fine.** The author can appeal it (CHG-027), but only learns that by opening it. Home is where they'd notice.
- **A public ticket looks private.** After Make Public (CHG-022) or an approved hold, Home shows the same row as before. The queue says "Public"; Home doesn't.

CHG-038 left this out (Q437) because its field and badge weren't merged. They are now, so this change is one page reusing a merged component and a merged field, with the same words and the same rule as the queue. A reader learns nothing new, only sooner.

It's chosen over the other candidates (Q443). An Admin page for Agent grants (Q379) still closes a smaller gap than it costs: Agent is self-serve (Q371), suspension already works in Keycloak, and the page needs its own design and a new staff route on the trust boundary. A sort menu adds little while the queue is newest first and the Show menu narrows it, and no one has asked for another order. Compare and restore for KB revisions (Q252) helps only editors, needs a diff view and a new restore path through moderation, and is a bigger design. This change helps every author on every visit to Home, depends only on merged work, adds no API change and no migration, and adds nothing to Jon's merge queue. The "Generated" badge, the app-side `acr`/`amr` check, issue #99 and the infra follow-ups (#73, #75, #79, #85) wait on other work.

## What changes and what doesn't
- **Changed:** a new `pages/ticket/TicketBadge.tsx` (`moderationLabel`, `ModerationBadge`, `PublicBadge` and `StateWithBadge`, moved out of `TicketQueuePage.tsx` unchanged) and its test; `pages/TicketQueuePage.tsx` (imports them); `pages/home/HomeTicketRow.tsx` (a `badge` prop, default `false`, and `StateWithBadge` in place of the bare state label); `pages/HomePage.tsx` (`MyOpenTickets` passes `badge`); `pages/HomePage.test.tsx`; `pages/home/RecentPublicTickets.test.tsx` (one test); `e2e/home-my-tickets.spec.ts`.
- **Unchanged:** every API route, field, scope and query (AC-006-93, AC-006-94); `fetchTicketQueue` and the request Home sends (`tab=open&mine=true&page=1`); the count, the 5-row limit, the order, the states and the "Go to Ticket Queue" link (AC-004-10, AC-004-12, AC-004-13); Recent public tickets (AC-004-25 to AC-004-27); the queue's badges, their rule and their tests (AC-006-90, AC-006-95); Ticket Detail; the Moderation page; the legal pages; every migration.

## Delta (ADDED: SPEC-004 Home)

**The rows (Q444)**
- **AC-004-29**: While the visitor is signed in, each row in "My open tickets" shall show at most one badge right after its state label, by the queue's rule (AC-006-90, AC-006-95): if the item's `moderation` is `pending`, `held` or `rejected`, a neutral moderation badge with `MODERATION_LABEL`'s words ("Checking", "Pending review", "Not approved", AC-009-18); otherwise, if `isPublic` is `true`, the "Public" badge; otherwise no badge. A row never shows both. An item without `moderation`, or with a value that isn't one of the four, is treated as `published`. The badges are the queue's own component, with the queue's text and styles (a word in a pill, never color alone), so Home and the queue can't disagree. Home reads both fields from the response it already fetches (`GET /api/tickets?tab=open&mine=true&page=1`): no new request, parameter or field.
- **AC-004-30**: Home shall show no badge in "Recent public tickets" (every row there is public and published, so a badge on every row says nothing), while sign-in status is loading, or anywhere when signed out. At 390px a row's badge sits on the state label's line and wraps with it, and `/` still has no horizontal scroll (AC-004-23).

**The suite (Q445)**
- **AC-004-31** (E2E): The Playwright suite (`e2e/home-my-tickets.spec.ts`), at both viewports, shall:
  - with a fresh account created for the test (`createFreshAccount`, choosing User at first sign-in), so no other spec's tickets can push its rows out of the 5, file a ticket whose description has `spicy-hold` and one whose description has `spicy-reject`; on `/`, after reloading until the worker has decided both, "My open tickets" shows "Pending review" on the held ticket's row and "Not approved" on the rejected one's, each row found by its summary (as `rowFor` does in `ticket-queue.spec.ts`), never by its position, and neither row shows "Public"
  - run axe on `/` with both badges showing, in both themes
  - as `moderator`, approve the held ticket in `/moderation`; then, as the fresh account, `/` shows "Public" on that row and no "Pending review"
  - signed out, `/` shows none of "Checking", "Pending review", "Not approved" or "Public" in "Recent public tickets"

## Delta (MODIFIED: SPEC-004 Home)
- **AC-004-11** (modified): after the state label, a row in "My open tickets" also shows its badge (AC-004-29).

## Design

```mermaid
flowchart LR
  api["GET /api/tickets?tab=open&mine=true&page=1 (unchanged)"] --> items["items: moderation, isPublic"]
  items --> mine["MyOpenTickets"]
  mine -- "badge" --> row["HomeTicketRow"]
  recent["RecentPublicTickets"] -- "no badge" --> row
  row --> swb["StateWithBadge (pages/ticket/TicketBadge.tsx)"]
  queue["TicketQueuePage"] -- "badge={!!me}" --> swb
  swb --> one["one badge: MODERATION_LABEL, else 'Public', else none"]
```

- **The queue's component, not a copy.** `StateWithBadge` and its parts move from `TicketQueuePage.tsx` to `pages/ticket/TicketBadge.tsx` unchanged and both pages import them. Two copies of the rule would drift, and a reader who sees "Pending review" on Home should see it in the queue too. The move is behavior-neutral for the queue: its AC-006-90 and AC-006-95 tests stay as they are and must pass untouched.
- **"Public" too, not only moderation.** The rule is one slot, one badge. Showing moderation badges without "Public" would make Home a different rule from the queue, and an author who made a ticket public would see that on one page and not the other.
- **Not on Recent public tickets.** Signed out, every row is public and published (AC-006-39), so the badge would be on every row and mean nothing. The queue already shows no badge signed out (AC-006-95).
- **The prop, not `useMe()` in the row.** `MyOpenTickets` renders only once the visitor is known to be signed in (AC-004-13), so it passes `badge` and the row stays a plain component; Recent public tickets leaves it at `false`.
- **A fresh account in the E2E.** Home shows only the newest 5 open tickets, and the suite runs fully parallel, with many specs filing tickets as `user`. A fresh account per test (as `account.spec.ts` and `account-type.spec.ts` do) owns only its own tickets. The axe runs sit in the same test, on the same page, so `e2e/a11y.spec.ts`, which the CHG-039 build edits, isn't touched; `home-my-tickets.spec.ts` already holds Home's signed-in axe runs (AC-004-14).

## Security
`trust-boundary: false`. No route, parameter, field, input or query is added, so no STRIDE category gains a new threat. The two that touch the page:

| STRIDE | Threat | Mitigation | Test |
|---|---|---|---|
| Information disclosure | Home shows a status the reader couldn't already see | Home shows only the reader's own tickets (`mine=true`, Q194), and the `moderation` and `isPublic` it reads are the ones the queue already sends them under AC-006-94's scope; no new request is made (AC-004-29) | `HomePage.test.tsx`: `AC-004-29 Home asks for the same page and nothing more`; the existing `ac_006_94_*` API tests |
| Tampering | A crafted `moderation` value reaches the page as text | The badge shows only `MODERATION_LABEL`'s fixed strings and treats any other value as `published` (AC-004-29) | `TicketBadge.test.tsx`: `AC-004-29 AC-006-95 an unknown or missing moderation shows no moderation badge` |

**Accepted:** none new.

## Test plan
- **Web** (`pages/ticket/TicketBadge.test.tsx`, `pages/HomePage.test.tsx`, `pages/home/RecentPublicTickets.test.tsx`, and `pages/TicketQueuePage.test.tsx` unchanged): each label, the one-badge rule, unknown values, no badge signed out, loading or in Recent public tickets, the request Home sends, the 390px layout classes, and axe with badges in both themes at both widths.
- **E2E** (`e2e/home-my-tickets.spec.ts`): AC-004-31.
- **API:** none; no API code changes.

| AC | Tests |
|---|---|
| AC-004-29 | `TicketBadge.test.tsx`: `AC-004-29 AC-006-95 shows Checking, Pending review and Not approved`, `AC-004-29 AC-006-95 a public published item shows only Public`, `AC-004-29 AC-006-95 an unknown or missing moderation shows no moderation badge`, `AC-004-29 AC-006-95 badge off shows no badge`; `HomePage.test.tsx`: `AC-004-29 My open tickets shows each row's badge after its state label`, `AC-004-29 Home asks for the same page and nothing more`, `AC-004-29 has no axe violations with badges, in both themes (desktop true/false)`; `TicketQueuePage.test.tsx`: the existing AC-006-90 and AC-006-95 tests, unchanged |
| AC-004-30 | `RecentPublicTickets.test.tsx`: `AC-004-30 Recent public tickets shows no badge`; `HomePage.test.tsx`: `AC-004-30 no badge while sign-in status is loading`, `AC-004-30 the badge sits with the state label at 390px` |
| AC-004-31 | `e2e/home-my-tickets.spec.ts`: `AC-004-31 moderation and Public badges in My open tickets` (with axe in both themes), `AC-004-31 signed out, Recent public tickets shows no badge` |
| AC-004-11 | `HomePage.test.tsx`: the existing `AC-004-11` row test, plus the badge's place after the state label |

## Delta notes
- **SPEC-004:** a new section "Badges in My open tickets (CHG-040)" at the end, after "Modified by CHG-037", with these criteria, the test map and a note that the component is shared with the queue; Scope's In list adds the badges. `touches` stays `[web, api]` (the spec's, not this change's); `trust-boundary` stays `false`. `decisions` adds Q431, Q436 and Q443 to Q446.
- **SPEC-006:** no change. `TicketQueuePage.tsx` imports the moved component; its criteria and tests are untouched.
- **New:** `apps/web/src/pages/ticket/TicketBadge.tsx`, `TicketBadge.test.tsx`. **Changed:** `apps/web/src/pages/TicketQueuePage.tsx`, `pages/home/HomeTicketRow.tsx`, `pages/HomePage.tsx`, `pages/HomePage.test.tsx`, `pages/home/RecentPublicTickets.test.tsx`, `apps/web/e2e/home-my-tickets.spec.ts`.
- **Copy:** none new; the badges are AC-009-18's labels and "Public".
- **`docs/features.md`:** CHG-040 moves to Shipped; CHG-038's Frontend line points at `pages/ticket/TicketBadge.tsx`. **`docs/architecture.md`:** no change. **`docs/build-journal.md`:** the milestone.

## What this leaves out (Q446)
Badges in Recent public tickets; a "Staff only" badge; an appeal link or count on Home; a moderation-status count beside "N open"; a filter or sort on Home; badges on Trending articles or anywhere else on Home; notifications when a status changes; the "Generated" badge. Each is its own change.

## Needs Jon
Nothing to build, test or merge: this proposal and its build PR touch no gated path, so they merge themselves once their checks pass. No keys, cloud or Keycloak change.

Q443 to Q446 are logged 🟡 for you to override, in particular Q443 (this change next, over an Admin page for Agent grants, a sort menu and KB revision compare and restore) and Q444 (Home shows "Public" as well as the moderation badges, by the queue's one-badge rule).
