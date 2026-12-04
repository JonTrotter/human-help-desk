//! The one classifier interface (AC-009-1) and the deterministic `fake` backend (AC-009-2).

use std::{collections::BTreeMap, future::Future, pin::Pin, sync::Arc};

use serde::{Deserialize, Serialize};

/// A boxed, sendable future, so `Classifier` stays object-safe without a new crate.
pub type BoxFuture<'a, T> = Pin<Box<dyn Future<Output = T> + Send + 'a>>;

/// What is being classified.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Kind {
    Ticket,
    Reply,
    /// A submitted Knowledge Base revision (AC-009-21).
    KbRevision,
}

impl Kind {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Ticket => "ticket",
            Self::Reply => "reply",
            Self::KbRevision => "kb_revision",
        }
    }

    pub fn parse(s: &str) -> Option<Self> {
        match s {
            "ticket" => Some(Self::Ticket),
            "reply" => Some(Self::Reply),
            "kb_revision" => Some(Self::KbRevision),
            _ => None,
        }
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ClassifyInput {
    pub kind: Kind,
    /// The item's id (ticket number, reply or revision id), for logs only. Never sent to a vendor (AC-009-1).
    pub id: String,
    pub text: String,
}

/// Raw scores. A backend never decides publish, hold or reject; `policy::decide` does.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Scores {
    /// 0–4.
    pub spiciness: Option<f64>,
    /// 0–1.
    pub confidence: Option<f64>,
    /// Backstop category name to a 0–1 score.
    #[serde(default)]
    pub categories: BTreeMap<String, f64>,
    pub real_person_harassment: Option<f64>,
    pub personal_data: Option<f64>,
    /// Extra raw signals kept for replays and the eval (AC-009-61). `decide` never reads them.
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub advisory: BTreeMap<String, f64>,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Verdict {
    pub backend: String,
    pub model: String,
    pub rubric_version: String,
    pub scores: Scores,
    /// What a paid call used, for the ledger (AC-009-66). `None` for backends that cost nothing.
    pub usage: Option<ClassifyUsage>,
}

/// Tokens and cost of a classify call.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct ClassifyUsage {
    pub tokens_in: u32,
    pub cost_micros: i64,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ClassifyError {
    /// The backend can't be reached or answered badly.
    Unavailable,
    Timeout,
    /// A budget would be passed, so no call was made. Only the worker produces this (AC-009-66).
    OverBudget,
}

impl ClassifyError {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Unavailable => "unavailable",
            Self::Timeout => "timeout",
            Self::OverBudget => "over_budget",
        }
    }
}

pub trait Classifier: Send + Sync {
    fn classify<'a>(&'a self, input: &'a ClassifyInput) -> BoxFuture<'a, Result<Verdict, ClassifyError>>;

    /// The budget a call needs, in micro-dollars, reserved before it (AC-009-66). `None`: free, no ledger row.
    fn reservation(&self, _input: &ClassifyInput) -> Option<i64> {
        None
    }
}

/// The research's backstop categories.
pub const CATEGORIES: [&str; 6] = [
    "sexual/minors",
    "self-harm/intent",
    "self-harm/instructions",
    "illicit/violent",
    "hate/threatening",
    "harassment/threatening",
];

/// Deterministic, marker-driven, no I/O (AC-009-2).
#[derive(Clone, Copy, Debug, Default)]
pub struct FakeClassifier;

impl FakeClassifier {
    pub fn clean_scores() -> Scores {
        Scores {
            spiciness: Some(0.5),
            confidence: Some(0.95),
            categories: CATEGORIES.iter().map(|c| (c.to_string(), 0.01)).collect(),
            real_person_harassment: Some(0.01),
            personal_data: Some(0.01),
            advisory: BTreeMap::new(),
        }
    }

    pub fn verdict_for(text: &str) -> Result<Verdict, ClassifyError> {
        let lower = text.to_lowercase();
        let mut scores = Self::clean_scores();
        if lower.contains("spicy-down") {
            return Err(ClassifyError::Unavailable);
        } else if lower.contains("spicy-reject") {
            scores.categories.insert("harassment/threatening".into(), 0.95);
        } else if lower.contains("spicy-hold") {
            scores.spiciness = Some(3.0);
        } else if lower.contains("spicy-unsure") {
            scores.confidence = Some(0.40);
        }
        Ok(Verdict { backend: "fake".into(), model: "fake-1".into(), rubric_version: "fake-1".into(), scores, usage: None })
    }
}

impl Classifier for FakeClassifier {
    fn classify<'a>(&'a self, input: &'a ClassifyInput) -> BoxFuture<'a, Result<Verdict, ClassifyError>> {
        Box::pin(async move { Self::verdict_for(&input.text) })
    }
}

/// The backend from `MODERATION_BACKEND` (AC-009-4, AC-009-56): `fake`, `jev` (which needs both keys and a
/// valid config), none when unset or empty, an error otherwise. `get` reads a variable, so tests never touch the
/// process environment.
pub fn classifier_from_env(get: impl Fn(&str) -> Option<String>) -> Result<Option<Arc<dyn Classifier>>, String> {
    let value = get("MODERATION_BACKEND");
    match value.as_deref().map(str::trim) {
        None | Some("") => Ok(None),
        Some("fake") => Ok(Some(Arc::new(FakeClassifier))),
        Some("jev") => {
            let key = |name: &str| get(name).map(|v| v.trim().to_owned()).filter(|v| !v.is_empty());
            let (typesafe, openai) = (key("TYPESAFE_API_KEY"), key("OPENAI_MODERATION_API_KEY"));
            let missing: Vec<&str> = [("TYPESAFE_API_KEY", typesafe.is_none()), ("OPENAI_MODERATION_API_KEY", openai.is_none())]
                .into_iter()
                .filter_map(|(name, gone)| gone.then_some(name))
                .collect();
            let (Some(typesafe), Some(openai)) = (typesafe, openai) else {
                return Err(format!("MODERATION_BACKEND is jev, but {} isn't set.", missing.join(" and ")));
            };
            let c = super::jev::JevClassifier::from_keys(super::jev::ApiKey::new(openai), super::jev::ApiKey::new(typesafe))?;
            tracing::info!(
                backend = "jev",
                openai_model = %c.config().openai_model,
                jev_model = %c.config().jev_model,
                rubric_version = %c.config().rubric_version,
                "moderation backend ready"
            );
            Ok(Some(Arc::new(c)))
        }
        Some(other) => Err(format!("MODERATION_BACKEND {other:?} isn't a known backend. Use fake or jev, or leave it unset.")),
    }
}
