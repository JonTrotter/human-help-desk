//! Help desk chat (SPEC-010, CHG-020): "Ask an Agent". Each account has at most one private conversation,
//! answered by an agent persona through one `LlmProvider`, with rate limits and a fail-closed spend ledger.

#![allow(clippy::result_large_err)]

use std::{convert::Infallible, sync::Arc, time::{Duration, Instant}};

use axum::{
    body::{to_bytes, Body},
    extract::State,
    http::{header, HeaderMap, HeaderValue, StatusCode},
    response::{sse::Event, IntoResponse, Response, Sse},
    routing::{get, post},
    Json, Router,
};
use futures_util::StreamExt;
use serde::Serialize;
use serde_json::{json, Value};
use sqlx::{postgres::PgPool, PgConnection};
use tokio::sync::mpsc;

use crate::{
    auth::{Auth, CurrentUser},
    kb::{self, KbRepository},
    llm::{CallContext, ChatConfig, Chunk, LlmError, LlmProvider, Role, CALL},
};

pub mod ledger;
pub mod personas;
pub mod prompt;
pub mod screen;
#[cfg(test)]
mod tests;
#[cfg(test)]
#[path = "chat/tests/eval.rs"]
mod eval_tests;

use ledger::Refusal;
use personas::{persona_for_conversation, Persona};
use prompt::{HistoryMessage, PROMPT_VERSION};
use screen::{ChatScreen, ScreenResult};

pub const MAX_CHARS: usize = 1000;
pub const MAX_BODY_BYTES: usize = 8 * 1024;
pub const RATE_LIMIT: i64 = 6;
pub const MAX_MESSAGES: i64 = 200;
pub const RETENTION_DAYS: i64 = 30;
pub const USAGE_RETENTION_DAYS: i64 = 400;
pub const STALE_SECS: i64 = 120;
const STORED_BODY_MAX: usize = 8000;

pub const NEEDS_ROLE: &str = "Chat needs the User or Agent role.";
pub const UNAVAILABLE: &str = "Chat is unavailable right now. Submit a ticket instead, or try again later.";
pub const WAIT_FOR_REPLY: &str = "Wait for the agent to finish replying.";
pub const TOO_FAST: &str = "You're sending messages too fast. Wait a minute and try again.";
pub const FULL: &str = "This chat is full. Clear it to start a new one.";

/// The configured backend, its config and its screen, or none: chat is off (AC-010-3, AC-010-34).
pub type Backend = Option<(Arc<dyn LlmProvider>, ChatConfig, Arc<dyn ChatScreen>)>;

#[derive(Clone)]
pub struct ChatState {
    auth: Arc<Auth>,
    backend: Backend,
    /// No first delta within this long fails the reply (AC-010-11).
    first_delta: Duration,
    /// No `Usage` within this long of the start fails the reply.
    total: Duration,
}

impl axum::extract::FromRef<ChatState> for Arc<Auth> {
    fn from_ref(s: &ChatState) -> Self {
        s.auth.clone()
    }
}

pub fn router(auth: Arc<Auth>, backend: Backend) -> Router {
    router_with_limits(auth, backend, Duration::from_secs(10), Duration::from_secs(60))
}

pub fn router_with_limits(auth: Arc<Auth>, backend: Backend, first_delta: Duration, total: Duration) -> Router {
    Router::new()
        .route("/api/chat", get(get_chat).delete(delete_chat))
        .route("/api/chat/messages", post(post_message))
        .with_state(ChatState { auth, backend, first_delta, total })
}

/// Every chat response is private to its account (AC-010-7, AC-010-8).
fn private(mut res: Response) -> Response {
    res.headers_mut().insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    res.headers_mut().insert(header::VARY, HeaderValue::from_static("Cookie"));
    res
}

fn error(status: StatusCode, error: &str) -> Response {
    private((status, Json(json!({ "error": error }))).into_response())
}

fn field_error(error: &str) -> Response {
    private((StatusCode::BAD_REQUEST, Json(json!({ "error": error, "field": "body" }))).into_response())
}

fn failed(e: sqlx::Error) -> Response {
    tracing::error!(error = %e, "chat query failed");
    error(StatusCode::INTERNAL_SERVER_ERROR, "Chat isn't available right now. Try again in a minute.")
}

fn forbidden() -> Response {
    error(StatusCode::FORBIDDEN, NEEDS_ROLE)
}

fn not_same_origin() -> Response {
    error(StatusCode::FORBIDDEN, "This request didn't come from Human Help Desk. Reload the page and try again.")
}

async fn signed_in(s: &ChatState, headers: &HeaderMap) -> Result<(CurrentUser, PgPool), Response> {
    let user = s
        .auth
        .user_from_headers(headers)
        .await
        .ok_or_else(|| error(StatusCode::UNAUTHORIZED, "You're not signed in. Sign in and try again."))?;
    if !user.can_chat() {
        return Err(forbidden());
    }
    let pool = s.auth.pool().map_err(|_| error(StatusCode::INTERNAL_SERVER_ERROR, UNAVAILABLE))?.clone();
    Ok((user, pool))
}

#[derive(Serialize, sqlx::FromRow, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct MessageDto {
    pub id: String,
    pub role: String,
    pub body: String,
    pub status: String,
    pub refusal: Option<String>,
    pub created_at: String,
}

const MESSAGE_COLUMNS: &str = "id::text AS id, role, body, status, refusal, \
     to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS\"Z\"') AS created_at";

/// The account's live conversation: none, or one whose last message is within 30 days (AC-010-15).
const LIVE: &str = "last_message_at > now() - make_interval(days => 30)";

async fn get_chat(State(s): State<ChatState>, headers: HeaderMap) -> Response {
    let (user, pool) = match signed_in(&s, &headers).await {
        Ok(v) => v,
        Err(res) => return res,
    };
    let conv: Option<(i64, String)> = match sqlx::query_as(&format!("SELECT id, persona FROM chat_conversation WHERE owner_sub = $1 AND {LIVE}"))
        .bind(&user.subject)
        .fetch_optional(&pool)
        .await
    {
        Ok(c) => c,
        Err(e) => return failed(e),
    };
    let conversation = match conv {
        None => Value::Null,
        Some((id, persona)) => {
            let messages: Vec<MessageDto> =
                match sqlx::query_as(&format!("SELECT {MESSAGE_COLUMNS} FROM chat_message WHERE conversation_id = $1 ORDER BY id"))
                    .bind(id)
                    .fetch_all(&pool)
                    .await
                {
                    Ok(m) => m,
                    Err(e) => return failed(e),
                };
            let articles = match latest_exchange(&messages) {
                Some(user_body) => kb_matches(&pool, user_body).await,
                None => Vec::new(),
            };
            json!({ "persona": persona, "messages": messages, "articles": articles })
        }
    };
    let body = json!({ "available": s.backend.is_some(), "conversation": conversation, "limits": { "maxChars": MAX_CHARS } });
    private(Json(body).into_response())
}

/// One Knowledge Base article in AC-001-59's item shape, the same JSON as `kb::ArticleDto` (AC-010-50).
#[derive(Serialize, Debug, Clone, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct KbArticleDto {
    pub number: String,
    pub title: String,
    pub category: String,
    pub summary: String,
    pub views: u64,
}

/// Whether an agent message that ended this way gets articles (AC-010-49): a complete reply, or a refusal that
/// means the model can't answer now. Never a policy refusal, a failure or a stop.
fn gets_articles(status: &str, refusal: Option<&str>) -> bool {
    match status {
        "complete" => true,
        "refused" => matches!(refusal, Some("user_daily" | "paused")),
        _ => false,
    }
}

/// The user message whose articles `GET /api/chat` returns: the one just before the conversation's last message,
/// when that is an agent message that gets articles (AC-010-50). Earlier replies never carry any.
fn latest_exchange(messages: &[MessageDto]) -> Option<&str> {
    let [.., user, agent] = messages else { return None };
    (agent.role == "agent" && user.role == "user" && gets_articles(&agent.status, agent.refusal.as_deref())).then_some(user.body.as_str())
}

/// AC-010-49: published articles matching the bot's stored message, by AC-001-60's rule, best first, at most 3.
/// It runs outside every transaction and lock, writes nothing, and never logs the text or its terms. A failure
/// gives `[]` and one error line with the database error only.
pub async fn kb_matches(pool: &PgPool, user_body: &str) -> Vec<KbArticleDto> {
    let terms = kb::match_terms(user_body);
    if terms.is_empty() {
        return Vec::new();
    }
    match kb::PgKbRepository::new(pool.clone()).matching_articles(&terms).await {
        Ok(found) => found
            .into_iter()
            .take(kb::MATCH_LIMIT)
            .map(|a| KbArticleDto { number: a.number(), title: a.title, category: a.category, summary: a.summary, views: a.views })
            .collect(),
        Err(e) => {
            tracing::error!(error = %e, "chat kb match failed");
            Vec::new()
        }
    }
}

/// AC-010-53: AC-010-49's lookup for the stored user message, then one query for those articles' resolutions, so
/// the model is given the same articles the card shows, in the same order. An article unpublished between the two
/// reads is left out of the references. Both read only `kb_article`, outside every transaction and lock, and never
/// log text. A failed resolution query gives no references, keeps the articles and logs one error line.
pub async fn kb_references(pool: &PgPool, user_body: &str) -> (Vec<KbArticleDto>, Vec<prompt::Reference>) {
    let articles = kb_matches(pool, user_body).await;
    if articles.is_empty() {
        return (articles, Vec::new());
    }
    let ids: Vec<i32> = articles.iter().filter_map(|a| a.number.strip_prefix("KB")?.parse().ok()).collect();
    let rows: Result<Vec<(i32, String, String, String)>, sqlx::Error> =
        sqlx::query_as("SELECT id, title, summary, resolution FROM kb_article WHERE id = ANY($1) AND published")
            .bind(&ids)
            .fetch_all(pool)
            .await;
    match rows {
        Ok(rows) => {
            let refs = ids
                .iter()
                .filter_map(|id| rows.iter().find(|r| r.0 == *id))
                .map(|(id, title, summary, resolution)| prompt::Reference {
                    number: format!("KB{id:07}"),
                    title: title.clone(),
                    summary: summary.clone(),
                    resolution: resolution.clone(),
                })
                .collect();
            (articles, refs)
        }
        Err(e) => {
            tracing::error!(error = %e, "chat kb reference failed");
            (articles, Vec::new())
        }
    }
}

/// Serializes this account's chat writes for the rest of the transaction (AC-010-9).
async fn lock_account(tx: &mut PgConnection, subject: &str) -> Result<(), sqlx::Error> {
    sqlx::query("SELECT pg_advisory_xact_lock(hashtextextended('chat:' || $1, 0))").bind(subject).execute(tx).await.map(|_| ())
}

/// Fails this account's streams older than 2 minutes and settles their reservations (AC-010-9).
async fn fail_stale(tx: &mut PgConnection, subject: &str) -> Result<(), sqlx::Error> {
    ledger::settle_reserved_for_messages(
        &mut *tx,
        &format!("owner_sub = $1 AND status = 'streaming' AND created_at <= now() - make_interval(secs => {STALE_SECS})"),
        subject,
    )
    .await?;
    sqlx::query(&format!(
        "UPDATE chat_message SET status = 'failed', completed_at = now() \
         WHERE owner_sub = $1 AND status = 'streaming' AND created_at <= now() - make_interval(secs => {STALE_SECS})"
    ))
    .bind(subject)
    .execute(tx)
    .await
    .map(|_| ())
}

/// Deletes the account's conversation if it has expired, settling its open reservations first.
async fn drop_expired(tx: &mut PgConnection, subject: &str) -> Result<(), sqlx::Error> {
    ledger::settle_reserved_for_messages(
        &mut *tx,
        "conversation_id IN (SELECT id FROM chat_conversation WHERE owner_sub = $1 AND last_message_at <= now() - make_interval(days => 30))",
        subject,
    )
    .await?;
    sqlx::query("DELETE FROM chat_conversation WHERE owner_sub = $1 AND last_message_at <= now() - make_interval(days => 30)")
        .bind(subject)
        .execute(tx)
        .await
        .map(|_| ())
}

fn parse_body(bytes: &[u8]) -> Result<String, Response> {
    let shape = || error(StatusCode::BAD_REQUEST, "Send a JSON object with one field, body, holding your message.");
    let v: Value = serde_json::from_slice(bytes).map_err(|_| shape())?;
    let obj = v.as_object().ok_or_else(shape)?;
    let body = match (obj.len(), obj.get("body")) {
        (1, Some(Value::String(b))) => b.trim(),
        _ => return Err(shape()),
    };
    if body.is_empty() {
        return Err(field_error("Type a message first."));
    }
    if body.chars().count() > MAX_CHARS {
        return Err(field_error("Keep messages to 1,000 characters or fewer."));
    }
    Ok(body.to_owned())
}

/// What the transaction decided.
enum Accepted {
    Call { user_msg: MessageDto, agent_msg: MessageDto, persona: &'static Persona, req: crate::llm::ChatRequest, usage_id: i64, reserved: i64, conversation_id: i64 },
    Refused { user_msg: MessageDto, agent_msg: MessageDto, persona: &'static Persona, refusal: Refusal, conversation_id: i64 },
}

async fn post_message(State(s): State<ChatState>, headers: HeaderMap, body: Body) -> Response {
    if !s.auth.is_same_origin(&headers) {
        return not_same_origin();
    }
    let (user, pool) = match signed_in(&s, &headers).await {
        Ok(v) => v,
        Err(res) => return res,
    };
    let Some((provider, cfg, screen)) = s.backend.clone() else {
        return error(StatusCode::SERVICE_UNAVAILABLE, UNAVAILABLE);
    };
    let json_type = headers
        .get(header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.split(';').next())
        .is_some_and(|v| v.trim().eq_ignore_ascii_case("application/json"));
    if !json_type {
        return error(StatusCode::UNSUPPORTED_MEDIA_TYPE, "Send the message as JSON.");
    }
    let Ok(bytes) = to_bytes(body, MAX_BODY_BYTES).await else {
        return error(StatusCode::PAYLOAD_TOO_LARGE, "That message is too large. Keep messages to 1,000 characters or fewer.");
    };
    let text = match parse_body(&bytes) {
        Ok(t) => t,
        Err(res) => return res,
    };
    let accepted = match accept(&pool, &user, &text, provider.as_ref(), &cfg).await {
        Ok(Ok(a)) => a,
        Ok(Err(res)) => return res,
        Err(e) => return failed(e),
    };
    let (tx_events, rx) = mpsc::channel::<Event>(32);
    match accepted {
        Accepted::Refused { user_msg, agent_msg, persona, refusal, conversation_id } => {
            // After `accept()` has committed and released the account's lock (AC-010-49).
            let articles = if gets_articles("refused", Some(refusal.code())) { kb_matches(&pool, &user_msg.body).await } else { Vec::new() };
            log_reply(&ReplyLog {
                conversation_id,
                message_id: agent_msg.id.parse().unwrap_or_default(),
                persona: persona.handle,
                backend: provider.backend(),
                model: cfg.model.clone(),
                status: "refused",
                refusal: Some(refusal.code()),
                screen_in: "skipped",
                screen_out: "skipped",
                kb_articles: articles.len(),
                ..ReplyLog::default()
            });
            let body = refusal.body();
            let _ = tx_events.try_send(start_event(&user_msg, &agent_msg, persona));
            let _ = tx_events.try_send(event("delta", json!({ "text": body })));
            let _ = tx_events.try_send(event("end", json!({ "status": "refused", "refusal": refusal.code(), "body": body, "articles": articles })));
        }
        Accepted::Call { user_msg, agent_msg, persona, req, usage_id, reserved, conversation_id } => {
            let _ = tx_events.try_send(start_event(&user_msg, &agent_msg, persona));
            let job = Job {
                pool,
                provider,
                cfg,
                screen,
                req,
                user_body: user_msg.body.clone(),
                message_id: agent_msg.id.parse().unwrap_or_default(),
                conversation_id,
                usage_id,
                reserved,
                persona: persona.handle,
                first_delta: s.first_delta,
                total: s.total,
            };
            tokio::spawn(run_reply(job, tx_events));
        }
    }
    let stream = futures_util::stream::unfold(rx, |mut rx| async move { rx.recv().await.map(|e| (Ok::<_, Infallible>(e), rx)) });
    let mut res = private(Sse::new(stream).into_response());
    res.headers_mut().insert("x-accel-buffering", HeaderValue::from_static("no"));
    res
}

fn event(name: &str, data: Value) -> Event {
    Event::default().event(name).data(data.to_string())
}

fn start_event(user_msg: &MessageDto, agent_msg: &MessageDto, persona: &Persona) -> Event {
    event("start", json!({ "userMessage": user_msg, "agentMessage": agent_msg, "persona": persona.handle }))
}

/// AC-010-9's checks and writes, in one transaction under the account's lock, then AC-010-14's budget check.
async fn accept(pool: &PgPool, user: &CurrentUser, text: &str, provider: &dyn LlmProvider, cfg: &ChatConfig) -> Result<Result<Accepted, Response>, sqlx::Error> {
    let sub = user.subject.as_str();
    let mut tx = pool.begin().await?;
    lock_account(&mut tx, sub).await?;
    fail_stale(&mut tx, sub).await?;
    let streaming: bool = sqlx::query_scalar("SELECT EXISTS (SELECT 1 FROM chat_message WHERE owner_sub = $1 AND status = 'streaming')")
        .bind(sub)
        .fetch_one(&mut *tx)
        .await?;
    if streaming {
        tx.commit().await?;
        return Ok(Err(error(StatusCode::TOO_MANY_REQUESTS, WAIT_FOR_REPLY)));
    }
    sqlx::query("DELETE FROM chat_cleared_send WHERE owner_sub = $1 AND created_at <= now() - interval '60 seconds'")
        .bind(sub)
        .execute(&mut *tx)
        .await?;
    // Sends still in the chat plus sends the bot has since cleared, so clearing can't reset the limit.
    let (recent, retry_after): (i64, Option<i64>) = sqlx::query_as(
        "SELECT count(*), GREATEST(1, ceil(extract(epoch FROM min(created_at) + interval '60 seconds' - now())))::bigint FROM ( \
           SELECT created_at FROM chat_message WHERE owner_sub = $1 AND role = 'user' AND created_at > now() - interval '60 seconds' \
           UNION ALL \
           SELECT created_at FROM chat_cleared_send WHERE owner_sub = $1 AND created_at > now() - interval '60 seconds') sends",
    )
    .bind(sub)
    .fetch_one(&mut *tx)
    .await?;
    if recent >= RATE_LIMIT {
        tx.commit().await?;
        let mut res = error(StatusCode::TOO_MANY_REQUESTS, TOO_FAST);
        res.headers_mut().insert(header::RETRY_AFTER, HeaderValue::from(retry_after.unwrap_or(1).max(1)));
        return Ok(Err(res));
    }
    drop_expired(&mut tx, sub).await?;
    let conv: Option<(i64, String)> =
        sqlx::query_as("SELECT id, persona FROM chat_conversation WHERE owner_sub = $1").bind(sub).fetch_optional(&mut *tx).await?;
    let (conversation_id, persona) = match conv {
        Some((id, handle)) => (id, personas::by_handle(&handle).unwrap_or_else(|| persona_for_conversation(id))),
        None => {
            let id: i64 = sqlx::query_scalar("SELECT nextval(pg_get_serial_sequence('chat_conversation', 'id'))").fetch_one(&mut *tx).await?;
            let persona = persona_for_conversation(id);
            sqlx::query("INSERT INTO chat_conversation (id, owner_sub, persona) VALUES ($1, $2, $3)")
                .bind(id)
                .bind(sub)
                .bind(persona.handle)
                .execute(&mut *tx)
                .await?;
            (id, persona)
        }
    };
    let history: Vec<(String, String, String, bool)> =
        sqlx::query_as("SELECT role, status, body, screen_in_passed FROM chat_message WHERE conversation_id = $1 ORDER BY id")
        .bind(conversation_id)
        .fetch_all(&mut *tx)
        .await?;
    if history.len() as i64 >= MAX_MESSAGES {
        tx.commit().await?;
        return Ok(Err(error(StatusCode::CONFLICT, FULL)));
    }
    let history: Vec<HistoryMessage> = history
        .into_iter()
        .map(|(role, status, body, screen_in_passed)| HistoryMessage {
            role: if role == "user" { Role::User } else { Role::Agent },
            status,
            body,
            screen_in_passed,
        })
        .collect();
    let req = prompt::build(persona, &history, text, cfg);
    // AC-010-55: the lookup runs after this commits, so reserve for the largest block it could add.
    let reserved = cfg.reserve_micros(&req) + cfg.cost_micros(prompt::REFERENCES_MAX_CHARS.div_ceil(3) as u64, 0);
    let refusal = ledger::check_budgets(&mut tx, sub, reserved, cfg).await?;
    let insert = format!(
        "INSERT INTO chat_message (conversation_id, owner_sub, role, body, status, refusal, prompt_version, backend, model, completed_at) \
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, CASE WHEN $5 = 'streaming' THEN NULL ELSE now() END) RETURNING {MESSAGE_COLUMNS}"
    );
    let user_msg: MessageDto = sqlx::query_as(&insert)
        .bind(conversation_id)
        .bind(sub)
        .bind("user")
        .bind(text)
        .bind("complete")
        .bind(None::<&str>)
        .bind(None::<&str>)
        .bind(None::<&str>)
        .bind(None::<&str>)
        .fetch_one(&mut *tx)
        .await?;
    let (status, body) = match refusal {
        Some(r) => ("refused", r.body()),
        None => ("streaming", ""),
    };
    let agent_msg: MessageDto = sqlx::query_as(&insert)
        .bind(conversation_id)
        .bind(sub)
        .bind("agent")
        .bind(body)
        .bind(status)
        .bind(refusal.map(Refusal::code))
        .bind(PROMPT_VERSION)
        .bind(provider.backend())
        .bind(&cfg.model)
        .fetch_one(&mut *tx)
        .await?;
    sqlx::query("UPDATE chat_conversation SET last_message_at = now() WHERE id = $1").bind(conversation_id).execute(&mut *tx).await?;
    let accepted = match refusal {
        Some(refusal) => Accepted::Refused { user_msg, agent_msg, persona, refusal, conversation_id },
        None => {
            let message_id: i64 = agent_msg.id.parse().unwrap_or_default();
            let usage_id = ledger::reserve(&mut tx, "chat", Some(sub), provider.backend(), &cfg.model, Some(message_id), reserved).await?;
            Accepted::Call { user_msg, agent_msg, persona, req, usage_id, reserved, conversation_id }
        }
    };
    tx.commit().await?;
    Ok(Ok(accepted))
}

struct Job {
    pool: PgPool,
    provider: Arc<dyn LlmProvider>,
    cfg: ChatConfig,
    screen: Arc<dyn ChatScreen>,
    req: crate::llm::ChatRequest,
    /// The stored user message this reply answers, for AC-010-49's lookup. Never logged.
    user_body: String,
    message_id: i64,
    conversation_id: i64,
    usage_id: i64,
    reserved: i64,
    persona: &'static str,
    first_delta: Duration,
    total: Duration,
}

/// The fields of the one log line per reply (AC-010-16). No text, prompt or identity.
#[derive(Debug, Default, PartialEq, Eq, Serialize)]
pub struct ReplyLog {
    pub conversation_id: i64,
    pub message_id: i64,
    pub persona: &'static str,
    pub backend: &'static str,
    pub model: String,
    pub status: &'static str,
    pub refusal: Option<&'static str>,
    pub tokens_in: Option<u32>,
    pub tokens_out: Option<u32>,
    pub reserved_micros: i64,
    pub settled_micros: Option<i64>,
    pub first_delta_ms: Option<u64>,
    pub total_ms: u64,
    /// `pass`, `flagged`, `error` or `skipped` (AC-010-16, AC-010-35, AC-010-36).
    pub screen_in: &'static str,
    pub screen_out: &'static str,
    pub screen_in_ms: Option<u64>,
    pub screen_out_ms: Option<u64>,
    /// Why the reply failed, when it did.
    pub cause: Option<&'static str>,
    /// The vendor's own charge, when the backend reports one (AC-010-28).
    pub vendor_cost_micros: Option<i64>,
    /// How many Knowledge Base articles AC-010-49 found, 0 to 3; never their numbers, titles or the terms.
    pub kb_articles: usize,
    /// How many articles were in the request's block (AC-010-53), 0 to 3; 0 when no call was made. Never their
    /// numbers, titles or text.
    pub kb_references: usize,
}

fn log_reply(l: &ReplyLog) {
    tracing::info!(
        conversation_id = l.conversation_id,
        message_id = l.message_id,
        persona = l.persona,
        backend = l.backend,
        model = %l.model,
        status = l.status,
        refusal = l.refusal,
        tokens_in = l.tokens_in,
        tokens_out = l.tokens_out,
        reserved_micros = l.reserved_micros,
        settled_micros = l.settled_micros,
        first_delta_ms = l.first_delta_ms,
        total_ms = l.total_ms,
        screen_in = l.screen_in,
        screen_out = l.screen_out,
        screen_in_ms = l.screen_in_ms,
        screen_out_ms = l.screen_out_ms,
        cause = l.cause,
        vendor_cost_micros = l.vendor_cost_micros,
        kb_articles = l.kb_articles,
        kb_references = l.kb_references,
        "chat reply"
    );
}

fn truncate(s: &mut String) {
    if let Some((i, _)) = s.char_indices().nth(STORED_BODY_MAX) {
        s.truncate(i);
    }
}

/// One screen call and its `chat screen call` line (AC-010-33): no text, only the id, stage, result and timing.
/// A screen that doesn't answer by `deadline` is an error.
async fn screen_text(
    job: &Job,
    stage: &'static str,
    text: &str,
    deadline: Option<tokio::time::Instant>,
) -> (&'static str, u64, Result<ScreenResult, &'static str>) {
    let started = Instant::now();
    let check = job.screen.check(text);
    let result = match deadline {
        Some(d) => tokio::time::timeout_at(d, check).await.unwrap_or(Err(screen::ScreenError { cause: "timeout" })),
        None => check.await,
    };
    let latency_ms = started.elapsed().as_millis() as u64;
    let message_id = job.message_id;
    let screen = job.screen.name();
    match &result {
        Ok(ScreenResult::Pass) => tracing::info!(message_id, stage, screen, result = "pass", latency_ms, "chat screen call"),
        Ok(ScreenResult::Flagged(c)) => {
            tracing::info!(message_id, stage, screen, result = "flagged", categories = %c.join(","), latency_ms, "chat screen call")
        }
        Err(e) => tracing::warn!(message_id, stage, screen, result = "error", cause = e.cause, latency_ms, "chat screen call"),
    }
    let label = match &result {
        Ok(ScreenResult::Pass) => "pass",
        Ok(ScreenResult::Flagged(_)) => "flagged",
        Err(_) => "error",
    };
    (label, latency_ms, result.map_err(|e| e.cause))
}

/// How the ledger row settles.
#[derive(Clone, Copy, Debug)]
enum Settle {
    /// From `Usage`, or at the reservation when there's none.
    Call(Option<(u32, u32, i64)>),
    /// No provider call was made: `0`, `usage_source = 'none'`.
    NoCall,
}

/// Owns the agent message and its reservation: screens the message, streams the reply, screens it, then writes
/// the final status and settles the ledger exactly once, whatever happens to the connection (AC-010-10,
/// AC-010-11, AC-010-35, AC-010-36).
async fn run_reply(job: Job, events: mpsc::Sender<Event>) {
    let ctx = CallContext { message_id: job.message_id, ..CallContext::default() };
    CALL.scope(ctx, run_reply_in_call(job, events)).await
}

async fn run_reply_in_call(job: Job, events: mpsc::Sender<Event>) {
    let started = Instant::now();
    let total_deadline = tokio::time::Instant::now() + job.total;
    let first_deadline = tokio::time::Instant::now() + job.first_delta;
    let mut log = ReplyLog {
        conversation_id: job.conversation_id,
        message_id: job.message_id,
        persona: job.persona,
        backend: job.provider.backend(),
        model: job.cfg.model.clone(),
        reserved_micros: job.reserved,
        screen_out: "skipped",
        ..ReplyLog::default()
    };
    // 1. The new message, before anything leaves for the provider (AC-010-35). Its time counts toward the
    // first-delta limit.
    let new_message = job.req.turns.last().map(|t| t.text.clone()).unwrap_or_default();
    let (label, ms, screened) = screen_text(&job, "input", &new_message, Some(first_deadline.min(total_deadline))).await;
    (log.screen_in, log.screen_in_ms) = (label, Some(ms));
    if !matches!(screened, Ok(ScreenResult::Pass)) {
        // Flagged: the canned refusal. A screen error: fail closed. Either way the provider is never called.
        let flagged = screened.is_ok();
        let (status, refusal, body) = if flagged { ("refused", Some(Refusal::Screened), Refusal::Screened.body()) } else { ("failed", None, "") };
        if flagged {
            let _ = events.send(event("delta", json!({ "text": body }))).await;
        } else {
            log.cause = Some("screen_error");
        }
        log.settled_micros = finish_reply(&job, status, refusal, body, Settle::NoCall).await;
        (log.status, log.refusal, log.total_ms) = (status, refusal.map(Refusal::code), started.elapsed().as_millis() as u64);
        log_reply(&log);
        let _ = events.send(event("end", json!({ "status": status, "refusal": refusal.map(Refusal::code), "body": body, "articles": [] }))).await;
        return;
    }
    // 2. The articles, once, after the screen passed and before the call (AC-010-53). Their time counts toward the
    // first-delta limit: past it, no call is made.
    let Ok((articles, references)) = tokio::time::timeout_at(first_deadline.min(total_deadline), kb_references(&job.pool, &job.user_body)).await
    else {
        log.cause = Some("deadline");
        log.settled_micros = finish_reply(&job, "failed", None, "", Settle::NoCall).await;
        (log.status, log.total_ms) = ("failed", started.elapsed().as_millis() as u64);
        log_reply(&log);
        let _ = events.send(event("end", json!({ "status": "failed", "refusal": null, "body": "", "articles": [] }))).await;
        return;
    };
    log.kb_references = references.len();
    // 3. The call.
    let mut stream = job.provider.stream(prompt::with_references(job.req.clone(), &references));
    let mut body = String::new();
    let mut usage = None;
    let mut status = loop {
        let deadline = if log.first_delta_ms.is_none() { first_deadline.min(total_deadline) } else { total_deadline };
        let item = match tokio::time::timeout_at(deadline, stream.next()).await {
            Err(_) => {
                log.cause = Some("deadline");
                break "failed";
            }
            Ok(None) => {
                log.cause = Some("no_usage");
                break "failed";
            }
            Ok(Some(Err(e))) => {
                log.cause = Some(match e {
                    LlmError::Unavailable => "unavailable",
                    LlmError::RateLimited => "rate_limited",
                    LlmError::Timeout => "timeout",
                });
                break "failed";
            }
            Ok(Some(Ok(item))) => item,
        };
        match item {
            Chunk::Delta(text) => {
                log.first_delta_ms.get_or_insert_with(|| started.elapsed().as_millis() as u64);
                body.push_str(&text);
                if events.send(event("delta", json!({ "text": text }))).await.is_err() {
                    break "stopped";
                }
            }
            // `Length` is still `complete`: the reply is cut at `maxOutputTokens` (AC-010-11).
            Chunk::Usage { tokens_in, tokens_out, finish: _ } => {
                usage = Some((tokens_in, tokens_out, job.cfg.cost_micros(u64::from(tokens_in), u64::from(tokens_out))));
                break "complete";
            }
        }
    };
    drop(stream);
    truncate(&mut body);
    let usage = if status == "complete" { usage } else { None };
    (log.tokens_in, log.tokens_out) = (usage.map(|u| u.0), usage.map(|u| u.1));
    log.vendor_cost_micros = CALL.try_with(|c| c.vendor_cost_micros.get()).ok().flatten();
    // 4. The reply, before it's stored, whatever its status (AC-010-36).
    let mut refusal = None;
    if !body.is_empty() {
        let (label, ms, screened) = screen_text(&job, "output", &body, None).await;
        (log.screen_out, log.screen_out_ms) = (label, Some(ms));
        match screened {
            Ok(ScreenResult::Pass) => {}
            Ok(ScreenResult::Flagged(_)) => {
                (status, refusal) = ("refused", Some(Refusal::Withheld));
                body = Refusal::Withheld.body().to_owned();
            }
            Err(_) => {
                status = "failed";
                log.cause = Some("screen_error");
                body.clear();
            }
        }
    }
    log.settled_micros = finish_reply(&job, status, refusal, &body, Settle::Call(usage)).await;
    // The lookup ran before the call, outside every lock; only a complete reply carries it (AC-010-49).
    let articles = if gets_articles(status, refusal.map(Refusal::code)) { articles } else { Vec::new() };
    log.kb_articles = articles.len();
    (log.status, log.refusal, log.total_ms) = (status, refusal.map(Refusal::code), started.elapsed().as_millis() as u64);
    log_reply(&log);
    let _ = events.send(event("end", json!({ "status": status, "refusal": refusal.map(Refusal::code), "body": body, "articles": articles }))).await;
}

async fn finish_reply(job: &Job, status: &str, refusal: Option<Refusal>, body: &str, settle: Settle) -> Option<i64> {
    let result: Result<Option<i64>, sqlx::Error> = async {
        let mut tx = job.pool.begin().await?;
        // `Settle::Call` means the input screen passed and the provider was called (AC-010-37).
        sqlx::query(
            "UPDATE chat_message SET status = $2, body = $3, refusal = $4, screen_in_passed = $5, completed_at = now() \
             WHERE id = $1 AND status = 'streaming'",
        )
        .bind(job.message_id)
        .bind(status)
        .bind(body)
        .bind(refusal.map(Refusal::code))
        .bind(matches!(settle, Settle::Call(_)))
        .execute(&mut *tx)
        .await?;
        sqlx::query("UPDATE chat_conversation SET last_message_at = now() WHERE id = $1").bind(job.conversation_id).execute(&mut *tx).await?;
        let settled = match settle {
            Settle::Call(usage) => ledger::settle(&mut tx, job.usage_id, usage).await?,
            Settle::NoCall => ledger::settle_none(&mut tx, job.usage_id).await?,
        };
        tx.commit().await?;
        Ok(settled)
    }
    .await;
    result.unwrap_or_else(|e| {
        tracing::error!(error = %e, message_id = job.message_id, "couldn't store the chat reply");
        None
    })
}

async fn delete_chat(State(s): State<ChatState>, headers: HeaderMap) -> Response {
    if !s.auth.is_same_origin(&headers) {
        return not_same_origin();
    }
    let (user, pool) = match signed_in(&s, &headers).await {
        Ok(v) => v,
        Err(res) => return res,
    };
    let result: Result<Option<Response>, sqlx::Error> = async {
        let mut tx = pool.begin().await?;
        lock_account(&mut tx, &user.subject).await?;
        let live_stream: bool = sqlx::query_scalar(&format!(
            "SELECT EXISTS (SELECT 1 FROM chat_message WHERE owner_sub = $1 AND status = 'streaming' \
             AND created_at > now() - make_interval(secs => {STALE_SECS}))"
        ))
        .bind(&user.subject)
        .fetch_one(&mut *tx)
        .await?;
        if live_stream {
            return Ok(Some(error(StatusCode::CONFLICT, WAIT_FOR_REPLY)));
        }
        ledger::settle_reserved_for_messages(&mut tx, "owner_sub = $1", &user.subject).await?;
        // Keep the send times still inside the rate window (AC-010-9), without their text.
        sqlx::query(
            "INSERT INTO chat_cleared_send (owner_sub, created_at) SELECT owner_sub, created_at FROM chat_message \
             WHERE owner_sub = $1 AND role = 'user' AND created_at > now() - interval '60 seconds'",
        )
        .bind(&user.subject)
        .execute(&mut *tx)
        .await?;
        sqlx::query("DELETE FROM chat_conversation WHERE owner_sub = $1").bind(&user.subject).execute(&mut *tx).await?;
        tx.commit().await?;
        Ok(None)
    }
    .await;
    match result {
        Ok(Some(res)) => res,
        Ok(None) => private(StatusCode::NO_CONTENT.into_response()),
        Err(e) => failed(e),
    }
}

/// Retention (AC-010-15): settles open reservations for expired chats and any older than 2 minutes, deletes
/// conversations 30 days after their last message, and ledger rows after 400 days. Returns both counts.
pub async fn prune_expired(pool: &PgPool) -> Result<(u64, u64), sqlx::Error> {
    let mut tx = pool.begin().await?;
    sqlx::query(&format!(
        "UPDATE llm_usage SET status = 'settled', settled_at = now(), cost_micros = reserved_micros, usage_source = 'reserved' \
         WHERE status = 'reserved' AND (created_at <= now() - make_interval(secs => {STALE_SECS}) OR message_id IN ( \
           SELECT m.id FROM chat_message m JOIN chat_conversation c ON c.id = m.conversation_id \
           WHERE c.last_message_at <= now() - make_interval(days => {RETENTION_DAYS})))"
    ))
    .execute(&mut *tx)
    .await?;
    let chats = sqlx::query(&format!("DELETE FROM chat_conversation WHERE last_message_at <= now() - make_interval(days => {RETENTION_DAYS})"))
        .execute(&mut *tx)
        .await?
        .rows_affected();
    let usage = sqlx::query(&format!("DELETE FROM llm_usage WHERE created_at <= now() - make_interval(days => {USAGE_RETENTION_DAYS})"))
        .execute(&mut *tx)
        .await?
        .rows_affected();
    sqlx::query("DELETE FROM chat_cleared_send WHERE created_at <= now() - interval '60 seconds'").execute(&mut *tx).await?;
    // The seed generator's runs go with the ledger rows they point to (AC-006-67).
    sqlx::query(&format!("DELETE FROM seed_run WHERE started_at <= now() - make_interval(days => {USAGE_RETENTION_DAYS})")).execute(&mut *tx).await?;
    tx.commit().await?;
    Ok((chats, usage))
}

/// Runs the prune once now and then every hour (AC-010-15).
pub fn spawn_pruner(pool: PgPool) {
    tokio::spawn(async move {
        let mut every = tokio::time::interval(Duration::from_secs(3600));
        loop {
            every.tick().await;
            match prune_expired(&pool).await {
                Ok((chats, usage)) => tracing::info!(chats, usage, "chat retention prune"),
                Err(e) => tracing::error!(error = %e, "chat retention prune failed"),
            }
        }
    });
}
