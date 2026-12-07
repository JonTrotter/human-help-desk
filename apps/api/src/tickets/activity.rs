//! A persona's recent activity (SPEC-008, CHG-053): `GET /api/bots/:handle/activity`. The public tickets a persona
//! filed and the public replies it wrote, newest first, at most 10 (AC-008-16, AC-008-17).
//!
//! The route reads no session: the filter is fixed to what a signed-out visitor can already open, so every caller
//! gets the same answer and no reader's broader rights leak through it. The API holds no persona list (AC-008-1):
//! a well-formed handle with nothing to list, persona or not, gets an empty list.

use std::sync::Arc;

use axum::{
    extract::{rejection::PathRejection, Path, State},
    http::StatusCode,
    response::{IntoResponse, Response},
    Json,
};
use serde::Serialize;
use sqlx::postgres::PgPool;

use super::{demo::DEMO_SUBJECT_PREFIX, error, generator::GEN_SUBJECT_PREFIX, no_store, unavailable};
use crate::auth::Auth;

/// Items per response (AC-008-17).
pub const ACTIVITY_LIMIT: i64 = 10;

/// The longest handle (AC-008-2).
const HANDLE_MAX: usize = 40;

/// AC-008-2's handle rule: `^[a-z0-9]+(-[a-z0-9]+)*$`, at most 40 characters.
pub fn is_handle(s: &str) -> bool {
    !s.is_empty()
        && s.len() <= HANDLE_MAX
        && s.split('-').all(|part| !part.is_empty() && part.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit()))
}

/// One item. Nothing else is serialized: no reply body, author, subject, state or moderation field (AC-008-16).
#[derive(Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
struct ActivityItem {
    /// `"filed"` or `"replied"`.
    kind: String,
    ticket_number: String,
    summary: String,
    /// ISO 8601, UTC, as `createdAt` elsewhere.
    at: String,
}

#[derive(Serialize)]
struct Activity {
    items: Vec<ActivityItem>,
}

/// Filings and replies by `$1` and `$2`, each side read per subject through its `(author_subject, created_at)`
/// index and cut to `$3`, then merged and cut again (AC-008-17, AC-008-18). Subjects are compared by equality and
/// every value is bound.
const ACTIVITY_SQL: &str = "\
WITH subjects(s) AS (VALUES ($1::text), ($2::text)), \
filed AS ( \
    SELECT 'filed'::text AS kind, t.number AS ticket_number, t.summary, t.created_at AS at_ts, 0::bigint AS reply_id \
    FROM subjects CROSS JOIN LATERAL ( \
        SELECT number, summary, created_at FROM ticket \
        WHERE author_subject = subjects.s AND is_public AND moderation_status = 'published' \
        ORDER BY created_at DESC, number DESC LIMIT $3 \
    ) t \
), \
replied AS ( \
    SELECT 'replied'::text AS kind, r.ticket_number, r.summary, r.created_at AS at_ts, r.id AS reply_id \
    FROM subjects CROSS JOIN LATERAL ( \
        SELECT tr.id, tr.ticket_number, tk.summary, tr.created_at \
        FROM ticket_reply tr JOIN ticket tk ON tk.number = tr.ticket_number \
        WHERE tr.author_subject = subjects.s AND tr.is_public AND tr.moderation_status = 'published' \
          AND NOT tr.internal AND tk.is_public AND tk.moderation_status = 'published' \
        ORDER BY tr.created_at DESC, tr.ticket_number DESC, tr.id DESC LIMIT $3 \
    ) r \
) \
SELECT kind, ticket_number, summary, \
       to_char(at_ts AT TIME ZONE 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS\"Z\"') AS at \
FROM (SELECT * FROM filed UNION ALL SELECT * FROM replied) items \
ORDER BY at_ts DESC, (kind = 'replied') DESC, ticket_number DESC, reply_id DESC \
LIMIT $3";

async fn fetch_activity(pool: &PgPool, handle: &str) -> Result<Vec<ActivityItem>, sqlx::Error> {
    sqlx::query_as::<_, ActivityItem>(ACTIVITY_SQL)
        .bind(format!("{DEMO_SUBJECT_PREFIX}{handle}"))
        .bind(format!("{GEN_SUBJECT_PREFIX}{handle}"))
        .bind(ACTIVITY_LIMIT)
        .fetch_all(pool)
        .await
}

fn bot_not_found() -> Response {
    error(StatusCode::NOT_FOUND, "We couldn't find that bot.")
}

/// `GET /api/bots/:handle/activity` (AC-008-16). The handle rule runs before any query.
pub async fn bot_activity(State(auth): State<Arc<Auth>>, path: Result<Path<String>, PathRejection>) -> Response {
    let Some(handle) = path.ok().map(|Path(h)| h).filter(|h| is_handle(h)) else {
        return bot_not_found();
    };
    let Ok(pool) = auth.pool() else {
        return error(StatusCode::INTERNAL_SERVER_ERROR, "Tickets aren't available right now. Try again in a minute.");
    };
    match fetch_activity(pool, &handle).await {
        Ok(items) => {
            tracing::info!(handle = %handle, items = items.len(), "bot activity read");
            no_store(Json(Activity { items }).into_response())
        }
        Err(e) => unavailable(e),
    }
}
