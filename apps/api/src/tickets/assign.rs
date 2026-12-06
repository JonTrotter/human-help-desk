//! Self-assignment (SPEC-006, CHG-056). An Agent assigns a published ticket to themself, takes it over from
//! another Agent, or lets it go (AC-006-132). Every change is recorded with its actor (AC-006-135), and the queue
//! can list the caller's tickets (AC-006-136).

use std::sync::Arc;

use axum::{
    body::{to_bytes, Body},
    extract::{rejection::PathRejection, Path, State},
    http::{HeaderMap, StatusCode},
    response::{IntoResponse, Response},
    Json,
};
use serde::Serialize;
use serde_json::Value;
use sqlx::postgres::PgPool;

use super::{error, is_ticket_number, no_store, not_found, state::is_persona, unavailable, ApiError};
use crate::auth::{can_read, is_author_sql, Auth, CurrentUser};

/// Request bodies over this many bytes get `413` (AC-006-134 step 5).
pub const ASSIGN_MAX_BYTES: usize = 1024;
/// A ticket with this many assignment changes refuses `take` (AC-006-134 step 13).
pub const MAX_CHANGES_PER_TICKET: i64 = 100;
/// The most assignment changes one account can make in an hour (AC-006-134 step 14).
pub const MAX_CHANGES_PER_HOUR: i64 = 30;

pub const FORBIDDEN: &str = "Your account can't change this ticket's assignee.";
pub const DEMO: &str = "Demo tickets aren't assigned.";
pub const UNPUBLISHED: &str = "This ticket can't be assigned until it passes moderation.";
pub const STALE: &str = "This ticket's assignee changed while you were looking. Reload to see it.";
pub const NOT_ALLOWED: &str = "That assignee change isn't allowed.";
pub const TICKET_LIMIT: &str = "This ticket has reached 100 assignee changes.";
pub const HOURLY_LIMIT: &str = "You've changed 30 ticket assignees in the last hour. Try again later.";

/// The actions a caller may take (AC-006-132): the assignee may release, whether or not they're still an Agent;
/// otherwise an Agent on this ticket (`can_change_state`) may take it, assigned or not; otherwise nothing.
pub fn assign_targets(is_agent: bool, is_assignee: bool) -> Vec<&'static str> {
    if is_assignee {
        vec!["release"]
    } else if is_agent {
        vec!["take"]
    } else {
        Vec::new()
    }
}

/// Whether the viewer holds the ticket. A `system:` subject is never anyone's own.
pub fn is_assignee(viewer: Option<&CurrentUser>, assignee_subject: Option<&str>) -> bool {
    match (viewer, assignee_subject) {
        (Some(u), Some(a)) => u.is_author(a),
        _ => false,
    }
}

/// `assignTargets` for a reader (AC-006-133): none for an unpublished or persona ticket.
pub fn targets_for(
    viewer: Option<&CurrentUser>,
    author_subject: &str,
    moderation_status: &str,
    assignee_subject: Option<&str>,
) -> Vec<&'static str> {
    if moderation_status != "published" || is_persona(author_subject) {
        return Vec::new();
    }
    let is_agent = viewer.is_some_and(|u| u.can_change_state(author_subject));
    assign_targets(is_agent, is_assignee(viewer, assignee_subject))
}

/// One assignment change as `GET /api/tickets/:number` and the route return it (AC-006-133). Never the subject.
#[derive(Serialize, sqlx::FromRow, Debug)]
#[serde(rename_all = "camelCase")]
pub struct AssignmentChangeDto {
    pub id: i64,
    pub action: String,
    /// `null` unless the reader is the actor, a Moderator or an Admin, and always once the actor is deleted.
    pub actor_name: Option<String>,
    /// ISO 8601, UTC.
    pub at: String,
}

/// A ticket's assignment changes, oldest first (by time, then `id`), with names by `shows_author_name`.
pub async fn fetch_changes(
    pool: &PgPool,
    number: &str,
    viewer: Option<&CurrentUser>,
) -> Result<Vec<AssignmentChangeDto>, sqlx::Error> {
    let own = is_author_sql("actor_subject", "$2::text");
    sqlx::query_as::<_, AssignmentChangeDto>(&format!(
        "SELECT id, action, \
                CASE WHEN actor_subject <> 'system:deleted' AND ($3::bool OR {own}) THEN actor_name END AS actor_name, \
                to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS\"Z\"') AS at \
         FROM ticket_assignment_change WHERE ticket_number = $1 ORDER BY created_at, id"
    ))
    .bind(number)
    .bind(viewer.map(|u| u.subject.as_str()))
    .bind(viewer.is_some_and(CurrentUser::sees_unpublished))
    .fetch_all(pool)
    .await
}

/// A parsed body (AC-006-134 steps 6 and 7).
#[derive(Debug, PartialEq, Eq)]
pub struct AssignBody {
    pub action: &'static str,
    pub from: Option<i64>,
}

/// Why a body was refused: its shape (no field), or one field.
#[derive(Debug, PartialEq, Eq)]
pub enum BodyError {
    Shape,
    Field(&'static str),
}

/// Parses the body: a JSON object with exactly `action` and `from`; `action` is `take` or `release`; `from` is
/// `null` or a positive integer.
pub fn parse_assign_body(bytes: &[u8]) -> Result<AssignBody, BodyError> {
    let Ok(Value::Object(map)) = serde_json::from_slice::<Value>(bytes) else { return Err(BodyError::Shape) };
    if map.len() != 2 || !map.contains_key("action") || !map.contains_key("from") {
        return Err(BodyError::Shape);
    }
    let action = match map["action"].as_str() {
        Some("take") => "take",
        Some("release") => "release",
        _ => return Err(BodyError::Field("action")),
    };
    let from = match &map["from"] {
        Value::Null => None,
        v => Some(v.as_i64().filter(|n| *n >= 1).ok_or(BodyError::Field("from"))?),
    };
    Ok(AssignBody { action, from })
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Changed {
    assignee: Option<&'static str>,
    assignment_change: AssignmentChangeDto,
}

enum Outcome {
    Done(AssignmentChangeDto),
    Status(StatusCode, &'static str),
    SignedOut,
    Gone,
}

/// `POST /api/tickets/:number/assignee` (AC-006-134). The first failure wins: origin, session, readable ticket,
/// capacity, size, shape, fields; then, in one transaction, the account lock and its re-reads, the ticket's row
/// lock and the change's time, persona, moderation, `from`, the targets, and the two limits.
pub async fn change_assignee(
    State(auth): State<Arc<Auth>>,
    headers: HeaderMap,
    path: Result<Path<String>, PathRejection>,
    body: Body,
) -> Response {
    if !auth.is_same_origin(&headers) {
        return error(StatusCode::FORBIDDEN, "Change ticket assignees from Human Help Desk itself.");
    }
    let Some(user) = auth.user_from_headers(&headers).await else {
        return error(StatusCode::UNAUTHORIZED, "You're not signed in. Sign in and try again.");
    };
    let Some(number) = path.ok().map(|Path(n)| n).filter(|n| is_ticket_number(n)) else {
        return not_found();
    };
    let Ok(pool) = auth.pool() else {
        return not_found();
    };
    let row: Option<(String, String, bool, Option<String>)> = match sqlx::query_as(
        "SELECT author_subject, moderation_status, is_public, assignee_subject FROM ticket WHERE number = $1",
    )
    .bind(&number)
    .fetch_optional(pool)
    .await
    {
        Ok(r) => r,
        Err(e) => return unavailable(e),
    };
    // The AC-006-6 read rule: everyone else gets GET's 404.
    let Some((author, _, _, assignee)) = row.filter(|(a, status, public, _)| can_read(Some(&user), a, status, *public))
    else {
        return not_found();
    };
    if !user.can_change_state(&author) && !is_assignee(Some(&user), assignee.as_deref()) {
        return error(StatusCode::FORBIDDEN, FORBIDDEN);
    }
    let Ok(bytes) = to_bytes(body, ASSIGN_MAX_BYTES).await else {
        return error(StatusCode::PAYLOAD_TOO_LARGE, "The request is too large.");
    };
    let parsed = match parse_assign_body(&bytes) {
        Ok(p) => p,
        Err(BodyError::Shape) => {
            return error(StatusCode::BAD_REQUEST, "Send the change as a JSON object with only action and from.")
        }
        Err(BodyError::Field(field)) => {
            let message = if field == "action" { "Set action to take or release." } else { "Set from to null or a change id." };
            return no_store(
                (StatusCode::BAD_REQUEST, Json(ApiError { error: message, field: Some(field) })).into_response(),
            );
        }
    };
    match write(pool, &number, &user, &parsed).await {
        Ok(Outcome::Done(change)) => {
            tracing::info!(ticket = %number, change_id = change.id, "ticket assignee changed");
            let assignee = (change.action == "take").then_some("you");
            no_store(Json(Changed { assignee, assignment_change: change }).into_response())
        }
        Ok(Outcome::Status(status, message)) => error(status, message),
        Ok(Outcome::SignedOut) => error(StatusCode::UNAUTHORIZED, "You're not signed in. Sign in and try again."),
        Ok(Outcome::Gone) => not_found(),
        Err(e) => unavailable(e),
    }
}

#[derive(sqlx::FromRow)]
struct Locked {
    moderation_status: String,
    author_subject: String,
    assignee_subject: Option<String>,
}

/// AC-006-134 steps 8 to 14 and the write, in one transaction. The account lock comes before the ticket's row
/// lock, the order erasure uses.
async fn write(pool: &PgPool, number: &str, user: &CurrentUser, body: &AssignBody) -> Result<Outcome, sqlx::Error> {
    let mut tx = pool.begin().await?;
    crate::account::lock(&mut tx, &user.subject).await?;
    // Erasure (AC-003-45) takes the same lock and deletes the sessions.
    let signed_in: bool = sqlx::query_scalar("SELECT EXISTS (SELECT 1 FROM auth_session WHERE subject = $1)")
        .bind(&user.subject)
        .fetch_one(&mut *tx)
        .await?;
    if !signed_in {
        return Ok(Outcome::SignedOut);
    }
    // An Agent through the chosen account type loses it when an Admin turns Agent off (AC-003-56).
    let mut revoked = false;
    if !user.account_type_locked {
        revoked = sqlx::query_scalar("SELECT EXISTS (SELECT 1 FROM agent_revocation WHERE subject = $1)")
            .bind(&user.subject)
            .fetch_one(&mut *tx)
            .await?;
        if revoked && body.action == "take" {
            return Ok(Outcome::Status(StatusCode::FORBIDDEN, FORBIDDEN));
        }
    }
    let Some(t) = sqlx::query_as::<_, Locked>(
        "SELECT moderation_status, author_subject, assignee_subject FROM ticket WHERE number = $1 FOR UPDATE",
    )
    .bind(number)
    .fetch_optional(&mut *tx)
    .await?
    else {
        return Ok(Outcome::Gone);
    };
    // The change's time, taken only once the row lock is held and never before the ticket's latest change, so a
    // ticket's changes are in commit order by time (AC-006-134 step 8).
    let (at, latest): (String, Option<i64>) = sqlx::query_as(
        "SELECT greatest(clock_timestamp(), \
                  (SELECT max(created_at) FROM ticket_assignment_change WHERE ticket_number = $1))::text, \
                (SELECT id FROM ticket_assignment_change WHERE ticket_number = $1 ORDER BY created_at DESC, id DESC LIMIT 1)",
    )
    .bind(number)
    .fetch_one(&mut *tx)
    .await?;
    if is_persona(&t.author_subject) {
        return Ok(Outcome::Status(StatusCode::CONFLICT, DEMO));
    }
    if t.moderation_status != "published" {
        return Ok(Outcome::Status(StatusCode::CONFLICT, UNPUBLISHED));
    }
    if latest != body.from {
        return Ok(Outcome::Status(StatusCode::CONFLICT, STALE));
    }
    let is_agent = user.can_change_state(&t.author_subject) && !revoked;
    if !assign_targets(is_agent, is_assignee(Some(user), t.assignee_subject.as_deref())).contains(&body.action) {
        return Ok(Outcome::Status(StatusCode::CONFLICT, NOT_ALLOWED));
    }
    let (on_ticket, by_actor): (i64, i64) = sqlx::query_as(
        "SELECT (SELECT count(*) FROM ticket_assignment_change WHERE ticket_number = $1), \
                (SELECT count(*) FROM ticket_assignment_change WHERE actor_subject = $2 \
                   AND created_at > $3::timestamptz - interval '1 hour' AND created_at <= $3::timestamptz)",
    )
    .bind(number)
    .bind(&user.subject)
    .bind(&at)
    .fetch_one(&mut *tx)
    .await?;
    // A release is never refused here, so the assignee can always let the ticket go.
    if body.action == "take" && on_ticket >= MAX_CHANGES_PER_TICKET {
        return Ok(Outcome::Status(StatusCode::CONFLICT, TICKET_LIMIT));
    }
    if by_actor >= MAX_CHANGES_PER_HOUR {
        return Ok(Outcome::Status(StatusCode::TOO_MANY_REQUESTS, HOURLY_LIMIT));
    }
    let (subject, name) = if body.action == "take" { (Some(&user.subject), Some(&user.name)) } else { (None, None) };
    sqlx::query("UPDATE ticket SET assignee_subject = $2, assignee_name = $3 WHERE number = $1")
        .bind(number)
        .bind(subject)
        .bind(name)
        .execute(&mut *tx)
        .await?;
    let change = sqlx::query_as::<_, AssignmentChangeDto>(
        "INSERT INTO ticket_assignment_change (ticket_number, action, actor_subject, actor_name, created_at, from_subject) \
         VALUES ($1, $2, $3, $4, $5::timestamptz, $6) \
         RETURNING id, action, actor_name, \
                   to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS\"Z\"') AS at",
    )
    .bind(number)
    .bind(body.action)
    .bind(&user.subject)
    .bind(&user.name)
    .bind(&at)
    // AC-006-134 as modified by CHG-058: a take stores who held the ticket, read under the row lock; a release
    // stores no one.
    .bind(if body.action == "take" { t.assignee_subject.as_deref() } else { None })
    .fetch_one(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(Outcome::Done(change))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn user(subject: &str, roles: &[&str]) -> CurrentUser {
        CurrentUser { subject: subject.into(), roles: roles.iter().map(|r| (*r).to_owned()).collect(), ..Default::default() }
    }

    #[test]
    fn ac_006_132_targets_by_role_and_holder() {
        assert_eq!(assign_targets(true, true), ["release"]);
        assert_eq!(assign_targets(false, true), ["release"], "a holder no longer an Agent can still release");
        assert_eq!(assign_targets(true, false), ["take"], "unassigned or held by someone else");
        assert!(assign_targets(false, false).is_empty());
        let agent = user("agent-1", &["user", "employee"]);
        for (viewer, holder, want) in [
            (Some(&agent), None, vec!["take"]),
            (Some(&agent), Some("agent-2"), vec!["take"]),
            (Some(&agent), Some("agent-1"), vec!["release"]),
            (None, None, vec![]),
        ] {
            assert_eq!(targets_for(viewer, "author-1", "published", holder), want, "{holder:?}");
        }
        for roles in [&["user"][..], &["moderator"], &["admin"], &["user", "moderator"]] {
            assert!(targets_for(Some(&user("x", roles)), "author-1", "published", None).is_empty(), "{roles:?}");
        }
        assert!(targets_for(Some(&agent), "author-1", "pending", None).is_empty());
        assert!(targets_for(Some(&agent), "system:demo:bot", "published", None).is_empty());
        assert!(targets_for(Some(&agent), "system:gen:bot", "published", None).is_empty());
        assert!(!is_assignee(Some(&user("system:deleted", &["employee"])), Some("system:deleted")));
    }

    #[test]
    fn ac_006_132_agent_cant_take_own_ticket() {
        let agent = user("agent-1", &["user", "employee"]);
        assert!(targets_for(Some(&agent), "agent-1", "published", None).is_empty());
        assert_eq!(targets_for(Some(&agent), "agent-1", "published", Some("agent-2")), Vec::<&str>::new());
    }

    #[test]
    fn ac_006_134_body_parsing() {
        assert_eq!(parse_assign_body(br#"{"action":"take","from":null}"#), Ok(AssignBody { action: "take", from: None }));
        assert_eq!(parse_assign_body(br#"{"action":"release","from":7}"#), Ok(AssignBody { action: "release", from: Some(7) }));
        for shape in [&br#"[]"#[..], br#"{"action":"take"}"#, br#"{"action":"take","from":null,"to":"x"}"#, b"nope", br#""take""#] {
            assert_eq!(parse_assign_body(shape), Err(BodyError::Shape), "{}", String::from_utf8_lossy(shape));
        }
        for bad in [&br#"{"action":"give","from":null}"#[..], br#"{"action":1,"from":null}"#] {
            assert_eq!(parse_assign_body(bad), Err(BodyError::Field("action")));
        }
        for bad in [&br#"{"action":"take","from":0}"#[..], br#"{"action":"take","from":-1}"#, br#"{"action":"take","from":"1"}"#, br#"{"action":"take","from":1.5}"#] {
            assert_eq!(parse_assign_body(bad), Err(BodyError::Field("from")));
        }
    }
}
