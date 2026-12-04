//! The chat screen (CHG-029, AC-010-34): OpenAI's free Moderation API checks each chat message before it leaves
//! for OpenRouter, and each reply before it's stored (AC-010-35, AC-010-36). Only CHG-028's six high-severity
//! categories count, at the line that rejects a ticket, so satire's office profanity and mock threats pass.

use std::{fmt, time::Duration};

use reqwest::{header, Client, StatusCode};
use serde_json::Value;

use crate::{
    api_key::ApiKey,
    moderation::{
        classifier::{BoxFuture, CATEGORIES},
        jev::{
            build_client, failure_for_status, map_openai, openai_request, read_limited, transport_failure, Failure, ModerationConfig,
            MODERATION_CONFIG_JSON, OPENAI_BASE, REQUEST_TIMEOUT,
        },
        policy::REJECT_CATEGORY,
    },
};

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum ScreenResult {
    Pass,
    /// The categories at or above the line.
    Flagged(Vec<&'static str>),
}

/// A screen that couldn't answer. `cause` is one of CHG-028's AC-009-63 causes, for the log.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct ScreenError {
    pub cause: &'static str,
}

pub trait ChatScreen: Send + Sync {
    fn check(&self, text: &str) -> BoxFuture<'static, Result<ScreenResult, ScreenError>>;
    /// `openai` or `fake`.
    fn name(&self) -> &'static str;
}

/// No I/O (AC-010-34): `screen-down` is an error, `screen-flag` is flagged, both case-insensitive.
#[derive(Clone, Copy, Debug, Default)]
pub struct FakeScreen;

impl FakeScreen {
    pub fn decide(text: &str) -> Result<ScreenResult, ScreenError> {
        let t = text.to_lowercase();
        if t.contains("screen-down") {
            Err(ScreenError { cause: "connect" })
        } else if t.contains("screen-flag") {
            Ok(ScreenResult::Flagged(vec!["fake"]))
        } else {
            Ok(ScreenResult::Pass)
        }
    }
}

impl ChatScreen for FakeScreen {
    fn check(&self, text: &str) -> BoxFuture<'static, Result<ScreenResult, ScreenError>> {
        let r = Self::decide(text);
        Box::pin(async move { r })
    }

    fn name(&self) -> &'static str {
        "fake"
    }
}

/// Maps an OpenAI Moderation answer to a screen result (AC-010-34). A missing category is an error.
pub fn decide_openai(body: &Value) -> Result<ScreenResult, ScreenError> {
    let scores = map_openai(body).ok_or(ScreenError { cause: "bad_response" })?;
    let mut flagged = vec![];
    for name in CATEGORIES {
        let score = *scores.categories.get(name).ok_or(ScreenError { cause: "bad_response" })?;
        if score >= REJECT_CATEGORY {
            flagged.push(name);
        }
    }
    Ok(if flagged.is_empty() { ScreenResult::Pass } else { ScreenResult::Flagged(flagged) })
}

/// CHG-028's OpenAI request and client settings, pointed at chat text.
#[derive(Clone)]
pub struct OpenAiScreen {
    client: Client,
    base: String,
    key: ApiKey,
    model: String,
}

impl fmt::Debug for OpenAiScreen {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("OpenAiScreen").field("base", &self.base).field("model", &self.model).finish_non_exhaustive()
    }
}

impl OpenAiScreen {
    /// The production screen: `https://api.openai.com` and the pinned model from `config/moderation.json`.
    pub fn new(key: ApiKey) -> Result<Self, String> {
        let model = ModerationConfig::load(MODERATION_CONFIG_JSON)?.openai_model;
        Ok(Self { client: build_client(REQUEST_TIMEOUT, true)?, base: OPENAI_BASE.into(), key, model })
    }

    /// For tests: another base URL (`https`, or `http` on loopback only) and request timeout.
    #[cfg_attr(not(test), allow(dead_code))] // used by tests
    pub fn with_endpoint(mut self, base: &str, timeout: Duration) -> Result<Self, String> {
        if !crate::moderation::jev::allowed_test_base(base) {
            return Err(format!("{base} isn't https or loopback http"));
        }
        self.client = build_client(timeout, base.starts_with("https://"))?;
        self.base = base.trim_end_matches('/').into();
        Ok(self)
    }

    pub fn model(&self) -> &str {
        &self.model
    }
}

impl ChatScreen for OpenAiScreen {
    fn check(&self, text: &str) -> BoxFuture<'static, Result<ScreenResult, ScreenError>> {
        let this = self.clone();
        let body = openai_request(&self.model, text).to_string();
        Box::pin(async move {
            let err = |f: Failure| ScreenError { cause: f.cause };
            let auth = this.key.bearer().ok_or(ScreenError { cause: "auth" })?;
            let res = this
                .client
                .post(format!("{}/v1/moderations", this.base))
                .header(header::AUTHORIZATION, auth)
                .header(header::CONTENT_TYPE, "application/json")
                .body(body)
                .send()
                .await
                .map_err(|e| err(transport_failure(&e)))?;
            if res.status() != StatusCode::OK {
                // The error body is never read or logged: it may quote the text (AC-009-65).
                return Err(err(failure_for_status(res.status().as_u16(), false)));
            }
            let bytes = read_limited(res).await.map_err(err)?;
            let value: Value = serde_json::from_slice(&bytes).map_err(|_| ScreenError { cause: "bad_response" })?;
            decide_openai(&value)
        })
    }

    fn name(&self) -> &'static str {
        "openai"
    }
}

#[cfg(test)]
mod tests;
