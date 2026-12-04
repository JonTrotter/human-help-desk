//! Pure-function tests for the `openrouter` adapter (AC-010-27 to AC-010-31). No HTTP here.

use super::*;
use crate::llm::{Turn, CONFIG_JSON};

pub fn fixture(name: &str) -> String {
    std::fs::read_to_string(format!("{}/src/llm/tests/fixtures/{name}", env!("CARGO_MANIFEST_DIR"))).unwrap()
}

pub fn settings() -> OpenRouterSettings {
    OpenRouterSettings::from_config(&ChatConfig::load(CONFIG_JSON, BACKEND).unwrap())
}

fn req(turns: &[(Role, &str)]) -> ChatRequest {
    ChatRequest {
        model: "openai/gpt-oss-120b".into(),
        system: "SYS".into(),
        turns: turns.iter().map(|(r, t)| Turn { role: *r, text: (*t).into() }).collect(),
        max_tokens: 300,
    }
}

/// Maps a whole body, fed in pieces of `split` bytes, the way the stream does.
pub fn map_all(body: &str, split: usize) -> Result<Vec<Step>, &'static str> {
    let (mut lines, mut state, mut out) = (SseLines::default(), MapState::default(), vec![]);
    let mut all = vec![];
    for piece in body.as_bytes().chunks(split.max(1)) {
        all.extend(lines.push(piece)?);
    }
    all.extend(lines.finish()?);
    for l in all {
        for s in map_event(&mut state, &l)? {
            let end = matches!(s, Step::Usage(_));
            out.push(s);
            if end {
                return Ok(out);
            }
        }
    }
    Err("no_usage")
}

#[test]
fn ac_010_27_request_body_is_exact() {
    let r = req(&[(Role::User, "a"), (Role::Agent, "b"), (Role::User, "c")]);
    assert_eq!(
        request_body(&r, &settings()),
        json!({
            "model": "openai/gpt-oss-120b",
            "messages": [
                { "role": "system", "content": "SYS" },
                { "role": "user", "content": "a" },
                { "role": "assistant", "content": "b" },
                { "role": "user", "content": "c" }
            ],
            "stream": true,
            "max_tokens": 800,
            "reasoning": { "effort": "low", "exclude": true },
            "provider": {
                "only": ["deepinfra", "crusoe", "coreweave", "baseten"],
                "allow_fallbacks": true,
                "require_parameters": true,
                "data_collection": "deny",
                "zdr": true,
                "max_price": { "prompt": 0.1, "completion": 0.5 }
            }
        })
    );
}

#[test]
fn ac_010_27_consecutive_user_turns_are_merged() {
    let r = req(&[(Role::User, "one"), (Role::User, "two"), (Role::Agent, "x"), (Role::User, "three"), (Role::User, "four")]);
    let body = request_body(&r, &settings());
    let roles: Vec<_> = body["messages"].as_array().unwrap().iter().map(|m| m["role"].as_str().unwrap().to_owned()).collect();
    assert_eq!(roles, ["system", "user", "assistant", "user"]);
    assert_eq!(body["messages"][1]["content"], "one\n\ntwo");
    assert_eq!(body["messages"][3]["content"], "three\n\nfour");
}

#[test]
fn ac_010_27_max_price_matches_the_ledger_prices() {
    let c = ChatConfig::load(CONFIG_JSON, BACKEND).unwrap();
    let body = request_body(&req(&[(Role::User, "a")]), &settings());
    assert_eq!(body["provider"]["max_price"]["prompt"].as_f64().unwrap() * 1e6, c.input_pico_per_token as f64);
    assert_eq!(body["provider"]["max_price"]["completion"].as_f64().unwrap() * 1e6, c.output_pico_per_token as f64);
    assert_eq!(body["max_tokens"], c.max_output_tokens + c.reasoning_allowance_tokens);
}

#[test]
fn ac_010_28_sse_maps_to_deltas_and_one_usage() {
    let steps = map_all(&fixture("openrouter-stream-ok.sse"), 4096).unwrap();
    assert_eq!(steps[0], Step::Delta("Have you tried ".into()));
    assert_eq!(steps[1], Step::Delta("turning your human off and on again?".into()));
    assert_eq!(
        steps[2],
        Step::Usage(Usage { tokens_in: 412, tokens_out: 57, reasoning_tokens: Some(40), vendor_cost_micros: Some(44), finish: Finish::Stop })
    );
    assert_eq!(steps.len(), 3);
}

#[test]
fn ac_010_28_comments_and_split_frames_are_handled() {
    let body = fixture("openrouter-stream-ok.sse");
    let whole = map_all(&body, body.len()).unwrap();
    for split in 1..=64 {
        assert_eq!(map_all(&body, split).unwrap(), whole, "split {split}");
    }
    assert_eq!(map_all(&body.replace('\n', "\r\n"), 7).unwrap(), whole, "CRLF");
}

#[test]
fn ac_010_28_reasoning_never_becomes_a_delta() {
    let steps = map_all(&fixture("openrouter-stream-ok.sse"), 4096).unwrap();
    assert!(steps.iter().all(|s| !matches!(s, Step::Delta(d) if d.contains("The bot wants help"))));
    let mut st = MapState::default();
    let only_reasoning = r#"data: {"choices":[{"delta":{"reasoning":"secret","reasoning_details":[{"text":"x"}]}}]}"#;
    assert_eq!(map_event(&mut st, only_reasoning).unwrap(), vec![]);
}

#[test]
fn ac_010_28_finish_reasons_map() {
    let steps = map_all(&fixture("openrouter-stream-length.sse"), 13).unwrap();
    assert!(matches!(steps.last(), Some(Step::Usage(Usage { finish: Finish::Length, tokens_out: 800, .. }))));
    let mut st = MapState { saw_content: true, ..Default::default() };
    assert_eq!(map_event(&mut st, r#"data: {"choices":[{"delta":{},"finish_reason":"content_filter"}]}"#), Err("content_filter"));
    assert_eq!(map_event(&mut st, r#"data: {"choices":[{"delta":{},"finish_reason":"error"}]}"#), Err("upstream"));
    assert_eq!(map_event(&mut st, "data: not json"), Err("bad_response"));
    assert_eq!(map_event(&mut st, "event: message"), Ok(vec![]));
}

#[test]
fn ac_010_28_midstream_error_is_unavailable() {
    assert_eq!(map_all(&fixture("openrouter-stream-midstream-error.sse"), 9), Err("upstream"));
    let mut st = MapState::default();
    assert_eq!(map_event(&mut st, r#"data: {"error":{"code":502},"choices":[{"delta":{"content":"x"}}]}"#), Err("upstream"));
}

#[test]
fn ac_010_28_missing_usage_is_unavailable() {
    let body = fixture("openrouter-stream-ok.sse");
    let without_usage: String = body.lines().filter(|l| !l.contains("\"usage\"")).map(|l| format!("{l}\n")).collect();
    assert_eq!(map_all(&without_usage, 50), Err("no_usage"));
    let cut: String = body.lines().take(7).map(|l| format!("{l}\n")).collect();
    assert_eq!(map_all(&cut, 50), Err("no_usage"), "the body ends without usage or [DONE]");
}

#[test]
fn ac_010_28_reasoning_only_is_an_empty_reply() {
    assert_eq!(map_all(&fixture("openrouter-stream-reasoning-only.sse"), 11), Err("empty_reply"));
}

#[test]
fn ac_010_29_controls_and_bidi_are_dropped() {
    let dirty = "a\u{0}b\u{7}c\td\re\nf\u{1b}[31mg\u{202E}h\u{2066}i\u{2069}j\u{200E}k\u{200F}l\u{061C}m\u{202A}n\u{9F}o";
    assert_eq!(clean_delta(dirty), "abcde\nf[31mghijklmno");
    assert_eq!(clean_delta("Plain text, “quotes”, émoji 🙂 and <b>markup</b>."), "Plain text, “quotes”, émoji 🙂 and <b>markup</b>.");
    let mut st = MapState::default();
    assert_eq!(map_event(&mut st, "data: {\"choices\":[{\"delta\":{\"content\":\"\\u202e\\u0000\"}}]}").unwrap(), vec![], "nothing left: skipped");
    assert!(!st.saw_content);
}

#[test]
fn ac_010_30_oversized_lines_and_bodies_end_the_stream() {
    let mut l = SseLines::default();
    assert_eq!(l.push(&vec![b'a'; MAX_LINE_BYTES + 1]), Err("bad_response"));
    let mut l = SseLines::default();
    let line = format!("{}\n", "a".repeat(1000));
    let mut result = Ok(vec![]);
    for _ in 0..=(MAX_BODY_BYTES / line.len()) {
        result = l.push(line.as_bytes());
        if result.is_err() {
            break;
        }
    }
    assert_eq!(result, Err("bad_response"));
}

#[test]
fn ac_010_31_each_status_maps_to_its_error() {
    for (status, want) in [
        (200, None),
        (401, Some((LlmError::Unavailable, "auth"))),
        (402, Some((LlmError::Unavailable, "out_of_credits"))),
        (403, Some((LlmError::Unavailable, "forbidden"))),
        (408, Some((LlmError::Timeout, "timeout"))),
        (429, Some((LlmError::RateLimited, "rate_limited"))),
        (500, Some((LlmError::Unavailable, "upstream"))),
        (502, Some((LlmError::Unavailable, "upstream"))),
        (503, Some((LlmError::Unavailable, "no_host"))),
        (301, Some((LlmError::Unavailable, "redirect"))),
        (400, Some((LlmError::Unavailable, "rejected_request"))),
        (404, Some((LlmError::Unavailable, "rejected_request"))),
    ] {
        assert_eq!(failure_for_status(status), want, "{status}");
    }
}

#[test]
fn ac_010_30_base_url_is_a_fixed_https_constant() {
    assert_eq!(BASE_URL, "https://openrouter.ai/api/v1");
    let p = OpenRouterProvider::new(ApiKey::new("sk-or-x"), settings()).unwrap();
    assert_eq!(p.base_url(), BASE_URL);
    assert!(!format!("{p:?}").contains("sk-or-x"));
    // No environment override exists: the only constructor that takes a base is the test one.
    std::env::set_var("OPENROUTER_BASE_URL", "http://evil.test");
    assert_eq!(OpenRouterProvider::new(ApiKey::new("k"), settings()).unwrap().base_url(), BASE_URL);
}

#[test]
fn ac_010_30_with_endpoint_allows_only_loopback_http() {
    for (base, ok) in [("http://127.0.0.1:9", true), ("https://example.test", true), ("http://example.test", false), ("http://10.0.0.1:80", false), ("http://localhost:1", false)] {
        assert_eq!(OpenRouterProvider::with_endpoint(base, ApiKey::new("k"), settings()).is_ok(), ok, "{base}");
    }
}
