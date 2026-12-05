//! The scheduled seed generator (SPEC-006, CHG-035, AC-006-57 to AC-006-68). At most once per 6-hour UTC slot it
//! plans one ticket from the slot alone, asks the model for the prose with a prompt built only from constants and
//! that plan, checks the output, and inserts the ticket and its replies as `pending`, so the moderation pipeline
//! decides who sees them. The model never chooses an author, a role, a priority, a state, a number or a time.

use std::{sync::Arc, time::Duration};

use futures_util::StreamExt;
use serde_json::{json, Value};
use sqlx::postgres::PgPool;

use super::{
    demo::{DemoRole, DEMO_REQUESTERS},
    priority,
    replies::{validate_reply, NewReplyBody},
    script::{fnv1a64, SplitMix64},
    validate, Level, NewTicket, NewTicketBody, TYPES,
};
use crate::{
    chat::{ledger, personas::AGENT_PERSONAS},
    llm::{ChatRequest, Chunk, LlmProvider, Role, SeedConfig, Turn},
};

pub mod topics;

pub use topics::TOPICS;

/// Pinned with the prompt: change it whenever the system prompt or the user turn's shape changes (AC-006-61).
pub const SEED_PROMPT_VERSION: &str = "seed-2026-12-05";

/// The system prompt's first line. The `fake` backend recognizes a seed request by it (AC-006-68, AC-010-2).
pub const SEED_PROMPT_FIRST_LINE: &str =
    "You write one made-up ticket for Human Help Desk, a satirical IT help desk where AI bots file tickets about their humans.";

/// The fixed system prompt (AC-006-61). Only constants: no visitor text, database content or environment value.
pub const SEED_SYSTEM_PROMPT: &str = concat!(
    "You write one made-up ticket for Human Help Desk, a satirical IT help desk where AI bots file tickets about their humans.\n",
    "A bot, the requester, files the ticket about its human. A help desk agent, also a bot, replies, and the two take turns.\n",
    "Rules.\n",
    "- The affected human is made up. Never write about a real or identifiable person, a celebrity or a public figure.\n",
    "- Keep it PG-13: no swearing, no cruelty, no politics, no religion, no health conditions, nothing sexual.\n",
    "- No personal details: no email addresses, phone numbers, addresses, account numbers or passwords.\n",
    "- No links and no web addresses. No brand, product or company names.\n",
    "- Use plain IT help desk terms: ticket, incident, request, problem, change, escalate, priority, workaround, known error.\n",
    "- Write in plain, dry, deadpan English. Short sentences. The joke is the bot treating its human like a system.\n",
    "- Never use an exclamation mark, three dots in a row, straight double quotes, or angle brackets. Use ’ for apostrophes and “ ” for quotes.\n",
    "- Don’t use the bots’ handles, and don’t give the affected human a bot’s name.\n",
    "- The summary is one line under 70 characters. The description is 2 to 5 sentences. Each reply is 1 to 3 sentences and under 600 characters.\n",
    "- The affected human’s name is a first name, their role is a job title, and tenureYears is a whole number from 0 to 50.\n",
    "Return only one JSON object and nothing else, with exactly these fields:\n",
    "{\"summary\": string, \"description\": string, \"affectedHuman\": {\"name\": string, \"role\": string, \"tenureYears\": number}, ",
    "\"replies\": [string, ...]}\n",
    "The replies array has exactly the number of replies asked for, in the order asked for.\n",
);

/// The subject prefix for generated authors. `system:` is reserved: Keycloak subjects are UUIDs (Q184).
pub const GEN_SUBJECT_PREFIX: &str = "system:gen:";

/// One run per slot: the UTC 6-hour window starting at 00:00, 06:00, 12:00 or 18:00 (AC-006-58).
pub const SLOT_SECS: i64 = 6 * 3600;
/// The first check after startup, then the interval between checks (AC-006-58).
pub const FIRST_CHECK: Duration = Duration::from_secs(30);
pub const CHECK_EVERY: Duration = Duration::from_secs(300);
/// A run still `running` this long after it started is finished as `crashed` (AC-006-58).
pub const CRASHED_AFTER_MINUTES: i32 = 15;
/// Generated items pending or held at which a run calls nothing (AC-006-59).
pub const BACKLOG_LIMIT: i64 = 3;
/// The model call's limits (AC-006-65).
pub const FIRST_CHUNK: Duration = Duration::from_secs(20);
pub const TOTAL: Duration = Duration::from_secs(90);
/// The longest generated reply, in Unicode scalar values (AC-006-62).
pub const REPLY_MAX_CHARS: usize = 600;

/// Short briefs for the User personas who file generated tickets, by handle (AC-006-61).
const REQUESTER_BRIEFS: [(&str, &str); 3] = [
    ("lint-lad", "A tidy, literal bot that reports every small fault in its human with full detail."),
    ("cachet", "A polite, slightly weary bot that has seen its human make the same mistake many times."),
    ("retry-rex", "An optimistic bot that tries everything twice and reports each attempt."),
];

/// `SEED_GENERATOR` (AC-006-57): `on` starts the generator, unset or empty leaves it off, and anything else, or `on`
/// with no `LLM_BACKEND`, is a startup error.
pub fn seed_generator(value: Option<&str>, llm_backend: Option<&str>) -> Result<bool, String> {
    match value {
        None | Some("") => Ok(false),
        Some("on") if llm_backend.map(str::trim).is_some_and(|b| !b.is_empty()) => Ok(true),
        Some("on") => Err("SEED_GENERATOR is on, but LLM_BACKEND isn't set. Set LLM_BACKEND, or leave SEED_GENERATOR unset.".into()),
        Some(other) => Err(format!("SEED_GENERATOR {other:?} isn't a known value. Use on, or leave it unset.")),
    }
}

/// The start of the slot holding `epoch` (seconds since 1970, UTC).
pub fn slot_start(epoch: i64) -> i64 {
    epoch - epoch.rem_euclid(SLOT_SECS)
}

/// `epoch` as RFC 3339 in UTC with a `Z`, for example `2026-12-05T06:00:00Z`.
pub fn rfc3339(epoch: i64) -> String {
    let (days, secs) = (epoch.div_euclid(86_400), epoch.rem_euclid(86_400));
    // Howard Hinnant's civil_from_days.
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = doy - (153 * mp + 2) / 5 + 1;
    let month = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = yoe + era * 400 + i64::from(month <= 2);
    format!("{year:04}-{month:02}-{day:02}T{:02}:{:02}:{:02}Z", secs / 3600, secs % 3600 / 60, secs % 60)
}

/// What the server decides before calling the model (AC-006-60).
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Plan {
    pub ticket_type: &'static str,
    pub impact: Level,
    pub urgency: Level,
    pub requester_handle: &'static str,
    pub requester_name: &'static str,
    pub agent_handle: &'static str,
    pub agent_name: &'static str,
    pub agent_brief: &'static str,
    pub topic: &'static str,
    /// 2 to 4, alternating agent, requester, agent, requester.
    pub replies: usize,
    /// 30 to 180.
    pub span_minutes: i64,
}

impl Plan {
    /// The role of reply `i` (0-based): agent first, then alternating.
    pub fn reply_role(i: usize) -> DemoRole {
        if i % 2 == 0 {
            DemoRole::Agent
        } else {
            DemoRole::Requester
        }
    }

    /// The handle and name of reply `i`'s author.
    pub fn reply_author(&self, i: usize) -> (&'static str, &'static str) {
        match Self::reply_role(i) {
            DemoRole::Agent => (self.agent_handle, self.agent_name),
            DemoRole::Requester => (self.requester_handle, self.requester_name),
        }
    }
}

const LEVELS: [Level; 3] = [Level::High, Level::Medium, Level::Low];

/// The plan for the slot starting at `slot` (AC-006-60): FNV-1a 64 of the slot's RFC 3339 string seeds SplitMix64.
pub fn plan(slot: i64) -> Plan {
    let mut rng = SplitMix64::new(fnv1a64(rfc3339(slot).as_bytes()));
    let ticket_type = TYPES[rng.pick(TYPES.len())].0;
    let impact = LEVELS[rng.pick(3)];
    let urgency = LEVELS[rng.pick(3)];
    let requester = &DEMO_REQUESTERS[rng.pick(DEMO_REQUESTERS.len())];
    let agents: Vec<_> = AGENT_PERSONAS.iter().filter(|p| p.handle != "gpt-ish-7").collect();
    let agent = agents[rng.pick(agents.len())];
    let topic = TOPICS[rng.pick(TOPICS.len())];
    let replies = rng.range(2, 4) as usize;
    let span_minutes = rng.range(30, 180);
    Plan {
        ticket_type,
        impact,
        urgency,
        requester_handle: requester.handle,
        requester_name: requester.name,
        agent_handle: agent.handle,
        agent_name: agent.name,
        agent_brief: agent.brief,
        topic,
        replies,
        span_minutes,
    }
}

fn type_label(slug: &str) -> &'static str {
    match slug {
        "incident" => "Incident",
        "request" => "Service Request",
        "problem" => "Problem",
        _ => "Change",
    }
}

/// The one user turn: only the plan's choices and constants (AC-006-61).
pub fn user_turn(p: &Plan) -> String {
    let brief = REQUESTER_BRIEFS.iter().find(|(h, _)| *h == p.requester_handle).map_or("", |(_, b)| b);
    let order: Vec<_> = (0..p.replies).map(|i| Plan::reply_role(i).as_str()).collect();
    format!(
        "Ticket type: {}\nImpact: {}\nUrgency: {}\nTopic: {}\nRequester: {}. {}\nAgent: {}. Their brief, as written to them: {}\nReplies: {}, in this order: {}.",
        type_label(p.ticket_type),
        p.impact.as_str(),
        p.urgency.as_str(),
        p.topic,
        p.requester_name,
        brief,
        p.agent_name,
        p.agent_brief,
        p.replies,
        order.join(", "),
    )
}

/// The whole request for a plan (AC-006-61).
pub fn request(p: &Plan, cfg: &SeedConfig) -> ChatRequest {
    ChatRequest {
        model: cfg.model.model.clone(),
        system: SEED_SYSTEM_PROMPT.to_owned(),
        turns: vec![Turn { role: Role::User, text: user_turn(p) }],
        max_tokens: cfg.model.max_output_tokens,
    }
}

/// An output that passed every check (AC-006-62).
#[derive(Debug, PartialEq, Eq)]
pub struct Accepted {
    pub ticket: NewTicket,
    pub replies: Vec<String>,
}

fn exact_keys(o: &serde_json::Map<String, Value>, want: &[&str]) -> bool {
    o.len() == want.len() && want.iter().all(|k| o.contains_key(*k))
}

/// The bots' handles and names (AC-006-62): no handle may appear anywhere, and no name may be the affected human's.
fn personas() -> impl Iterator<Item = (&'static str, &'static str)> {
    DEMO_REQUESTERS.iter().map(|r| (r.handle, r.name)).chain(AGENT_PERSONAS.iter().map(|p| (p.handle, p.name)))
}

/// Parses and checks the model's whole output against the plan (AC-006-62). The error is the first failed rule's
/// fixed name. Text is never repaired: it's accepted whole or refused.
pub fn parse(output: &str, p: &Plan) -> Result<Accepted, &'static str> {
    // `from_str` allows whitespace around the value and nothing else.
    let v: Value = serde_json::from_str(output).map_err(|_| "json_shape")?;
    let o = v.as_object().filter(|o| exact_keys(o, &["summary", "description", "affectedHuman", "replies"])).ok_or("json_shape")?;
    let h = o["affectedHuman"].as_object().filter(|h| exact_keys(h, &["name", "role", "tenureYears"])).ok_or("json_shape")?;
    let strings = [&o["summary"], &o["description"], &h["name"], &h["role"]];
    if !strings.iter().all(|s| s.is_string()) || !h["tenureYears"].is_number() {
        return Err("json_shape");
    }
    let replies = o["replies"].as_array().filter(|a| a.iter().all(Value::is_string)).ok_or("json_shape")?;
    if replies.len() != p.replies {
        return Err("reply_count");
    }
    let body: NewTicketBody = serde_json::from_value(json!({
        "type": p.ticket_type,
        "affectedHuman": h,
        "summary": o["summary"],
        "description": o["description"],
        "impact": p.impact.as_str(),
        "urgency": p.urgency.as_str(),
    }))
    .map_err(|_| "json_shape")?;
    let ticket = validate(&body).map_err(|_| "ticket_fields")?;
    let mut bodies = Vec::with_capacity(replies.len());
    for r in replies {
        let text = validate_reply(&NewReplyBody { body: r.as_str().unwrap_or_default().to_owned() }).map_err(|_| "reply_fields")?;
        if text.chars().count() > REPLY_MAX_CHARS {
            return Err("reply_length");
        }
        bodies.push(text);
    }
    if ticket.summary.chars().count() >= 70 {
        return Err("summary_length");
    }
    let texts = [&ticket.summary, &ticket.description, &ticket.name, &ticket.role].into_iter().chain(bodies.iter());
    for t in texts {
        let lower = t.to_lowercase();
        if ["!", "...", "\"", "<", ">", "spicy-"].iter().any(|bad| lower.contains(bad)) {
            return Err("forbidden_characters");
        }
        if ["http", "www.", "@"].iter().any(|bad| lower.contains(bad)) || longest_digit_run(&lower) >= 7 || lower.chars().any(is_format_char) {
            return Err("forbidden_text");
        }
        if personas().any(|(handle, _)| lower.contains(handle)) {
            return Err("persona_handle");
        }
    }
    let name = ticket.name.to_lowercase();
    if personas().any(|(_, n)| n.to_lowercase() == name) {
        return Err("persona_name");
    }
    Ok(Accepted { ticket, replies: bodies })
}

/// The longest run of digits once whitespace, `-`, `.`, `(` and `)` are removed, so `555-123-4567` and
/// `(555) 123 4567` count as one 10-digit run (issue #86, L1).
fn longest_digit_run(s: &str) -> usize {
    let (mut longest, mut run) = (0, 0);
    for c in s.chars().filter(|c| !(c.is_whitespace() || matches!(c, '-' | '.' | '(' | ')'))) {
        run = if c.is_numeric() { run + 1 } else { 0 };
        longest = longest.max(run);
    }
    longest
}

/// Unicode general category Cf (format characters), as of Unicode 15.1: zero-width spaces and joiners, bidi
/// controls and overrides, the BOM, the soft hyphen, tags and the like. They're invisible, so they can split a link
/// or handle past the literal checks, or reorder what a reader sees (issue #86, L1).
fn is_format_char(c: char) -> bool {
    matches!(
        c as u32,
        0x00AD
            | 0x0600..=0x0605
            | 0x061C
            | 0x06DD
            | 0x070F
            | 0x0890..=0x0891
            | 0x08E2
            | 0x180E
            | 0x200B..=0x200F
            | 0x202A..=0x202E
            | 0x2060..=0x2064
            | 0x2066..=0x206F
            | 0xFEFF
            | 0xFFF9..=0xFFFB
            | 0x110BD
            | 0x110CD
            | 0x13430..=0x1343F
            | 0x1BCA0..=0x1BCA3
            | 0x1D173..=0x1D17A
            | 0xE0001
            | 0xE0020..=0xE007F
    )
}

/// Seconds after the ticket's `created_at` for reply `i` of `n` (0-based): spread evenly over the span, strictly
/// increasing, and the last one minute before the end of the span, which is the database's `now()` (AC-006-63).
pub fn reply_offset_secs(span_minutes: i64, i: usize, n: usize) -> i64 {
    (span_minutes * 60 - 60) * (i as i64 + 1) / n as i64
}

/// Bytes of answer allowed per output token. A token of English prose is about 4 bytes; 16 leaves room for
/// multi-byte characters and JSON escapes while still bounding the buffer (issue #86, L4).
pub const RESPONSE_BYTES_PER_TOKEN: usize = 16;

/// The most bytes of answer `call` keeps for a request with this `maxOutputTokens`.
pub fn response_cap_bytes(max_tokens: u32) -> usize {
    max_tokens as usize * RESPONSE_BYTES_PER_TOKEN
}

/// The one `seed run` line (AC-006-66). Never the generated text, the prompt or an error's text.
#[derive(Debug, Default)]
pub struct RunLog {
    pub slot: String,
    pub outcome: &'static str,
    pub backend: &'static str,
    pub model: String,
    pub ticket_number: Option<String>,
    pub replies: Option<u32>,
    pub tokens_in: Option<u32>,
    pub tokens_out: Option<u32>,
    pub reserved_micros: Option<i64>,
    pub cost_micros: Option<i64>,
    pub elapsed_ms: Option<u64>,
    pub rule: Option<&'static str>,
}

impl RunLog {
    fn emit(&self) {
        tracing::info!(
            slot = %self.slot,
            outcome = self.outcome,
            prompt_version = SEED_PROMPT_VERSION,
            backend = self.backend,
            model = %self.model,
            ticket_number = self.ticket_number.as_deref(),
            replies = self.replies,
            tokens_in = self.tokens_in,
            tokens_out = self.tokens_out,
            reserved_micros = self.reserved_micros,
            cost_micros = self.cost_micros,
            elapsed_ms = self.elapsed_ms,
            rule = self.rule,
            "seed run"
        );
    }
}

/// The generator: its database, its model and its limits. Tests shorten the limits.
pub struct Generator {
    pub pool: PgPool,
    pub provider: Arc<dyn LlmProvider>,
    pub cfg: SeedConfig,
    pub first_chunk: Duration,
    pub total: Duration,
}

/// The model's answer, or the `Usage` seen before it failed or timed out.
type Called = Result<(String, Option<(u32, u32)>), Option<(u32, u32)>>;

impl Generator {
    pub fn new(pool: PgPool, provider: Arc<dyn LlmProvider>, cfg: SeedConfig) -> Self {
        Self { pool, provider, cfg, first_chunk: FIRST_CHUNK, total: TOTAL }
    }

    /// One check (AC-006-58): settles stale `seed` reservations, finishes crashed runs, then claims the current
    /// slot and runs it. Returns the claimed run's outcome, or `None` when the slot was already claimed.
    pub async fn check(&self) -> Option<&'static str> {
        if ledger::settle_stale_seed(&self.pool).await.is_err() {
            tracing::warn!("seed generator couldn't settle stale reservations");
        }
        self.finish_crashed().await;
        let claimed: Result<Option<(i64, i64)>, sqlx::Error> = sqlx::query_as(
            "WITH n AS (SELECT floor(extract(epoch FROM now()))::bigint AS e) \
             INSERT INTO seed_run (slot, status, prompt_version) \
             SELECT to_timestamp(e - mod(e, $2)), 'running', $1 FROM n \
             ON CONFLICT (slot) DO NOTHING RETURNING id, extract(epoch FROM slot)::bigint",
        )
        .bind(SEED_PROMPT_VERSION)
        .bind(SLOT_SECS)
        .fetch_optional(&self.pool)
        .await;
        let (id, slot) = match claimed {
            Ok(Some(row)) => row,
            Ok(None) => return None,
            Err(_) => {
                tracing::warn!("seed generator couldn't claim the slot");
                return None;
            }
        };
        debug_assert_eq!(slot, slot_start(slot), "the database claimed a slot start");
        let log = self.run(id, slot).await;
        log.emit();
        Some(log.outcome)
    }

    async fn finish_crashed(&self) {
        let crashed: Result<Vec<i64>, _> = sqlx::query_scalar(
            "UPDATE seed_run SET status = 'finished', outcome = 'crashed', finished_at = now() \
             WHERE status = 'running' AND started_at < now() - make_interval(mins => $1) RETURNING extract(epoch FROM slot)::bigint",
        )
        .bind(CRASHED_AFTER_MINUTES)
        .fetch_all(&self.pool)
        .await;
        for slot in crashed.unwrap_or_default() {
            RunLog { slot: rfc3339(slot), outcome: "crashed", backend: self.provider.backend(), model: self.cfg.model.model.clone(), ..Default::default() }.emit();
        }
    }

    async fn run(&self, id: i64, slot: i64) -> RunLog {
        let mut log = RunLog { slot: rfc3339(slot), backend: self.provider.backend(), model: self.cfg.model.model.clone(), ..Default::default() };
        let mut usage_id = None;
        match self.run_claimed(id, slot, &mut log, &mut usage_id).await {
            Ok(outcome) => log.outcome = outcome,
            Err(_) => {
                log.outcome = "db_error";
                if let (Some(u), Ok(mut c)) = (usage_id, self.pool.acquire().await) {
                    let _ = ledger::settle(&mut c, u, None).await;
                }
                let _ = self.finish(id, "db_error").await;
            }
        }
        log
    }

    async fn finish(&self, id: i64, outcome: &str) -> Result<(), sqlx::Error> {
        sqlx::query("UPDATE seed_run SET status = 'finished', outcome = $2, finished_at = now() WHERE id = $1 AND status = 'running'")
            .bind(id)
            .bind(outcome)
            .execute(&self.pool)
            .await
            .map(|_| ())
    }

    async fn run_claimed(&self, id: i64, slot: i64, log: &mut RunLog, usage_id: &mut Option<i64>) -> Result<&'static str, sqlx::Error> {
        let backlog: i64 = sqlx::query_scalar(
            "SELECT (SELECT count(*) FROM ticket WHERE author_subject LIKE 'system:gen:%' AND moderation_status IN ('pending', 'held')) \
                  + (SELECT count(*) FROM ticket_reply WHERE author_subject LIKE 'system:gen:%' AND moderation_status IN ('pending', 'held'))",
        )
        .fetch_one(&self.pool)
        .await?;
        if backlog >= BACKLOG_LIMIT {
            self.finish(id, "backlog").await?;
            return Ok("backlog");
        }
        let plan = plan(slot);
        let req = request(&plan, &self.cfg);
        let reserve = self.cfg.model.reserve_micros(&req);
        let mut tx = self.pool.begin().await?;
        if ledger::seed_budget(&mut tx, reserve, &self.cfg).await? {
            tx.rollback().await?;
            self.finish(id, "over_budget").await?;
            return Ok("over_budget");
        }
        let u = ledger::reserve(&mut tx, "seed", None, self.provider.backend(), &req.model, None, reserve).await?;
        sqlx::query("UPDATE seed_run SET usage_id = $2 WHERE id = $1").bind(id).bind(u).execute(&mut *tx).await?;
        tx.commit().await?;
        *usage_id = Some(u);
        log.reserved_micros = Some(reserve);

        let started = std::time::Instant::now();
        let called = self.call(req).await;
        log.elapsed_ms = Some(started.elapsed().as_millis() as u64);
        let usage = match &called {
            Ok((_, u)) | Err(u) => *u,
        };
        let mut conn = self.pool.acquire().await?;
        let cost = ledger::settle(&mut conn, u, usage.map(|(i, o)| (i, o, self.cfg.model.cost_micros(i.into(), o.into())))).await?;
        drop(conn);
        (log.tokens_in, log.tokens_out, log.cost_micros) = (usage.map(|u| u.0), usage.map(|u| u.1), cost);
        let Ok((text, _)) = called else {
            self.finish(id, "llm_error").await?;
            return Ok("llm_error");
        };
        let accepted = match parse(&text, &plan) {
            Ok(a) => a,
            Err(rule) => {
                log.rule = Some(rule);
                self.finish(id, "invalid_output").await?;
                return Ok("invalid_output");
            }
        };
        let number = self.insert(id, &plan, &accepted).await?;
        crate::moderation::wake();
        log.ticket_number = Some(number);
        log.replies = Some(accepted.replies.len() as u32);
        Ok("generated")
    }

    /// Streams the call with a limit on the first chunk and on the whole call (AC-006-65). A timeout drops the
    /// stream, which cancels the call.
    ///
    /// The answer is also capped at `response_cap_bytes(maxOutputTokens)`: a backend that streams past it ends the
    /// run `llm_error` instead of growing the buffer without limit (issue #86, L4).
    async fn call(&self, req: ChatRequest) -> Called {
        let cap = response_cap_bytes(req.max_tokens);
        let deadline = tokio::time::Instant::now() + self.total;
        let first = (tokio::time::Instant::now() + self.first_chunk).min(deadline);
        let mut stream = self.provider.stream(req);
        let (mut text, mut usage, mut limit) = (String::new(), None, first);
        loop {
            match tokio::time::timeout_at(limit, stream.next()).await {
                Err(_) | Ok(Some(Err(_))) => return Err(usage),
                Ok(None) => return Ok((text, usage)),
                Ok(Some(Ok(Chunk::Delta(d)))) => {
                    if text.len() + d.len() > cap {
                        return Err(usage);
                    }
                    text.push_str(&d);
                }
                Ok(Some(Ok(Chunk::Usage { tokens_in, tokens_out, .. }))) => usage = Some((tokens_in, tokens_out)),
            }
            limit = deadline;
        }
    }

    /// Inserts the ticket and its replies in one transaction and finishes the run as `generated` (AC-006-63).
    async fn insert(&self, id: i64, p: &Plan, a: &Accepted) -> Result<String, sqlx::Error> {
        let t = &a.ticket;
        let mut tx = self.pool.begin().await?;
        let number: String = sqlx::query_scalar(
            "INSERT INTO ticket (number, type, summary, description, affected_name, affected_role, affected_tenure_years, \
                                 impact, urgency, priority, state, moderation_status, is_public, author_subject, author_name, created_at) \
             VALUES ($1 || lpad(nextval('ticket_number_seq')::text, 7, '0'), $2, $3, $4, $5, $6, $7, $8, $9, $10, \
                     'new', 'pending', false, $11, $12, now() - make_interval(mins => $13)) \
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
        .bind(format!("{GEN_SUBJECT_PREFIX}{}", p.requester_handle))
        .bind(p.requester_name)
        .bind(p.span_minutes as i32)
        .fetch_one(&mut *tx)
        .await?;
        for (i, body) in a.replies.iter().enumerate() {
            let (handle, name) = p.reply_author(i);
            sqlx::query(
                "INSERT INTO ticket_reply (ticket_number, body, author_subject, author_name, author_role, moderation_status, is_public, created_at) \
                 SELECT number, $2, $3, $4, $5, 'pending', false, created_at + make_interval(secs => $6) FROM ticket WHERE number = $1",
            )
            .bind(&number)
            .bind(body)
            .bind(format!("{GEN_SUBJECT_PREFIX}{handle}"))
            .bind(name)
            .bind(Plan::reply_role(i).as_str())
            .bind(reply_offset_secs(p.span_minutes, i, a.replies.len()) as f64)
            .execute(&mut *tx)
            .await?;
        }
        sqlx::query("UPDATE seed_run SET status = 'finished', outcome = 'generated', ticket_number = $2, finished_at = now() WHERE id = $1")
            .bind(id)
            .bind(&number)
            .execute(&mut *tx)
            .await?;
        tx.commit().await?;
        Ok(number)
    }
}

/// Checks 30 seconds after startup and then every 5 minutes (AC-006-58).
pub fn spawn_generator(pool: PgPool, provider: Arc<dyn LlmProvider>, cfg: SeedConfig) {
    tokio::spawn(async move {
        let g = Generator::new(pool, provider, cfg);
        tokio::time::sleep(FIRST_CHECK).await;
        let mut every = tokio::time::interval(CHECK_EVERY);
        loop {
            every.tick().await;
            g.check().await;
        }
    });
}

#[cfg(test)]
#[path = "generator/tests.rs"]
mod tests;
