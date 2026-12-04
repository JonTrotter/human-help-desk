//! The real chat backend (CHG-029, AC-010-25 to AC-010-33): `openai/gpt-oss-120b` streamed through OpenRouter's
//! Chat Completions API, routed only to the allowed zero-data-retention hosts at or under the ledger's prices.
//!
//! The request, the SSE line splitter, the event mapping and the delta clean-up are pure functions
//! (`request_body`, `SseLines`, `map_event`, `clean_delta`), so they're tested without HTTP. Every test of the
//! HTTP path runs against a loopback mock (AC-010-39).

use std::{
    collections::VecDeque,
    fmt,
    time::{Duration, Instant},
};

use futures_util::stream;
use reqwest::{header, redirect, Client, Response};
use serde_json::{json, Value};

use super::{ChatConfig, ChatRequest, ChatStream, Chunk, Finish, LlmError, LlmProvider, Role};
use crate::api_key::ApiKey;

/// The backend name stored with every agent message and ledger row.
pub const BACKEND: &str = "openrouter";
/// Compiled in, `https`, with no environment override (AC-010-30).
pub const BASE_URL: &str = "https://openrouter.ai/api/v1";
pub const CONNECT_TIMEOUT: Duration = Duration::from_secs(2);
/// Matches AC-010-11's total limit.
pub const TOTAL_TIMEOUT: Duration = Duration::from_secs(60);
pub const MAX_LINE_BYTES: usize = 64 * 1024;
pub const MAX_BODY_BYTES: usize = 256 * 1024;
pub const MAX_ERROR_BODY_BYTES: usize = 16 * 1024;

/// What the request needs from `config/llm.json`'s `openrouter` entry (AC-010-26).
#[derive(Clone, Debug, PartialEq)]
pub struct OpenRouterSettings {
    pub input_usd_per_mtok: f64,
    pub output_usd_per_mtok: f64,
    pub reasoning_effort: String,
    pub reasoning_allowance_tokens: u32,
    pub hosts: Vec<String>,
}

impl OpenRouterSettings {
    /// The ledger's prices are also the request's `max_price` (AC-010-26, AC-010-27).
    pub fn from_config(c: &ChatConfig) -> Self {
        Self {
            input_usd_per_mtok: c.input_pico_per_token as f64 / 1_000_000.0,
            output_usd_per_mtok: c.output_pico_per_token as f64 / 1_000_000.0,
            reasoning_effort: c.reasoning_effort.clone().unwrap_or_else(|| "minimal".into()),
            reasoning_allowance_tokens: c.reasoning_allowance_tokens,
            hosts: c.hosts.clone(),
        }
    }
}

/// The exact request body (AC-010-27). Consecutive user turns are merged so roles alternate after the system
/// message. Nothing else is ever sent: no user id, metadata, tools, plugins, fallback models or stop sequences.
pub fn request_body(req: &ChatRequest, s: &OpenRouterSettings) -> Value {
    let mut messages = vec![json!({ "role": "system", "content": req.system })];
    let mut last_user: Option<String> = None;
    for t in &req.turns {
        match t.role {
            Role::User => {
                last_user = Some(match last_user.take() {
                    Some(prev) => format!("{prev}\n\n{}", t.text),
                    None => t.text.clone(),
                })
            }
            Role::Agent => {
                if let Some(u) = last_user.take() {
                    messages.push(json!({ "role": "user", "content": u }));
                }
                messages.push(json!({ "role": "assistant", "content": t.text }));
            }
        }
    }
    if let Some(u) = last_user {
        messages.push(json!({ "role": "user", "content": u }));
    }
    json!({
        "model": req.model,
        "messages": messages,
        "stream": true,
        "max_tokens": req.max_tokens + s.reasoning_allowance_tokens,
        "reasoning": { "effort": s.reasoning_effort, "exclude": true },
        "provider": {
            "only": s.hosts,
            "allow_fallbacks": true,
            "require_parameters": true,
            "data_collection": "deny",
            "zdr": true,
            "max_price": { "prompt": s.input_usd_per_mtok, "completion": s.output_usd_per_mtok }
        }
    })
}

/// Drops Cc characters except `\n`, and the bidirectional controls, so model output can't hide or reorder text
/// in the panel (AC-010-29).
pub fn clean_delta(s: &str) -> String {
    s.chars()
        .filter(|&c| {
            let control = c.is_control() && c != '\n';
            let bidi = matches!(c, '\u{061C}' | '\u{200E}' | '\u{200F}' | '\u{202A}'..='\u{202E}' | '\u{2066}'..='\u{2069}');
            !(control || bidi)
        })
        .collect()
}

/// Splits a streamed body into lines, enforcing the line and body limits (AC-010-30).
#[derive(Debug, Default)]
pub struct SseLines {
    pending: Vec<u8>,
    total: usize,
}

impl SseLines {
    /// Adds bytes and returns every complete line (without its `\n` or `\r\n`). `Err(cause)` past a limit or on
    /// a line that isn't UTF-8.
    pub fn push(&mut self, bytes: &[u8]) -> Result<Vec<String>, &'static str> {
        self.total += bytes.len();
        if self.total > MAX_BODY_BYTES {
            return Err("bad_response");
        }
        let mut lines = vec![];
        for &b in bytes {
            if b == b'\n' {
                let mut line = std::mem::take(&mut self.pending);
                if line.last() == Some(&b'\r') {
                    line.pop();
                }
                lines.push(String::from_utf8(line).map_err(|_| "bad_response")?);
            } else {
                self.pending.push(b);
                if self.pending.len() > MAX_LINE_BYTES {
                    return Err("bad_response");
                }
            }
        }
        Ok(lines)
    }

    /// The last line, if the body ended without a newline.
    pub fn finish(&mut self) -> Result<Option<String>, &'static str> {
        if self.pending.is_empty() {
            return Ok(None);
        }
        String::from_utf8(std::mem::take(&mut self.pending)).map(Some).map_err(|_| "bad_response")
    }
}

/// The `usage` chunk, as the adapter keeps it.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Usage {
    pub tokens_in: u32,
    pub tokens_out: u32,
    pub reasoning_tokens: Option<u32>,
    /// OpenRouter's own charge in micro-dollars, rounded up (AC-010-28, AC-010-33).
    pub vendor_cost_micros: Option<i64>,
    pub finish: Finish,
}

/// One step out of a line.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Step {
    Delta(String),
    /// Ends the stream.
    Usage(Usage),
}

/// What the mapper remembers between lines.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct MapState {
    pub finish: Option<Finish>,
    pub saw_content: bool,
}

fn clamp(v: Option<&Value>) -> Option<u32> {
    v.and_then(Value::as_u64).map(|n| n.min(u64::from(u32::MAX)) as u32)
}

/// Maps one SSE line to its steps (AC-010-28). `Err(cause)` ends the stream as `Unavailable`.
pub fn map_event(state: &mut MapState, line: &str) -> Result<Vec<Step>, &'static str> {
    let Some(data) = line.strip_prefix("data:") else {
        // Blank separators, `:` comments and other SSE fields (event, id, retry) carry nothing for us.
        return Ok(vec![]);
    };
    let data = data.strip_prefix(' ').unwrap_or(data);
    if data.trim() == "[DONE]" {
        return Err("no_usage");
    }
    let v: Value = serde_json::from_str(data).map_err(|_| "bad_response")?;
    if v.get("error").is_some_and(|e| !e.is_null()) {
        return Err("upstream");
    }
    let mut steps = vec![];
    let choice = v.pointer("/choices/0");
    if let Some(text) = choice.and_then(|c| c.pointer("/delta/content")).and_then(Value::as_str) {
        let text = clean_delta(text);
        if !text.is_empty() {
            state.saw_content = true;
            steps.push(Step::Delta(text));
        }
    }
    match choice.and_then(|c| c.get("finish_reason")).and_then(Value::as_str) {
        None => {}
        Some("length") => state.finish = Some(Finish::Length),
        Some("content_filter") => return Err("content_filter"),
        Some("error") => return Err("upstream"),
        Some(_) => state.finish = Some(Finish::Stop),
    }
    if let Some(u) = v.get("usage").filter(|u| u.is_object()) {
        if !state.saw_content {
            return Err("empty_reply");
        }
        let cost = u.get("cost").and_then(Value::as_f64).filter(|c| c.is_finite() && *c >= 0.0).map(|c| (c * 1_000_000.0).ceil() as i64);
        steps.push(Step::Usage(Usage {
            tokens_in: clamp(u.get("prompt_tokens")).unwrap_or(0),
            tokens_out: clamp(u.get("completion_tokens")).unwrap_or(0),
            reasoning_tokens: clamp(u.pointer("/completion_tokens_details/reasoning_tokens")),
            vendor_cost_micros: cost,
            finish: state.finish.unwrap_or(Finish::Stop),
        }));
    }
    Ok(steps)
}

/// Maps a status before the first chunk to its error and cause (AC-010-31). `None`: `200`.
pub fn failure_for_status(status: u16) -> Option<(LlmError, &'static str)> {
    Some(match status {
        200 => return None,
        401 => (LlmError::Unavailable, "auth"),
        402 => (LlmError::Unavailable, "out_of_credits"),
        403 => (LlmError::Unavailable, "forbidden"),
        408 => (LlmError::Timeout, "timeout"),
        429 => (LlmError::RateLimited, "rate_limited"),
        503 => (LlmError::Unavailable, "no_host"),
        500..=599 => (LlmError::Unavailable, "upstream"),
        300..=399 => (LlmError::Unavailable, "redirect"),
        400..=499 => (LlmError::Unavailable, "rejected_request"),
        _ => (LlmError::Unavailable, "bad_response"),
    })
}

fn transport(e: &reqwest::Error) -> (LlmError, &'static str) {
    if e.is_timeout() {
        (LlmError::Timeout, "timeout")
    } else if e.is_redirect() {
        (LlmError::Unavailable, "redirect")
    } else if e.is_body() || e.is_decode() {
        (LlmError::Unavailable, "bad_response")
    } else {
        (LlmError::Unavailable, "connect")
    }
}

/// The `openrouter` backend (AC-010-25).
pub struct OpenRouterProvider {
    client: Client,
    base: String,
    key: ApiKey,
    settings: OpenRouterSettings,
}

impl fmt::Debug for OpenRouterProvider {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("OpenRouterProvider").field("base", &self.base).field("settings", &self.settings).finish_non_exhaustive()
    }
}

fn build_client(https_only: bool) -> Result<Client, String> {
    Client::builder()
        .use_rustls_tls()
        .https_only(https_only)
        .redirect(redirect::Policy::none())
        .connect_timeout(CONNECT_TIMEOUT)
        .timeout(TOTAL_TIMEOUT)
        .user_agent(concat!("hhd-api/", env!("CARGO_PKG_VERSION")))
        .build()
        .map_err(|e| format!("couldn't build the chat HTTP client: {e}"))
}

impl OpenRouterProvider {
    pub fn new(key: ApiKey, settings: OpenRouterSettings) -> Result<Self, String> {
        Ok(Self { client: build_client(true)?, base: BASE_URL.into(), key, settings })
    }

    /// For tests: another base URL, `https` or `http` on loopback only (AC-010-30).
    #[cfg_attr(not(test), allow(dead_code))] // used by tests
    pub fn with_endpoint(base: &str, key: ApiKey, settings: OpenRouterSettings) -> Result<Self, String> {
        if !crate::moderation::jev::allowed_test_base(base) {
            return Err(format!("{base} isn't https or loopback http"));
        }
        Ok(Self { client: build_client(base.starts_with("https://"))?, base: base.trim_end_matches('/').into(), key, settings })
    }

    #[cfg_attr(not(test), allow(dead_code))] // used by tests
    pub fn base_url(&self) -> &str {
        &self.base
    }

}

/// Sends the request and checks the status and content type before the first chunk (AC-010-31).
async fn open(target: &Target, body: String) -> Result<Response, (Option<u16>, LlmError, &'static str)> {
        let auth = target.key.bearer().ok_or((None, LlmError::Unavailable, "auth"))?;
        let res = target
            .client
            .post(format!("{}/chat/completions", target.base))
            .header(header::AUTHORIZATION, auth)
            .header(header::CONTENT_TYPE, "application/json")
            .header(header::ACCEPT, "text/event-stream")
            .body(body)
            .send()
            .await
            .map_err(|e| {
                let (err, cause) = transport(&e);
                (None, err, cause)
            })?;
        let status = res.status().as_u16();
        if let Some((err, cause)) = failure_for_status(status) {
            // Read only to drain the error; it can quote the input, so it's never logged (AC-010-30, AC-010-33).
            let _ = read_error_body(res).await;
            return Err((Some(status), err, cause));
        }
        let sse = res
            .headers()
            .get(header::CONTENT_TYPE)
            .and_then(|v| v.to_str().ok())
            .is_some_and(|v| v.trim().to_ascii_lowercase().starts_with("text/event-stream"));
        if !sse {
            return Err((Some(status), LlmError::Unavailable, "bad_response"));
        }
        Ok(res)
}

async fn read_error_body(mut res: Response) -> Vec<u8> {
    let mut out = vec![];
    while let Ok(Some(chunk)) = res.chunk().await {
        out.extend_from_slice(&chunk);
        if out.len() >= MAX_ERROR_BODY_BYTES {
            out.truncate(MAX_ERROR_BODY_BYTES);
            break;
        }
    }
    out
}

/// The one `llm vendor call` line per call (AC-010-33). Logged when the stream ends, or when it's dropped.
struct VendorLine {
    message_id: i64,
    model: String,
    status: Option<u16>,
    cause: Option<&'static str>,
    usage: Option<Usage>,
    started: Instant,
    first_byte_ms: Option<u64>,
    logged: bool,
}

impl VendorLine {
    fn log(&mut self) {
        if std::mem::replace(&mut self.logged, true) {
            return;
        }
        let u = self.usage;
        let (message_id, model, status, cause) = (self.message_id, self.model.as_str(), self.status, self.cause);
        let (tokens_in, tokens_out) = (u.map(|u| u.tokens_in), u.map(|u| u.tokens_out));
        let reasoning_tokens = u.and_then(|u| u.reasoning_tokens);
        let vendor_cost_micros = u.and_then(|u| u.vendor_cost_micros);
        let (first_byte_ms, total_ms) = (self.first_byte_ms, self.started.elapsed().as_millis() as u64);
        macro_rules! line {
            ($level:ident) => {
                tracing::$level!(
                    message_id, model, status, cause, tokens_in, tokens_out, reasoning_tokens, vendor_cost_micros, first_byte_ms, total_ms,
                    "llm vendor call"
                )
            };
        }
        match cause {
            None => line!(info),
            Some("auth" | "out_of_credits") => line!(error),
            Some(_) => line!(warn),
        }
    }
}

impl Drop for VendorLine {
    fn drop(&mut self) {
        if !self.logged {
            self.cause.get_or_insert("cancelled");
            self.log();
        }
    }
}

enum Phase {
    Start(String),
    Reading(Response),
    Done,
}

struct State {
    target: Target,
    phase: Phase,
    lines: SseLines,
    map: MapState,
    queue: VecDeque<Result<Chunk, LlmError>>,
    line: VendorLine,
}

/// What the stream needs from the provider, owned so the stream is `'static`.
struct Target {
    client: Client,
    base: String,
    key: ApiKey,
}

impl State {
    fn fail(&mut self, err: LlmError, cause: &'static str) {
        self.line.cause = Some(cause);
        self.line.log();
        self.queue.push_back(Err(err));
        self.phase = Phase::Done;
    }

    /// Maps lines into the queue. Stops at the first error or the usage chunk.
    fn take_lines(&mut self, lines: Vec<String>) {
        for l in lines {
            match map_event(&mut self.map, &l) {
                Err(cause) => return self.fail(LlmError::Unavailable, cause),
                Ok(steps) => {
                    for s in steps {
                        match s {
                            Step::Delta(d) => self.queue.push_back(Ok(Chunk::Delta(d))),
                            Step::Usage(u) => {
                                self.line.usage = Some(u);
                                self.line.log();
                                if let Some(c) = u.vendor_cost_micros {
                                    super::report_vendor_cost(c);
                                }
                                self.queue.push_back(Ok(Chunk::Usage { tokens_in: u.tokens_in, tokens_out: u.tokens_out, finish: u.finish }));
                                self.phase = Phase::Done;
                                return;
                            }
                        }
                    }
                }
            }
        }
    }

    async fn next(mut self) -> Option<(Result<Chunk, LlmError>, Self)> {
        loop {
            if let Some(item) = self.queue.pop_front() {
                return Some((item, self));
            }
            match std::mem::replace(&mut self.phase, Phase::Done) {
                Phase::Done => return None,
                Phase::Start(body) => {
                    match open(&self.target, body).await {
                        Ok(res) => {
                            self.line.status = Some(res.status().as_u16());
                            self.phase = Phase::Reading(res);
                        }
                        Err((status, err, cause)) => {
                            self.line.status = status;
                            self.fail(err, cause);
                        }
                    }
                }
                Phase::Reading(mut res) => match res.chunk().await {
                    Ok(Some(bytes)) => {
                        self.line.first_byte_ms.get_or_insert_with(|| self.line.started.elapsed().as_millis() as u64);
                        self.phase = Phase::Reading(res);
                        match self.lines.push(&bytes) {
                            Ok(lines) => self.take_lines(lines),
                            Err(cause) => self.fail(LlmError::Unavailable, cause),
                        }
                    }
                    Ok(None) => {
                        self.phase = Phase::Reading(res);
                        match self.lines.finish() {
                            Ok(last) => self.take_lines(last.into_iter().collect()),
                            Err(cause) => self.fail(LlmError::Unavailable, cause),
                        }
                        if matches!(self.phase, Phase::Reading(_)) {
                            self.fail(LlmError::Unavailable, "no_usage");
                        }
                    }
                    Err(e) => {
                        let (err, cause) = transport(&e);
                        self.fail(err, cause);
                    }
                },
            }
        }
    }
}

impl LlmProvider for OpenRouterProvider {
    fn stream(&self, req: ChatRequest) -> ChatStream {
        let body = request_body(&req, &self.settings).to_string();
        let state = State {
            target: Target { client: self.client.clone(), base: self.base.clone(), key: self.key.clone() },
            phase: Phase::Start(body),
            lines: SseLines::default(),
            map: MapState::default(),
            queue: VecDeque::new(),
            line: VendorLine {
                message_id: super::call_message_id(),
                model: req.model,
                status: None,
                cause: None,
                usage: None,
                started: Instant::now(),
                first_byte_ms: None,
                logged: false,
            },
        };
        Box::pin(stream::unfold(state, State::next))
    }

    fn backend(&self) -> &'static str {
        BACKEND
    }
}

#[cfg(test)]
mod tests;
