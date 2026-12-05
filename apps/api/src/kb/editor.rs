//! The KB Editor (SPEC-001, CHG-021): drafts, submissions and revision history. Every submitted revision goes
//! through the moderation worker and then waits for a Moderator (AC-009-21); only an approval changes the live
//! article (AC-009-23). The public read path (`KbRepository`) doesn't change.

#![allow(clippy::result_large_err)]

use std::sync::Arc;

use axum::{
    body::{to_bytes, Body},
    extract::{rejection::QueryRejection, Path, Query, State},
    http::{header, HeaderMap, HeaderValue, StatusCode},
    response::{IntoResponse, Response},
    routing::{get, post},
    Json, Router,
};
use serde::Serialize;
use serde_json::{json, Map, Value};
use sqlx::postgres::PgPool;

use super::{parse_number, CATEGORIES};
use crate::auth::{is_author_sql, Auth, CurrentUser};

/// Revisions waiting for review, per author, across the KB (AC-001-45).
pub const REVIEW_LIMIT: i64 = 10;
/// Never-published new articles per author (AC-001-42).
pub const NEW_ARTICLE_LIMIT: i64 = 5;
/// Write bodies over this many bytes get `413` (AC-001-48).
pub const EDIT_MAX_BYTES: usize = 128 * 1024;
/// Revision history page size (AC-001-47).
pub const HISTORY_PAGE: i64 = 20;

pub const SIGN_IN: &str = "Sign in to edit the Knowledge Base.";
pub const NO_ACCESS: &str = "You don't have access to this.";
pub const DRAFT_CHANGED: &str = "This draft was saved in another tab or window. Reload to get the latest version.";
pub const STALE_BASE: &str =
    "This article was published again since you started editing. Review the live version, then submit again.";
pub const REVIEW_LIMIT_MSG: &str = "You have 10 changes waiting for review. Submit more after a moderator reviews them.";
pub const NEW_ARTICLE_LIMIT_MSG: &str =
    "You have 5 unpublished new articles. Finish one or wait for review before starting another.";
const BAD_BODY: &str = "Send the article as a JSON object with only the documented fields.";
const TOO_LARGE: &str = "The article is too large to save. Shorten it and try again.";
const UNAVAILABLE: &str = "The Knowledge Base editor isn't available right now. Try again in a minute.";
const ISO: &str = "'YYYY-MM-DD\"T\"HH24:MI:SS\"Z\"'";

/// Editor responses are per-account: never cached, keyed on the session cookie (AC-001-48).
fn private(mut res: Response) -> Response {
    res.headers_mut().insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    res.headers_mut().insert(header::VARY, HeaderValue::from_static("Cookie"));
    res
}

fn error(status: StatusCode, message: &str) -> Response {
    private((status, Json(json!({ "error": message }))).into_response())
}

fn conflict(code: &str, message: &str) -> Response {
    private((StatusCode::CONFLICT, Json(json!({ "error": message, "code": code }))).into_response())
}

fn field_error(field: &str, message: &str) -> Response {
    private((StatusCode::BAD_REQUEST, Json(json!({ "error": message, "field": field }))).into_response())
}

/// The same body as an unknown article (AC-001-22), so an unpublished article isn't revealed.
fn not_found() -> Response {
    error(StatusCode::NOT_FOUND, "No published article has that number. Article numbers are KB plus 7 digits.")
}

fn unavailable(e: sqlx::Error) -> Response {
    tracing::error!(error = %e, "knowledge base editor query failed");
    error(StatusCode::INTERNAL_SERVER_ERROR, UNAVAILABLE)
}

fn ok(status: StatusCode, body: Value) -> Response {
    private((status, Json(body)).into_response())
}

/// An article's plain-text fields (Q183), normalized.
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct Fields {
    pub title: String,
    pub category: Option<String>,
    pub summary: String,
    pub applies_to: String,
    pub symptoms: String,
    pub cause: String,
    pub resolution: String,
    pub note: Option<String>,
}

/// How strictly to validate (AC-001-44).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Mode {
    /// A draft save: blanks allowed.
    Save,
    /// A new article: `title` and `category` required.
    Create,
    /// A submission: every required field.
    Submit,
}

pub const FIELD_KEYS: [&str; 8] = ["title", "category", "summary", "appliesTo", "symptoms", "cause", "resolution", "note"];

/// CRLF and CR become LF, then the value is trimmed.
pub fn normalize(s: &str) -> String {
    s.replace("\r\n", "\n").replace('\r', "\n").trim().to_owned()
}

/// Characters that render as nothing or reorder text (AC-001-44): every `Default_Ignorable_Code_Point`
/// (zero-width, bidi, tag and filler characters, and the variation selectors), every other format
/// character (`\p{Cf}`), and the line and paragraph separators. `kb-editor-api.ts` keeps the same list.
fn invisible(c: char) -> bool {
    matches!(c as u32,
        0x00AD | 0x034F | 0x0600..=0x0605 | 0x061C | 0x06DD | 0x070F | 0x0890..=0x0891 | 0x08E2
        | 0x115F..=0x1160 | 0x17B4..=0x17B5 | 0x180B..=0x180F | 0x200B..=0x200F | 0x2028..=0x202E
        | 0x2060..=0x206F | 0x3164 | 0xFE00..=0xFE0F | 0xFEFF | 0xFFA0 | 0xFFF0..=0xFFFB
        | 0x110BD | 0x110CD | 0x13430..=0x1343F | 0x1BCA0..=0x1BCA3 | 0x1D173..=0x1D17A | 0xE0000..=0xE0FFF)
}

/// True when `s` has a control character (other than LF in a multi-line field) or an invisible one.
/// Emoji keep the two they need: U+FE0F straight after a visible non-ASCII character, and U+200D
/// between two (the first may carry its U+FE0F).
pub(crate) fn hidden(s: &str, multi_line: bool) -> bool {
    let cs: Vec<char> = s.chars().collect();
    let base = |i: usize| cs.get(i).is_some_and(|&c| c > '\u{7F}' && !c.is_control() && !invisible(c));
    cs.iter().enumerate().any(|(i, &c)| {
        if c.is_control() {
            return !(multi_line && c == '\n');
        }
        match c {
            '\u{FE0F}' => !(i > 0 && base(i - 1)),
            '\u{200D}' => {
                let before = i > 0 && (base(i - 1) || (cs[i - 1] == '\u{FE0F}' && i > 1 && base(i - 2)));
                !(before && base(i + 1))
            }
            _ => invisible(c),
        }
    })
}

/// Validates normalized fields. The first failure in table order wins; hidden characters are checked last.
pub fn validate_fields(f: &Fields, mode: Mode) -> Result<(), (&'static str, &'static str)> {
    let need = mode == Mode::Submit;
    let len = |s: &str| s.chars().count();
    if f.title.is_empty() && mode != Mode::Save {
        return Err(("title", "Add a title."));
    }
    if len(&f.title) > 120 {
        return Err(("title", "Keep the title to 120 characters or fewer."));
    }
    match &f.category {
        None if mode != Mode::Save => return Err(("category", "Choose a category.")),
        Some(c) if !CATEGORIES.iter().any(|(s, _)| s == c) => return Err(("category", "Choose a category.")),
        _ => {}
    }
    if f.summary.is_empty() && need {
        return Err(("summary", "Add a summary."));
    }
    if len(&f.summary) > 280 {
        return Err(("summary", "Keep the summary to 280 characters or fewer."));
    }
    if f.applies_to.is_empty() && need {
        return Err(("appliesTo", "Add who this applies to."));
    }
    if len(&f.applies_to) > 280 {
        return Err(("appliesTo", "Keep this to 280 characters or fewer."));
    }
    for (key, value, missing) in [
        ("symptoms", &f.symptoms, "Add the symptoms."),
        ("cause", &f.cause, "Add the cause."),
        ("resolution", &f.resolution, "Add the resolution."),
    ] {
        if value.is_empty() && need {
            return Err((key, missing));
        }
        if len(value) > 4000 {
            return Err((key, "Keep each section to 4,000 characters or fewer."));
        }
    }
    if f.note.as_deref().map_or(0, len) > 1000 {
        return Err(("note", "Keep the note to 1,000 characters or fewer."));
    }
    let checks: [(&str, &str, bool); 8] = [
        ("title", &f.title, false),
        ("category", f.category.as_deref().unwrap_or(""), false),
        ("summary", &f.summary, false),
        ("appliesTo", &f.applies_to, false),
        ("symptoms", &f.symptoms, true),
        ("cause", &f.cause, true),
        ("resolution", &f.resolution, true),
        ("note", f.note.as_deref().unwrap_or(""), true),
    ];
    for (key, value, multi) in checks {
        if hidden(value, multi) {
            return Err((key, "Remove hidden formatting characters."));
        }
    }
    Ok(())
}

/// Parses a strict JSON object: exactly `keys`, nothing else (AC-001-48).
fn strict_object(bytes: &[u8], keys: &[&str]) -> Option<Map<String, Value>> {
    let Value::Object(map) = serde_json::from_slice::<Value>(bytes).ok()? else { return None };
    (map.len() == keys.len() && keys.iter().all(|k| map.contains_key(*k))).then_some(map)
}

/// The 8 fields from a strict body, normalized. Strings, with `category` and `note` also `null`.
pub fn fields_from(map: &Map<String, Value>) -> Option<Fields> {
    let text = |k: &str| map.get(k)?.as_str().map(normalize);
    let nullable = |k: &str| match map.get(k)? {
        Value::Null => Some(None),
        Value::String(s) => Some(Some(normalize(s)).filter(|s| !s.is_empty())),
        _ => None,
    };
    Some(Fields {
        title: text("title")?,
        category: nullable("category")?,
        summary: text("summary")?,
        applies_to: text("appliesTo")?,
        symptoms: text("symptoms")?,
        cause: text("cause")?,
        resolution: text("resolution")?,
        note: nullable("note")?,
    })
}

/// `null` or a non-negative integer that fits `i32`.
fn opt_int(v: Option<&Value>) -> Option<Option<i32>> {
    match v? {
        Value::Null => Some(None),
        Value::Number(n) => n.as_i64().and_then(|n| i32::try_from(n).ok()).filter(|n| *n >= 0).map(Some),
        _ => None,
    }
}

/// `:rev`: a positive integer of at most 9 digits (AC-001-47).
pub fn parse_rev(rev: &str) -> Option<i32> {
    if rev.is_empty() || rev.len() > 9 || !rev.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    rev.parse::<i32>().ok().filter(|n| *n > 0)
}

/// Which role check a route needs (AC-001-39).
#[derive(Clone, Copy, PartialEq, Eq)]
enum Need {
    Edit,
    Read,
}

/// AC-001-39's checks, in order: origin (writes), session, role. `Err` is the response to send.
async fn guard<'a>(auth: &'a Auth, headers: &HeaderMap, write: bool, need: Need) -> Result<(CurrentUser, &'a PgPool), Response> {
    if write && !auth.is_same_origin(headers) {
        return Err(error(StatusCode::FORBIDDEN, "Send changes from Human Help Desk itself."));
    }
    let Some(user) = auth.user_from_headers(headers).await else {
        return Err(error(StatusCode::UNAUTHORIZED, SIGN_IN));
    };
    let allowed = user.can_edit_kb() || (need == Need::Read && user.sees_unpublished());
    if !allowed {
        return Err(error(StatusCode::FORBIDDEN, NO_ACCESS));
    }
    let pool = auth.pool().map_err(|_| error(StatusCode::INTERNAL_SERVER_ERROR, UNAVAILABLE))?;
    Ok((user, pool))
}

/// The article as the editor sees it, if it's visible to the caller (AC-001-39).
struct ArticleRef {
    id: i32,
    published: bool,
    live_revision_id: Option<i64>,
    live_revision: Option<i32>,
}

async fn visible_article(pool: &PgPool, number: &str, user: &CurrentUser) -> Result<Option<ArticleRef>, sqlx::Error> {
    let Some(id) = parse_number(number) else { return Ok(None) };
    let row: Option<(i32, bool, Option<i64>, Option<i32>)> = sqlx::query_as(&format!(
        "SELECT a.id, a.published, a.live_revision_id, l.revision FROM kb_article a \
         LEFT JOIN kb_revision l ON l.id = a.live_revision_id \
         WHERE a.id = $1 AND (a.published OR $3 \
               OR EXISTS (SELECT 1 FROM kb_revision r WHERE r.article_id = a.id AND {}))",
        is_author_sql("r.author_subject", "$2")
    ))
    .bind(id as i32)
    .bind(&user.subject)
    .bind(user.sees_unpublished())
    .fetch_optional(pool)
    .await?;
    Ok(row.map(|(id, published, live_revision_id, live_revision)| ArticleRef { id, published, live_revision_id, live_revision }))
}

const FIELD_COLS: &str = "title, category, summary, applies_to, symptoms, cause, resolution, note";

#[derive(sqlx::FromRow)]
struct DraftRow {
    #[sqlx(flatten)]
    fields: Fields,
    lock_version: i32,
    base_revision: Option<i32>,
    saved_at: String,
}

fn draft_json(d: DraftRow) -> Value {
    let mut v = serde_json::to_value(&d.fields).unwrap_or_default();
    if let Value::Object(m) = &mut v {
        m.insert("lockVersion".into(), json!(d.lock_version));
        m.insert("baseRevision".into(), json!(d.base_revision));
        m.insert("savedAt".into(), json!(d.saved_at));
    }
    v
}

async fn load_draft<'e, E: sqlx::PgExecutor<'e>>(ex: E, article: i32, subject: &str) -> Result<Option<DraftRow>, sqlx::Error> {
    sqlx::query_as(&format!(
        "SELECT d.title, d.category, d.summary, d.applies_to, d.symptoms, d.cause, d.resolution, d.note, d.lock_version, \
                b.revision AS base_revision, to_char(d.updated_at AT TIME ZONE 'UTC', {ISO}) AS saved_at \
         FROM kb_revision d LEFT JOIN kb_revision b ON b.id = d.base_revision_id \
         WHERE d.article_id = $1 AND {own} AND d.status = 'draft'",
        own = is_author_sql("d.author_subject", "$2")
    ))
    .bind(article)
    .bind(subject)
    .fetch_optional(ex)
    .await
}

/// `GET /api/kb/articles/{number}/draft` (AC-001-41).
async fn get_draft(State(auth): State<Arc<Auth>>, headers: HeaderMap, Path(number): Path<String>) -> Response {
    let (user, pool) = match guard(&auth, &headers, false, Need::Edit).await {
        Ok(v) => v,
        Err(r) => return r,
    };
    match editor_state(pool, &number, &user).await {
        Ok(Some(v)) => ok(StatusCode::OK, v),
        Ok(None) => not_found(),
        Err(e) => unavailable(e),
    }
}

async fn editor_state(pool: &PgPool, number: &str, user: &CurrentUser) -> Result<Option<Value>, sqlx::Error> {
    let Some(a) = visible_article(pool, number, user).await? else { return Ok(None) };
    let live: Option<Fields> = if a.published {
        sqlx::query_as(&format!("SELECT {FIELD_COLS} FROM kb_article WHERE id = $1"))
            .bind(a.id)
            .fetch_optional(pool)
            .await?
    } else {
        None
    };
    let draft = load_draft(pool, a.id, &user.subject).await?.map(draft_json);
    let waiting: Vec<(i32, String)> = sqlx::query_as(&format!(
        "SELECT revision, status FROM kb_revision WHERE article_id = $1 AND {} \
         AND status IN ('pending', 'held') ORDER BY revision DESC",
        is_author_sql("author_subject", "$2")
    ))
    .bind(a.id)
    .bind(&user.subject)
    .fetch_all(pool)
    .await?;
    let waiting: Vec<Value> = waiting.into_iter().map(|(revision, status)| json!({ "revision": revision, "status": status })).collect();
    Ok(Some(json!({
        "number": format!("KB{:07}", a.id),
        "published": a.published,
        "liveRevision": a.live_revision,
        "live": live,
        "draft": draft,
        "waiting": waiting,
    })))
}

/// Reads the body with the 128 KiB limit, then parses it strictly.
async fn read_body(body: Body, keys: &[&str]) -> Result<Map<String, Value>, Response> {
    let bytes = to_bytes(body, EDIT_MAX_BYTES).await.map_err(|_| error(StatusCode::PAYLOAD_TOO_LARGE, TOO_LARGE))?;
    strict_object(&bytes, keys).ok_or_else(|| error(StatusCode::BAD_REQUEST, BAD_BODY))
}

/// `POST /api/kb/articles` (AC-001-42).
async fn create_article(State(auth): State<Arc<Auth>>, headers: HeaderMap, body: Body) -> Response {
    let (user, pool) = match guard(&auth, &headers, true, Need::Edit).await {
        Ok(v) => v,
        Err(r) => return r,
    };
    let map = match read_body(body, &FIELD_KEYS).await {
        Ok(m) => m,
        Err(r) => return r,
    };
    let Some(fields) = fields_from(&map) else { return error(StatusCode::BAD_REQUEST, BAD_BODY) };
    if let Err((field, message)) = validate_fields(&fields, Mode::Create) {
        return field_error(field, message);
    }
    match create_tx(pool, &user, &fields).await {
        Ok(Ok((number, draft))) => {
            let mut res = ok(StatusCode::CREATED, json!({ "number": number, "draft": draft }));
            if let Ok(v) = HeaderValue::from_str(&format!("/api/kb/articles/{number}/draft")) {
                res.headers_mut().insert(header::LOCATION, v);
            }
            res
        }
        Ok(Err(r)) => r,
        Err(e) => unavailable(e),
    }
}

/// Serializes one author's capped writes, so two tabs can't both pass a cap.
async fn lock_author(tx: &mut sqlx::Transaction<'_, sqlx::Postgres>, subject: &str) -> Result<(), sqlx::Error> {
    sqlx::query("SELECT pg_advisory_xact_lock(hashtext('kb_author:' || $1))").bind(subject).execute(&mut **tx).await?;
    Ok(())
}

async fn create_tx(pool: &PgPool, user: &CurrentUser, f: &Fields) -> Result<Result<(String, Value), Response>, sqlx::Error> {
    let mut tx = pool.begin().await?;
    lock_author(&mut tx, &user.subject).await?;
    let open: i64 = sqlx::query_scalar(
        "SELECT count(*) FROM kb_article a WHERE a.created_by_subject = $1 AND a.live_revision_id IS NULL \
         AND EXISTS (SELECT 1 FROM kb_revision r WHERE r.article_id = a.id AND r.author_subject = $1 \
                     AND (r.status IN ('draft', 'pending', 'held') \
                          OR (r.status = 'rejected' AND r.moderation_decided_at > now() - interval '24 hours' \
                              AND NOT EXISTS (SELECT 1 FROM moderation_decision md WHERE md.kb_revision_id = r.id))))",
    )
    .bind(&user.subject)
    .fetch_one(&mut *tx)
    .await?;
    if open >= NEW_ARTICLE_LIMIT {
        return Ok(Err(conflict("new_article_limit", NEW_ARTICLE_LIMIT_MSG)));
    }
    let id: i32 = sqlx::query_scalar(
        "INSERT INTO kb_article (title, category, summary, applies_to, symptoms, cause, resolution, note, published, \
                                 created_by_subject) \
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, false, $9) RETURNING id",
    )
    .bind(&f.title)
    .bind(&f.category)
    // The body lives only in the revision until it's approved, so a rejected new article isn't stored twice.
    .bind("")
    .bind("")
    .bind("")
    .bind("")
    .bind("")
    .bind(None::<String>)
    .bind(&user.subject)
    .fetch_one(&mut *tx)
    .await?;
    insert_draft(&mut tx, id, None, user, f).await?;
    let draft = load_draft(&mut *tx, id, &user.subject).await?.map(draft_json);
    tx.commit().await?;
    Ok(Ok((format!("KB{id:07}"), draft.unwrap_or_default())))
}

/// Inserts the caller's draft. `false` if they already have one.
async fn insert_draft(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    article: i32,
    base: Option<i64>,
    user: &CurrentUser,
    f: &Fields,
) -> Result<bool, sqlx::Error> {
    let n = sqlx::query(
        "INSERT INTO kb_revision (article_id, base_revision_id, author_subject, author_name, title, category, summary, \
                                  applies_to, symptoms, cause, resolution, note, status) \
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, 'draft') \
         ON CONFLICT (article_id, author_subject) WHERE status = 'draft' DO NOTHING",
    )
    .bind(article)
    .bind(base)
    .bind(&user.subject)
    .bind(&user.name)
    .bind(&f.title)
    .bind(&f.category)
    .bind(&f.summary)
    .bind(&f.applies_to)
    .bind(&f.symptoms)
    .bind(&f.cause)
    .bind(&f.resolution)
    .bind(&f.note)
    .execute(&mut **tx)
    .await?
    .rows_affected();
    Ok(n == 1)
}

/// `PUT /api/kb/articles/{number}/draft` (AC-001-43).
async fn put_draft(State(auth): State<Arc<Auth>>, headers: HeaderMap, Path(number): Path<String>, body: Body) -> Response {
    let (user, pool) = match guard(&auth, &headers, true, Need::Edit).await {
        Ok(v) => v,
        Err(r) => return r,
    };
    let article = match visible_article(pool, &number, &user).await {
        Ok(Some(a)) => a,
        Ok(None) => return not_found(),
        Err(e) => return unavailable(e),
    };
    let mut keys = FIELD_KEYS.to_vec();
    keys.push("lockVersion");
    let map = match read_body(body, &keys).await {
        Ok(m) => m,
        Err(r) => return r,
    };
    let (Some(fields), Some(lock)) = (fields_from(&map), opt_int(map.get("lockVersion"))) else {
        return error(StatusCode::BAD_REQUEST, BAD_BODY);
    };
    if let Err((field, message)) = validate_fields(&fields, Mode::Save) {
        return field_error(field, message);
    }
    match save_tx(pool, &article, &user, &fields, lock).await {
        Ok(Some(draft)) => ok(StatusCode::OK, draft),
        Ok(None) => conflict("draft_changed", DRAFT_CHANGED),
        Err(e) => unavailable(e),
    }
}

async fn save_tx(pool: &PgPool, a: &ArticleRef, user: &CurrentUser, f: &Fields, lock: Option<i32>) -> Result<Option<Value>, sqlx::Error> {
    let mut tx = pool.begin().await?;
    let saved = match lock {
        None => insert_draft(&mut tx, a.id, a.live_revision_id, user, f).await?,
        Some(n) => {
            sqlx::query(&format!(
                "UPDATE kb_revision SET title = $4, category = $5, summary = $6, applies_to = $7, symptoms = $8, \
                        cause = $9, resolution = $10, note = $11, lock_version = lock_version + 1, updated_at = now() \
                 WHERE article_id = $1 AND {} AND status = 'draft' AND lock_version = $3",
                is_author_sql("author_subject", "$2")
            ))
            .bind(a.id)
            .bind(&user.subject)
            .bind(n)
            .bind(&f.title)
            .bind(&f.category)
            .bind(&f.summary)
            .bind(&f.applies_to)
            .bind(&f.symptoms)
            .bind(&f.cause)
            .bind(&f.resolution)
            .bind(&f.note)
            .execute(&mut *tx)
            .await?
            .rows_affected()
                == 1
        }
    };
    if !saved {
        tx.rollback().await?;
        return Ok(None);
    }
    let draft = load_draft(&mut *tx, a.id, &user.subject).await?.map(draft_json);
    tx.commit().await?;
    Ok(draft)
}

/// `POST /api/kb/articles/{number}/draft/submit` (AC-001-45).
async fn submit(State(auth): State<Arc<Auth>>, headers: HeaderMap, Path(number): Path<String>, body: Body) -> Response {
    let (user, pool) = match guard(&auth, &headers, true, Need::Edit).await {
        Ok(v) => v,
        Err(r) => return r,
    };
    let article = match visible_article(pool, &number, &user).await {
        Ok(Some(a)) => a,
        Ok(None) => return not_found(),
        Err(e) => return unavailable(e),
    };
    let map = match read_body(body, &["lockVersion", "confirmBase"]).await {
        Ok(m) => m,
        Err(r) => return r,
    };
    let (Some(Some(lock)), Some(confirm)) = (opt_int(map.get("lockVersion")), opt_int(map.get("confirmBase"))) else {
        return error(StatusCode::BAD_REQUEST, BAD_BODY);
    };
    match submit_tx(pool, article.id, &user, lock, confirm).await {
        Ok(Ok(revision)) => {
            crate::moderation::wake();
            tracing::info!(kind = "kb_revision", article = article.id, revision, "kb revision submitted");
            ok(StatusCode::OK, json!({ "revision": revision, "status": "pending" }))
        }
        Ok(Err(r)) => r,
        Err(e) => unavailable(e),
    }
}

async fn submit_tx(
    pool: &PgPool,
    article: i32,
    user: &CurrentUser,
    lock: i32,
    confirm: Option<i32>,
) -> Result<Result<i32, Response>, sqlx::Error> {
    let mut tx = pool.begin().await?;
    lock_author(&mut tx, &user.subject).await?;
    let (live_id, live_rev): (Option<i64>, Option<i32>) = sqlx::query_as(
        "SELECT a.live_revision_id, l.revision FROM kb_article a LEFT JOIN kb_revision l ON l.id = a.live_revision_id \
         WHERE a.id = $1 FOR UPDATE OF a",
    )
    .bind(article)
    .fetch_one(&mut *tx)
    .await?;
    let draft: Option<(i64, i32, Option<i64>)> = sqlx::query_as(&format!(
        "SELECT id, lock_version, base_revision_id FROM kb_revision \
         WHERE article_id = $1 AND {} AND status = 'draft' FOR UPDATE",
        is_author_sql("author_subject", "$2")
    ))
    .bind(article)
    .bind(&user.subject)
    .fetch_optional(&mut *tx)
    .await?;
    let Some((draft_id, version, base)) = draft.filter(|d| d.1 == lock) else {
        return Ok(Err(conflict("draft_changed", DRAFT_CHANGED)));
    };
    let fields: Fields = sqlx::query_as(&format!("SELECT {FIELD_COLS} FROM kb_revision WHERE id = $1"))
        .bind(draft_id)
        .fetch_one(&mut *tx)
        .await?;
    if let Err((field, message)) = validate_fields(&fields, Mode::Submit) {
        return Ok(Err(field_error(field, message)));
    }
    if base != live_id && (confirm.is_none() || confirm != live_rev) {
        let body = json!({ "error": STALE_BASE, "code": "stale_base", "liveRevision": live_rev });
        return Ok(Err(private((StatusCode::CONFLICT, Json(body)).into_response())));
    }
    // Revisions the classifier auto-rejected in the last 24 hours (no Moderator decision) still count, or a
    // rejected submission would free its slot at once and the submit loop would be unbounded (security review).
    let waiting: i64 = sqlx::query_scalar(
        "SELECT count(*) FROM kb_revision r WHERE r.author_subject = $1 \
         AND (r.status IN ('pending', 'held') \
              OR (r.status = 'rejected' AND r.moderation_decided_at > now() - interval '24 hours' \
                  AND NOT EXISTS (SELECT 1 FROM moderation_decision md WHERE md.kb_revision_id = r.id)))",
    )
    .bind(&user.subject)
    .fetch_one(&mut *tx)
    .await?;
    if waiting >= REVIEW_LIMIT {
        return Ok(Err(conflict("review_limit", REVIEW_LIMIT_MSG)));
    }
    let revision: i32 = sqlx::query_scalar(
        "UPDATE kb_revision SET status = 'pending', base_revision_id = $3, \
                revision = (SELECT coalesce(max(revision), 0) + 1 FROM kb_revision WHERE article_id = $2), \
                submitted_at = now(), moderation_retry_at = now(), moderation_attempts = 0, updated_at = now() \
         WHERE id = $1 AND status = 'draft' AND lock_version = $4 RETURNING revision",
    )
    .bind(draft_id)
    .bind(article)
    .bind(live_id)
    .bind(version)
    .fetch_one(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(Ok(revision))
}

#[derive(sqlx::FromRow)]
struct RevFields {
    #[sqlx(flatten)]
    f: Fields,
    base_revision: Option<i32>,
}

#[derive(sqlx::FromRow)]
struct RevisionRow {
    revision: i32,
    status: String,
    live: bool,
    author_name: String,
    author_subject: String,
    submitted_at: Option<String>,
    reviewed_by: Option<String>,
    reviewed_at: Option<String>,
    /// Whether its text was deleted, 30 days after a rejection (AC-009-37).
    content_deleted: bool,
}

/// Names follow AC-009-30 (AC-001-47 as modified by CHG-032): the author's name only for the author, Moderators and
/// Admins; the reviewer's only for Moderators and Admins.
fn revision_json(r: &RevisionRow, user: &CurrentUser) -> Value {
    let author_name = crate::auth::shows_author_name(Some(user), &r.author_subject).then_some(&r.author_name);
    let reviewed_by = if user.sees_unpublished() { r.reviewed_by.as_ref() } else { None };
    json!({
        "revision": r.revision,
        "status": r.status,
        "live": r.live,
        "authorName": author_name,
        "submittedAt": r.submitted_at,
        "reviewedBy": reviewed_by,
        "reviewedAt": r.reviewed_at,
        "contentDeleted": r.content_deleted,
    })
}

/// The visible-revision filter (AC-001-47): no drafts; unpublished ones only for their author (through
/// `is_author_sql`, AC-003-46) or `sees_unpublished`.
fn visible() -> String {
    format!(
        "r.article_id = $1 AND r.status <> 'draft' AND (r.status = 'published' OR {} OR $3)",
        is_author_sql("r.author_subject", "$2")
    )
}

fn revision_select() -> String {
    format!(
        "SELECT r.revision, r.status, (a.live_revision_id IS NOT DISTINCT FROM r.id) AS live, r.author_name, r.author_subject, \
                to_char(r.submitted_at AT TIME ZONE 'UTC', {ISO}) AS submitted_at, NULLIF(d.moderator_name, '') AS reviewed_by, \
                to_char(d.created_at AT TIME ZONE 'UTC', {ISO}) AS reviewed_at, {deleted} AS content_deleted \
         FROM kb_revision r JOIN kb_article a ON a.id = r.article_id \
         LEFT JOIN LATERAL (SELECT moderator_name, created_at FROM moderation_decision md \
                            WHERE md.kb_revision_id = r.id ORDER BY md.created_at DESC, md.id DESC LIMIT 1) d ON true \
         WHERE {visible}",
        visible = visible(),
        deleted = crate::moderation::retention::content_deleted_sql("r.status", false)
    )
}

/// `GET /api/kb/articles/{number}/revisions?page=N` (AC-001-47).
async fn list_revisions(
    State(auth): State<Arc<Auth>>,
    headers: HeaderMap,
    Path(number): Path<String>,
    query: Result<Query<Vec<(String, String)>>, QueryRejection>,
) -> Response {
    let (user, pool) = match guard(&auth, &headers, false, Need::Read).await {
        Ok(v) => v,
        Err(r) => return r,
    };
    let article = match visible_article(pool, &number, &user).await {
        Ok(Some(a)) => a,
        Ok(None) => return not_found(),
        Err(e) => return unavailable(e),
    };
    let Ok(page) = query.map_err(|_| ()).and_then(|Query(pairs)| crate::moderation::parse_page(&pairs)) else {
        return error(StatusCode::BAD_REQUEST, "Enter a page number of 1 or more.");
    };
    let total: Result<i64, _> = sqlx::query_scalar(&format!("SELECT count(*) FROM kb_revision r WHERE {}", visible()))
        .bind(article.id)
        .bind(&user.subject)
        .bind(user.sees_unpublished())
        .fetch_one(pool)
        .await;
    let rows: Result<Vec<RevisionRow>, _> =
        sqlx::query_as(&format!("{} ORDER BY r.revision DESC LIMIT $4 OFFSET $5", revision_select()))
            .bind(article.id)
            .bind(&user.subject)
            .bind(user.sees_unpublished())
            .bind(HISTORY_PAGE)
            .bind(i64::from(page - 1) * HISTORY_PAGE)
            .fetch_all(pool)
            .await;
    match (total, rows) {
        (Ok(total), Ok(rows)) => {
            let items: Vec<Value> = rows.iter().map(|r| revision_json(r, &user)).collect();
            ok(StatusCode::OK, json!({ "items": items, "total": total, "page": page }))
        }
        (Err(e), _) | (_, Err(e)) => unavailable(e),
    }
}

/// `GET /api/kb/articles/{number}/revisions/{rev}` (AC-001-47).
async fn get_revision(
    State(auth): State<Arc<Auth>>,
    headers: HeaderMap,
    Path((number, rev)): Path<(String, String)>,
) -> Response {
    let (user, pool) = match guard(&auth, &headers, false, Need::Read).await {
        Ok(v) => v,
        Err(r) => return r,
    };
    let article = match visible_article(pool, &number, &user).await {
        Ok(Some(a)) => a,
        Ok(None) => return not_found(),
        Err(e) => return unavailable(e),
    };
    let Some(rev) = parse_rev(&rev) else { return revision_not_found() };
    match load_revision(pool, &article, &user, rev).await {
        Ok(Some(v)) => ok(StatusCode::OK, v),
        Ok(None) => revision_not_found(),
        Err(e) => unavailable(e),
    }
}

fn revision_not_found() -> Response {
    error(StatusCode::NOT_FOUND, "Revision not found.")
}

async fn load_revision(pool: &PgPool, a: &ArticleRef, user: &CurrentUser, rev: i32) -> Result<Option<Value>, sqlx::Error> {
    let row: Option<RevisionRow> = sqlx::query_as(&format!("{} AND r.revision = $4", revision_select()))
        .bind(a.id)
        .bind(&user.subject)
        .bind(user.sees_unpublished())
        .bind(rev)
        .fetch_optional(pool)
        .await?;
    let Some(row) = row else { return Ok(None) };
    let (mut fields, base): (Fields, Option<i32>) = {
        let r: RevFields = sqlx::query_as(
            "SELECT r.title, r.category, r.summary, r.applies_to, r.symptoms, r.cause, r.resolution, r.note, \
                    b.revision AS base_revision \
             FROM kb_revision r LEFT JOIN kb_revision b ON b.id = r.base_revision_id \
             WHERE r.article_id = $1 AND r.revision = $2",
        )
        .bind(a.id)
        .bind(rev)
        .fetch_one(pool)
        .await?;
        (r.f, r.base_revision)
    };
    // Deleted text is blanked here too, so it's masked from day 30 even before the purge runs (AC-009-37).
    if row.content_deleted {
        for f in [
            &mut fields.title,
            &mut fields.summary,
            &mut fields.applies_to,
            &mut fields.symptoms,
            &mut fields.cause,
            &mut fields.resolution,
        ] {
            f.clear();
        }
        fields.note = None;
    }
    let mut v = revision_json(&row, user);
    let category = fields.category.as_deref().map(|slug| {
        let name = CATEGORIES.iter().find(|(s, _)| *s == slug).map_or("", |(_, n)| n);
        json!({ "slug": slug, "name": name })
    });
    if let Value::Object(m) = &mut v {
        m.insert("number".into(), json!(format!("KB{:07}", a.id)));
        m.insert("baseRevision".into(), json!(base));
        m.insert("title".into(), json!(fields.title));
        m.insert("category".into(), json!(category));
        m.insert("summary".into(), json!(fields.summary));
        m.insert("appliesTo".into(), json!(fields.applies_to));
        m.insert("symptoms".into(), json!(fields.symptoms));
        m.insert("cause".into(), json!(fields.cause));
        m.insert("resolution".into(), json!(fields.resolution));
        m.insert("note".into(), json!(fields.note));
    }
    Ok(Some(v))
}

pub fn router(auth: Arc<Auth>) -> Router {
    Router::new()
        .route("/api/kb/articles", post(create_article))
        .route("/api/kb/articles/{number}/draft", get(get_draft).put(put_draft))
        .route("/api/kb/articles/{number}/draft/submit", post(submit))
        .route("/api/kb/articles/{number}/revisions", get(list_revisions))
        .route("/api/kb/articles/{number}/revisions/{rev}", get(get_revision))
        .with_state(auth)
}

#[cfg(test)]
mod tests;
