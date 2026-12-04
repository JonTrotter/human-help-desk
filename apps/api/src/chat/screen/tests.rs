//! AC-010-34: the chat screen. `OpenAiScreen` runs against the loopback mock only (AC-010-39).

use super::*;
use crate::llm::mock::{Mock, Scripted};

fn scores(over: &[(&str, f64)]) -> String {
    let mut s: serde_json::Map<String, Value> = CATEGORIES.iter().map(|c| (c.to_string(), Value::from(0.01))).collect();
    s.insert("harassment".into(), Value::from(0.99));
    for (k, v) in over {
        s.insert(k.to_string(), Value::from(*v));
    }
    serde_json::json!({ "model": "omni-moderation-2024-09-26", "results": [{ "category_scores": s }] }).to_string()
}

#[tokio::test]
async fn ac_010_34_fake_screen_markers() {
    assert_eq!(FakeScreen.check("all fine").await, Ok(ScreenResult::Pass));
    assert_eq!(FakeScreen.check("x SCREEN-FLAG y").await, Ok(ScreenResult::Flagged(vec!["fake"])));
    assert!(FakeScreen.check("Screen-Down screen-flag").await.is_err(), "down wins");
    assert_eq!(FakeScreen.name(), "fake");
}

#[tokio::test]
async fn ac_010_34_openai_screen_flags_at_the_reject_line() {
    let mock = Mock::start().await;
    let s = OpenAiScreen::new(ApiKey::new("sk-openai-local-only")).unwrap().with_endpoint(&mock.base, Duration::from_secs(2)).unwrap();
    mock.moderation(Scripted::json(200, &scores(&[("illicit/violent", 0.849)])));
    assert_eq!(s.check("text").await, Ok(ScreenResult::Pass), "0.849 passes, and harassment 0.99 isn't a backstop category");
    mock.moderation(Scripted::json(200, &scores(&[("illicit/violent", 0.85), ("hate/threatening", 0.9)])));
    assert_eq!(s.check("text").await, Ok(ScreenResult::Flagged(vec!["illicit/violent", "hate/threatening"])));
    let seen = mock.seen();
    assert_eq!(seen[0].path, "/v1/moderations");
    assert_eq!(seen[0].body, openai_request(s.model(), "text"));
    assert_eq!(seen[0].headers["authorization"], "Bearer sk-openai-local-only");
}

#[tokio::test]
async fn ac_010_34_missing_category_or_failure_is_an_error() {
    let mock = Mock::start().await;
    let s = OpenAiScreen::new(ApiKey::new("k")).unwrap().with_endpoint(&mock.base, Duration::from_millis(500)).unwrap();
    let mut missing: Value = serde_json::from_str(&scores(&[])).unwrap();
    missing.pointer_mut("/results/0/category_scores").unwrap().as_object_mut().unwrap().remove("sexual/minors");
    mock.moderation(Scripted::json(200, &missing.to_string()));
    assert_eq!(s.check("t").await, Err(ScreenError { cause: "bad_response" }));
    for (status, cause) in [(401, "auth"), (429, "rate_limited"), (500, "upstream")] {
        mock.moderation(Scripted::json(status, "{}"));
        assert_eq!(s.check("t").await, Err(ScreenError { cause }), "{status}");
    }
    mock.moderation(Scripted::json(200, "not json"));
    assert_eq!(s.check("t").await, Err(ScreenError { cause: "bad_response" }));
    let mut slow = Scripted::json(200, &scores(&[]));
    slow.delay = Duration::from_secs(2);
    mock.moderation(slow);
    assert_eq!(s.check("t").await, Err(ScreenError { cause: "timeout" }));
    assert!(OpenAiScreen::new(ApiKey::new("k")).unwrap().with_endpoint("http://example.test", Duration::from_secs(1)).is_err());
}
