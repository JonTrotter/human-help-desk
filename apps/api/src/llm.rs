//! The one LLM interface (AC-010-1), backend selection (AC-010-3) and the model, price and budget config
//! (AC-010-4). Two backends: the deterministic `fake` and `openrouter` (CHG-029, AC-010-25), each paired with
//! the chat screen it uses (AC-010-34).

use std::{pin::Pin, sync::Arc};

use futures_util::Stream;
use serde::Deserialize;

pub mod fake;
pub mod openrouter;

pub use fake::FakeProvider;

use crate::{
    api_key::ApiKey,
    chat::screen::{ChatScreen, FakeScreen, OpenAiScreen},
};

/// `config/llm.json`, compiled in (AC-010-4).
pub const CONFIG_JSON: &str = include_str!("../../../config/llm.json");

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Role {
    User,
    Agent,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Turn {
    pub role: Role,
    pub text: String,
}

/// Everything a backend is sent. Nothing else reaches it (AC-010-1).
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ChatRequest {
    pub model: String,
    pub system: String,
    /// Oldest first.
    pub turns: Vec<Turn>,
    pub max_tokens: u32,
}

impl ChatRequest {
    /// Characters in the system prompt and every turn: the basis of token estimates (AC-010-2, AC-010-13).
    pub fn chars(&self) -> u64 {
        (self.system.chars().count() + self.turns.iter().map(|t| t.text.chars().count()).sum::<usize>()) as u64
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Finish {
    Stop,
    Length,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Chunk {
    Delta(String),
    Usage { tokens_in: u32, tokens_out: u32, finish: Finish },
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum LlmError {
    Unavailable,
    RateLimited,
    Timeout,
}

pub type ChatStream = Pin<Box<dyn Stream<Item = Result<Chunk, LlmError>> + Send + 'static>>;

/// A successful stream ends with exactly one `Usage`; an error item ends it. Dropping the stream cancels the call.
pub trait LlmProvider: Send + Sync {
    fn stream(&self, req: ChatRequest) -> ChatStream;
    fn backend(&self) -> &'static str;
}

/// What the chat task knows about the call it's making, set around the provider's stream so a backend's own log
/// line can name the agent message (AC-010-33) and report the vendor's charge for the reply line (AC-010-16).
#[derive(Debug, Default)]
pub struct CallContext {
    pub message_id: i64,
    pub vendor_cost_micros: std::cell::Cell<Option<i64>>,
}

tokio::task_local! {
    pub static CALL: CallContext;
}

/// The agent message id of the call being made, or 0 outside a chat task.
pub fn call_message_id() -> i64 {
    CALL.try_with(|c| c.message_id).unwrap_or_default()
}

/// Records the vendor's own charge for this call, if a chat task is listening.
pub fn report_vendor_cost(micros: i64) {
    let _ = CALL.try_with(|c| c.vendor_cost_micros.set(Some(micros)));
}

/// What `provider_from_env` builds: the provider and the screen chat uses with it (AC-010-25, AC-010-34).
pub type ProviderAndScreen = (Arc<dyn LlmProvider>, Arc<dyn ChatScreen>);

/// `LLM_BACKEND` (AC-010-3, AC-010-25): `fake`, `openrouter`, or unset or empty for no backend. Anything else is a
/// startup error, and so is `openrouter` without both keys. `get` reads one environment variable.
pub fn provider_from_env(get: impl Fn(&str) -> Option<String>) -> Result<Option<ProviderAndScreen>, String> {
    let value = get("LLM_BACKEND");
    match value.as_deref().map(str::trim) {
        None | Some("") => Ok(None),
        Some("fake") => Ok(Some((Arc::new(FakeProvider), Arc::new(FakeScreen)))),
        Some("openrouter") => {
            let key = |name: &str| get(name).map(|v| v.trim().to_owned()).filter(|v| !v.is_empty());
            let (router_key, openai_key) = (key("OPENROUTER_API_KEY"), key("OPENAI_MODERATION_API_KEY"));
            let missing: Vec<&str> = [("OPENROUTER_API_KEY", router_key.is_none()), ("OPENAI_MODERATION_API_KEY", openai_key.is_none())]
                .into_iter()
                .filter_map(|(name, gone)| gone.then_some(name))
                .collect();
            let (Some(router_key), Some(openai_key)) = (router_key, openai_key) else {
                return Err(format!("LLM_BACKEND is openrouter, but {} isn't set. Set it, or set LLM_BACKEND to fake.", missing.join(" and ")));
            };
            let cfg = ChatConfig::load(CONFIG_JSON, openrouter::BACKEND)?;
            let provider = openrouter::OpenRouterProvider::new(ApiKey::new(router_key), openrouter::OpenRouterSettings::from_config(&cfg))?;
            let screen = OpenAiScreen::new(ApiKey::new(openai_key))?;
            tracing::info!(
                backend = openrouter::BACKEND,
                model = %cfg.model,
                hosts = %cfg.hosts.join(","),
                reasoning_effort = cfg.reasoning_effort.as_deref().unwrap_or("none"),
                screen_model = %screen.model(),
                "chat backend ready"
            );
            Ok(Some((Arc::new(provider), Arc::new(screen))))
        }
        Some(other) => Err(format!(
            "LLM_BACKEND is {other:?}, which isn't a known backend. Set it to fake or openrouter, or leave it unset to turn chat off."
        )),
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct RawConfig {
    monthly_cap_usd: f64,
    use_cases: RawUseCases,
    backends: std::collections::BTreeMap<String, RawBackend>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct RawUseCases {
    chat: RawChatUseCase,
    /// The Spicy box classifier's envelope (AC-010-4, AC-009-66). Chat ignores it.
    moderation: Option<RawModerationUseCase>,
    /// The scheduled seed generator's envelope and output limit (AC-010-4, AC-006-65). Chat ignores it.
    seed: Option<RawSeedUseCase>,
    /// Suggested fixes' envelope and output limit (AC-010-4, AC-006-73). Chat ignores it.
    suggest: Option<RawSeedUseCase>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct RawSeedUseCase {
    monthly_envelope_usd: f64,
    max_output_tokens: u32,
}

/// The envelopes that are set must together stay within the monthly cap (AC-010-4).
fn check_envelopes(raw: &RawConfig) -> Result<(), String> {
    let sum = raw.use_cases.chat.monthly_envelope_usd
        + raw.use_cases.moderation.as_ref().map_or(0.0, |m| m.monthly_envelope_usd)
        + raw.use_cases.seed.as_ref().map_or(0.0, |s| s.monthly_envelope_usd)
        + raw.use_cases.suggest.as_ref().map_or(0.0, |s| s.monthly_envelope_usd);
    if sum > raw.monthly_cap_usd {
        return Err("config/llm.json: the chat, moderation, seed and suggest envelopes together pass monthlyCapUsd".into());
    }
    Ok(())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct RawModerationUseCase {
    monthly_envelope_usd: f64,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct RawChatUseCase {
    monthly_envelope_usd: f64,
    user_daily_usd: f64,
    max_output_tokens: u32,
    history_turns: u32,
}

#[derive(Deserialize)]
struct RawBackend {
    chat: Option<RawModel>,
    moderation: Option<RawModel>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct RawModel {
    model: String,
    #[serde(rename = "inputUsdPerMTok")]
    input: Option<f64>,
    #[serde(rename = "outputUsdPerMTok")]
    output: Option<f64>,
    /// The next three are only allowed on the `openrouter` chat entry (AC-010-26).
    #[serde(rename = "reasoningEffort")]
    reasoning_effort: Option<String>,
    #[serde(rename = "reasoningAllowanceTokens")]
    reasoning_allowance_tokens: Option<u32>,
    hosts: Option<Vec<String>>,
}

/// The `openrouter` entry's extra checks (AC-010-26): a pinned `vendor/name` slug, the reasoning fields and hosts.
fn openrouter_fields(model: &RawModel) -> Result<(String, u32, Vec<String>), String> {
    let slug = model.model.trim();
    let pinned = slug.matches('/').count() == 1
        && !slug.contains(':')
        && !slug.starts_with("openrouter/")
        && slug.split('/').all(|p| !p.is_empty() && !p.chars().any(char::is_whitespace));
    if !pinned {
        return Err(format!(
            "config/llm.json: backends.openrouter.chat.model {slug:?} must be a pinned vendor/name slug, not a router or a :variant"
        ));
    }
    let effort = match model.reasoning_effort.as_deref() {
        Some(e @ ("low" | "minimal")) => e.to_owned(),
        _ => return Err("config/llm.json: backends.openrouter.chat.reasoningEffort must be low or minimal".into()),
    };
    let allowance = match model.reasoning_allowance_tokens {
        Some(n) if n <= 2000 => n,
        _ => return Err("config/llm.json: backends.openrouter.chat.reasoningAllowanceTokens must be 0 to 2000".into()),
    };
    let hosts = model.hosts.clone().unwrap_or_default();
    let slug_ok = |h: &String| !h.is_empty() && h.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-');
    let unique = hosts.iter().collect::<std::collections::BTreeSet<_>>().len() == hosts.len();
    if !(1..=8).contains(&hosts.len()) || !hosts.iter().all(slug_ok) || !unique {
        return Err("config/llm.json: backends.openrouter.chat.hosts must be 1 to 8 unique slugs of a-z, 0-9 and -".into());
    }
    Ok((effort, allowance, hosts))
}

/// The moderation use case (AC-010-4, AC-009-66): the classifier backend's price and its budgets, in integer
/// micro-dollars. Chat's loader ignores these entries.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ModerationBudget {
    pub backend: String,
    pub model: String,
    pub monthly_cap_micros: i64,
    pub envelope_micros: i64,
    /// Pico-dollars per input token. Output is free for Jev; it may be `0` but is never charged here.
    pub input_pico_per_token: i64,
}

impl ModerationBudget {
    /// Parses and checks `config/llm.json`'s moderation entries for `backend`. A missing entry, an input price
    /// that isn't positive, or an output price below zero is an error.
    pub fn load(json: &str, backend: &str) -> Result<Self, String> {
        let raw: RawConfig = serde_json::from_str(json).map_err(|e| format!("config/llm.json is invalid: {e}"))?;
        let cap = positive("monthlyCapUsd", raw.monthly_cap_usd)?;
        let envelope = raw.use_cases.moderation.as_ref().ok_or("config/llm.json has no useCases.moderation entry")?;
        let envelope = positive("useCases.moderation.monthlyEnvelopeUsd", envelope.monthly_envelope_usd)?;
        let model = raw
            .backends
            .get(backend)
            .and_then(|b| b.moderation.as_ref())
            .ok_or_else(|| format!("config/llm.json has no backends.{backend}.moderation entry"))?;
        if model.model.trim().is_empty() {
            return Err(format!("config/llm.json: backends.{backend}.moderation needs a model name"));
        }
        let input = positive("inputUsdPerMTok", model.input.unwrap_or(0.0))?;
        let output = model.output.unwrap_or(-1.0);
        if !(output.is_finite() && (0.0..1_000_000.0).contains(&output)) {
            return Err("config/llm.json: a moderation outputUsdPerMTok must be zero or more".into());
        }
        Ok(Self {
            backend: backend.into(),
            model: model.model.clone(),
            monthly_cap_micros: micros(cap),
            envelope_micros: micros(envelope),
            input_pico_per_token: micros(input),
        })
    }

    /// The global daily budget: `monthlyCapUsd / 30` (AC-010-14), shared with chat.
    pub fn global_daily_micros(&self) -> i64 {
        self.monthly_cap_micros / 30
    }

    /// The cost of `tokens_in` input tokens in micro-dollars, rounded up.
    pub fn cost_micros(&self, tokens_in: u64) -> i64 {
        ((tokens_in as i128 * self.input_pico_per_token as i128 + 999_999) / 1_000_000) as i64
    }
}

/// The chat use case for one backend, with every amount in integer micro-dollars (AC-010-4).
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ChatConfig {
    pub model: String,
    pub monthly_cap_micros: i64,
    pub chat_envelope_micros: i64,
    pub user_daily_micros: i64,
    pub max_output_tokens: u32,
    pub history_turns: u32,
    /// Price per token in pico-dollars (millionths of a micro-dollar): USD per million tokens × 10⁶.
    pub input_pico_per_token: i64,
    pub output_pico_per_token: i64,
    /// `openrouter` only (AC-010-26); `None`, 0 and empty on `fake`.
    pub reasoning_effort: Option<String>,
    pub reasoning_allowance_tokens: u32,
    pub hosts: Vec<String>,
}

fn micros(usd: f64) -> i64 {
    (usd * 1_000_000.0).round() as i64
}

fn positive(name: &str, v: f64) -> Result<f64, String> {
    if v.is_finite() && v > 0.0 && v < 1_000_000.0 {
        Ok(v)
    } else {
        Err(format!("config/llm.json: {name} must be a positive amount"))
    }
}

impl ChatConfig {
    /// Parses and checks `config/llm.json` for `backend`. Any missing or invalid entry is an error (AC-010-4).
    pub fn load(json: &str, backend: &str) -> Result<Self, String> {
        let raw: RawConfig = serde_json::from_str(json).map_err(|e| format!("config/llm.json is invalid: {e}"))?;
        let cap = positive("monthlyCapUsd", raw.monthly_cap_usd)?;
        check_envelopes(&raw)?;
        let chat = &raw.use_cases.chat;
        let envelope = positive("useCases.chat.monthlyEnvelopeUsd", chat.monthly_envelope_usd)?;
        let daily = positive("useCases.chat.userDailyUsd", chat.user_daily_usd)?;
        if !(1..=4000).contains(&chat.max_output_tokens) {
            return Err("config/llm.json: useCases.chat.maxOutputTokens must be 1 to 4000".into());
        }
        if !(1..=50).contains(&chat.history_turns) {
            return Err("config/llm.json: useCases.chat.historyTurns must be 1 to 50".into());
        }
        let model = raw
            .backends
            .get(backend)
            .and_then(|b| b.chat.as_ref())
            .ok_or_else(|| format!("config/llm.json has no backends.{backend}.chat entry"))?;
        if model.model.trim().is_empty() {
            return Err(format!("config/llm.json: backends.{backend}.chat needs a model name"));
        }
        let input = positive("inputUsdPerMTok", model.input.unwrap_or(0.0))?;
        let output = positive("outputUsdPerMTok", model.output.unwrap_or(0.0))?;
        let (reasoning_effort, reasoning_allowance_tokens, hosts) = if backend == openrouter::BACKEND {
            let (e, a, h) = openrouter_fields(model)?;
            (Some(e), a, h)
        } else if model.reasoning_effort.is_some() || model.reasoning_allowance_tokens.is_some() || model.hosts.is_some() {
            return Err(format!("config/llm.json: backends.{backend}.chat can't set reasoningEffort, reasoningAllowanceTokens or hosts"));
        } else {
            (None, 0, vec![])
        };
        Ok(Self {
            model: model.model.clone(),
            monthly_cap_micros: micros(cap),
            chat_envelope_micros: micros(envelope),
            user_daily_micros: micros(daily),
            max_output_tokens: chat.max_output_tokens,
            history_turns: chat.history_turns,
            input_pico_per_token: micros(input),
            output_pico_per_token: micros(output),
            reasoning_effort,
            reasoning_allowance_tokens,
            hosts,
        })
    }

    /// The global daily budget: `monthlyCapUsd / 30` (AC-010-14).
    pub fn global_daily_micros(&self) -> i64 {
        self.monthly_cap_micros / 30
    }

    /// The cost of a call in micro-dollars, rounded up (AC-010-4).
    pub fn cost_micros(&self, tokens_in: u64, tokens_out: u64) -> i64 {
        let pico = tokens_in as i128 * self.input_pico_per_token as i128 + tokens_out as i128 * self.output_pico_per_token as i128;
        ((pico + 999_999) / 1_000_000) as i64
    }

    /// The worst case for a request (AC-010-13, AC-010-26): `ceil(chars / 3)` input tokens, and `maxOutputTokens`
    /// plus the reasoning allowance as output tokens.
    pub fn reserve_micros(&self, req: &ChatRequest) -> i64 {
        self.cost_micros(req.chars().div_ceil(3), u64::from(self.max_output_tokens) + u64::from(self.reasoning_allowance_tokens))
    }
}

/// The seed generator's use case (AC-010-4, AC-006-65): the same model entry and prices as chat
/// (`backends.<backend>.chat`), with the seed envelope and the seed output limit.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct SeedConfig {
    /// The chat entry with `max_output_tokens` replaced by `useCases.seed.maxOutputTokens`, so its
    /// `reserve_micros` is the seed call's worst case, reasoning allowance included.
    pub model: ChatConfig,
    pub envelope_micros: i64,
}

impl SeedConfig {
    /// Parses and checks `config/llm.json`'s seed entry for `backend`. A missing entry, an envelope that isn't
    /// positive or `maxOutputTokens` outside 1 to 4000 is an error, as is anything `ChatConfig::load` refuses.
    pub fn load(json: &str, backend: &str) -> Result<Self, String> {
        let mut model = ChatConfig::load(json, backend)?;
        let raw: RawConfig = serde_json::from_str(json).map_err(|e| format!("config/llm.json is invalid: {e}"))?;
        let seed = raw.use_cases.seed.as_ref().ok_or("config/llm.json has no useCases.seed entry")?;
        let envelope = positive("useCases.seed.monthlyEnvelopeUsd", seed.monthly_envelope_usd)?;
        if !(1..=4000).contains(&seed.max_output_tokens) {
            return Err("config/llm.json: useCases.seed.maxOutputTokens must be 1 to 4000".into());
        }
        model.max_output_tokens = seed.max_output_tokens;
        Ok(Self { model, envelope_micros: micros(envelope) })
    }
}

/// Suggested fixes' use case (AC-010-4, AC-006-73): chat's model entry and prices (`backends.<backend>.chat`),
/// with the `suggest` envelope and output limit.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct SuggestConfig {
    /// The chat entry with `max_output_tokens` replaced by `useCases.suggest.maxOutputTokens`, so its
    /// `reserve_micros` is a suggest call's worst case, reasoning allowance included.
    pub model: ChatConfig,
    pub envelope_micros: i64,
}

impl SuggestConfig {
    /// Parses and checks `config/llm.json`'s suggest entry for `backend`. A missing entry, an envelope that isn't
    /// positive or `maxOutputTokens` outside 1 to 1000 is an error, as is anything `ChatConfig::load` refuses.
    pub fn load(json: &str, backend: &str) -> Result<Self, String> {
        let mut model = ChatConfig::load(json, backend)?;
        let raw: RawConfig = serde_json::from_str(json).map_err(|e| format!("config/llm.json is invalid: {e}"))?;
        let suggest = raw.use_cases.suggest.as_ref().ok_or("config/llm.json has no useCases.suggest entry")?;
        let envelope = positive("useCases.suggest.monthlyEnvelopeUsd", suggest.monthly_envelope_usd)?;
        if !(1..=1000).contains(&suggest.max_output_tokens) {
            return Err("config/llm.json: useCases.suggest.maxOutputTokens must be 1 to 1000".into());
        }
        model.max_output_tokens = suggest.max_output_tokens;
        Ok(Self { model, envelope_micros: micros(envelope) })
    }

    /// The `suggest` daily budget: its envelope divided by 30 (AC-006-73).
    pub fn daily_micros(&self) -> i64 {
        self.envelope_micros / 30
    }
}

#[cfg(test)]
#[path = "llm/tests/mock.rs"]
pub mod mock;
#[cfg(test)]
#[path = "llm/tests/openrouter.rs"]
mod openrouter_tests;

#[cfg(test)]
mod tests {
    use super::*;
    use futures_util::StreamExt;

    #[tokio::test]
    async fn ac_010_1_provider_is_object_safe_and_streams_chunks() {
        let p: Arc<dyn LlmProvider> = Arc::new(FakeProvider);
        assert_eq!(p.backend(), "fake");
        let req = ChatRequest {
            model: "fake-chat-1".into(),
            system: "You are Tessellate, a help desk agent.".into(),
            turns: vec![Turn { role: Role::User, text: "My human won't reboot.".into() }],
            max_tokens: 300,
        };
        let items: Vec<_> = p.stream(req).collect().await;
        assert!(items.len() >= 2);
        let (last, deltas) = items.split_last().unwrap();
        assert!(deltas.iter().all(|c| matches!(c, Ok(Chunk::Delta(_)))));
        assert!(matches!(last, Ok(Chunk::Usage { finish: Finish::Stop, .. })));
        // Dropping a stream part-way is how a call is cancelled; it must not panic.
        let mut s = p.stream(ChatRequest { model: "m".into(), system: String::new(), turns: vec![], max_tokens: 5 });
        let _ = s.next().await;
        drop(s);
    }

    fn env(vars: &[(&str, &str)]) -> impl Fn(&str) -> Option<String> {
        let map: std::collections::BTreeMap<String, String> = vars.iter().map(|(k, v)| (k.to_string(), v.to_string())).collect();
        move |name| map.get(name).cloned()
    }

    #[test]
    fn ac_010_3_backend_selection_from_env() {
        assert!(provider_from_env(env(&[])).unwrap().is_none());
        assert!(provider_from_env(env(&[("LLM_BACKEND", "")])).unwrap().is_none());
        assert!(provider_from_env(env(&[("LLM_BACKEND", "  ")])).unwrap().is_none());
        assert_eq!(provider_from_env(env(&[("LLM_BACKEND", "fake")])).unwrap().unwrap().0.backend(), "fake");
        for bad in ["FAKE", "mock", "fake2", "OpenRouter"] {
            let err = provider_from_env(env(&[("LLM_BACKEND", bad)])).err().unwrap();
            assert!(err.contains("LLM_BACKEND") && err.contains("fake") && err.contains("openrouter"), "{err}");
        }
    }

    #[test]
    fn ac_010_25_backend_selection_with_a_getter() {
        let (p, s) = provider_from_env(env(&[("LLM_BACKEND", "fake")])).unwrap().unwrap();
        assert_eq!((p.backend(), s.name()), ("fake", "fake"));
        let keys = [("LLM_BACKEND", "openrouter"), ("OPENROUTER_API_KEY", "sk-or-test-local-only"), ("OPENAI_MODERATION_API_KEY", "sk-openai-test-local-only")];
        let (p, s) = provider_from_env(env(&keys)).unwrap().unwrap();
        assert_eq!((p.backend(), s.name()), ("openrouter", "openai"));
    }

    #[test]
    fn ac_010_25_openrouter_needs_both_keys() {
        for vars in [
            &[("LLM_BACKEND", "openrouter")][..],
            &[("LLM_BACKEND", "openrouter"), ("OPENROUTER_API_KEY", "sk-or-x")],
            &[("LLM_BACKEND", "openrouter"), ("OPENAI_MODERATION_API_KEY", "sk-x")],
            &[("LLM_BACKEND", "openrouter"), ("OPENROUTER_API_KEY", "  "), ("OPENAI_MODERATION_API_KEY", "sk-x")],
        ] {
            assert!(provider_from_env(env(vars)).is_err(), "{vars:?}");
        }
    }

    #[test]
    fn ac_010_25_missing_keys_name_variables_not_values() {
        let err = provider_from_env(env(&[("LLM_BACKEND", "openrouter"), ("OPENAI_MODERATION_API_KEY", "sk-secret-value-local-only")])).err().unwrap();
        assert!(err.contains("OPENROUTER_API_KEY") && !err.contains("OPENAI_MODERATION_API_KEY"), "{err}");
        assert!(!err.contains("sk-secret-value"), "{err}");
        let err = provider_from_env(env(&[("LLM_BACKEND", "openrouter")])).err().unwrap();
        assert!(err.contains("OPENROUTER_API_KEY") && err.contains("OPENAI_MODERATION_API_KEY"), "{err}");
    }

    #[test]
    fn ac_010_39_ci_has_no_keys_so_openrouter_fails_closed_at_startup() {
        // CI sets no key: the real environment can only fail here, never reach a vendor.
        let real = |name: &str| if name == "LLM_BACKEND" { Some("openrouter".to_owned()) } else { std::env::var(name).ok() };
        if std::env::var("OPENROUTER_API_KEY").is_err() || std::env::var("OPENAI_MODERATION_API_KEY").is_err() {
            assert!(provider_from_env(real).is_err());
        }
    }

    #[test]
    fn ac_010_26_openrouter_entry_loads() {
        let c = ChatConfig::load(CONFIG_JSON, "openrouter").unwrap();
        assert_eq!(c.model, "openai/gpt-oss-120b");
        assert_eq!((c.input_pico_per_token, c.output_pico_per_token), (100_000, 500_000));
        assert_eq!((c.reasoning_effort.as_deref(), c.reasoning_allowance_tokens), (Some("low"), 500));
        assert_eq!(c.hosts, ["deepinfra", "crusoe", "coreweave", "baseten"]);
        let f = ChatConfig::load(CONFIG_JSON, "fake").unwrap();
        assert_eq!((f.reasoning_effort, f.reasoning_allowance_tokens, f.hosts.len()), (None, 0, 0));
    }

    fn with(path: &str, value: serde_json::Value) -> String {
        let mut v: serde_json::Value = serde_json::from_str(CONFIG_JSON).unwrap();
        match v.pointer_mut(path) {
            Some(slot) => *slot = value,
            None => {
                let (parent, key) = path.rsplit_once('/').unwrap();
                v.pointer_mut(parent).unwrap().as_object_mut().unwrap().insert(key.into(), value);
            }
        }
        v.to_string()
    }

    #[test]
    fn ac_010_26_aliases_and_variants_are_rejected() {
        for model in ["openrouter/auto", "openai/gpt-oss-120b:free", "openai/gpt-oss-120b:nitro", "openai/gpt-oss-120b:floor", "gpt-oss-120b", "a/b/c", "/x", "openai/"] {
            assert!(ChatConfig::load(&with("/backends/openrouter/chat/model", model.into()), "openrouter").is_err(), "{model}");
        }
        assert!(ChatConfig::load(&with("/backends/openrouter/chat/model", "openai/gpt-oss-20b".into()), "openrouter").is_ok());
    }

    #[test]
    fn ac_010_26_reasoning_fields_are_checked() {
        let p = "/backends/openrouter/chat";
        for (field, value, ok) in [
            ("reasoningEffort", serde_json::json!("minimal"), true),
            ("reasoningEffort", serde_json::json!("high"), false),
            ("reasoningEffort", serde_json::json!(null), false),
            ("reasoningAllowanceTokens", serde_json::json!(0), true),
            ("reasoningAllowanceTokens", serde_json::json!(2000), true),
            ("reasoningAllowanceTokens", serde_json::json!(2001), false),
            ("hosts", serde_json::json!([]), false),
            ("hosts", serde_json::json!(["a", "a"]), false),
            ("hosts", serde_json::json!(["Upper"]), false),
            ("hosts", serde_json::json!([""]), false),
            ("hosts", serde_json::json!(["a", "b", "c", "d", "e", "f", "g", "h", "i"]), false),
            ("hosts", serde_json::json!(["deepinfra", "x-1"]), true),
        ] {
            assert_eq!(ChatConfig::load(&with(&format!("{p}/{field}"), value.clone()), "openrouter").is_ok(), ok, "{field} = {value}");
        }
        for (field, value) in [("reasoningEffort", serde_json::json!("low")), ("reasoningAllowanceTokens", 0.into()), ("hosts", serde_json::json!(["x"]))] {
            assert!(ChatConfig::load(&with(&format!("/backends/fake/chat/{field}"), value), "fake").is_err(), "{field} on fake");
        }
    }

    #[test]
    fn ac_010_26_reservation_includes_the_reasoning_allowance() {
        let c = ChatConfig::load(CONFIG_JSON, "openrouter").unwrap();
        let req = ChatRequest { model: "m".into(), system: "a".repeat(10), turns: vec![Turn { role: Role::User, text: "b".repeat(20) }], max_tokens: 300 };
        // ceil(30 / 3) = 10 input tokens → 1; (300 + 500) output tokens at 0.5 → 400.
        assert_eq!(c.reserve_micros(&req), 401);
        assert_eq!(ChatConfig::load(CONFIG_JSON, "fake").unwrap().reserve_micros(&req), 151, "fake is unchanged");
    }

    #[test]
    fn ac_010_4_shipped_config_is_valid() {
        let c = ChatConfig::load(CONFIG_JSON, "fake").unwrap();
        assert_eq!(c.model, "fake-chat-1");
        assert_eq!(c.monthly_cap_micros, 15_000_000);
        assert_eq!(c.chat_envelope_micros, 8_000_000);
        assert_eq!(c.user_daily_micros, 30_000);
        assert_eq!(c.global_daily_micros(), 500_000);
        assert_eq!((c.max_output_tokens, c.history_turns), (300, 20));
        assert_eq!((c.input_pico_per_token, c.output_pico_per_token), (100_000, 500_000));
    }

    #[test]
    fn ac_010_4_config_is_validated_at_startup() {
        let good: serde_json::Value = serde_json::from_str(CONFIG_JSON).unwrap();
        assert!(ChatConfig::load(CONFIG_JSON, "groq").is_err(), "no entry for the chosen backend");
        assert!(ChatConfig::load(CONFIG_JSON, "openrouter").is_ok(), "the openrouter entry is valid");
        let cases: [(&str, serde_json::Value); 9] = [
            ("/monthlyCapUsd", 0.into()),
            ("/monthlyCapUsd", (-1).into()),
            ("/useCases/chat/monthlyEnvelopeUsd", 0.into()),
            ("/useCases/chat/userDailyUsd", (-0.01).into()),
            ("/useCases/chat/maxOutputTokens", 0.into()),
            ("/useCases/chat/maxOutputTokens", 4001.into()),
            ("/useCases/chat/historyTurns", 51.into()),
            ("/backends/fake/chat/inputUsdPerMTok", 0.into()),
            ("/backends/fake/chat/model", "".into()),
        ];
        for (path, value) in cases {
            let mut v = good.clone();
            *v.pointer_mut(path).unwrap() = value.clone();
            assert!(ChatConfig::load(&v.to_string(), "fake").is_err(), "{path} = {value}");
        }
        let mut v = good.clone();
        v["useCases"]["chat"].as_object_mut().unwrap().remove("historyTurns");
        assert!(ChatConfig::load(&v.to_string(), "fake").is_err(), "missing field");
        assert!(ChatConfig::load("not json", "fake").is_err());
        let mut v = good;
        *v.pointer_mut("/useCases/chat/historyTurns").unwrap() = 50.into();
        *v.pointer_mut("/useCases/chat/maxOutputTokens").unwrap() = 4000.into();
        assert!(ChatConfig::load(&v.to_string(), "fake").is_ok(), "the bounds are inclusive");
    }

    #[test]
    fn ac_010_4_moderation_entries_load_and_chat_still_loads() {
        assert!(ChatConfig::load(CONFIG_JSON, "fake").is_ok(), "chat ignores the moderation entries");
        let m = ModerationBudget::load(CONFIG_JSON, "jev").unwrap();
        assert_eq!((m.backend.as_str(), m.model.as_str()), ("jev", "jev-1.14.0"));
        assert_eq!((m.monthly_cap_micros, m.envelope_micros, m.global_daily_micros()), (15_000_000, 1_000_000, 500_000));
        assert_eq!(m.input_pico_per_token, 42_000);
        assert_eq!(m.cost_micros(0), 0);
        assert_eq!(m.cost_micros(1), 1, "rounded up");
        assert_eq!(m.cost_micros(1_000_000), 42_000);
        assert!(ModerationBudget::load(CONFIG_JSON, "fake").is_err(), "fake has no moderation price");
        let good: serde_json::Value = serde_json::from_str(CONFIG_JSON).unwrap();
        for (path, value, ok) in [
            ("/backends/jev/moderation/outputUsdPerMTok", serde_json::Value::from(0), true),
            ("/backends/jev/moderation/outputUsdPerMTok", (-1).into(), false),
            ("/backends/jev/moderation/inputUsdPerMTok", 0.into(), false),
            ("/backends/jev/moderation/model", "".into(), false),
            ("/useCases/moderation/monthlyEnvelopeUsd", 0.into(), false),
        ] {
            let mut v = good.clone();
            *v.pointer_mut(path).unwrap() = value.clone();
            assert_eq!(ModerationBudget::load(&v.to_string(), "jev").is_ok(), ok, "{path} = {value}");
            assert!(ChatConfig::load(&v.to_string(), "fake").is_ok(), "chat still loads with {path} = {value}");
        }
    }

    #[test]
    fn ac_010_4_seed_envelope_loads() {
        for backend in ["fake", "openrouter"] {
            let s = SeedConfig::load(CONFIG_JSON, backend).unwrap();
            let chat = ChatConfig::load(CONFIG_JSON, backend).unwrap();
            assert_eq!((s.envelope_micros, s.model.max_output_tokens), (1_000_000, 1200));
            assert_eq!((s.model.model.as_str(), s.model.reasoning_allowance_tokens), (chat.model.as_str(), chat.reasoning_allowance_tokens));
        }
        let good: serde_json::Value = serde_json::from_str(CONFIG_JSON).unwrap();
        for (value, field, ok) in [
            (serde_json::json!(0), "monthlyEnvelopeUsd", false),
            (serde_json::json!(0), "maxOutputTokens", false),
            (serde_json::json!(4001), "maxOutputTokens", false),
            (serde_json::json!(4000), "maxOutputTokens", true),
        ] {
            let mut v = good.clone();
            v["useCases"]["seed"][field] = value.clone();
            assert_eq!(SeedConfig::load(&v.to_string(), "fake").is_ok(), ok, "{field} = {value}");
        }
        let mut v = good;
        v["useCases"].as_object_mut().unwrap().remove("seed");
        assert!(SeedConfig::load(&v.to_string(), "fake").is_err(), "no seed entry");
        assert!(ChatConfig::load(&v.to_string(), "fake").is_ok(), "chat doesn't need it");
    }

    #[test]
    fn ac_010_4_envelopes_stay_under_the_cap() {
        let v: serde_json::Value = serde_json::from_str(CONFIG_JSON).unwrap();
        let sum: f64 = ["chat", "moderation", "seed", "suggest"].iter().map(|u| v["useCases"][u]["monthlyEnvelopeUsd"].as_f64().unwrap()).sum();
        assert_eq!((sum, v["monthlyCapUsd"].as_f64().unwrap()), (12.0, 15.0), "$3 stays unassigned");
        let mut over = v.clone();
        over["useCases"]["suggest"]["monthlyEnvelopeUsd"] = 5.5.into();
        assert!(ChatConfig::load(&over.to_string(), "fake").is_err());
        assert!(SeedConfig::load(&over.to_string(), "fake").is_err());
        assert!(SuggestConfig::load(&over.to_string(), "fake").is_err());
        let mut at = v;
        at["useCases"]["suggest"]["monthlyEnvelopeUsd"] = 5.into();
        assert!(SuggestConfig::load(&at.to_string(), "fake").is_ok(), "reaching the cap is allowed");
    }

    #[test]
    fn ac_010_4_suggest_envelope_loads() {
        for backend in ["fake", "openrouter"] {
            let s = SuggestConfig::load(CONFIG_JSON, backend).unwrap();
            let chat = ChatConfig::load(CONFIG_JSON, backend).unwrap();
            assert_eq!((s.envelope_micros, s.model.max_output_tokens, s.daily_micros()), (2_000_000, 300, 66_666));
            assert_eq!((s.model.model.as_str(), s.model.reasoning_allowance_tokens), (chat.model.as_str(), chat.reasoning_allowance_tokens));
        }
        let good: serde_json::Value = serde_json::from_str(CONFIG_JSON).unwrap();
        for (value, field, ok) in [
            (serde_json::json!(0), "monthlyEnvelopeUsd", false),
            (serde_json::json!(-1), "monthlyEnvelopeUsd", false),
            (serde_json::json!(0), "maxOutputTokens", false),
            (serde_json::json!(1001), "maxOutputTokens", false),
            (serde_json::json!(1000), "maxOutputTokens", true),
            (serde_json::json!(1), "maxOutputTokens", true),
        ] {
            let mut v = good.clone();
            v["useCases"]["suggest"][field] = value.clone();
            assert_eq!(SuggestConfig::load(&v.to_string(), "fake").is_ok(), ok, "{field} = {value}");
        }
        let mut v = good;
        v["useCases"].as_object_mut().unwrap().remove("suggest");
        assert!(SuggestConfig::load(&v.to_string(), "fake").is_err(), "no suggest entry");
        assert!(ChatConfig::load(&v.to_string(), "fake").is_ok(), "chat doesn't need it");
    }

    #[test]
    fn ac_010_4_jev_model_matches_moderation_config() {
        let m = ModerationBudget::load(CONFIG_JSON, "jev").unwrap();
        let cfg = crate::moderation::jev::ModerationConfig::load(crate::moderation::jev::MODERATION_CONFIG_JSON).unwrap();
        assert_eq!(m.model, cfg.jev_model);
    }

    #[test]
    fn ac_010_4_costs_are_micro_dollars_rounded_up() {
        let c = ChatConfig::load(CONFIG_JSON, "fake").unwrap();
        // $0.10/MTok in, $0.50/MTok out: 0.1 and 0.5 micro-dollars a token.
        assert_eq!(c.cost_micros(0, 0), 0);
        assert_eq!(c.cost_micros(1, 0), 1, "0.1 rounds up");
        assert_eq!(c.cost_micros(10, 0), 1);
        assert_eq!(c.cost_micros(11, 0), 2);
        assert_eq!(c.cost_micros(0, 3), 2, "1.5 rounds up");
        assert_eq!(c.cost_micros(1_000_000, 1_000_000), 600_000);
        let req = ChatRequest { model: "m".into(), system: "a".repeat(10), turns: vec![Turn { role: Role::User, text: "b".repeat(20) }], max_tokens: 300 };
        // ceil(30 / 3) = 10 input tokens → 1; 300 output tokens → 150.
        assert_eq!(c.reserve_micros(&req), 151);
    }
}
