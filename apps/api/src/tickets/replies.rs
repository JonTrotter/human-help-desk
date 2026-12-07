//! Ticket replies (SPEC-006, CHG-015). The ticket's author and Employees reply on Ticket Detail. Every reply
//! starts `pending` until the Spicy box classifies it (SPEC-009, AC-009-9).

use std::sync::Arc;

use axum::{
    body::{to_bytes, Body},
    extract::{rejection::PathRejection, Path, State},
    http::{header, HeaderMap, HeaderValue, StatusCode},
    response::{IntoResponse, Response},
    Json,
};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sqlx::postgres::PgPool;

use super::{
    error, is_ticket_number, no_store, not_found, unavailable, ApiError, FieldError,
    TICKET_MAX_BYTES,
};
use crate::auth::{can_read, is_author_sql, Auth, CurrentUser};
use crate::moderation::retention;

/// Reply bodies over this many bytes get `413` (AC-006-21). 2,000 astral characters sent as `\uXXXX\uXXXX`
/// escapes are 24,000 bytes, so any JSON encoding of a valid reply fits.
pub const REPLY_MAX_BYTES: usize = TICKET_MAX_BYTES;

/// A reply's longest body, in Unicode scalar values (AC-006-21).
pub const REPLY_MAX_CHARS: usize = 2000;

/// The most replies one ticket can hold (AC-006-24).
pub const MAX_REPLIES: i64 = 200;

pub const REQUIRED: &str = "Required. Replies cannot be left blank.";
pub const TOO_LONG: &str = "Keep replies to 2,000 characters or fewer.";
pub const LIMIT_REACHED: &str =
    "This ticket has reached 200 replies. Submit a new ticket to continue.";

/// The most internal notes one ticket can hold, counted apart from its replies (AC-006-100).
pub const MAX_NOTES: i64 = 50;

pub const NOTE_LIMIT_REACHED: &str = "This ticket has reached 50 internal notes.";
pub const NOTE_FORBIDDEN: &str =
    "Your account can't add internal notes to this ticket. Only Agents who didn't file it can.";

/// The request body's shape: exactly one field, `body`, which is a string (AC-006-21 step 6). Everything else comes from the server
/// (AC-006-22), so `authorName`, `authorRole` or `moderation` in the body are rejected here.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct NewReplyBody {
    pub body: String,
}

/// Parses the request body: a JSON object with exactly one string field, `body` (AC-006-21 step 6). Serde accepts a
/// one-element array for a one-field struct, so the object check comes first.
pub fn parse_reply_body(bytes: &[u8]) -> Option<NewReplyBody> {
    match serde_json::from_slice::<Value>(bytes).ok()? {
        v @ Value::Object(_) => serde_json::from_value(v).ok(),
        _ => None,
    }
}

/// Trims the body and checks it's 1–2,000 Unicode scalar values (AC-006-21). Whitespace-only counts as empty.
pub fn validate_reply(body: &NewReplyBody) -> Result<String, FieldError> {
    let err = |message| FieldError {
        field: "body",
        message,
    };
    let s = body.body.trim();
    match s.chars().count() {
        0 => Err(err(REQUIRED)),
        n if n > REPLY_MAX_CHARS => Err(err(TOO_LONG)),
        _ => Ok(s.to_owned()),
    }
}

/// The role label, fixed when the reply is written (AC-006-22).
pub fn author_role(reply_author_subject: &str, ticket_author_subject: &str) -> &'static str {
    if reply_author_subject == ticket_author_subject {
        "requester"
    } else {
        "agent"
    }
}

/// One reply as `GET /api/tickets/:number` and the reply endpoint return it (AC-006-23). Never the subject.
#[derive(Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct ReplyDto {
    pub id: i64,
    pub body: String,
    /// `null` for a reader who isn't the reply's author and doesn't read the whole ticket (AC-006-41).
    pub author_name: Option<String>,
    pub author_role: String,
    /// ISO 8601, UTC.
    pub created_at: String,
    /// The moderation status (AC-009-18).
    #[sqlx(rename = "moderation_status")]
    pub moderation: String,
    /// Whether anyone may read it (AC-009-18).
    pub is_public: bool,
    /// Whether its text was deleted, 30 days after a rejection (AC-009-37). `body` is then `""`.
    pub content_deleted: bool,
    /// Whether it's an internal note, which the requester and the public never get (AC-006-99).
    pub internal: bool,
    /// The appeal state, for the reply's author only (AC-009-48). `null` for everyone else.
    #[sqlx(skip)]
    pub appeal: Option<crate::moderation::appeals::AuthorAppeal>,
    /// A Moderator's edit, as AC-009-77 lets the reader see it. `null` when there's none.
    #[sqlx(skip)]
    pub moderator_edit: Option<crate::moderation::edits::ModeratorEdit>,
}

const REPLY_COLUMNS: &str = "id, body, author_name, author_role, moderation_status, is_public, internal, \
     content_purged_at IS NOT NULL AS content_deleted, \
     to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS\"Z\"') AS created_at";

/// The ticket's replies the caller may see, oldest first (AC-006-23, AC-006-41). A full reader (the ticket's author
/// or `is_staff()`) sees published replies, their own and, for Moderators and Admins, every reply. Everyone else
/// sees only public replies. A reply's name goes only to its author, Moderators and Admins (AC-009-30 as modified
/// by CHG-032). An internal note also needs `reads_notes`, or to be the reader's own (AC-006-99), in the same
/// statement. Applied in SQL, never after fetching.
pub async fn fetch_replies(
    pool: &PgPool,
    number: &str,
    viewer: Option<&CurrentUser>,
    full_reader: bool,
    reads_notes: bool,
) -> Result<Vec<ReplyDto>, sqlx::Error> {
    let deleted = retention::content_deleted_sql("moderation_status", true);
    // The author test is `is_author` in SQL, so a `system:` reply is never the reader's own (AC-003-46).
    let own = is_author_sql("author_subject", "$2::text");
    // Deleted text is blanked in the read, so it's masked from day 30 even before the purge runs (AC-009-37).
    sqlx::query_as::<_, ReplyDto>(&format!(
        "SELECT id, CASE WHEN {deleted} THEN '' ELSE body END AS body, \
                CASE WHEN author_subject <> 'system:deleted' AND ($3::bool OR {own}) THEN author_name END AS author_name, \
                author_role, moderation_status, is_public, internal, {deleted} AS content_deleted, \
                to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS\"Z\"') AS created_at \
         FROM ticket_reply WHERE ticket_number = $1 \
           AND (is_public OR ($4::bool AND (moderation_status = 'published' OR {own} OR $3::bool))) \
           AND (NOT internal OR $5::bool OR {own}) \
         ORDER BY created_at, id"
    ))
    .bind(number)
    .bind(viewer.map(|u| u.subject.as_str()))
    .bind(viewer.is_some_and(CurrentUser::sees_unpublished))
    .bind(full_reader)
    .bind(reads_notes)
    .fetch_all(pool)
    .await
}

enum InsertError {
    Full,
    Gone,
    Db(sqlx::Error),
}

impl From<sqlx::Error> for InsertError {
    fn from(e: sqlx::Error) -> Self {
        Self::Db(e)
    }
}

/// Locks the ticket's row, counts its replies (or, for a note, its notes) and inserts the new one in one
/// transaction, so concurrent posts can't pass the limit (AC-006-24, AC-006-100). Replies and notes are counted
/// apart, so notes never bring a requester's reply closer to the `409`.
async fn insert_reply(
    pool: &PgPool,
    number: &str,
    body: &str,
    user: &CurrentUser,
    role: &str,
    internal: bool,
) -> Result<ReplyDto, InsertError> {
    let mut tx = pool.begin().await?;
    let locked: Option<String> =
        sqlx::query_scalar("SELECT number FROM ticket WHERE number = $1 FOR UPDATE")
            .bind(number)
            .fetch_optional(&mut *tx)
            .await?;
    if locked.is_none() {
        return Err(InsertError::Gone);
    }
    let count: i64 =
        sqlx::query_scalar("SELECT count(*) FROM ticket_reply WHERE ticket_number = $1 AND internal = $2")
            .bind(number)
            .bind(internal)
            .fetch_one(&mut *tx)
            .await?;
    if count >= if internal { MAX_NOTES } else { MAX_REPLIES } {
        return Err(InsertError::Full);
    }
    let reply = sqlx::query_as::<_, ReplyDto>(&format!(
        "INSERT INTO ticket_reply (ticket_number, body, author_subject, author_name, author_role, moderation_status, internal) \
         VALUES ($1, $2, $3, $4, $5, 'pending', $6) RETURNING {REPLY_COLUMNS}"
    ))
    .bind(number)
    .bind(body)
    .bind(&user.subject)
    .bind(&user.name)
    .bind(role)
    .bind(internal)
    .fetch_one(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(reply)
}

/// `POST /api/tickets/:number/replies` (AC-006-20 to AC-006-24). The first failure wins: origin, session,
/// readable ticket, reply permission, size, shape, body, limit.
pub async fn create_reply(
    State(auth): State<Arc<Auth>>,
    headers: HeaderMap,
    path: Result<Path<String>, PathRejection>,
    body: Body,
) -> Response {
    create(auth, headers, path, body, false).await
}

/// `POST /api/tickets/:number/notes` (AC-006-100). AC-006-21's checks in its order, except that step 4 is
/// `can_add_note`. A note is always written as `agent` and, like a reply, starts `pending`.
pub async fn create_note(
    State(auth): State<Arc<Auth>>,
    headers: HeaderMap,
    path: Result<Path<String>, PathRejection>,
    body: Body,
) -> Response {
    create(auth, headers, path, body, true).await
}

async fn create(
    auth: Arc<Auth>,
    headers: HeaderMap,
    path: Result<Path<String>, PathRejection>,
    body: Body,
    internal: bool,
) -> Response {
    if !auth.is_same_origin(&headers) {
        return error(
            StatusCode::FORBIDDEN,
            "Send replies from Human Help Desk itself.",
        );
    }
    let Some(user) = auth.user_from_headers(&headers).await else {
        return error(
            StatusCode::UNAUTHORIZED,
            "You're not signed in. Sign in and try again.",
        );
    };
    let Some(number) = path.ok().map(|Path(n)| n).filter(|n| is_ticket_number(n)) else {
        return not_found();
    };
    let Ok(pool) = auth.pool() else {
        return not_found();
    };
    let author: Option<(String, String, bool)> =
        match sqlx::query_as("SELECT author_subject, moderation_status, is_public FROM ticket WHERE number = $1")
            .bind(&number)
            .fetch_optional(pool)
            .await
        {
            Ok(a) => a,
            Err(e) => return unavailable(e),
        };
    // The AC-006-6 read rule (AC-009-9). Everyone else gets the same 404 as GET.
    let Some((author, _, _)) = author.filter(|(a, status, public)| can_read(Some(&user), a, status, *public)) else {
        return not_found();
    };
    if internal && !user.can_add_note(&author) {
        return error(StatusCode::FORBIDDEN, NOTE_FORBIDDEN);
    }
    if !internal && !user.can_reply_to(&author) {
        return error(
            StatusCode::FORBIDDEN,
            "Your account can't reply to this ticket. Only the requester and Agents can.",
        );
    }
    let Ok(bytes) = to_bytes(body, REPLY_MAX_BYTES).await else {
        return error(
            StatusCode::PAYLOAD_TOO_LARGE,
            "The reply is too large. Shorten it and try again.",
        );
    };
    let Some(parsed) = parse_reply_body(&bytes) else {
        return error(
            StatusCode::BAD_REQUEST,
            "Send the reply as a JSON object with only a body field.",
        );
    };
    let text = match validate_reply(&parsed) {
        Ok(t) => t,
        Err(FieldError { field, message }) => {
            return no_store(
                (
                    StatusCode::BAD_REQUEST,
                    Json(ApiError {
                        error: message,
                        field: Some(field),
                    }),
                )
                    .into_response(),
            )
        }
    };
    match insert_reply(
        pool,
        &number,
        &text,
        &user,
        if internal { "agent" } else { author_role(&user.subject, &author) },
        internal,
    )
    .await
    {
        Ok(reply) => {
            crate::moderation::wake();
            let mut res = (StatusCode::CREATED, Json(reply)).into_response();
            if let Ok(location) = HeaderValue::from_str(&format!("/api/tickets/{number}")) {
                res.headers_mut().insert(header::LOCATION, location);
            }
            no_store(res)
        }
        Err(InsertError::Full) => error(StatusCode::CONFLICT, if internal { NOTE_LIMIT_REACHED } else { LIMIT_REACHED }),
        Err(InsertError::Gone) => not_found(),
        Err(InsertError::Db(e)) => unavailable(e),
    }
}
