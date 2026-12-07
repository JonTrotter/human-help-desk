//! The account type (SPEC-003, CHG-032): each person chooses User or Agent (`employee`) at first sign-in and can
//! change it later. The choice lives in the app's own `account_type` table, never in Keycloak (Q372), and is
//! merged into the session's roles on every request by `effective_roles`. Nothing here can ever add `moderator`
//! or `admin` (AC-003-29, AC-003-30).

use std::sync::Arc;

use axum::{
    body::{to_bytes, Body},
    extract::State,
    http::{header, HeaderMap, HeaderValue, StatusCode},
    response::{IntoResponse, Response},
    Json,
};
use serde::Deserialize;
use sqlx::postgres::PgPool;

use super::{json_error, not_signed_in, Auth, CurrentUser};

/// The only values a person can choose (AC-003-29). Each is also the role it adds.
pub const ACCOUNT_TYPES: [&str; 2] = ["user", "employee"];
/// At most this many stored changes per account in 24 hours, the first choice included (AC-003-33).
pub const MAX_CHANGES_PER_DAY: i64 = 5;
/// Bodies over 1 KiB are `413` (AC-003-33).
const MAX_BODY_BYTES: usize = 1024;
/// Change rows older than this are deleted on each stored change (AC-003-34).
pub const RETENTION_DAYS: i32 = 90;

/// The roles an account holds for a request (AC-003-30): the ID token's roles, as the session stored them, plus
/// the chosen type's role if the token didn't carry it. It never adds `moderator` or `admin`, never removes a
/// token role, and adds nothing when no type is chosen. While an Admin has turned Agent off (`revoked`), a chosen
/// `employee` adds nothing; a token's `employee` is kept, as every token role is (AC-003-56).
pub fn effective_roles(token_roles: &[String], chosen: Option<&str>, revoked: bool) -> Vec<String> {
    let mut roles = token_roles.to_vec();
    let chosen = chosen.filter(|c| !(revoked && *c == "employee"));
    if let Some(role) = chosen.and_then(|c| ACCOUNT_TYPES.into_iter().find(|t| *t == c)) {
        if !roles.iter().any(|r| r == role) {
            roles.push(role.to_owned());
        }
    }
    roles
}

/// The ID token carried `employee`: an Admin made this account an Employee in Keycloak, so the choice is locked
/// (AC-003-7, AC-003-33).
pub fn locked(token_roles: &[String]) -> bool {
    token_roles.iter().any(|r| r == "employee")
}

/// Whether a fresh session should be asked to choose first (AC-003-31): no choice stored, and the token carries
/// none of `employee`, `moderator` and `admin`.
pub async fn needs_choice(pool: &PgPool, subject: &str, token_roles: &[String]) -> Result<bool, sqlx::Error> {
    if token_roles.iter().any(|r| matches!(r.as_str(), "employee" | "moderator" | "admin")) {
        return Ok(false);
    }
    let chosen: Option<String> = sqlx::query_scalar("SELECT account_type FROM account_type WHERE subject = $1")
        .bind(subject)
        .fetch_optional(pool)
        .await?;
    Ok(chosen.is_none())
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct AccountTypeBody {
    #[serde(rename = "accountType")]
    account_type: String,
}

pub(crate) fn is_json(headers: &HeaderMap) -> bool {
    let Some(value) = headers.get(header::CONTENT_TYPE).and_then(|v| v.to_str().ok()) else { return false };
    value.split(';').next().unwrap_or_default().trim().eq_ignore_ascii_case("application/json")
}

fn choose_error() -> Response {
    json_error(StatusCode::BAD_REQUEST, "Choose User or Agent.")
}

/// `POST /api/me/account-type` (AC-003-32, AC-003-33, AC-003-34). Checks run in the spec's order and the first
/// match wins: session, origin, body, lock, then the no-op case, then the daily limit.
pub async fn set_account_type(State(auth): State<Arc<Auth>>, headers: HeaderMap, body: Body) -> Response {
    let Some(user) = auth.user_from_headers(&headers).await else { return not_signed_in() };
    if !auth.is_same_origin(&headers) {
        return json_error(StatusCode::FORBIDDEN, "Change your account type from Human Help Desk itself.");
    }
    if !is_json(&headers) {
        return json_error(StatusCode::UNSUPPORTED_MEDIA_TYPE, "Choose User or Agent.");
    }
    let Ok(bytes) = to_bytes(body, MAX_BODY_BYTES).await else {
        return json_error(StatusCode::PAYLOAD_TOO_LARGE, "Choose User or Agent.");
    };
    let Ok(AccountTypeBody { account_type }) = serde_json::from_slice::<AccountTypeBody>(&bytes) else { return choose_error() };
    let Some(to) = ACCOUNT_TYPES.into_iter().find(|t| *t == account_type) else { return choose_error() };
    if user.account_type_locked {
        return json_error(StatusCode::CONFLICT, "An administrator made you an Agent, so you can't change your account type here.");
    }
    if to == "employee" && user.agent_revoked {
        return json_error(StatusCode::CONFLICT, AGENT_REVOKED);
    }
    let Ok(pool) = auth.pool() else { return not_signed_in() };
    match store(pool, &user.subject, to).await {
        Ok(Stored::Done) => {}
        Ok(Stored::Revoked) => return json_error(StatusCode::CONFLICT, AGENT_REVOKED),
        Ok(Stored::Limited { retry_after }) => {
            let mut res = json_error(
                StatusCode::TOO_MANY_REQUESTS,
                "You've changed your account type 5 times today. Try again later.",
            );
            res.headers_mut().insert(header::RETRY_AFTER, HeaderValue::from(retry_after.max(1)));
            return res;
        }
        Err(e) => {
            tracing::error!(error = %e, "account type change failed");
            return json_error(StatusCode::SERVICE_UNAVAILABLE, "We couldn't save your account type. Try again.");
        }
    }
    // Re-read the session so the body shows the roles the next request will get (AC-003-32).
    let user: CurrentUser = match auth.user_from_headers(&headers).await {
        Some(u) => u,
        None => return not_signed_in(),
    };
    let mut res = Json(user).into_response();
    res.headers_mut().insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    res
}

enum Stored {
    /// Stored, or nothing to store because it's the current choice.
    Done,
    Limited { retry_after: i64 },
    /// Agent was turned off while this request waited for the lock (AC-003-56, AC-003-58).
    Revoked,
}

/// The `409` for choosing Agent while an Admin has turned it off (AC-003-56).
pub const AGENT_REVOKED: &str = "An administrator turned off Agent for your account.";

/// One transaction under a per-account advisory lock (AC-003-32): the no-op check, the limit, the upsert, the
/// change row, and the 90-day prune (AC-003-34).
async fn store(pool: &PgPool, subject: &str, to: &str) -> Result<Stored, sqlx::Error> {
    let mut tx = pool.begin().await?;
    sqlx::query("SELECT pg_advisory_xact_lock(hashtextextended('account_type:' || $1, 0))")
        .bind(subject)
        .execute(&mut *tx)
        .await?;
    let from: Option<String> = sqlx::query_scalar("SELECT account_type FROM account_type WHERE subject = $1")
        .bind(subject)
        .fetch_optional(&mut *tx)
        .await?;
    if from.as_deref() == Some(to) {
        tx.commit().await?;
        return Ok(Stored::Done);
    }
    // Re-checked under the lock, so a revoke can't interleave with a switch to Agent (AC-003-58).
    if to == "employee" {
        let revoked: bool = sqlx::query_scalar("SELECT EXISTS (SELECT 1 FROM agent_revocation WHERE subject = $1)")
            .bind(subject)
            .fetch_one(&mut *tx)
            .await?;
        if revoked {
            tx.commit().await?;
            return Ok(Stored::Revoked);
        }
    }
    // The 5th most recent change in the last 24 hours, if there are 5: until it's 24 hours old, no more.
    let fifth: Option<f64> = sqlx::query_scalar(
        "SELECT EXTRACT(EPOCH FROM (changed_at + interval '24 hours' - now()))::float8 FROM account_type_change \
         WHERE subject = $1 AND changed_at > now() - interval '24 hours' \
         ORDER BY changed_at DESC OFFSET $2 LIMIT 1",
    )
    .bind(subject)
    .bind(MAX_CHANGES_PER_DAY - 1)
    .fetch_optional(&mut *tx)
    .await?;
    if let Some(secs) = fifth {
        tx.commit().await?;
        return Ok(Stored::Limited { retry_after: secs.ceil() as i64 });
    }
    sqlx::query(
        "INSERT INTO account_type (subject, account_type, updated_at) VALUES ($1, $2, now()) \
         ON CONFLICT (subject) DO UPDATE SET account_type = EXCLUDED.account_type, updated_at = now()",
    )
    .bind(subject)
    .bind(to)
    .execute(&mut *tx)
    .await?;
    let id: i64 = sqlx::query_scalar(
        "INSERT INTO account_type_change (subject, from_type, to_type) VALUES ($1, $2, $3) RETURNING id",
    )
    .bind(subject)
    .bind(from.as_deref())
    .bind(to)
    .fetch_one(&mut *tx)
    .await?;
    sqlx::query("DELETE FROM account_type_change WHERE changed_at <= now() - make_interval(days => $1)")
        .bind(RETENTION_DAYS)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    // No name, email or subject (AC-003-34).
    tracing::info!(from = from.as_deref().unwrap_or("none"), to, id, "account type changed");
    Ok(Stored::Done)
}
