//! Notifications (SPEC-014, CHG-051). A signed-in account's feed is worked out on each request from rows the site
//! already keeps: state changes and published replies by others on its tickets, and Moderators' decisions on its
//! tickets, replies and notes, from the last 30 days (AC-014-1). Only which items it has read is stored (AC-014-6).

use std::sync::Arc;

use axum::{
    body::{to_bytes, Body},
    extract::State,
    http::{header, HeaderMap, HeaderValue, StatusCode},
    response::{IntoResponse, Response},
    routing::{get, post},
    Json, Router,
};
use serde::Serialize;
use serde_json::{json, Value};
use sqlx::postgres::PgPool;

use crate::auth::Auth;

/// The most items `GET /api/notifications` returns (AC-014-2).
pub const LIST_LIMIT: i64 = 50;
/// The unread count is counted up to this (AC-014-2).
pub const COUNT_CAP: i64 = 100;
/// The most ids one `POST /api/notifications/read` may list (AC-014-4).
pub const MAX_IDS: usize = 50;
/// The most rows one `POST /api/notifications/read-all` writes (AC-014-5).
pub const READ_ALL_LIMIT: i64 = 500;
/// Request bodies over this many bytes get `413` (AC-014-4, AC-014-5).
pub const MAX_BYTES: usize = 4096;
/// The most read marks one prune batch deletes (AC-014-6).
pub const PRUNE_BATCH: i64 = 500;

const SIGNED_OUT: &str = "You're not signed in. Sign in and try again.";

/// The feed for the subject bound as `$1`, at the transaction's `now()` (AC-014-1, AC-014-11). Columns: `kind`,
/// `src_id`, `ticket_number`, `at`, `to_state`, `decision`, `item_kind`, `kind_order`, `assigned`, `by`. Every part
/// starts from the caller's own tickets, replies, held tickets or take-overs, compared with plain equality, so no
/// `system:` subject is ever a recipient.
pub const FEED: &str = "\
    SELECT 'state'::text AS kind, c.id AS src_id, c.ticket_number, c.created_at AS at, c.to_state, \
           NULL::text AS decision, NULL::text AS item_kind, 1 AS kind_order, false AS assigned, NULL::text AS by \
    FROM ticket t JOIN ticket_state_change c ON c.ticket_number = t.number \
    WHERE t.author_subject = $1 AND c.actor_subject <> $1 AND c.created_at > now() - interval '30 days' \
    UNION ALL \
    SELECT 'reply', r.id, r.ticket_number, r.created_at, NULL, NULL, NULL, 2, false, NULL \
    FROM ticket t JOIN ticket_reply r ON r.ticket_number = t.number \
    WHERE t.author_subject = $1 AND NOT r.internal AND r.moderation_status = 'published' \
      AND r.author_subject <> $1 AND r.created_at > now() - interval '30 days' \
    UNION ALL \
    SELECT 'decision', d.id, d.ticket_number, d.created_at, NULL, d.decision, 'ticket', 0, false, NULL \
    FROM ticket t JOIN moderation_decision d ON d.item_kind = 'ticket' AND d.ticket_number = t.number \
    WHERE t.author_subject = $1 AND d.created_at > now() - interval '30 days' \
    UNION ALL \
    SELECT 'decision', d.id, r.ticket_number, d.created_at, NULL, d.decision, \
           CASE WHEN r.internal THEN 'note' ELSE 'reply' END, 0, false, NULL \
    FROM ticket_reply r JOIN moderation_decision d ON d.item_kind = 'reply' AND d.reply_id = r.id \
    WHERE r.author_subject = $1 AND d.created_at > now() - interval '30 days' \
    UNION ALL \
    SELECT 'state', c.id, c.ticket_number, c.created_at, c.to_state, NULL, NULL, 1, true, \
           CASE WHEN c.actor_subject = t.author_subject THEN 'requester' ELSE 'agent' END \
    FROM ticket t JOIN ticket_state_change c ON c.ticket_number = t.number \
    WHERE t.assignee_subject = $1 AND t.author_subject <> $1 AND t.moderation_status = 'published' \
      AND c.actor_subject <> $1 AND c.created_at > now() - interval '30 days' \
      AND c.created_at > (SELECT max(a.created_at) FROM ticket_assignment_change a WHERE a.ticket_number = t.number) \
    UNION ALL \
    SELECT 'reply', r.id, r.ticket_number, r.created_at, NULL, NULL, NULL, 2, true, \
           CASE WHEN r.author_subject = t.author_subject THEN 'requester' ELSE 'agent' END \
    FROM ticket t JOIN ticket_reply r ON r.ticket_number = t.number \
    WHERE t.assignee_subject = $1 AND t.author_subject <> $1 AND t.moderation_status = 'published' \
      AND NOT r.internal AND r.moderation_status = 'published' \
      AND r.author_subject <> $1 AND r.created_at > now() - interval '30 days' \
      AND r.created_at > (SELECT max(a.created_at) FROM ticket_assignment_change a WHERE a.ticket_number = t.number) \
    UNION ALL \
    SELECT 'assignment', a.id, a.ticket_number, a.created_at, NULL, NULL, NULL, 3, false, NULL \
    FROM ticket_assignment_change a \
    WHERE a.from_subject = $1 AND a.action = 'take' AND a.actor_subject <> $1 \
      AND a.created_at > now() - interval '30 days'";

/// AC-014-2's order.
const ORDER: &str = "f.at DESC, f.kind_order, f.src_id DESC";

fn unread_feed() -> String {
    format!(
        "SELECT f.* FROM ({FEED}) f WHERE NOT EXISTS (SELECT 1 FROM notification_read n \
           WHERE n.subject = $1 AND n.item_kind = f.kind AND n.item_id = f.src_id)"
    )
}

fn no_store(mut res: Response) -> Response {
    res.headers_mut().insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    res.headers_mut().insert(header::VARY, HeaderValue::from_static("Cookie"));
    res
}

fn error(status: StatusCode, message: &'static str) -> Response {
    no_store((status, Json(json!({ "error": message }))).into_response())
}

fn unavailable(e: sqlx::Error) -> Response {
    tracing::error!(error = %e, "notifications query failed");
    error(StatusCode::INTERNAL_SERVER_ERROR, "Notifications aren't available right now. Try again in a minute.")
}

/// One item as the API returns it (AC-014-2). Fixed fields only: no name, subject, note or text.
#[derive(Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct Item {
    pub id: String,
    pub kind: String,
    pub ticket_number: String,
    pub at: String,
    pub unread: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub to_state: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub decision: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub item_kind: Option<String>,
    /// Whether it's about a ticket the caller holds (AC-014-13).
    pub assigned: bool,
    /// `requester` or `agent`, only when `assigned` (AC-014-13).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub by: Option<String>,
}

/// The unread count, capped at 100 (AC-014-2, AC-014-3).
pub async fn unread_count(pool: &PgPool, subject: &str) -> Result<i64, sqlx::Error> {
    sqlx::query_scalar(&format!("SELECT count(*) FROM (SELECT 1 FROM ({}) u LIMIT {COUNT_CAP}) x", unread_feed()))
        .bind(subject)
        .fetch_one(pool)
        .await
}

/// `GET /api/notifications` (AC-014-2).
async fn list(State(auth): State<Arc<Auth>>, headers: HeaderMap) -> Response {
    let Some(user) = auth.user_from_headers(&headers).await else {
        return error(StatusCode::UNAUTHORIZED, SIGNED_OUT);
    };
    let Ok(pool) = auth.pool() else {
        return error(StatusCode::INTERNAL_SERVER_ERROR, "Notifications aren't available right now. Try again in a minute.");
    };
    // One snapshot for the list and the count.
    let result = async {
        let mut tx = pool.begin().await?;
        sqlx::query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY").execute(&mut *tx).await?;
        let items = sqlx::query_as::<_, Item>(&format!(
            "SELECT f.kind || ':' || f.src_id AS id, f.kind, f.ticket_number, \
                    to_char(f.at AT TIME ZONE 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS\"Z\"') AS at, \
                    NOT EXISTS (SELECT 1 FROM notification_read n \
                      WHERE n.subject = $1 AND n.item_kind = f.kind AND n.item_id = f.src_id) AS unread, \
                    f.to_state, f.decision, f.item_kind, f.assigned, f.by \
             FROM ({FEED}) f ORDER BY {ORDER} LIMIT {LIST_LIMIT}"
        ))
        .bind(&user.subject)
        .fetch_all(&mut *tx)
        .await?;
        let unread: i64 =
            sqlx::query_scalar(&format!("SELECT count(*) FROM (SELECT 1 FROM ({}) u LIMIT {COUNT_CAP}) x", unread_feed()))
                .bind(&user.subject)
                .fetch_one(&mut *tx)
                .await?;
        tx.commit().await?;
        Ok::<_, sqlx::Error>((items, unread))
    }
    .await;
    match result {
        Ok((items, unread)) => no_store(Json(json!({ "items": items, "unread": unread })).into_response()),
        Err(e) => unavailable(e),
    }
}

/// `GET /api/notifications/count` (AC-014-3). Never touches `last_seen_at` (AC-002-58).
async fn count(State(auth): State<Arc<Auth>>, headers: HeaderMap) -> Response {
    // Polled in the background, so it doesn't count as activity for the idle limit (AC-002-58, AC-003-6).
    let Some(user) = auth.user_from_headers_untouched(&headers).await else {
        return error(StatusCode::UNAUTHORIZED, SIGNED_OUT);
    };
    let Ok(pool) = auth.pool() else {
        return error(StatusCode::INTERNAL_SERVER_ERROR, "Notifications aren't available right now. Try again in a minute.");
    };
    match unread_count(pool, &user.subject).await {
        Ok(unread) => no_store(Json(json!({ "unread": unread })).into_response()),
        Err(e) => unavailable(e),
    }
}

/// Whether `id` matches `^(state|reply|decision|assignment):[1-9][0-9]{0,18}$` (AC-014-4 step 4).
pub fn is_item_id(id: &str) -> bool {
    let Some((kind, n)) = id.split_once(':') else { return false };
    matches!(kind, "state" | "reply" | "decision" | "assignment")
        && (1..=19).contains(&n.len())
        && n.bytes().all(|b| b.is_ascii_digit())
        && !n.starts_with('0')
}

/// Parses `{ "ids": [...] }` with 1 to 50 well-formed ids and nothing else (AC-014-4 step 4). Ids too large for
/// a `BIGINT` match the pattern but can't be in any feed, so they're dropped here and skipped like any other.
pub fn parse_ids(bytes: &[u8]) -> Option<Vec<(String, i64)>> {
    let Value::Object(obj) = serde_json::from_slice::<Value>(bytes).ok()? else { return None };
    if obj.len() != 1 {
        return None;
    }
    let Value::Array(ids) = obj.get("ids")? else { return None };
    if ids.is_empty() || ids.len() > MAX_IDS {
        return None;
    }
    let mut out = Vec::new();
    for v in ids {
        let id = v.as_str().filter(|s| is_item_id(s))?;
        let (kind, n) = id.split_once(':')?;
        if let Ok(n) = n.parse::<i64>() {
            out.push((kind.to_owned(), n));
        }
    }
    Some(out)
}

/// What the transaction found.
enum Marked {
    Done(u64),
    SignedOut,
}

/// AC-014-4 steps 1 to 3, shared by both `POST` routes. Returns the subject and the body.
#[allow(clippy::result_large_err)]
async fn checks(auth: &Auth, headers: &HeaderMap, body: Body) -> Result<(String, axum::body::Bytes), Response> {
    if !auth.is_same_origin(headers) {
        return Err(error(StatusCode::FORBIDDEN, "Mark notifications as read from Human Help Desk itself."));
    }
    let Some(user) = auth.user_from_headers(headers).await else {
        return Err(error(StatusCode::UNAUTHORIZED, SIGNED_OUT));
    };
    let Ok(bytes) = to_bytes(body, MAX_BYTES).await else {
        return Err(error(StatusCode::PAYLOAD_TOO_LARGE, "The request is too large."));
    };
    Ok((user.subject, bytes))
}

/// Takes the account lock, re-reads the session, runs `insert` with the subject as `$1` and, when `ids` is given,
/// its kinds and ids as `$2` and `$3` (AC-014-4). It writes only the caller's rows: old marks are pruned by the
/// hourly retention run (`prune_read`), never here, so concurrent marks can't contend on other accounts' rows.
async fn mark(
    pool: &PgPool,
    subject: &str,
    insert: &str,
    ids: Option<(Vec<String>, Vec<i64>)>,
) -> Result<Marked, sqlx::Error> {
    let mut tx = pool.begin().await?;
    crate::account::lock(&mut tx, subject).await?;
    // Erasure (AC-003-45) takes the same lock and deletes the sessions.
    let signed_in: bool = sqlx::query_scalar("SELECT EXISTS (SELECT 1 FROM auth_session WHERE subject = $1)")
        .bind(subject)
        .fetch_one(&mut *tx)
        .await?;
    if !signed_in {
        return Ok(Marked::SignedOut);
    }
    let mut q = sqlx::query(insert).bind(subject);
    if let Some((kinds, ids)) = ids {
        q = q.bind(kinds).bind(ids);
    }
    let n = q.execute(&mut *tx).await?.rows_affected();
    tx.commit().await?;
    Ok(Marked::Done(n))
}

fn marked(result: Result<Marked, sqlx::Error>) -> Response {
    match result {
        Ok(Marked::Done(n)) => {
            tracing::info!(marked = n, "notifications marked read");
            no_store(Json(json!({ "marked": n })).into_response())
        }
        Ok(Marked::SignedOut) => error(StatusCode::UNAUTHORIZED, SIGNED_OUT),
        Err(e) => unavailable(e),
    }
}

/// `POST /api/notifications/read` (AC-014-4).
async fn read(State(auth): State<Arc<Auth>>, headers: HeaderMap, body: Body) -> Response {
    let (subject, bytes) = match checks(&auth, &headers, body).await {
        Ok(v) => v,
        Err(res) => return res,
    };
    let Some(ids) = parse_ids(&bytes) else {
        return error(StatusCode::BAD_REQUEST, "Send the notifications as a JSON object with only ids.");
    };
    let Ok(pool) = auth.pool() else {
        return error(StatusCode::INTERNAL_SERVER_ERROR, "Notifications aren't available right now. Try again in a minute.");
    };
    let (kinds, ids): (Vec<String>, Vec<i64>) = ids.into_iter().unzip();
    let insert = format!(
        "INSERT INTO notification_read (subject, item_kind, item_id) \
         SELECT DISTINCT $1, f.kind, f.src_id FROM ({FEED}) f \
         JOIN unnest($2::text[], $3::bigint[]) AS u(kind, id) ON u.kind = f.kind AND u.id = f.src_id \
         ON CONFLICT DO NOTHING"
    );
    marked(mark(pool, &subject, &insert, Some((kinds, ids))).await)
}

/// `POST /api/notifications/read-all` (AC-014-5). Any body up to 4 KiB is ignored.
async fn read_all(State(auth): State<Arc<Auth>>, headers: HeaderMap, body: Body) -> Response {
    let subject = match checks(&auth, &headers, body).await {
        Ok((s, _)) => s,
        Err(res) => return res,
    };
    let Ok(pool) = auth.pool() else {
        return error(StatusCode::INTERNAL_SERVER_ERROR, "Notifications aren't available right now. Try again in a minute.");
    };
    let insert = format!(
        "INSERT INTO notification_read (subject, item_kind, item_id) \
         SELECT $1, f.kind, f.src_id FROM ({}) f ORDER BY {ORDER} LIMIT {READ_ALL_LIMIT} \
         ON CONFLICT DO NOTHING",
        unread_feed()
    );
    marked(mark(pool, &subject, &insert, None).await)
}

/// Deletes every read mark with `read_at` more than 30 days ago, of any account (AC-014-6). Each batch of up to
/// `PRUNE_BATCH` rows is its own transaction and skips rows another transaction holds, so it never waits on a
/// mark request or a second replica's prune; it loops until a batch comes back short. Returns how many it deleted.
pub async fn prune_read(pool: &PgPool) -> Result<u64, sqlx::Error> {
    let sql = format!(
        "DELETE FROM notification_read WHERE ctid IN (SELECT ctid FROM notification_read \
          WHERE read_at < now() - interval '30 days' LIMIT {PRUNE_BATCH} FOR UPDATE SKIP LOCKED) \
          AND read_at < now() - interval '30 days'"
    );
    let mut total = 0;
    loop {
        let n = sqlx::query(&sql).execute(pool).await?.rows_affected();
        total += n;
        if n < PRUNE_BATCH as u64 {
            return Ok(total);
        }
    }
}

pub fn router(auth: Arc<Auth>) -> Router {
    Router::new()
        .route("/api/notifications", get(list))
        .route("/api/notifications/count", get(count))
        .route("/api/notifications/read", post(read))
        .route("/api/notifications/read-all", post(read_all))
        .with_state(auth)
}

#[cfg(test)]
mod tests;
