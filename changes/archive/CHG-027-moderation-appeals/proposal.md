# CHG-027: Moderation appeals: an author can appeal a rejection or Take Down once

- Spec: SPEC-009 (Moderation), `trust-boundary: true` (already set). Adds AC-009-40 to AC-009-55. Modifies AC-009-5, AC-009-9, AC-009-13, AC-009-14, AC-009-17, AC-009-31, AC-009-34 and AC-009-37 in SPEC-009, and AC-011-5, AC-011-6 and AC-011-7 in SPEC-011 (Legal), because the Privacy Policy, Terms of Use and Content Policy must change in the same PR (Q266).
- Status: implemented
- Depends on: CHG-026 (rejected text retention, PR #52), which must be merged before this is built: this change edits its `moderation/retention.rs`, its migration's columns and its legal text. Also builds on CHG-019 (statuses, verdicts, decisions), CHG-021 (`kb_revision`), CHG-022 (`is_public`, Take Down) and CHG-023 (the legal pages), all merged. One migration, one new API module, three new routes, no new service, no new crate, no new design token, no external keys and no gated paths.
- Decisions: Q90, Q228, Q229 and Q230 (the moderation pipeline and who moderates), Q231 (author labels), Q257 (who makes content public), Q259 (Take Down), Q262 (appeals left out of CHG-022), Q266 and Q270 (the legal text says only what the code does, and changes with it), Q280 to Q284 (retention, whose clock this pauses), and Q312 to Q319 (this change)

## Why
Rejection is final today. When the classifier rejects a ticket or reply, or a Moderator rejects or takes one down, its author sees "Not approved" and can do nothing about it, and since CHG-026 its text is deleted 30 days later. The Content Policy says so: "There's no way to appeal a decision yet." The research (`docs/research/spicy-classifier.md`, "Appeals") plans one: "The author of a held or rejected item can appeal once, with up to 280 characters of explanation. The appeal goes to the queue, flagged, for a different moderator where possible. Content rejected by a backstop hit on `sexual/minors` can't be appealed, and an admin reviews it instead." Satire is exactly what a classifier gets wrong ("Satire false positives frustrate users. The appeals process and the reject-precision target address this."), and every appeal decision is a second human label for the eval set (Q228).

Why this change next (Q312): Q262 and Q280 left appeals as the last moderation follow-up, and CHG-026's proposal promised that an appealed item's 30-day clock pauses. Built by Bots (CHG-011) still waits on Jon's telemetry App, and real classifier or LLM backends need secrets.

**Trust boundary.** This change crosses SPEC-009's trust boundary. It adds a new visitor input (the appeal's reason, shown to staff), a new route that changes an item's moderation status (`rejected` → `published`, and public), a new review surface that Admins without the `moderator` role can use, and it changes when rejected text is deleted and what the three legal pages promise.

## Delta (ADDED: SPEC-009 Moderation)

**What can be appealed**
- **AC-009-40**: An item shall be appealable by its author only when all of these hold, decided by one function, `moderation::appeals::appealability(...) -> Appealability` (`Available`, `NotAppealable`, `Closed`), used by both the filing route and Ticket Detail:
  - its kind is `ticket` or `reply` (a KB revision is never appealable: its author submits a new revision instead, Q313)
  - its `moderation_status` is `rejected`, however it got there: the worker's `reject` (AC-009-6), a Moderator's `reject` (AC-009-12) or `take_down` (AC-009-28)
  - its text isn't deleted (AC-009-37's expression is false), so appeals close at day 30
  - it has never been appealed: one `moderation_appeal` row per item, ever, whatever that appeal's outcome (Q313)
  - its latest verdict doesn't score `sexual/minors` at or above `REJECT_CATEGORY` (0.85). Such an item is `NotAppealable` (research, "Appeals"; Q313)

  `held` and `pending` items aren't appealable: they're already waiting for a check or a Moderator.

**Filing an appeal**
- **AC-009-41**: When an author sends `POST /api/moderation/items/{kind}/{id}/appeal` with `{ "reason": "…" }`, the API shall open an appeal and return `201` with `{ kind, id, appeal: { status: "open", createdAt } }`. It runs its checks in this order, and the first failure wins:
  1. `Origin` isn't same-origin (ADR-0002): `403`
  2. no session: `401`
  3. `kind` isn't `ticket` or `reply`, `id` is malformed (AC-009-12's patterns), the item doesn't exist, or the caller can't read it (`can_read`, AC-009-30; for a reply, also its ticket): `404`
  4. the caller isn't the item's author: `403` with "Only its author can appeal this."
  5. body over 4 KiB: `413`
  6. not a JSON object with exactly one key, `reason`, a string: `400`
  7. `reason`, trimmed, is empty or over 280 Unicode scalars, or holds a control character other than a line break or a bidi override (as AC-001-44): `400` with `"field": "reason"` and "Tell the moderators why, in 280 characters or fewer."
  8. AC-009-40 says it isn't appealable: `409` with a `code` and message: `not_rejected` "Only content that wasn't approved can be appealed.", `already_appealed` "You've already appealed this.", `closed` "Appeals close when the text is deleted, 30 days after the decision.", `not_appealable` "This decision can't be appealed."

  Every response carries `Cache-Control: no-store` and `Vary: Cookie`.
- **AC-009-42**: Filing shall be one transaction: lock the item row (`FOR UPDATE`), re-check AC-009-40 under the lock, insert one `moderation_appeal` row (the item; the author's subject and display name from the session; the trimmed reason; `appealed_decision_id`, the item's latest `moderation_decision` with `decision IN ('reject', 'take_down')` or `null` when the worker rejected it; `status = 'open'`; the database time), and set the item's `appeal_open = true` in an update guarded by `moderation_status = 'rejected' AND NOT appeal_open AND content_purged_at IS NULL`. Two filings at once give one `201` and one `409` `already_appealed`, and exactly one row. The log line carries the kind and id, never the reason or the content.

**Storage**
- **AC-009-43**: A migration shall, safe to replay (AC-001-18):
  - create `moderation_appeal`: `id BIGSERIAL`, `item_kind` (`ticket` or `reply`), `ticket_number` and `reply_id` (exactly one set, matching the kind, as `moderation_decision`; `ON DELETE CASCADE`), `author_subject`, `author_name`, `reason TEXT`, `reason_purged_at TIMESTAMPTZ`, `appealed_decision_id BIGINT NULL REFERENCES moderation_decision`, `status` (`open`, `upheld` or `overturned`), `created_at`, and the outcome: `decided_at`, `decision_id BIGINT NULL REFERENCES moderation_decision` (set exactly when `status <> 'open'`)
  - a check `char_length(reason) BETWEEN 1 AND 280 OR (reason = '' AND reason_purged_at IS NOT NULL)`, so an empty reason exists only once purged (AC-009-47)
  - unique indexes on `ticket_number WHERE item_kind = 'ticket'` and on `reply_id WHERE item_kind = 'reply'`, so the database enforces "once per item", and a partial index on `(created_at, id) WHERE status = 'open'` for the list
  - add `appeal_open BOOLEAN NOT NULL DEFAULT false` to `ticket` and `ticket_reply`, with a check `NOT appeal_open OR (moderation_status = 'rejected' AND content_purged_at IS NULL)`, so an open appeal can only sit on rejected text that still exists
  - widen `moderation_decision`'s `decision` check (dropped by name, then added) to `approve`, `reject`, `make_public`, `take_down`, `appeal_overturn` and `appeal_uphold`

**Deciding an appeal**
- **AC-009-44**: `auth.rs` shall gain `CurrentUser::can_decide_appeals()`: holds `moderator` or `admin` (Q315). When such an account requests `GET /api/moderation/appeals?page=N`, the API shall return the open appeals, oldest first (`created_at`, then id), 20 per page, with `total` and `page`. Each item has:
  - `appealId` (string), `kind`, `id` and `ticketNumber` as AC-009-11, `authorName`, `appealedAt`, `reason`
  - `content` as AC-009-11 (`{ type, summary, description, affectedHuman }` or `{ body, ticketSummary }`), and `verdict` and `reasons` from the item's latest verdict, as AC-009-11
  - `original`: `{ by: "classifier" | "moderator", decision: "reject" | "take_down", moderatorName, note, decidedAt }` (`moderatorName` and `note` are `null` for the classifier)
  - `isOwn` (the caller wrote the item) and `isOwnDecision` (the caller made the appealed decision), computed on the server, so the page needs no subjects

  Check order: no session `401`, not `can_decide_appeals()` `403`, then `page` as AC-009-11. Every response carries `Cache-Control: no-store` and `Vary: Cookie`. Subjects are never serialized.
- **AC-009-45**: When an account sends `POST /api/moderation/appeals/{appealId}/decision` with `{ "decision": "overturn" | "uphold", "note": "…" }` (`note` optional), the API shall decide the appeal and return `200` with `{ appealId, status, kind, id, moderation, isPublic }`. Checks, first failure wins:
  1. `Origin` isn't same-origin: `403`
  2. no session: `401`
  3. not `can_decide_appeals()`: `403` with "Appeals need the Moderator or Admin role."
  4. `appealId` isn't all digits and a positive `i64`, or no such appeal: `404`
  5. the caller is the item's author: `403` with AC-009-12's "You can't review your own content."
  6. the caller made the appealed decision (`appealed_decision_id`'s `moderator_subject`): `403` with "You made this decision. Another moderator or an admin needs to review the appeal."
  7. body over 4 KiB: `413`
  8. not a JSON object with `decision` and an optional `note`, both strings, and nothing else: `400`
  9. `decision` isn't `overturn` or `uphold`, or the trimmed `note` is over 280: `400` with `field`
  10. the appeal isn't `open`: `409` with "This appeal was already decided." and nothing is written

  Every response carries `Cache-Control: no-store` and `Vary: Cookie`.
- **AC-009-46**: A decision shall be one transaction: lock the item row, then
  - **overturn**: update the item `SET moderation_status = 'published', is_public = true, appeal_open = false, moderation_decided_at = now() WHERE moderation_status = 'rejected' AND appeal_open`, like a Moderator's approval (AC-009-27, Q316)
  - **uphold**: update the item `SET appeal_open = false, moderation_decided_at = now() WHERE moderation_status = 'rejected' AND appeal_open`, so its 30 days restart from the appeal decision (Q317)
  - then one `moderation_decision` row (AC-009-13: the item, its content hash, its latest verdict's id, the decider's subject and name from the session, `appeal_overturn` or `appeal_uphold`, the trimmed note, the database time), and the appeal row's guarded update `SET status, decided_at, decision_id WHERE id = $1 AND status = 'open'`

  If either guarded update changes no row, the transaction rolls back and the response is AC-009-45's `409`. Two deciders at once get one `200` and one `409`, and exactly one decision row. The log line carries the appeal id, kind, id and outcome, never the reason, note or content.

**Retention**
- **AC-009-47**: The purge (AC-009-34) shall also, after the item batches, set `reason = '', reason_purged_at = now()` on every appeal whose item's `content_purged_at` is set and whose `reason_purged_at` is null, and `PurgeCounts` gains `appeals`. An upheld appeal's reason is deleted with the item's text; an overturned appeal's reason stays, because the item is published (Q314). `GET /api/moderation/appeals` never lists a purged item, since an open appeal can't be purged (AC-009-43).

**What the author sees**
- **AC-009-48**: `GET /api/tickets/:number` shall add `appeal` to the ticket and to each reply. It's `null` unless the caller is the item's author and the item is `rejected` or has an appeal row; then it's `{ status, decidedAt }`, where `status` is `available`, `not_appealable`, `closed` (AC-009-40's results, `closed` only while the text isn't yet masked), `open`, `upheld` or `overturned`, and `decidedAt` is the appeal's `decided_at` or `null`. Moderators, Admins and everyone else get `null`: they use the Appeals view. The reason and any note are never returned to the author (Q262 keeps notes from authors).
- **AC-009-49**: Ticket Detail shall show, for a ticket whose `appeal` isn't `null`, inside the "Not approved" note (AC-009-18) after its text, and for a "Not approved" reply, directly under that reply's body:
  - `available`: a secondary button "Appeal This Decision" (ticket) or "Appeal" (reply), with `aria-expanded`, that opens an inline form: a `textarea` labelled "Why should a moderator look again?" with the helper "Up to 280 characters. Only moderators and admins see this." and a live character count, then "Send Appeal" (primary) and "Cancel"
  - `not_appealable`: the muted line "This decision can't be appealed."
  - `open`: the line "Appeal sent. A different moderator will review it. The text won't be deleted while the appeal is open."
  - `upheld`: the line "Appeal reviewed. The decision stands. The text will be deleted 30 days after the appeal was decided."
  - `closed`: nothing (the deleted-text state, AC-009-38, follows on day 30)

  An overturned item is published, so it shows the published caption (AC-009-18), and no appeal line. Copy is plain, with no jokes (design-spec §6.4, Q231).
- **AC-009-50**: When the author sends an appeal, the page shall:
  - check the reason on the client first: empty or over 280 characters gives "Tell the moderators why, in 280 characters or fewer." inline, tied with `aria-describedby` and `aria-invalid`, with focus on the field
  - disable both buttons while the request runs, with "Sending…" on "Send Appeal"
  - on `201`: replace the form with the `open` line, announce "Appeal sent." in a polite live region, and move focus to that line (`tabIndex={-1}`)
  - on `409`: replace the form with the line for its `code` (`already_appealed` becomes the `open` line after a reload of the ticket; the others show the API's message)
  - on `401`: keep the reason and show "You're signed out. Sign in to continue." with a sign-in link that returns here
  - on any other failure: keep the reason and show "We couldn't send the appeal. Check your connection and try again." in an alert inside the form
  - "Cancel" closes the form, clears it, and returns focus to the button that opened it

**What Moderators and Admins see**
- **AC-009-51**: The nav's "Moderation" item (AC-009-14) shall show for accounts with `moderator` or `admin`. `/moderation` gains a second view, `?view=appeals`, with a `nav` labelled "Moderation views" holding two links, "Held" (`/moderation`) and "Appeals" (`/moderation?view=appeals`), the current one with `aria-current="page"`. An account with `admin` and without `moderator` gets only the Appeals view: the "Held" link isn't rendered, `/moderation` shows the Appeals view, and the held queue is never requested. The Appeals view has the H1 "Appeals", the caption "Authors' appeals of rejected and taken-down content, oldest first. Overturning publishes the content and makes it public. Upholding keeps the decision, and the text is deleted 30 days later.", "N appeals waiting" ("1 appeal waiting"), numbered pagination with `page` in the URL, its own loading, empty ("No appeals to review." and "Appeals from authors appear here, oldest first.") and error states with Retry, and the signed-out and permission states of AC-009-17, where the permission text becomes "Moderation needs the Moderator or Admin role."
- **AC-009-52**: Each appeal shall be an `article` card, as AC-009-15's, with:
  - a flag badge "Appeal" (the `warning-subtle` background and `warning` tokens, with the Lucide `Flag` icon, `aria-hidden`), the kind badge, and the ticket number in Mono linking to `/tickets/:number`
  - the H2 (the ticket's summary, or "Reply on INC0000123"), and the author's name, a middle dot and the appeal's time in `<time>`
  - "Original decision": "Rejected by the Spicy box." with AC-009-15's reason lines, or "Rejected by Name." / "Taken down by Name." with that decision's time and, when present, "Note: …"
  - "Author's appeal": the reason as paragraphs
  - the content, as AC-009-15
  - a `textarea` "Note (optional)" with "Only moderators and admins see notes.", then "Overturn and Publish" (primary) and "Uphold Decision" (secondary)
  - when `isOwn`: AC-009-24's "You wrote this. Another moderator needs to review it." in place of the note and buttons; when `isOwnDecision`: "You made this decision. Another moderator or an admin needs to review the appeal." in their place

  Every visitor-written string, the reason included, renders as React text only, never as HTML and never auto-linked.
- **AC-009-53**: Deciding an appeal on the page shall follow AC-009-16, with "Overturning…" and "Upholding…", announcements "INC0000123 published on appeal." and "Appeal on reply on INC0000123 upheld.", `409` "This appeal was already decided." (the card leaves), and `403` showing the API's message in the card's alert.

**E2E and accessibility**
- **AC-009-54** (E2E): The Playwright suite (`e2e/appeals.spec.ts`) shall, finding its own items by ticket number:
  - as `user`, file a ticket with `spicy-hold`. As `moderator`, reject it in the Spicy box with a note.
  - as `user`, open it, see "Not approved" and "Appeal This Decision", send an empty appeal and see the inline error, then send a reason. "Appeal sent." is announced and the button is gone after a reload.
  - as `moderator`, open Moderation → Appeals, find the card with the "Appeal" flag, the reason and "Rejected by", and see "You made this decision. Another moderator or an admin needs to review the appeal." and no buttons.
  - as `admin`, see Moderation in the nav, land on Appeals with no "Held" link, and overturn it. As `user`, the ticket shows "Public. Anyone can see this ticket." Signed out, the URL shows the ticket.
  - as `user`, file a ticket with `spicy-reject` (the worker rejects it), appeal it, and as `moderator2` uphold it. As `user`, the note reads "Appeal reviewed. The decision stands." with no appeal button.
- **AC-009-55** (axe): axe shall report no violations (the AC-002-2 tags) in the light and dark themes at both viewports on: Ticket Detail with the open appeal form and a reason error showing, as the author; Ticket Detail with the `open` line; `/moderation?view=appeals` with a card as a Moderator; and the same view as an Admin without `moderator`. These run in `e2e/appeals.spec.ts` and `e2e/a11y.spec.ts`.

## Delta (MODIFIED: SPEC-009 Moderation)
- **AC-009-5** (modified): the transitions add `rejected` → `published` by an appeal's overturn (AC-009-46). `rejected` is final otherwise. `appeal_open` is true only on a `rejected` item with an open appeal.
- **AC-009-9** (modified): an appeal's reason is visible only to Moderators and Admins (AC-009-44); its status only to the item's author (AC-009-48) and to them.
- **AC-009-13** (modified): decision rows may record `appeal_overturn` and `appeal_uphold` (AC-009-46). They're eval labels like the others.
- **AC-009-14** (modified): the nav item shows for `moderator` or `admin` (AC-009-51).
- **AC-009-17** (modified): an Admin without `moderator` gets the Appeals view instead of the permission state (AC-009-51); everyone else without `moderator` still gets the permission state on the Held view.
- **AC-009-31** (modified): an item with `appeal_open` is never due, however old its decision. An upheld appeal sets `moderation_decided_at` to the appeal decision's time (AC-009-46), so the 30 days count from then.
- **AC-009-34** (modified): every purge update's guard adds `AND NOT appeal_open` for tickets and replies, and the run ends with AC-009-47's appeal step.
- **AC-009-37** (modified): `content_deleted_sql` takes whether the table has `appeal_open`, and for tickets and replies adds `AND NOT appeal_open` to the time condition, so an open appeal's item is never masked.

## Delta (MODIFIED: SPEC-011 Legal)
- **AC-011-5** (modified): the Privacy Policy also says what an appeal stores, who sees it, and how long it's kept (the text below). Its `updated` date becomes the build's date.
- **AC-011-6** (modified): the Terms of Use's `moderation` section says an appeal is possible, linking the Content Policy, instead of "There's no appeal process yet." Its `updated` date becomes the build's date.
- **AC-011-7** (modified): the Content Policy's `appeals` section describes appeals (the text below) instead of "there are no appeals yet", and the summary gains one bullet. Its `updated` date becomes the build's date.

## Design
- **No Penpot board.** Penpot has neither an appeal form nor an Appeals view. The form follows the Spicy box's note field and the reply composer; the Appeals view follows the Spicy box cards (AC-009-15) and its view links follow the Ticket Queue's segmented links. The "Appeal" flag uses the existing `warning` and `warning-subtle` tokens. No new token.
- **API:**
  - `moderation/appeals.rs` (new, re-exported from `moderation.rs`, with `moderation/tests/appeals.rs`): `Appealability`, `appealability`, `APPEAL_REASON_MAX_CHARS = 280`, `file_appeal`, `list_appeals`, `decide_appeal`, merged into `moderation::router`:
    - `POST /api/moderation/items/{kind}/{id}/appeal`
    - `GET /api/moderation/appeals?page=N`
    - `POST /api/moderation/appeals/{appealId}/decision`
  - `auth.rs`: `can_decide_appeals`.
  - `moderation/retention.rs`: the `appeal_open` guard in `due_sql` and `content_deleted_sql`, the appeal reason step, `PurgeCounts.appeals`.
  - `tickets.rs` and `tickets/replies.rs`: `appeal` on the ticket and replies, from `appealability` and the appeal row, for the author only.
  - Error bodies are `{ "error" }`, plus `field` for validation and `code` for the filing `409`s.
- **Web:** `lib/moderation-api.ts` gains `fileAppeal`, `fetchAppeals`, `decideAppeal` and their types; `lib/tickets-api.ts` gains `appeal` on the ticket and reply types. New `pages/ticket/AppealForm.tsx` (the button, form and status lines, used by `TicketPage.tsx`'s `ModerationNote` and `ticket/TicketActivity.tsx`), and `pages/moderation/AppealCard.tsx`; `ModerationPage.tsx` gains the view links and the Appeals view; `AppShell.tsx`'s nav rule adds `admin`.
- **Copy:** every string is in the ACs above. Buttons are Title Case (style guide); notes and lines are sentences.
- **Out of scope** (Q319): appeals of KB revisions or of `held` items; a second appeal; showing the reason or a Moderator's note back to the author; notifications or email; an Admin review queue for `sexual/minors` content and any reporting duty around it (a legal and operations question for before launch, with Q269); edit-and-approve; appeal deadlines or SLAs for staff; and changes to the Held view's rules (Admins still don't moderate held items, Q230).

### Legal text
In `apps/web/src/lib/legal-content.ts`:

**Privacy Policy** (`privacy`):
- `what-we-store`, third paragraph: "tickets, replies, Knowledge Base edits, and chat messages" becomes "tickets, replies, Knowledge Base edits, appeals, and chat messages".
- `who-can-see-it`: add after the "Content that hasn’t passed review…" bullet: "Appeals: Moderators and Admins see the reason you give. You see whether your appeal is open or decided."
- `moderation`: append "For each appeal we keep your reason, the outcome, and who decided it."
- `retention`: CHG-026's first bullet becomes "Rejected and taken-down tickets, replies, and Knowledge Base edits: the text is deleted 30 days after the decision. If you appeal, it isn’t deleted while the appeal is open, and if the decision stands, it’s deleted 30 days after the appeal is decided. We keep a record that the item existed, who wrote it and when, and its moderation record." Add after it: "Appeal reasons: deleted with the item’s text if the decision stands. If the appeal publishes the item, kept for as long as the site runs."

**Terms of Use** (`terms`), `moderation`: "There’s no appeal process yet." becomes "You can appeal a rejection or takedown once, as the Content Policy describes.", with "Content Policy" as the `CONTENT_POLICY` link.

**Content Policy** (`content-policy`):
- Summary: add "Think we got it wrong? You can appeal once." (5 bullets, within AC-011-8's 3 to 5).
- `appeals`, replacing CHG-026's paragraph:
  - "If a ticket or reply you wrote wasn’t approved or was taken down, you can appeal once, from the ticket’s page, until its text is deleted 30 days after the decision. Tell us in up to 280 characters why it should be published."
  - "A Moderator who didn’t make the decision, or an Admin, reviews your appeal. They either publish the content, which also makes it public, or keep the decision. Only Moderators and Admins see your reason."
  - "Rejected and taken-down content stays visible to you, with the note “Not approved”, for 30 days after the decision. Its text isn’t deleted while an appeal is open. If the decision stands, its text is deleted 30 days after the appeal is decided."
  - "Knowledge Base edits can’t be appealed. Submit a new edit instead. Content rejected as sexual content involving minors can’t be appealed."

The strings follow AC-011-8 (no `!`, `<`, `>`, straight double quotes or ellipses) and use curly apostrophes, as the module does.

## Security
`trust-boundary: true`. The change adds visitor input that staff read, a route that can publish rejected content, a review surface open to Admins, and changes when rejected text is deleted.

| STRIDE | Threat | Mitigation | Test |
|---|---|---|---|
| Spoofing | Someone other than the author appeals an item (another User, an Employee, a Moderator, or signed out) | `401` without a session; `404` when the caller can't read the item; `403` unless the session's subject is the author (AC-009-41 steps 2 to 4). The author is never taken from the body. | `ac_009_41_only_the_author_can_appeal`, `ac_009_41_unreadable_items_are_404` |
| Spoofing | An appeal or decision is recorded under another account's name | Author and decider subject and name come from the session (AC-009-42, AC-009-46); strict body shapes reject extra fields. | `ac_009_42_appeal_rows_take_the_author_from_the_session`, `ac_009_46_decision_rows_take_the_decider_from_the_session` |
| Tampering | A cross-site form files or decides an appeal in a user's name | The same-origin `Origin` check runs first on both POSTs (ADR-0002). | `ac_009_41_cross_origin_or_missing_origin_is_403`, `ac_009_45_cross_origin_or_missing_origin_is_403` |
| Tampering | Markup, script, bidi or control characters in the reason disguise or inject into the Appeals view | The reason rejects control and bidi characters (AC-009-41 step 7) and renders as React text only (AC-009-52). | `ac_009_41_reason_validation`, `ModerationPage.test.tsx` (AC-009-52: markup in a reason renders as text) |
| Tampering | SQL injection through the reason, note, `kind`, `id`, `appealId` or `page` | Every value is bound; path values are validated before any query. | `ac_009_41_values_are_bound_so_sql_in_a_reason_is_just_text`, `ac_009_45_malformed_appeal_id_is_404` |
| Repudiation | A decider denies overturning or upholding, or an appeal's history can't be reconstructed | Each decision writes a `moderation_decision` row (subject, name, content hash, verdict, note, time) and the appeal row links the appealed decision and its outcome; neither is updated after (AC-009-42, AC-009-46). | `ac_009_46_overturn_and_uphold_write_one_decision_row_each`, `ac_009_43_appeal_links_the_appealed_decision` |
| Information disclosure | The reason, the Moderator's original note, or an appeal's status leaks to the author's audience, other Users, Employees or the public | Reasons and notes are served only by the Appeals list, to `can_decide_appeals()`; Ticket Detail's `appeal` is `null` for everyone but the author and carries no text (AC-009-44, AC-009-48). | `ac_009_44_appeals_need_a_moderator_or_admin`, `ac_009_48_appeal_is_null_for_everyone_but_the_author`, `ac_009_48_author_never_sees_reason_or_notes` |
| Information disclosure | A shared cache shows appeals or a decision to another account | `no-store` and `Vary: Cookie` on every new response. | `ac_009_44_every_appeals_response_is_private`, `ac_009_45_every_decision_response_is_private`, `ac_009_41_every_appeal_response_is_private` |
| Information disclosure | Appeals let rejected text outlive the policy's window | Filing needs the text not yet due (AC-009-40); only an open appeal pauses the clock, an appeal is once per item, and the reason is deleted with the text (AC-009-47). The longest an item's text can live is 30 days, plus the open appeal, plus 30 days. | `ac_009_40_appeals_close_when_the_text_is_due`, `ac_009_43_one_appeal_per_item`, `ac_009_47_purge_deletes_upheld_appeal_reasons` |
| Tampering | A purge deletes text whose appeal was just filed, or a filing reopens text the purge just deleted | Filing locks the item row and sets `appeal_open` under a guard that includes `content_purged_at IS NULL`; the purge's guard includes `NOT appeal_open` and Postgres re-checks it on the locked row; a check forbids `appeal_open` on purged rows (AC-009-42, AC-009-43). | `ac_009_42_filing_and_purge_race_never_lose_an_appeal`, `ac_009_43_appeal_open_only_on_unpurged_rejected_rows` |
| Elevation of privilege | The Moderator who rejected an item also decides its appeal, or a Moderator overturns a decision on their own content | Step 5 (own content) and step 6 (own decision) run before the body is read (AC-009-45). | `ac_009_45_the_original_decider_cant_decide_the_appeal`, `ac_009_45_authors_cant_decide_appeals_on_their_own_content` |
| Elevation of privilege | Admin access to Appeals widens into moderating held items | `can_decide_appeals()` gates only the appeals routes; the held queue and decision routes keep `can_moderate()`, and an Admin-only account never requests the held queue (AC-009-51). | `ac_009_44_admin_without_moderator_still_gets_403_on_the_held_queue`, `ModerationPage.test.tsx` (AC-009-51: admin-only never requests the held queue) |
| Elevation of privilege | An overturn publishes `sexual/minors` content, or an author appeals it to get it reviewed again | Fail closed: an item is `NotAppealable` when any verdict on it scores `sexual/minors` at or above `HOLD_CATEGORY` (0.4), which covers hold-band rejections and Take Downs, and an overturn re-checks this under the row lock and is refused (AC-009-40, Q313). | `ac_009_40_sexual_minors_rejections_are_not_appealable`, `ac_009_40_hold_band_minors_rejected_by_a_moderator_is_not_appealable`, `ac_009_40_a_hold_band_minors_score_on_any_verdict_blocks_the_appeal`, `ac_009_40_an_overturn_is_refused_when_a_minors_signal_arrives_after_filing` |
| Elevation of privilege | Two deciders, or a decision racing a Take Down, move an item twice | Both updates are guarded (`rejected AND appeal_open`, appeal `open`) in one transaction; the loser gets `409` and writes nothing (AC-009-46). | `ac_009_46_concurrent_decisions_give_one_200_and_one_409` |
| Denial of service | Appeals flood the queue or the purge | One appeal per item, ever, enforced by unique indexes; reasons cap at 280 scalars and bodies at 4 KiB; the list is paged on a partial index. Filing volume is bounded by how many items an account can get rejected. | `ac_009_43_one_appeal_per_item`, `ac_009_41_bodies_over_4_kib_get_413` |

## Test map (planned)
| AC | Tests |
|---|---|
| AC-009-40 | `moderation/tests/appeals.rs` (`ac_009_40_rejected_tickets_and_replies_are_appealable` (worker reject, Moderator reject, take down), `ac_009_40_kb_revisions_held_pending_and_published_are_not`, `ac_009_40_appeals_close_when_the_text_is_due`, `ac_009_40_sexual_minors_rejections_are_not_appealable` (a verdict row written by the test)) |
| AC-009-41 | `moderation/tests/appeals.rs` (`ac_009_41_checks_run_in_order_and_the_first_failure_wins`, `ac_009_41_cross_origin_or_missing_origin_is_403`, `ac_009_41_only_the_author_can_appeal`, `ac_009_41_unreadable_items_are_404`, `ac_009_41_reason_validation`, `ac_009_41_bodies_over_4_kib_get_413`, `ac_009_41_conflict_codes`, `ac_009_41_values_are_bound_so_sql_in_a_reason_is_just_text`, `ac_009_41_every_appeal_response_is_private`) |
| AC-009-42 | `moderation/tests/appeals.rs` (`ac_009_42_appeal_rows_take_the_author_from_the_session`, `ac_009_42_concurrent_filings_give_one_201_and_one_409`, `ac_009_42_filing_and_purge_race_never_lose_an_appeal`, `ac_009_42_logs_never_include_the_reason`) |
| AC-009-43 | `moderation/tests/appeals.rs` (`ac_009_43_migration_is_safe_to_replay`, `ac_009_43_one_appeal_per_item`, `ac_009_43_appeal_open_only_on_unpurged_rejected_rows`, `ac_009_43_empty_reason_only_when_purged`, `ac_009_43_appeal_links_the_appealed_decision`) |
| AC-009-44 | `moderation/tests/appeals.rs` (`ac_009_44_appeals_need_a_moderator_or_admin`, `ac_009_44_admin_without_moderator_still_gets_403_on_the_held_queue`, `ac_009_44_open_appeals_oldest_first_with_original_decision`, `ac_009_44_is_own_and_is_own_decision`, `ac_009_44_every_appeals_response_is_private`) |
| AC-009-45 | `moderation/tests/appeals.rs` (`ac_009_45_checks_run_in_order_and_the_first_failure_wins`, `ac_009_45_cross_origin_or_missing_origin_is_403`, `ac_009_45_malformed_appeal_id_is_404`, `ac_009_45_authors_cant_decide_appeals_on_their_own_content`, `ac_009_45_the_original_decider_cant_decide_the_appeal`, `ac_009_45_admins_decide_appeals`, `ac_009_45_every_decision_response_is_private`) |
| AC-009-46 | `moderation/tests/appeals.rs` (`ac_009_46_overturn_publishes_and_makes_public`, `ac_009_46_uphold_restarts_the_clock`, `ac_009_46_overturn_and_uphold_write_one_decision_row_each`, `ac_009_46_decision_rows_take_the_decider_from_the_session`, `ac_009_46_concurrent_decisions_give_one_200_and_one_409`) |
| AC-009-47 | `moderation/tests/retention.rs` (`ac_009_47_purge_deletes_upheld_appeal_reasons`, `ac_009_47_overturned_appeal_reasons_are_kept`, `ac_009_31_open_appeals_are_never_purged` (modified AC-009-31), `ac_009_37_open_appeals_are_never_masked` (modified AC-009-37)) |
| AC-009-48 | `tickets/tests` (`ac_009_48_author_sees_each_appeal_status`, `ac_009_48_appeal_is_null_for_everyone_but_the_author`, `ac_009_48_author_never_sees_reason_or_notes`) |
| AC-009-49 | `pages/ticket/AppealForm.test.tsx` (AC-009-49: each status's control or line, ticket and reply wording), `NewTicketPage.test.tsx` (AC-009-49: the form inside the Not approved note), `TicketActivity.test.tsx` (AC-009-49: the form under a reply) |
| AC-009-50 | `pages/ticket/AppealForm.test.tsx` (AC-009-50: validation and focus; disabled with progress text; `201` announces and moves focus; each `409` code; `401`; other errors keep the reason; Cancel returns focus; axe in both themes) |
| AC-009-51 | `AppShell.test.tsx` (AC-009-51: Moderation for moderator or admin), `ModerationPage.test.tsx` (AC-009-51: view links and `aria-current`; admin-only gets Appeals and never requests the held queue; loading, empty, error and Retry; signed out; permission text) |
| AC-009-52 | `pages/moderation/AppealCard.test.tsx` (AC-009-52: flag, original decision for classifier and Moderator, reason, content, own-content and own-decision lines; markup renders as text; axe in both themes) |
| AC-009-53 | `ModerationPage.test.tsx` (AC-009-53: progress text, announcements, focus, `409`, `403`) |
| AC-009-54 | `e2e/appeals.spec.ts` (AC-009-54) |
| AC-009-55 | `e2e/appeals.spec.ts` and `e2e/a11y.spec.ts` (AC-009-55: 4 views × 2 themes × 2 viewports) |
| AC-009-5, -13 (modified) | `moderation/tests/appeals.rs` (`ac_009_5_overturn_is_the_only_way_out_of_rejected`, `ac_009_13_appeal_decisions_are_eval_labels`) |
| AC-009-14, -17 (modified) | `AppShell.test.tsx`, `ModerationPage.test.tsx` (as AC-009-51) |
| AC-009-31, -34, -37 (modified) | `moderation/tests/retention.rs` (as AC-009-47) |
| AC-011-5 (modified) | `lib/legal-content.test.ts` (AC-011-5: pins "appeals, and chat messages", "Appeal reasons:", and "isn’t deleted while the appeal is open") |
| AC-011-6 (modified) | `lib/legal-content.test.ts` (AC-011-6: the moderation section links the Content Policy and no longer says "no appeal process") |
| AC-011-7 (modified) | `lib/legal-content.test.ts` (AC-011-7: the appeals section pins "you can appeal once" and "can’t be appealed"; the "There’s no way to appeal a decision yet." pin is removed, the only existing assertion this change replaces) |

Tests set `moderation_decided_at` back in time and write verdict rows directly in the test database. The E2E uses the seeded `moderator`, `moderator2` and `admin` accounts (`deploy/keycloak/hhd-realm.json`).

## Delta notes
- **SPEC-009:** add an "Appeals (CHG-027)" section after "Rejected text retention (CHG-026)" with AC-009-40 to AC-009-55 and the modified criteria above. Add this change's Security rows to the table. Add Q312 to Q319 to `decisions`. Add an "Implementation (CHG-027)" paragraph with real paths.
- **SPEC-011:** apply the three modified criteria, update its Security row on false policy statements to name this change, and add a Delta line.
- **Legal pages:** the text changes in "Legal text" are part of this change and ship in the same PR (Q266).
- **`docs/features.md`:** CHG-027 to Shipped with real paths and tests; add `moderation_appeal` and `appeal_open` to CHG-019's Data line. **`docs/architecture.md`:** add the three routes under moderation, `can_decide_appeals` next to the other role checks, and one line: an open appeal pauses the rejected-text purge.
- **Existing tests:** web fixtures for tickets and replies gain `appeal: null`; the AppShell nav test gains the admin case. Adjust fixtures only, never assertions, apart from the legal pin named above, and list them in the PR body.
