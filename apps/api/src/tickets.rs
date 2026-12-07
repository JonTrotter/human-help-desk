//! Tickets (SPEC-006, CHG-009). A signed-in User or Employee files a ticket about their human. Every new ticket
//! starts `pending` until the Spicy box classifies it (SPEC-009): only its author, Moderators and Admins read it
//! until it's `published` (AC-009-9).

use std::sync::Arc;

use axum::{
    body::{to_bytes, Body},
    extract::{
        rejection::{PathRejection, QueryRejection},
        Path, Query, State,
    },
    http::{header, HeaderMap, HeaderValue, StatusCode},
    response::{IntoResponse, Response},
    routing::{get, post},
    Json, Router,
};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sqlx::postgres::PgPool;

use crate::auth::{can_read, is_author_sql, shows_author_name, Auth, CurrentUser};
use crate::moderation::retention;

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
    s.len() == 10 && TYPES.iter().any(|(_, prefix)| s.starts_with(prefix)) && s[3..].bytes().all(|b| b.is_ascii_digit())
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
    let name = text(
        human.name.as_ref(),
        1,
        60,
        invalid("affectedHuman.name", "Enter the affected human's name, up to 60 characters."),
    )?;
    let role = text(
        human.role.as_ref(),
        1,
        60,
        invalid("affectedHuman.role", "Enter the affected human's role, up to 60 characters."),
    )?;
    let tenure_years = human
        .tenure_years
        .as_ref()
        .and_then(Value::as_i64)
        .filter(|y| (0..=80).contains(y))
        .map(|y| y as i16)
        .ok_or(invalid("affectedHuman.tenureYears", "Enter tenure as a whole number of years from 0 to 80."))?;
    let summary = text(body.summary.as_ref(), 5, 120, invalid("summary", "Enter a summary of 5 to 120 characters."))?;
    let description = text(
        body.description.as_ref(),
        10,
        4000,
        invalid("description", "Enter a description of 10 to 4,000 characters."),
    )?;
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

/// Ticket responses are per-visitor, so none of them may be cached, and a cache must key them on the session
/// cookie (AC-006-12).
fn no_store(mut res: Response) -> Response {
    res.headers_mut().insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    res.headers_mut().insert(header::VARY, HeaderValue::from_static("Cookie"));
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
            return no_store(
                (StatusCode::BAD_REQUEST, Json(ApiError { error: message, field: Some(field) })).into_response(),
            )
        }
    };
    let Ok(pool) = auth.pool() else {
        return error(StatusCode::INTERNAL_SERVER_ERROR, "Tickets aren't available right now.");
    };
    match insert(pool, &ticket, &user.subject, &user.name).await {
        Ok(number) => {
            crate::moderation::wake();
            let mut res = (StatusCode::CREATED, Json(Created { number: number.clone() })).into_response();
            if let Ok(location) = HeaderValue::from_str(&format!("/api/tickets/{number}")) {
                res.headers_mut().insert(header::LOCATION, location);
            }
            no_store(res)
        }
        Err(e) => unavailable(e),
    }
}

/// Writes the ticket. The number comes from the shared sequence (AC-006-3); state and moderation status start as
/// `new` and `pending` (AC-006-5, AC-009-5).
async fn insert(pool: &PgPool, t: &NewTicket, author_subject: &str, author_name: &str) -> Result<String, sqlx::Error> {
    sqlx::query_scalar(
        "INSERT INTO ticket (number, type, summary, description, affected_name, affected_role, affected_tenure_years, \
                             impact, urgency, priority, state, moderation_status, author_subject, author_name) \
         VALUES ($1 || lpad(nextval('ticket_number_seq')::text, 7, '0'), $2, $3, $4, $5, $6, $7, $8, $9, $10, \
                 'new', 'pending', $11, $12) \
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
    moderation_status: String,
    author_subject: String,
    author_name: String,
    is_public: bool,
    content_deleted: bool,
    created_at: String,
    created_epoch: i64,
    now_epoch: i64,
    assignee_subject: Option<String>,
    assignee_name: Option<String>,
}

/// The ticket read, with the creation time and the database clock in the same query (AC-006-33).
fn ticket_sql() -> String {
    format!(
        "SELECT number, type, summary, description, affected_name, affected_role, \
        affected_tenure_years, impact, urgency, priority, state, moderation_status, author_subject, author_name, is_public, \
        assignee_subject, assignee_name, {} AS content_deleted, \
        to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS\"Z\"') AS created_at, \
        floor(extract(epoch FROM created_at))::bigint AS created_epoch, \
        floor(extract(epoch FROM now()))::bigint AS now_epoch \
     FROM ticket WHERE number = $1",
        retention::content_deleted_sql("moderation_status", true)
    )
}

/// One scripted event (AC-006-33).
#[derive(Serialize)]
struct EventDto {
    step: u8,
    kind: &'static str,
    /// ISO 8601, UTC, as `createdAt`.
    at: String,
    text: String,
}

/// The SLA snapshot at the database's `now()` (AC-006-33).
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct SlaDto {
    target_seconds: i64,
    elapsed_seconds: i64,
    paused_note: Option<String>,
    /// True while the reported state is closed (AC-006-117).
    stopped: bool,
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
    /// The moderation status (AC-009-18).
    moderation: String,
    /// Whether anyone, signed in or not, may read it (AC-009-18).
    is_public: bool,
    /// Whether its text was deleted, 30 days after a rejection (AC-009-37). The text fields are then `""`.
    content_deleted: bool,
    /// The appeal state, for the ticket's author only (AC-009-48). `null` for everyone else.
    appeal: Option<crate::moderation::appeals::AuthorAppeal>,
    /// A Moderator's edit, as AC-009-77 lets the reader see it. `null` when there's none.
    moderator_edit: Option<crate::moderation::edits::ModeratorEdit>,
    /// ISO 8601, UTC.
    created_at: String,
    /// `null` for readers `shows_author_name` rejects (AC-006-41 as modified by CHG-032, Q258, Q378).
    author_name: Option<String>,
    /// Oldest first, only for the ticket's readers (AC-006-23).
    replies: Vec<replies::ReplyDto>,
    /// Whether the caller passes `can_reply_to` (AC-006-20).
    can_reply: bool,
    /// Whether the caller passes `can_add_note` (AC-006-99).
    can_add_note: bool,
    /// Scripted events due now, in step order (AC-006-33).
    events: Vec<EventDto>,
    sla: SlaDto,
    /// The caller's capacity, `"agent"` or `"requester"`, or `null` (AC-006-114).
    state_actor: Option<&'static str>,
    /// The states the caller may move the ticket to (AC-006-113, AC-006-114).
    state_targets: Vec<&'static str>,
    /// Every recorded state change, oldest first (AC-006-114).
    state_changes: Vec<state::StateChangeDto>,
    /// `"you"`, `"agent"` or `null` (AC-006-133). Never the subject.
    assignee: Option<&'static str>,
    /// The assignee's name for readers `shows_author_name` allows, else `null` (AC-006-133).
    assignee_name: Option<String>,
    /// The latest assignment change's `id`, the route's `from` (AC-006-133).
    assignment_id: Option<i64>,
    /// The assignment actions the caller may take (AC-006-132, AC-006-133).
    assign_targets: Vec<&'static str>,
    /// Every assignment change, oldest first (AC-006-133).
    assignment_changes: Vec<assign::AssignmentChangeDto>,
}

/// What a reader learns about a ticket's assignee (AC-006-133, AC-006-141): `"you"`, `"agent"` or `None`, and the
/// name only where `shows_author_name` allows it. Ticket Detail and the queue both call this, so they never disagree.
fn assignee_view(
    viewer: Option<&CurrentUser>,
    assignee_subject: Option<&str>,
    assignee_name: Option<String>,
) -> (Option<&'static str>, Option<String>) {
    match assignee_subject {
        None => (None, None),
        Some(a) if assign::is_assignee(viewer, Some(a)) => (Some("you"), assignee_name),
        Some(a) => (Some("agent"), assignee_name.filter(|_| shows_author_name(viewer, a))),
    }
}

/// `GET /api/tickets/:number` (AC-006-6, AC-006-41): for anyone once it's public, for its author, Moderators and
/// Admins, and for Employees once it's `published` (AC-009-30). Everyone else, signed in or not, gets the same `404`
/// as a ticket that doesn't exist.
async fn get_ticket(
    State(auth): State<Arc<Auth>>,
    headers: HeaderMap,
    path: Result<Path<String>, PathRejection>,
) -> Response {
    let Some(number) = path.ok().map(|Path(n)| n).filter(|n| is_ticket_number(n)) else {
        return not_found();
    };
    let user = auth.user_from_headers(&headers).await;
    let viewer = user.as_ref();
    let Ok(pool) = auth.pool() else {
        return not_found();
    };
    let row = sqlx::query_as::<_, TicketRow>(&ticket_sql()).bind(&number).fetch_optional(pool).await;
    let row = match row {
        Ok(Some(row)) if can_read(viewer, &row.author_subject, &row.moderation_status, row.is_public) => row,
        Ok(_) => return not_found(),
        Err(e) => return unavailable(e),
    };
    // Replies are read only after the read check passes (AC-006-23).
    // Which replies a reader gets is its own rule, apart from names (AC-006-41 as modified by CHG-032).
    let full_reader = viewer.is_some_and(|u| u.is_author(&row.author_subject) || u.is_staff());
    // Which notes a reader gets is `reads_notes`, in the same statement (AC-006-99).
    let reads_notes = viewer.is_some_and(|u| u.reads_notes(&row.author_subject));
    let mut replies = match replies::fetch_replies(pool, &row.number, viewer, full_reader, reads_notes).await {
        Ok(r) => r,
        Err(e) => return unavailable(e),
    };
    // Appeal states go to the item's author only (AC-009-48).
    let appeal = match author_appeals(pool, viewer, &row, &mut replies).await {
        Ok(a) => a,
        Err(e) => return unavailable(e),
    };
    // Moderator edits: one query for the ticket and its replies, then each as the viewer may see it (AC-009-77).
    let mut edits = match crate::moderation::edits::item_edits(pool, &row.number).await {
        Ok(e) => e,
        Err(e) => return unavailable(e),
    };
    for reply in replies.iter_mut() {
        if let Some((author, edit)) = edits.remove(&Some(reply.id)) {
            reply.moderator_edit = Some(crate::moderation::edits::for_viewer(viewer, &author, edit));
        }
    }
    let moderator_edit =
        edits.remove(&None).map(|(author, edit)| crate::moderation::edits::for_viewer(viewer, &author, edit));
    let can_reply = viewer.is_some_and(|u| u.can_reply_to(&row.author_subject));
    let can_add_note = viewer.is_some_and(|u| u.can_add_note(&row.author_subject));
    // State changes are read only after the read check passes, like replies (AC-006-114).
    let state_changes = match state::fetch_changes(pool, &row.number, viewer).await {
        Ok(c) => c,
        Err(e) => return unavailable(e),
    };
    let changes: Vec<script::Change<'_>> = state_changes.iter().map(state::StateChangeDto::change).collect();
    // The script is computed only after the read check passes (AC-006-33), and stops at the cutoff (AC-006-117).
    let s = script::script(&row.number, &row.priority, row.created_epoch);
    let events = script::due_events_until(&s, row.now_epoch, &changes)
        .map(|e| EventDto { step: e.step, kind: e.kind, at: script::iso_utc(e.at), text: e.text.clone() })
        .collect();
    let state = script::effective_state(&row.state, &s, row.now_epoch).to_owned();
    let sla = script::sla_with_changes(&s, &changes, row.now_epoch, &state);
    drop(changes);
    let (actor, state_targets) =
        state::actor_and_targets(viewer, &row.author_subject, &row.moderation_status, &row.ticket_type, &state);
    // Assignment changes are read only after the read check passes, like state changes (AC-006-133).
    let assignment_changes = match assign::fetch_changes(pool, &row.number, viewer).await {
        Ok(c) => c,
        Err(e) => return unavailable(e),
    };
    let assignment_id = latest_assignment_id(&assignment_changes);
    let assign_targets =
        assign::targets_for(viewer, &row.author_subject, &row.moderation_status, row.assignee_subject.as_deref());
    let (assignee, assignee_name) = assignee_view(viewer, row.assignee_subject.as_deref(), row.assignee_name);
    // Deleted text is blanked here too, so it's masked from day 30 even before the purge runs (AC-009-37).
    let deleted = row.content_deleted;
    let blank = |t: String| if deleted { String::new() } else { t };
    no_store(
        Json(TicketDto {
            number: row.number,
            ticket_type: row.ticket_type,
            summary: blank(row.summary),
            description: blank(row.description),
            affected_human: AffectedHuman {
                name: blank(row.affected_name),
                role: blank(row.affected_role),
                tenure_years: row.affected_tenure_years,
            },
            impact: row.impact,
            urgency: row.urgency,
            priority: row.priority,
            state,
            moderation: row.moderation_status,
            is_public: row.is_public,
            content_deleted: deleted,
            appeal,
            moderator_edit,
            created_at: row.created_at,
            author_name: shows_author_name(viewer, &row.author_subject).then_some(row.author_name),
            replies,
            can_reply,
            can_add_note,
            events,
            sla: SlaDto {
                target_seconds: sla.target_seconds,
                elapsed_seconds: sla.elapsed_seconds,
                paused_note: sla.paused_note,
                stopped: sla.stopped,
            },
            state_actor: actor.map(state::Capacity::as_str),
            state_targets,
            state_changes,
            assignee,
            assignee_name,
            assignment_id,
            assign_targets,
            assignment_changes,
        })
        .into_response(),
    )
}

/// The `id` of the latest change in a list ordered by time, then `id` (AC-006-133).
fn latest_assignment_id(changes: &[assign::AssignmentChangeDto]) -> Option<i64> {
    changes.last().map(|c| c.id)
}

/// Fills `appeal` on the viewer's own replies and returns the ticket's, when the viewer wrote it (AC-009-48).
async fn author_appeals(
    pool: &PgPool,
    viewer: Option<&CurrentUser>,
    row: &TicketRow,
    replies: &mut [replies::ReplyDto],
) -> Result<Option<crate::moderation::appeals::AuthorAppeal>, sqlx::Error> {
    use crate::moderation::{appeals::author_appeal, Kind};
    let Some(user) = viewer else { return Ok(None) };
    let own: Vec<i64> = sqlx::query_scalar(&format!(
        "SELECT id FROM ticket_reply r WHERE r.ticket_number = $1 AND {} \
           AND (r.moderation_status = 'rejected' OR r.moderator_edited_at IS NOT NULL \
                OR EXISTS (SELECT 1 FROM moderation_appeal a WHERE a.item_kind = 'reply' AND a.reply_id = r.id))",
        is_author_sql("r.author_subject", "$2")
    ))
    .bind(&row.number)
    .bind(&user.subject)
    .fetch_all(pool)
    .await?;
    for reply in replies.iter_mut().filter(|r| own.contains(&r.id)) {
        reply.appeal = author_appeal(pool, Kind::Reply, None, Some(reply.id)).await?;
    }
    if !user.is_author(&row.author_subject) {
        return Ok(None);
    }
    author_appeal(pool, Kind::Ticket, Some(&row.number), None).await
}

/// Ticket Queue page size (AC-006-13).
pub const PAGE_SIZE: i64 = 20;

/// Queue tabs (AC-006-13). `resolved` covers `resolved`, `resolved_disputed` and `rejected`; `open` is the rest.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Tab {
    Open,
    Resolved,
    All,
}

impl Tab {
    fn as_str(self) -> &'static str {
        match self {
            Self::Open => "open",
            Self::Resolved => "resolved",
            Self::All => "all",
        }
    }
}

/// A validated `GET /api/tickets` query (AC-006-13).
#[derive(Debug, PartialEq, Eq)]
pub struct ListQuery {
    pub tab: Tab,
    /// Trimmed, 1–100 Unicode scalar values.
    pub q: Option<String>,
    /// 1-based.
    pub page: u32,
    /// `mine=true`: only the session's own tickets, whatever the role (AC-006-19).
    pub mine: bool,
    /// `visibility`: only public or only non-public tickets, within the scope (AC-006-85).
    pub visibility: Option<Visibility>,
    /// `sort`: the order of the rows only, never which rows (AC-006-105, AC-006-106).
    pub sort: Sort,
    /// `type`: only tickets of this type, a slug from `TYPES`, never the request's text (AC-006-127).
    pub ticket_type: Option<&'static str>,
    /// `priority`: only tickets of this priority, from `PRIORITIES`, never the request's text (AC-006-127).
    pub priority: Option<&'static str>,
    /// `assignee`: only the caller's tickets, or only unassigned ones, within the scope (AC-006-136).
    pub assignee: Option<AssigneeFilter>,
}

/// The queue's `assignee` filter (AC-006-136). Each maps to a fixed clause; `me` binds only the session's subject.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum AssigneeFilter {
    Me,
    Unassigned,
}

/// The repeated-parameter message (AC-006-136).
pub const REPEATED: &str =
    "Send each of tab, q, page, mine, visibility, sort, type, priority and assignee at most once.";

/// The `ticket.priority` `CHECK`'s values (AC-006-127).
pub const PRIORITIES: [&str; 4] = ["P1", "P2", "P3", "P4"];

/// The queue's order (AC-006-105). Each value maps to a fixed `ORDER BY` constant, so the request's text never
/// reaches the SQL. Every order ends with the unique `number`, so paging never repeats or skips a ticket.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum Sort {
    #[default]
    Newest,
    Oldest,
    Priority,
}

impl Sort {
    /// The `ORDER BY` clause for this order. `priority` is `P1` to `P4` by its `CHECK`, so `ASC` is `P1` first.
    pub fn order_by(self) -> &'static str {
        match self {
            Self::Newest => "created_at DESC, number DESC",
            Self::Oldest => "created_at ASC, number ASC",
            Self::Priority => "priority ASC, created_at DESC, number DESC",
        }
    }
}

/// The queue's `visibility` filter (AC-006-85). It only narrows the scope `scope_for` chose.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Visibility {
    Public,
    Private,
}

impl Visibility {
    fn as_str(self) -> &'static str {
        match self {
            Self::Public => "public",
            Self::Private => "private",
        }
    }
}

/// Parses `tab`, `q`, `page`, `mine`, `visibility`, `sort`, `type`, `priority` and `assignee`. A repeated or invalid value is an error. Other parameters are ignored.
pub fn parse_list_query(pairs: Vec<(String, String)>) -> Result<ListQuery, &'static str> {
    let (mut tab, mut q, mut page, mut mine, mut visibility, mut sort) = (None, None, None, None, None, None);
    let (mut ticket_type, mut priority, mut assignee) = (None, None, None);
    for (key, value) in pairs {
        let slot = match key.as_str() {
            "tab" => &mut tab,
            "q" => &mut q,
            "page" => &mut page,
            "mine" => &mut mine,
            "visibility" => &mut visibility,
            "sort" => &mut sort,
            "type" => &mut ticket_type,
            "priority" => &mut priority,
            "assignee" => &mut assignee,
            _ => continue,
        };
        if slot.replace(value).is_some() {
            return Err(REPEATED);
        }
    }
    let tab = match tab.as_deref() {
        None | Some("open") => Tab::Open,
        Some("resolved") => Tab::Resolved,
        Some("all") => Tab::All,
        Some(_) => return Err("Choose a tab: open, resolved or all."),
    };
    let q = match q {
        None => None,
        Some(q) => {
            let q = q.trim();
            if !(1..=100).contains(&q.chars().count()) {
                return Err("Enter a filter of 1 to 100 characters.");
            }
            Some(q.to_owned())
        }
    };
    let page = match page {
        None => 1,
        Some(p) => p
            .bytes()
            .all(|b| b.is_ascii_digit())
            .then(|| p.parse::<u32>().ok())
            .flatten()
            .filter(|&n| n >= 1)
            .ok_or("Enter a page number of 1 or more.")?,
    };
    let mine = match mine.as_deref() {
        None => false,
        Some("true") => true,
        Some(_) => return Err("Set mine to true, or leave it out."),
    };
    let visibility = match visibility.as_deref() {
        None => None,
        Some("public") => Some(Visibility::Public),
        Some("private") => Some(Visibility::Private),
        Some(_) => return Err("Set visibility to public or private, or leave it out."),
    };
    let sort = match sort.as_deref() {
        None | Some("newest") => Sort::Newest,
        Some("oldest") => Sort::Oldest,
        Some("priority") => Sort::Priority,
        Some(_) => return Err("Sort by newest, oldest or priority, or leave it out."),
    };
    // The API's own `&'static str`: the request's text only picks the entry (AC-006-127).
    let ticket_type = match ticket_type {
        None => None,
        Some(t) => Some(
            TYPES
                .iter()
                .map(|(slug, _)| *slug)
                .find(|slug| *slug == t)
                .ok_or("Set type to incident, request, problem or change, or leave it out.")?,
        ),
    };
    let priority = match priority {
        None => None,
        Some(p) => {
            Some(PRIORITIES.into_iter().find(|v| *v == p).ok_or("Set priority to P1, P2, P3 or P4, or leave it out.")?)
        }
    };
    let assignee = match assignee.as_deref() {
        None => None,
        Some("me") => Some(AssigneeFilter::Me),
        Some("none") => Some(AssigneeFilter::Unassigned),
        Some(_) => return Err("Set assignee to me or none, or leave it out."),
    };
    Ok(ListQuery { tab, q, page, mine, visibility, sort, ticket_type, priority, assignee })
}

/// `q` as an `ILIKE … ESCAPE '\'` substring pattern, with `%`, `_` and `\` matched literally (AC-006-13).
pub fn like_pattern(q: &str) -> String {
    let mut out = String::with_capacity(q.len() + 2);
    out.push('%');
    for c in q.chars() {
        if matches!(c, '%' | '_' | '\\') {
            out.push('\\');
        }
        out.push(c);
    }
    out.push('%');
    out
}

/// Whose tickets a visitor may list (AC-006-12, AC-006-40, AC-009-9).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Scope<'a> {
    /// Only public tickets: signed out.
    Public,
    /// The visitor's own tickets and every public one: a signed-in account without a staff role.
    OwnOrPublic(&'a str),
    /// Only the visitor's own tickets: `mine=true`.
    Own(&'a str),
    /// The visitor's own tickets and every `published` one: Employees.
    OwnOrPublished(&'a str),
    /// Every ticket: Moderators and Admins.
    All,
}

impl<'a> Scope<'a> {
    /// `(all, author, published_too, public_too)` for the SQL. Each widens the scope; with all false and no
    /// author, nothing matches.
    fn binds(self) -> (bool, Option<&'a str>, bool, bool) {
        match self {
            Self::Public => (false, None, false, true),
            Self::OwnOrPublic(s) => (false, Some(s), false, true),
            Self::Own(s) => (false, Some(s), false, false),
            Self::OwnOrPublished(s) => (false, Some(s), true, false),
            Self::All => (true, None, false, false),
        }
    }
}

/// The one place that decides whose tickets a visitor may list (AC-006-12, AC-006-40). Signed out sees public
/// tickets, Moderators and Admins all, Employees their own and every published one, everyone else their own and
/// every public one. `mine` only narrows: it always means the session's own subject, never a value from the
/// request (AC-006-19). Signed-out `mine` is refused before this is called.
pub fn scope_for(user: Option<&CurrentUser>, mine: bool) -> Scope<'_> {
    let Some(user) = user else { return Scope::Public };
    let own = user.subject.as_str();
    if mine {
        Scope::Own(own)
    } else if user.sees_unpublished() {
        Scope::All
    } else if user.is_staff() {
        Scope::OwnOrPublished(own)
    } else {
        Scope::OwnOrPublic(own)
    }
}

/// The filter every queue query shares. `$1` is "every ticket", `$2` the author scope (tested through
/// `is_author_sql`, so a `system:` row is never the reader's own, AC-003-46), `$3` whether published tickets are in
/// scope too, `$4` whether public ones are, `$5` the `ILIKE` pattern (`NULL` = no filter), `$6` the visibility
/// (`NULL`, `public` or `private`, cast to `text` at every use), ANDed after the scope so it only narrows it
/// (AC-006-85). `$7` is the type and `$8` the priority (`NULL` = any, cast to `text` at every use), ANDed the
/// same way so they only narrow (AC-006-128). `$9` is the caller's subject for `assignee=me` (`NULL` otherwise,
/// cast to `text` at every use); `assignee` adds a fixed clause, ANDed after the scope so it only narrows
/// (AC-006-136). Every value is bound, and the scope is applied here, never after fetching (AC-006-14, AC-006-40).
pub fn list_where(assignee: Option<AssigneeFilter>) -> String {
    let assignee = match assignee {
        None => "",
        Some(AssigneeFilter::Me) => " AND assignee_subject = $9::text",
        Some(AssigneeFilter::Unassigned) => " AND assignee_subject IS NULL",
    };
    format!(
        "($1::bool OR {own} OR ($3::bool AND moderation_status = 'published') \
        OR ($4::bool AND is_public)) \
     AND ($5::text IS NULL OR number ILIKE $5 ESCAPE '\\' \
          OR (summary ILIKE $5 ESCAPE '\\' AND NOT {deleted})) \
     AND ($6::text IS NULL OR ($6::text = 'public' AND is_public) OR ($6::text = 'private' AND NOT is_public)) \
     AND ($7::text IS NULL OR type = $7::text) \
     AND ($8::text IS NULL OR priority = $8::text){assignee}",
        own = is_author_sql("author_subject", "$2::text"),
        deleted = retention::content_deleted_sql("moderation_status", true)
    )
}

/// `$10` is the tab. `resolved` and `rejected` states are the Resolved tab.
const TAB_WHERE: &str = "($10 = 'all' OR ($10 = 'resolved') = (state IN ('resolved', 'resolved_disputed', 'rejected')))";

#[derive(sqlx::FromRow)]
struct QueueRow {
    number: String,
    #[sqlx(rename = "type")]
    ticket_type: String,
    summary: String,
    affected_name: String,
    affected_role: String,
    affected_tenure_years: i16,
    priority: String,
    state: String,
    content_deleted: bool,
    is_public: bool,
    moderation_status: String,
    assignee_subject: Option<String>,
    assignee_name: Option<String>,
    created_at: String,
    created_epoch: i64,
    now_epoch: i64,
}

/// The queue row's columns. The creation time and the database clock come in the same query, so a row's state
/// agrees with Ticket Detail at the same moment (AC-006-34).
fn queue_columns() -> String {
    format!(
        "SELECT number, type, summary, affected_name, affected_role, affected_tenure_years, \
        priority, state, {} AS content_deleted, is_public, moderation_status, assignee_subject, assignee_name, to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS\"Z\"') AS created_at, \
        floor(extract(epoch FROM created_at))::bigint AS created_epoch, \
        floor(extract(epoch FROM now()))::bigint AS now_epoch",
        retention::content_deleted_sql("moderation_status", true)
    )
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct QueueItem {
    number: String,
    #[serde(rename = "type")]
    ticket_type: String,
    summary: String,
    priority: String,
    state: String,
    created_at: String,
    /// "Name (Role, N yrs)", as on Ticket Detail (AC-006-9). `""` once the text is deleted (AC-009-37).
    affected_human: String,
    /// Whether its text was deleted (AC-009-37). `summary` and `affectedHuman` are then `""`.
    content_deleted: bool,
    /// Whether anyone can read it, signed out included (AC-006-87), from the same row.
    is_public: bool,
    /// The moderation status, as Ticket Detail's `moderation` (AC-006-93), from the same row. The scope only lists
    /// rows whose status the reader may already read, so it tells them nothing new (AC-006-94).
    moderation: String,
    /// `"you"`, `"agent"` or `null`, as Ticket Detail's `assignee` for the same reader (AC-006-141).
    assignee: Option<&'static str>,
    /// The assignee's name where Ticket Detail shows it, else `null` (AC-006-141). No subject is ever sent.
    assignee_name: Option<String>,
}

#[derive(Serialize, sqlx::FromRow)]
struct Counts {
    open: i64,
    resolved: i64,
    all: i64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct QueuePage {
    tickets: Vec<QueueItem>,
    total: i64,
    page: u32,
    page_size: i64,
    counts: Counts,
}

fn affected_display(name: &str, role: &str, years: i16) -> String {
    format!("{name} ({role}, {years} {})", if years == 1 { "yr" } else { "yrs" })
}

/// `GET /api/tickets` (AC-006-12 to AC-006-14, AC-006-19, AC-006-39): the visitor's queue page. Signed out, it's
/// the public queue, but `mine` is `401` before any other parameter is read.
async fn list_tickets(
    State(auth): State<Arc<Auth>>,
    headers: HeaderMap,
    query: Result<Query<Vec<(String, String)>>, QueryRejection>,
) -> Response {
    let user = auth.user_from_headers(&headers).await;
    let asks_mine = query.as_ref().is_ok_and(|Query(pairs)| pairs.iter().any(|(k, _)| k == "mine"));
    if user.is_none() && asks_mine {
        return error(StatusCode::UNAUTHORIZED, "You're not signed in. Sign in to see your tickets.");
    }
    // `assignee=me` needs a session, checked right after `mine` (AC-006-136); `assignee=none` applies signed out.
    let asks_me = query.as_ref().is_ok_and(|Query(pairs)| pairs.iter().any(|(k, v)| k == "assignee" && v == "me"));
    if user.is_none() && asks_me {
        return error(StatusCode::UNAUTHORIZED, "You're not signed in. Sign in to see your tickets.");
    }
    let parsed = match query {
        Ok(Query(pairs)) => parse_list_query(pairs),
        Err(_) => Err("Check the tab, filter and page, and try again."),
    };
    let query = match parsed {
        Ok(q) => q,
        Err(message) => return error(StatusCode::BAD_REQUEST, message),
    };
    let Ok(pool) = auth.pool() else {
        return error(StatusCode::INTERNAL_SERVER_ERROR, "Tickets aren't available right now.");
    };
    match fetch_queue(pool, scope_for(user.as_ref(), query.mine), user.as_ref(), &query).await {
        Ok(page) => no_store(Json(page).into_response()),
        Err(e) => unavailable(e),
    }
}

async fn fetch_queue(
    pool: &PgPool,
    scope: Scope<'_>,
    viewer: Option<&CurrentUser>,
    query: &ListQuery,
) -> Result<QueuePage, sqlx::Error> {
    let me = viewer.map(|u| u.subject.as_str());
    // Only the session's own subject, and only for `assignee=me` (AC-006-136).
    let assignee_bind = me.filter(|_| query.assignee == Some(AssigneeFilter::Me));
    let pattern = query.q.as_deref().map(like_pattern);
    let (all, author, published_too, public_too) = scope.binds();
    let visibility = query.visibility.map(Visibility::as_str);
    // One grouped query for all three tab counts, in the visitor's scope and filter.
    let counts = sqlx::query_as::<_, Counts>(&format!(
        "SELECT count(*) FILTER (WHERE state NOT IN ('resolved', 'resolved_disputed', 'rejected')) AS open, \
                count(*) FILTER (WHERE state IN ('resolved', 'resolved_disputed', 'rejected')) AS resolved, \
                count(*) AS all \
         FROM ticket WHERE {}",
        list_where(query.assignee)
    ))
    .bind(all)
    .bind(author)
    .bind(published_too)
    .bind(public_too)
    .bind(&pattern)
    .bind(visibility)
    .bind(query.ticket_type)
    .bind(query.priority)
    .bind(assignee_bind)
    .fetch_one(pool)
    .await?;
    let total = match query.tab {
        Tab::Open => counts.open,
        Tab::Resolved => counts.resolved,
        Tab::All => counts.all,
    };
    let offset = i64::from(query.page - 1) * PAGE_SIZE;
    let rows = sqlx::query_as::<_, QueueRow>(&format!(
        "{} \
         FROM ticket WHERE {} AND {TAB_WHERE} \
         ORDER BY {} LIMIT $11 OFFSET $12",
        queue_columns(),
        list_where(query.assignee),
        // A fixed constant chosen by the parsed enum, never the request's text (AC-006-105).
        query.sort.order_by()
    ))
    .bind(all)
    .bind(author)
    .bind(published_too)
    .bind(public_too)
    .bind(&pattern)
    .bind(visibility)
    .bind(query.ticket_type)
    .bind(query.priority)
    .bind(assignee_bind)
    .bind(query.tab.as_str())
    .bind(PAGE_SIZE)
    .bind(offset)
    .fetch_all(pool)
    .await?;
    let tickets = rows
        .into_iter()
        .map(|r| {
            let (assignee, assignee_name) = assignee_view(viewer, r.assignee_subject.as_deref(), r.assignee_name);
            QueueItem {
            // The scripted state (AC-006-34). Tabs, counts and `q` still filter on the stored column.
            state: script::effective_state(&r.state, &script::script(&r.number, &r.priority, r.created_epoch), r.now_epoch)
                .to_owned(),
            affected_human: if r.content_deleted {
                String::new()
            } else {
                affected_display(&r.affected_name, &r.affected_role, r.affected_tenure_years)
            },
            number: r.number,
            ticket_type: r.ticket_type,
            summary: if r.content_deleted { String::new() } else { r.summary },
            content_deleted: r.content_deleted,
            is_public: r.is_public,
            moderation: r.moderation_status,
            priority: r.priority,
            created_at: r.created_at,
            assignee,
            assignee_name,
        }})
        .collect();
    Ok(QueuePage { tickets, total, page: query.page, page_size: PAGE_SIZE, counts })
}

pub fn router(auth: Arc<Auth>) -> Router {
    Router::new()
        .route("/api/tickets", post(create_ticket).get(list_tickets))
        .route("/api/tickets/{number}", get(get_ticket))
        .route("/api/tickets/{number}/replies", post(replies::create_reply))
        .route("/api/tickets/{number}/notes", post(replies::create_note))
        .route("/api/tickets/{number}/state", post(state::change_state))
        .route("/api/tickets/{number}/assignee", post(assign::change_assignee))
        // A persona's public filings and replies (SPEC-008, AC-008-16). It reads tickets, so it lives here.
        .route("/api/bots/{handle}/activity", get(activity::bot_activity))
        .with_state(auth)
}

mod activity;
pub mod assign;
pub(crate) mod replies;
pub mod state;
pub mod demo;
pub mod script;
pub mod generator;
pub mod suggest;

#[cfg(test)]
mod tests;
