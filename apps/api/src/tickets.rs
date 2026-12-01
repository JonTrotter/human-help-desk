//! Tickets (SPEC-006, CHG-009). A signed-in User or Employee files a ticket about their human. There's no Spicy
//! classifier yet, so every new ticket is held: only its author and staff can read it (Q90, Q188).

use std::sync::Arc;

use axum::{
    body::{to_bytes, Body},
    extract::{rejection::PathRejection, Path, State},
    http::{header, HeaderMap, HeaderValue, StatusCode},
    response::{IntoResponse, Response},
    routing::{get, post},
    Json, Router,
};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sqlx::postgres::PgPool;

use crate::auth::Auth;

/// Ticket bodies over this many bytes get `413` (AC-006-2). A 4000-scalar description of 4-byte characters is
/// 16,000 bytes, so this leaves room for it and every other field.
pub const TICKET_MAX_BYTES: usize = 32 * 1024;

/// The 4 ticket types (Q113) and their number prefixes (AC-006-3).
const TYPES: [(&str, &str); 4] = [("incident", "INC"), ("request", "REQ"), ("problem", "PRB"), ("change", "CHG")];

/// Impact and urgency (AC-006-2).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Level {
    High,
    Medium,
    Low,
}

impl Level {
    pub fn parse(s: &str) -> Option<Self> {
        match s {
            "high" => Some(Self::High),
            "medium" => Some(Self::Medium),
            "low" => Some(Self::Low),
            _ => None,
        }
    }

    pub fn as_str(self) -> &'static str {
        match self {
            Self::High => "high",
            Self::Medium => "medium",
            Self::Low => "low",
        }
    }
}

/// The standard ITSM impact × urgency matrix (AC-006-4). Priority is only ever calculated here.
pub fn priority(impact: Level, urgency: Level) -> &'static str {
    use Level::*;
    match (impact, urgency) {
        (High, High) => "P1",
        (High, Medium) | (Medium, High) => "P2",
        (High, Low) | (Medium, Medium) | (Low, High) => "P3",
        (Medium, Low) | (Low, Medium) | (Low, Low) => "P4",
    }
}

/// True for a well-formed ticket number: a type prefix plus exactly 7 ASCII digits (AC-006-3).
pub fn is_ticket_number(s: &str) -> bool {
    s.len() == 10
        && TYPES.iter().any(|(_, prefix)| s.starts_with(prefix))
        && s[3..].bytes().all(|b| b.is_ascii_digit())
}

/// The request body's shape. Unknown fields, including `priority`, are rejected (AC-006-2, AC-006-4).
/// Values stay untyped here so validation can name the first bad field.
#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct NewTicketBody {
    #[serde(rename = "type")]
    ticket_type: Option<Value>,
    affected_human: Option<AffectedHumanBody>,
    summary: Option<Value>,
    description: Option<Value>,
    impact: Option<Value>,
    urgency: Option<Value>,
}

#[derive(Deserialize, Default)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct AffectedHumanBody {
    name: Option<Value>,
    role: Option<Value>,
    tenure_years: Option<Value>,
}

/// A ticket that passed validation: trimmed text, known type and levels.
#[derive(Debug, PartialEq, Eq)]
pub struct NewTicket {
    pub ticket_type: &'static str,
    pub prefix: &'static str,
    pub name: String,
    pub role: String,
    pub tenure_years: i16,
    pub summary: String,
    pub description: String,
    pub impact: Level,
    pub urgency: Level,
}

/// The first invalid field and what to do about it (AC-006-2, AC-006-8).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct FieldError {
    pub field: &'static str,
    pub message: &'static str,
}

fn invalid(field: &'static str, message: &'static str) -> FieldError {
    FieldError { field, message }
}

/// A trimmed string of `min..=max` Unicode scalar values. Whitespace-only counts as empty.
fn text(v: Option<&Value>, min: usize, max: usize, err: FieldError) -> Result<String, FieldError> {
    let s = v.and_then(Value::as_str).map(str::trim).ok_or(err)?;
    let n = s.chars().count();
    if n < min || n > max {
        return Err(err);
    }
    Ok(s.to_owned())
}

fn level(v: Option<&Value>, err: FieldError) -> Result<Level, FieldError> {
    v.and_then(Value::as_str).and_then(Level::parse).ok_or(err)
}

/// Checks every field in form order and returns the first failure (AC-006-2).
pub fn validate(body: &NewTicketBody) -> Result<NewTicket, FieldError> {
    let (ticket_type, prefix) = body
        .ticket_type
        .as_ref()
        .and_then(Value::as_str)
        .and_then(|t| TYPES.iter().find(|(slug, _)| *slug == t))
        .copied()
        .ok_or(invalid("type", "Choose a ticket type: Incident, Service Request, Problem or Change."))?;
    let empty = AffectedHumanBody::default();
    let human = body.affected_human.as_ref().unwrap_or(&empty);
    let name = text(human.name.as_ref(), 1, 60, invalid("affectedHuman.name", "Enter the affected human's name, up to 60 characters."))?;
    let role = text(human.role.as_ref(), 1, 60, invalid("affectedHuman.role", "Enter the affected human's role, up to 60 characters."))?;
    let tenure_years = human
        .tenure_years
        .as_ref()
        .and_then(Value::as_i64)
        .filter(|y| (0..=80).contains(y))
        .map(|y| y as i16)
        .ok_or(invalid("affectedHuman.tenureYears", "Enter tenure as a whole number of years from 0 to 80."))?;
    let summary = text(body.summary.as_ref(), 5, 120, invalid("summary", "Enter a summary of 5 to 120 characters."))?;
    let description =
        text(body.description.as_ref(), 10, 4000, invalid("description", "Enter a description of 10 to 4,000 characters."))?;
    let impact = level(body.impact.as_ref(), invalid("impact", "Choose an impact: High, Medium or Low."))?;
    let urgency = level(body.urgency.as_ref(), invalid("urgency", "Choose an urgency: High, Medium or Low."))?;
    Ok(NewTicket { ticket_type, prefix, name, role, tenure_years, summary, description, impact, urgency })
}

#[derive(Serialize)]
struct ApiError {
    error: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    field: Option<&'static str>,
}

/// Ticket responses are per-visitor, so none of them may be cached.
fn no_store(mut res: Response) -> Response {
    res.headers_mut().insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    res
}

fn error(status: StatusCode, error: &'static str) -> Response {
    no_store((status, Json(ApiError { error, field: None })).into_response())
}

/// One answer for a missing, malformed or unreadable ticket, so held tickets aren't revealed (AC-006-6).
fn not_found() -> Response {
    error(StatusCode::NOT_FOUND, "We couldn't find that ticket. Check the number, or sign in if it's yours.")
}

fn unavailable(e: sqlx::Error) -> Response {
    tracing::error!(error = %e, "ticket query failed");
    error(StatusCode::INTERNAL_SERVER_ERROR, "Tickets aren't available right now. Try again in a minute.")
}

#[derive(Serialize)]
struct Created {
    number: String,
}

/// `POST /api/tickets` (AC-006-1, AC-006-11). The first failure wins: origin, session, role, size, shape, fields.
async fn create_ticket(State(auth): State<Arc<Auth>>, headers: HeaderMap, body: Body) -> Response {
    if !auth.is_same_origin(&headers) {
        return error(StatusCode::FORBIDDEN, "Submit tickets from Human Help Desk itself.");
    }
    let Some(user) = auth.user_from_headers(&headers).await else {
        return error(StatusCode::UNAUTHORIZED, "You're not signed in. Sign in and try again.");
    };
    if !user.can_file_tickets() {
        return error(StatusCode::FORBIDDEN, "Your account can't submit tickets. Only User and Employee accounts can.");
    }
    let Ok(bytes) = to_bytes(body, TICKET_MAX_BYTES).await else {
        return error(StatusCode::PAYLOAD_TOO_LARGE, "The ticket is too large. Shorten the description and try again.");
    };
    let Ok(parsed) = serde_json::from_slice::<NewTicketBody>(&bytes) else {
        return error(StatusCode::BAD_REQUEST, "Send the ticket as a JSON object with only the ticket fields.");
    };
    let ticket = match validate(&parsed) {
        Ok(t) => t,
        Err(FieldError { field, message }) => {
            return no_store((StatusCode::BAD_REQUEST, Json(ApiError { error: message, field: Some(field) })).into_response())
        }
    };
    let Ok(pool) = auth.pool() else { return error(StatusCode::INTERNAL_SERVER_ERROR, "Tickets aren't available right now.") };
    match insert(pool, &ticket, &user.subject, &user.name).await {
        Ok(number) => {
            let mut res = (StatusCode::CREATED, Json(Created { number: number.clone() })).into_response();
            if let Ok(location) = HeaderValue::from_str(&format!("/api/tickets/{number}")) {
                res.headers_mut().insert(header::LOCATION, location);
            }
            no_store(res)
        }
        Err(e) => unavailable(e),
    }
}

/// Writes the ticket. The number comes from the shared sequence (AC-006-3); state and visibility start as
/// `new` and `held` (AC-006-5).
async fn insert(pool: &PgPool, t: &NewTicket, author_subject: &str, author_name: &str) -> Result<String, sqlx::Error> {
    sqlx::query_scalar(
        "INSERT INTO ticket (number, type, summary, description, affected_name, affected_role, affected_tenure_years, \
                             impact, urgency, priority, state, visibility, author_subject, author_name) \
         VALUES ($1 || lpad(nextval('ticket_number_seq')::text, 7, '0'), $2, $3, $4, $5, $6, $7, $8, $9, $10, \
                 'new', 'held', $11, $12) \
         RETURNING number",
    )
    .bind(t.prefix)
    .bind(t.ticket_type)
    .bind(&t.summary)
    .bind(&t.description)
    .bind(&t.name)
    .bind(&t.role)
    .bind(t.tenure_years)
    .bind(t.impact.as_str())
    .bind(t.urgency.as_str())
    .bind(priority(t.impact, t.urgency))
    .bind(author_subject)
    .bind(author_name)
    .fetch_one(pool)
    .await
}

#[derive(sqlx::FromRow)]
struct TicketRow {
    number: String,
    #[sqlx(rename = "type")]
    ticket_type: String,
    summary: String,
    description: String,
    affected_name: String,
    affected_role: String,
    affected_tenure_years: i16,
    impact: String,
    urgency: String,
    priority: String,
    state: String,
    visibility: String,
    author_subject: String,
    author_name: String,
    created_at: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct AffectedHuman {
    name: String,
    role: String,
    tenure_years: i16,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct TicketDto {
    number: String,
    #[serde(rename = "type")]
    ticket_type: String,
    summary: String,
    description: String,
    affected_human: AffectedHuman,
    impact: String,
    urgency: String,
    priority: String,
    state: String,
    visibility: String,
    /// ISO 8601, UTC.
    created_at: String,
    author_name: String,
}

/// `GET /api/tickets/:number` (AC-006-6): for its author and for Employees, Moderators and Admins. Everyone
/// else, signed in or not, gets the same `404` as a ticket that doesn't exist.
async fn get_ticket(State(auth): State<Arc<Auth>>, headers: HeaderMap, path: Result<Path<String>, PathRejection>) -> Response {
    let Some(number) = path.ok().map(|Path(n)| n).filter(|n| is_ticket_number(n)) else { return not_found() };
    let Some(user) = auth.user_from_headers(&headers).await else { return not_found() };
    let Ok(pool) = auth.pool() else { return not_found() };
    let row = sqlx::query_as::<_, TicketRow>(
        "SELECT number, type, summary, description, affected_name, affected_role, affected_tenure_years, impact, \
                urgency, priority, state, visibility, author_subject, author_name, \
                to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS\"Z\"') AS created_at \
         FROM ticket WHERE number = $1",
    )
    .bind(&number)
    .fetch_optional(pool)
    .await;
    let row = match row {
        Ok(Some(row)) if row.author_subject == user.subject || user.is_staff() => row,
        Ok(_) => return not_found(),
        Err(e) => return unavailable(e),
    };
    no_store(
        Json(TicketDto {
            number: row.number,
            ticket_type: row.ticket_type,
            summary: row.summary,
            description: row.description,
            affected_human: AffectedHuman { name: row.affected_name, role: row.affected_role, tenure_years: row.affected_tenure_years },
            impact: row.impact,
            urgency: row.urgency,
            priority: row.priority,
            state: row.state,
            visibility: row.visibility,
            created_at: row.created_at,
            author_name: row.author_name,
        })
        .into_response(),
    )
}

pub fn router(auth: Arc<Auth>) -> Router {
    Router::new()
        .route("/api/tickets", post(create_ticket))
        .route("/api/tickets/{number}", get(get_ticket))
        .with_state(auth)
}

#[cfg(test)]
mod tests;
