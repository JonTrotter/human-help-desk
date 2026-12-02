//! Moderation (SPEC-009, CHG-019): the Spicy box. Every new ticket and reply starts `pending`; the worker
//! classifies it through one `Classifier` and the policy publishes, holds or rejects it; a Moderator reviews the
//! held ones at `/moderation`.

use std::sync::Arc;

use axum::{
    body::{to_bytes, Body},
    extract::{rejection::QueryRejection, Path, Query, State},
    http::{header, HeaderMap, HeaderValue, StatusCode},
    response::{IntoResponse, Response},
    routing::{get, post},
    Json, Router,
};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sqlx::postgres::PgPool;

use crate::{auth::Auth, tickets::is_ticket_number};

pub mod classifier;
pub mod policy;
pub mod worker;

pub use classifier::{classifier_from_env, Kind, Scores, Verdict};
pub use policy::{decide, Reason};
pub use worker::{sha256_hex, spawn_worker, ticket_text, wake};

/// Spicy box page size (AC-009-11).
pub const PAGE_SIZE: i64 = 20;
/// Decision bodies over this many bytes get `413` (AC-009-12).
pub const DECISION_MAX_BYTES: usize = 4 * 1024;
/// A note's longest length, in Unicode scalar values (AC-009-12).
pub const NOTE_MAX_CHARS: usize = 280;

pub const OWN_CONTENT: &str = "You can't review your own content.";
pub const ALREADY_REVIEWED: &str = "This item was already reviewed.";

#[derive(Serialize)]
struct ApiError {
    error: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    field: Option<&'static str>,
}

/// Moderation responses are per-Moderator: never cached, and keyed on the session cookie.
fn no_store(mut res: Response) -> Response {
    res.headers_mut().insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    res.headers_mut().insert(header::VARY, HeaderValue::from_static("Cookie"));
    res
}

fn error(status: StatusCode, error: &'static str) -> Response {
    no_store((status, Json(ApiError { error, field: None })).into_response())
}

fn field_error(field: &'static str, error: &'static str) -> Response {
    no_store((StatusCode::BAD_REQUEST, Json(ApiError { error, field: Some(field) })).into_response())
}

fn not_found() -> Response {
    error(StatusCode::NOT_FOUND, "We couldn't find that item. It may have been removed.")
}

fn unavailable(e: sqlx::Error) -> Response {
    tracing::error!(error = %e, "moderation query failed");
    error(StatusCode::INTERNAL_SERVER_ERROR, "Moderation isn't available right now. Try again in a minute.")
}

/// `page`: a positive integer, at most once. Other parameters are ignored (AC-009-11).
pub fn parse_page(pairs: &[(String, String)]) -> Result<u32, ()> {
    let mut page = None;
    for (k, v) in pairs {
        if k == "page" && page.replace(v.as_str()).is_some() {
            return Err(());
        }
    }
    match page {
        None => Ok(1),
        Some(p) if !p.is_empty() && p.bytes().all(|b| b.is_ascii_digit()) => p.parse::<u32>().ok().filter(|n| *n >= 1).ok_or(()),
        Some(_) => Err(()),
    }
}

#[derive(sqlx::FromRow)]
struct HeldRow {
    kind: String,
    id: String,
    ticket_number: String,
    author_name: String,
    created_at: String,
    ticket_type: Option<String>,
    summary: String,
    description: Option<String>,
    affected_name: Option<String>,
    affected_role: Option<String>,
    affected_tenure_years: Option<i16>,
    body: Option<String>,
    backend: Option<String>,
    scores: Option<sqlx::types::Json<Scores>>,
    classified_at: Option<String>,
}

#[derive(Serialize)]
struct CategoryScore {
    name: String,
    score: f64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct VerdictDto {
    backend: String,
    spiciness: Option<f64>,
    confidence: Option<f64>,
    categories: Vec<CategoryScore>,
    classified_at: String,
}

#[derive(Serialize)]
#[serde(untagged, rename_all = "camelCase")]
enum Content {
    #[serde(rename_all = "camelCase")]
    Ticket { #[serde(rename = "type")] ticket_type: String, summary: String, description: String, affected_human: String },
    #[serde(rename_all = "camelCase")]
    Reply { body: String, ticket_summary: String },
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct QueueItem {
    kind: String,
    id: String,
    ticket_number: String,
    author_name: String,
    created_at: String,
    content: Content,
    verdict: Option<VerdictDto>,
    reasons: Vec<Reason>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct QueuePage {
    items: Vec<QueueItem>,
    total: i64,
    page: u32,
    page_size: i64,
}

const ISO: &str = "'YYYY-MM-DD\"T\"HH24:MI:SS\"Z\"'";

/// Held tickets and replies, oldest first, with each one's latest verdict. Every value is bound.
async fn fetch_queue(pool: &PgPool, page: u32) -> Result<QueuePage, sqlx::Error> {
    let total: i64 = sqlx::query_scalar(
        "SELECT (SELECT count(*) FROM ticket WHERE moderation_status = 'held') \
              + (SELECT count(*) FROM ticket_reply WHERE moderation_status = 'held')",
    )
    .fetch_one(pool)
    .await?;
    let rows = sqlx::query_as::<_, HeldRow>(&format!(
        "WITH held AS ( \
           SELECT 'ticket' AS kind, 0 AS kind_order, t.number AS id, t.number AS ticket_number, NULL::bigint AS reply_id, \
                  t.author_name, t.created_at, t.type AS ticket_type, t.summary, t.description, t.affected_name, \
                  t.affected_role, t.affected_tenure_years, NULL::text AS body \
           FROM ticket t WHERE t.moderation_status = 'held' \
           UNION ALL \
           SELECT 'reply', 1, r.id::text, r.ticket_number, r.id, r.author_name, r.created_at, NULL, t.summary, NULL, \
                  NULL, NULL, NULL::smallint, r.body \
           FROM ticket_reply r JOIN ticket t ON t.number = r.ticket_number WHERE r.moderation_status = 'held' \
         ) \
         SELECT h.kind, h.id, h.ticket_number, h.author_name, \
                to_char(h.created_at AT TIME ZONE 'UTC', {ISO}) AS created_at, h.ticket_type, h.summary, \
                h.description, h.affected_name, h.affected_role, h.affected_tenure_years, h.body, \
                v.backend, v.scores, to_char(v.created_at AT TIME ZONE 'UTC', {ISO}) AS classified_at \
         FROM held h \
         LEFT JOIN LATERAL ( \
           SELECT backend, scores, created_at FROM moderation_verdict mv \
           WHERE (h.kind = 'ticket' AND mv.ticket_number = h.ticket_number) \
              OR (h.kind = 'reply' AND mv.reply_id = h.reply_id) \
           ORDER BY mv.created_at DESC, mv.id DESC LIMIT 1 \
         ) v ON true \
         ORDER BY h.created_at, h.kind_order, h.ticket_number, h.reply_id \
         LIMIT $1 OFFSET $2"
    ))
    .bind(PAGE_SIZE)
    .bind(i64::from(page - 1) * PAGE_SIZE)
    .fetch_all(pool)
    .await?;
    let items = rows.into_iter().map(queue_item).collect();
    Ok(QueuePage { items, total, page, page_size: PAGE_SIZE })
}

fn queue_item(r: HeldRow) -> QueueItem {
    let content = if r.kind == "ticket" {
        let years = r.affected_tenure_years.unwrap_or(0);
        Content::Ticket {
            ticket_type: r.ticket_type.unwrap_or_default(),
            summary: r.summary,
            description: r.description.unwrap_or_default(),
            affected_human: format!(
                "{} ({}, {years} {})",
                r.affected_name.unwrap_or_default(),
                r.affected_role.unwrap_or_default(),
                if years == 1 { "yr" } else { "yrs" }
            ),
        }
    } else {
        Content::Reply { body: r.body.unwrap_or_default(), ticket_summary: r.summary }
    };
    let (verdict, reasons) = match (r.backend, r.scores) {
        (Some(backend), Some(sqlx::types::Json(scores))) => {
            let reasons = decide(&Verdict {
                backend: backend.clone(),
                model: String::new(),
                rubric_version: String::new(),
                scores: scores.clone(),
            })
            .reasons;
            let mut categories: Vec<CategoryScore> = scores
                .categories
                .iter()
                .filter(|(_, s)| **s >= policy::HOLD_CATEGORY)
                .map(|(name, score)| CategoryScore { name: name.clone(), score: *score })
                .collect();
            categories.sort_by(|a, b| b.score.total_cmp(&a.score));
            let dto = VerdictDto {
                backend,
                spiciness: scores.spiciness,
                confidence: scores.confidence,
                categories,
                classified_at: r.classified_at.unwrap_or_default(),
            };
            (Some(dto), reasons)
        }
        _ => (None, vec![Reason { code: "classifier_unavailable", category: None, score: None, threshold: None }]),
    };
    QueueItem {
        kind: r.kind,
        id: r.id,
        ticket_number: r.ticket_number,
        author_name: r.author_name,
        created_at: r.created_at,
        content,
        verdict,
        reasons,
    }
}

/// `GET /api/moderation/queue` (AC-009-11). Session, role, then `page`.
async fn queue(
    State(auth): State<Arc<Auth>>,
    headers: HeaderMap,
    query: Result<Query<Vec<(String, String)>>, QueryRejection>,
) -> Response {
    let Some(user) = auth.user_from_headers(&headers).await else {
        return error(StatusCode::UNAUTHORIZED, "You're not signed in. Sign in to review held content.");
    };
    if !user.can_moderate() {
        return error(StatusCode::FORBIDDEN, "Moderation needs the Moderator role.");
    }
    let Ok(page) = query.map_err(|_| ()).and_then(|Query(pairs)| parse_page(&pairs)) else {
        return error(StatusCode::BAD_REQUEST, "Enter a page number of 1 or more.");
    };
    let Ok(pool) = auth.pool() else {
        return error(StatusCode::INTERNAL_SERVER_ERROR, "Moderation isn't available right now.");
    };
    match fetch_queue(pool, page).await {
        Ok(page) => no_store(Json(page).into_response()),
        Err(e) => unavailable(e),
    }
}

/// The decision body: exactly `decision` and an optional `note`, both strings (AC-009-12 step 7).
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct DecisionBody {
    pub decision: String,
    pub note: Option<String>,
}

/// Parses a JSON object with only `decision` and `note`. Serde accepts arrays for structs, so the object check
/// comes first.
pub fn parse_decision_body(bytes: &[u8]) -> Option<DecisionBody> {
    match serde_json::from_slice::<Value>(bytes).ok()? {
        v @ Value::Object(_) => serde_json::from_value(v).ok(),
        _ => None,
    }
}

/// `approve` or `reject`, and the trimmed note (empty becomes `None`), or the field that's wrong (step 8).
pub fn validate_decision(body: &DecisionBody) -> Result<(&'static str, Option<String>), (&'static str, &'static str)> {
    let decision = match body.decision.as_str() {
        "approve" => "approve",
        "reject" => "reject",
        _ => return Err(("decision", "Choose a decision: approve or reject.")),
    };
    let note = body.note.as_deref().map(str::trim).unwrap_or("");
    if note.chars().count() > NOTE_MAX_CHARS {
        return Err(("note", "Keep notes to 280 characters or fewer."));
    }
    Ok((decision, (!note.is_empty()).then(|| note.to_owned())))
}

/// A path id that's well formed for its kind: a ticket number, or an all-digit positive `i64` reply id.
fn parse_item(kind: &str, id: &str) -> Option<(Kind, Option<String>, Option<i64>)> {
    match Kind::parse(kind)? {
        Kind::Ticket => is_ticket_number(id).then(|| (Kind::Ticket, Some(id.to_owned()), None)),
        Kind::Reply => {
            let ok = !id.is_empty() && id.bytes().all(|b| b.is_ascii_digit());
            let n = ok.then(|| id.parse::<i64>().ok()).flatten().filter(|n| *n > 0)?;
            Some((Kind::Reply, None, Some(n)))
        }
    }
}

/// An item's author, status and exact classified text.
async fn load_item(
    pool: &PgPool,
    kind: Kind,
    ticket: Option<&str>,
    reply: Option<i64>,
) -> Result<Option<(String, String, String)>, sqlx::Error> {
    match kind {
        Kind::Ticket => {
            let row: Option<(String, String, String, String, String, String)> = sqlx::query_as(
                "SELECT author_subject, moderation_status, summary, description, affected_name, affected_role \
                 FROM ticket WHERE number = $1",
            )
            .bind(ticket)
            .fetch_optional(pool)
            .await?;
            Ok(row.map(|(a, s, summary, d, n, r)| (a, s, ticket_text(&summary, &d, &n, &r))))
        }
        Kind::Reply => {
            sqlx::query_as("SELECT author_subject, moderation_status, body FROM ticket_reply WHERE id = $1")
                .bind(reply)
                .fetch_optional(pool)
                .await
        }
    }
}

#[derive(Serialize)]
struct DecisionResult {
    kind: &'static str,
    id: String,
    moderation: &'static str,
}

/// `POST /api/moderation/items/{kind}/{id}/decision` (AC-009-12, AC-009-13). The first failure wins.
async fn decide_item(
    State(auth): State<Arc<Auth>>,
    headers: HeaderMap,
    Path((kind, id)): Path<(String, String)>,
    body: Body,
) -> Response {
    if !auth.is_same_origin(&headers) {
        return error(StatusCode::FORBIDDEN, "Send decisions from Human Help Desk itself.");
    }
    let Some(user) = auth.user_from_headers(&headers).await else {
        return error(StatusCode::UNAUTHORIZED, "You're not signed in. Sign in and try again.");
    };
    if !user.can_moderate() {
        return error(StatusCode::FORBIDDEN, "Moderation needs the Moderator role.");
    }
    let Some((kind, ticket, reply)) = parse_item(&kind, &id) else {
        return not_found();
    };
    let Ok(pool) = auth.pool() else {
        return error(StatusCode::INTERNAL_SERVER_ERROR, "Moderation isn't available right now.");
    };
    let (author, _status, text) = match load_item(pool, kind, ticket.as_deref(), reply).await {
        Ok(Some(item)) => item,
        Ok(None) => return not_found(),
        Err(e) => return unavailable(e),
    };
    if author == user.subject {
        return error(StatusCode::FORBIDDEN, OWN_CONTENT);
    }
    let Ok(bytes) = to_bytes(body, DECISION_MAX_BYTES).await else {
        return error(StatusCode::PAYLOAD_TOO_LARGE, "The decision is too large. Shorten the note and try again.");
    };
    let Some(parsed) = parse_decision_body(&bytes) else {
        return error(StatusCode::BAD_REQUEST, "Send the decision as a JSON object with only decision and note.");
    };
    let (decision, note) = match validate_decision(&parsed) {
        Ok(v) => v,
        Err((field, message)) => return field_error(field, message),
    };
    let status = if decision == "approve" { "published" } else { "rejected" };
    match write_decision(pool, kind, ticket.as_deref(), reply, &text, &user, decision, note.as_deref(), status).await {
        Ok(true) => {
            tracing::info!(kind = kind.as_str(), id, decision, "moderation decision");
            no_store(Json(DecisionResult { kind: kind.as_str(), id, moderation: status }).into_response())
        }
        Ok(false) => error(StatusCode::CONFLICT, ALREADY_REVIEWED),
        Err(e) => unavailable(e),
    }
}

/// The guarded update and the decision row, in one transaction (AC-009-13). `false` when the item wasn't held.
#[allow(clippy::too_many_arguments)]
async fn write_decision(
    pool: &PgPool,
    kind: Kind,
    ticket: Option<&str>,
    reply: Option<i64>,
    text: &str,
    user: &crate::auth::CurrentUser,
    decision: &str,
    note: Option<&str>,
    status: &str,
) -> Result<bool, sqlx::Error> {
    let mut tx = pool.begin().await?;
    let moved = match kind {
        Kind::Ticket => sqlx::query(
            "UPDATE ticket SET moderation_status = $2, moderation_decided_at = now() \
             WHERE number = $1 AND moderation_status = 'held'",
        )
        .bind(ticket)
        .bind(status),
        Kind::Reply => sqlx::query(
            "UPDATE ticket_reply SET moderation_status = $2, moderation_decided_at = now() \
             WHERE id = $1 AND moderation_status = 'held'",
        )
        .bind(reply)
        .bind(status),
    }
    .execute(&mut *tx)
    .await?
    .rows_affected();
    if moved == 0 {
        tx.rollback().await?;
        return Ok(false);
    }
    sqlx::query(
        "INSERT INTO moderation_decision (item_kind, ticket_number, reply_id, content_sha256, verdict_id, \
                                          moderator_subject, moderator_name, decision, note) \
         VALUES ($1, $2, $3, $4, \
                 (SELECT id FROM moderation_verdict \
                  WHERE ($1 = 'ticket' AND ticket_number = $2) OR ($1 = 'reply' AND reply_id = $3) \
                  ORDER BY created_at DESC, id DESC LIMIT 1), \
                 $5, $6, $7, $8)",
    )
    .bind(kind.as_str())
    .bind(ticket)
    .bind(reply)
    .bind(sha256_hex(text))
    .bind(&user.subject)
    .bind(&user.name)
    .bind(decision)
    .bind(note)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(true)
}

pub fn router(auth: Arc<Auth>) -> Router {
    Router::new()
        .route("/api/moderation/queue", get(queue))
        .route("/api/moderation/items/{kind}/{id}/decision", post(decide_item))
        .with_state(auth)
}

#[cfg(test)]
mod tests;
