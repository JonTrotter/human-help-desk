//! Agent access for Admins (SPEC-003, CHG-047): list Agents and accounts with Agent turned off, turn Agent off
//! for an account, and lift that. Accounts are named by `account_type.id` only; no response carries a subject or
//! an email (AC-003-57). Nothing here touches Keycloak or a token role (AC-003-29, AC-003-56).

use std::sync::Arc;

use axum::{
    body::{to_bytes, Body},
    extract::{RawQuery, State},
    http::{header, HeaderMap, HeaderValue, StatusCode},
    response::{IntoResponse, Response},
    Json,
};
use serde::{Deserialize, Serialize};
use sqlx::postgres::PgPool;

use super::{account_type, json_error, not_signed_in, Auth, CurrentUser, SESSION_ABSOLUTE_SECS, SESSION_IDLE_SECS};

/// Items per page (AC-003-57).
pub const PAGE_SIZE: i64 = 50;
/// Bodies over 4 KiB are `413` (AC-003-58).
const MAX_BODY_BYTES: usize = 4096;
/// The longest reason, after trimming (AC-003-55, AC-003-58).
pub const MAX_REASON_CHARS: usize = 500;
const MAX_Q_CHARS: usize = 100;
const MAX_PAGE: i64 = 1000;

const NOT_ADMIN: &str = "Only Admins can manage Agent access.";
const UNAVAILABLE: &str = "We couldn't change Agent access. Try again.";

fn no_store(mut res: Response) -> Response {
    res.headers_mut().insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    res.headers_mut().insert(header::VARY, HeaderValue::from_static("Cookie"));
    res
}

/// The name of the account's most recently seen unexpired session (AC-003-57). `$1` and `$2` are the session
/// lifetimes; `a` is the `account_type` row.
const SESSION_NAME_SQL: &str = "(SELECT nullif(s.name, '') FROM auth_session s WHERE s.subject = a.subject \
   AND s.created_at > now() - make_interval(secs => $1) AND s.last_seen_at > now() - make_interval(secs => $2) \
   ORDER BY s.last_seen_at DESC LIMIT 1)";

/// The non-empty `author_name` of the account's newest ticket, reply, KB revision or appeal (AC-003-57).
const CONTENT_NAME_SQL: &str = "(SELECT x.n FROM (\
     SELECT author_name AS n, created_at AS c FROM ticket WHERE author_subject = a.subject AND author_name <> '' \
     UNION ALL SELECT author_name, created_at FROM ticket_reply WHERE author_subject = a.subject AND author_name <> '' \
     UNION ALL SELECT author_name, created_at FROM kb_revision WHERE author_subject = a.subject AND author_name <> '' \
     UNION ALL SELECT author_name, created_at FROM moderation_appeal WHERE author_subject = a.subject AND author_name <> '' \
   ) x ORDER BY x.c DESC LIMIT 1)";

/// Wraps a per-account query that selects `sn` (session name) and `cn` (content name). `name` is the session's
/// name, else the content's (AC-003-57). `posts_as` is the content's name when both exist and differ, so a copied
/// display name can't hide who wrote the content (AC-003-64, Q491). `q` matches either name.
fn named(inner: &str) -> String {
    format!(
        "SELECT * FROM (SELECT r.*, coalesce(r.sn, r.cn) AS name, \
           CASE WHEN r.sn IS NOT NULL AND r.cn IS NOT NULL AND r.cn <> r.sn THEN r.cn END AS posts_as \
         FROM ({inner}) r) i \
         WHERE ($3::text IS NULL OR i.name ILIKE $3 ESCAPE '\\' OR i.posts_as ILIKE $3 ESCAPE '\\')"
    )
}

#[derive(Debug, PartialEq, Eq)]
pub struct ListQuery {
    pub revoked: bool,
    pub q: Option<String>,
    pub page: i64,
}

/// Parses `status`, `q` and `page` (AC-003-57), with the spec's messages in its order.
pub fn parse_query(raw: Option<&str>) -> Result<ListQuery, &'static str> {
    let pairs: Vec<(String, String)> = match raw {
        Some(raw) if !raw.is_empty() => reqwest::Url::parse(&format!("http://x/?{raw}"))
            .map(|u| u.query_pairs().into_owned().collect())
            .unwrap_or_default(),
        _ => Vec::new(),
    };
    let all = |k: &str| pairs.iter().filter(|(n, _)| n == k).map(|(_, v)| v.as_str()).collect::<Vec<_>>();
    let (status, q, page) = (all("status"), all("q"), all("page"));
    let revoked = match status.first().copied() {
        None | Some("agents") => false,
        Some("revoked") => true,
        Some(_) => return Err("Show agents or revoked."),
    };
    let q = q.first().map(|v| v.trim().to_owned());
    if q.as_ref().is_some_and(|v| v.chars().count() > MAX_Q_CHARS) {
        return Err("Filter by up to 100 characters.");
    }
    let page = match page.first() {
        None => 1,
        Some(p) => match p.parse::<i64>() {
            Ok(n) if p.bytes().all(|b| b.is_ascii_digit()) && (1..=MAX_PAGE).contains(&n) => n,
            _ => return Err("Page must be a whole number from 1 to 1000."),
        },
    };
    if status.len() > 1 || all("q").len() > 1 || all("page").len() > 1 {
        return Err("Send each of status, q and page at most once.");
    }
    Ok(ListQuery { revoked, q: q.filter(|v| !v.is_empty()), page })
}

/// `q` as a literal `ILIKE` pattern: `\`, `%` and `_` escaped, wrapped in `%` (AC-003-57).
pub fn like_pattern(q: &str) -> String {
    let mut out = String::from("%");
    for c in q.chars() {
        if matches!(c, '\\' | '%' | '_') {
            out.push('\\');
        }
        out.push(c);
    }
    out.push('%');
    out
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Item {
    id: i64,
    name: Option<String>,
    /// The newest content's author name, only when it differs from a session's `name` (AC-003-64).
    #[serde(skip_serializing_if = "Option::is_none")]
    posts_as: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    agent_since: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    reason: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    revoked_at: Option<String>,
    /// Only on the revoked list; `null` for a deleted Admin (AC-003-46).
    #[serde(skip_serializing_if = "Option::is_none")]
    revoked_by: Option<Option<String>>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Page {
    items: Vec<Item>,
    total: i64,
    page: i64,
    page_size: i64,
}

fn ts(expr: &str) -> String {
    format!("to_char(({expr}) AT TIME ZONE 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS\"Z\"')")
}

async fn fetch(pool: &PgPool, admin: &str, q: &ListQuery) -> Result<Page, sqlx::Error> {
    let pattern = q.q.as_deref().map(like_pattern);
    let sql = if q.revoked {
        named(&format!(
            "SELECT a.id, {sn} AS sn, {cn} AS cn, NULL::text AS agent_since, v.reason, {ra} AS revoked_at, \
               CASE WHEN v.revoked_by_subject = '{deleted}' THEN NULL ELSE v.revoked_by_name END AS revoked_by_name, \
               v.revoked_at AS o1, a.id AS o2 \
             FROM account_type a JOIN agent_revocation v ON v.subject = a.subject",
            sn = SESSION_NAME_SQL,
            cn = CONTENT_NAME_SQL,
            ra = ts("v.revoked_at"),
            deleted = crate::account::DELETED_SUBJECT,
        ))
    } else {
        named(&format!(
            "SELECT a.id, {sn} AS sn, {cn} AS cn, {since} AS agent_since, NULL::text AS reason, \
               NULL::text AS revoked_at, NULL::text AS revoked_by_name, a.updated_at AS o1, a.id AS o2 \
             FROM account_type a WHERE a.account_type = 'employee' AND a.subject <> $4 \
               AND NOT EXISTS (SELECT 1 FROM agent_revocation v WHERE v.subject = a.subject)",
            sn = SESSION_NAME_SQL,
            cn = CONTENT_NAME_SQL,
            since = ts("a.updated_at"),
        ))
    };
    let page_sql = format!(
        "SELECT id, name, agent_since, reason, revoked_at, revoked_by_name, posts_as FROM ({sql}) f \
         ORDER BY o1 DESC, o2 DESC LIMIT $5 OFFSET $6"
    );
    // `total` counts after `q`, also past the last page (AC-003-57).
    let count_sql = format!("SELECT count(*) FROM ({sql}) f WHERE $5::bigint > 0 AND $6::bigint >= 0");
    type Row = (i64, Option<String>, Option<String>, Option<String>, Option<String>, Option<String>, Option<String>);
    let bind = |sql| {
        sqlx::query(sql)
            .bind(SESSION_ABSOLUTE_SECS as f64)
            .bind(SESSION_IDLE_SECS as f64)
            .bind(pattern.clone())
            .bind(admin.to_owned())
            .bind(PAGE_SIZE)
            .bind((q.page - 1) * PAGE_SIZE)
    };
    use sqlx::Row as _;
    let rows: Vec<Row> = bind(&page_sql)
        .fetch_all(pool)
        .await?
        .iter()
        .map(|r| Ok((r.try_get(0)?, r.try_get(1)?, r.try_get(2)?, r.try_get(3)?, r.try_get(4)?, r.try_get(5)?, r.try_get(6)?)))
        .collect::<Result<_, sqlx::Error>>()?;
    let total: i64 = bind(&count_sql).fetch_one(pool).await?.try_get(0)?;
    let items = rows
        .into_iter()
        .map(|(id, name, agent_since, reason, revoked_at, revoked_by, posts_as)| Item {
            id,
            name,
            posts_as,
            agent_since,
            revoked_by: q.revoked.then_some(revoked_by),
            reason,
            revoked_at,
        })
        .collect();
    Ok(Page { items, total, page: q.page, page_size: PAGE_SIZE })
}

/// `GET /api/admin/agents` (AC-003-57).
pub async fn list(State(auth): State<Arc<Auth>>, headers: HeaderMap, RawQuery(raw): RawQuery) -> Response {
    let Some(user) = auth.user_from_headers(&headers).await else { return no_store(not_signed_in()) };
    if !user.can_manage_agents() {
        return no_store(json_error(StatusCode::FORBIDDEN, NOT_ADMIN));
    }
    let q = match parse_query(raw.as_deref()) {
        Ok(q) => q,
        Err(msg) => return no_store(json_error(StatusCode::BAD_REQUEST, msg)),
    };
    let Ok(pool) = auth.pool() else { return no_store(not_signed_in()) };
    match fetch(pool, &user.subject, &q).await {
        Ok(page) => no_store(Json(page).into_response()),
        Err(e) => {
            tracing::error!(error = %e, "agent list failed");
            no_store(json_error(StatusCode::SERVICE_UNAVAILABLE, "We couldn't load the list. Try again."))
        }
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct RevokeBody {
    id: i64,
    reason: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct RestoreBody {
    id: i64,
}

/// The checks both writes share (AC-003-58, AC-003-59): session, origin, role, content type, size. Returns the
/// Admin and the body bytes.
#[allow(clippy::result_large_err)]
async fn admin_write(auth: &Auth, headers: &HeaderMap, body: Body, bad_body: &'static str) -> Result<(CurrentUser, axum::body::Bytes), Response> {
    let Some(user) = auth.user_from_headers(headers).await else { return Err(not_signed_in()) };
    if !auth.is_same_origin(headers) {
        return Err(json_error(StatusCode::FORBIDDEN, "Manage Agent access from Human Help Desk itself."));
    }
    if !user.can_manage_agents() {
        return Err(json_error(StatusCode::FORBIDDEN, NOT_ADMIN));
    }
    if !account_type::is_json(headers) {
        return Err(json_error(StatusCode::UNSUPPORTED_MEDIA_TYPE, bad_body));
    }
    let Ok(bytes) = to_bytes(body, MAX_BODY_BYTES).await else {
        return Err(json_error(StatusCode::PAYLOAD_TOO_LARGE, bad_body));
    };
    Ok((user, bytes))
}

enum Outcome {
    Done(i64),
    Own,
    NotFound,
    Conflict,
    SignedOut,
}

/// The target's subject by `id`, under its advisory lock (AC-003-32's), or `None` if there's no such row. With
/// `also`, that subject's lock is taken too; both are taken in subject order, so two Admins revoking each other
/// can't deadlock.
///
/// The row is read again once the locks are held: an erasure (AC-003-45) takes the same lock, so one that ran
/// between the first read and the lock has committed by now, and the account is gone. Without this, a revoke
/// would insert an `agent_revocation` row for an erased account (AC-003-58, #142).
async fn lock_target(tx: &mut sqlx::Transaction<'_, sqlx::Postgres>, id: i64, also: Option<&str>) -> Result<Option<String>, sqlx::Error> {
    const BY_ID: &str = "SELECT subject FROM account_type WHERE id = $1";
    let subject: Option<String> = sqlx::query_scalar(BY_ID).bind(id).fetch_optional(&mut **tx).await?;
    let Some(subject) = subject else { return Ok(None) };
    let mut subjects: Vec<&str> = std::iter::once(subject.as_str()).chain(also).collect();
    subjects.sort_unstable();
    subjects.dedup();
    for s in subjects {
        sqlx::query("SELECT pg_advisory_xact_lock(hashtextextended('account_type:' || $1, 0))")
            .bind(s)
            .execute(&mut **tx)
            .await?;
    }
    let locked: Option<String> = sqlx::query_scalar(BY_ID).bind(id).fetch_optional(&mut **tx).await?;
    Ok(locked.filter(|s| *s == subject))
}

async fn is_own(pool: &PgPool, admin: &str, id: i64) -> Result<bool, sqlx::Error> {
    let own: Option<i64> = sqlx::query_scalar("SELECT id FROM account_type WHERE subject = $1").bind(admin).fetch_optional(pool).await?;
    Ok(own == Some(id))
}

async fn prune(tx: &mut sqlx::Transaction<'_, sqlx::Postgres>) -> Result<(), sqlx::Error> {
    sqlx::query("DELETE FROM agent_access_change WHERE changed_at <= now() - make_interval(days => $1)")
        .bind(account_type::RETENTION_DAYS)
        .execute(&mut **tx)
        .await?;
    Ok(())
}

async fn do_revoke(pool: &PgPool, admin: &CurrentUser, id: i64, reason: &str) -> Result<Outcome, sqlx::Error> {
    if is_own(pool, &admin.subject, id).await? {
        return Ok(Outcome::Own);
    }
    let mut tx = pool.begin().await?;
    let Some(subject) = lock_target(&mut tx, id, Some(&admin.subject)).await? else { return Ok(Outcome::NotFound) };
    // The Admin's own lock is held too: an erasure of the Admin that committed while this waited has deleted
    // their sessions, and this must not then write their subject into `revoked_by_subject` (AC-003-45).
    let signed_in: bool = sqlx::query_scalar("SELECT EXISTS (SELECT 1 FROM auth_session WHERE subject = $1)")
        .bind(&admin.subject)
        .fetch_one(&mut *tx)
        .await?;
    if !signed_in {
        return Ok(Outcome::SignedOut);
    }
    let inserted = sqlx::query(
        "INSERT INTO agent_revocation (subject, reason, revoked_by_subject, revoked_by_name) VALUES ($1, $2, $3, $4) \
         ON CONFLICT (subject) DO NOTHING",
    )
    .bind(&subject)
    .bind(reason)
    .bind(&admin.subject)
    .bind(&admin.name)
    .execute(&mut *tx)
    .await?
    .rows_affected();
    if inserted == 0 {
        return Ok(Outcome::Conflict);
    }
    // Not the account's own choice, so no account_type_change row and no daily limit (AC-003-58).
    sqlx::query("UPDATE account_type SET account_type = 'user', updated_at = now() WHERE subject = $1 AND account_type <> 'user'")
        .bind(&subject)
        .execute(&mut *tx)
        .await?;
    let change: i64 = sqlx::query_scalar(
        "INSERT INTO agent_access_change (subject, action, admin_subject, reason) VALUES ($1, 'revoke', $2, $3) RETURNING id",
    )
    .bind(&subject)
    .bind(&admin.subject)
    .bind(reason)
    .fetch_one(&mut *tx)
    .await?;
    prune(&mut tx).await?;
    tx.commit().await?;
    Ok(Outcome::Done(change))
}

async fn do_restore(pool: &PgPool, admin: &CurrentUser, id: i64) -> Result<Outcome, sqlx::Error> {
    if is_own(pool, &admin.subject, id).await? {
        return Ok(Outcome::Own);
    }
    let mut tx = pool.begin().await?;
    let Some(subject) = lock_target(&mut tx, id, None).await? else { return Ok(Outcome::NotFound) };
    let deleted = sqlx::query("DELETE FROM agent_revocation WHERE subject = $1").bind(&subject).execute(&mut *tx).await?.rows_affected();
    if deleted == 0 {
        return Ok(Outcome::NotFound);
    }
    let change: i64 = sqlx::query_scalar(
        "INSERT INTO agent_access_change (subject, action, admin_subject) VALUES ($1, 'restore', $2) RETURNING id",
    )
    .bind(&subject)
    .bind(&admin.subject)
    .fetch_one(&mut *tx)
    .await?;
    prune(&mut tx).await?;
    tx.commit().await?;
    Ok(Outcome::Done(change))
}

const OWN: &str = "You can't turn off Agent for your own account. Change your account type instead.";

/// `POST /api/admin/agents/revocations` (AC-003-58).
pub async fn revoke(State(auth): State<Arc<Auth>>, headers: HeaderMap, body: Body) -> Response {
    const BAD: &str = "Give a reason of up to 500 characters.";
    let (admin, bytes) = match admin_write(&auth, &headers, body, BAD).await {
        Ok(v) => v,
        Err(res) => return res,
    };
    let Ok(RevokeBody { id, reason }) = serde_json::from_slice::<RevokeBody>(&bytes) else {
        return json_error(StatusCode::BAD_REQUEST, BAD);
    };
    let reason = reason.trim();
    if id < 1 || reason.is_empty() || reason.chars().count() > MAX_REASON_CHARS {
        return json_error(StatusCode::BAD_REQUEST, BAD);
    }
    let Ok(pool) = auth.pool() else { return not_signed_in() };
    match do_revoke(pool, &admin, id, reason).await {
        Ok(Outcome::Done(id)) => {
            // The change row's id only: never a subject, name, email or the reason (AC-003-58).
            tracing::info!(id, "agent access revoked");
            no_store(StatusCode::NO_CONTENT.into_response())
        }
        Ok(Outcome::Own) => json_error(StatusCode::CONFLICT, OWN),
        Ok(Outcome::NotFound) => json_error(StatusCode::NOT_FOUND, "No account with that ID."),
        Ok(Outcome::Conflict) => json_error(StatusCode::CONFLICT, "Agent is already turned off for this account."),
        Ok(Outcome::SignedOut) => not_signed_in(),
        Err(e) => {
            tracing::error!(error = %e, "agent revoke failed");
            json_error(StatusCode::SERVICE_UNAVAILABLE, UNAVAILABLE)
        }
    }
}

/// `POST /api/admin/agents/restorations` (AC-003-59).
pub async fn restore(State(auth): State<Arc<Auth>>, headers: HeaderMap, body: Body) -> Response {
    const BAD: &str = "Choose an account.";
    let (admin, bytes) = match admin_write(&auth, &headers, body, BAD).await {
        Ok(v) => v,
        Err(res) => return res,
    };
    let Ok(RestoreBody { id }) = serde_json::from_slice::<RestoreBody>(&bytes) else {
        return json_error(StatusCode::BAD_REQUEST, BAD);
    };
    if id < 1 {
        return json_error(StatusCode::BAD_REQUEST, BAD);
    }
    let Ok(pool) = auth.pool() else { return not_signed_in() };
    match do_restore(pool, &admin, id).await {
        Ok(Outcome::Done(id)) => {
            tracing::info!(id, "agent access restored");
            no_store(StatusCode::NO_CONTENT.into_response())
        }
        Ok(Outcome::Own) => json_error(StatusCode::CONFLICT, OWN),
        Ok(Outcome::NotFound | Outcome::Conflict) => json_error(StatusCode::NOT_FOUND, "Agent isn't turned off for this account."),
        Ok(Outcome::SignedOut) => not_signed_in(),
        Err(e) => {
            tracing::error!(error = %e, "agent restore failed");
            json_error(StatusCode::SERVICE_UNAVAILABLE, UNAVAILABLE)
        }
    }
}
