//! The in-process worker (AC-009-6, AC-009-7): classifies pending tickets and replies, oldest first, and fails
//! closed.

use std::{
    sync::{Arc, LazyLock},
    time::{Duration, Instant},
};

use sha2::{Digest, Sha256};
use sqlx::postgres::PgPool;
use tokio::sync::Notify;

use crate::{
    chat::ledger,
    llm::{ModerationBudget, CONFIG_JSON},
};

use super::{
    classifier::{Classifier, ClassifyError, ClassifyInput, Kind},
    policy::{decide, THRESHOLDS_VERSION},
};

/// Items claimed per run.
pub const BATCH: i64 = 10;
/// Each call's limit (AC-009-7).
pub const CLASSIFY_TIMEOUT: Duration = Duration::from_secs(5);
/// The worker wakes at least this often (AC-009-6).
pub const POLL: Duration = Duration::from_secs(5);
/// The lease a claim takes (AC-009-6).
pub const LEASE_SECS: i32 = 60;
/// Backoff after the 1st to 4th failure. The 5th failure holds the item (AC-009-7).
pub const BACKOFF_SECS: [i32; 4] = [10, 30, 120, 600];
pub const MAX_ATTEMPTS: i16 = 5;

/// Ticket and reply inserts notify this after commit, so new content is classified within moments.
pub static WAKE: LazyLock<Notify> = LazyLock::new(Notify::new);

/// Wakes the worker. Call after the insert commits.
pub fn wake() {
    WAKE.notify_one();
}

/// The exact text the classifier sees for a ticket (AC-009-6). Its SHA-256 is stored with verdicts and decisions.
pub fn ticket_text(summary: &str, description: &str, name: &str, role: &str) -> String {
    format!("{summary}\n\n{description}\n\nAffected human: {name} ({role})")
}

/// The exact text the classifier sees for a KB revision (AC-009-21): labelled fields, separated by blank lines.
#[allow(clippy::too_many_arguments)]
pub fn kb_revision_text(
    title: &str,
    summary: &str,
    applies_to: &str,
    symptoms: &str,
    cause: &str,
    resolution: &str,
    note: Option<&str>,
) -> String {
    let mut text = format!(
        "Title: {title}\n\nSummary: {summary}\n\nApplies to: {applies_to}\n\nSymptoms: {symptoms}\n\nCause: {cause}\n\nResolution: {resolution}"
    );
    if let Some(note) = note.filter(|n| !n.is_empty()) {
        text.push_str(&format!("\n\nNote: {note}"));
    }
    text
}

/// The reason every KB revision carries: a Moderator always reviews it (AC-009-21, Q247).
pub const KB_REVIEW: &str = "kb_review";

/// Lowercase hex SHA-256.
pub fn sha256_hex(text: &str) -> String {
    Sha256::digest(text.as_bytes()).iter().map(|b| format!("{b:02x}")).collect()
}

/// A claimed item: its kind, its id (the ticket number, or the reply id) and its text.
#[derive(Debug)]
struct Item {
    kind: Kind,
    ticket: Option<String>,
    reply: Option<i64>,
    kb: Option<i64>,
    text: String,
    attempts: i16,
}

impl Item {
    fn id(&self) -> String {
        self.ticket.clone().unwrap_or_else(|| self.reply.or(self.kb).map(|r| r.to_string()).unwrap_or_default())
    }

    fn table(&self) -> &'static str {
        match self.kind {
            Kind::Ticket => "ticket",
            Kind::Reply => "ticket_reply",
            Kind::KbRevision => "kb_revision",
        }
    }

    /// The status column: KB revisions call it `status`.
    fn status_col(&self) -> &'static str {
        match self.kind {
            Kind::KbRevision => "status",
            _ => "moderation_status",
        }
    }

    /// `WHERE` for this item; `$1` is the ticket number or the reply id.
    fn key(&self) -> &'static str {
        match self.kind {
            Kind::Ticket => "number = $1",
            Kind::Reply | Kind::KbRevision => "id = $1::bigint",
        }
    }

    fn key_value(&self) -> String {
        self.id()
    }
}

/// Claims up to `BATCH` due items, oldest first, tickets before replies at the same time, and leases them.
async fn claim(pool: &PgPool) -> Result<Vec<Item>, sqlx::Error> {
    let mut tx = pool.begin().await?;
    let tickets: Vec<(String, f64, String, String, String, String, i16)> = sqlx::query_as(
        "SELECT number, extract(epoch FROM created_at)::float8, summary, description, affected_name, affected_role, \
                moderation_attempts \
         FROM ticket WHERE moderation_status = 'pending' AND moderation_retry_at <= now() \
         ORDER BY created_at, number LIMIT $1 FOR UPDATE SKIP LOCKED",
    )
    .bind(BATCH)
    .fetch_all(&mut *tx)
    .await?;
    let replies: Vec<(i64, f64, String, i16)> = sqlx::query_as(
        "SELECT id, extract(epoch FROM created_at)::float8, body, moderation_attempts \
         FROM ticket_reply WHERE moderation_status = 'pending' AND moderation_retry_at <= now() \
         ORDER BY created_at, id LIMIT $1 FOR UPDATE SKIP LOCKED",
    )
    .bind(BATCH)
    .fetch_all(&mut *tx)
    .await?;
    let revisions: Vec<(i64, f64, String, String, String, String, String, String, Option<String>, i16)> = sqlx::query_as(
        "SELECT id, extract(epoch FROM submitted_at)::float8, title, summary, applies_to, symptoms, cause, resolution, \
                note, moderation_attempts \
         FROM kb_revision WHERE status = 'pending' AND moderation_retry_at <= now() \
         ORDER BY submitted_at, id LIMIT $1 FOR UPDATE SKIP LOCKED",
    )
    .bind(BATCH)
    .fetch_all(&mut *tx)
    .await?;
    let mut all: Vec<(f64, u8, Item)> = tickets
        .into_iter()
        .map(|(number, at, summary, description, name, role, attempts)| {
            let text = ticket_text(&summary, &description, &name, &role);
            (at, 0, Item { kind: Kind::Ticket, ticket: Some(number), reply: None, kb: None, text, attempts })
        })
        .chain(replies.into_iter().map(|(id, at, body, attempts)| {
            (at, 1, Item { kind: Kind::Reply, ticket: None, reply: Some(id), kb: None, text: body, attempts })
        }))
        .chain(revisions.into_iter().map(|(id, at, title, summary, applies, symptoms, cause, resolution, note, attempts)| {
            let text = kb_revision_text(&title, &summary, &applies, &symptoms, &cause, &resolution, note.as_deref());
            (at, 2, Item { kind: Kind::KbRevision, ticket: None, reply: None, kb: Some(id), text, attempts })
        }))
        .collect();
    all.sort_by(|a, b| a.0.total_cmp(&b.0).then(a.1.cmp(&b.1)));
    all.truncate(BATCH as usize);
    let items: Vec<Item> = all.into_iter().map(|(_, _, item)| item).collect();
    let numbers: Vec<String> = items.iter().filter_map(|i| i.ticket.clone()).collect();
    let ids: Vec<i64> = items.iter().filter_map(|i| i.reply).collect();
    let kb_ids: Vec<i64> = items.iter().filter_map(|i| i.kb).collect();
    sqlx::query("UPDATE ticket SET moderation_retry_at = now() + make_interval(secs => $2) WHERE number = ANY($1)")
        .bind(&numbers)
        .bind(f64::from(LEASE_SECS))
        .execute(&mut *tx)
        .await?;
    sqlx::query("UPDATE ticket_reply SET moderation_retry_at = now() + make_interval(secs => $2) WHERE id = ANY($1)")
        .bind(&ids)
        .bind(f64::from(LEASE_SECS))
        .execute(&mut *tx)
        .await?;
    sqlx::query("UPDATE kb_revision SET moderation_retry_at = now() + make_interval(secs => $2) WHERE id = ANY($1)")
        .bind(&kb_ids)
        .bind(f64::from(LEASE_SECS))
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    Ok(items)
}


/// Writes the verdict and moves the item in one transaction. The status update is guarded by `pending`, so a
/// second write is a no-op and writes no verdict.
async fn record_verdict(
    pool: &PgPool,
    item: &Item,
    verdict: &super::classifier::Verdict,
    latency_ms: i32,
) -> Result<Option<(&'static str, Vec<&'static str>)>, sqlx::Error> {
    let decision = decide(verdict);
    let mut codes: Vec<&'static str> = decision.reasons.iter().map(|r| r.code).collect();
    // A KB revision never publishes from a verdict: publish and hold both wait for a Moderator (AC-009-21).
    let status = match (item.kind, decision.outcome.status()) {
        (Kind::KbRevision, "rejected") => "rejected",
        (Kind::KbRevision, _) => {
            codes.push(KB_REVIEW);
            "held"
        }
        (_, status) => status,
    };
    // Tickets and replies carry the public flag, set in the same guarded update (AC-009-26). An internal note
    // never becomes public (AC-006-101).
    let public = match item.kind {
        Kind::KbRevision => String::new(),
        Kind::Reply => format!(
            ", is_public = ({} AND NOT internal)",
            status == "published" && super::policy::public_on_publish(verdict)
        ),
        _ => format!(", is_public = {}", status == "published" && super::policy::public_on_publish(verdict)),
    };
    let mut tx = pool.begin().await?;
    let moved = sqlx::query(&format!(
        "UPDATE {} SET {col} = $2, moderation_decided_at = now(){public} \
         WHERE {} AND {col} = 'pending'",
        item.table(),
        item.key(),
        col = item.status_col()
    ))
    .bind(item.key_value())
    .bind(status)
    .execute(&mut *tx)
    .await?
    .rows_affected();
    if moved == 0 {
        tx.rollback().await?;
        return Ok(None);
    }
    sqlx::query(
        "INSERT INTO moderation_verdict (item_kind, ticket_number, reply_id, kb_revision_id, content_sha256, backend, \
                                         model, rubric_version, scores, thresholds_version, outcome, reasons, latency_ms) \
         VALUES ($1, $2, $3, $13, $4, $5, $6, $7, $8, $9, $10, $11, $12)",
    )
    .bind(item.kind.as_str())
    .bind(&item.ticket)
    .bind(item.reply)
    .bind(sha256_hex(&item.text))
    .bind(&verdict.backend)
    .bind(&verdict.model)
    .bind(&verdict.rubric_version)
    .bind(sqlx::types::Json(&verdict.scores))
    .bind(THRESHOLDS_VERSION)
    .bind(decision.outcome.as_str())
    .bind(sqlx::types::Json(&codes))
    .bind(latency_ms)
    .bind(item.kb)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(Some((status, codes)))
}

/// Holds the item for a Moderator with no verdict (AC-009-4, AC-009-7). Guarded by `pending`.
async fn hold(pool: &PgPool, item: &Item, attempts: i16) -> Result<(), sqlx::Error> {
    sqlx::query(&format!(
        "UPDATE {} SET {col} = 'held', moderation_attempts = $2, moderation_decided_at = now() \
         WHERE {} AND {col} = 'pending'",
        item.table(),
        item.key(),
        col = item.status_col()
    ))
    .bind(item.key_value())
    .bind(attempts)
    .execute(pool)
    .await?;
    Ok(())
}

/// Counts a failure: back off, or hold after the 5th (AC-009-7).
async fn fail(pool: &PgPool, item: &Item) -> Result<&'static str, sqlx::Error> {
    let attempts = item.attempts.saturating_add(1);
    if attempts >= MAX_ATTEMPTS {
        hold(pool, item, attempts).await?;
        return Ok("held");
    }
    let backoff = BACKOFF_SECS[(attempts as usize - 1).min(BACKOFF_SECS.len() - 1)];
    sqlx::query(&format!(
        "UPDATE {} SET moderation_attempts = $2, moderation_retry_at = now() + make_interval(secs => $3) \
         WHERE {} AND {col} = 'pending'",
        item.table(),
        item.key(),
        col = item.status_col()
    ))
    .bind(item.key_value())
    .bind(attempts)
    .bind(f64::from(backoff))
    .execute(pool)
    .await?;
    Ok("pending")
}

/// The moderation backend's budgets (AC-009-66), from the compiled-in `config/llm.json`. Only paid backends
/// reserve, and `jev` is the only one; startup has already checked this entry (AC-010-4).
fn moderation_budget() -> Result<ModerationBudget, String> {
    ModerationBudget::load(CONFIG_JSON, "jev")
}

/// Checks the budgets and inserts the `reserved` row in one transaction under the global lock. `None` means a
/// budget would be passed, so no call may be made.
async fn reserve_budget(pool: &PgPool, reserve: i64) -> Result<Option<i64>, sqlx::Error> {
    let budget = moderation_budget().map_err(|e| sqlx::Error::Protocol(e))?;
    let mut tx = pool.begin().await?;
    if ledger::moderation_budget(&mut tx, reserve, &budget).await? {
        tx.rollback().await?;
        return Ok(None);
    }
    let id = ledger::reserve(&mut tx, "moderation", None, &budget.backend, &budget.model, None, reserve).await?;
    tx.commit().await?;
    Ok(Some(id))
}

async fn settle(pool: &PgPool, row: i64, usage: Option<(u32, u32, i64)>) -> Result<Option<i64>, sqlx::Error> {
    let mut conn = pool.acquire().await?;
    ledger::settle(&mut conn, row, usage).await
}

/// One worker run: claims up to 10 due items and classifies each. Returns how many it claimed. With no
/// classifier, every claimed item is held for review (AC-009-4).
pub async fn run_once(pool: &PgPool, classifier: Option<&dyn Classifier>, timeout: Duration) -> usize {
    // A crashed run can leave moderation reservations open; settle them so they can't hold budget (AC-009-66).
    if classifier.is_some() {
        if let Err(e) = ledger::settle_stale_moderation(pool).await {
            tracing::error!(error = %e, "moderation ledger sweep failed");
        }
    }
    let items = match claim(pool).await {
        Ok(items) => items,
        Err(e) => {
            tracing::error!(error = %e, "moderation claim failed");
            return 0;
        }
    };
    for item in &items {
        let kind = item.kind.as_str();
        let id = item.id();
        let Some(classifier) = classifier else {
            match hold(pool, item, item.attempts).await {
                Ok(()) if item.kind == Kind::KbRevision => {
                    tracing::info!(kind, id, outcome = "hold", reasons = "classifier_unavailable,kb_review", "moderation held")
                }
                Ok(()) => tracing::info!(kind, id, outcome = "hold", reasons = "classifier_unavailable", "moderation held"),
                Err(e) => tracing::error!(kind, id, error = %e, "moderation write failed"),
            }
            continue;
        };
        let input = ClassifyInput { kind: item.kind, id: id.clone(), text: item.text.clone() };
        // Budget first (AC-009-66): a paid backend reserves under the global lock, or no call is made.
        let reserved = classifier.reservation(&input);
        let mut usage_id = None;
        if let Some(reserve) = reserved {
            match reserve_budget(pool, reserve).await {
                Ok(Some(row)) => usage_id = Some(row),
                Ok(None) => {
                    match fail(pool, item).await {
                        Ok(status) => tracing::warn!(
                            kind,
                            id,
                            error = ClassifyError::OverBudget.as_str(),
                            cause = "over_budget",
                            outcome = status,
                            attempts = item.attempts + 1,
                            reserved_micros = reserve,
                            "moderation classify failed"
                        ),
                        Err(e) => tracing::error!(kind, id, error = %e, "moderation write failed"),
                    }
                    continue;
                }
                Err(e) => {
                    tracing::error!(kind, id, error = %e, "moderation budget check failed");
                    continue;
                }
            }
        }
        let started = Instant::now();
        let result = match tokio::time::timeout(timeout, classifier.classify(&input)).await {
            Ok(r) => r,
            Err(_) => Err(ClassifyError::Timeout),
        };
        let latency_ms = i32::try_from(started.elapsed().as_millis()).unwrap_or(i32::MAX);
        // Settle once: from the verdict's usage, or at the reserved amount on any error (AC-009-66).
        let mut cost_micros = None;
        if let Some(row) = usage_id {
            let usage = result.as_ref().ok().and_then(|v| v.usage).map(|u| (u.tokens_in, 0, u.cost_micros));
            match settle(pool, row, usage).await {
                Ok(cost) => cost_micros = cost,
                Err(e) => tracing::error!(kind, id, error = %e, "moderation ledger settle failed"),
            }
        }
        match result {
            Ok(verdict) => match record_verdict(pool, item, &verdict, latency_ms).await {
                Ok(Some((status, codes))) => tracing::info!(
                    kind,
                    id,
                    outcome = status,
                    reasons = ?codes,
                    latency_ms,
                    reserved_micros = reserved,
                    cost_micros,
                    "moderation verdict"
                ),
                Ok(None) => tracing::info!(kind, id, "moderation item already moved"),
                Err(e) => tracing::error!(kind, id, error = %e, "moderation write failed"),
            },
            Err(err) => match fail(pool, item).await {
                Ok(status) => tracing::warn!(
                    kind,
                    id,
                    error = err.as_str(),
                    outcome = status,
                    attempts = item.attempts + 1,
                    latency_ms,
                    reserved_micros = reserved,
                    cost_micros,
                    "moderation classify failed"
                ),
                Err(e) => tracing::error!(kind, id, error = %e, "moderation write failed"),
            },
        }
    }
    items.len()
}

/// Spawns the worker (AC-009-6). It runs again at once after a full batch, otherwise on a wake or every 5 seconds.
pub fn spawn_worker(pool: PgPool, classifier: Option<Arc<dyn Classifier>>) -> tokio::task::JoinHandle<()> {
    tokio::spawn(async move {
        loop {
            let n = run_once(&pool, classifier.as_deref(), CLASSIFY_TIMEOUT).await;
            if n < BATCH as usize {
                let _ = tokio::time::timeout(POLL, WAKE.notified()).await;
            }
        }
    })
}
