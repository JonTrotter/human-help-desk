//! The one LLM interface (AC-010-1), backend selection (AC-010-3) and the model, price and budget config
//! (AC-010-4). Only the `fake` backend exists so far; the real one plugs in behind `LlmProvider` (Q156).

use std::{pin::Pin, sync::Arc};

use futures_util::Stream;
use serde::Deserialize;

pub mod fake;

pub use fake::FakeProvider;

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

/// `LLM_BACKEND` (AC-010-3): `fake`, or unset or empty for no backend. Anything else is a startup error.
pub fn provider_from_env(value: Option<&str>) -> Result<Option<Arc<dyn LlmProvider>>, String> {
    match value.map(str::trim) {
        None | Some("") => Ok(None),
        Some("fake") => Ok(Some(Arc::new(FakeProvider))),
        Some(other) => Err(format!(
            "LLM_BACKEND is {other:?}, which isn't a known backend. Set it to fake, or leave it unset to turn chat off."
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
        Ok(Self {
            model: model.model.clone(),
            monthly_cap_micros: micros(cap),
            chat_envelope_micros: micros(envelope),
            user_daily_micros: micros(daily),
            max_output_tokens: chat.max_output_tokens,
            history_turns: chat.history_turns,
            input_pico_per_token: micros(input),
            output_pico_per_token: micros(output),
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

    /// The worst case for a request (AC-010-13): `ceil(chars / 3)` input tokens and `maxOutputTokens` output tokens.
    pub fn reserve_micros(&self, req: &ChatRequest) -> i64 {
        self.cost_micros(req.chars().div_ceil(3), u64::from(self.max_output_tokens))
    }
}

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

    #[test]
    fn ac_010_3_backend_selection_from_env() {
        assert!(provider_from_env(None).unwrap().is_none());
        assert!(provider_from_env(Some("")).unwrap().is_none());
        assert!(provider_from_env(Some("  ")).unwrap().is_none());
        assert_eq!(provider_from_env(Some("fake")).unwrap().unwrap().backend(), "fake");
        for bad in ["openrouter", "FAKE", "mock", "fake2"] {
            let err = provider_from_env(Some(bad)).err().unwrap();
            assert!(err.contains("LLM_BACKEND"), "{err}");
        }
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
        assert!(ChatConfig::load(CONFIG_JSON, "openrouter").is_err(), "no entry for the chosen backend");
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
