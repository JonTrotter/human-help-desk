//! State actions (SPEC-006, CHG-050). An Agent who didn't file a ticket, or its requester, moves a published ticket
//! to another state through a fixed table (AC-006-112, AC-006-113). Every change is recorded with its actor, and
//! the script and the SLA read the changes (AC-006-116, AC-006-117).

use std::sync::Arc;

use axum::{
    body::{to_bytes, Body},
    extract::{rejection::PathRejection, Path, State},
    http::{HeaderMap, StatusCode},
    response::{IntoResponse, Response},
    Json,
};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sqlx::postgres::PgPool;

use super::{demo::DEMO_SUBJECT_PREFIX, error, generator::GEN_SUBJECT_PREFIX, is_ticket_number, no_store, not_found, script, unavailable, ApiError};
use crate::auth::{can_read, is_author_sql, Auth, CurrentUser};

/// The 11 states in the style guide (Q115).
pub const STATES: [&str; 11] = [
    "new",
    "triaged",
    "in_progress",
    "waiting_on_human",
    "pending_budget",
    "root_cause_unknown",
    "scheduled",
    "reopened",
    "resolved",
    "resolved_disputed",
    "rejected",
];

/// The open states (AC-006-113).
const OPEN: [&str; 8] =
    ["new", "triaged", "in_progress", "waiting_on_human", "pending_budget", "root_cause_unknown", "scheduled", "reopened"];

/// The states an Agent may move an open ticket to, in order (AC-006-113), ending with `rejected` (AC-006-122).
const AGENT_OPEN_TARGETS: [&str; 9] = [
    "triaged",
    "in_progress",
    "waiting_on_human",
    "pending_budget",
    "root_cause_unknown",
    "scheduled",
    "resolved",
    "resolved_disputed",
    "rejected",
];

/// Request bodies over this many bytes get `413` (AC-006-115 step 5).
pub const STATE_MAX_BYTES: usize = 1024;
/// The most state changes each role (Agent, requester) can make on one ticket (AC-006-115 step 13).
pub const MAX_CHANGES_PER_TICKET: i64 = 100;
/// The most state changes one account can make in an hour (AC-006-115 step 14).
pub const MAX_CHANGES_PER_HOUR: i64 = 30;

pub const FORBIDDEN: &str = "Your account can't change this ticket's state.";
pub const DEMO: &str = "Demo tickets keep their scripted state.";
pub const UNPUBLISHED: &str = "This ticket can't change state until it passes moderation.";
pub const STALE: &str = "This ticket's state changed while you were looking. Reload to see it.";
pub const NOT_ALLOWED: &str = "That state change isn't allowed.";
pub const TICKET_LIMIT: &str = "This ticket has reached 100 state changes.";
pub const HOURLY_LIMIT: &str = "You've changed 30 ticket states in the last hour. Try again later.";

/// The capacity a caller changes a ticket's state in (AC-006-112).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Capacity {
    Agent,
    Requester,
}

impl Capacity {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Agent => "agent",
            Self::Requester => "requester",
        }
    }
}

/// The caller's capacity on a ticket (AC-006-112): an Agent through `can_change_state`, else its requester while
/// they can file tickets, else none. An Agent who filed the ticket is only its requester (Q464).
pub fn capacity(user: &CurrentUser, ticket_author_subject: &str) -> Option<Capacity> {
    if user.can_change_state(ticket_author_subject) {
        Some(Capacity::Agent)
    } else if user.is_author(ticket_author_subject) && user.can_file_tickets() {
        Some(Capacity::Requester)
    } else {
        None
    }
}

/// The states a caller may move a ticket to from its reported state, in order (AC-006-113, AC-006-122). No one moves
/// a ticket to `new`, only an Agent moves an open one to `rejected`, `reopened` is reached only from a closed state
/// (`resolved`, `resolved_disputed`, `rejected`), and from an unknown state the list is empty.
pub fn state_targets(current: &str, ticket_type: &str, capacity: Capacity) -> Vec<&'static str> {
    if script::is_closed(current) {
        return vec!["reopened"];
    }
    if !OPEN.contains(&current) {
        return Vec::new();
    }
    match capacity {
        Capacity::Agent => AGENT_OPEN_TARGETS
            .into_iter()
            .filter(|t| *t != current && (*t != "scheduled" || ticket_type == "change"))
            .collect(),
        Capacity::Requester => vec!["resolved"],
    }
}

/// Whether a ticket's author is a demo or generated persona (AC-006-50, AC-006-60).
pub fn is_persona(author_subject: &str) -> bool {
    author_subject.starts_with(DEMO_SUBJECT_PREFIX) || author_subject.starts_with(GEN_SUBJECT_PREFIX)
}

/// `stateActor` and `stateTargets` for a reader (AC-006-114): none for an unpublished or persona ticket, or when
/// the list would be empty.
pub fn actor_and_targets(
    viewer: Option<&CurrentUser>,
    author_subject: &str,
    moderation_status: &str,
    ticket_type: &str,
    reported_state: &str,
) -> (Option<Capacity>, Vec<&'static str>) {
    if moderation_status != "published" || is_persona(author_subject) {
        return (None, Vec::new());
    }
    let Some(cap) = viewer.and_then(|u| capacity(u, author_subject)) else { return (None, Vec::new()) };
    let targets = state_targets(reported_state, ticket_type, cap);
    if targets.is_empty() {
        (None, targets)
    } else {
        (Some(cap), targets)
    }
}

/// One state change as `GET /api/tickets/:number` and the route return it (AC-006-114). Never the subject.
#[derive(Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct StateChangeDto {
    pub id: i64,
    pub from: String,
    pub to: String,
    /// `null` unless the reader is the actor, a Moderator or an Admin, and always once the actor is deleted.
    pub actor_name: Option<String>,
    pub actor_role: String,
    /// ISO 8601, UTC.
    pub at: String,
    #[serde(skip)]
    pub at_epoch: i64,
}

impl StateChangeDto {
    pub fn change(&self) -> script::Change<'_> {
        script::Change { to: &self.to, at: self.at_epoch }
    }
}

/// A ticket's state changes, oldest first (by time, then `id`), with names by `shows_author_name` (AC-006-114).
pub async fn fetch_changes(pool: &PgPool, number: &str, viewer: Option<&CurrentUser>) -> Result<Vec<StateChangeDto>, sqlx::Error> {
    let own = is_author_sql("actor_subject", "$2::text");
    sqlx::query_as::<_, StateChangeDto>(&format!(
        "SELECT id, from_state AS \"from\", to_state AS \"to\", \
                CASE WHEN actor_subject <> 'system:deleted' AND ($3::bool OR {own}) THEN actor_name END AS actor_name, \
                actor_role, to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS\"Z\"') AS at, \
                floor(extract(epoch FROM created_at))::bigint AS at_epoch \
         FROM ticket_state_change WHERE ticket_number = $1 ORDER BY created_at, id"
    ))
    .bind(number)
    .bind(viewer.map(|u| u.subject.as_str()))
    .bind(viewer.is_some_and(CurrentUser::sees_unpublished))
    .fetch_all(pool)
    .await
}

/// The request body: exactly `from` and `to`, both strings (AC-006-115 step 6).
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct StateBody {
    pub from: String,
    pub to: String,
}

/// Parses the body. Serde accepts an array for a struct, so the object check comes first.
pub fn parse_state_body(bytes: &[u8]) -> Option<StateBody> {
    match serde_json::from_slice::<Value>(bytes).ok()? {
        v @ Value::Object(_) => serde_json::from_value(v).ok(),
        _ => None,
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Changed {
    state: String,
    state_change: StateChangeDto,
}

enum Outcome {
    Done(StateChangeDto),
    Status(StatusCode, &'static str),
    SignedOut,
    Gone,
}

/// `POST /api/tickets/:number/state` (AC-006-115). The first failure wins: origin, session, readable ticket,
/// capacity, size, shape, states; then, in one transaction, the account lock and its re-reads, the ticket's row
/// lock and the change's time, persona, moderation, `from`, the table, and the two limits.
pub async fn change_state(
    State(auth): State<Arc<Auth>>,
    headers: HeaderMap,
    path: Result<Path<String>, PathRejection>,
    body: Body,
) -> Response {
    if !auth.is_same_origin(&headers) {
        return error(StatusCode::FORBIDDEN, "Change ticket states from Human Help Desk itself.");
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
    let row: Option<(String, String, bool)> =
        match sqlx::query_as("SELECT author_subject, moderation_status, is_public FROM ticket WHERE number = $1")
            .bind(&number)
            .fetch_optional(pool)
            .await
        {
            Ok(r) => r,
            Err(e) => return unavailable(e),
        };
    // The AC-006-6 read rule: everyone else gets GET's 404.
    let Some((author, _, _)) = row.filter(|(a, status, public)| can_read(Some(&user), a, status, *public)) else {
        return not_found();
    };
    let Some(cap) = capacity(&user, &author) else {
        return error(StatusCode::FORBIDDEN, FORBIDDEN);
    };
    let Ok(bytes) = to_bytes(body, STATE_MAX_BYTES).await else {
        return error(StatusCode::PAYLOAD_TOO_LARGE, "The request is too large.");
    };
    let Some(parsed) = parse_state_body(&bytes) else {
        return error(StatusCode::BAD_REQUEST, "Send the change as a JSON object with only from and to.");
    };
    for (field, value) in [("from", &parsed.from), ("to", &parsed.to)] {
        if !STATES.contains(&value.as_str()) {
            return no_store(
                (StatusCode::BAD_REQUEST, Json(ApiError { error: "Choose one of the ticket states.", field: Some(field) }))
                    .into_response(),
            );
        }
    }
    match write(pool, &number, &user, cap, &parsed).await {
        Ok(Outcome::Done(change)) => {
            tracing::info!(ticket = %number, change_id = change.id, "ticket state changed");
            no_store(Json(Changed { state: change.to.clone(), state_change: change }).into_response())
        }
        Ok(Outcome::Status(status, message)) => error(status, message),
        Ok(Outcome::SignedOut) => error(StatusCode::UNAUTHORIZED, "You're not signed in. Sign in and try again."),
        Ok(Outcome::Gone) => not_found(),
        Err(e) => unavailable(e),
    }
}

#[derive(sqlx::FromRow)]
struct Locked {
    #[sqlx(rename = "type")]
    ticket_type: String,
    priority: String,
    state: String,
    moderation_status: String,
    author_subject: String,
    created_epoch: i64,
}

/// AC-006-115 steps 8 to 14 and the write, in one transaction. The account lock comes before the ticket's row
/// lock, the order erasure uses.
async fn write(pool: &PgPool, number: &str, user: &CurrentUser, cap: Capacity, body: &StateBody) -> Result<Outcome, sqlx::Error> {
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
    // An Agent through the chosen account type loses it when an Admin turns Agent off (AC-003-56), under the same
    // lock. The token's own `employee` can't be turned off here.
    if cap == Capacity::Agent && !user.account_type_locked {
        let revoked: bool = sqlx::query_scalar("SELECT EXISTS (SELECT 1 FROM agent_revocation WHERE subject = $1)")
            .bind(&user.subject)
            .fetch_one(&mut *tx)
            .await?;
        if revoked {
            return Ok(Outcome::Status(StatusCode::FORBIDDEN, FORBIDDEN));
        }
    }
    let Some(t) = sqlx::query_as::<_, Locked>(
        "SELECT type, priority, state, moderation_status, author_subject, \
                floor(extract(epoch FROM created_at))::bigint AS created_epoch \
         FROM ticket WHERE number = $1 FOR UPDATE",
    )
    .bind(number)
    .fetch_optional(&mut *tx)
    .await?
    else {
        return Ok(Outcome::Gone);
    };
    // The change's time, taken only once the row lock is held and never before the ticket's latest change, so a
    // ticket's changes are in commit order by time (AC-006-116).
    let (at, at_epoch): (String, i64) = sqlx::query_as(
        "SELECT x.t::text, floor(extract(epoch FROM x.t))::bigint FROM (SELECT greatest(clock_timestamp(), \
           (SELECT max(created_at) FROM ticket_state_change WHERE ticket_number = $1)) AS t) x",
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
    let s = script::script(number, &t.priority, t.created_epoch);
    let reported = script::effective_state(&t.state, &s, at_epoch);
    if reported != body.from {
        return Ok(Outcome::Status(StatusCode::CONFLICT, STALE));
    }
    if !state_targets(reported, &t.ticket_type, cap).contains(&body.to.as_str()) {
        return Ok(Outcome::Status(StatusCode::CONFLICT, NOT_ALLOWED));
    }
    let (on_ticket, by_actor): (i64, i64) = sqlx::query_as(
        "SELECT (SELECT count(*) FROM ticket_state_change WHERE ticket_number = $1 AND actor_role = $4), \
                (SELECT count(*) FROM ticket_state_change WHERE actor_subject = $2 \
                   AND created_at > $3::timestamptz - interval '1 hour' AND created_at <= $3::timestamptz)",
    )
    .bind(number)
    .bind(&user.subject)
    .bind(&at)
    .bind(cap.as_str())
    .fetch_one(&mut *tx)
    .await?;
    // Each role has its own 100 on the ticket: Agents filling theirs can never stop the requester's "Reopen", and
    // the ticket holds at most 200 changes.
    if on_ticket >= MAX_CHANGES_PER_TICKET {
        return Ok(Outcome::Status(StatusCode::CONFLICT, TICKET_LIMIT));
    }
    if by_actor >= MAX_CHANGES_PER_HOUR {
        return Ok(Outcome::Status(StatusCode::TOO_MANY_REQUESTS, HOURLY_LIMIT));
    }
    sqlx::query("UPDATE ticket SET state = $2 WHERE number = $1").bind(number).bind(&body.to).execute(&mut *tx).await?;
    let change = sqlx::query_as::<_, StateChangeDto>(
        "INSERT INTO ticket_state_change (ticket_number, from_state, to_state, actor_subject, actor_name, actor_role, created_at) \
         VALUES ($1, $2, $3, $4, $5, $6, $7::timestamptz) \
         RETURNING id, from_state AS \"from\", to_state AS \"to\", actor_name, actor_role, \
                   to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS\"Z\"') AS at, \
                   floor(extract(epoch FROM created_at))::bigint AS at_epoch",
    )
    .bind(number)
    .bind(reported)
    .bind(&body.to)
    .bind(&user.subject)
    .bind(&user.name)
    .bind(cap.as_str())
    .bind(&at)
    .fetch_one(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(Outcome::Done(change))
}

#[cfg(test)]
mod tests {
    use super::*;

    const AGENT_ALL: [&str; 9] = AGENT_OPEN_TARGETS;

    #[test]
    fn ac_006_122_targets_for_every_state_type_and_capacity() {
        for ty in ["incident", "request", "problem", "change"] {
            for current in OPEN {
                let want: Vec<&str> =
                    AGENT_ALL.into_iter().filter(|t| *t != current && (*t != "scheduled" || ty == "change")).collect();
                assert_eq!(want.last(), Some(&"rejected"), "{ty} {current}");
                assert_eq!(state_targets(current, ty, Capacity::Agent), want, "{ty} {current}");
                assert_eq!(state_targets(current, ty, Capacity::Requester), ["resolved"], "{ty} {current}");
            }
            for current in ["resolved", "resolved_disputed", "rejected"] {
                for cap in [Capacity::Agent, Capacity::Requester] {
                    assert_eq!(state_targets(current, ty, cap), ["reopened"], "{ty} {current}");
                }
            }
        }
        assert_eq!(
            state_targets("new", "incident", Capacity::Agent),
            [
                "triaged",
                "in_progress",
                "waiting_on_human",
                "pending_budget",
                "root_cause_unknown",
                "resolved",
                "resolved_disputed",
                "rejected"
            ]
        );
    }

    #[test]
    fn ac_006_122_only_agents_get_rejected_and_only_from_open() {
        for current in STATES.into_iter().chain(["bogus"]) {
            for ty in ["incident", "request", "problem", "change"] {
                assert!(!state_targets(current, ty, Capacity::Requester).contains(&"rejected"), "{ty} {current}");
                let agent = state_targets(current, ty, Capacity::Agent);
                assert_eq!(agent.contains(&"rejected"), OPEN.contains(&current), "{ty} {current}");
            }
        }
    }

    #[test]
    fn ac_006_122_rejected_is_closed() {
        assert!(script::is_closed("rejected"));
        for cap in [Capacity::Agent, Capacity::Requester] {
            assert_eq!(state_targets("rejected", "incident", cap), ["reopened"]);
            assert!(state_targets("bogus", "incident", cap).is_empty());
            assert!(state_targets("", "change", cap).is_empty());
        }
    }

    #[test]
    fn ac_006_113_never_new() {
        for current in STATES.into_iter().chain(["bogus"]) {
            for ty in ["incident", "change"] {
                for cap in [Capacity::Agent, Capacity::Requester] {
                    let t = state_targets(current, ty, cap);
                    assert!(!t.contains(&"new"), "{current}");
                    assert!(!t.contains(&"reopened") || script::is_closed(current), "{current}");
                }
            }
        }
    }

    #[test]
    fn ac_006_113_scheduled_only_on_a_change() {
        assert!(state_targets("in_progress", "change", Capacity::Agent).contains(&"scheduled"));
        for ty in ["incident", "request", "problem"] {
            assert!(!state_targets("in_progress", ty, Capacity::Agent).contains(&"scheduled"), "{ty}");
        }
        assert!(!state_targets("in_progress", "change", Capacity::Requester).contains(&"scheduled"));
    }
}
