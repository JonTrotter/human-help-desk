# CHG-026: Rejected text retention: delete rejected and taken-down text after 30 days

- Spec: SPEC-009 (Moderation), `trust-boundary: true` (already set). Adds AC-009-31 to AC-009-39. Modifies AC-009-5, AC-009-8, AC-009-13 and AC-009-18 in SPEC-009, and AC-011-5 and AC-011-7 in SPEC-011 (Legal), because the Privacy Policy and Content Policy must change in the same PR (Q266).
- Status: implemented
- Depends on: CHG-019 (moderation statuses, verdicts and decisions), CHG-021 (`kb_revision`), CHG-022 (Take Down) and CHG-023 (the legal pages), all merged. Independent of CHG-024 (demo tickets) and CHG-025 (error and offline states), which are building now: it touches none of their files apart from the shared docs, and one test below applies only once CHG-024's seeder exists. One migration, one new background task in the API process, no new route, no new service, no new crate, no new design token, no external keys and no gated paths.
- Decisions: Q90 and Q228 (what moderation stores; deletion after 30 days left as a follow-up), Q229, Q231 (author labels), Q240 (chat retention, the pattern this follows), Q259 (Take Down), Q262 (deletion and appeals left out of CHG-022), Q266 and Q270 (the legal text says only what the code does, and changes with it), Q276 (retention deletion next in line), and Q280 to Q284 (this change)

## Why
Rejected text is kept forever today. When the worker rejects a ticket, reply or Knowledge Base edit, or a Moderator rejects or takes one down, its full text stays in `ticket`, `ticket_reply` or `kb_revision` for as long as the site runs. SPEC-009's Security table lists this as an accepted risk ("Rejected text stays in the database indefinitely, not the research's 30 days"), Q228 and Q262 left the deletion as a follow-up, and the Privacy Policy says so in plain words: "Tickets, replies, Knowledge Base edits, and moderation records: for as long as the site runs. This includes rejected and taken-down text."

That's the text the site has the least reason to keep and the most reason not to: the classifier or a Moderator decided it shouldn't be shown, and the reasons include harassment of a real person and personal data (AC-009-3). The research (`docs/research/spicy-classifier.md`, "What's stored") sets the rule: "Rejected text is kept for 30 days for appeals, then deleted, with only the hash and scores kept." Chat already works this way (Q240, AC-010-15). This change does the same for moderated content: 30 days after the decision, a scheduled purge deletes the text and keeps the record that the item existed, who wrote it and when, and the full moderation audit trail (verdicts with raw scores and content hashes, Moderator decisions with notes). The eval set keeps its labels (AC-009-13); it loses only the rejected text, as the research intends.

Why this change next (Q280): Built by Bots (CHG-011) still waits on Jon's telemetry App, and real classifier or LLM backends need secrets. Q276 named retention deletion next in line after CHG-025. Appeals, Q262's other leftover, aren't bundled: they need an author-facing form, a flagged queue path, a "different Moderator" rule and an Admin path for `sexual/minors` rejections (research, "Appeals"), which is a change of its own. Shipping deletion first is safe for them, because rejection is final today and there's nothing to appeal; the appeals change will pause the 30-day clock for an item with an open appeal (Q282).

**Trust boundary.** This change crosses SPEC-009's trust boundary: it deletes visitor-written data on a schedule, changes what authors and Moderators see on Ticket Detail, the Ticket Queue, Home and the revision page, and changes what the Privacy Policy promises. It adds no route and no input, and the purge can't be triggered or tuned from outside the process.

## Delta (ADDED: SPEC-009 Moderation)

**What's deleted and when**
- **AC-009-31**: The API shall keep rejected text for exactly one period, `REJECTED_TEXT_RETENTION_DAYS = 30`, a constant in `apps/api/src/moderation/retention.rs` (not an environment setting). An item's text is due for deletion when its status is `rejected` and its `moderation_decided_at` is 30 days or more before the database's `now()`. That covers every way an item becomes `rejected`: the worker's `reject` verdict (AC-009-6), a Moderator's `reject` (AC-009-12) and `take_down` (AC-009-28), for tickets, replies and KB revisions alike. `pending`, `held`, `published` and `draft` items are never due, however old.
- **AC-009-32**: When it purges an item, the API shall delete its text in place, in one guarded update per batch, and set `content_purged_at = now()`:
  - a ticket: `summary`, `description`, `affected_name` and `affected_role` become `''`
  - a reply: `body` becomes `''`
  - a KB revision: `title`, `summary`, `applies_to`, `symptoms`, `cause` and `resolution` become `''`, and `note` becomes `NULL`

  Everything else on the row is kept: the number or id, `type`, `impact`, `urgency`, `priority`, `state`, `affected_tenure_years`, the author's subject and name, the role, the article and revision numbers, the category, the base revision, `moderation_status`, `is_public` (always `false` for a rejected item) and every timestamp. The purge never deletes a row, so the `ON DELETE CASCADE` links from `moderation_verdict` and `moderation_decision` never fire, and it never writes `moderation_verdict` or `moderation_decision`: every verdict (content hash, backend, model, versions, raw scores, outcome, reasons) and every decision (content hash, verdict seen, Moderator subject and name, decision, note, time) stays as it was. Replies by other authors on a purged ticket aren't touched.
- **AC-009-33**: When a KB article has never been published (`live_revision_id IS NULL`) and every one of its revisions has been purged (none is `draft`, `pending`, `held` or unpurged), the purge shall also set that `kb_article` row's `title` to `''`, since the first draft's title is copied there at creation (AC-001-42). An article with any draft or open revision keeps its title, because the author is still working on it.

**How the purge runs**
- **AC-009-34**: The API shall run the purge as one public function, `moderation::retention::purge_rejected(pool) -> Result<PurgeCounts, sqlx::Error>`, returning how many tickets, replies, KB revisions and articles it changed. It is idempotent and safe to run concurrently:
  - each update is guarded by `moderation_status = 'rejected'` (`status = 'rejected'` for KB revisions), `content_purged_at IS NULL` and the 30-day condition in its `WHERE` clause, so a second run, or a second replica running at the same moment, changes nothing that's already purged and counts each item once
  - it works in batches of at most 500 rows per table, each its own transaction, claimed oldest decision first with `FOR UPDATE SKIP LOCKED`, until a batch comes back short, so one run never holds long locks on the tables readers use
  - a failure in one batch returns the error; the next run picks up where it stopped
- **AC-009-35**: `main` shall spawn the purger after migrations, next to the moderation worker and the chat pruner (`moderation::retention::spawn_purger(pool)`). It runs once at startup and then every hour (`PURGE_INTERVAL = 3600 s`), as its own task: it never runs inside the 5-second classification loop (AC-009-6), so a slow or failing purge can't delay classification, and the reverse. Each run logs one `info` line, "rejected text purge", with the four counts, or one `error` line with the error. Logs never carry text, ticket numbers, ids or subjects.

**Storage**
- **AC-009-36**: A migration shall, safe to replay (AC-001-18):
  - add `content_purged_at TIMESTAMPTZ` (nullable) to `ticket`, `ticket_reply` and `kb_revision`, each with a check that only rejected rows can be purged (`content_purged_at IS NULL OR moderation_status = 'rejected'`; `status` for `kb_revision`), so a bug that targets a published, held or pending item fails in the database instead of deleting it
  - replace the reply body check (`ticket_reply_body_check`, dropped by name if present) with `char_length(body) BETWEEN 1 AND 2000 OR (content_purged_at IS NOT NULL AND body = '')`, so an empty body exists only on a purged reply
  - add partial indexes on `moderation_decided_at` for each of the three tables `WHERE <status> = 'rejected' AND content_purged_at IS NULL`, for the purge's claim
  - set `moderation_decided_at = now()` on any `rejected` row where it's `NULL`, so every rejected item has a clock. That only ever starts the clock late, never early.

**What readers see**
- **AC-009-37**: The API shall treat an item's text as deleted from the moment it's due (AC-009-31), even if the hourly purge hasn't run yet (as chat does, Q240). One SQL expression, built in `retention.rs` and used by every read below, computes it: `content_purged_at IS NOT NULL OR (<status> = 'rejected' AND moderation_decided_at <= now() - make_interval(days => 30))`. For such an item:
  - `GET /api/tickets/:number` returns `contentDeleted: true` on the ticket, with `summary`, `description`, `affectedHuman.name` and `affectedHuman.role` as `""`; each reply carries `contentDeleted`, and a deleted reply's `body` is `""`
  - `GET /api/tickets` (the Ticket Queue and Home) returns `contentDeleted: true` on the item, with `summary` and `affectedHuman` as `""`, and `q` never matches its summary (it can still match its number)
  - `GET /api/kb/articles/:number/revisions/:rev` returns `contentDeleted: true`, with the text fields as `""` and `note` as `null`
  - every other item carries `contentDeleted: false` and is unchanged

  Who can read an item doesn't change (AC-009-30): a rejected item stays visible only to its author, Moderators and Admins. A rejected item is never in the Spicy box queue, so AC-009-11 is unchanged.
- **AC-009-38**: When `contentDeleted` is true, the web shall show what's left of the item in place of its text, in plain words, as muted text (tokens only), never an empty heading or an empty card:
  - Ticket Detail: the H1 "Ticket text deleted"; the "Not approved" note's text becomes "This ticket wasn't approved in review, and its text was deleted 30 days later. Only its author and moderators can see this record."; the description isn't rendered; the affected human reads "Deleted"
  - the Ticket Queue (both layouts) and Home's ticket rows: the summary reads "Ticket text deleted" and the affected human reads "Deleted"
  - a reply on Ticket Detail: the "Not approved" badge stays, and the body is the line "This reply wasn't approved, and its text was deleted 30 days later."
  - the revision page (`/kb/:number/revisions/:rev`): the H1 "Revision text deleted", the line "This revision wasn't approved, and its text was deleted 30 days later.", and the category; the other fields aren't rendered

  No placeholder is ever stored in the database, so a later wording change needs no migration.
- **AC-009-39** (axe): axe shall report no violations (the AC-002-2 tags) in the light and dark themes on Ticket Detail with a deleted ticket and a deleted reply, the Ticket Queue with a deleted row, and the revision page with a deleted revision. These run in the existing component tests that already run axe (see the Test map), not in Playwright, because a deleted item needs a 30-day-old decision that E2E can't create.

## Delta (MODIFIED: SPEC-009 Moderation)
- **AC-009-5** (modified): add, after the transitions table: "A `rejected` item's text is deleted 30 days after its decision (AC-009-31). That changes no status, flag or other field."
- **AC-009-8** (modified): "Rows are never updated or deleted by the app" stays true and now also covers the purge (AC-009-32): it deletes the item's text, never a verdict.
- **AC-009-13** (modified): the same for decision rows. A decision's note is the Moderator's text, not the author's, and is kept (Q284).
- **AC-009-18** (modified): the `rejected` note's text for a ticket whose text was deleted is AC-009-38's. The labels don't change.

## Delta (MODIFIED: SPEC-011 Legal)
- **AC-011-5** (modified): "that rejected and taken-down text is kept and visible only to its author and Moderators" becomes "that rejected and taken-down text is visible only to its author, Moderators and Admins, and is deleted 30 days after the decision, while the record that the item existed and its moderation record are kept". The retention section's last bullet is replaced by the two bullets in "Legal text" below, and the policy's `updated` date becomes the build's date.
- **AC-011-7** (modified): the Content Policy's `appeals` section also says that rejected and taken-down content is deleted 30 days after the decision (the text below), and its `updated` date becomes the build's date.

## Design
- **No Penpot board.** Penpot has no deleted-content state; the placeholders follow the existing moderation notes (AC-009-18, Q231): plain words, no jokes (design-spec §6.4), muted text.
- **API:**
  - `moderation/retention.rs` (new, re-exported from `moderation.rs`): `REJECTED_TEXT_RETENTION_DAYS`, `PURGE_INTERVAL`, `PURGE_BATCH = 500`, `PurgeCounts`, `purge_rejected`, `spawn_purger`, and the `content_deleted_sql(status_col)` helper (AC-009-37). The batch statement per table is `UPDATE … SET … , content_purged_at = now() WHERE id IN (SELECT id … WHERE <due> ORDER BY moderation_decided_at, id LIMIT 500 FOR UPDATE SKIP LOCKED) AND <due>`, with the guard repeated in the outer `WHERE`.
  - `main.rs`: one line after `chat::spawn_pruner`.
  - `tickets.rs`, `tickets/replies.rs` and `kb/editor.rs`: select the `content_deleted` expression, blank the text in the DTO when it's true (so masking holds before the purge has run), add `contentDeleted`, and add `AND NOT (<content_deleted>)` to the summary branch of the `q` filter.
- **Web:** `lib/tickets-api.ts` and `lib/kb-editor-api.ts` gain `contentDeleted: boolean` on the ticket, reply, queue item and revision types. `TicketPage.tsx`, `ticket/TicketActivity.tsx`, `TicketQueuePage.tsx`, `home/HomeTicketRow.tsx` and `KbRevisionPage.tsx` render AC-009-38's text. No new component.
- **Out of scope** (Q281 to Q284): appeals (a later change, which will pause the clock for an appealed item); deleting the rows themselves, account deletion or data export (Q270); held items that are never decided (a Moderator decides them); replies by other authors on a purged ticket; Moderator notes (kept); content hashes (kept, never serialized); database backups (none exist yet; the infra change that adds them states their window in the Privacy Policy, Q266); Postgres dead tuples, which autovacuum reclaims; and the chat, whose 30-day deletion already exists.

### Legal text
In `apps/web/src/lib/legal-content.ts`, `privacy` → `retention`, replace the bullet "Tickets, replies, Knowledge Base edits, and moderation records: for as long as the site runs. This includes rejected and taken-down text." with:
- "Rejected and taken-down tickets, replies, and Knowledge Base edits: the text is deleted 30 days after the decision. We keep a record that the item existed, who wrote it and when, and its moderation record."
- "Other tickets, replies, and Knowledge Base edits, and all moderation records: for as long as the site runs. Moderation records hold the check’s scores, a fingerprint of the text, and each Moderator’s decision and note, never the text itself."

In `content-policy` → `appeals`, replace "Rejected and taken-down content stays visible to you, with the note “Not approved”." with "Rejected and taken-down content stays visible to you, with the note “Not approved”, for 30 days after the decision. Then its text is deleted."

The `who-can-see-it` and `moderation` sections already match the code and don't change. The strings follow AC-011-8 (no `!`, `<`, `>`, straight double quotes or ellipses) and the existing curly apostrophes.

## Security
`trust-boundary: true`. The change deletes visitor-written data on a schedule, inside the moderation pipeline's audit trail, and changes what the site promises about it.

| STRIDE | Threat | Mitigation | Test |
|---|---|---|---|
| Tampering | A bug or a bad query in the purge deletes text that isn't rejected (published, held, pending content or drafts) | Every update is guarded by the rejected status, `content_purged_at IS NULL` and the 30-day condition (AC-009-34), and a database check refuses `content_purged_at` on any row that isn't rejected (AC-009-36), so a wrong target fails instead of deleting. | `ac_009_31_purge_never_touches_published_held_pending_or_drafts`, `ac_009_36_only_rejected_rows_can_be_purged` |
| Tampering | Text is deleted early, before the 30 days, or for an item whose decision time is missing | One constant, compared with the database clock; rejected rows without `moderation_decided_at` get the migration time, which only starts the clock late (AC-009-31, AC-009-36). | `ac_009_31_purge_keeps_items_decided_less_than_30_days_ago`, `ac_009_36_rejected_rows_without_a_decision_time_get_one` |
| Repudiation | The purge erases the evidence of what was rejected and by whom, so a Moderator's decision or a verdict can't be explained later | Rows are redacted, never deleted, so cascades never fire. Verdicts and decisions (content hash, raw scores, versions, Moderator, note, time) are never written by the purge, and `content_purged_at` records when each item's text went (AC-009-32). | `ac_009_32_purge_keeps_verdict_and_decision_rows`, `ac_009_32_purge_keeps_item_rows_and_their_fields` |
| Information disclosure | Rejected text outlives the 30 days the Privacy Policy promises, because the purge is late, failing, or hasn't run since startup | Reads treat text as deleted from the moment it's due, whatever the purge has done (AC-009-37). The purge runs at startup and hourly, logs failures, and resumes where it stopped. | `ac_009_37_ticket_detail_masks_text_at_30_days_before_the_purge`, `ac_009_37_replies_and_revisions_mask_text_before_the_purge`, `ac_009_34_failed_batches_resume_on_the_next_run` |
| Information disclosure | Rejected text survives somewhere else: the unpublished article's title, the queue's `q` search, or logs | The article title is blanked once nothing is open (AC-009-33). `q` never matches deleted summaries (AC-009-37). Purge logs carry counts only (AC-009-35). | `ac_009_33_never_published_article_title_is_blanked_when_every_revision_is_purged`, `ac_009_37_q_never_matches_deleted_text`, `ac_009_35_purge_logs_counts_never_text` |
| Information disclosure | **Accepted.** A Moderator's note may quote the rejected text, and the content hash can confirm a guessed text | Notes are up to 280 characters, written by staff, returned to no one (AC-009-13), and kept as the eval label. Hashes are never serialized. Both are in the database only. Removing them would break the audit trail and the eval set (Q228, Q284). | none (by design) |
| Information disclosure | **Accepted.** Deleted text lingers in Postgres dead tuples until autovacuum, and in any future backups | Autovacuum reclaims the space; no backups exist yet, and the change that adds them must state their window (Q266). | none (by design) |
| Denial of service | A large first purge (months of rejected items) locks the ticket tables or stalls the request path | Batches of 500 per transaction with `FOR UPDATE SKIP LOCKED`, partial indexes on the due rows, and its own task off the request path and off the classification loop (AC-009-34, AC-009-35). | `ac_009_34_purge_works_in_batches`, `ac_009_34_concurrent_purges_purge_each_item_once` |
| Elevation of privilege | Someone triggers the purge, or changes the period, to delete content early or keep it longer | There's no route, no input and no environment setting: the period and interval are constants, and the purge runs only from `main` (AC-009-31, AC-009-35). | `ac_009_31_retention_is_30_days` |

## Test map (planned)
| AC | Tests |
|---|---|
| AC-009-31 | `moderation/tests/retention.rs` (`ac_009_31_retention_is_30_days`, `ac_009_31_purge_deletes_rejected_text_after_30_days` (worker reject, Moderator reject and take down; ticket, reply and KB revision), `ac_009_31_purge_keeps_items_decided_less_than_30_days_ago` (29 days 23 hours kept, 30 days purged), `ac_009_31_purge_never_touches_published_held_pending_or_drafts`) |
| AC-009-32 | `moderation/tests/retention.rs` (`ac_009_32_purge_blanks_exactly_the_text_fields`, `ac_009_32_purge_keeps_item_rows_and_their_fields`, `ac_009_32_purge_keeps_verdict_and_decision_rows` (row counts and every column before and after), `ac_009_32_other_authors_replies_on_a_purged_ticket_are_untouched`) |
| AC-009-33 | `moderation/tests/retention.rs` (`ac_009_33_never_published_article_title_is_blanked_when_every_revision_is_purged`, `ac_009_33_article_title_is_kept_while_a_draft_or_open_revision_exists`, `ac_009_33_published_article_titles_are_never_touched`) |
| AC-009-34 | `moderation/tests/retention.rs` (`ac_009_34_purge_is_idempotent` (second run returns zero counts), `ac_009_34_concurrent_purges_purge_each_item_once`, `ac_009_34_purge_works_in_batches` (more than 500 due rows), `ac_009_34_failed_batches_resume_on_the_next_run`) |
| AC-009-35 | `moderation/tests/retention.rs` (`ac_009_35_purge_logs_counts_never_text`, `ac_009_35_purge_interval_is_one_hour`), `main.rs` tests (`ac_009_35_main_spawns_the_purger`) |
| AC-009-36 | `moderation/tests/retention.rs` (`ac_009_36_only_rejected_rows_can_be_purged`, `ac_009_36_empty_reply_body_only_when_purged`, `ac_009_36_migration_is_safe_to_replay`, `ac_009_36_rejected_rows_without_a_decision_time_get_one`) |
| AC-009-37 | `tickets/tests` (`ac_009_37_ticket_detail_masks_text_at_30_days_before_the_purge`, `ac_009_37_queue_items_report_content_deleted`, `ac_009_37_q_never_matches_deleted_text`, `ac_009_37_live_items_report_content_deleted_false`), `kb/editor/tests` (`ac_009_37_replies_and_revisions_mask_text_before_the_purge`, `ac_009_37_read_rules_are_unchanged_for_deleted_items`) |
| AC-009-38 | `NewTicketPage.test.tsx` (AC-009-38: Ticket Detail's deleted heading, note, description and affected human), `TicketActivity.test.tsx` (AC-009-38: a deleted reply's line and badge), `TicketQueuePage.test.tsx` (AC-009-38: deleted rows in both layouts), `HomePage.test.tsx` (AC-009-38: a deleted row in My open tickets), `KbEditorPage.test.tsx` (AC-009-38: the deleted revision page) |
| AC-009-39 | the same files (AC-009-39: axe in both themes on each deleted state) |
| AC-011-5 (modified) | `lib/legal-content.test.ts` (AC-011-5: the retention section pins "30 days after the decision" and "never the text itself"; the "rejected and taken-down text" pin is replaced by these, the only test change this change makes to existing assertions) |
| AC-011-7 (modified) | `lib/legal-content.test.ts` (AC-011-7: the appeals section pins "Then its text is deleted.") |

If CHG-024's `seed_demo_tickets` is on `main` when this is built, add `ac_009_34_a_purged_demo_ticket_is_not_reseeded` (a taken-down demo ticket, purged, stays purged after seeding runs again, because seeding skips existing keys). Tests set `moderation_decided_at` back in time directly in the test database rather than waiting.

## Delta notes
- **SPEC-009:** add a "Rejected text retention (CHG-026)" section after "Public tickets (CHG-022)" with AC-009-31 to AC-009-39 and the modified criteria above. In the Security table, replace the accepted-risk row "Rejected text stays in the database indefinitely, not the research's 30 days" with this change's rows. Add Q280 to Q284 to `decisions`. Add an "Implementation (CHG-026)" paragraph with real paths. SPEC-009 also lacks CHG-021's AC-009-21 to AC-009-24 (they're only in `changes/archive/CHG-021-kb-editor/proposal.md`); the builder may fold them in verbatim from that proposal in the same PR, changing nothing in them, and says so in the PR body.
- **SPEC-011:** apply the two modified criteria above, update its Security row on false policy statements to name this change as one that updated the text, and add a Delta line.
- **Legal pages:** the text changes in "Legal text" above are part of this change and ship in the same PR (Q266). The summary bullets don't mention rejected text and don't change.
- **`docs/features.md`:** CHG-026 to Shipped with real paths and tests; add `content_purged_at` and the migration to CHG-019's Data line, and `contentDeleted` to the CHG-019 and CHG-021 API lines. **`docs/architecture.md`:** add the purger to the background tasks in `main` (moderation worker every 5 s, chat pruner hourly, rejected-text purger hourly) and one line under moderation: rejected text is redacted in place after 30 days, and reads mask it from day 30.
- **Existing tests:** tests that build ticket, reply, queue or revision fixtures in the web gain `contentDeleted: false`; adjust fixtures only, never assertions, and list them in the PR body.
