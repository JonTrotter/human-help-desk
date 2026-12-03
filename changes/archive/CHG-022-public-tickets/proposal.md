# CHG-022: Public tickets: the public Ticket Queue, signed-out Ticket Detail and Recent public tickets

- Spec: SPEC-006 (Tickets), `trust-boundary: true` (already set). Adds AC-006-39 to AC-006-47 and modifies AC-006-6, AC-006-12 and AC-006-17. Also modifies SPEC-009 (Moderation): adds AC-009-25 to AC-009-30 and modifies AC-009-5, AC-009-6, AC-009-9, AC-009-12, AC-009-13, AC-009-15 and AC-009-18. Also modifies SPEC-004 (Home): adds AC-004-25 to AC-004-28 and modifies AC-004-20, AC-004-21, AC-004-22 and AC-004-23.
- Status: implemented
- Depends on: CHG-019 (moderation pipeline) and CHG-021 (KB Editor, which numbered AC-009-21 to AC-009-24), both merged. No external API keys, no new service, no new crate, no new design token and no gated paths. It uses only the existing `fake` classifier.
- Decisions: Q23 (a public ticket queue is one of the five initial features), Q90, Q112, Q186, Q188, Q191, Q203, Q204, Q225 to Q232 (the moderation pipeline), Q229 (public visibility is this follow-up), Q247 (a clean `fake` verdict never publishes public content), and Q256 to Q263 (this change)

## Why
Q23 lists a public ticket queue as one of the five initial features, and design-spec §5 has signed-out Home show "Recent public tickets". Today nothing is public: `GET /api/tickets` answers `401` signed out, Ticket Detail is `404` to anyone who isn't the author or staff, and Home's signed-out row has only Human status. CHG-019 (Q229) left public visibility to a follow-up because it needed its own decisions: whether author display names (which come from the identity provider and may be real names) are shown publicly, signed-out access to the list, Moderator takedown of published content, appeals, retention of rejected text, and a rule that public content needs a real classifier, never `fake`.

This change makes those decisions (Q256 to Q263) and builds the public side:
- each ticket and reply gets a public flag, set only by a Moderator's approval, a Moderator's "Make Public", or a publish by a real (non-`fake`) classifier. A clean `fake` verdict still publishes to the signed-in staff audience only, as today, so a deployment running the fake can never put unchecked text in front of everyone (Q229, Q247, Q257)
- signed-out visitors and other Users read public tickets and public replies in the Ticket Queue and on Ticket Detail, without the author's name (Q258, Q260)
- Moderators can make a published item public, or take a published item down, from Ticket Detail (Q259, Q263)
- signed-out Home shows "Recent public tickets" in the slot "My open tickets" takes when signed in (Q261)

It needs no real classifier and no LLM: every path runs against the `fake` backend and a Moderator.

## Delta (ADDED: SPEC-009 Moderation)

**The public flag**
- **AC-009-25**: A migration shall add `is_public BOOLEAN NOT NULL DEFAULT false` to `ticket` and `ticket_reply`, with a `CHECK (NOT is_public OR moderation_status = 'published')`, safe to replay (AC-001-18). It backfills: a `published` item is public only when a `moderation_decision` with `decision = 'approve'` exists for it. Everything else stays `false`, because every other published item was published by the `fake` backend (Q257). It also adds partial indexes `ticket (created_at) WHERE is_public` and `ticket_reply (ticket_number, created_at, id) WHERE is_public`.
- **AC-009-26**: The worker (AC-009-6) shall set `is_public` in the same guarded update that moves an item to `published`, from one pure function in `apps/api/src/moderation/policy.rs`, `public_on_publish(&Verdict) -> bool`: `false` when the verdict's `backend` is `fake`, otherwise `true`. A `hold` or `reject` never sets it. So with today's only backend, a clean item is published to the staff audience (AC-009-9) and is not public.
- **AC-009-27**: When a Moderator approves a held ticket or reply (AC-009-12), the API shall set `is_public = true` in the same guarded update that moves it to `published`. A KB revision's approval is unchanged (AC-009-23).

**Make Public and Take Down**
- **AC-009-28**: The decision endpoint (AC-009-12) shall accept two more decisions for the kinds `ticket` and `reply` only:
  - `make_public`: the item must be `published` with `is_public = false`. It sets `is_public = true` and leaves the status `published`.
  - `take_down`: the item must be `published` (public or not). It moves the item to `rejected` and sets `is_public = false`.

  For `kb_revision`, either value is a step 8 `400` with `"field": "decision"`. Steps 1 to 8 are unchanged, so a Moderator still can't decide their own content (step 5, `403`). Step 9 becomes per decision: if the item isn't in the state its decision needs, the API returns `409` with "This item changed since the page loaded. Reload the page and try again." for `make_public` and `take_down`, and AC-009-12's "This item was already reviewed." for `approve` and `reject`. Nothing is written on a `409`. A `200` returns `{ kind, id, moderation, isPublic }`.
- **AC-009-29**: A `make_public` or `take_down` shall be one transaction, as AC-009-13: the update guarded by the expected status and flag (`WHERE moderation_status = 'published' AND is_public = false` for `make_public`, `WHERE moderation_status = 'published'` for `take_down`), then one `moderation_decision` row with the item, the content hash, the latest verdict's id (or `null`), the Moderator's subject and name from the session, the decision, the trimmed note and the database time. The migration widens the row's `decision` check to `approve`, `reject`, `make_public` and `take_down` (dropped by name if present, then added). Two Moderators acting on the same item at once get one `200` and one `409`, and exactly one row. The log line carries kind, id and decision, never the content.

**Who sees what**
- **AC-009-30**: The read rule shall be one free function in `auth.rs`, next to `impl CurrentUser`, `can_read(viewer: Option<&CurrentUser>, author_subject, moderation_status, is_public) -> bool`, true when any of these holds:
  - the item `is_public`, for anyone, signed in or not
  - the viewer is the author
  - the viewer `sees_unpublished()` (Moderators and Admins)
  - the item is `published` and the viewer `is_staff()` (Employees)

  A second function, `shows_author_name(viewer, author_subject) -> bool`, is true only for the author and for `is_staff()` viewers. Everyone else who reads an item (signed out, or a User who isn't its author) reads it without the author's name (Q258). Both functions have a test for each role, signed out, and each status and flag.

## Delta (MODIFIED: SPEC-009 Moderation)
- **AC-009-5** (modified): the transitions add `published` → `rejected` by a Moderator's `take_down` (AC-009-28). `published` is no longer final; `rejected` still is. `is_public` changes only with AC-009-26, AC-009-27 and AC-009-28, and is `false` whenever the status isn't `published`.
- **AC-009-6** (modified): on a `publish` verdict, the worker's update also sets `is_public` from `public_on_publish` (AC-009-26).
- **AC-009-9** (modified): "Everyone else gets exactly what they would get if the item didn't exist" now applies to everyone the AC-009-30 rule excludes, including signed-out visitors. A public item is readable by anyone. A reply is readable only inside a ticket the viewer can read.
- **AC-009-12** (modified): step 8 accepts `make_public` and `take_down` for tickets and replies (AC-009-28). Step 9 is per decision (AC-009-28). The response adds `isPublic`.
- **AC-009-13** (modified): decision rows may record `make_public` and `take_down` (AC-009-29).
- **AC-009-15** (modified): the caption becomes "Held by the Spicy box, oldest first. Approved items become public. Rejected items stay visible only to their author and moderators."
- **AC-009-18** (modified): `GET /api/tickets/:number` adds `isPublic` to the ticket and to each reply. For a `published` ticket, Ticket Detail shows the caption "Public. Anyone can see this ticket." when `isPublic`, and keeps "Visible to its author and help desk staff." when it isn't. On a public ticket, a published reply that isn't public shows the neutral text badge "Not public" after its time, like the other reply badges. The `rejected` note is unchanged, and it also covers a taken-down item.

## Delta (ADDED: SPEC-006 Tickets)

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
- **AC-006-44**: Signed out, the queue's empty state shall be the mascot, "No public tickets yet.", and "Tickets appear here once they pass review. The humans are keeping a low profile.", with a "Submit a Ticket" button to `/tickets/new` (which prompts to sign in, AC-006-7). A `401` from the list (only possible if a session ended mid-request) shows the existing sign-in prompt.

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

## Delta (MODIFIED: SPEC-006 Tickets)
- **AC-006-6** (modified): readers follow AC-009-30, so a public ticket is readable signed out (AC-006-41). Everything else, including the single `404`, is unchanged.
- **AC-006-12** (modified): "Signed out, the API returns `401`" becomes AC-006-39's public page. A User sees their own tickets and every public ticket (AC-006-40). Staff scopes are unchanged.
- **AC-006-17** (modified): the signed-out sign-in prompt is replaced by AC-006-43 and AC-006-44. It stays only for a `401`.

## Delta (ADDED: SPEC-004 Home)
- **AC-004-25**: While the visitor is signed out (`useMe()` returns `null`), Home shall show a "Recent public tickets" section (H2) in the slot "My open tickets" takes when signed in: after "What do you need?" and before "Human status". It contains the 5 newest public tickets from `GET /api/tickets?tab=all&page=1` (signed out, the API returns only public tickets, AC-006-39), newest first, and a "Go to Ticket Queue" link to `/tickets`. It shows no count.
- **AC-004-26**: Each ticket in the section shall show what AC-004-11 shows: the number in Mono, a priority chip (`P1`–`P4` in text), the summary as a link to `/tickets/:number`, the state label (style guide §6) and the created time (`2026-12-01 09:14 UTC`). It shows no author.
- **AC-004-27**: The section shall have its own states (§7):
  - **Loading:** 3 skeleton rows, with no shimmer under `prefers-reduced-motion`
  - **Empty:** "No public tickets yet. The humans are keeping a low profile." with a "Submit a Ticket" button to `/tickets/new`
  - **Error:** "We couldn't load recent public tickets." and "Check your connection and try again.", with a Retry button that refetches only this section

  While sign-in status is loading, or the visitor is signed in, Home renders no "Recent public tickets" section, heading or placeholder.
- **AC-004-28** (E2E): The Playwright suite shall open `/` signed out, see "Recent public tickets" before "Human status", see at most 5 ticket links each to `/tickets/` plus a ticket number, and follow "Go to Ticket Queue" to `/tickets`. In `e2e/public-tickets.spec.ts`, right after the Make Public step of AC-006-47, it opens `/` signed out and sees that ticket's number in the section (other specs may push it out later, so it checks only there). axe runs on signed-out `/` with the section loaded, in both themes at both viewports (also in `e2e/a11y.spec.ts`).

## Delta (MODIFIED: SPEC-004 Home)
- **AC-004-20** (modified): "My open tickets" becomes "the tickets section": "My open tickets" when signed in, "Recent public tickets" when signed out. The row layout is unchanged.
- **AC-004-21** (modified): the mobile order is the tickets section (when it shows), "Human status", then "Trending articles".
- **AC-004-22** (modified): "Human status" spans the full width only while no tickets section shows: sign-in status is loading, or a `401` has hidden "My open tickets" (AC-004-13). Signed out, "Recent public tickets" always renders (its loading, empty or error state included), so the two-column row holds.
- **AC-004-23** (modified): the DOM order is the tickets section, "Human status", "Trending articles". The no-horizontal-scroll check covers signed-out Home with "Recent public tickets".

## Design
- **Penpot and design-spec:** design-spec §5's Home row says "Signed out, it shows 'Recent public tickets'", and the Ticket Queue row is unchanged: the public queue uses the existing Ticket Queue layout (Q191). Penpot has no Moderation board (AC-009-15), so the Ticket Detail "Moderation" section follows the Details panel's card and the Spicy box's button and confirmation patterns. No new token.
- **Data (`apps/api/migrations/20261208000001_public_tickets.sql`, safe to replay):** `is_public` on `ticket` and `ticket_reply` (guarded `ADD COLUMN IF NOT EXISTS`), the `CHECK`s added by name if absent, the backfill from `moderation_decision` (`UPDATE … SET is_public = true WHERE moderation_status = 'published' AND EXISTS (approve decision) AND NOT is_public`), the two partial indexes, and `moderation_decision`'s `decision` check replaced by name (Postgres names the inline one `moderation_decision_decision_check`).
- **API:**
  - `auth.rs`: `can_read` becomes the free function (or associated function) of AC-009-30 taking `Option<&CurrentUser>`, plus `shows_author_name`. Every caller (`get_ticket`, `replies::create_reply`'s read check, `fetch_replies`) moves to it.
  - `tickets.rs`: `get_ticket` reads the session as optional (`auth.user_from_headers` returning `None` no longer means `404`), selects `is_public`, and nulls `authorName` per AC-006-41. `TicketDto` and `ReplyDto` gain `is_public` (`isPublic`), and `author_name` becomes `Option<String>`. `Scope` gains `Public` and `OwnOrPublic`, `binds()` returns `(author, published_too, public_too)`, and `LIST_WHERE` gains `OR ($7::bool AND is_public)` (or renumbered binds). `list_tickets` checks `mine` before treating a missing session as `Public`.
  - `tickets/replies.rs`: `fetch_replies(pool, number, viewer: Option<&CurrentUser>)` filters with the AC-009-30 rule in SQL.
  - `moderation/policy.rs`: `public_on_publish`. `moderation/worker.rs`: the publish update sets `is_public`. `moderation.rs`: `validate_decision` accepts the two new values for tickets and replies, `write_decision` branches on the decision for its guard and target, and `DecisionResult` gains `is_public`.
- **Web:**
  - `lib/tickets-api.ts`: `Ticket.authorName` and `Reply.authorName` become `string | null`; `isPublic` on both. `fetchTicketQueue` no longer throws `SignedOutError` for a signed-out list (the API answers `200`).
  - `lib/moderation-api.ts`: `decideItem`'s decision type adds `make_public` and `take_down`; `ChangedError` for the new `409`.
  - `pages/TicketPage.tsx`: `ModerationNote` takes `isPublic`; the "Filed by" row only with a name; a new `ModerationPanel` (in `pages/ticket/ModerationPanel.tsx`) for Moderators.
  - `pages/ticket/TicketActivity.tsx`: role-only entries, the "Not public" badge, and the per-reply Moderator control (shared confirmation component with `ModerationPanel`).
  - `pages/TicketQueuePage.tsx`: the signed-out and User captions and the signed-out empty state; `useMe()` picks the caption.
  - `pages/home/RecentPublicTickets.tsx` (new), rendered by `pages/HomePage.tsx` in the home row when `useMe()` is `null`. It reuses `MyOpenTickets`' row markup (extract a shared `HomeTicketRow` if that keeps both short), `PRIORITY_BADGE`, `stateLabel` and `isoDateTime`.
- **Copy:** captions and empty states follow style guide §8 (fact first, one dry clause after). Buttons are Title Case and verb-first ("Make Public", "Take Down", "Cancel"). Moderation, permission and error copy is plain. "Staff only" and "Not public" are neutral badges, never the state labels.
- **Out of scope** (each its own later change, Q262): appeals; deleting rejected or taken-down text after 30 days (Q228); seed public tickets (the content workstream, Q44, Q144); a "public" filter or badge in the queue; making a ticket's published replies public in bulk; showing Moderator notes to authors; a real classifier backend; edge rate limiting (Research Backlog).

## Security
`trust-boundary: true`. The change exposes signed-in accounts' text to signed-out visitors for the first time, opens `GET /api/tickets` and `GET /api/tickets/:number` to anonymous callers, and adds two Moderator writes.

| STRIDE | Threat | Mitigation | Test |
|---|---|---|---|
| Information disclosure | Text that only the `fake` classifier checked becomes public | `public_on_publish` returns `false` for `fake`, so only a Moderator (approve or Make Public) or a real backend sets `is_public` (AC-009-26). The backfill makes only Moderator-approved items public (AC-009-25). | `ac_009_26_fake_publish_is_not_public`, `ac_009_26_real_backend_publish_is_public`, `ac_009_25_backfill_makes_only_approved_items_public` |
| Information disclosure | A signed-out visitor or another User reads a ticket or reply that isn't public, or learns it exists, through detail, replies, rows, counts, `q` or page numbers | One read rule (AC-009-30) and one scope function (AC-006-40), both applied in SQL; a non-public ticket is the AC-006-6 `404`. | `ac_009_30_can_read_covers_every_role_status_and_flag`, `ac_006_40_scope_for_every_role_signed_out_and_mine`, `ac_006_39_signed_out_rows_and_counts_are_public_only`, `ac_006_39_q_never_matches_non_public_tickets_signed_out`, `ac_006_41_non_public_tickets_are_404_signed_out`, `ac_006_41_public_ticket_shows_only_public_replies` |
| Information disclosure | Identity-provider display names (possibly real names) of authors appear publicly | `authorName` is `null` for every reader `shows_author_name` rejects (AC-006-41, Q258). Subjects are never serialized. | `ac_009_30_shows_author_name_only_to_author_and_staff`, `ac_006_41_author_names_are_null_for_public_readers`, `ac_006_41_subjects_are_never_serialized` |
| Information disclosure | A shared cache or CDN serves a staff or author view to a signed-out visitor, or keeps a taken-down ticket | `Cache-Control: no-store` and `Vary: Cookie` on every ticket response (AC-006-42). | `ac_006_42_every_ticket_response_is_private_signed_out_too` |
| Information disclosure | **Accepted, by design.** The "affected human" name a bot typed (possibly a real person) is public | It's the joke's subject (style guide §6). The classifier's `real_person_harassment` and `personal_data` thresholds reject or hold such text (AC-009-3), and a Moderator approves every public item while only `fake` exists. Take Down removes it (AC-009-28). | `ac_009_28_take_down_hides_a_public_ticket` |
| Tampering | A cross-site form makes an item public or takes it down in a Moderator's name | The same-origin `Origin` check stays step 1 (AC-009-12). | `ac_009_28_cross_origin_make_public_or_take_down_is_403` |
| Tampering | A visitor sets `is_public` on their own ticket or reply | `is_public` is never read from a request; the ticket and reply bodies keep `deny_unknown_fields`, so `isPublic` in a body is `400`. Only AC-009-26 to AC-009-28 set it. | `ac_009_25_new_items_are_never_public_whatever_the_body_says` |
| Spoofing / Elevation of privilege | A non-Moderator (User, Employee, Admin without `moderator`, signed out) makes content public or takes it down | Steps 2 and 3 of AC-009-12 (`401`, `403`) before anything is read. The page hides the controls, but the API decides. | `ac_009_28_make_public_and_take_down_need_a_moderator` |
| Elevation of privilege | A Moderator makes their own content public | Step 5's own-content `403` applies to every decision (AC-009-28). | `ac_009_28_moderators_cant_act_on_their_own_content` |
| Elevation of privilege | `make_public` or `take_down` moves an item in the wrong state, or two Moderators race | Guarded updates in one transaction with the decision row; the loser gets `409` and writes nothing (AC-009-29). `make_public` and `take_down` on a `kb_revision` are `400`. | `ac_009_28_wrong_state_is_409_and_writes_nothing`, `ac_009_29_concurrent_actions_give_one_200_and_one_409`, `ac_009_28_kb_revisions_reject_the_new_decisions` |
| Repudiation | A Moderator denies making an item public or taking it down | Every action writes a `moderation_decision` row with the Moderator's subject and name from the session, the content hash, the verdict id, the note and the database time (AC-009-29). | `ac_009_29_actions_record_a_decision_row_from_the_session` |
| Tampering | Visitor text renders as markup on a public page | Content, names and notes render as React text only (AC-009-15's rule, unchanged). | `TicketPage.test.tsx` or `NewTicketPage.test.tsx` (AC-006-45: markup in a public ticket renders as text) |
| Denial of service | **Accepted risk.** Anonymous callers script `GET /api/tickets` with `q` (a substring scan of public tickets) and deep pages | 20 rows per page, `q` up to 100 scalars, `page` a `u32`, bound parameters, the `is_public` partial index; the 10 s request timeout. Rate limiting is edge protection (Research Backlog, Q99), now also covering the anonymous list. | `ac_006_39_signed_out_validation_matches_signed_in` |

## Test map (planned)
| AC | Tests |
|---|---|
| AC-009-25 | `ac_009_25_backfill_makes_only_approved_items_public`, `ac_009_25_is_public_requires_published` (the `CHECK`), `ac_009_25_migration_replay_changes_nothing`, `ac_009_25_new_items_are_never_public_whatever_the_body_says` |
| AC-009-26 | `ac_009_26_fake_publish_is_not_public`, `ac_009_26_real_backend_publish_is_public` (a test classifier with `backend = "test-real"`), `ac_009_26_hold_and_reject_never_set_public` |
| AC-009-27 | `ac_009_27_approving_a_ticket_or_reply_makes_it_public`, `ac_009_27_kb_approval_is_unchanged` |
| AC-009-28 | `ac_009_28_make_public_sets_the_flag`, `ac_009_28_take_down_hides_a_public_ticket`, `ac_009_28_take_down_works_on_staff_only_items`, `ac_009_28_wrong_state_is_409_and_writes_nothing`, `ac_009_28_make_public_and_take_down_need_a_moderator`, `ac_009_28_cross_origin_make_public_or_take_down_is_403`, `ac_009_28_moderators_cant_act_on_their_own_content`, `ac_009_28_kb_revisions_reject_the_new_decisions` |
| AC-009-29 | `ac_009_29_actions_record_a_decision_row_from_the_session`, `ac_009_29_concurrent_actions_give_one_200_and_one_409` |
| AC-009-30 | `ac_009_30_can_read_covers_every_role_status_and_flag`, `ac_009_30_shows_author_name_only_to_author_and_staff` |
| AC-009-5, -6, -9, -12, -13 (modified) | the existing `ac_009_*` tests, extended with the published → rejected transition, `is_public` on the worker's publish, a signed-out reader, and the new response field |
| AC-009-15 (modified) | `ModerationPage.test.tsx` (AC-009-15: the new caption) |
| AC-009-18 (modified) | `ac_009_18_ticket_and_replies_report_is_public`; `TicketPage.test.tsx` or `NewTicketPage.test.tsx` (AC-009-18: the public caption and the staff-only caption); `TicketActivity.test.tsx` (AC-009-18: "Not public" only on a public ticket) |
| AC-006-39 | `ac_006_39_signed_out_rows_and_counts_are_public_only`, `ac_006_39_q_never_matches_non_public_tickets_signed_out`, `ac_006_39_signed_out_mine_is_401_first`, `ac_006_39_signed_out_validation_matches_signed_in` |
| AC-006-40 | `ac_006_40_scope_for_every_role_signed_out_and_mine`, `ac_006_40_user_sees_own_and_public_but_not_others_published` |
| AC-006-41 | `ac_006_41_public_ticket_is_readable_signed_out`, `ac_006_41_non_public_tickets_are_404_signed_out`, `ac_006_41_public_ticket_shows_only_public_replies`, `ac_006_41_author_names_are_null_for_public_readers`, `ac_006_41_subjects_are_never_serialized`, `ac_006_41_can_reply_is_false_signed_out` |
| AC-006-42 | `ac_006_42_every_ticket_response_is_private_signed_out_too` |
| AC-006-43 | `TicketQueuePage.test.tsx` (AC-006-43: signed-out list and caption, User caption, no caption for staff; axe signed out) |
| AC-006-44 | `TicketQueuePage.test.tsx` (AC-006-44: signed-out empty state; `401` still shows the sign-in prompt) |
| AC-006-45 | `TicketPage.test.tsx` or `NewTicketPage.test.tsx` (AC-006-45: no "Filed by" row without a name; no reply form signed out; markup renders as text), `TicketActivity.test.tsx` (AC-006-45: role-only entries) |
| AC-006-46 | `ModerationPanel.test.tsx` (AC-006-46: visibility words per state; which buttons show; nothing for own items or non-Moderators; confirmation, Cancel and focus; busy text; `200` announcement and focus; `409` with Reload; `401`; other errors keep the note; note validation; axe), `TicketActivity.test.tsx` (AC-006-46: the per-reply control) |
| AC-006-47 | `e2e/public-tickets.spec.ts` (AC-006-47), `e2e/a11y.spec.ts` (AC-006-47: 4 views × 2 themes × 2 viewports) |
| AC-006-6, -12, -17 (modified) | the existing `ac_006_6_*`, `ac_006_12_*` and `TicketQueuePage.test.tsx` (AC-006-17) tests, updated for signed-out public access |
| AC-004-25 | `RecentPublicTickets.test.tsx` (AC-004-25: heading, 5 newest, link to the queue, no count), `HomePage.test.tsx` (AC-004-25: only when signed out; before Human status) |
| AC-004-26 | `RecentPublicTickets.test.tsx` (AC-004-26: row contents, no author) |
| AC-004-27 | `RecentPublicTickets.test.tsx` (AC-004-27: loading, empty, error and Retry that refetches only the section; nothing while loading sign-in or signed in; axe) |
| AC-004-28 | `e2e/public-tickets.spec.ts` (AC-004-28), `e2e/a11y.spec.ts` (AC-004-28) |
| AC-004-20 to AC-004-23 (modified) | `HomePage.test.tsx` (AC-004-20 to AC-004-23: the signed-out row with Recent public tickets, DOM order, full-width Human status only while loading or after a `401`), `e2e/home-row.spec.ts` (AC-004-24: add the signed-out geometry and scroll checks) |

## Delta notes
- SPEC-009: if the living spec still lacks CHG-021's AC-009-21 to AC-009-24 (its delta notes asked for them, and as of this proposal SPEC-009 ends at AC-009-20), fold them in from `changes/archive/CHG-021-kb-editor/proposal.md` first, then add AC-009-25 to AC-009-30, apply the modifications above, move "public visibility" from the Why's follow-up sentence to done, add Q256 to Q259 to `decisions`, and add this change's Security rows and Test map entries.
- SPEC-006: add AC-006-39 to AC-006-47 under a "Public tickets (CHG-022)" heading; Scope moves "the public queue" and "public visibility" from Out to In; apply the modifications; add Q256, Q258, Q260 and Q263 to `decisions`; add an "Implementation (CHG-022)" paragraph with the real paths.
- SPEC-004: add AC-004-25 to AC-004-28; Scope moves "Recent public tickets" from Out to In; apply the modifications; add Q261 to `decisions`.
- `docs/features.md`: CHG-022 to Shipped with real paths and tests.
- `docs/architecture.md`: the read rule taking `Option<&CurrentUser>` and `shows_author_name` under Auth and roles; the `Scope` variants; "Every ticket response also carries `Vary: Cookie`" now includes signed-out responses.
- `design/design-spec.md` §5: the Ticket Queue row adds "Signed out, it lists public tickets (Q260)", and the Ticket Detail row adds "Moderators get Make Public and Take Down in a Moderation section (Q263)".
