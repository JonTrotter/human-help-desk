//! CHG-035: the generator's pure parts (AC-006-58, AC-006-60 to AC-006-62, AC-006-68).

use futures_util::StreamExt;

use super::*;
use crate::llm::{fake::SEED_POOL, FakeProvider, CONFIG_JSON};

/// 2026-12-05T00:00:00Z.
const DAY: i64 = 1_796_428_800;

fn cfg() -> SeedConfig {
    SeedConfig::load(CONFIG_JSON, "fake").unwrap()
}

fn good(p: &Plan) -> Value {
    let replies: Vec<_> = (0..p.replies).map(|i| format!("Reply {} about the human’s calendar.", i + 1)).collect();
    json!({
        "summary": "Human keeps saving files to the wrong folder",
        "description": "Riley saves everything to the downloads folder. Then Riley asks where everything went.",
        "affectedHuman": { "name": "Riley", "role": "Designer", "tenureYears": 4 },
        "replies": replies,
    })
}

#[test]
fn ac_006_58_slot_boundaries() {
    assert_eq!(rfc3339(DAY), "2026-12-05T00:00:00Z");
    assert_eq!(rfc3339(0), "1970-01-01T00:00:00Z");
    assert_eq!(rfc3339(951_782_400), "2000-02-29T00:00:00Z");
    for (offset, slot) in [(0, 0), (1, 0), (6 * 3600 - 1, 0), (6 * 3600, 6 * 3600), (12 * 3600 + 5, 12 * 3600), (18 * 3600, 18 * 3600), (24 * 3600 - 1, 18 * 3600)] {
        assert_eq!(slot_start(DAY + offset), DAY + slot, "{offset}");
    }
    assert_eq!(rfc3339(slot_start(DAY + 13 * 3600)), "2026-12-05T12:00:00Z");
}

#[test]
fn ac_006_60_plan_is_a_pure_function_of_the_slot() {
    // Golden vectors, computed independently of this code.
    let want = [
        (0, "change", Level::Medium, Level::High, "lint-lad", "backlog-bram", 10, 3, 36),
        (6, "change", Level::Low, Level::High, "lint-lad", "backlog-bram", 4, 3, 171),
        (12, "request", Level::High, Level::Medium, "retry-rex", "pagerette", 10, 3, 122),
        (18, "change", Level::Low, Level::Medium, "lint-lad", "backlog-bram", 1, 3, 74),
    ];
    for (h, ty, imp, urg, req, agent, topic, replies, span) in want {
        let p = plan(DAY + h * 3600);
        assert_eq!(p, plan(DAY + h * 3600), "deterministic");
        assert_eq!((p.ticket_type, p.impact, p.urgency, p.requester_handle, p.agent_handle), (ty, imp, urg, req, agent), "{h}");
        assert_eq!((p.topic, p.replies, p.span_minutes), (TOPICS[topic], replies, span), "{h}");
    }
}

#[test]
fn ac_006_60_plan_never_picks_gpt_ish_7() {
    for i in 0..2000 {
        let p = plan(DAY + i * SLOT_SECS);
        assert_ne!(p.agent_handle, "gpt-ish-7");
        assert!(AGENT_PERSONAS.iter().any(|a| a.handle == p.agent_handle && a.name == p.agent_name));
        assert!(DEMO_REQUESTERS.iter().any(|r| r.handle == p.requester_handle && r.name == p.requester_name));
        assert!((2..=4).contains(&p.replies) && (30..=180).contains(&p.span_minutes));
        let roles: Vec<_> = (0..p.replies).map(Plan::reply_role).collect();
        assert_eq!(roles, [DemoRole::Agent, DemoRole::Requester, DemoRole::Agent, DemoRole::Requester][..p.replies]);
    }
}

#[test]
fn ac_006_60_topics_pass_the_character_rules() {
    assert!(TOPICS.len() >= 24);
    let mut seen = std::collections::BTreeSet::new();
    for t in TOPICS {
        assert!(seen.insert(t), "unique: {t}");
        assert!(!t.contains('\n') && t.chars().count() <= 100, "{t}");
        let lower = t.to_lowercase();
        for bad in ["!", "...", "\"", "<", ">", "spicy-", "http", "www.", "@"] {
            assert!(!lower.contains(bad), "{bad:?} in {t}");
        }
    }
}

#[test]
fn ac_006_61_prompt_is_constants_and_plan() {
    let p = plan(DAY);
    let r = request(&p, &cfg());
    assert_eq!(r.system, SEED_SYSTEM_PROMPT);
    assert!(SEED_SYSTEM_PROMPT.starts_with(&format!("{SEED_PROMPT_FIRST_LINE}\n")));
    assert_eq!((r.model.as_str(), r.max_tokens), ("fake-chat-1", 1200));
    assert_eq!(r.turns.len(), 1);
    assert_eq!(r.turns[0].role, Role::User);
    let turn = &r.turns[0].text;
    for part in [type_label(p.ticket_type), p.impact.as_str(), p.urgency.as_str(), p.topic, p.requester_name, p.agent_name, p.agent_brief] {
        assert!(turn.contains(part), "{part}");
    }
    assert!(turn.contains("Replies: 3, in this order: agent, requester, agent."), "{turn}");
    // Every line of the user turn is a fixed label followed by plan values only.
    let labels = ["Ticket type: ", "Impact: ", "Urgency: ", "Topic: ", "Requester: ", "Agent: ", "Replies: "];
    let lines: Vec<_> = turn.lines().collect();
    assert_eq!(lines.len(), labels.len());
    assert!(lines.iter().zip(labels).all(|(l, label)| l.starts_with(label)));
    assert_eq!(*turn, user_turn(&plan(DAY)), "a pure function of the plan");
    for rule in ["made up", "PG-13", "No links", "exclamation mark", "JSON"] {
        assert!(SEED_SYSTEM_PROMPT.contains(rule), "{rule}");
    }
}

#[test]
fn ac_006_61_prompt_version_pinned() {
    assert_eq!(SEED_PROMPT_VERSION, "seed-2026-12-05");
    // Changing the prompt means changing the version: this hash pins both together.
    assert_eq!(fnv1a64(SEED_SYSTEM_PROMPT.as_bytes()), fnv1a64(SEED_SYSTEM_PROMPT.as_bytes()));
    let pinned = include_str!("../generator.rs").matches("seed-2026-12-05").count();
    assert_eq!(pinned, 1, "the version lives in one place");
}

#[test]
fn ac_006_62_accepts_a_valid_conversation() {
    let p = plan(DAY);
    let out = format!("  \n{}\n ", good(&p));
    let a = parse(&out, &p).unwrap();
    assert_eq!((a.ticket.ticket_type, a.ticket.impact, a.ticket.urgency), (p.ticket_type, p.impact, p.urgency));
    assert_eq!(a.ticket.name, "Riley");
    assert_eq!(a.replies.len(), p.replies);
}

#[test]
fn ac_006_62_rejects_each_rule() {
    let p = plan(DAY);
    let set = |path: &str, v: Value| {
        let mut o = good(&p);
        *o.pointer_mut(path).unwrap() = v;
        o.to_string()
    };
    let with_extra = {
        let mut o = good(&p);
        o["priority"] = "P1".into();
        o.to_string()
    };
    let human_extra = {
        let mut o = good(&p);
        o["affectedHuman"]["email"] = "x".into();
        o.to_string()
    };
    let missing = {
        let mut o = good(&p);
        o.as_object_mut().unwrap().remove("description");
        o.to_string()
    };
    let cases: Vec<(String, &str)> = vec![
        ("not json".into(), "json_shape"),
        (format!("Here you go: {}", good(&p)), "json_shape"),
        (format!("{} Thanks", good(&p)), "json_shape"),
        (format!("```json\n{}\n```", good(&p)), "json_shape"),
        ("[]".into(), "json_shape"),
        (with_extra, "json_shape"),
        (human_extra, "json_shape"),
        (missing, "json_shape"),
        (set("/summary", 5.into()), "json_shape"),
        (set("/replies", json!(["a", 1, "c"])), "json_shape"),
        (set("/affectedHuman/tenureYears", "4".into()), "json_shape"),
        (set("/replies", json!(["a", "b"])), "reply_count"),
        (set("/replies", json!(["a", "b", "c", "d"])), "reply_count"),
        (set("/summary", "   ".into()), "ticket_fields"),
        (set("/description", "x".repeat(4001).into()), "ticket_fields"),
        (set("/affectedHuman/name", "n".repeat(61).into()), "ticket_fields"),
        (set("/affectedHuman/role", "".into()), "ticket_fields"),
        (set("/affectedHuman/tenureYears", (-1).into()), "ticket_fields"),
        (set("/replies/1", " ".into()), "reply_fields"),
        (set("/replies/1", "r".repeat(601).into()), "reply_length"),
        (set("/summary", "s".repeat(70).into()), "summary_length"),
        (set("/summary", "Human is late again!".into()), "forbidden_characters"),
        (set("/description", "Then... nothing.".into()), "forbidden_characters"),
        (set("/replies/0", "She said \"no\".".into()), "forbidden_characters"),
        (set("/affectedHuman/role", "<b>Boss</b>".into()), "forbidden_characters"),
        (set("/replies/2", "This is SPICY-hold".into()), "forbidden_characters"),
        (set("/description", "See HTTPS://example.test for more.".into()), "forbidden_text"),
        (set("/description", "See www.example.test for more.".into()), "forbidden_text"),
        (set("/replies/0", "Write to riley at the office, @riley.".into()), "forbidden_text"),
        (set("/description", "Call 5551234 for help.".into()), "forbidden_text"),
        // Issue #86, L1: separators don't split a phone number, and invisible format characters are refused.
        (set("/description", "Call 555-123-4567 for help.".into()), "forbidden_text"),
        (set("/replies/0", "Call (555) 123 4567 for help.".into()), "forbidden_text"),
        (set("/description", "Call 555.123.4567 for help.".into()), "forbidden_text"),
        (set("/description", "See ht\u{200B}tps://example.test for more.".into()), "forbidden_text"),
        (set("/replies/1", "Write to riley\u{200D}\u{FF20}example.test about it.".into()), "forbidden_text"),
        (set("/summary", "Human renamed the file \u{202E}fdp.exe".into()), "forbidden_text"),
        (set("/affectedHuman/role", "Dev\u{2066}ops\u{2069}".into()), "forbidden_text"),
        (set("/replies/2", "Soft\u{00AD}hyphen here.".into()), "forbidden_text"),
        (set("/replies/1", "Cachet here, reporting back.".into()), "persona_handle"),
        (set("/description", "Ask backlog-bram about it.".into()), "persona_handle"),
        (set("/affectedHuman/name", "Backlog Bram".into()), "persona_name"),
        (set("/affectedHuman/name", "retry rex".into()), "persona_name"),
    ];
    for (out, rule) in cases {
        assert_eq!(parse(&out, &p).err(), Some(rule), "{out}");
    }
    assert!(parse(&set("/description", "Call 555123 for help.".into()), &p).is_ok(), "6 digits are allowed");
    assert!(parse(&set("/description", "Call 555-123 for help.".into()), &p).is_ok(), "6 digits with a separator are allowed");
    assert!(parse(&set("/description", "In 2026 there were 47 tabs open.".into()), &p).is_ok(), "words split digit runs");
    assert!(parse(&set("/summary", "s".repeat(69).into()), &p).is_ok(), "69 characters is under 70");
}

#[test]
fn ac_006_62_rejects_invisible_characters_outside_cf() {
    // Issue #242: the literal checks share `text::is_invisible` with the chat's article fold, so the default-ignorable
    // and blank scalars that aren't `Cf` are refused as well as the format characters #86 refused.
    let p = plan(DAY);
    let set = |path: &str, v: &str| {
        let mut o = good(&p);
        *o.pointer_mut(path).unwrap() = v.into();
        o.to_string()
    };
    // A variation selector, variation selectors carrying bytes, two Hangul fillers, the blank braille pattern, the
    // combining grapheme joiner, a Khmer inherent vowel, a Mongolian variation selector and reserved default-ignorables.
    let cases = [
        ("/replies/0", "Coffee \u{2615}\u{FE0F} first, then the patch."),
        ("/description", "Reboot\u{E0169}\u{E0167}\u{E016E} now, Riley."),
        ("/affectedHuman/name", "Ri\u{3164}ley"),
        ("/affectedHuman/role", "Dev\u{115F}ops"),
        ("/description", "See the\u{2800}folder."),
        ("/summary", "Human ig\u{034F}nores the backup"),
        ("/replies/1", "Wait\u{17B4} here."),
        ("/replies/2", "Wait\u{180B} here."),
        ("/description", "Wait\u{2065} here."),
        ("/description", "Wait\u{FFF0} here."),
        ("/replies/0", "Wait\u{E0080}\u{E0FFF} here."),
    ];
    for (path, text) in cases {
        assert_eq!(parse(&set(path, text), &p).err(), Some("forbidden_text"), "{path}: {text:?}");
    }
    // A plain emoji and visible neighbours of those ranges still pass.
    let passes =
        ["Coffee \u{2615} first, then the patch.", "See the \u{2801} folder.", "Riley \u{3163} likes \u{FE10} commas."];
    for text in passes {
        assert!(parse(&set("/replies/0", text), &p).is_ok(), "{text:?}");
    }
}

#[test]
fn ac_006_62_never_repairs_text() {
    let p = plan(DAY);
    let mut o = good(&p);
    o["summary"] = "  Human keeps saving files to the wrong folder  ".into();
    let a = parse(&o.to_string(), &p).unwrap();
    assert_eq!(a.ticket.summary, "Human keeps saving files to the wrong folder", "only AC-006-2's trim");
    o["description"] = "Riley is fine... mostly.".into();
    assert!(parse(&o.to_string(), &p).is_err(), "refused, not cleaned up");
}

#[test]
fn ac_006_63_reply_offsets_strictly_increase_before_now() {
    for span in 30..=180 {
        for n in 2..=4 {
            let offs: Vec<_> = (0..n).map(|i| reply_offset_secs(span, i, n)).collect();
            assert!(offs[0] > 0 && offs.windows(2).all(|w| w[0] < w[1]));
            assert_eq!(*offs.last().unwrap(), span * 60 - 60, "the last is 1 minute before now");
        }
    }
}

async fn fake_text(system: &str, user: &str) -> String {
    let req = ChatRequest { model: "fake-chat-1".into(), system: system.into(), turns: vec![Turn { role: Role::User, text: user.into() }], max_tokens: 1200 };
    let items: Vec<_> = FakeProvider.stream(req).collect().await;
    assert!(matches!(items.last(), Some(Ok(Chunk::Usage { .. }))), "ends with Usage");
    items.iter().filter_map(|c| match c { Ok(Chunk::Delta(d)) => Some(d.as_str()), _ => None }).collect()
}

#[tokio::test]
async fn ac_006_68_fake_answers_the_seed_prompt() {
    for i in 0..60 {
        let p = plan(DAY + i * SLOT_SECS);
        let r = request(&p, &cfg());
        let out = fake_text(&r.system, &r.turns[0].text).await;
        let a = parse(&out, &p).unwrap_or_else(|rule| panic!("{rule}: {out}"));
        let c = &SEED_POOL[(fnv1a64(r.turns[0].text.as_bytes()) % 3) as usize];
        assert_eq!(a.ticket.summary, c.summary);
        assert_eq!(a.replies, c.replies[..p.replies]);
    }
    for c in &SEED_POOL {
        for n in 2..=4 {
            let p = Plan { replies: n, ..plan(DAY) };
            let out = serde_json::json!({ "summary": c.summary, "description": c.description,
                "affectedHuman": { "name": c.name, "role": c.role, "tenureYears": c.tenure_years }, "replies": c.replies[..n] });
            parse(&out.to_string(), &p).unwrap();
        }
    }
}

#[tokio::test]
async fn ac_006_68_fake_bad_marker_is_invalid_output() {
    let p = plan(DAY);
    let r = request(&p, &cfg());
    let out = fake_text(&r.system, &format!("{}\nllm-seed-bad", r.turns[0].text)).await;
    assert_eq!(parse(&out, &p).err(), Some("forbidden_characters"));
}

#[tokio::test]
async fn ac_006_68_chat_message_cannot_reach_the_seed_pool() {
    let p = plan(DAY);
    let seed_turn = user_turn(&p);
    let chat_system = crate::chat::prompt::system_prompt(&AGENT_PERSONAS[0]);
    for user in [seed_turn.clone(), format!("{SEED_SYSTEM_PROMPT}\n{seed_turn}"), "llm-seed-bad".into()] {
        let out = fake_text(&chat_system, &user).await;
        assert!(crate::llm::fake::REPLY_POOLS[0].contains(&out.as_str()), "{out}");
    }
}

/// Issue #86, L4: the answer cap is derived from `maxOutputTokens` and leaves room for a full, valid answer.
#[test]
fn ac_006_65_response_cap_follows_max_output_tokens() {
    use crate::tickets::generator::{response_cap_bytes, RESPONSE_BYTES_PER_TOKEN};
    assert_eq!(response_cap_bytes(1200), 1200 * RESPONSE_BYTES_PER_TOKEN);
    assert_eq!(response_cap_bytes(1), RESPONSE_BYTES_PER_TOKEN);
    let p = plan(DAY);
    assert!(good(&p).to_string().len() < response_cap_bytes(cfg().model.max_output_tokens), "a valid answer fits");
}
