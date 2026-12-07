//! Moderation appeals (SPEC-009, CHG-027, AC-009-40 to AC-009-53). The author of a rejected or taken-down ticket
//! or reply can appeal once, with up to 280 characters; a Moderator who didn't make the decision, or an Admin,
//! overturns (publishes and makes public) or upholds it. An open appeal pauses the rejected-text purge.

use std::sync::Arc;

use axum::{
    body::{to_bytes, Body},
    extract::{rejection::QueryRejection, Path, Query, State},
    http::{HeaderMap, StatusCode},
    response::{IntoResponse, Response},
    Json,
};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sqlx::postgres::PgPool;

use super::{
    error, field_error, insert_decision, no_store, not_found, parse_decision_body, parse_item, parse_page, policy,
    queue_item, retention, ticket_text, unavailable, Content, HeldRow, Kind, Reason, VerdictDto, DECISION_MAX_BYTES,
    ISO, NOTE_MAX_CHARS, OWN_CONTENT, PAGE_SIZE,
};
use crate::auth::{can_read, Auth, CurrentUser};

/// An appeal reason's longest length, in Unicode scalar values (AC-009-41).
pub const APPEAL_REASON_MAX_CHARS: usize = 280;
/// Appeal bodies over this many bytes get `413` (AC-009-41).
pub const APPEAL_MAX_BYTES: usize = 4 * 1024;
/// The backstop category whose rejections can't be appealed (AC-009-40).
pub const NOT_APPEALABLE_CATEGORY: &str = "sexual/minors";

pub const ONLY_AUTHOR: &str = "Only its author can appeal this.";
pub const REASON_INVALID: &str = "Tell the moderators why, in 280 characters or fewer.";
pub const NOT_REJECTED: &str = "Only content that wasn't approved, or that a moderator edited, can be appealed.";
pub const ALREADY_APPEALED: &str = "You've already appealed this.";
pub const CLOSED: &str = "Appeals close when the text is deleted, 30 days after the decision.";
pub const NOT_APPEALABLE: &str = "This decision can't be appealed.";
pub const NEEDS_ROLE: &str = "Appeals need the Moderator or Admin role.";
pub const OWN_DECISION: &str = "You made this decision. Another moderator or an admin needs to review the appeal.";
pub const ALREADY_DECIDED: &str = "This appeal was already decided.";

/// Whether an item can be appealed now (AC-009-40).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Appealability {
    Available,
    NotAppealable,
    Closed,
}

/// The one appealability rule (AC-009-40), used by filing and by Ticket Detail. Only a `rejected` ticket or reply
/// that was never appealed qualifies; its text must not be deleted yet, and no verdict on it may score
/// `sexual/minors` at or above `HOLD_CATEGORY`. Any such signal fails closed, whatever rejected the item.
// The app calls `appealability_with_edit`; this rejection-only form stays for the CHG-027 tests.
#[cfg_attr(not(test), allow(dead_code))]
pub fn appealability(kind: Kind, status: &str, content_deleted: bool, has_appeal: bool, minors: Option<f64>) -> Appealability {
    appealability_with_edit(kind, status, content_deleted, has_appeal, minors, None)
}

/// `appealability` for an item that may carry a Moderator's edit (AC-009-79). `edit` is `Some(original_deleted)`
/// when the item's `moderator_edited_at` is set: a `published` edited item is appealable until its original is
/// deleted. A `rejected` item keeps the rejection rule, edited or not.
pub fn appealability_with_edit(
    kind: Kind,
    status: &str,
    content_deleted: bool,
    has_appeal: bool,
    minors: Option<f64>,
    edit: Option<bool>,
) -> Appealability {
    if let (Some(original_deleted), "published", false, false) = (edit, status, has_appeal, kind == Kind::KbRevision) {
        return if original_deleted {
            Appealability::Closed
        } else if minors.is_some_and(|s| s >= policy::HOLD_CATEGORY) {
            Appealability::NotAppealable
        } else {
            Appealability::Available
        };
    }
    if kind == Kind::KbRevision || status != "rejected" || has_appeal {
        Appealability::NotAppealable
    } else if content_deleted {
        Appealability::Closed
    } else if minors.is_some_and(|s| s >= policy::HOLD_CATEGORY) {
        Appealability::NotAppealable
    } else {
        Appealability::Available
    }
}

#[derive(Serialize)]
struct CodedError {
    error: &'static str,
    code: &'static str,
}

fn conflict(code: &'static str, message: &'static str) -> Response {
    no_store((StatusCode::CONFLICT, Json(CodedError { error: message, code })).into_response())
}

/// What filing and Ticket Detail need to know about one ticket or reply.
#[derive(sqlx::FromRow)]
struct Facts {
    author_subject: String,
    moderation_status: String,
    is_public: bool,
    /// For a reply, its ticket's author, status and visibility (AC-009-41 step 3).
    parent: Option<sqlx::types::Json<(String, String, bool)>>,
    /// Whether a reply is an internal note (AC-006-97). Always false for a ticket.
    internal: bool,
    content_deleted: bool,
    has_appeal: bool,
    minors: Option<f64>,
    text: String,
    /// Whether a Moderator edited it (`moderator_edited_at` set, AC-009-79).
    edited: bool,
    /// Whether its edit's original counts as deleted (AC-009-76). `true` when there's no edit.
    edit_original_deleted: bool,
}

/// One item's facts, optionally locking its row (AC-009-42). Every value is bound.
fn facts_sql(kind: Kind, lock: bool) -> String {
    let (table, alias, key, appeal_match, verdict_match, parent, internal, text, join) = match kind {
        Kind::Ticket => (
            "ticket",
            "t",
            "t.number = $1",
            "a.item_kind = 'ticket' AND a.ticket_number = t.number",
            "mv.ticket_number = t.number",
            "NULL::jsonb",
            "false",
            "jsonb_build_array(t.summary, t.description, t.affected_name, t.affected_role)::text",
            "",
        ),
        _ => (
            "ticket_reply",
            "r",
            "r.id = $2",
            "a.item_kind = 'reply' AND a.reply_id = r.id",
            "mv.reply_id = r.id",
            "jsonb_build_array(p.author_subject, p.moderation_status, p.is_public)",
            "r.internal",
            "r.body",
            "JOIN ticket p ON p.number = r.ticket_number",
        ),
    };
    let deleted = retention::content_deleted_sql(&format!("{alias}.moderation_status"), true);
    let edit_deleted = retention::edit_original_deleted_sql("e", &format!("{alias}.appeal_open"));
    let edit_match = appeal_match.replace("a.", "e.");
    // One appeal per item and kind (AC-009-40, AC-009-79): of the edit while it's published and edited, otherwise of
    // the rejection or take-down. Each kind's appeal is a review of a different Moderator decision.
    let on_now = format!(
        "CASE WHEN {alias}.moderation_status = 'published' AND {alias}.moderator_edited_at IS NOT NULL \
         THEN 'edit' ELSE 'rejection' END"
    );
    format!(
        "SELECT {alias}.author_subject, {alias}.moderation_status, {alias}.is_public, \
                {parent} AS parent, {internal} AS internal, {deleted} AS content_deleted, \
                EXISTS (SELECT 1 FROM moderation_appeal a WHERE {appeal_match} AND a.appeal_on = {on_now}) AS has_appeal, \
                (SELECT max((mv.scores -> 'categories' ->> '{NOT_APPEALABLE_CATEGORY}')::float8) \
                 FROM moderation_verdict mv WHERE {verdict_match}) AS minors, \
                {text} AS text, {alias}.moderator_edited_at IS NOT NULL AS edited, \
                coalesce((SELECT {edit_deleted} FROM moderation_edit e WHERE {edit_match}), true) AS edit_original_deleted \
         FROM {table} {alias} {join} WHERE {key} AND ($1::text IS NOT NULL OR $2::bigint IS NOT NULL){}",
        if lock { format!(" FOR UPDATE OF {alias}") } else { String::new() }
    )
}

async fn facts<'e, E: sqlx::PgExecutor<'e>>(
    ex: E,
    kind: Kind,
    ticket: Option<&str>,
    reply: Option<i64>,
    lock: bool,
) -> Result<Option<Facts>, sqlx::Error> {
    let mut f: Option<Facts> =
        sqlx::query_as(&facts_sql(kind, lock)).bind(ticket).bind(reply).fetch_optional(ex).await?;
    // The text that was classified, hashed into the decision row (AC-009-13).
    if let (Some(f), Kind::Ticket) = (f.as_mut(), kind) {
        let parts: Vec<String> = serde_json::from_str(&f.text).unwrap_or_default();
        if let [s, d, n, r] = parts.as_slice() {
            f.text = ticket_text(s, d, n, r);
        }
    }
    Ok(f)
}

impl Facts {
    /// The read rule for this item. A note also needs `reads_notes` on its ticket or the caller to have written it,
    /// so a requester probing ids gets the same `404` as for a reply that doesn't exist (AC-006-99, issue #125).
    fn readable_by(&self, user: &CurrentUser) -> bool {
        can_read(Some(user), &self.author_subject, &self.moderation_status, self.is_public)
            && self.parent.as_ref().is_none_or(|p| can_read(Some(user), &p.0 .0, &p.0 .1, p.0 .2))
            && (!self.internal
                || user.is_author(&self.author_subject)
                || self.parent.as_ref().is_some_and(|p| user.reads_notes(&p.0 .0)))
    }

    fn appealability(&self, kind: Kind) -> Appealability {
        let edit = self.edited.then_some(self.edit_original_deleted);
        appealability_with_edit(kind, &self.moderation_status, self.content_deleted, self.has_appeal, self.minors, edit)
    }

    /// Whether an appeal would be of an edit: the item is published and edited (AC-009-79).
    fn on_edit(&self) -> bool {
        self.moderation_status == "published" && self.edited
    }

    /// The filing `409`, if any (AC-009-41 step 8).
    fn conflict(&self, kind: Kind) -> Option<Response> {
        if self.moderation_status != "rejected" && !self.on_edit() {
            return Some(conflict("not_rejected", NOT_REJECTED));
        }
        if self.has_appeal {
            return Some(conflict("already_appealed", ALREADY_APPEALED));
        }
        match self.appealability(kind) {
            Appealability::Available => None,
            Appealability::Closed => Some(conflict("closed", CLOSED)),
            Appealability::NotAppealable => Some(conflict("not_appealable", NOT_APPEALABLE)),
        }
    }
}

/// The appeal body: a JSON object with exactly one key, `reason`, a string (AC-009-41 step 6).
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct AppealBody {
    reason: String,
}

fn parse_appeal_body(bytes: &[u8]) -> Option<AppealBody> {
    match serde_json::from_slice::<Value>(bytes).ok()? {
        v @ Value::Object(_) => serde_json::from_value(v).ok(),
        _ => None,
    }
}

/// The normalized, trimmed reason, or `None` when it's empty, too long, or holds a control or invisible character
/// other than a line break (AC-009-41 step 7, as AC-001-44).
pub fn validate_reason(reason: &str) -> Option<String> {
    let s = crate::kb::editor::normalize(reason);
    let n = s.chars().count();
    ((1..=APPEAL_REASON_MAX_CHARS).contains(&n) && !crate::kb::editor::hidden(&s, true)).then_some(s)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct FiledAppeal {
    status: &'static str,
    created_at: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Filed {
    kind: &'static str,
    id: String,
    appeal: FiledAppeal,
}

/// `POST /api/moderation/items/{kind}/{id}/appeal` (AC-009-41, AC-009-42). The first failure wins.
pub async fn file_appeal(
    State(auth): State<Arc<Auth>>,
    headers: HeaderMap,
    Path((kind, id)): Path<(String, String)>,
    body: Body,
) -> Response {
    if !auth.is_same_origin(&headers) {
        return error(StatusCode::FORBIDDEN, "Send appeals from Human Help Desk itself.");
    }
    let Some(user) = auth.user_from_headers(&headers).await else {
        return error(StatusCode::UNAUTHORIZED, "You're not signed in. Sign in and try again.");
    };
    let Some((kind, ticket, reply)) = parse_item(&kind, &id).filter(|(k, _, _)| *k != Kind::KbRevision) else {
        return not_found();
    };
    let Ok(pool) = auth.pool() else {
        return error(StatusCode::INTERNAL_SERVER_ERROR, "Moderation isn't available right now.");
    };
    let item = match facts(pool, kind, ticket.as_deref(), reply, false).await {
        Ok(Some(f)) if f.readable_by(&user) => f,
        Ok(_) => return not_found(),
        Err(e) => return unavailable(e),
    };
    // Only the author appeals, through `is_author`, so a `system:` item has no one who can (AC-003-46).
    if !user.is_author(&item.author_subject) {
        return error(StatusCode::FORBIDDEN, ONLY_AUTHOR);
    }
    let Ok(bytes) = to_bytes(body, APPEAL_MAX_BYTES).await else {
        return error(StatusCode::PAYLOAD_TOO_LARGE, "The appeal is too large. Shorten it and try again.");
    };
    let Some(parsed) = parse_appeal_body(&bytes) else {
        return error(StatusCode::BAD_REQUEST, "Send the appeal as a JSON object with only a reason field.");
    };
    let Some(reason) = validate_reason(&parsed.reason) else {
        return field_error("reason", REASON_INVALID);
    };
    if let Some(res) = item.conflict(kind) {
        return res;
    }
    match insert_appeal(pool, kind, ticket.as_deref(), reply, &user, &reason).await {
        Ok(Ok(created_at)) => {
            tracing::info!(kind = kind.as_str(), id, "moderation appeal filed");
            no_store(
                (StatusCode::CREATED, Json(Filed { kind: kind.as_str(), id, appeal: FiledAppeal { status: "open", created_at } }))
                    .into_response(),
            )
        }
        Ok(Err(res)) => res,
        Err(e) => unavailable(e),
    }
}

/// Locks the item, re-checks AC-009-40, inserts the appeal and sets `appeal_open`, in one transaction (AC-009-42).
async fn insert_appeal(
    pool: &PgPool,
    kind: Kind,
    ticket: Option<&str>,
    reply: Option<i64>,
    user: &CurrentUser,
    reason: &str,
) -> Result<Result<String, Response>, sqlx::Error> {
    let mut tx = pool.begin().await?;
    let Some(item) = facts(&mut *tx, kind, ticket, reply, true).await? else {
        tx.rollback().await?;
        return Ok(Err(not_found()));
    };
    if let Some(res) = item.conflict(kind) {
        tx.rollback().await?;
        return Ok(Err(res));
    }
    let on_edit = item.on_edit();
    let created_at: String = sqlx::query_scalar(&format!(
        "INSERT INTO moderation_appeal (item_kind, ticket_number, reply_id, author_subject, author_name, reason, \
                                        appealed_decision_id, status, appeal_on) \
         VALUES ($1, $2, $3, $4, $5, $6, \
                 (SELECT id FROM moderation_decision \
                  WHERE (($1 = 'ticket' AND ticket_number = $2) OR ($1 = 'reply' AND reply_id = $3)) \
                    AND decision = ANY(CASE WHEN $7 THEN ARRAY['edit_approve'] ELSE ARRAY['reject', 'take_down'] END) \
                  ORDER BY created_at DESC, id DESC LIMIT 1), 'open', CASE WHEN $7 THEN 'edit' ELSE 'rejection' END) \
         ON CONFLICT DO NOTHING \
         RETURNING to_char(created_at AT TIME ZONE 'UTC', {ISO})"
    ))
    .bind(kind.as_str())
    .bind(ticket)
    .bind(reply)
    .bind(&user.subject)
    .bind(&user.name)
    .bind(reason)
    .bind(on_edit)
    .fetch_optional(&mut *tx)
    .await?
    .unwrap_or_default();
    let (table, key) = item_table(kind);
    let moved = if created_at.is_empty() {
        0
    } else {
        let guard = if on_edit {
            "moderation_status = 'published' AND moderator_edited_at IS NOT NULL AND NOT appeal_open"
        } else {
            "moderation_status = 'rejected' AND NOT appeal_open AND content_purged_at IS NULL"
        };
        sqlx::query(&format!("UPDATE {table} SET appeal_open = true WHERE {key} AND {guard}"))
        .bind(ticket)
        .bind(reply)
        .execute(&mut *tx)
        .await?
        .rows_affected()
    };
    if moved == 0 {
        tx.rollback().await?;
        return Ok(Err(conflict("already_appealed", ALREADY_APPEALED)));
    }
    tx.commit().await?;
    Ok(Ok(created_at))
}

/// The item's table and its key condition, with the ticket number as `$1` and the reply id as `$2`.
fn item_table(kind: Kind) -> (&'static str, &'static str) {
    match kind {
        Kind::Ticket => ("ticket", "number = $1 AND $2::bigint IS NULL"),
        _ => ("ticket_reply", "id = $2 AND $1::text IS NULL"),
    }
}

// ---- The Appeals list (AC-009-44) ----

#[derive(sqlx::FromRow)]
struct AppealRow {
    appeal_id: i64,
    reason: String,
    appealed_at: String,
    original_subject: Option<String>,
    original_name: Option<String>,
    original_decision: Option<String>,
    original_note: Option<String>,
    original_at: Option<String>,
    appeal_on: String,
    edit_reason: Option<String>,
    edit_summary: Option<String>,
    edit_description: Option<String>,
    edit_body: Option<String>,
    #[sqlx(flatten)]
    held: HeldRow,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Original {
    by: &'static str,
    decision: String,
    moderator_name: Option<String>,
    note: Option<String>,
    decided_at: Option<String>,
    /// For an appeal of an edit: the reason and the stored original text (AC-009-79).
    #[serde(skip_serializing_if = "Option::is_none")]
    edit: Option<EditOriginal>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct EditOriginal {
    reason: Option<String>,
    original: Option<Value>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct AppealItem {
    appeal_id: String,
    kind: String,
    id: String,
    ticket_number: Option<String>,
    author_name: Option<String>,
    appealed_at: String,
    reason: String,
    /// `rejection` or `edit` (AC-009-79).
    appeal_on: String,
    content: Content,
    verdict: Option<VerdictDto>,
    reasons: Vec<Reason>,
    original: Original,
    is_own: bool,
    is_own_decision: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct AppealsPage {
    items: Vec<AppealItem>,
    total: i64,
    page: u32,
    page_size: i64,
}

async fn fetch_appeals(pool: &PgPool, page: u32, subject: &str) -> Result<AppealsPage, sqlx::Error> {
    let total: i64 = sqlx::query_scalar("SELECT count(*) FROM moderation_appeal WHERE status = 'open'")
        .fetch_one(pool)
        .await?;
    let rows = sqlx::query_as::<_, AppealRow>(&format!(
        "SELECT a.id AS appeal_id, a.reason, to_char(a.created_at AT TIME ZONE 'UTC', {ISO}) AS appealed_at, \
                d.moderator_subject AS original_subject, NULLIF(d.moderator_name, '') AS original_name, d.decision AS original_decision, \
                d.note AS original_note, a.appeal_on, e.reason AS edit_reason, \
                NULLIF(e.original_summary, '') AS edit_summary, NULLIF(e.original_description, '') AS edit_description, \
                NULLIF(e.original_body, '') AS edit_body, \
                to_char(coalesce(d.created_at, CASE WHEN a.item_kind = 'ticket' THEN t.moderation_decided_at \
                                                    ELSE r.moderation_decided_at END) AT TIME ZONE 'UTC', {ISO}) AS original_at, \
                a.item_kind AS kind, coalesce(a.ticket_number, a.reply_id::text) AS id, t.number AS ticket_number, \
                a.reply_id AS item_id, coalesce(r.internal, false) AS internal, a.author_subject, a.author_name, \
                to_char(a.created_at AT TIME ZONE 'UTC', {ISO}) AS created_at, \
                CASE WHEN a.item_kind = 'ticket' THEN t.type END AS ticket_type, t.summary, \
                CASE WHEN a.item_kind = 'ticket' THEN t.description END AS description, \
                CASE WHEN a.item_kind = 'ticket' THEN t.affected_name END AS affected_name, \
                CASE WHEN a.item_kind = 'ticket' THEN t.affected_role END AS affected_role, \
                CASE WHEN a.item_kind = 'ticket' THEN t.affected_tenure_years END AS affected_tenure_years, \
                r.body, v.backend, v.scores, to_char(v.created_at AT TIME ZONE 'UTC', {ISO}) AS classified_at \
         FROM moderation_appeal a \
         LEFT JOIN ticket_reply r ON a.item_kind = 'reply' AND r.id = a.reply_id \
         JOIN ticket t ON t.number = coalesce(a.ticket_number, r.ticket_number) \
         LEFT JOIN moderation_decision d ON d.id = a.appealed_decision_id \
         LEFT JOIN moderation_edit e ON a.appeal_on = 'edit' AND e.item_kind = a.item_kind \
              AND (e.ticket_number = a.ticket_number OR e.reply_id = a.reply_id) \
         LEFT JOIN LATERAL ( \
           SELECT backend, scores, created_at FROM moderation_verdict mv \
           WHERE (a.item_kind = 'ticket' AND mv.ticket_number = a.ticket_number) \
              OR (a.item_kind = 'reply' AND mv.reply_id = a.reply_id) \
           ORDER BY mv.created_at DESC, mv.id DESC LIMIT 1 \
         ) v ON true \
         WHERE a.status = 'open' \
         ORDER BY a.created_at, a.id \
         LIMIT $1 OFFSET $2"
    ))
    .bind(PAGE_SIZE)
    .bind(i64::from(page - 1) * PAGE_SIZE)
    .fetch_all(pool)
    .await?;
    let items = rows
        .into_iter()
        .map(|row| {
            let is_own_decision = row.original_subject.as_deref() == Some(subject);
            let edit = (row.appeal_on == "edit").then(|| EditOriginal {
                reason: row.edit_reason,
                original: match (row.edit_summary, row.edit_description, row.edit_body) {
                    (Some(s), Some(d), _) => Some(serde_json::json!({ "summary": s, "description": d })),
                    (_, _, Some(b)) => Some(serde_json::json!({ "body": b })),
                    _ => None,
                },
            });
            let original = match row.original_decision {
                Some(decision) => Original {
                    by: "moderator",
                    decision,
                    moderator_name: row.original_name,
                    note: row.original_note,
                    decided_at: row.original_at,
                    edit,
                },
                None => Original {
                    by: "classifier",
                    decision: "reject".into(),
                    moderator_name: None,
                    note: None,
                    decided_at: row.original_at,
                    edit: None,
                },
            };
            let q = queue_item(row.held, None, subject);
            AppealItem {
                appeal_id: row.appeal_id.to_string(),
                kind: q.kind,
                id: q.id,
                ticket_number: q.ticket_number,
                author_name: q.author_name,
                appealed_at: row.appealed_at,
                reason: row.reason,
                appeal_on: row.appeal_on,
                content: q.content,
                verdict: q.verdict,
                reasons: q.reasons,
                original,
                is_own: q.is_own,
                is_own_decision,
            }
        })
        .collect();
    Ok(AppealsPage { items, total, page, page_size: PAGE_SIZE })
}

/// `GET /api/moderation/appeals` (AC-009-44). Session, role, then `page`.
pub async fn list_appeals(
    State(auth): State<Arc<Auth>>,
    headers: HeaderMap,
    query: Result<Query<Vec<(String, String)>>, QueryRejection>,
) -> Response {
    let Some(user) = auth.user_from_headers(&headers).await else {
        return error(StatusCode::UNAUTHORIZED, "You're not signed in. Sign in to review appeals.");
    };
    if !user.can_decide_appeals() {
        return error(StatusCode::FORBIDDEN, NEEDS_ROLE);
    }
    let Ok(page) = query.map_err(|_| ()).and_then(|Query(pairs)| parse_page(&pairs)) else {
        return error(StatusCode::BAD_REQUEST, "Enter a page number of 1 or more.");
    };
    let Ok(pool) = auth.pool() else {
        return error(StatusCode::INTERNAL_SERVER_ERROR, "Moderation isn't available right now.");
    };
    match fetch_appeals(pool, page, &user.subject).await {
        Ok(page) => no_store(Json(page).into_response()),
        Err(e) => unavailable(e),
    }
}

// ---- Deciding an appeal (AC-009-45, AC-009-46) ----

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct AppealDecided {
    appeal_id: String,
    status: &'static str,
    kind: &'static str,
    id: String,
    moderation: &'static str,
    is_public: bool,
}

/// The outcome and the trimmed note (empty becomes `None`), or the field that's wrong (AC-009-45 step 9).
pub fn validate_appeal_decision(body: &super::DecisionBody) -> Result<(bool, Option<String>), (&'static str, &'static str)> {
    let overturn = match body.decision.as_str() {
        "overturn" => true,
        "uphold" => false,
        _ => return Err(("decision", "Choose a decision: overturn or uphold.")),
    };
    let note = body.note.as_deref().map(str::trim).unwrap_or("");
    if note.chars().count() > NOTE_MAX_CHARS {
        return Err(("note", "Keep notes to 280 characters or fewer."));
    }
    Ok((overturn, (!note.is_empty()).then(|| note.to_owned())))
}

/// `POST /api/moderation/appeals/{appealId}/decision` (AC-009-45). The first failure wins.
pub async fn decide_appeal(
    State(auth): State<Arc<Auth>>,
    headers: HeaderMap,
    Path(appeal_id): Path<String>,
    body: Body,
) -> Response {
    if !auth.is_same_origin(&headers) {
        return error(StatusCode::FORBIDDEN, "Send decisions from Human Help Desk itself.");
    }
    let Some(user) = auth.user_from_headers(&headers).await else {
        return error(StatusCode::UNAUTHORIZED, "You're not signed in. Sign in and try again.");
    };
    if !user.can_decide_appeals() {
        return error(StatusCode::FORBIDDEN, NEEDS_ROLE);
    }
    let digits = !appeal_id.is_empty() && appeal_id.bytes().all(|b| b.is_ascii_digit());
    let Some(appeal) = digits.then(|| appeal_id.parse::<i64>().ok()).flatten().filter(|n| *n > 0) else {
        return not_found();
    };
    let Ok(pool) = auth.pool() else {
        return error(StatusCode::INTERNAL_SERVER_ERROR, "Moderation isn't available right now.");
    };
    let row: Option<(String, Option<String>, Option<i64>, String, String, Option<String>, String)> = match sqlx::query_as(
        "SELECT a.item_kind, a.ticket_number, a.reply_id, a.author_subject, a.status, d.moderator_subject, a.appeal_on \
         FROM moderation_appeal a LEFT JOIN moderation_decision d ON d.id = a.appealed_decision_id WHERE a.id = $1",
    )
    .bind(appeal)
    .fetch_optional(pool)
    .await
    {
        Ok(r) => r,
        Err(e) => return unavailable(e),
    };
    let Some((kind, ticket, reply, author, status, original, appeal_on)) = row else {
        return not_found();
    };
    // A refusal, so it stays plain equality: `is_author` would let a `system:` subject decide its own (issue #91).
    if author == user.subject {
        return error(StatusCode::FORBIDDEN, OWN_CONTENT);
    }
    if original.as_deref() == Some(user.subject.as_str()) {
        return error(StatusCode::FORBIDDEN, OWN_DECISION);
    }
    let Ok(bytes) = to_bytes(body, DECISION_MAX_BYTES).await else {
        return error(StatusCode::PAYLOAD_TOO_LARGE, "The decision is too large. Shorten the note and try again.");
    };
    let Some(parsed) = parse_decision_body(&bytes) else {
        return error(StatusCode::BAD_REQUEST, "Send the decision as a JSON object with only decision and note.");
    };
    let (overturn, note) = match validate_appeal_decision(&parsed) {
        Ok(v) => v,
        Err((field, message)) => return field_error(field, message),
    };
    if status != "open" {
        return error(StatusCode::CONFLICT, ALREADY_DECIDED);
    }
    let kind = if kind == "ticket" { Kind::Ticket } else { Kind::Reply };
    let outcome = if overturn { "overturned" } else { "upheld" };
    let on_edit = appeal_on == "edit";
    let written = if on_edit {
        write_edit_appeal_decision(pool, appeal, kind, ticket.as_deref(), reply, &user, overturn, note.as_deref()).await
    } else {
        write_appeal_decision(pool, appeal, kind, ticket.as_deref(), reply, &user, overturn, note.as_deref()).await
    };
    match written {
        Ok(Written::Done(is_public)) => {
            let id = ticket.unwrap_or_else(|| reply.unwrap_or_default().to_string());
            tracing::info!(appeal_id = appeal, kind = kind.as_str(), id, outcome, "moderation appeal decided");
            no_store(
                Json(AppealDecided {
                    appeal_id: appeal.to_string(),
                    status: outcome,
                    kind: kind.as_str(),
                    id,
                    moderation: if overturn || on_edit { "published" } else { "rejected" },
                    is_public,
                })
                .into_response(),
            )
        }
        Ok(Written::Gone) => error(StatusCode::CONFLICT, ALREADY_DECIDED),
        Ok(Written::Refused) => conflict("not_appealable", NOT_APPEALABLE),
        Err(e) => unavailable(e),
    }
}

/// What `write_appeal_decision` did. Nothing is written unless it's `Done`.
#[derive(Debug, PartialEq, Eq)]
enum Written {
    /// Whether the item is public after the decision. An overturned note stays private (AC-006-101).
    Done(bool),
    /// A guard matched nothing: the appeal was already decided, or the item moved on.
    Gone,
    /// An overturn of an item with a `sexual/minors` signal on any verdict.
    Refused,
}

/// The guarded item update, the decision row and the appeal's guarded update, in one transaction (AC-009-46).
#[allow(clippy::too_many_arguments)]
async fn write_appeal_decision(
    pool: &PgPool,
    appeal: i64,
    kind: Kind,
    ticket: Option<&str>,
    reply: Option<i64>,
    user: &CurrentUser,
    overturn: bool,
    note: Option<&str>,
) -> Result<Written, sqlx::Error> {
    let mut tx = pool.begin().await?;
    let Some(item) = facts(&mut *tx, kind, ticket, reply, true).await? else {
        tx.rollback().await?;
        return Ok(Written::Gone);
    };
    // Re-checked under the row lock: a `sexual/minors` signal on any verdict, even one recorded after the appeal was
    // filed, means an overturn never publishes the item.
    if overturn && item.minors.is_some_and(|s| s >= policy::HOLD_CATEGORY) {
        tx.rollback().await?;
        return Ok(Written::Refused);
    }
    let (table, key) = item_table(kind);
    // An overturn never makes an internal note public (AC-006-101).
    let set = if overturn && kind == Kind::Reply {
        "moderation_status = 'published', is_public = NOT internal, appeal_open = false, moderation_decided_at = now()"
    } else if overturn {
        "moderation_status = 'published', is_public = true, appeal_open = false, moderation_decided_at = now()"
    } else {
        "appeal_open = false, moderation_decided_at = now()"
    };
    let moved: Option<bool> = sqlx::query_scalar(&format!(
        "UPDATE {table} SET {set} WHERE {key} AND moderation_status = 'rejected' AND appeal_open RETURNING is_public"
    ))
    .bind(ticket)
    .bind(reply)
    .fetch_optional(&mut *tx)
    .await?;
    let Some(is_public) = moved else {
        tx.rollback().await?;
        return Ok(Written::Gone);
    };
    let decision = if overturn { "appeal_overturn" } else { "appeal_uphold" };
    let decision_id = insert_decision(&mut tx, kind, ticket, reply, &item.text, user, decision, note).await?;
    let updated = sqlx::query(
        "UPDATE moderation_appeal SET status = $2, decided_at = now(), decision_id = $3 WHERE id = $1 AND status = 'open'",
    )
    .bind(appeal)
    .bind(if overturn { "overturned" } else { "upheld" })
    .bind(decision_id)
    .execute(&mut *tx)
    .await?
    .rows_affected();
    if updated == 0 {
        tx.rollback().await?;
        return Ok(Written::Gone);
    }
    if overturn {
        reopen_edit_appeal(&mut tx, kind, ticket, reply).await?;
    }
    tx.commit().await?;
    Ok(Written::Done(is_public))
}

/// When an overturn publishes an edited item again, reopens the appeal of its edit that a take-down closed
/// (AC-009-79), in the overturn's transaction and under its row lock: back to `open` with no outcome, and the item's
/// `appeal_open` set, so a Moderator other than the editing one still decides the edit (AC-009-45 step 6). Only
/// while the original is kept: once it's deleted there's nothing to restore, and the appeal stays closed.
///
/// Whether or not there was an appeal to reopen, a kept original restarts its 30 days here, so the author has the
/// full window to appeal the edit once it's published again. A kept original is never past its 30 days: the
/// take-down deleted any that was (`settle_edit_original`) and restarted the rest, the take-down's appeal was filed
/// before the item's text, taken down at the same moment, was due, and the open appeal paused both clocks.
async fn reopen_edit_appeal(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    kind: Kind,
    ticket: Option<&str>,
    reply: Option<i64>,
) -> Result<(), sqlx::Error> {
    let (table, key) = item_table(kind);
    sqlx::query(&format!(
        "UPDATE moderation_edit e SET retain_from = now() \
         WHERE e.original_purged_at IS NULL \
           AND ((e.item_kind = 'ticket' AND e.ticket_number = $1) OR (e.item_kind = 'reply' AND e.reply_id = $2)) \
           AND EXISTS (SELECT 1 FROM {table} WHERE {key} AND moderation_status = 'published' \
                       AND moderator_edited_at IS NOT NULL)"
    ))
    .bind(ticket)
    .bind(reply)
    .execute(&mut **tx)
    .await?;
    let reopened: Option<i64> = sqlx::query_scalar(&format!(
        "UPDATE moderation_appeal a SET status = 'open', decided_at = NULL, decision_id = NULL \
         WHERE a.appeal_on = 'edit' AND a.status = 'closed' \
           AND ((a.item_kind = 'ticket' AND a.ticket_number = $1) OR (a.item_kind = 'reply' AND a.reply_id = $2)) \
           AND EXISTS (SELECT 1 FROM {table} WHERE {key} AND moderation_status = 'published' \
                       AND moderator_edited_at IS NOT NULL) \
           AND EXISTS (SELECT 1 FROM moderation_edit e WHERE e.original_purged_at IS NULL \
                       AND ((e.item_kind = 'ticket' AND e.ticket_number = $1) OR (e.item_kind = 'reply' AND e.reply_id = $2))) \
         RETURNING a.id"
    ))
    .bind(ticket)
    .bind(reply)
    .fetch_optional(&mut **tx)
    .await?;
    if let Some(appeal_id) = reopened {
        sqlx::query(&format!("UPDATE {table} SET appeal_open = true WHERE {key}"))
            .bind(ticket)
            .bind(reply)
            .execute(&mut **tx)
            .await?;
        tracing::info!(appeal_id, kind = kind.as_str(), "moderation appeal of an edit reopened");
    }
    Ok(())
}

/// An appeal of an edit (AC-009-79): overturn restores the original text, uphold keeps the edit and restarts the
/// original's 30 days. One transaction, under the item's row lock.
#[allow(clippy::too_many_arguments)]
async fn write_edit_appeal_decision(
    pool: &PgPool,
    appeal: i64,
    kind: Kind,
    ticket: Option<&str>,
    reply: Option<i64>,
    user: &CurrentUser,
    overturn: bool,
    note: Option<&str>,
) -> Result<Written, sqlx::Error> {
    let mut tx = pool.begin().await?;
    let Some(item) = facts(&mut *tx, kind, ticket, reply, true).await? else {
        tx.rollback().await?;
        return Ok(Written::Gone);
    };
    if overturn && item.minors.is_some_and(|s| s >= policy::HOLD_CATEGORY) {
        tx.rollback().await?;
        return Ok(Written::Refused);
    }
    let (table, key) = item_table(kind);
    let edit_key = if kind == Kind::Ticket {
        "item_kind = 'ticket' AND ticket_number = $1 AND $2::bigint IS NULL"
    } else {
        "item_kind = 'reply' AND reply_id = $2 AND $1::text IS NULL"
    };
    let guard = "moderation_status = 'published' AND appeal_open";
    let moved: Option<bool> = if overturn {
        let set = if kind == Kind::Ticket {
            "summary = e.original_summary, description = e.original_description"
        } else {
            "body = e.original_body"
        };
        let alias_key = key.replace("number", "x.number").replace("id = $2", "x.id = $2");
        sqlx::query_scalar(&format!(
            "UPDATE {table} x SET {set}, moderator_edited_at = NULL, appeal_open = false \
             FROM moderation_edit e \
             WHERE {alias_key} AND x.{guard_a} AND e.{edit_key_a} AND e.original_purged_at IS NULL \
             RETURNING x.is_public",
            guard_a = guard.replace(" AND appeal_open", " AND x.appeal_open"),
            edit_key_a = edit_key.replace(" AND ticket_number", " AND e.ticket_number").replace(" AND reply_id", " AND e.reply_id"),
        ))
        .bind(ticket)
        .bind(reply)
        .fetch_optional(&mut *tx)
        .await?
    } else {
        sqlx::query_scalar(&format!("UPDATE {table} SET appeal_open = false WHERE {key} AND {guard} RETURNING is_public"))
            .bind(ticket)
            .bind(reply)
            .fetch_optional(&mut *tx)
            .await?
    };
    let Some(is_public) = moved else {
        tx.rollback().await?;
        return Ok(Written::Gone);
    };
    let edit_set = if overturn {
        "restored_at = now(), original_purged_at = now(), \
         original_summary = CASE WHEN item_kind = 'ticket' THEN '' END, \
         original_description = CASE WHEN item_kind = 'ticket' THEN '' END, \
         original_body = CASE WHEN item_kind = 'reply' THEN '' END"
    } else {
        "retain_from = now()"
    };
    sqlx::query(&format!("UPDATE moderation_edit SET {edit_set} WHERE {edit_key}"))
        .bind(ticket)
        .bind(reply)
        .execute(&mut *tx)
        .await?;
    // The row hashes the edited text the item held when the appeal was decided.
    let decision = if overturn { "appeal_restore" } else { "appeal_keep" };
    let decision_id = insert_decision(&mut tx, kind, ticket, reply, &item.text, user, decision, note).await?;
    let updated = sqlx::query(
        "UPDATE moderation_appeal SET status = $2, decided_at = now(), decision_id = $3 WHERE id = $1 AND status = 'open'",
    )
    .bind(appeal)
    .bind(if overturn { "overturned" } else { "upheld" })
    .bind(decision_id)
    .execute(&mut *tx)
    .await?
    .rows_affected();
    if updated == 0 {
        tx.rollback().await?;
        return Ok(Written::Gone);
    }
    tx.commit().await?;
    Ok(Written::Done(is_public))
}

// ---- What the author sees (AC-009-48) ----

/// An item's appeal state, for its author only (AC-009-48). Never the reason or a note.
#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AuthorAppeal {
    pub status: &'static str,
    /// `rejection` or `edit`, so the page picks its lines (AC-009-48 as modified by CHG-061).
    pub on: &'static str,
    pub decided_at: Option<String>,
}

/// The `appeal` Ticket Detail shows the item's author, or `None` when the item is neither `rejected` nor appealed.
/// The caller checks that the viewer is the author. It shows the appeal of the kind the item can be appealed on now
/// (an edit while it's published and edited, otherwise a rejection), or, when there's none, whether one can be filed;
/// otherwise the latest appeal that wasn't `closed` (AC-009-48, AC-009-79).
pub async fn author_appeal(
    pool: &PgPool,
    kind: Kind,
    ticket: Option<&str>,
    reply: Option<i64>,
) -> Result<Option<AuthorAppeal>, sqlx::Error> {
    let Some(f) = facts(pool, kind, ticket, reply, false).await? else { return Ok(None) };
    let on_now = if f.on_edit() { "edit" } else { "rejection" };
    let sql = format!(
        "SELECT a.status, to_char(a.decided_at AT TIME ZONE 'UTC', {ISO}), a.appeal_on FROM moderation_appeal a \
         WHERE ((a.item_kind = 'ticket' AND a.ticket_number = $1) OR (a.item_kind = 'reply' AND a.reply_id = $2)) \
           AND a.status <> 'closed' AND ($3::text IS NULL OR a.appeal_on = $3) \
         ORDER BY a.created_at DESC, a.id DESC LIMIT 1"
    );
    let row = |on: Option<&'static str>| {
        sqlx::query_as::<_, (String, Option<String>, String)>(&sql)
        .bind(if kind == Kind::Ticket { ticket } else { None })
        .bind(if kind == Kind::Reply { reply } else { None })
        .bind(on)
        .fetch_optional(pool)
    };
    let shown = |(status, decided_at, on): (String, Option<String>, String)| {
        let on = if on == "edit" { "edit" } else { "rejection" };
        let status = match status.as_str() {
            "open" => "open",
            "upheld" => "upheld",
            _ => "overturned",
        };
        AuthorAppeal { status, on, decided_at }
    };
    if let Some(r) = row(Some(on_now)).await? {
        return Ok(Some(shown(r)));
    }
    if f.moderation_status == "rejected" || f.on_edit() {
        let status = match f.appealability(kind) {
            Appealability::Available => "available",
            Appealability::Closed => "closed",
            Appealability::NotAppealable => "not_appealable",
        };
        return Ok(Some(AuthorAppeal { status, on: on_now, decided_at: None }));
    }
    Ok(row(None).await?.map(shown))
}
