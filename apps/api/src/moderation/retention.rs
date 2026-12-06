//! Rejected text retention (SPEC-009, CHG-026, AC-009-31 to AC-009-37). A rejected ticket, reply or KB revision
//! keeps its text for 30 days after the decision. Then a scheduled purge deletes the text in place and keeps the
//! row, its author and times, and every verdict and decision. Reads treat the text as deleted from day 30, whether
//! or not the purge has run yet.

use std::time::Duration;

use sqlx::postgres::PgPool;

/// How long rejected text is kept, in days (AC-009-31). A constant, never an environment setting.
pub const REJECTED_TEXT_RETENTION_DAYS: i32 = 30;
/// How often the purger runs after its first run at startup (AC-009-35).
pub const PURGE_INTERVAL: Duration = Duration::from_secs(3600);
/// The most rows one batch claims from one table (AC-009-34).
pub const PURGE_BATCH: i64 = 500;
/// How long after its due time the purge waits before clearing an edit original (AC-009-76). Reads mask it from
/// the due time itself; the wait lets an appeal filed just before then commit first, since filing locks the item
/// and the purge locks only the edit row.
pub const EDIT_PURGE_GRACE_MINUTES: i32 = 5;

/// How many items one run changed (AC-009-34).
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct PurgeCounts {
    pub tickets: u64,
    pub replies: u64,
    pub kb_revisions: u64,
    pub kb_articles: u64,
    /// Appeal reasons deleted with their item's text (AC-009-47).
    pub appeals: u64,
    /// Moderation edits whose original text was deleted (AC-009-76).
    pub edits: u64,
}

/// Whether an item's text counts as deleted (AC-009-37): purged already, or rejected 30 or more days ago. Every
/// read that masks text uses this one expression. A rejected item without a decision time isn't due (its clock
/// starts late, never early; AC-009-36). `status_col` is the item's status column, optionally qualified.
/// `has_appeal_open` is true for tickets and replies: an item with an open appeal is never masked (AC-009-37,
/// CHG-027).
pub fn content_deleted_sql(status_col: &str, has_appeal_open: bool) -> String {
    let prefix = status_col
        .rsplit_once('.')
        .map_or(String::new(), |(p, _)| format!("{p}."));
    let appeal = if has_appeal_open { format!(" AND NOT {prefix}appeal_open") } else { String::new() };
    format!(
        "coalesce({prefix}content_purged_at IS NOT NULL OR ({status_col} = 'rejected' AND {prefix}moderation_decided_at <= \
         now() - make_interval(days => {REJECTED_TEXT_RETENTION_DAYS}){appeal}), false)"
    )
}

/// Whether an edit's original text counts as deleted (AC-009-76): purged or restored already, or 30 or more days
/// past `retain_from` while its item has no open appeal. Every read of the original uses this one expression.
/// `edit` is the `moderation_edit` alias; `appeal_open` an expression for its item's `appeal_open`.
pub fn edit_original_deleted_sql(edit: &str, appeal_open: &str) -> String {
    format!(
        "coalesce({edit}.original_purged_at IS NOT NULL OR ({edit}.retain_from <= \
         now() - make_interval(days => {REJECTED_TEXT_RETENTION_DAYS}) AND NOT {appeal_open}), false)"
    )
}

/// The edit purge's batch (AC-009-76): originals due `EDIT_PURGE_GRACE_MINUTES` ago, oldest `retain_from` first,
/// never while the item's appeal is open.
fn edit_batch_sql() -> String {
    let due = format!(
        "e.original_purged_at IS NULL AND e.retain_from <= now() - make_interval(days => {REJECTED_TEXT_RETENTION_DAYS}, mins => {EDIT_PURGE_GRACE_MINUTES}) \
         AND NOT EXISTS (SELECT 1 FROM ticket t WHERE e.item_kind = 'ticket' AND t.number = e.ticket_number AND t.appeal_open) \
         AND NOT EXISTS (SELECT 1 FROM ticket_reply r WHERE e.item_kind = 'reply' AND r.id = e.reply_id AND r.appeal_open)"
    );
    format!(
        "UPDATE moderation_edit SET \
           original_summary = CASE WHEN item_kind = 'ticket' THEN '' END, \
           original_description = CASE WHEN item_kind = 'ticket' THEN '' END, \
           original_body = CASE WHEN item_kind = 'reply' THEN '' END, original_purged_at = now() \
         WHERE id IN (SELECT e.id FROM moderation_edit e WHERE {due} \
                      ORDER BY e.retain_from, e.id LIMIT {PURGE_BATCH} FOR UPDATE SKIP LOCKED) \
           AND original_purged_at IS NULL"
    )
}

/// The rows a purge may touch (AC-009-31, AC-009-34): rejected, not yet purged, decided 30 or more days ago, and,
/// for tickets and replies, without an open appeal (CHG-027).
fn due_sql(status_col: &str, has_appeal_open: bool) -> String {
    let appeal = if has_appeal_open { " AND NOT appeal_open" } else { "" };
    format!(
        "{status_col} = 'rejected' AND content_purged_at IS NULL \
         AND moderation_decided_at <= now() - make_interval(days => {REJECTED_TEXT_RETENTION_DAYS}){appeal}"
    )
}

/// One table's batch statement: claim up to `PURGE_BATCH` due rows, oldest decision first, skipping rows another
/// purge holds, and blank them with the guard repeated (AC-009-32, AC-009-34).
fn batch_sql(table: &str, key: &str, status_col: &str, set: &str) -> String {
    let due = due_sql(status_col, table != "kb_revision");
    format!(
        "UPDATE {table} SET {set}, content_purged_at = now() \
         WHERE {key} IN (SELECT {key} FROM {table} WHERE {due} \
                         ORDER BY moderation_decided_at, {key} LIMIT {PURGE_BATCH} FOR UPDATE SKIP LOCKED) \
           AND {due}"
    )
}

/// Runs one table's batches until one comes back short. Each batch is its own transaction.
async fn purge_table(pool: &PgPool, sql: &str) -> Result<u64, sqlx::Error> {
    let mut total = 0;
    loop {
        let mut tx = pool.begin().await?;
        let n = sqlx::query(sql).execute(&mut *tx).await?.rows_affected();
        tx.commit().await?;
        total += n;
        if n < PURGE_BATCH as u64 {
            return Ok(total);
        }
    }
}

/// Deletes the text of every due rejected item (AC-009-31 to AC-009-34). Idempotent and safe to run concurrently;
/// a failed batch returns the error, and the next run resumes where this one stopped.
pub async fn purge_rejected(pool: &PgPool) -> Result<PurgeCounts, sqlx::Error> {
    let tickets = purge_table(
        pool,
        &batch_sql(
            "ticket",
            "number",
            "moderation_status",
            "summary = '', description = '', affected_name = '', affected_role = ''",
        ),
    )
    .await?;
    let replies = purge_table(
        pool,
        &batch_sql("ticket_reply", "id", "moderation_status", "body = ''"),
    )
    .await?;
    let kb_revisions = purge_table(
        pool,
        &batch_sql(
            "kb_revision",
            "id",
            "status",
            "title = '', summary = '', applies_to = '', symptoms = '', cause = '', resolution = '', note = NULL",
        ),
    )
    .await?;
    // A never-published article whose revisions are all purged loses the title its first draft copied (AC-009-33).
    let kb_articles = sqlx::query(
        "UPDATE kb_article a SET title = '' \
         WHERE a.live_revision_id IS NULL AND a.title <> '' \
           AND EXISTS (SELECT 1 FROM kb_revision r WHERE r.article_id = a.id) \
           AND NOT EXISTS (SELECT 1 FROM kb_revision r WHERE r.article_id = a.id \
                           AND (r.status <> 'rejected' OR r.content_purged_at IS NULL))",
    )
    .execute(pool)
    .await?
    .rows_affected();
    let edits = purge_table(pool, &edit_batch_sql()).await?;
    // An appeal's reason goes with its item's text (AC-009-47). An overturned item is published, so never purged,
    // and its reason stays.
    let appeals = sqlx::query(
        "UPDATE moderation_appeal a SET reason = '', reason_purged_at = now() \
         WHERE a.reason_purged_at IS NULL \
           AND ((a.item_kind = 'ticket' AND EXISTS (SELECT 1 FROM ticket t \
                  WHERE t.number = a.ticket_number AND t.content_purged_at IS NOT NULL)) \
             OR (a.item_kind = 'reply' AND EXISTS (SELECT 1 FROM ticket_reply r \
                  WHERE r.id = a.reply_id AND r.content_purged_at IS NOT NULL)))",
    )
    .execute(pool)
    .await?
    .rows_affected();
    // An upheld appeal of an edit, or one a take-down closed, loses its reason with the original; a restored one
    // keeps it (AC-009-76, AC-009-79).
    let edit_appeals = sqlx::query(
        "UPDATE moderation_appeal a SET reason = '', reason_purged_at = now() \
         WHERE a.reason_purged_at IS NULL AND a.appeal_on = 'edit' AND a.status IN ('upheld', 'closed') \
           AND EXISTS (SELECT 1 FROM moderation_edit e WHERE e.restored_at IS NULL AND e.original_purged_at IS NOT NULL \
                       AND ((a.item_kind = 'ticket' AND e.item_kind = 'ticket' AND e.ticket_number = a.ticket_number) \
                         OR (a.item_kind = 'reply' AND e.item_kind = 'reply' AND e.reply_id = a.reply_id)))",
    )
    .execute(pool)
    .await?
    .rows_affected();
    Ok(PurgeCounts {
        edits,
        tickets,
        replies,
        kb_revisions,
        kb_articles,
        appeals: appeals + edit_appeals,
    })
}

/// One purge run and its one log line: counts only, never text, numbers, ids or subjects (AC-009-35). The same
/// hourly run then checks waiting account deletions (AC-003-48) and, last, prunes notification read marks past
/// 30 days (AC-014-6), each with its own counts-only line.
pub async fn run_and_log(pool: &PgPool) -> Result<PurgeCounts, sqlx::Error> {
    let result = purge_rejected(pool).await;
    match &result {
        Ok(c) => tracing::info!(
            tickets = c.tickets,
            replies = c.replies,
            kb_revisions = c.kb_revisions,
            kb_articles = c.kb_articles,
            appeals = c.appeals,
            edits = c.edits,
            "rejected text purge"
        ),
        Err(e) => tracing::error!(error = %e, "rejected text purge failed"),
    }
    // Open account deletions waiting more than 7 days (AC-003-48).
    if let Err(e) = crate::account::warn_waiting(pool).await {
        tracing::error!(error = %e, "account deletion check failed");
    }
    // Notification read marks past 30 days, off the request path (AC-014-6). Last, so a
    // large backlog after an outage never delays the deletion check.
    match crate::notifications::prune_read(pool).await {
        Ok(deleted) => tracing::info!(deleted, "notification read prune"),
        Err(e) => tracing::error!(error = %e, "notification read prune failed"),
    }
    result
}

/// Spawns the purger: once now, then every `PURGE_INTERVAL`, as its own task, off the classification loop
/// (AC-009-35).
pub fn spawn_purger(pool: PgPool) {
    tokio::spawn(async move {
        let mut every = tokio::time::interval(PURGE_INTERVAL);
        loop {
            every.tick().await;
            let _ = run_and_log(&pool).await;
        }
    });
}
