//! Moderation edits (SPEC-009, CHG-061, AC-009-71 to AC-009-77). A Moderator can publish a held ticket or reply
//! with parts of its text removed: every removed part reads `[removed]`, and the API refuses anything else. The
//! original text goes to `moderation_edit`, kept 30 days for the author, Moderators and Admins.

use std::{collections::HashMap, sync::Arc};

use axum::{
    body::{to_bytes, Body},
    extract::{Path, State},
    http::{header, HeaderMap, HeaderValue, StatusCode},
    response::{IntoResponse, Response},
    Json,
};
use serde::Serialize;
use serde_json::{json, Map, Value};
use sqlx::postgres::PgPool;

use super::{
    error, field_error, insert_decision, no_store, not_found, parse_item, policy, retention, sha256_hex, ticket_text,
    unavailable, Kind, ALREADY_REVIEWED, NOTE_MAX_CHARS, OWN_CONTENT,
};
use crate::{
    auth::{Auth, CurrentUser},
    tickets::{replies::REPLY_MAX_CHARS, TICKET_MAX_BYTES},
};

/// The marker that replaces each removed part (AC-009-72).
pub const MARKER: &str = "[removed]";
/// The most edits one Moderator can make in `EDIT_RATE_WINDOW` (AC-009-73 step 12).
pub const EDIT_RATE_LIMIT: i64 = 30;
/// The rate limit's window, in seconds.
pub const EDIT_RATE_WINDOW: i64 = 3600;
/// The edit reasons, in form order (AC-009-73).
pub const REASONS: [&str; 2] = ["personal_data", "content_policy"];

pub const NOT_REDACTION: &str = "You can only remove text. Replace each part you remove with [removed].";
pub const NO_REASON: &str = "Choose why you're editing it.";
pub const NOTE_TOO_LONG: &str = "Keep notes to 280 characters or fewer.";
pub const UNCHANGED: &str = "Remove something, or approve it as it is.";
pub const NOT_EDITABLE: &str = "This content can't be edited. Approve or reject it.";
pub const RATE_LIMITED: &str = "You've edited 30 items in the last hour. Try again later.";
const SUMMARY_RULE: &str = "Enter a summary of 5 to 120 characters.";
const DESCRIPTION_RULE: &str = "Enter a description of 10 to 4,000 characters.";

/// Whether `edited` only removes text from `original`, each removed part replaced by `[removed]` (AC-009-72). On
/// trimmed text, in Unicode scalars, leftmost-first.
pub fn is_redaction(original: &str, edited: &str) -> bool {
    let o: Vec<char> = original.trim().chars().collect();
    let e = edited.trim();
    let segments: Vec<Vec<char>> = e.split(MARKER).map(|s| s.chars().collect()).collect();
    if segments.len() == 1 {
        return e == original.trim();
    }
    let first = &segments[0];
    let last = &segments[segments.len() - 1];
    if !o.starts_with(first) {
        return false;
    }
    // `end` is where the previous segment ends; the next starts at least one scalar later.
    let mut end = first.len();
    for s in &segments[1..segments.len() - 1] {
        match find(&o, s, end + 1) {
            Some(i) => end = i + s.len(),
            None => return false,
        }
    }
    o.len() >= last.len() && o.len() - last.len() > end && o.ends_with(last)
}

/// The first index at or after `from` where `needle` occurs in `hay`.
fn find(hay: &[char], needle: &[char], from: usize) -> Option<usize> {
    if from + needle.len() > hay.len() {
        return None;
    }
    (from..=hay.len() - needle.len()).find(|&i| hay[i..i + needle.len()] == *needle)
}

/// Whether a Moderator can edit an item (AC-009-71).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Editability {
    Editable,
    NotEditable,
}

/// The one editability rule (AC-009-71), used by the route and by the queue's `editable`: a held ticket or reply
/// that isn't the Moderator's own, with no `sexual/minors` signal at or above `HOLD_CATEGORY`.
pub fn editability(kind: Kind, status: &str, is_own: bool, minors: Option<f64>) -> Editability {
    let ok = matches!(kind, Kind::Ticket | Kind::Reply)
        && status == "held"
        && !is_own
        && !minors.is_some_and(|s| s >= policy::HOLD_CATEGORY);
    if ok {
        Editability::Editable
    } else {
        Editability::NotEditable
    }
}

/// The edited text of one item.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum EditedText {
    Ticket { summary: String, description: String },
    Reply { body: String },
}

/// A valid edit: the trimmed text, the reason code and the trimmed note.
#[derive(Debug, PartialEq, Eq)]
pub struct Edit {
    pub text: EditedText,
    pub reason: &'static str,
    pub note: Option<String>,
}

/// The body's shape (AC-009-73 step 7): a JSON object with exactly the kind's keys, all strings. Returns the map.
pub fn parse_edit_body(bytes: &[u8], kind: Kind) -> Option<Map<String, Value>> {
    let Value::Object(map) = serde_json::from_slice::<Value>(bytes).ok()? else { return None };
    let (required, optional): (&[&str], &[&str]) = match kind {
        Kind::Ticket => (&["summary", "description", "reason"], &["note"]),
        Kind::Reply => (&["body", "reason"], &["note"]),
        Kind::KbRevision => return None,
    };
    let keys_ok = required.iter().all(|k| map.contains_key(*k))
        && map.keys().all(|k| required.contains(&k.as_str()) || optional.contains(&k.as_str()))
        && map.values().all(Value::is_string);
    keys_ok.then_some(map)
}

/// The field rules (AC-009-73 step 8), in key order, against the stored text. Then step 9: something changed.
pub fn validate_edit(
    map: &Map<String, Value>,
    stored: &EditedText,
) -> Result<Edit, (&'static str, &'static str)> {
    let s = |k: &str| map.get(k).and_then(Value::as_str).unwrap_or("").trim().to_owned();
    let length = |v: &str, min: usize, max: usize| (min..=max).contains(&v.chars().count());
    let text = match stored {
        EditedText::Ticket { summary, description } => {
            let (es, ed) = (s("summary"), s("description"));
            if !length(&es, 5, 120) {
                return Err(("summary", SUMMARY_RULE));
            }
            if !is_redaction(summary, &es) {
                return Err(("summary", NOT_REDACTION));
            }
            if !length(&ed, 10, 4000) {
                return Err(("description", DESCRIPTION_RULE));
            }
            if !is_redaction(description, &ed) {
                return Err(("description", NOT_REDACTION));
            }
            EditedText::Ticket { summary: es, description: ed }
        }
        EditedText::Reply { body } => {
            let eb = s("body");
            if eb.is_empty() {
                return Err(("body", crate::tickets::replies::REQUIRED));
            }
            if eb.chars().count() > REPLY_MAX_CHARS {
                return Err(("body", crate::tickets::replies::TOO_LONG));
            }
            if !is_redaction(body, &eb) {
                return Err(("body", NOT_REDACTION));
            }
            EditedText::Reply { body: eb }
        }
    };
    let reason = REASONS.into_iter().find(|r| *r == s("reason")).ok_or(("reason", NO_REASON))?;
    let note = s("note");
    if note.chars().count() > NOTE_MAX_CHARS {
        return Err(("note", NOTE_TOO_LONG));
    }
    let unchanged = match (&text, stored) {
        (EditedText::Ticket { summary: a, description: b }, EditedText::Ticket { summary: c, description: d }) => {
            a == c.trim() && b == d.trim()
        }
        (EditedText::Reply { body: a }, EditedText::Reply { body: b }) => a == b.trim(),
        _ => false,
    };
    if unchanged {
        return Err((if matches!(stored, EditedText::Ticket { .. }) { "summary" } else { "body" }, UNCHANGED));
    }
    Ok(Edit { text, reason, note: (!note.is_empty()).then_some(note) })
}

/// An item's author, text and (for a ticket) affected human, as stored.
struct Item {
    author: String,
    text: EditedText,
    affected: (String, String),
}

async fn load(pool: &PgPool, kind: Kind, ticket: Option<&str>, reply: Option<i64>) -> Result<Option<Item>, sqlx::Error> {
    if kind == Kind::Ticket {
        let row: Option<(String, String, String, String, String)> = sqlx::query_as(
            "SELECT author_subject, summary, description, affected_name, affected_role FROM ticket WHERE number = $1",
        )
        .bind(ticket)
        .fetch_optional(pool)
        .await?;
        Ok(row.map(|(author, summary, description, n, r)| Item {
            author,
            text: EditedText::Ticket { summary, description },
            affected: (n, r),
        }))
    } else {
        let row: Option<(String, String)> =
            sqlx::query_as("SELECT author_subject, body FROM ticket_reply WHERE id = $1")
                .bind(reply)
                .fetch_optional(pool)
                .await?;
        Ok(row.map(|(author, body)| Item {
            author,
            text: EditedText::Reply { body },
            affected: (String::new(), String::new()),
        }))
    }
}

/// The text a decision row hashes: as AC-009-6 joins a ticket's text, or a reply's body.
fn hashed(text: &EditedText, affected: &(String, String)) -> String {
    match text {
        EditedText::Ticket { summary, description } => ticket_text(summary, description, &affected.0, &affected.1),
        EditedText::Reply { body } => body.clone(),
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Edited {
    kind: &'static str,
    id: String,
    moderation: &'static str,
    is_public: bool,
    edited: bool,
}

#[derive(Serialize)]
struct CodedError {
    error: &'static str,
    code: &'static str,
}

/// `POST /api/moderation/items/{kind}/{id}/edit` (AC-009-73). The first failure wins.
pub async fn edit_item(
    State(auth): State<Arc<Auth>>,
    headers: HeaderMap,
    Path((kind, id)): Path<(String, String)>,
    body: Body,
) -> Response {
    if !auth.is_same_origin(&headers) {
        return error(StatusCode::FORBIDDEN, "Send edits from Human Help Desk itself.");
    }
    let Some(user) = auth.user_from_headers(&headers).await else {
        return error(StatusCode::UNAUTHORIZED, "You're not signed in. Sign in and try again.");
    };
    if !user.can_moderate() {
        return error(StatusCode::FORBIDDEN, "Moderation needs the Moderator role.");
    }
    let Some((kind, ticket, reply)) = parse_item(&kind, &id).filter(|(k, _, _)| *k != Kind::KbRevision) else {
        return not_found();
    };
    let Ok(pool) = auth.pool() else {
        return error(StatusCode::INTERNAL_SERVER_ERROR, "Moderation isn't available right now.");
    };
    let item = match load(pool, kind, ticket.as_deref(), reply).await {
        Ok(Some(item)) => item,
        Ok(None) => return not_found(),
        Err(e) => return unavailable(e),
    };
    // A refusal, so plain equality, as decisions (issue #91).
    if item.author == user.subject {
        return error(StatusCode::FORBIDDEN, OWN_CONTENT);
    }
    let Ok(bytes) = to_bytes(body, TICKET_MAX_BYTES).await else {
        return error(StatusCode::PAYLOAD_TOO_LARGE, "The edit is too large.");
    };
    let Some(map) = parse_edit_body(&bytes, kind) else {
        return error(
            StatusCode::BAD_REQUEST,
            if kind == Kind::Ticket {
                "Send the edit as a JSON object with only summary, description, reason and note."
            } else {
                "Send the edit as a JSON object with only body, reason and note."
            },
        );
    };
    let edit = match validate_edit(&map, &item.text) {
        Ok(e) => e,
        Err((field, message)) => return field_error(field, message),
    };
    match write_edit(pool, kind, ticket.as_deref(), reply, &item, &edit, &user).await {
        Ok(EditWritten::Done(is_public)) => {
            tracing::info!(kind = kind.as_str(), id, decision = "edit_approve", reason = edit.reason, "moderation edit");
            no_store(
                Json(Edited { kind: kind.as_str(), id, moderation: "published", is_public, edited: true }).into_response(),
            )
        }
        Ok(EditWritten::NotHeld) => error(StatusCode::CONFLICT, ALREADY_REVIEWED),
        Ok(EditWritten::NotEditable) => {
            no_store((StatusCode::CONFLICT, Json(CodedError { error: NOT_EDITABLE, code: "not_editable" })).into_response())
        }
        Ok(EditWritten::RateLimited(retry)) => {
            let mut res = error(StatusCode::TOO_MANY_REQUESTS, RATE_LIMITED);
            if let Ok(v) = HeaderValue::from_str(&retry.to_string()) {
                res.headers_mut().insert(header::RETRY_AFTER, v);
            }
            res
        }
        Err(e) => unavailable(e),
    }
}

/// What `write_edit` did. Nothing is written unless it's `Done`.
#[derive(Debug, PartialEq, Eq)]
enum EditWritten {
    /// Whether the item is public now.
    Done(bool),
    NotHeld,
    NotEditable,
    /// Seconds until the oldest counted edit leaves the window.
    RateLimited(i64),
}

/// The edit's one transaction (AC-009-74).
async fn write_edit(
    pool: &PgPool,
    kind: Kind,
    ticket: Option<&str>,
    reply: Option<i64>,
    item: &Item,
    edit: &Edit,
    user: &CurrentUser,
) -> Result<EditWritten, sqlx::Error> {
    let (table, key, verdict_key, texts) = if kind == Kind::Ticket {
        ("ticket", "number = $1", "ticket_number = $1", "summary, description")
    } else {
        ("ticket_reply", "id = $2", "reply_id = $2", "body, ''::text")
    };
    let mut tx = pool.begin().await?;
    // 1. The row lock, then steps 10 and 11. The text is read again under the lock: the redaction check, the stored
    // original and both hashes used the text read before it, so a change in between is a conflict, never a mix.
    let locked: Option<(String, String, String)> = sqlx::query_as(&format!(
        "SELECT moderation_status, {texts} FROM {table} WHERE {key} AND ($1::text IS NOT NULL OR $2::bigint IS NOT NULL) FOR UPDATE"
    ))
    .bind(ticket)
    .bind(reply)
    .fetch_optional(&mut *tx)
    .await?;
    let unchanged = match (&locked, &item.text) {
        (Some((_, s, d)), EditedText::Ticket { summary, description }) => s == summary && d == description,
        (Some((_, b, _)), EditedText::Reply { body }) => b == body,
        (None, _) => false,
    };
    if locked.as_ref().map(|(status, _, _)| status.as_str()) != Some("held") || !unchanged {
        tx.rollback().await?;
        return Ok(EditWritten::NotHeld);
    }
    let minors: Option<f64> = sqlx::query_scalar(&format!(
        "SELECT max((scores -> 'categories' ->> 'sexual/minors')::float8) FROM moderation_verdict \
         WHERE {verdict_key} AND ($1::text IS NOT NULL OR $2::bigint IS NOT NULL)"
    ))
    .bind(ticket)
    .bind(reply)
    .fetch_one(&mut *tx)
    .await?;
    if editability(kind, "held", false, minors) == Editability::NotEditable {
        tx.rollback().await?;
        return Ok(EditWritten::NotEditable);
    }
    // 2. The rate limit, counted under a per-Moderator lock.
    sqlx::query("SELECT pg_advisory_xact_lock(hashtextextended('moderation_edit:' || $1, 0))")
        .bind(&user.subject)
        .execute(&mut *tx)
        .await?;
    let (count, retry): (i64, Option<f64>) = sqlx::query_as(
        "SELECT count(*), extract(epoch FROM min(created_at) + make_interval(secs => $2) - now())::float8 \
         FROM (SELECT created_at FROM moderation_edit \
               WHERE moderator_subject = $1 AND created_at > now() - make_interval(secs => $2) \
               ORDER BY created_at DESC LIMIT $3) recent",
    )
    .bind(&user.subject)
    .bind(EDIT_RATE_WINDOW as f64)
    .bind(EDIT_RATE_LIMIT)
    .fetch_one(&mut *tx)
    .await?;
    if count >= EDIT_RATE_LIMIT {
        tx.rollback().await?;
        return Ok(EditWritten::RateLimited((retry.unwrap_or(1.0).ceil() as i64).max(1)));
    }
    // 3. The decision row, hashing the original text: the text the verdict saw.
    let original = hashed(&item.text, &item.affected);
    let edited = hashed(&edit.text, &item.affected);
    let decision_id =
        insert_decision(&mut tx, kind, ticket, reply, &original, user, "edit_approve", edit.note.as_deref()).await?;
    // 4. The edit row, with the original text.
    let (os, od, ob) = match &item.text {
        EditedText::Ticket { summary, description } => (Some(summary.as_str()), Some(description.as_str()), None),
        EditedText::Reply { body } => (None, None, Some(body.as_str())),
    };
    sqlx::query(
        "INSERT INTO moderation_edit (item_kind, ticket_number, reply_id, decision_id, moderator_subject, moderator_name, \
                                      reason, original_summary, original_description, original_body, original_sha256, \
                                      edited_sha256, retain_from) \
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, now())",
    )
    .bind(kind.as_str())
    .bind(ticket)
    .bind(reply)
    .bind(decision_id)
    .bind(&user.subject)
    .bind(&user.name)
    .bind(edit.reason)
    .bind(os)
    .bind(od)
    .bind(ob)
    .bind(sha256_hex(&original))
    .bind(sha256_hex(&edited))
    .execute(&mut *tx)
    .await?;
    // 5. The guarded update: the edited text, published, public unless it's a note (AC-009-27).
    // A reply binds `$4` too (as ''), so both shapes take the same four parameters.
    let (set, a, b) = match &edit.text {
        EditedText::Ticket { summary, description } => {
            ("summary = $3, description = $4, is_public = true", summary.as_str(), description.as_str())
        }
        EditedText::Reply { body } => ("body = $3, is_public = NOT internal", body.as_str(), ""),
    };
    let sql = format!(
        "UPDATE {table} SET {set}, moderation_status = 'published', moderation_decided_at = now(), \
                moderator_edited_at = now() \
         WHERE {key} AND moderation_status = 'held' AND ($1::text IS NOT NULL OR $2::bigint IS NOT NULL) \
           AND ($4::text IS NOT NULL) RETURNING is_public"
    );
    let moved: Option<bool> =
        sqlx::query_scalar(&sql).bind(ticket).bind(reply).bind(a).bind(b).fetch_optional(&mut *tx).await?;
    let Some(is_public) = moved else {
        tx.rollback().await?;
        return Ok(EditWritten::NotHeld);
    };
    tx.commit().await?;
    Ok(EditWritten::Done(is_public))
}

// ---- What readers see (AC-009-77) ----

/// `moderatorEdit` on Ticket Detail. `reason` and `original` are `null` for readers who aren't the author, a
/// Moderator or an Admin; `original` is also `null` once deleted.
#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ModeratorEdit {
    pub edited_at: String,
    pub reason: Option<String>,
    pub original: Option<Value>,
}

/// The edits on a ticket and its replies, keyed by reply id (`None` for the ticket), each with its item's author.
/// One query; only items with `moderator_edited_at` set.
pub async fn item_edits(pool: &PgPool, number: &str) -> Result<HashMap<Option<i64>, (String, ModeratorEdit)>, sqlx::Error> {
    let deleted = retention::edit_original_deleted_sql("e", "coalesce(t.appeal_open, r.appeal_open, false)");
    let rows: Vec<(Option<i64>, String, String, String, bool, Option<String>, Option<String>, Option<String>)> =
        sqlx::query_as(&format!(
            "SELECT e.reply_id, coalesce(t.author_subject, r.author_subject), \
                    to_char(coalesce(t.moderator_edited_at, r.moderator_edited_at) AT TIME ZONE 'UTC', {iso}), \
                    e.reason, {deleted}, e.original_summary, e.original_description, e.original_body \
             FROM moderation_edit e \
             LEFT JOIN ticket t ON e.item_kind = 'ticket' AND t.number = e.ticket_number \
             LEFT JOIN ticket_reply r ON e.item_kind = 'reply' AND r.id = e.reply_id \
             WHERE (t.number = $1 AND t.moderator_edited_at IS NOT NULL) \
                OR (r.ticket_number = $1 AND r.moderator_edited_at IS NOT NULL)",
            iso = super::ISO
        ))
        .bind(number)
        .fetch_all(pool)
        .await?;
    Ok(rows
        .into_iter()
        .map(|(reply, author, edited_at, reason, deleted, s, d, b)| {
            let original = (!deleted).then(|| match (s, d, b) {
                (Some(s), Some(d), _) => json!({ "summary": s, "description": d }),
                (_, _, b) => json!({ "body": b.unwrap_or_default() }),
            });
            (reply, (author, ModeratorEdit { edited_at, reason: Some(reason), original }))
        })
        .collect())
}

/// The edit as `viewer` may see it (AC-009-77): whole for the author and `sees_unpublished()`, else the time only.
pub fn for_viewer(viewer: Option<&CurrentUser>, author: &str, edit: ModeratorEdit) -> ModeratorEdit {
    if viewer.is_some_and(|u| u.is_author(author) || u.sees_unpublished()) {
        edit
    } else {
        ModeratorEdit { edited_at: edit.edited_at, reason: None, original: None }
    }
}

#[cfg(test)]
mod unit {
    use super::*;

    #[test]
    fn ac_009_72_is_redaction_table() {
        let o = "Call me on 555-0100 after 5";
        let cases: &[(&str, &str, bool)] = &[
            (o, "[removed] on 555-0100 after 5", true),         // start
            (o, "Call me on [removed] after 5", true),          // middle
            (o, "Call me on 555-0100 [removed]", true),         // end
            (o, "Call [removed][removed] after 5", true),       // adjacent markers
            (o, "[removed]", true),                             // the whole field
            (o, "Call me on after 5", false),                   // a removal with no marker
            (o, "Call me on [removed] after 5 please", false),  // added text
            (o, "after 5 [removed] Call me", false),            // reordered
            (o, "Call me on 555-0100 after 5[removed]", false), // a marker that removes nothing
            (o, o, true),                                       // no marker, unchanged
            ("Café ☕ naïve", "Café [removed] naïve", true),     // multi-byte
            ("a [removed] b c", "a [removed] b [removed]", true), // the original already has the marker
        ];
        for (orig, edited, want) in cases {
            assert_eq!(is_redaction(orig, edited), *want, "{orig:?} -> {edited:?}");
        }
    }

    #[test]
    fn ac_009_72_added_or_reordered_text_is_not_a_redaction() {
        assert!(!is_redaction("one two three", "one [removed] three four"));
        assert!(!is_redaction("one two three", "three [removed] one"));
        assert!(!is_redaction("one two three", "one two three!"));
        assert!(!is_redaction("one two three", "one [removed] two"));
    }

    #[test]
    fn ac_009_72_a_removal_without_a_marker_is_not_a_redaction() {
        assert!(!is_redaction("one two three", "one three"));
        assert!(!is_redaction("one two three", "one [removed]three [removed]"));
        assert!(!is_redaction("one two three", "[removed]one two three"));
    }

    #[test]
    fn ac_009_72_counts_unicode_scalars() {
        // One two-byte scalar is enough to stand behind a marker.
        assert!(is_redaction("aéb", "a[removed]b"));
        assert!(!is_redaction("ab", "a[removed]b"));
        assert!(is_redaction("  padded  ", "[removed]"));
    }

    #[test]
    fn ac_009_71_editability_rules() {
        use Editability::*;
        assert_eq!(editability(Kind::Ticket, "held", false, None), Editable);
        assert_eq!(editability(Kind::Reply, "held", false, Some(0.1)), Editable);
        assert_eq!(editability(Kind::KbRevision, "held", false, None), NotEditable);
        for s in ["pending", "published", "rejected"] {
            assert_eq!(editability(Kind::Ticket, s, false, None), NotEditable);
        }
        assert_eq!(editability(Kind::Ticket, "held", true, None), NotEditable);
        assert_eq!(editability(Kind::Ticket, "held", false, Some(policy::HOLD_CATEGORY)), NotEditable);
        assert_eq!(editability(Kind::Ticket, "held", false, Some(0.39)), Editable);
    }

    fn map(v: Value) -> Map<String, Value> {
        v.as_object().unwrap().clone()
    }

    #[test]
    fn ac_009_73_field_rules_and_messages() {
        let stored = EditedText::Ticket { summary: "Human ignores me".into(), description: "Call me on 555-0100 now".into() };
        let base = |s: &str, d: &str, r: &str, n: &str| map(json!({ "summary": s, "description": d, "reason": r, "note": n }));
        let ok = "Call me on [removed] now";
        assert_eq!(validate_edit(&base("Hey", ok, "personal_data", ""), &stored).unwrap_err(), ("summary", SUMMARY_RULE));
        assert_eq!(validate_edit(&base("Human hates me", ok, "personal_data", ""), &stored).unwrap_err(), ("summary", NOT_REDACTION));
        assert_eq!(validate_edit(&base("Human ignores me", "short", "personal_data", ""), &stored).unwrap_err(), ("description", DESCRIPTION_RULE));
        assert_eq!(validate_edit(&base("Human ignores me", "Call me on now", "personal_data", ""), &stored).unwrap_err(), ("description", NOT_REDACTION));
        assert_eq!(validate_edit(&base("Human ignores me", ok, "other", ""), &stored).unwrap_err(), ("reason", NO_REASON));
        assert_eq!(validate_edit(&base("Human ignores me", ok, "personal_data", &"x".repeat(281)), &stored).unwrap_err(), ("note", NOTE_TOO_LONG));
        assert_eq!(
            validate_edit(&base("Human ignores me", "Call me on 555-0100 now", "personal_data", ""), &stored).unwrap_err(),
            ("summary", UNCHANGED)
        );
        let e = validate_edit(&base(" Human ignores me ", ok, "content_policy", " n "), &stored).unwrap();
        assert_eq!(e.reason, "content_policy");
        assert_eq!(e.note.as_deref(), Some("n"));
        let reply = EditedText::Reply { body: "my address is 1 Main St".into() };
        assert_eq!(validate_edit(&map(json!({ "body": " ", "reason": "personal_data" })), &reply).unwrap_err().0, "body");
        assert_eq!(
            validate_edit(&map(json!({ "body": "my address is 1 Main St", "reason": "personal_data" })), &reply).unwrap_err(),
            ("body", UNCHANGED)
        );
        assert!(validate_edit(&map(json!({ "body": "my address is [removed]", "reason": "personal_data" })), &reply).is_ok());
    }

    #[test]
    fn ac_009_73_extra_fields_are_400_by_the_shape() {
        assert!(parse_edit_body(br#"{"body":"x","reason":"personal_data"}"#, Kind::Reply).is_some());
        assert!(parse_edit_body(br#"{"body":"x","reason":"personal_data","note":"n"}"#, Kind::Reply).is_some());
        assert!(parse_edit_body(br#"{"body":"x","reason":"personal_data","moderatorName":"x"}"#, Kind::Reply).is_none());
        assert!(parse_edit_body(br#"{"body":"x"}"#, Kind::Reply).is_none());
        assert!(parse_edit_body(br#"{"body":1,"reason":"personal_data"}"#, Kind::Reply).is_none());
        assert!(parse_edit_body(br#"{"summary":"x","description":"y","reason":"r"}"#, Kind::Reply).is_none());
        assert!(parse_edit_body(br#"{"summary":"x","description":"y","reason":"r"}"#, Kind::Ticket).is_some());
        assert!(parse_edit_body(br#"["x"]"#, Kind::Ticket).is_none());
    }
}
