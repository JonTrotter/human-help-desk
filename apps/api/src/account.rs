//! Account deletion and data export (SPEC-003, CHG-033, AC-003-39 to AC-003-48). Every column that holds an
//! account's subject is in `registry`; `export` reads them all and `erase` removes or anonymizes them all.

use std::sync::Arc;

use axum::{
    body::{to_bytes, Body},
    extract::State,
    http::{header, HeaderMap, HeaderValue, StatusCode},
    response::{IntoResponse, Response},
    Json,
};
use serde::{Deserialize, Serialize};
use sqlx::postgres::PgPool;

use crate::auth::{cookie, hash, json_error, not_signed_in, set_cookie, Auth, SESSION_COOKIE};

pub mod cli;
pub mod erase;
pub mod export;
pub mod registry;

/// The one subject every deleted account's remaining rows carry (AC-003-45). No ID token can claim it (AC-003-47).
pub const DELETED_SUBJECT: &str = "system:deleted";
/// Bodies over 1 KiB are `413` (AC-003-40, AC-003-44).
const MAX_BODY_BYTES: usize = 1024;
/// Exports per account per hour (AC-003-40).
pub const EXPORTS_PER_HOUR: i64 = 3;
/// The confirmation phrase (AC-003-44).
pub const CONFIRM_PHRASE: &str = "delete my account";
/// An open deletion older than this is logged by the hourly retention task (AC-003-48).
pub const DELETION_WARN_DAYS: i32 = 7;

/// The per-account advisory lock AC-003-32 takes, shared by deletion (AC-003-44) and completion (AC-003-48).
pub async fn lock(tx: &mut sqlx::Transaction<'_, sqlx::Postgres>, subject: &str) -> Result<(), sqlx::Error> {
    sqlx::query("SELECT pg_advisory_xact_lock(hashtextextended('account_type:' || $1, 0))")
        .bind(subject)
        .execute(&mut **tx)
        .await
        .map(|_| ())
}

fn no_store(mut res: Response) -> Response {
    res.headers_mut().insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    res
}

enum Recorded {
    Done(i64),
    Limited { retry_after: i64 },
}

/// The 3-an-hour limit, the row, and the 1-hour prune, in one transaction under the account's lock (AC-003-40).
async fn record_export(pool: &PgPool, subject: &str) -> Result<Recorded, sqlx::Error> {
    let mut tx = pool.begin().await?;
    lock(&mut tx, subject).await?;
    let oldest: Option<f64> = sqlx::query_scalar(
        "SELECT EXTRACT(EPOCH FROM (created_at + interval '1 hour' - now()))::float8 FROM account_export \
         WHERE subject = $1 AND created_at > now() - interval '1 hour' ORDER BY created_at DESC OFFSET $2 LIMIT 1",
    )
    .bind(subject)
    .bind(EXPORTS_PER_HOUR - 1)
    .fetch_optional(&mut *tx)
    .await?;
    if let Some(secs) = oldest {
        tx.commit().await?;
        return Ok(Recorded::Limited { retry_after: secs.ceil() as i64 });
    }
    let id: i64 = sqlx::query_scalar("INSERT INTO account_export (subject) VALUES ($1) RETURNING id")
        .bind(subject)
        .fetch_one(&mut *tx)
        .await?;
    sqlx::query("DELETE FROM account_export WHERE created_at <= now() - interval '1 hour'").execute(&mut *tx).await?;
    tx.commit().await?;
    Ok(Recorded::Done(id))
}

/// `POST /api/me/export` (AC-003-40). Checks run in the spec's order: session, origin, body size, limit.
pub async fn export_route(State(auth): State<Arc<Auth>>, headers: HeaderMap, body: Body) -> Response {
    let Some(user) = auth.user_from_headers(&headers).await else { return not_signed_in() };
    if !auth.is_same_origin(&headers) {
        return json_error(StatusCode::FORBIDDEN, "Download your data from Human Help Desk itself.");
    }
    if to_bytes(body, MAX_BODY_BYTES).await.is_err() {
        return json_error(StatusCode::PAYLOAD_TOO_LARGE, "We couldn't prepare your data. Try again.");
    }
    let Ok(pool) = auth.pool() else { return not_signed_in() };
    let unavailable = || json_error(StatusCode::SERVICE_UNAVAILABLE, "We couldn't prepare your data. Try again.");
    let id = match record_export(pool, &user.subject).await {
        Ok(Recorded::Done(id)) => id,
        Ok(Recorded::Limited { retry_after }) => {
            let mut res = json_error(
                StatusCode::TOO_MANY_REQUESTS,
                "You can download your data 3 times an hour. Try again later.",
            );
            res.headers_mut().insert(header::RETRY_AFTER, HeaderValue::from(retry_after.max(1)));
            return res;
        }
        Err(e) => {
            tracing::error!(error = %e, "export failed");
            return unavailable();
        }
    };
    let session_hash = cookie(&headers, SESSION_COOKIE).map(hash).unwrap_or_default();
    let doc = match export::build(pool, &user, &session_hash).await {
        Ok(doc) => doc,
        Err(e) => {
            tracing::error!(error = %e, "export failed");
            return unavailable();
        }
    };
    // The row's ID only: never the name, email or subject (AC-003-40).
    tracing::info!(id, "data exported");
    let date = doc["exportedAt"].as_str().and_then(|s| s.get(..10)).unwrap_or("export").to_owned();
    let mut res = no_store(Json(doc).into_response());
    let h = res.headers_mut();
    h.insert(header::CONTENT_TYPE, HeaderValue::from_static("application/json; charset=utf-8"));
    h.insert(header::X_CONTENT_TYPE_OPTIONS, HeaderValue::from_static("nosniff"));
    if let Ok(v) = HeaderValue::from_str(&format!("attachment; filename=\"human-help-desk-data-{date}.json\"")) {
        h.insert(header::CONTENT_DISPOSITION, v);
    }
    res
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct DeletionBody {
    confirm: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct DeletionResponse {
    request_id: String,
    end_session_url: String,
}

#[derive(Serialize)]
struct ReauthError {
    error: &'static str,
    code: &'static str,
}

fn is_json(headers: &HeaderMap) -> bool {
    let Some(value) = headers.get(header::CONTENT_TYPE).and_then(|v| v.to_str().ok()) else { return false };
    value.split(';').next().unwrap_or_default().trim().eq_ignore_ascii_case("application/json")
}

/// Inserts the request (or finds the open one) and erases, under the account's lock (AC-003-44).
async fn request_deletion(pool: &PgPool, subject: &str) -> Result<(i64, Option<erase::Counts>), sqlx::Error> {
    let mut tx = pool.begin().await?;
    lock(&mut tx, subject).await?;
    let open: Option<i64> =
        sqlx::query_scalar("SELECT id FROM account_deletion WHERE subject = $1 AND completed_at IS NULL")
            .bind(subject)
            .fetch_optional(&mut *tx)
            .await?;
    if let Some(id) = open {
        tx.commit().await?;
        return Ok((id, None));
    }
    let id: i64 = sqlx::query_scalar("INSERT INTO account_deletion (subject) VALUES ($1) RETURNING id")
        .bind(subject)
        .fetch_one(&mut *tx)
        .await?;
    let counts = erase::erase(&mut tx, subject).await?;
    tx.commit().await?;
    Ok((id, Some(counts)))
}

/// `POST /api/me/deletion` (AC-003-44). Checks run in the spec's order and the first match wins.
pub async fn deletion_route(State(auth): State<Arc<Auth>>, headers: HeaderMap, body: Body) -> Response {
    let Some(user) = auth.user_from_headers(&headers).await else { return not_signed_in() };
    if !auth.is_same_origin(&headers) {
        return json_error(StatusCode::FORBIDDEN, "Delete your account from Human Help Desk itself.");
    }
    const CONFIRM: &str = "Type delete my account to confirm.";
    if !is_json(&headers) {
        return json_error(StatusCode::UNSUPPORTED_MEDIA_TYPE, CONFIRM);
    }
    let Ok(bytes) = to_bytes(body, MAX_BODY_BYTES).await else {
        return json_error(StatusCode::PAYLOAD_TOO_LARGE, CONFIRM);
    };
    match serde_json::from_slice::<DeletionBody>(&bytes) {
        Ok(b) if b.confirm == CONFIRM_PHRASE => {}
        _ => return json_error(StatusCode::BAD_REQUEST, CONFIRM),
    }
    if user.roles.iter().any(|r| r == "moderator" || r == "admin") {
        return json_error(StatusCode::CONFLICT, "Moderator and Admin accounts are removed by an administrator.");
    }
    if !user.signed_in_recently {
        let body = ReauthError { error: "Sign in again to delete your account.", code: "reauth_required" };
        return no_store((StatusCode::FORBIDDEN, Json(body)).into_response());
    }
    let Ok(pool) = auth.pool() else { return not_signed_in() };
    // The ID token is read before erasing, which deletes the session.
    let id_token: Option<String> = match cookie(&headers, SESSION_COOKIE) {
        Some(id) => sqlx::query_scalar("SELECT id_token FROM auth_session WHERE id_hash = $1")
            .bind(hash(id))
            .fetch_optional(pool)
            .await
            .ok()
            .flatten(),
        None => None,
    };
    let (id, counts) = match request_deletion(pool, &user.subject).await {
        Ok(r) => r,
        Err(e) => {
            tracing::error!(error = %e, "account deletion failed");
            return json_error(StatusCode::SERVICE_UNAVAILABLE, "We couldn't delete your account. Try again.");
        }
    };
    if let Some(counts) = counts {
        // The request's ID and counts only: never the name, email or subject (AC-003-44).
        tracing::info!(id, counts = ?counts, "account deleted");
    }
    let end_session_url = match id_token {
        Some(t) => auth.end_session_url_for(&t).await,
        None => "/".into(),
    };
    let mut res = no_store(Json(DeletionResponse { request_id: id.to_string(), end_session_url }).into_response());
    res.headers_mut().append(header::SET_COOKIE, set_cookie(SESSION_COOKIE, "", "/", 0, auth.secure()));
    res
}

/// The hourly warning (AC-003-48): open requests more than 7 days old.
pub async fn warn_waiting(pool: &PgPool) -> Result<(), sqlx::Error> {
    let (count, oldest): (i64, Option<i32>) = sqlx::query_as(
        "SELECT count(*) FILTER (WHERE requested_at < now() - make_interval(days => $1)), \
                (EXTRACT(DAY FROM now() - min(requested_at)))::int \
         FROM account_deletion WHERE completed_at IS NULL",
    )
    .bind(DELETION_WARN_DAYS)
    .fetch_one(pool)
    .await?;
    if count > 0 {
        tracing::warn!(count, oldest_days = oldest.unwrap_or_default(), "account deletions waiting");
    }
    Ok(())
}

