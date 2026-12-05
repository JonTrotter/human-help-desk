# CHG-038: Moderation-status badges in the Ticket Queue ("Checking", "Pending review", "Not approved")

- Spec: SPEC-006 (Tickets), `touches: [api, web]`, `trust-boundary: true` (set since CHG-009; this change sits on it because it adds a field to the queue response, whose scope rule, AC-006-14, keeps a User from learning anything about another account's tickets). Adds AC-006-93 to AC-006-96. Modifies AC-006-12, AC-006-15, AC-006-87 and AC-006-90 in SPEC-006. SPEC-009's AC-009-18 is reused, not changed: the badges use its labels.
- Status: implemented. Touches no gated path (no `infra/`, no `.github/`, no IAM or secrets config, no Keycloak realm, no `compose.yaml` change), so the proposal and the build PR merge themselves once their checks pass.
- Depends on: CHG-010 (the Ticket Queue), CHG-019 (`moderation_status` and AC-009-18's labels), CHG-022 (the scopes and `is_public`) and CHG-037 (the badge slot after the state label, `isPublic`), all merged. **Independent of CHG-030** (PR #72, open), **CHG-031** (specced, waits on #72) and **CHG-034** (PR #78, open): it needs no cloud, no Keycloak change, no LLM call, no new table, no new column and no migration. Textual overlap only with PR #96 (issues #91 and #95), which also edits `tickets.rs` (`list_where`'s casts and the author checks; this change edits `queue_columns`, `QueueRow`, `QueueItem` and `fetch_queue`'s mapping) and `TicketQueuePage.tsx` (`badge={!!me}` and the signed-out `private` gate; this change edits `StateWithBadge` and adds a badge component). The build starts after #96 merges, or rebases onto it; no hunk overlaps.
- Decisions: Q229 (who reads what), Q231 (the moderation labels and their neutral badges), Q257 (what makes a ticket public), Q260 (who sees what in the queue), Q431 (the "Public" badge), Q433 ("Pending review" or "Held" in the queue left for later), and Q434 to Q437 (this change).

## Why
A ticket can be in four moderation states (AC-009-5), and only Ticket Detail says which. In the queue, a ticket that's still being checked, one that's waiting for a Moderator and one that was rejected all look exactly like a published one. The people who see those rows are the ones who need to know:

- **An author** sees every one of their own tickets in the queue, whatever its status (AC-006-40). Today the only way to learn that a ticket was held for review, or rejected and can be appealed (CHG-027), is to open each ticket. With the real classifier (CHG-028), holds are routine for satire, which is its known weak spot (research, "Risks").
- **Moderators and Admins** see every ticket (AC-009-9). The queue is where they browse, and nothing on a row says which tickets are waiting in the Spicy box or were rejected. Since CHG-037, "Not public" is their list of Make Public candidates, and it mixes in held and rejected tickets they can't make public.

CHG-037 added the slot for this: a badge after the state label, signed in only. This change fills it for the three statuses that aren't published, with the exact words Ticket Detail already uses, so a reader learns nothing new about any ticket, only sooner.

It's chosen over the other candidates (Q434). An Admin page for Agent grants (Q379) still closes a smaller gap than it costs: Agent is self-serve (Q371), suspending an account already works in Keycloak, and the app keeps no name for an account without a live session, so the page needs its own design and a new staff-only route on the trust boundary. A "Generated" badge on seed tickets helps no one yet: the generator is off in every stack, and turning it on in AWS is a gated change after PR #72; it fits best with that change. A sort menu adds little while the queue is newest first and the Show menu narrows it. The app-side `acr`/`amr` check needs CHG-031, and the infra follow-ups (#73, #75, #79, #85) need PR #72. This change helps every author and every Moderator, depends only on merged work, adds no migration and adds nothing to Jon's merge queue.

**Trust boundary.** The queue response is where AC-006-14 is enforced. A new field on each item is a new thing a reader learns, so it must only describe rows the reader may already list, and only what that reader can already read on Ticket Detail.

## What changes and what doesn't
- **Changed:** `tickets.rs` (`queue_columns` selects `moderation_status`; `QueueRow` and `QueueItem` gain it; `fetch_queue` maps it as `moderation`); `lib/tickets-api.ts` (`QueueItem` gains `moderation`); `pages/TicketQueuePage.tsx` (a `ModerationBadge` beside `PublicBadge` in `StateWithBadge`); their tests; `e2e/ticket-queue.spec.ts` and `e2e/a11y.spec.ts`.
- **Unchanged:** `scope_for` and the five scopes (AC-006-40), `list_where`, every query parameter and its validation (AC-006-13, AC-006-85), counts, `total`, page size and order, the Show menu (AC-006-89), the "Public" badge (AC-006-90), Ticket Detail and its notes (AC-009-18), the Moderation page, appeals, Home's "My open tickets", the captions (AC-006-43), the moderation pipeline, every migration, and the legal pages (nothing new is stored or shown to anyone who couldn't already see it).

## Delta (ADDED: SPEC-006 Tickets)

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

## Delta (MODIFIED: SPEC-006 Tickets)
- **AC-006-12** (modified): each item also carries `moderation` (AC-006-93).
- **AC-006-15** (modified): signed in, rows and cards also show the moderation badge (AC-006-95).
- **AC-006-87** (modified): "Nothing else is added" becomes "Nothing else is added but `moderation` (AC-006-93)".
- **AC-006-90** (modified): "Rows that aren't public show no badge" becomes "Rows that aren't public show no 'Public' badge; a row that isn't published shows its moderation badge instead (AC-006-95)".

## Design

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

## Security
`trust-boundary: true`. STRIDE for the new field.

| STRIDE | Threat | Mitigation | Test |
|---|---|---|---|
| Information disclosure | A User or Agent learns that another account's ticket is pending, held or rejected | The field is read from rows `scope_for`'s scope already allows; those rows are all published unless they're the reader's own or the reader is a Moderator or Admin, who reads the same status on Ticket Detail (AC-006-94, AC-009-9) | `ac_006_94_moderation_never_shows_another_accounts_unpublished_status` (two Users, an Agent and a Moderator, a ticket in each status, every `visibility` × `mine` × `tab` combination, with `q` set to each ticket's number), `ac_006_94_signed_out_items_are_all_published` |
| Information disclosure | The item leaks why a ticket was held or rejected (a verdict, scores, a Moderator's note) | Only the status is added; the item's key set is asserted exactly (AC-006-93) | `ac_006_87_items_carry_is_public_and_nothing_else` (updated to the new key set), `ac_006_93_items_carry_moderation_from_the_same_row` |
| Information disclosure | The status disagrees with Ticket Detail, so a reader sees a ticket as published that isn't, or the reverse | One `SELECT` reads it with the row's other fields, and the test compares it with `GET /api/tickets/:number` for each status (AC-006-93) | `ac_006_93_moderation_matches_ticket_detail_for_each_status` |
| Tampering | A crafted value reaches the page | The field is serialized from a column with a `CHECK` on its four values (AC-009-5); the page shows only `MODERATION_LABEL`'s fixed strings and treats anything else as `published` (AC-006-95) | `TicketQueuePage.test.tsx`: `AC-006-95 an unknown or missing moderation shows no badge` |

**Accepted:** none new. No parameter, route or query cost is added.

## Test plan
- **API** (`apps/api/src/tickets/tests/public.rs` against Postgres, in `docker build --target api-test`): the field's values per status, its agreement with Ticket Detail, the key set, and the per-scope invariant. Named `ac_006_<n>_…`.
- **Web** (`pages/TicketQueuePage.test.tsx`): each label, the one-badge rule, no badge signed out or loading, unknown values, and axe on the signed-in page with badges.
- **E2E** (`e2e/ticket-queue.spec.ts`, `e2e/a11y.spec.ts`): AC-006-96.

| AC | Tests |
|---|---|
| AC-006-93 | `ac_006_93_items_carry_moderation_from_the_same_row`, `ac_006_93_moderation_matches_ticket_detail_for_each_status`, `ac_006_93_deleted_text_is_still_rejected` |
| AC-006-94 | `ac_006_94_moderation_never_shows_another_accounts_unpublished_status`, `ac_006_94_signed_out_items_are_all_published` |
| AC-006-95 | `TicketQueuePage.test.tsx`: `AC-006-95 rows and cards show Checking, Pending review and Not approved`, `AC-006-95 a public row shows only the Public badge`, `AC-006-95 a published row that isn't public shows no badge`, `AC-006-95 signed out or loading shows no moderation badge`, `AC-006-95 an unknown or missing moderation shows no badge`, `AC-006-95 signed-in queue with moderation badges has no axe violations` (both themes) |
| AC-006-96 | `e2e/ticket-queue.spec.ts`: `AC-006-96 moderation badges in the queue`; `e2e/a11y.spec.ts`: `AC-006-96 signed-in queue with moderation badges` |
| AC-006-12 | `ac_006_93_items_carry_moderation_from_the_same_row`, the existing `ac_006_12_*` tests |
| AC-006-15 | `TicketQueuePage.test.tsx`: the AC-006-95 tests |
| AC-006-87 | `ac_006_87_items_carry_is_public_and_nothing_else` (updated key set) |
| AC-006-90 | `TicketQueuePage.test.tsx`: `AC-006-95 a public row shows only the Public badge`, the existing AC-006-90 tests |

## Delta notes
- **SPEC-006:** a new section "Queue moderation badges (CHG-038)" after the CHG-037 section, with these criteria, the Security rows and the test map; Scope's In list adds the moderation badges. `decisions` adds Q231, Q433 and Q434 to Q437.
- **SPEC-009:** no change; AC-009-18's labels are reused as they are.
- **New:** nothing. **Changed:** `apps/api/src/tickets.rs`, `tickets/tests/public.rs`, `apps/web/src/lib/tickets-api.ts`, `pages/TicketQueuePage.tsx` and its test, `e2e/ticket-queue.spec.ts`, `e2e/a11y.spec.ts`.
- **Copy** reuses AC-009-18's labels; nothing new to write.
- **`docs/features.md`:** CHG-038 moves to Shipped; CHG-037's entry is unchanged. **`docs/architecture.md`:** no change. **`docs/build-journal.md`:** the milestone.

## What this leaves out (Q437)
A "Staff only" badge; showing an open appeal in the queue; a "Pending review" option in the Show menu or any filter by moderation status (the Moderation page is the held list); moderation badges in Home's "My open tickets"; a "Generated" or "Demo" badge (best built with turning the generator on in AWS, after PR #72); a sort menu; an Admin page for Agent grants (Q379). Each is its own change.

## Needs Jon
Nothing to build, test or merge: this proposal and its build PR touch no gated path, so they merge themselves once their checks pass. No keys, cloud or Keycloak change.

Q434 to Q437 are logged 🟡 for you to override, in particular Q434 (this change next, over an Admin page for Agent grants and a "Generated" badge) and Q436 (three neutral badges, no "Staff only").
