# CHG-061: The Moderation "Edit" action

- Spec: SPEC-009 (Moderation), `touches: [api, web, db]` (unchanged), `trust-boundary: true` (unchanged, set since CHG-019: the spec owns who sees held content and who decides it. This change adds one Moderator-only write route that changes another account's published words, a table that keeps their original text, a new reader rule for that text, and a new kind of appeal). Adds AC-009-71 to AC-009-82. Modifies AC-009-5, -11, -12, -13, -15, -28, -31, -34, -40, -41, -42, -43, -44, -45, -46, -47, -48 and -49; SPEC-003's AC-003-41 and AC-003-45; SPEC-011's AC-011-5, AC-011-6 and AC-011-7; and SPEC-014's AC-014-2 and AC-014-8. Modifies no other criterion.
- Status: implemented. Touches no gated path (no `infra/`, no `.github/`, no IAM or secrets config, no Keycloak realm, no `compose.yaml` change), so the proposal and the build PR merge themselves once their checks pass. One new API route (`POST /api/moderation/items/{kind}/{id}/edit`), no new SPA route, one migration, no new dependency (the icons are Lucide's `Pencil` and `Eraser`, already installed).
- Depends on: CHG-019 (the Spicy box and decisions), CHG-022 (`is_public`, Make Public and Take Down), CHG-026 (rejected-text retention and the hourly purge), CHG-027 (appeals), CHG-033 (export and erasure), CHG-044 (internal notes), CHG-051 (notifications) and CHG-056 (the latest `account/erase.rs` steps and `legal-content.ts` statements), all merged; and **CHG-058, whose build is PR #192 (`factory/CHG-058`), still open when this was written. This proposal is specced against #192's branch: its `account/erase.rs` steps, its `account/export.rs`, its `legal-content.ts` wording, its `NotificationsPage.tsx` sentences and its SPEC-014 sections. The build must start only after #192 merges**, since both edit `account/erase.rs`, `account/export.rs`, `auth/tests/account.rs`, `legal-content.ts` and its test, `NotificationsPage.tsx` and its test, SPEC-003, SPEC-011 and SPEC-014. **It shares `tickets.rs` (`get_ticket`) and `lib/tickets-api.ts` with the CHG-059 build** (issue #188, `factory:build`, not started yet): if that build is open when this one is filed, file this one after it merges. **Independent of CHG-060** (PR #194: `HomePage.tsx`, `pages/home/*`, `e2e/home-assigned.spec.ts`, SPEC-004; this build edits none of them). PR #193 (the vitest patch, which touched `NewTicketPage.test.tsx`) has merged. **Independent of CHG-030** (PR #72), **CHG-031** (waits on #72), **CHG-034** (PR #78), PR #63, PR #116, issue #109 and the infra issues: it needs no cloud, no Keycloak change and no LLM call.
- Decisions: Q89 and Q230 (who moderates), Q90 (held content), Q228 and Q284 (notes and hashes), Q262 (notes stay away from authors), Q266 (legal text changes in the same PR), Q312 to Q319 (appeals), Q378 (no names for other readers), Q451 (axe in a change's own E2E file), Q485 (notes), Q560 (this change was next once CHG-058 merges), and Q566 to Q572 (this change).

## Why
Design-spec §5 describes the Moderation page as a "Queue of held items (score, category, excerpt), with approve, reject or edit actions and an audit trail". Approve and reject shipped with CHG-019, and Make Public, Take Down and Appeals since. Edit is the last action in that line that isn't built.

- **It fixes the all-or-nothing choice.** A Moderator looking at a held ticket that is fine except for a phone number, a home address or one line that breaks the Content Policy has two choices today: publish the whole thing, or reject the whole thing. Rejecting loses the useful part, and the author sees only "Not approved". Every moderation tool the site parodies lets a reviewer remove a part and keep the rest.
- **It finishes an approved design.** It's in design-spec §5 and has been the named next candidate since Q560.
- **It's the strongest candidate, now.** Q544, Q555 and Q560 passed it over each time for one reason: its build edits `legal-content.ts`, the export and the erasure, which the CHG-056 and then CHG-058 builds were editing. CHG-056 has merged and CHG-058 (#192) is close. The proposal edits only docs, so writing it now costs nothing, and the build waits for #192.

**It's chosen over the other candidates (Q566).** The search palette's gaps (Q496) are polish on a working feature; the CHG-044 and CHG-045 leftovers (Q469, Q474) finish nothing approved; design-spec §7's "Contacting the human…" loading line is real but small. Excluded as before: the app-side `acr`/`amr` check, anything needing PR #72, the infra issues, the "Generated" badge, assigning tickets to others, and streamed Agent replies.

**The edit is redaction only (Q567).** A Moderator can remove text, never add it: every removed part is replaced by the literal `[removed]`, and the API refuses anything else. A free edit would let a Moderator put words in an author's mouth under the author's name, which no "Edited by a moderator" badge undoes. Redaction covers the cases that matter (personal details, a line over the line) and keeps every removal visible to every reader.

## What changes and what doesn't
- **Changed:** a new `apps/api/src/moderation/edits.rs` (the route, `is_redaction`, `validate_edit`, the write, `item_edits` for Ticket Detail, the rate limit) and a new `moderation/tests/edits.rs`, with one `mod` line in `moderation/tests.rs`; `apps/api/src/moderation.rs` (the route, `editable` on queue items, Take Down refused while an edit appeal is open); `moderation/appeals.rs` (appeals of edits: appealability, filing, the list's `original`, restore and keep) and `moderation/tests/appeals.rs`; `moderation/retention.rs` (the original-text purge and its mask) and `moderation/tests/retention.rs`; `apps/api/src/tickets.rs` (`get_ticket` fills `moderatorEdit` on the ticket and its replies; `author_appeals` also looks at edited replies) and `tickets/replies.rs` (`ReplyDto` gains `moderator_edit`); `account/export.rs`, `account/erase.rs` and `auth/tests/account.rs`; a new migration `apps/api/migrations/20261226000001_moderation_edits.sql`; `notifications/tests/mod.rs` (the new decision values reach the feed). Web: `lib/moderation-api.ts` (`editItem`, `isRedaction`, `EDIT_REASONS`, the edit-appeal lines and types); a new `pages/moderation/EditForm.tsx` and its test; `pages/ModerationPage.tsx` (the "Edit" button) and its test; `pages/moderation/AppealCard.tsx` and its test; `pages/ticket/AppealForm.tsx` and its test; a new `pages/ticket/ModeratorEditNote.tsx` and its test; `pages/TicketPage.tsx`, `pages/ticket/TicketActivity.tsx` and their tests (`NewTicketPage.test.tsx`, `TicketActivity.test.tsx`); `lib/tickets-api.ts` (`ModeratorEdit` on `Ticket` and `Reply`); `pages/NotificationsPage.tsx` and its test; `lib/legal-content.ts` and its test; a new `apps/web/e2e/moderation-edit.spec.ts`; SPEC-009, SPEC-003, SPEC-011, SPEC-014, and design-spec §5's Moderation row.
- **Unchanged:** `POST /api/moderation/items/{kind}/{id}/decision` for approve, reject and make_public; the worker, the classifier, `decide` and every threshold (an edited item isn't classified again); KB revisions and the KB editor; Make Public and Take Down on Ticket Detail (`ModerationPanel.tsx`), apart from Take Down's new `409`; the Ticket Queue, Home, the search palette and Bot Profile (they read the item's text, which is the edited text, with no marker); `can_read`, `shows_author_name` and `auth.rs`; how appeals of rejections work; the rejected-text purge's 30 days; `main.rs` (the purge already runs hourly).

## Delta (ADDED: SPEC-009 Moderation)

**What can be edited (Q567)**
- **AC-009-71**: A Moderator shall be able to edit an item only when all of these hold, decided by one function, `moderation::edits::editability(...) -> Editability` (`Editable`, `NotEditable`), used by the route and by the queue's `editable` flag:
  - its kind is `ticket` or `reply` (an internal note is a reply). A KB revision never is: its author submits a new revision (AC-001-44)
  - its `moderation_status` is `held`
  - the Moderator isn't its author (plain subject equality, as AC-009-12 step 5)
  - no verdict on it scores `sexual/minors` at or above `HOLD_CATEGORY` (0.4). Such content is approved as it is or rejected, never partly published (fails closed, as AC-009-40)

  For a ticket, the editable text is `summary` and `description`; for a reply or note, `body`. The type, the affected human's name, role and tenure, impact, urgency and every other field are never editable: the Content Policy already rejects a ticket that names a real person.
- **AC-009-72**: An edit shall be a redaction, decided by one pure function, `is_redaction(original, edited) -> bool`, the same in Rust (`moderation/edits.rs`) and TypeScript (`lib/moderation-api.ts`), on trimmed text, counting Unicode scalars:
  - split `edited` on the literal marker `[removed]` into segments `s0 … sk` (`k` markers)
  - `k = 0`: true only if `edited == original`
  - `k ≥ 1`: true only if `original` starts with `s0`, ends with `sk`, and `s1 … s(k-1)` occur in `original` in that order, each starting at least one scalar after the end of the previous segment, with `sk` also starting at least one scalar after the end of `s(k-1)`. So every marker replaces at least one scalar, and every removal, even of one word, leaves a marker
  - the search is leftmost-first, which finds a placement whenever one exists

  `is_redaction` doesn't decide whether anything changed; AC-009-73 step 9 does. A test table covers: a marker at the start, middle and end; adjacent markers; a whole field replaced by one marker; a removal with no marker; added text; reordered text; multi-byte text; and an original that already contains `[removed]`.

**The edit route (Q567, Q568)**
- **AC-009-73**: When a Moderator sends `POST /api/moderation/items/{kind}/{id}/edit` with `{ "summary": "…", "description": "…", "reason": "…", "note": "…" }` for a ticket, or `{ "body": "…", "reason": "…", "note": "…" }` for a reply (`note` optional), the API shall replace the item's text with the edited text, publish it as an approval does, and return `200` with `{ kind, id, moderation: "published", isPublic, edited: true }`. It runs its checks in this order, and the first failure wins:
  1. `Origin` isn't same-origin (ADR-0002): `403`
  2. no session: `401`
  3. no `moderator` role (`can_moderate()`): `403`
  4. `kind` isn't `ticket` or `reply`, `id` is malformed (AC-009-12's patterns), or the item doesn't exist: `404`
  5. the Moderator is the item's author: `403` with "You can't review your own content."
  6. body over 32 KiB (`TICKET_MAX_BYTES`): `413`
  7. not a JSON object with exactly the kind's keys (`summary`, `description`, `reason` and an optional `note`; or `body`, `reason` and an optional `note`), all strings: `400`
  8. a field fails its rule, with `"field"`, checked in key order: `summary` 5–120 and `description` 10–4,000 after trimming (AC-006-2's rules and messages); `body` 1–2,000 after trimming (AC-006-22's); a text field that isn't a redaction of the stored text (AC-009-72): "You can only remove text. Replace each part you remove with [removed]."; `reason` isn't `personal_data` or `content_policy`: "Choose why you're editing it."; the trimmed `note` is over 280: "Keep notes to 280 characters or fewer."
  9. no text field changed: `400` with `"field": "summary"` (ticket) or `"field": "body"` (reply) and "Remove something, or approve it as it is."
  10. the item isn't `held` (checked under the row lock): `409` with AC-009-12's "This item was already reviewed." and nothing is written
  11. AC-009-71's `sexual/minors` rule (under the lock): `409` with `"code": "not_editable"` and "This content can't be edited. Approve or reject it."
  12. the Moderator has made 30 edits in the last 60 minutes (`EDIT_RATE_LIMIT = 30`, `EDIT_RATE_WINDOW = 3600 s`, constants in `edits.rs`): `429` with "You've edited 30 items in the last hour. Try again later." and `Retry-After` (whole seconds until the oldest of those 30 leaves the window, at least 1)

  Every response carries `Cache-Control: no-store` and `Vary: Cookie`. Step 9 compares the stored text with the trimmed edited text. Steps 10 to 12 run inside AC-009-74's transaction.
- **AC-009-74**: An edit shall be one transaction:
  1. lock the item row (`FOR UPDATE`) and re-check steps 10 and 11
  2. take a transaction advisory lock on the Moderator (`pg_advisory_xact_lock(hashtextextended('moderation_edit:' || subject, 0))`), then count their `moderation_edit` rows from the last 60 minutes (step 12), so two edits at once can't pass the limit together
  3. insert one `moderation_decision` row (AC-009-13) with `decision = 'edit_approve'`, the SHA-256 of the **original** text (the text the verdict saw, so the row stays an eval label), the latest verdict's id, the Moderator's subject and name from the session, and the trimmed note
  4. insert one `moderation_edit` row (AC-009-75): the item, that decision's id, the Moderator's subject and name, the reason, the original text, the SHA-256 of the original and of the edited text (as AC-009-6 joins a ticket's text), `retain_from = now()`
  5. update the item `SET <text fields> = <edited>, moderation_status = 'published', is_public = <as AC-009-27: true, and never on a note>, moderation_decided_at = now(), moderator_edited_at = now() WHERE <key> AND moderation_status = 'held'`

  If the guarded update changes no row the transaction rolls back and the response is step 10's `409`. Two Moderators acting on the same held item at once (two edits, or an edit and an approve or reject) get one `200` and one `409`, and exactly one decision row. The log line carries the kind, id, `decision = "edit_approve"` and the reason code, never the text, note or subjects.

**Storage (Q568)**
- **AC-009-75**: A migration (`20261226000001_moderation_edits.sql`) shall, safe to replay (AC-001-18):
  - create `moderation_edit`: `id BIGSERIAL`, `item_kind` (`ticket` or `reply`), `ticket_number` and `reply_id` (exactly one set, matching the kind, `ON DELETE CASCADE`), `decision_id BIGINT NOT NULL REFERENCES moderation_decision`, `moderator_subject`, `moderator_name`, `reason` (`personal_data` or `content_policy`), `original_summary`, `original_description` and `original_body` (`TEXT NULL`; the ticket pair is set exactly for a ticket and `original_body` exactly for a reply), `original_sha256` and `edited_sha256` (64 lowercase hex), `created_at`, `retain_from TIMESTAMPTZ NOT NULL`, `original_purged_at` and `restored_at` (`TIMESTAMPTZ NULL`)
  - a check that the original text is non-empty unless `original_purged_at` is set, and `''` when it is
  - unique indexes on `ticket_number WHERE item_kind = 'ticket'` and on `reply_id WHERE item_kind = 'reply'` (an item is held at most once, so it's edited at most once), an index on `(moderator_subject, created_at)` for the rate limit, and a partial index on `retain_from WHERE original_purged_at IS NULL` for the purge
  - add `moderator_edited_at TIMESTAMPTZ NULL` to `ticket` and `ticket_reply`, with a check `moderator_edited_at IS NULL OR moderation_status IN ('published', 'rejected')` (an edited item can later be taken down)
  - replace each table's `appeal_open` check (dropped by name if present) with `NOT appeal_open OR (moderation_status = 'rejected' AND content_purged_at IS NULL) OR (moderation_status = 'published' AND moderator_edited_at IS NOT NULL)`, so an appeal can be open on an edited, published item (AC-009-79)
  - add `appeal_on TEXT NOT NULL DEFAULT 'rejection'` to `moderation_appeal`, checked `IN ('rejection', 'edit')`
  - widen `moderation_decision`'s `decision` check (dropped by name, then added) with `edit_approve`, `appeal_restore` and `appeal_keep`

  The app writes a `moderation_edit` row only on an edit, and afterwards changes only `retain_from` (AC-009-79's keep), `restored_at` (restore), the original text with `original_purged_at` (AC-009-76, restore, erasure), and the Moderator's subject and name (erasure). It never deletes one; a deleted item's rows go by cascade.

**Keeping the original (Q568)**
- **AC-009-76**: The original text shall be kept for 30 days from `retain_from` (the edit, or the decision on an appeal of it that kept the edit), never while an appeal of the edit is open, and then deleted, through CHG-026's purge:
  - `purge_rejected` gains an edit step after the item batches: in batches of at most 500, oldest `retain_from` first with `FOR UPDATE SKIP LOCKED`, `SET original_summary = '', original_description = '', original_body = '', original_purged_at = now()` (each to `''` only where it's set for the kind) on rows with `original_purged_at IS NULL AND retain_from <= now() - make_interval(days => 30)` whose item has no open appeal (`NOT appeal_open`). It then deletes the reason of an upheld appeal of an edit whose original was just purged, as AC-009-47 does for rejections. `PurgeCounts` gains `edits`, and the log line its count
  - reads treat the original as deleted from the moment it's due, as AC-009-37 does, through one SQL expression in `retention.rs`, `edit_original_deleted_sql`
  - restoring the original on appeal (AC-009-79) clears the stored copy at once (`original_purged_at = now()`, `restored_at = now()`), since the item holds that text again

**What readers see (Q569)**
- **AC-009-77**: `GET /api/tickets/:number` shall add `moderatorEdit` to the ticket and to each reply: `null` unless the item's `moderator_edited_at` is set. Then:
  - for the item's author (`is_author`) and for a viewer who `sees_unpublished()` (Moderators and Admins): `{ editedAt, reason, original }`, where `reason` is `personal_data` or `content_policy` and `original` is `{ summary, description }` (ticket) or `{ body }` (reply), or `null` once deleted (AC-009-76)
  - for every other reader (Agents, other Users, signed out): `{ editedAt, reason: null, original: null }`

  `editedAt` is `moderator_edited_at` (ISO 8601 UTC). The Moderator's name, subject and note are never returned here. One query in `edits::item_edits` serves the ticket and all its replies; `get_ticket` calls it once.
- **AC-009-78**: Ticket Detail shall show, for an item whose `moderatorEdit` isn't `null`:
  - to every reader: a neutral text badge "Edited by a moderator" (Lucide `Eraser`, `aria-hidden`), after the ticket's moderation caption (AC-009-18) or after a reply's time, like the "Not public" badge. The `[removed]` markers are part of the text and render as text
  - when `reason` isn't `null` (the author, Moderators and Admins), a note in `ModeratorEditNote.tsx`, inside the ticket's header after the caption, or under the reply's body: the line "A moderator removed personal details before publishing this." or "A moderator removed content that breaks the Content Policy before publishing this." ("Content Policy" a link to `/legal/content-policy#held`), the time in `<time>`, then a native `details` element whose `summary` reads "Show the original text" (author: "Show your original text") holding the original summary as a paragraph and description as paragraphs, or the body as paragraphs. When `original` is `null`, the `details` is replaced by the line "The original text was deleted 30 days after the edit." (author: "Your original text was deleted 30 days after the edit.")
  - for the author, after that note, the appeal state from `appeal` (AC-009-48 as modified), with the edit button and lines of AC-009-80

  Every string from the API renders as React text only, never as HTML and never auto-linked. Copy is plain, with no jokes (design-spec §6.4).

**Appeals of edits (Q570)**
- **AC-009-79**: The author shall be able to appeal an edit once, through the existing appeal routes:
  - **appealable**: `appealability` (AC-009-40) also returns `Available` for a ticket or reply that is `published`, has `moderator_edited_at` set, whose original isn't deleted (`Closed` once it is), that was never appealed, and with no `sexual/minors` verdict at or above 0.4. A `rejected` item, edited or not, keeps AC-009-40's rejection rule. One appeal per item, ever, still holds: an author who appealed the edit can't later appeal a take-down, and the reverse
  - **filing** (AC-009-41, AC-009-42): the `409` code `not_rejected` keeps its code, and its message becomes "Only content that wasn't approved, or that a moderator edited, can be appealed." The new row has `appeal_on = 'edit'` and `appealed_decision_id` the item's `edit_approve` decision; the item's guarded update is `WHERE moderation_status = 'published' AND moderator_edited_at IS NOT NULL AND NOT appeal_open` for an edit (unchanged for a rejection)
  - **deciding** (AC-009-45, AC-009-46): the body is still `overturn` or `uphold`. For `appeal_on = 'edit'`, under the item's row lock:
    - **overturn** (restore): update the item `SET <text fields> = <original from moderation_edit>, moderator_edited_at = NULL, appeal_open = false WHERE <key> AND moderation_status = 'published' AND appeal_open`, set the edit row's `restored_at` and clear its copy (AC-009-76), and write a decision row `appeal_restore` hashing the edited text the item held. `is_public` doesn't change. AC-009-46's `sexual/minors` re-check still refuses it
    - **uphold** (keep): update the item `SET appeal_open = false WHERE <key> AND moderation_status = 'published' AND appeal_open`, set the edit row's `retain_from = now()` (so the original's 30 days restart from the decision, as Q317), and write `appeal_keep`
    - step 6 (the caller made the appealed decision) covers the Moderator who made the edit. The response's `moderation` is `published` either way
  - **Take Down while an edit appeal is open**: AC-009-28's `take_down` returns `409` with "This item has an open appeal. Decide the appeal first." and writes nothing, and its guarded update adds `AND NOT appeal_open`, so an appeal can't be stranded on a rejected item it can't restore
  - **the list** (AC-009-44): each item gains `appealOn` (`rejection` or `edit`); for an edit, `original` is `{ by: "moderator", decision: "edit_approve", moderatorName, note, decidedAt, edit: { reason, original } }`, where `original` is the stored original text (never `null` while the appeal is open), and `content` is the item's current, edited text
- **AC-009-80**: The web shall show appeals of edits:
  - **the author** (Ticket Detail, AC-009-49): `available` gives a secondary "Appeal This Edit" (ticket) or "Appeal" (reply) that opens the appeal form with the label "Why should a moderator restore your original text?" (the helper, count, buttons, checks and states are AC-009-49 and AC-009-50's); `open`: "Appeal sent. A different moderator will review the edit. Your original text won't be deleted while the appeal is open."; `upheld`: "Appeal reviewed. The edit stands. Your original text will be deleted 30 days after the appeal was decided."; `overturned`: nothing (the original is back and the badge is gone); `closed`: nothing (the note says the original was deleted)
  - **the Appeals view** (AC-009-52): an edit's card says "Original decision: Edited by Name." with the time, the reason as AC-009-78's line, and "Note: …" when present; then "Author's appeal"; then "Edited text" (the current content, as AC-009-15) and "Original text" (the stored original, same layout); then the note field and "Restore Original" (primary) and "Keep Edit" (secondary). `isOwn` and `isOwnDecision` work as AC-009-52. Deciding follows AC-009-53, with "Restoring…" and "Keeping…", and the announcements "INC0000123 restored on appeal." and "Edit on reply on INC0000123 kept."

**The Spicy box (Q567)**
- **AC-009-81**: Each held ticket or reply card (AC-009-15) whose queue item has `editable: true` shall show a third button, "Edit" (secondary, Lucide `Pencil` `aria-hidden`), after "Approve" and "Reject". Pressing it replaces the note and buttons with the edit form, `EditForm.tsx`, and moves focus to its first field:
  - the line "You can only remove text. Replace each part you remove with [removed]. Readers see that a moderator edited it."
  - for a ticket, "Summary" (a text input) and "Description" (a `textarea`); for a reply, "Reply", for a note, "Internal note" (a `textarea`); each prefilled with the stored text, at least 44 px tall, with a live character count
  - a `fieldset` with the legend "Why are you editing it?" and two native radios, neither checked: "To remove personal details" (`personal_data`) and "To remove content that breaks the Content Policy" (`content_policy`)
  - the existing "Note (optional)" with "Only moderators see notes.", carrying over anything typed before
  - "Publish Edit" (primary) and "Cancel" (secondary)

  On "Publish Edit" it checks on the client first, in this order, showing the first failure inline on its field, tied with `aria-describedby` and `aria-invalid`, with focus on the field: no text changed ("Remove something, or approve it as it is."), not a redaction (AC-009-72's message), AC-006-2's or AC-006-22's lengths, no reason ("Choose why you're editing it."), note over 280. Then it sends `POST …/edit` with both buttons disabled and "Publishing…" on the pressed one, and:
  - on `200`: removes the card, lowers the count, announces "INC0000123 edited and published.", "Reply on INC0000123 edited and published." or "Internal note on INC0000123 edited and published." in the polite live region, and moves focus as AC-009-16
  - on `409` "already reviewed": removes the card and announces "INC0000123 was already reviewed." (AC-009-16)
  - on `409` `not_editable`, `429`, or `400` with a `field`: keeps everything typed and shows the API's message (on that field for a `400`, otherwise in an alert inside the card)
  - on `401`: AC-009-16's signed-out line; on any other failure: "We couldn't save the edit. Check your connection and try again." in an alert inside the card
  - "Cancel" discards the edits (the note stays), restores the buttons and returns focus to "Edit"

  The queue item (AC-009-11) gains `editable`, computed on the server by `editability`, so the page never works out the rules itself. Tokens only; axe-clean in both themes at both widths with the form open and an error showing.

**The suite (Q571)**
- **AC-009-82** (E2E): The Playwright suite (`e2e/moderation-edit.spec.ts`), at both viewports, finding its own items by ticket number, shall:
  - as `user`, file a ticket with `spicy-hold` and "Call me on 555-0100" in the description. As `moderator`, find its card, press "Edit", remove "555-0100" without a marker, press "Publish Edit" and see the redaction error on "Description"; type `[removed]` in its place, choose "To remove personal details", publish, and hear "… edited and published."
  - signed out, open the ticket (now public): see "Edited by a moderator", "Call me on [removed]", no "555-0100" anywhere on the page, and no "Show the original text"
  - as `user`, see "A moderator removed personal details before publishing this.", open "Show your original text" and see "555-0100"; press "Appeal This Edit", send a reason, and see the `open` line
  - as `moderator`, open Appeals and see "You made this decision. Another moderator or an admin needs to review the appeal." and no buttons; as `moderator2`, see "Edited by", both texts, and press "Restore Original"
  - signed out, see the original description with "555-0100" and no badge
  - as `user`, reply on another of their tickets with `spicy-hold`; as `moderator`, edit the reply, choose "To remove content that breaks the Content Policy", publish; as `employee`, see the badge and the redacted reply, and no "Show the original text"
  - run axe (the AC-002-2 tags) on `/moderation` with the edit form open and an error showing, on Ticket Detail as the author with the original shown, and on the Appeals card for an edit, in both themes

  Axe runs in this file, not `e2e/a11y.spec.ts` (Q451).

## Delta (MODIFIED)

SPEC-009:
- **AC-009-5** (modified): the transitions add `held` → `published` by a Moderator's edit (AC-009-73). A published item's text changes only by an edit's restore on appeal (AC-009-79); its status doesn't.
- **AC-009-11** (modified): each held ticket or reply carries `editable` (AC-009-81); KB revisions carry `false`.
- **AC-009-12** (modified): unchanged for its four decisions. Edits have their own route (AC-009-73). `take_down`'s step 9 gains AC-009-79's open-appeal `409`.
- **AC-009-13** (modified): decision rows may record `edit_approve`, `appeal_restore` and `appeal_keep`. Each is an eval label like the others; an `edit_approve` row's hash is the original text's.
- **AC-009-15** (modified): the held card's actions are "Approve", "Reject" and, when `editable`, "Edit" (AC-009-81).
- **AC-009-28** (modified): `take_down` on an item with `appeal_open` is `409` "This item has an open appeal. Decide the appeal first." (AC-009-79).
- **AC-009-31**, **AC-009-34** (modified): the purge also deletes edit originals 30 days after `retain_from` (AC-009-76); rejected-text retention itself is unchanged.
- **AC-009-40** to **AC-009-46** (modified): as AC-009-79: edits are appealable, filed and decided through the same routes, with `appeal_on` on the row.
- **AC-009-47** (modified): an upheld appeal of an edit loses its reason when the original is purged; an overturned one keeps it.
- **AC-009-48** (modified): `appeal` is also non-null for the author of an item with `moderator_edited_at` set, and gains `on` (`rejection` or `edit`) so the page picks the right lines.
- **AC-009-49** (modified): the edit lines and button are AC-009-80's.

SPEC-003:
- **AC-003-41** (modified): each exported ticket and reply carries `moderatorEdit`, read from its `moderation_edit` row (so it's there even after a restore): `null` when there's none, otherwise `{ reason, editedAt, original, restoredAt }`, where `original` is the kept original text, or `null` once deleted or restored (`restoredAt` says which). The Moderator's name and note aren't exported (`notIncluded`'s "Moderators' names and notes on your content." stays true). Each exported appeal carries `on`. A Moderator's own edits are already in `moderatorDecisions` as `edit_approve` rows with their notes; the original text, someone else's words, isn't in the Moderator's export.
- **AC-003-45** (modified): erasure, before the anonymizing steps, clears the original text of every edit of the account's tickets and replies (`moderation_edit.purged`: `''` and `original_purged_at = now()`), and, with the other anonymizing steps, sets `moderator_subject = 'system:deleted'` and `moderator_name = ''` on the edits the account made as a Moderator (`moderation_edit.anonymized`). The existing steps already withdraw an open appeal of an edit and clear `appeal_open` (they join on the appeal, whatever its kind), and delete appeal reasons.

SPEC-011:
- **AC-011-5** (modified): the Privacy Policy says:
  - in `moderation`, after the sentence on decisions: "If a Moderator removes part of something you wrote before publishing it, we keep your original text, the reason, and which Moderator edited it."
  - in `who-can-see-it`, a new statement after "Content that hasn't passed review…": "Edited content: anyone who can read it sees that a Moderator edited it, and where text was removed. Only you, Moderators, and Admins see why, and your original text."
  - in `retention`, after the rejected-content bullet: "Your original text, when a Moderator edited what you wrote: deleted 30 days after the edit. If you appeal, it isn't deleted while the appeal is open, and if the edit stands, it's deleted 30 days after the appeal is decided."
  - in the download's list: "…with the result of each moderation check and decision, and your original text where a Moderator edited it"
  - in the deletion statement (what happens when you delete your account), a new sentence after the one on rejected content, which stays as it is: "Where a Moderator edited something you wrote, your original text is deleted at once too." This is about erasure only: outside erasure the original is kept as AC-009-76 says (30 days from the edit or the appeal decision, or until a restore), which the `retention` bullet above states. And "If you were a Moderator, your decisions, edits, and notes stay, without your name."

  The `updated` date moves to the build's date.
- **AC-011-6** (modified): the Terms of Use's `moderation` section reads "We may hold, reject, edit, or take down any content…" and "You can appeal a rejection, takedown, or edit once…". The `updated` date moves to the build's date.
- **AC-011-7** (modified): the Content Policy's `held` section gains a paragraph after "Held content is visible only…": "Instead of rejecting held content, a Moderator may remove the part that breaks this policy, or your personal details, and publish the rest. They only remove text: each removed part reads [removed], and the content is marked “Edited by a moderator”. You see why, and your original text, for 30 days." The `appeals` section's first paragraph adds "…or if a Moderator edited it, you can appeal once…", and a new paragraph: "If you appeal an edit, a Moderator who didn't make it, or an Admin, either restores your original text or keeps the edit." The summary bullets are unchanged. The `updated` date moves to the build's date.

SPEC-014:
- **AC-014-2** (modified): `decision` may also be `edit_approve`, `appeal_restore` or `appeal_keep`.
- **AC-014-8** (modified): the sentence table adds:

  | Item | Sentence |
  |---|---|
  | `decision` `edit_approve` | "A Moderator edited and published <your thing>." |
  | `decision` `appeal_restore` | "Your appeal was accepted: your original text on <your thing> is back." |
  | `decision` `appeal_keep` | "Your appeal was decided: the edit to <your thing> stands." |

## Design

```mermaid
flowchart LR
  H[Held ticket or reply] -- Approve --> P[published]
  H -- Reject --> R[rejected]
  H -- "Edit (redaction only)" --> E[published, edited text<br/>moderator_edited_at set]
  E -. original, reason, hashes .-> ME[(moderation_edit<br/>original kept 30 days)]
  E -- author appeals --> A{Appeal of the edit}
  A -- Restore Original --> P2[published, original text<br/>no badge]
  A -- Keep Edit --> E2[published, edited text<br/>original's 30 days restart]
  E -- Take Down --> R
```

- **Edit and publish in one step.** The design spec lists edit beside approve and reject, as an action on a held item. Editing without publishing would leave a held item that a second Moderator must approve, with the text they're approving not the text the classifier saw. An edit is therefore an approval of the redacted text, recorded as `edit_approve`. Editing published content is left out (Take Down exists for that, and redacting live content needs its own rules on caches and notifications).
- **Redaction only, enforced by the API.** The `[removed]` marker makes every removal visible, so a reader can't be misled about what the author wrote, and the subsequence rule makes it impossible to add or reorder words. The client runs the same function so the Moderator learns at once, but the API decides.
- **In place, with the original aside.** The edited text replaces the item's columns, so every read that already exists (the queue, Home, search, notifications, Bot Profile, the public API) shows only the edited text with no change: the removed personal details are gone everywhere at once. The original goes to `moderation_edit`, which only the author, Moderators and Admins can read through the API.
- **No second classification.** A Moderator's approval already overrides the classifier for held content (AC-009-12). Removing text can't make content more harmful than the original the Moderator could have approved, and content with a `sexual/minors` signal can't be edited at all.
- **Two reasons, not free text.** The reason is shown to the author, so it's a fixed choice in plain words; the free-text note stays Moderator-only (Q262).
- **The author's recourse is an appeal.** Rejected content can be appealed; content that was edited should be too, or editing would be the less accountable action. The existing appeal machinery carries it: one appeal per item, a different Moderator or an Admin decides, and the original is kept while it's open.
- **The audit trail is the record.** Each edit is a `moderation_edit` row and an `edit_approve` decision row, with the Moderator, reason, both hashes and the time; an appeal adds its own decision row. A page listing the trail is left out (Q572).
- **A rate limit Moderators won't meet.** 30 edits an hour is far above a Moderator's pace on a queue that rarely holds more than a page; it bounds what a stolen Moderator session can rewrite.

## Security
`trust-boundary: true` is the spec's. This change lets a Moderator change words published under another account's name, keeps text that was removed for a reason, and widens who can open an appeal on a published item.

| STRIDE | Threat | Mitigation | Test |
|---|---|---|---|
| Spoofing | A User, Agent, Admin without `moderator`, or signed-out caller edits an item | `401` without a session, `403` without `can_moderate()`, before anything is read (AC-009-73 steps 2 and 3) | `moderation/tests/edits.rs`: `ac_009_73_edits_need_a_moderator`, `ac_009_73_checks_run_in_order_and_the_first_failure_wins` |
| Spoofing | A Moderator puts words in the author's mouth, published under the author's name | Redaction only: the API refuses any edit that adds, changes or reorders text, and every removal reads `[removed]` (AC-009-72); every reader sees "Edited by a moderator" (AC-009-78) | `edits.rs` unit tests: `ac_009_72_is_redaction_table`, `ac_009_72_added_or_reordered_text_is_not_a_redaction`, `ac_009_72_a_removal_without_a_marker_is_not_a_redaction`; `moderation/tests/edits.rs`: `ac_009_73_a_non_redaction_is_400_on_its_field`; `ModeratorEditNote.test.tsx`: `AC-009-78 every reader sees the badge` |
| Spoofing | The edit is recorded under another Moderator's name | Subject and name come from the session; the body's strict shape rejects extra keys (AC-009-73 step 7, AC-009-74) | `ac_009_74_edit_rows_take_the_moderator_from_the_session`, `ac_009_73_extra_fields_are_400` |
| Tampering | A cross-site request edits an item in a Moderator's name | Same-origin `Origin` check first (ADR-0002) | `ac_009_73_cross_origin_or_missing_origin_is_403` |
| Tampering | An edit races an approve, reject or second edit, and the item ends up with two decisions or mixed text | Row lock, the `held` guard on the update and the decision row in one transaction; the loser gets `409` and writes nothing (AC-009-74) | `ac_009_74_concurrent_edit_and_approve_give_one_200_and_one_409`, `ac_009_74_concurrent_edits_write_one_row` |
| Tampering | SQL or markup injected through the edited text, reason, note, `kind` or `id` | Values bound; `reason` is one of two codes; `kind` and `id` checked before any query; every string renders as React text (AC-009-73, AC-009-78) | `ac_009_73_values_are_bound_so_sql_in_the_text_is_just_text`, `ac_009_73_malformed_kind_or_id_is_404`; `ModeratorEditNote.test.tsx`: `AC-009-78 markup in the original renders as text` |
| Tampering | The stored original is altered, so the record or an appeal shows the wrong text | The app writes the original only at the edit and only clears it (purge, restore, erasure); both hashes are kept forever, so a mismatch is detectable (AC-009-75) | `ac_009_75_original_and_edited_hashes_are_stored`, `ac_009_75_original_is_empty_only_once_purged` |
| Repudiation | A Moderator denies an edit, or its reason | `moderation_edit` and an `edit_approve` decision row hold the Moderator's subject and name, the reason, both hashes, the note and the database time; neither is deleted by the app (AC-009-74, AC-009-75) | `ac_009_74_edit_writes_one_decision_and_one_edit_row` |
| Repudiation | An author disputes what they wrote, or what was removed | The original is kept 30 days (longer while an appeal is open) and shown to the author; the hashes stay after it's deleted (AC-009-76) | `ac_009_76_original_is_kept_while_an_appeal_is_open`, `ac_009_77_author_gets_the_original` |
| Information disclosure | The removed text (personal details) reaches other readers through Ticket Detail, the queue, Home, search, notifications or the public API | The edited text replaces the item's columns, so every existing read sees only it; `original` and `reason` go only to the author and `sees_unpublished()` viewers (AC-009-77) | `ac_009_77_other_readers_get_no_original_or_reason`, `ac_009_77_signed_out_get_no_original`, `ac_009_74_queue_and_search_read_the_edited_text`; `e2e/moderation-edit.spec.ts`: `AC-009-82 signed out sees the redacted text only` |
| Information disclosure | The original outlives the 30 days the Privacy Policy promises, or an erased account's | Reads mask it from its due time; the hourly purge clears it; erasure clears it at once (AC-009-76, AC-003-45) | `ac_009_76_reads_mask_the_original_at_30_days_before_the_purge`, `ac_009_76_purge_clears_due_originals_in_batches`, `ac_003_45_erasure_clears_edit_originals` |
| Information disclosure | A shared cache or log keeps the original or the edit | `no-store` and `Vary: Cookie` on the route and Ticket Detail (as today); logs carry kind, id, decision and reason code only (AC-009-74) | `ac_009_73_every_edit_response_is_private`, `ac_009_74_edit_logs_never_include_text` |
| Information disclosure | **Accepted.** Every reader can see that something was removed, and where | The marker is the point: a reader must know the text isn't all the author's. Its reason and the original stay private | None (by design) |
| Denial of service | A stolen Moderator session rewrites the held queue, or sends huge bodies | 30 edits per Moderator per hour with `Retry-After`, counted under a per-Moderator advisory lock; 32 KiB body limit; AC-006-2's field lengths (AC-009-73 steps 6 and 12) | `ac_009_73_rate_limit_is_30_an_hour_with_retry_after`, `ac_009_74_concurrent_edits_cant_pass_the_rate_limit`, `ac_009_73_bodies_over_32_kib_are_413` |
| Denial of service | A large first purge of originals locks `moderation_edit` | Batches of 500 with `FOR UPDATE SKIP LOCKED` and a partial index, off the request path in the existing hourly task (AC-009-76) | `ac_009_76_purge_clears_due_originals_in_batches` |
| Elevation of privilege | A Moderator edits their own content to publish it | Step 5 `403`, as decisions (AC-009-73) | `ac_009_73_moderators_cant_edit_their_own_content` |
| Elevation of privilege | Editing publishes content the classifier would reject, or content flagged as sexual content involving minors | Only `held` items (a reject verdict never holds); a `sexual/minors` signal at 0.4 or above makes the item not editable, re-checked under the lock; KB revisions excluded (AC-009-71) | `ac_009_71_editability_rules`, `ac_009_73_minors_signal_is_409_not_editable`, `ac_009_73_kb_revisions_are_404` |
| Elevation of privilege | The editing Moderator decides the appeal of their own edit, or a Take Down strands an open appeal | AC-009-45 step 6 covers the edit's Moderator; Take Down is `409` while an appeal is open, and its guard adds `NOT appeal_open` (AC-009-79) | `moderation/tests/appeals.rs`: `ac_009_79_the_editing_moderator_cant_decide_the_appeal`, `ac_009_79_take_down_is_409_while_an_edit_appeal_is_open` |

**Accepted:** a Moderator can remove words so that what remains reads differently from what the author meant ("I do [removed] agree"). The marker, the badge, the author's view of the original and the appeal are the mitigations; the API can't judge meaning.

## Test plan
- **API, unit** (`moderation/edits.rs`): `is_redaction`'s table; `editability`; `validate_edit` for each field rule and message.
- **API, Postgres** (`moderation/tests/edits.rs`, `moderation/tests/appeals.rs`, `moderation/tests/retention.rs`, `auth/tests/account.rs`, `notifications/tests/mod.rs`): the route's check order and every status; the transaction's rows and guards; races; the rate limit; what each reader gets on Ticket Detail; the migration's checks and replay; edit appeals, restore and keep; Take Down's `409`; the original's masking, purge and the upheld reason; export and erasure; the new decision values in the feed.
- **Web, unit** (`pages/moderation/EditForm.test.tsx`, `ModerationPage.test.tsx`, `pages/moderation/AppealCard.test.tsx`, `pages/ticket/AppealForm.test.tsx`, `pages/ticket/ModeratorEditNote.test.tsx`, `ticket/TicketActivity.test.tsx`, `NewTicketPage.test.tsx`, `NotificationsPage.test.tsx`, `lib/moderation-api.test.ts` (new), `lib/legal-content.test.ts`): the form, its checks and every response; the badge and note per audience; the appeal lines; the sentences; the legal text; axe in both themes at both widths.
- **E2E** (`e2e/moderation-edit.spec.ts`): AC-009-82.

| AC | Tests |
|---|---|
| AC-009-71 | `edits.rs`: `ac_009_71_editability_rules` (held only, ticket and reply only, not own, minors signal); `moderation/tests/edits.rs`: `ac_009_71_notes_are_editable_and_stay_private`, `ac_009_73_kb_revisions_are_404` |
| AC-009-72 | `edits.rs`: `ac_009_72_is_redaction_table`, `ac_009_72_added_or_reordered_text_is_not_a_redaction`, `ac_009_72_a_removal_without_a_marker_is_not_a_redaction`, `ac_009_72_counts_unicode_scalars`; `lib/moderation-api.test.ts`: `AC-009-72 isRedaction matches the API's table` (the same cases) |
| AC-009-73 | `moderation/tests/edits.rs`: `ac_009_73_checks_run_in_order_and_the_first_failure_wins`, `ac_009_73_edits_need_a_moderator`, `ac_009_73_cross_origin_or_missing_origin_is_403`, `ac_009_73_malformed_kind_or_id_is_404`, `ac_009_73_kb_revisions_are_404`, `ac_009_73_moderators_cant_edit_their_own_content`, `ac_009_73_bodies_over_32_kib_are_413`, `ac_009_73_extra_fields_are_400`, `ac_009_73_field_rules_and_messages`, `ac_009_73_a_non_redaction_is_400_on_its_field`, `ac_009_73_unchanged_text_is_400`, `ac_009_73_not_held_is_409`, `ac_009_73_minors_signal_is_409_not_editable`, `ac_009_73_rate_limit_is_30_an_hour_with_retry_after`, `ac_009_73_values_are_bound_so_sql_in_the_text_is_just_text`, `ac_009_73_every_edit_response_is_private` |
| AC-009-74 | `moderation/tests/edits.rs`: `ac_009_74_edit_writes_one_decision_and_one_edit_row`, `ac_009_74_edit_rows_take_the_moderator_from_the_session`, `ac_009_74_edit_publishes_and_makes_public_except_notes`, `ac_009_74_queue_and_search_read_the_edited_text`, `ac_009_74_concurrent_edit_and_approve_give_one_200_and_one_409`, `ac_009_74_concurrent_edits_write_one_row`, `ac_009_74_concurrent_edits_cant_pass_the_rate_limit`, `ac_009_74_edit_logs_never_include_text` |
| AC-009-75 | `moderation/tests/edits.rs`: `ac_009_75_migration_replays`, `ac_009_75_original_and_edited_hashes_are_stored`, `ac_009_75_original_is_empty_only_once_purged`, `ac_009_75_an_item_is_edited_once`, `ac_009_75_appeal_open_needs_rejected_or_edited_published`, `ac_009_75_decision_check_allows_the_new_values` |
| AC-009-76 | `moderation/tests/retention.rs`: `ac_009_76_purge_clears_due_originals_in_batches`, `ac_009_76_original_is_kept_while_an_appeal_is_open`, `ac_009_76_keep_restarts_the_30_days`, `ac_009_76_reads_mask_the_original_at_30_days_before_the_purge`, `ac_009_76_upheld_edit_appeal_reason_goes_with_the_original`, `ac_009_76_purge_counts_edits_and_never_logs_text` |
| AC-009-77 | `moderation/tests/edits.rs`: `ac_009_77_author_gets_the_original`, `ac_009_77_moderators_and_admins_get_the_original`, `ac_009_77_other_readers_get_no_original_or_reason`, `ac_009_77_signed_out_get_no_original`, `ac_009_77_never_names_the_moderator`, `ac_009_77_unedited_items_are_null` |
| AC-009-78 | `ModeratorEditNote.test.tsx`: `AC-009-78 every reader sees the badge`, `AC-009-78 the author sees the reason and their original`, `AC-009-78 a deleted original says so`, `AC-009-78 markup in the original renders as text`, `AC-009-78 has no axe violations` (both themes, both widths); `NewTicketPage.test.tsx`: `AC-009-78 the ticket header shows the badge and note`; `TicketActivity.test.tsx`: `AC-009-78 an edited reply shows the badge and note` |
| AC-009-79 | `moderation/tests/appeals.rs`: `ac_009_79_edited_items_are_appealable_once`, `ac_009_79_closed_once_the_original_is_deleted`, `ac_009_79_filing_sets_appeal_on_edit`, `ac_009_79_restore_puts_the_original_back_and_clears_the_badge`, `ac_009_79_keep_leaves_the_edit`, `ac_009_79_the_editing_moderator_cant_decide_the_appeal`, `ac_009_79_take_down_is_409_while_an_edit_appeal_is_open`, `ac_009_79_list_carries_the_edit_and_original`, `ac_009_79_concurrent_restores_give_one_200_and_one_409` |
| AC-009-80 | `AppealForm.test.tsx`: `AC-009-80 edit appeal button, label and lines`; `AppealCard.test.tsx`: `AC-009-80 an edit card shows both texts and Restore Original and Keep Edit`, `AC-009-80 deciding announces restored or kept`, `AC-009-80 has no axe violations` |
| AC-009-81 | `EditForm.test.tsx`: `AC-009-81 prefilled fields, reasons and note`, `AC-009-81 client checks in order with focus`, `AC-009-81 publishes and announces`, `AC-009-81 already reviewed removes the card`, `AC-009-81 not_editable, 429 and field errors keep the text`, `AC-009-81 signed out and other failures`, `AC-009-81 Cancel restores the buttons and focus`, `AC-009-81 has no axe violations` (both themes, both widths); `ModerationPage.test.tsx`: `AC-009-81 Edit shows only when editable` |
| AC-009-82 | `e2e/moderation-edit.spec.ts`: `AC-009-82 a moderator redacts and publishes a ticket`, `AC-009-82 signed out sees the redacted text only`, `AC-009-82 the author sees the original and appeals`, `AC-009-82 a second moderator restores the original`, `AC-009-82 an edited reply for other readers`, `AC-009-82 axe on the edit form, the note and the appeal card`, at both viewports |
| AC-009-5, -13 | `moderation/tests/edits.rs`: `ac_009_74_edit_writes_one_decision_and_one_edit_row` |
| AC-009-11, -15 | `moderation/tests/edits.rs`: `ac_009_81_queue_items_carry_editable`; `ModerationPage.test.tsx`: `AC-009-81 Edit shows only when editable` |
| AC-009-12, -28 | `moderation/tests/appeals.rs`: `ac_009_79_take_down_is_409_while_an_edit_appeal_is_open` |
| AC-009-31, -34, -47 | `moderation/tests/retention.rs`: the AC-009-76 tests above, and the existing CHG-026 and CHG-027 tests unchanged |
| AC-009-40 to -46, -48, -49 | `moderation/tests/appeals.rs`: the AC-009-79 tests, and the existing CHG-027 tests unchanged (rejection appeals); `AppealForm.test.tsx`: the AC-009-80 test |
| AC-003-41 | `auth/tests/account.rs`: `ac_003_41_export_carries_moderator_edit_and_appeal_on`, `ac_003_41_export_never_carries_the_editing_moderator` |
| AC-003-45 | `auth/tests/account.rs`: `ac_003_45_erasure_clears_edit_originals`, `ac_003_45_erasure_anonymizes_a_moderators_edits`, `ac_003_45_erasure_withdraws_an_open_edit_appeal` |
| AC-011-5, -6, -7 | `lib/legal-content.test.ts`: `AC-011-5 the Privacy Policy covers moderator edits`, `AC-011-6 the Terms mention edits`, `AC-011-7 the Content Policy explains edits and their appeal` |
| AC-014-2, -8 | `notifications/tests/mod.rs`: `ac_014_2_edit_and_edit_appeal_decisions_reach_the_author`; `NotificationsPage.test.tsx`: `AC-014-8 sentences for edits and edit appeals` |

## Delta notes
- **SPEC-009:** a new section "Moderation edits (CHG-061)" at the end, with AC-009-71 to AC-009-82, the design notes, the security table, the test map and an "Implementation (CHG-061)" line, and a "Modified by CHG-061" list for the criteria above. `decisions` adds Q566 to Q572.
- **SPEC-003, SPEC-011, SPEC-014:** a "Modified by CHG-061" section at each one's end, after CHG-058's, with the criteria above; `decisions` adds Q568 to SPEC-003, Q568 and Q569 to SPEC-011, and Q570 to SPEC-014.
- **Design spec:** §5's Moderation row's notes add "Edit is redaction only: removed parts read [removed], and edited content is marked (CHG-061)."
- **New:** `apps/api/src/moderation/edits.rs`, `moderation/tests/edits.rs`, `apps/api/migrations/20261226000001_moderation_edits.sql` (move the date past any migration that merged first), `apps/web/src/pages/moderation/EditForm.tsx` and its test, `pages/ticket/ModeratorEditNote.tsx` and its test, `lib/moderation-api.test.ts`, `apps/web/e2e/moderation-edit.spec.ts`. **Changed:** the files listed under "What changes".
- **Copy:** every string quoted above. Moderation copy is plain, with no jokes (design-spec §6.4, style guide §3); buttons are Title Case ("Edit", "Publish Edit", "Restore Original", "Keep Edit", "Appeal This Edit").
- **`docs/features.md`:** CHG-061 moves to Shipped with the paths checked against the code. **`docs/architecture.md`:** `moderation/edits.rs` beside `appeals.rs`, and `moderation_edit` in the data section. **`docs/build-journal.md`:** the milestone.
- **Expected conflicts:** with **PR #192** (the CHG-058 build) in `account/erase.rs`, `account/export.rs`, `auth/tests/account.rs`, `legal-content.ts` and its test, `NotificationsPage.tsx` and its test, and SPEC-003, SPEC-011 and SPEC-014's ends: the build starts only after #192 merges, so none at build time. With the **CHG-059 build** (issue #188) in `tickets.rs` (`get_ticket`, where CHG-059 moves the assignee match into `assignee_view`) and `lib/tickets-api.ts` (CHG-059 edits `QueueItem` and `assigneeText`; this build edits `Ticket` and `Reply`): different lines, and filing this build after it merges avoids even those. Shared docs with every open change: `docs/features.md`, the decision log and `docs/build-journal.md` (each keeps its own rows; keep every other change's Shipped status).

## What this leaves out (Q572)
Editing published, public or rejected content; editing KB revisions; editing the affected human, type or other ticket fields; free rewriting or replacing words with anything but `[removed]`; re-classifying edited text; an edit without publishing; more than one edit per item; showing the edit's reason or the original to Agents or other readers; naming the Moderator to the author or readers; an audit-trail page or an edit history on Ticket Detail's Activity; an "Edited" mark in the queue, Home, search or notifications; a bulk edit; letting Admins without `moderator` edit; a configurable rate limit; telling readers who restored an original. Each is its own change.

## Needs Jon
Nothing to build, test or merge: this proposal and its build PR touch no gated path, so they merge themselves once their checks pass. No keys, cloud or Keycloak change. **File the build issue only after PR #192 (CHG-058) merges, and after the CHG-059 build if it's open then.**

Q566 to Q572 are logged 🟡 for you to override, in particular Q567 (edits are redaction only, enforced by the API, so a Moderator can't put words in an author's mouth), Q569 (Agents and other readers see that an item was edited, never why or the original) and Q570 (an author can appeal an edit once, and a different Moderator or an Admin can restore the original).
