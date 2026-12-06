//! Moderation (SPEC-009, CHG-019): the Spicy box. Every new ticket and reply starts `pending`; the worker
//! classifies it through one `Classifier` and the policy publishes, holds or rejects it; a Moderator reviews the
//! held ones at `/moderation`.

#![allow(clippy::type_complexity)]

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

pub mod appeals;
pub mod classifier;
pub mod edits;
pub mod jev;
pub mod policy;
pub mod retention;
pub mod worker;

pub use classifier::{classifier_from_env, Kind, Scores, Verdict};
#[allow(unused_imports)] // the public face of the backend; main.rs reaches it through classifier_from_env
pub use jev::{ApiKey, JevClassifier, ModerationConfig, MODERATION_CONFIG_JSON};
pub use policy::{decide, Reason};
pub use worker::{kb_revision_text, sha256_hex, spawn_worker, ticket_text, wake, KB_REVIEW};

/// Spicy box page size (AC-009-11).
pub const PAGE_SIZE: i64 = 20;
/// Decision bodies over this many bytes get `413` (AC-009-12).
pub const DECISION_MAX_BYTES: usize = 4 * 1024;
/// A note's longest length, in Unicode scalar values (AC-009-12).
pub const NOTE_MAX_CHARS: usize = 280;

pub const OWN_CONTENT: &str = "You can't review your own content.";
pub const ALREADY_REVIEWED: &str = "This item was already reviewed.";
/// The `409` for a `make_public` or `take_down` on an item in the wrong state (AC-009-28).
/// `make_public` on an internal note (AC-006-101, AC-009-28).
pub const NOTE_NOT_PUBLIC: &str = "Internal notes can't be made public.";
pub const CHANGED: &str = "This item changed since the page loaded. Reload the page and try again.";
pub const STALE_KB: &str =
    "A newer version of this article was published after this change was submitted. Reject it, and its author can submit again.";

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
pub(crate) struct HeldRow {
    kind: String,
    id: String,
    ticket_number: Option<String>,
    item_id: Option<i64>,
    /// Whether a held reply is an internal note (AC-009-11). `false` for tickets and KB revisions.
    internal: bool,
    author_subject: String,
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
    /// The highest `sexual/minors` score on any verdict, for `editable` (AC-009-71). Absent from the Appeals list.
    #[sqlx(default)]
    minors: Option<f64>,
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
    #[serde(rename_all = "camelCase")]
    KbRevision(Box<KbContent>),
}

#[derive(Serialize, Clone)]
pub struct CategoryRef {
    pub slug: String,
    pub name: String,
}

/// A held KB revision's content (AC-009-22).
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct KbContent {
    title: String,
    category: CategoryRef,
    summary: String,
    applies_to: String,
    symptoms: String,
    cause: String,
    resolution: String,
    note: Option<String>,
    is_new_article: bool,
    changed: Vec<&'static str>,
    stale: bool,
}

/// What the Spicy box needs about a held revision, beyond the queue row.
struct KbExtra {
    article_number: String,
    revision: i32,
    content: KbContent,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct QueueItem {
    kind: String,
    id: String,
    ticket_number: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    article_number: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    revision: Option<i32>,
    /// A held internal note (AC-009-11, AC-009-15).
    internal: bool,
    is_own: bool,
    /// Whether the Moderator can edit it, by `edits::editability` (AC-009-11, AC-009-81).
    editable: bool,
    author_name: Option<String>,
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
async fn fetch_queue(pool: &PgPool, page: u32, subject: &str) -> Result<QueuePage, sqlx::Error> {
    let total: i64 = sqlx::query_scalar(
        "SELECT (SELECT count(*) FROM ticket WHERE moderation_status = 'held') \
              + (SELECT count(*) FROM ticket_reply WHERE moderation_status = 'held') \
              + (SELECT count(*) FROM kb_revision WHERE status = 'held')",
    )
    .fetch_one(pool)
    .await?;
    let rows = sqlx::query_as::<_, HeldRow>(&format!(
        "WITH held AS ( \
           SELECT 'ticket' AS kind, 0 AS kind_order, t.number AS id, t.number AS ticket_number, NULL::bigint AS reply_id, \
                  t.author_subject, t.author_name, t.created_at, t.type AS ticket_type, t.summary, t.description, t.affected_name, \
                  t.affected_role, t.affected_tenure_years, NULL::text AS body, false AS internal \
           FROM ticket t WHERE t.moderation_status = 'held' \
           UNION ALL \
           SELECT 'reply', 1, r.id::text, r.ticket_number, r.id, r.author_subject, r.author_name, r.created_at, NULL, \
                  t.summary, NULL, NULL, NULL, NULL::smallint, r.body, r.internal \
           FROM ticket_reply r JOIN ticket t ON t.number = r.ticket_number WHERE r.moderation_status = 'held' \
           UNION ALL \
           SELECT 'kb_revision', 2, k.id::text, NULL, k.id, k.author_subject, k.author_name, k.submitted_at, NULL, \
                  k.title, NULL, NULL, NULL, NULL::smallint, NULL, false \
           FROM kb_revision k WHERE k.status = 'held' \
         ) \
         SELECT h.kind, h.id, h.ticket_number, h.reply_id AS item_id, h.internal, h.author_subject, h.author_name, \
                to_char(h.created_at AT TIME ZONE 'UTC', {ISO}) AS created_at, h.ticket_type, h.summary, \
                h.description, h.affected_name, h.affected_role, h.affected_tenure_years, h.body, \
                v.backend, v.scores, to_char(v.created_at AT TIME ZONE 'UTC', {ISO}) AS classified_at, \
                (SELECT max((mv.scores -> 'categories' ->> 'sexual/minors')::float8) FROM moderation_verdict mv \
                 WHERE (h.kind = 'ticket' AND mv.ticket_number = h.ticket_number) \
                    OR (h.kind = 'reply' AND mv.reply_id = h.reply_id)) AS minors \
         FROM held h \
         LEFT JOIN LATERAL ( \
           SELECT backend, scores, created_at FROM moderation_verdict mv \
           WHERE (h.kind = 'ticket' AND mv.ticket_number = h.ticket_number) \
              OR (h.kind = 'reply' AND mv.reply_id = h.reply_id) \
              OR (h.kind = 'kb_revision' AND mv.kb_revision_id = h.reply_id) \
           ORDER BY mv.created_at DESC, mv.id DESC LIMIT 1 \
         ) v ON true \
         ORDER BY h.created_at, h.kind_order, h.ticket_number, h.reply_id \
         LIMIT $1 OFFSET $2"
    ))
    .bind(PAGE_SIZE)
    .bind(i64::from(page - 1) * PAGE_SIZE)
    .fetch_all(pool)
    .await?;
    let mut items = Vec::with_capacity(rows.len());
    for row in rows {
        let extra = match (row.kind.as_str(), row.item_id) {
            ("kb_revision", Some(id)) => kb_extra(pool, id).await?,
            _ => None,
        };
        items.push(queue_item(row, extra, subject));
    }
    Ok(QueuePage { items, total, page, page_size: PAGE_SIZE })
}

/// The form-order labels of the fields that differ from the base (AC-009-22).
pub const FIELD_LABELS: [&str; 8] = ["title", "category", "summary", "appliesTo", "symptoms", "cause", "resolution", "note"];

/// A held revision's article number, revision number and content, with `changed` and `stale`.
async fn kb_extra(pool: &PgPool, id: i64) -> Result<Option<KbExtra>, sqlx::Error> {
    let row: Option<(i32, i32, Option<i64>, Option<i64>, String, String, String, String, String, String, String, String, Option<String>)> =
        sqlx::query_as(
            "SELECT r.article_id, r.revision, r.base_revision_id, a.live_revision_id, r.title, r.category, c.name, \
                    r.summary, r.applies_to, r.symptoms, r.cause, r.resolution, r.note \
             FROM kb_revision r JOIN kb_article a ON a.id = r.article_id JOIN kb_category c ON c.slug = r.category \
             WHERE r.id = $1",
        )
        .bind(id)
        .fetch_optional(pool)
        .await?;
    let Some((article_id, revision, base, live, title, slug, name, summary, applies_to, symptoms, cause, resolution, note)) = row
    else {
        return Ok(None);
    };
    let base_fields: Option<(String, Option<String>, String, String, String, String, String, Option<String>)> = match base {
        Some(b) => sqlx::query_as(
            "SELECT title, category, summary, applies_to, symptoms, cause, resolution, note FROM kb_revision WHERE id = $1",
        )
        .bind(b)
        .fetch_optional(pool)
        .await?,
        None => None,
    };
    let mine = [
        Some(title.clone()),
        Some(slug.clone()),
        Some(summary.clone()),
        Some(applies_to.clone()),
        Some(symptoms.clone()),
        Some(cause.clone()),
        Some(resolution.clone()),
        note.clone(),
    ];
    let changed = match base_fields {
        Some((t, c, s, a, sy, ca, re, n)) => {
            let theirs = [Some(t), c, Some(s), Some(a), Some(sy), Some(ca), Some(re), n];
            FIELD_LABELS.iter().zip(mine.iter().zip(theirs.iter())).filter(|(_, (m, t))| m != t).map(|(l, _)| *l).collect()
        }
        None => FIELD_LABELS.to_vec(),
    };
    Ok(Some(KbExtra {
        article_number: format!("KB{article_id:07}"),
        revision,
        content: KbContent {
            title,
            category: CategoryRef { slug, name },
            summary,
            applies_to,
            symptoms,
            cause,
            resolution,
            note,
            is_new_article: base.is_none(),
            changed,
            stale: base != live,
        },
    }))
}

fn queue_item(r: HeldRow, extra: Option<KbExtra>, subject: &str) -> QueueItem {
    let is_kb = r.kind == "kb_revision";
    let (article_number, revision) = match &extra {
        Some(e) => (Some(e.article_number.clone()), Some(e.revision)),
        None => (None, None),
    };
    let content = if let Some(e) = extra {
        Content::KbRevision(Box::new(e.content))
    } else if r.kind == "ticket" {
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
                usage: None,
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
    let mut reasons = reasons;
    if is_kb {
        reasons.push(Reason { code: KB_REVIEW, category: None, score: None, threshold: None });
    }
    let kind = Kind::parse(&r.kind).unwrap_or(Kind::KbRevision);
    let editable =
        edits::editability(kind, "held", r.author_subject == subject, r.minors) == edits::Editability::Editable;
    QueueItem {
        editable,
        // Marks what `decide_item` refuses, so it uses the same plain equality (issue #91).
        is_own: r.author_subject == subject,
        internal: r.internal,
        kind: r.kind,
        id: r.id,
        ticket_number: r.ticket_number,
        article_number,
        revision,
        author_name: (r.author_subject != crate::account::DELETED_SUBJECT).then_some(r.author_name),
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
    match fetch_queue(pool, page, &user.subject).await {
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

/// The decision and the trimmed note (empty becomes `None`), or the field that's wrong (step 8). Tickets and
/// replies also take `make_public` and `take_down` (AC-009-28); KB revisions only `approve` and `reject`.
pub fn validate_decision(
    body: &DecisionBody,
    kind: Kind,
) -> Result<(&'static str, Option<String>), (&'static str, &'static str)> {
    let decision = match (body.decision.as_str(), kind) {
        ("approve", _) => "approve",
        ("reject", _) => "reject",
        ("make_public", Kind::Ticket | Kind::Reply) => "make_public",
        ("take_down", Kind::Ticket | Kind::Reply) => "take_down",
        (_, Kind::KbRevision) => return Err(("decision", "Choose a decision: approve or reject.")),
        _ => return Err(("decision", "Choose a decision: approve, reject, make_public or take_down.")),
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
        k @ (Kind::Reply | Kind::KbRevision) => {
            let ok = !id.is_empty() && id.bytes().all(|b| b.is_ascii_digit());
            let n = ok.then(|| id.parse::<i64>().ok()).flatten().filter(|n| *n > 0)?;
            Some((k, None, Some(n)))
        }
    }
}

/// An item's author, status, exact classified text, and whether it's an internal note (always false for a ticket
/// or a KB revision, AC-006-101).
async fn load_item(
    pool: &PgPool,
    kind: Kind,
    ticket: Option<&str>,
    reply: Option<i64>,
) -> Result<Option<(String, String, String, bool)>, sqlx::Error> {
    match kind {
        Kind::Ticket => {
            let row: Option<(String, String, String, String, String, String)> = sqlx::query_as(
                "SELECT author_subject, moderation_status, summary, description, affected_name, affected_role \
                 FROM ticket WHERE number = $1",
            )
            .bind(ticket)
            .fetch_optional(pool)
            .await?;
            Ok(row.map(|(a, s, summary, d, n, r)| (a, s, ticket_text(&summary, &d, &n, &r), false)))
        }
        Kind::Reply => {
            sqlx::query_as("SELECT author_subject, moderation_status, body, internal FROM ticket_reply WHERE id = $1")
                .bind(reply)
                .fetch_optional(pool)
                .await
        }
        Kind::KbRevision => {
            let row: Option<(String, String, String, String, String, String, String, String, Option<String>)> = sqlx::query_as(
                "SELECT author_subject, status, title, summary, applies_to, symptoms, cause, resolution, note \
                 FROM kb_revision WHERE id = $1 AND status <> 'draft'",
            )
            .bind(reply)
            .fetch_optional(pool)
            .await?;
            Ok(row.map(|(a, s, t, su, ap, sy, c, r, n)| (a, s, kb_revision_text(&t, &su, &ap, &sy, &c, &r, n.as_deref()), false)))
        }
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct DecisionResult {
    kind: &'static str,
    id: String,
    moderation: &'static str,
    /// Whether the item is public after the decision (AC-009-12). Always `false` for a KB revision.
    is_public: bool,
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
    let (author, _status, text, internal) = match load_item(pool, kind, ticket.as_deref(), reply).await {
        Ok(Some(item)) => item,
        Ok(None) => return not_found(),
        Err(e) => return unavailable(e),
    };
    // A refusal, so it stays plain equality: `is_author` would let a `system:` subject decide its own (issue #91).
    if author == user.subject {
        return error(StatusCode::FORBIDDEN, OWN_CONTENT);
    }
    let Ok(bytes) = to_bytes(body, DECISION_MAX_BYTES).await else {
        return error(StatusCode::PAYLOAD_TOO_LARGE, "The decision is too large. Shorten the note and try again.");
    };
    let Some(parsed) = parse_decision_body(&bytes) else {
        return error(StatusCode::BAD_REQUEST, "Send the decision as a JSON object with only decision and note.");
    };
    let (decision, note) = match validate_decision(&parsed, kind) {
        Ok(v) => v,
        Err((field, message)) => return field_error(field, message),
    };
    // An internal note is never public (AC-006-101): `make_public` on one is a `409` with no decision row, and
    // an approve publishes it without making it public.
    if internal && decision == "make_public" {
        return error(StatusCode::CONFLICT, NOTE_NOT_PUBLIC);
    }
    // The status each decision moves to, and whether the item ends up public (AC-009-27, AC-009-28).
    let (status, is_public) = match decision {
        "approve" => ("published", kind != Kind::KbRevision && !internal),
        "make_public" => ("published", true),
        _ => ("rejected", false),
    };
    match write_decision(pool, kind, ticket.as_deref(), reply, &text, &user, decision, note.as_deref(), status).await {
        Ok(Written::Moved) => {
            tracing::info!(kind = kind.as_str(), id, decision, "moderation decision");
            no_store(Json(DecisionResult { kind: kind.as_str(), id, moderation: status, is_public }).into_response())
        }
        Ok(Written::NotHeld) if matches!(decision, "make_public" | "take_down") => error(StatusCode::CONFLICT, CHANGED),
        Ok(Written::NotHeld) => error(StatusCode::CONFLICT, ALREADY_REVIEWED),
        Ok(Written::Stale) => error(StatusCode::CONFLICT, STALE_KB),
        Err(e) => unavailable(e),
    }
}

/// What a decision write did.
#[derive(Debug, PartialEq, Eq)]
enum Written {
    Moved,
    NotHeld,
    /// A KB approval whose base isn't the live revision any more (AC-009-23).
    Stale,
}

/// The guarded update and the decision row, in one transaction (AC-009-13).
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
) -> Result<Written, sqlx::Error> {
    let mut tx = pool.begin().await?;
    let moved = match kind {
        Kind::KbRevision => {
            match kb_decision(&mut tx, reply.unwrap_or_default(), decision == "approve").await? {
                Written::Moved => 1,
                other => {
                    tx.rollback().await?;
                    return Ok(other);
                }
            }
        }
        _ => {
            // Each decision's guard and target (AC-009-13, AC-009-27, AC-009-29). `is_public` follows the status:
            // approve and make_public set it, reject and take_down clear it. Never on a note (AC-006-101).
            let table = if kind == Kind::Ticket { "ticket" } else { "ticket_reply" };
            let public_sql = if kind == Kind::Ticket { "$3" } else { "($3 AND NOT internal)" };
            let key = if kind == Kind::Ticket { "number = $1" } else { "id = $1" };
            let guard = match decision {
                "make_public" => "moderation_status = 'published' AND NOT is_public",
                "take_down" => "moderation_status = 'published'",
                _ => "moderation_status = 'held'",
            };
            // An appeal never blocks a safety action (AC-009-79). Take Down locks the row first, so a filing either
            // committed before it, and its appeal is closed below, or waits and then finds the item rejected.
            if decision == "take_down" {
                let lock = format!("SELECT 1 FROM {table} WHERE {key} FOR UPDATE");
                let q = sqlx::query(&lock);
                let q = if kind == Kind::Ticket { q.bind(ticket) } else { q.bind(reply) };
                q.execute(&mut *tx).await?;
                settle_edit_original(&mut tx, kind, ticket, reply).await?;
            }
            let clear_appeal = if decision == "take_down" { ", appeal_open = false" } else { "" };
            let public = status == "published";
            let sql = format!(
                "UPDATE {table} SET moderation_status = $2, is_public = {public_sql}, moderation_decided_at = now(){clear_appeal} \
                 WHERE {key} AND {guard}"
            );
            let q = sqlx::query(&sql);
            let q = if kind == Kind::Ticket { q.bind(ticket) } else { q.bind(reply) };
            q.bind(status)
            .bind(public)
            .execute(&mut *tx)
            .await?
            .rows_affected()
        }
    };
    if moved == 0 {
        tx.rollback().await?;
        return Ok(Written::NotHeld);
    }
    let decision_id = insert_decision(&mut tx, kind, ticket, reply, text, user, decision, note).await?;
    if decision == "take_down" {
        close_edit_appeal(&mut tx, kind, ticket, reply, decision_id).await?;
    }
    tx.commit().await?;
    Ok(Written::Moved)
}

/// Take Down of an edited item, under its row lock and before the item changes (AC-009-76, AC-009-79): an original
/// whose 30 days have run out (by the item's `appeal_open` before the take-down) is deleted now, so no later appeal
/// brings it back; any other kept original restarts its 30 days. So after a take-down the original is either gone or
/// kept for 30 days from it, which outlives an appeal of the take-down, and an overturn can restart it again
/// (`appeals::reopen_edit_appeal`). Without this, a take-down late in the original's 30 days, overturned after they
/// ran out, would leave the edit published with no one but its Moderator ever deciding it (AC-009-45 step 6).
async fn settle_edit_original(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    kind: Kind,
    ticket: Option<&str>,
    reply: Option<i64>,
) -> Result<(), sqlx::Error> {
    // The item, as `x`, with the ticket number as `$1` and the reply id as `$2`.
    let item = if kind == Kind::Ticket {
        "ticket x WHERE x.number = $1 AND $2::bigint IS NULL AND e.item_kind = 'ticket' AND e.ticket_number = x.number"
    } else {
        "ticket_reply x WHERE x.id = $2 AND $1::text IS NULL AND e.item_kind = 'reply' AND e.reply_id = x.id"
    };
    let due = retention::edit_original_deleted_sql("e", "x.appeal_open");
    for (set, only) in [
        (
            "original_summary = CASE WHEN e.item_kind = 'ticket' THEN '' END, \
             original_description = CASE WHEN e.item_kind = 'ticket' THEN '' END, \
             original_body = CASE WHEN e.item_kind = 'reply' THEN '' END, original_purged_at = now()",
            format!(" AND {due}"),
        ),
        ("retain_from = now()", String::new()),
    ] {
        sqlx::query(&format!("UPDATE moderation_edit e SET {set} FROM {item} AND e.original_purged_at IS NULL{only}"))
            .bind(if kind == Kind::Ticket { ticket } else { None })
            .bind(if kind == Kind::Reply { reply } else { None })
            .execute(&mut **tx)
            .await?;
    }
    Ok(())
}

/// Closes an open appeal of an edit when its item is taken down, in Take Down's transaction (AC-009-79): `closed`,
/// not decided on its merits, at now, with the take-down as its decision. (`settle_edit_original` has already
/// restarted the original's 30 days.) The take-down's decision row is what tells the author (AC-014-2). A closed
/// appeal doesn't use up the item's appeal (AC-009-40), so the take-down can still be appealed; if that appeal
/// publishes the item again, the edit's appeal reopens (`appeals::reopen_edit_appeal`), so the editing Moderator can
/// never settle it by taking the item down (AC-009-45 step 6).
async fn close_edit_appeal(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    kind: Kind,
    ticket: Option<&str>,
    reply: Option<i64>,
    decision_id: i64,
) -> Result<(), sqlx::Error> {
    let closed: Option<i64> = sqlx::query_scalar(
        "UPDATE moderation_appeal SET status = 'closed', decided_at = now(), decision_id = $3 \
         WHERE appeal_on = 'edit' AND status = 'open' \
           AND ((item_kind = 'ticket' AND ticket_number = $1) OR (item_kind = 'reply' AND reply_id = $2)) \
         RETURNING id",
    )
    .bind(if kind == Kind::Ticket { ticket } else { None })
    .bind(if kind == Kind::Reply { reply } else { None })
    .bind(decision_id)
    .fetch_optional(&mut **tx)
    .await?;
    if let Some(appeal_id) = closed {
        tracing::info!(appeal_id, kind = kind.as_str(), "moderation appeal of an edit closed by a take-down");
    }
    Ok(())
}

/// One `moderation_decision` row (AC-009-13): the item, its content hash, its latest verdict, the decider from the
/// session, the decision and the note. Returns the row's id.
#[allow(clippy::too_many_arguments)]
async fn insert_decision(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    kind: Kind,
    ticket: Option<&str>,
    reply: Option<i64>,
    text: &str,
    user: &crate::auth::CurrentUser,
    decision: &str,
    note: Option<&str>,
) -> Result<i64, sqlx::Error> {
    sqlx::query_scalar(
        "INSERT INTO moderation_decision (item_kind, ticket_number, reply_id, kb_revision_id, content_sha256, verdict_id, \
                                          moderator_subject, moderator_name, decision, note) \
         VALUES ($1, $2, $3, $9, $4, \
                 (SELECT id FROM moderation_verdict \
                  WHERE ($1 = 'ticket' AND ticket_number = $2) OR ($1 = 'reply' AND reply_id = $3) \
                     OR ($1 = 'kb_revision' AND kb_revision_id = $9) \
                  ORDER BY created_at DESC, id DESC LIMIT 1), \
                 $5, $6, $7, $8) RETURNING id",
    )
    .bind(kind.as_str())
    .bind(ticket)
    .bind(if kind == Kind::Reply { reply } else { None })
    .bind(sha256_hex(text))
    .bind(&user.subject)
    .bind(&user.name)
    .bind(decision)
    .bind(note)
    .bind(if kind == Kind::KbRevision { reply } else { None })
    .fetch_one(&mut **tx)
    .await
}

/// A KB revision's decision (AC-009-23), with the article row locked: the revision must be `held`, and an
/// approval needs its base to still be the live revision. Approval copies the fields into `kb_article`, leaving
/// views and helpful counts alone (AC-001-46).
async fn kb_decision(tx: &mut sqlx::Transaction<'_, sqlx::Postgres>, id: i64, approve: bool) -> Result<Written, sqlx::Error> {
    let Some(article_id): Option<i32> = sqlx::query_scalar("SELECT article_id FROM kb_revision WHERE id = $1")
        .bind(id)
        .fetch_optional(&mut **tx)
        .await?
    else {
        return Ok(Written::NotHeld);
    };
    let live: Option<i64> = sqlx::query_scalar("SELECT live_revision_id FROM kb_article WHERE id = $1 FOR UPDATE")
        .bind(article_id)
        .fetch_one(&mut **tx)
        .await?;
    let row: Option<(String, Option<i64>)> =
        sqlx::query_as("SELECT status, base_revision_id FROM kb_revision WHERE id = $1 FOR UPDATE")
            .bind(id)
            .fetch_optional(&mut **tx)
            .await?;
    let Some((status, base)) = row else { return Ok(Written::NotHeld) };
    if status != "held" {
        return Ok(Written::NotHeld);
    }
    if !approve {
        sqlx::query("UPDATE kb_revision SET status = 'rejected', moderation_decided_at = now() WHERE id = $1")
            .bind(id)
            .execute(&mut **tx)
            .await?;
        return Ok(Written::Moved);
    }
    if base != live {
        return Ok(Written::Stale);
    }
    sqlx::query(
        "UPDATE kb_revision SET status = 'published', published_at = now(), moderation_decided_at = now() WHERE id = $1",
    )
    .bind(id)
    .execute(&mut **tx)
    .await?;
    sqlx::query(
        "UPDATE kb_article a SET title = r.title, category = r.category, summary = r.summary, applies_to = r.applies_to, \
                symptoms = r.symptoms, cause = r.cause, resolution = r.resolution, note = r.note, published = true, \
                live_revision_id = r.id, updated_at = now() \
         FROM kb_revision r WHERE r.id = $1 AND a.id = r.article_id",
    )
    .bind(id)
    .execute(&mut **tx)
    .await?;
    Ok(Written::Moved)
}

pub fn router(auth: Arc<Auth>) -> Router {
    Router::new()
        .route("/api/moderation/queue", get(queue))
        .route("/api/moderation/items/{kind}/{id}/decision", post(decide_item))
        .route("/api/moderation/items/{kind}/{id}/edit", post(edits::edit_item))
        .route("/api/moderation/items/{kind}/{id}/appeal", post(appeals::file_appeal))
        .route("/api/moderation/appeals", get(appeals::list_appeals))
        .route("/api/moderation/appeals/{appeal_id}/decision", post(appeals::decide_appeal))
        .with_state(auth)
}

#[cfg(test)]
mod tests;
