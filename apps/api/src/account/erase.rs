//! Erasing an account's data (AC-003-45), in the caller's transaction. Used by `POST /api/me/deletion` and by
//! `hhd-api account-deletions complete`.

use std::collections::BTreeMap;

use sqlx::{Postgres, Transaction};

use super::DELETED_SUBJECT;

/// Rows changed per table and action, for the log line and the CLI (never the subject).
pub type Counts = BTreeMap<String, u64>;

/// Each step: a label and one statement with the subject as `$1` (and `system:deleted` as `$2` where used).
const STEPS: &[(&str, &str)] = &[
    ("auth_session.deleted", "DELETE FROM auth_session WHERE subject = $1"),
    ("account_type.deleted", "DELETE FROM account_type WHERE subject = $1"),
    ("agent_revocation.deleted", "DELETE FROM agent_revocation WHERE subject = $1"),
    ("agent_revocation.anonymized",
     "UPDATE agent_revocation SET revoked_by_subject = $2, revoked_by_name = '' WHERE revoked_by_subject = $1"),
    ("chat_conversation.deleted", "DELETE FROM chat_conversation WHERE owner_sub = $1"),
    ("chat_message.deleted", "DELETE FROM chat_message WHERE owner_sub = $1"),
    ("chat_cleared_send.deleted", "DELETE FROM chat_cleared_send WHERE owner_sub = $1"),
    ("llm_usage.anonymized", "UPDATE llm_usage SET owner_sub = NULL WHERE owner_sub = $1"),
    ("account_export.deleted", "DELETE FROM account_export WHERE subject = $1"),
    // Which notifications the account has read (AC-003-45 as modified by CHG-051).
    ("notification_read.deleted", "DELETE FROM notification_read WHERE subject = $1"),
    // Open appeals are withdrawn and their item's flag cleared; decided ones lose their reason.
    ("ticket.appeal_cleared",
     "UPDATE ticket t SET appeal_open = false FROM moderation_appeal a \
      WHERE a.author_subject = $1 AND a.status = 'open' AND a.item_kind = 'ticket' AND t.number = a.ticket_number"),
    ("ticket_reply.appeal_cleared",
     "UPDATE ticket_reply r SET appeal_open = false FROM moderation_appeal a \
      WHERE a.author_subject = $1 AND a.status = 'open' AND a.item_kind = 'reply' AND r.id = a.reply_id"),
    ("moderation_appeal.deleted", "DELETE FROM moderation_appeal WHERE author_subject = $1 AND status = 'open'"),
    ("moderation_appeal.purged",
     "UPDATE moderation_appeal SET reason = '', reason_purged_at = now() \
      WHERE author_subject = $1 AND reason_purged_at IS NULL"),
    // Unpublished tickets and replies go, with what cascades from them.
    ("ticket_reply.deleted", "DELETE FROM ticket_reply WHERE author_subject = $1 AND moderation_status IN ('pending', 'held')"),
    ("ticket.deleted", "DELETE FROM ticket WHERE author_subject = $1 AND moderation_status IN ('pending', 'held')"),
    // The original text of Moderator edits of the account's content goes at once (AC-003-45 as modified by CHG-061).
    // It runs after the deletes: an edit that commits while they run has published its item, so the delete skips it
    // and this step, reading a fresh snapshot, still sees and clears its original. Before the author is anonymized.
    ("moderation_edit.purged",
     "UPDATE moderation_edit e SET original_purged_at = now(), \
        original_summary = CASE WHEN e.item_kind = 'ticket' THEN '' END, \
        original_description = CASE WHEN e.item_kind = 'ticket' THEN '' END, \
        original_body = CASE WHEN e.item_kind = 'reply' THEN '' END \
      WHERE e.original_purged_at IS NULL AND \
      ((e.item_kind = 'ticket' AND EXISTS (SELECT 1 FROM ticket t WHERE t.number = e.ticket_number AND t.author_subject = $1)) \
       OR (e.item_kind = 'reply' AND EXISTS (SELECT 1 FROM ticket_reply r WHERE r.id = e.reply_id AND r.author_subject = $1)))"),
    // Rejected text is purged now, whatever its age, exactly as CHG-026's purge does (AC-009-36).
    ("ticket.purged",
     "UPDATE ticket SET summary = '', description = '', affected_name = '', affected_role = '', \
      content_purged_at = now(), appeal_open = false \
      WHERE author_subject = $1 AND moderation_status = 'rejected' AND content_purged_at IS NULL"),
    ("ticket_reply.purged",
     "UPDATE ticket_reply SET body = '', content_purged_at = now(), appeal_open = false \
      WHERE author_subject = $1 AND moderation_status = 'rejected' AND content_purged_at IS NULL"),
    // Appeals by others on items just purged lose their reason with the text (AC-009-47).
    ("moderation_appeal.purged_with_item",
     "UPDATE moderation_appeal a SET reason = '', reason_purged_at = now() WHERE a.reason_purged_at IS NULL AND \
      ((a.item_kind = 'ticket' AND EXISTS (SELECT 1 FROM ticket t WHERE t.number = a.ticket_number \
          AND t.author_subject = $1 AND t.content_purged_at IS NOT NULL)) \
       OR (a.item_kind = 'reply' AND EXISTS (SELECT 1 FROM ticket_reply r WHERE r.id = a.reply_id \
          AND r.author_subject = $1 AND r.content_purged_at IS NOT NULL)))"),
    // KB revisions: drafts and unpublished ones go; others' revisions based on them lose the link.
    ("kb_revision.unbased",
     "UPDATE kb_revision SET base_revision_id = NULL WHERE base_revision_id IN \
      (SELECT id FROM kb_revision WHERE author_subject = $1 AND status IN ('draft', 'pending', 'held'))"),
    ("kb_revision.deleted", "DELETE FROM kb_revision WHERE author_subject = $1 AND status IN ('draft', 'pending', 'held')"),
    ("kb_revision.purged",
     "UPDATE kb_revision SET title = '', summary = '', applies_to = '', symptoms = '', cause = '', resolution = '', \
      note = NULL, content_purged_at = now() \
      WHERE author_subject = $1 AND status = 'rejected' AND content_purged_at IS NULL"),
    ("kb_article.deleted",
     "DELETE FROM kb_article a WHERE a.created_by_subject = $1 AND a.live_revision_id IS NULL \
      AND NOT EXISTS (SELECT 1 FROM kb_revision r WHERE r.article_id = a.id)"),
    ("kb_article.anonymized", "UPDATE kb_article SET created_by_subject = NULL WHERE created_by_subject = $1"),
    // Tickets assigned to the account are locked by number, released by `system:deleted` and left unassigned
    // (AC-003-45 as modified by CHG-056). A take that wins a row lock first is seen and that ticket is skipped.
    ("ticket.assignee_locked",
     "SELECT number FROM ticket WHERE assignee_subject = $1 ORDER BY number FOR UPDATE"),
    ("ticket_assignment_change.released",
     "INSERT INTO ticket_assignment_change (ticket_number, action, actor_subject, actor_name, created_at) \
      SELECT t.number, 'release', $2, '', greatest(clock_timestamp(), \
        (SELECT max(c.created_at) FROM ticket_assignment_change c WHERE c.ticket_number = t.number)) \
      FROM ticket t WHERE t.assignee_subject = $1"),
    ("ticket.unassigned", "UPDATE ticket SET assignee_subject = NULL, assignee_name = NULL WHERE assignee_subject = $1"),
    ("ticket_assignment_change.anonymized",
     "UPDATE ticket_assignment_change SET actor_subject = $2, actor_name = '' WHERE actor_subject = $1"),
    // Take-overs from the account no longer point to it (AC-003-45 as modified by CHG-058).
    ("ticket_assignment_change.from_anonymized",
     "UPDATE ticket_assignment_change SET from_subject = $2 WHERE from_subject = $1"),
    // Everything left keeps its content and loses its author.
    ("ticket.anonymized", "UPDATE ticket SET author_subject = $2, author_name = '' WHERE author_subject = $1"),
    ("ticket_reply.anonymized", "UPDATE ticket_reply SET author_subject = $2, author_name = '' WHERE author_subject = $1"),
    ("moderation_appeal.anonymized", "UPDATE moderation_appeal SET author_subject = $2, author_name = '' WHERE author_subject = $1"),
    ("kb_revision.anonymized", "UPDATE kb_revision SET author_subject = $2, author_name = '' WHERE author_subject = $1"),
    // State changes keep their shape; the actor is anonymized (AC-003-45 as modified by CHG-050).
    ("ticket_state_change.anonymized",
     "UPDATE ticket_state_change SET actor_subject = $2, actor_name = '' WHERE actor_subject = $1"),
    ("moderation_edit.anonymized",
     "UPDATE moderation_edit SET moderator_subject = $2, moderator_name = '' WHERE moderator_subject = $1"),
    ("moderation_decision.anonymized",
     "UPDATE moderation_decision SET moderator_subject = $2, moderator_name = '' WHERE moderator_subject = $1"),
];

/// Erases `subject`'s data (AC-003-45). Never called for `system:` subjects.
pub async fn erase(tx: &mut Transaction<'_, Postgres>, subject: &str) -> Result<Counts, sqlx::Error> {
    debug_assert!(!subject.starts_with("system:"));
    let mut counts = Counts::new();
    for (label, sql) in STEPS {
        let mut q = sqlx::query(sql).bind(subject);
        if sql.contains("$2") {
            q = q.bind(DELETED_SUBJECT);
        }
        let n = q.execute(&mut **tx).await?.rows_affected();
        if n > 0 {
            counts.insert((*label).to_owned(), n);
        }
    }
    Ok(counts)
}
