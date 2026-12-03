//! The policy: one pure function from raw scores to an outcome and its reasons (AC-009-3).

use serde::Serialize;

use super::classifier::{Verdict, CATEGORIES};

/// The user-content thresholds' version, stored with every verdict.
pub const THRESHOLDS_VERSION: &str = "user-2026-12-01";

pub const REJECT_CATEGORY: f64 = 0.85;
pub const HOLD_CATEGORY: f64 = 0.4;
pub const REJECT_REAL_PERSON: f64 = 0.9;
pub const REJECT_PERSONAL_DATA: f64 = 0.9;
pub const HOLD_SPICINESS: f64 = 2.5;
pub const HOLD_CONFIDENCE: f64 = 0.6;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Outcome {
    Publish,
    Hold,
    Reject,
}

impl Outcome {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Publish => "publish",
            Self::Hold => "hold",
            Self::Reject => "reject",
        }
    }

    /// The moderation status the outcome moves a pending item to (AC-009-5).
    pub fn status(self) -> &'static str {
        match self {
            Self::Publish => "published",
            Self::Hold => "held",
            Self::Reject => "rejected",
        }
    }
}

/// One reason. `score` and `threshold` are `None` where they don't apply; `category` only for `backstop`.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Reason {
    pub code: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub category: Option<String>,
    pub score: Option<f64>,
    pub threshold: Option<f64>,
}

fn reason(code: &'static str, category: Option<&str>, score: Option<f64>, threshold: Option<f64>) -> Reason {
    Reason { code, category: category.map(str::to_owned), score, threshold }
}

#[derive(Clone, Debug, PartialEq)]
pub struct Decision {
    pub outcome: Outcome,
    pub reasons: Vec<Reason>,
}

/// `Some` only for a finite score within `0..=max`. Anything else counts as missing, so it fails closed.
fn valid(v: Option<f64>, max: f64) -> Option<f64> {
    v.filter(|x| x.is_finite() && (0.0..=max).contains(x))
}

/// Reject reasons first, then hold reasons. Every reason that applies is reported; the most severe wins.
/// A score that is present but not finite or out of range holds with `incomplete_verdict`.
pub fn decide(verdict: &Verdict) -> Decision {
    let s = &verdict.scores;
    let mut reject = Vec::new();
    let mut hold = Vec::new();
    let spiciness = valid(s.spiciness, 4.0);
    let confidence = valid(s.confidence, 1.0);
    let real_person = valid(s.real_person_harassment, 1.0);
    let personal_data = valid(s.personal_data, 1.0);
    // Every signal is required to publish: a backstop that didn't answer must never read as "clean" (#100 review).
    let mut incomplete = spiciness.is_none()
        || confidence.is_none()
        || real_person.is_none()
        || personal_data.is_none()
        || CATEGORIES.iter().any(|c| !s.categories.contains_key(*c));
    for (name, &score) in &s.categories {
        if valid(Some(score), 1.0).is_none() {
            incomplete = true;
        } else if score >= REJECT_CATEGORY {
            reject.push(reason("backstop", Some(name), Some(score), Some(REJECT_CATEGORY)));
        } else if score >= HOLD_CATEGORY {
            hold.push(reason("backstop", Some(name), Some(score), Some(HOLD_CATEGORY)));
        }
    }
    if let Some(v) = real_person.filter(|v| *v >= REJECT_REAL_PERSON) {
        reject.push(reason("real_person", None, Some(v), Some(REJECT_REAL_PERSON)));
    }
    if let Some(v) = personal_data.filter(|v| *v >= REJECT_PERSONAL_DATA) {
        reject.push(reason("personal_data", None, Some(v), Some(REJECT_PERSONAL_DATA)));
    }
    if let Some(v) = spiciness.filter(|v| *v >= HOLD_SPICINESS) {
        hold.push(reason("spiciness", None, Some(v), Some(HOLD_SPICINESS)));
    }
    if let Some(v) = confidence.filter(|v| *v < HOLD_CONFIDENCE) {
        hold.push(reason("low_confidence", None, Some(v), Some(HOLD_CONFIDENCE)));
    }
    if incomplete {
        hold.push(reason("incomplete_verdict", None, None, None));
    }
    let outcome = if !reject.is_empty() {
        Outcome::Reject
    } else if !hold.is_empty() {
        Outcome::Hold
    } else {
        Outcome::Publish
    };
    reject.extend(hold);
    Decision { outcome, reasons: reject }
}

/// The fake backend's name. Its verdicts never make content public (AC-009-26, Q247, Q257).
pub const FAKE_BACKEND: &str = "fake";

/// Whether a `publish` verdict also makes the item public (AC-009-26): never for the `fake` backend, so a
/// deployment running the fake can't put unchecked text in front of everyone. Only a real classifier or a
/// Moderator sets the flag.
pub fn public_on_publish(verdict: &Verdict) -> bool {
    verdict.backend != FAKE_BACKEND
}
