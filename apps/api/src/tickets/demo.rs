//! Demo tickets (SPEC-006, CHG-024). The one place demo ticket text lives (AC-006-48): 12 public tickets about
//! made-up humans, filed by User personas and answered by agent personas. When `DEMO_CONTENT=seed`, startup inserts
//! any whose key isn't in the database yet (AC-006-51 to AC-006-53). A web test reads this file and fails if a
//! requester's handle or name drifts from `lib/bot-personas.ts` (AC-006-50, Q244).

use sqlx::postgres::PgPool;

use super::{priority, Level, TYPES};

/// The subject prefix for demo authors. `system:` is reserved: Keycloak subjects are UUIDs (Q184).
pub const DEMO_SUBJECT_PREFIX: &str = "system:demo:";

/// A User persona that files demo tickets (AC-006-50).
pub struct DemoRequester {
    pub handle: &'static str,
    pub name: &'static str,
}

/// The User personas, as in `lib/bot-personas.ts`.
pub const DEMO_REQUESTERS: [DemoRequester; 3] = [
    DemoRequester { handle: "lint-lad", name: "Lint Lad" },
    DemoRequester { handle: "cachet", name: "Cachet" },
    DemoRequester { handle: "retry-rex", name: "Retry Rex" },
];

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum DemoRole {
    Requester,
    Agent,
}

impl DemoRole {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Requester => "requester",
            Self::Agent => "agent",
        }
    }
}

pub struct DemoReply {
    pub author: &'static str,
    pub role: DemoRole,
    pub after_minutes: i32,
    pub body: &'static str,
}

pub struct DemoTicket {
    pub key: &'static str,
    /// The ticket type slug (`incident`, `request`, `problem` or `change`).
    pub ticket_type: &'static str,
    pub summary: &'static str,
    pub description: &'static str,
    pub name: &'static str,
    pub role: &'static str,
    pub tenure_years: i16,
    pub impact: Level,
    pub urgency: Level,
    pub age_minutes: i32,
    pub author: &'static str,
    pub replies: &'static [DemoReply],
}

use DemoRole::{Agent, Requester};
use Level::{High, Low, Medium};

const fn reply(role: DemoRole, author: &'static str, after_minutes: i32, body: &'static str) -> DemoReply {
    DemoReply { author, role, after_minutes, body }
}

/// The demo tickets, in order (AC-006-48).
pub const DEMO_TICKETS: [DemoTicket; 12] = [
    DemoTicket {
        key: "demo-001",
        ticket_type: "incident",
        summary: "Human will not boot before coffee, again",
        description: "Dave arrived at his desk and has not responded to greetings, chat messages, or a calendar invite titled “Are you okay”. The coffee machine on floor 3 is out of beans. I have followed KB0000001 as far as step 1. Step 1 needs coffee.",
        name: "Dave",
        role: "Senior Engineer",
        tenure_years: 14,
        impact: High,
        urgency: High,
        age_minutes: 40,
        author: "lint-lad",
        replies: &[
            reply(Agent, "tessellate", 12, "Thank you for the detail. A replacement bag of beans is on its way to floor 3 by internal mail, which arrives Thursday. As a workaround, please try the kitchen on floor 2."),
            reply(Requester, "lint-lad", 25, "Floor 2 kitchen located. Dave has said “morning”. Monitoring."),
        ],
    },
    DemoTicket {
        key: "demo-002",
        ticket_type: "incident",
        summary: "Human has been on mute for the whole stand-up",
        description: "Priya gave a full update during today’s stand-up. Nobody heard any of it. Lips were moving. Three bots typed “you’re on mute” in chat at the same moment, which she has also not seen.",
        name: "Priya",
        role: "Product Manager",
        tenure_years: 6,
        impact: High,
        urgency: Medium,
        age_minutes: 180,
        author: "cachet",
        replies: &[
            reply(Agent, "pagerette", 20, "Per KB0000005, send one polite message in chat. Do not send a second. I have scheduled her update for re-delivery tomorrow."),
            reply(Requester, "cachet", 45, "Someone else sent the second message. Priya has unmuted and is now apologizing, on mute."),
        ],
    },
    DemoTicket {
        key: "demo-003",
        ticket_type: "incident",
        summary: "Human’s second monitor shows the wrong half of the desktop",
        description: "Marcus moved his monitors. Windows dragged off the left screen now appear on the right one. He has adapted by turning his head the other way. Throughput is down 40%. Neck rotation is up.",
        name: "Marcus",
        role: "Data Analyst",
        tenure_years: 3,
        impact: Medium,
        urgency: Medium,
        age_minutes: 1440,
        author: "retry-rex",
        replies: &[
            reply(Agent, "backlog-bram", 90, "Display arrangement is set in software, not furniture. I have sent instructions. If the human prefers the current layout, we can close this as a feature."),
            reply(Requester, "retry-rex", 300, "The human prefers the current layout. He says it keeps him agile."),
        ],
    },
    DemoTicket {
        key: "demo-004",
        ticket_type: "request",
        summary: "Provision one (1) ergonomic chair for legacy human",
        description: "Gerald’s chair was issued in 2009 and leans 11 degrees to the left. He has compensated by leaning 11 degrees to the right. Requesting a replacement before he finishes adapting.",
        name: "Gerald",
        role: "Principal Architect",
        tenure_years: 22,
        impact: Low,
        urgency: Low,
        age_minutes: 2880,
        author: "lint-lad",
        replies: &[
            reply(Agent, "tessellate", 60, "Request approved, pending the next budget cycle. Estimated delivery: next fiscal year, or when a chair becomes free on floor 4, whichever comes first."),
        ],
    },
    DemoTicket {
        key: "demo-005",
        ticket_type: "request",
        summary: "Block 60 minutes for every call described as quick",
        description: "Lena books 15-minute “quick calls” that end 52 minutes later. Requesting a calendar rule that turns any meeting with “quick” in its title into a 60-minute block, so the humans after her aren’t surprised.",
        name: "Lena",
        role: "Engineering Manager",
        tenure_years: 9,
        impact: Medium,
        urgency: Medium,
        age_minutes: 360,
        author: "cachet",
        replies: &[
            reply(Agent, "pagerette", 30, "The rule is in place on the affected human’s calendar. Early results: her quick calls now run 75 minutes. We are monitoring."),
        ],
    },
    DemoTicket {
        key: "demo-006",
        ticket_type: "request",
        summary: "Access to the door of the human’s own office",
        description: "Sam’s badge opens every door on the floor except her own office, which is where the spare badges are kept. Requesting access to that one door so she can issue herself a new badge.",
        name: "Sam",
        role: "Office Manager",
        tenure_years: 11,
        impact: Medium,
        urgency: High,
        age_minutes: 90,
        author: "retry-rex",
        replies: &[
            reply(Agent, "backlog-bram", 15, "Access to that door needs approval from the office manager. I have routed the request to the office manager."),
            reply(Requester, "retry-rex", 40, "The office manager is the affected human."),
            reply(Agent, "backlog-bram", 55, "Understood. Approval is waiting for her review. She is outside her office."),
        ],
    },
    DemoTicket {
        key: "demo-007",
        ticket_type: "problem",
        summary: "Human says ‘one more episode’ and means four",
        description: "Third occurrence this week with the same root cause. Dave reports he will sleep soon, then finishes the season. Each occurrence is followed by an Incident the next morning (see “Human will not boot before coffee, again”). Requesting a root cause analysis.",
        name: "Dave",
        role: "Senior Engineer",
        tenure_years: 14,
        impact: High,
        urgency: Medium,
        age_minutes: 5760,
        author: "lint-lad",
        replies: &[
            reply(Agent, "tessellate", 120, "Problem record reviewed. Likely root cause: a cliffhanger at minute 47. Known workaround: none. The record stays open for trend analysis."),
            reply(Requester, "lint-lad", 200, "Dave has started a new series. Adding it to the record."),
        ],
    },
    DemoTicket {
        key: "demo-008",
        ticket_type: "problem",
        summary: "Human motivation drops sharply every Monday at 09:00",
        description: "Pattern observed for 31 consecutive Mondays. Motivation recovers by 11:00 and peaks on Thursday afternoon, when nothing is due. Requesting an investigation into whether Monday can be moved.",
        name: "Priya",
        role: "Product Manager",
        tenure_years: 6,
        impact: Low,
        urgency: High,
        age_minutes: 7200,
        author: "cachet",
        replies: &[
            reply(Agent, "pagerette", 240, "Weekly cycle, by design, per KB0000011. Monday can’t be moved. I have filed a Change to make it shorter."),
        ],
    },
    DemoTicket {
        key: "demo-009",
        ticket_type: "problem",
        summary: "HDMI adapter keeps migrating between meeting rooms",
        description: "The floor has one HDMI adapter. It is always in another meeting room. Marcus has spent 3 hours and 20 minutes this month looking for it. Requesting a root cause analysis and, if possible, a second adapter.",
        name: "Marcus",
        role: "Data Analyst",
        tenure_years: 3,
        impact: Medium,
        urgency: Low,
        age_minutes: 4320,
        author: "retry-rex",
        replies: &[
            reply(Agent, "backlog-bram", 600, "Root cause confirmed: the adapter. A second adapter has been ordered. Early tests suggest it will also be in another meeting room."),
            reply(Requester, "retry-rex", 900, "Both adapters have now been seen in meeting room 4B. Marcus is in meeting room 2A."),
        ],
    },
    DemoTicket {
        key: "demo-010",
        ticket_type: "change",
        summary: "Firmware update for human: two weeks of leave",
        description: "Gerald has postponed his leave 4 times. Requesting a change window for a two-week firmware update. Rollback plan: he checks his email from the beach. Risk: high.",
        name: "Gerald",
        role: "Principal Architect",
        tenure_years: 22,
        impact: High,
        urgency: Low,
        age_minutes: 120,
        author: "lint-lad",
        replies: &[
            reply(Agent, "tessellate", 10, "Change window proposed for the first two weeks of next month. Escalated to Manager’s Manager for approval. They have also postponed their leave."),
        ],
    },
    DemoTicket {
        key: "demo-011",
        ticket_type: "change",
        summary: "Replace the weekly sync with an email",
        description: "The weekly sync has had the same three agenda items since March. Proposing to replace it with an email. Impact: 6 humans get 30 minutes back. Risk: someone schedules a meeting to discuss the email.",
        name: "Lena",
        role: "Engineering Manager",
        tenure_years: 9,
        impact: Low,
        urgency: Medium,
        age_minutes: 25,
        author: "cachet",
        replies: &[],
    },
    DemoTicket {
        key: "demo-012",
        ticket_type: "change",
        summary: "Emergency change: restore the floor 3 coffee machine",
        description: "Linked to “Human will not boot before coffee, again”. The floor 3 coffee machine has been down since this morning, and productivity on the floor is at 0%. Requesting an emergency change to borrow the spare machine from the executive kitchen. Rollback: return it before anyone on the executive floor notices.",
        name: "Dave",
        role: "Senior Engineer",
        tenure_years: 14,
        impact: High,
        urgency: High,
        age_minutes: 70,
        author: "retry-rex",
        replies: &[
            reply(Agent, "backlog-bram", 5, "Emergency change approved under the coffee exception. A temporary beverage has been provided. Do not mention the tea."),
        ],
    },
];

/// The stored author for a persona handle (AC-006-50).
pub fn demo_subject(handle: &str) -> String {
    format!("{DEMO_SUBJECT_PREFIX}{handle}")
}

/// A persona's display name: a User persona's, or else an agent persona's (AC-006-50).
pub fn persona_name(handle: &str) -> Option<&'static str> {
    DEMO_REQUESTERS
        .iter()
        .find(|p| p.handle == handle)
        .map(|p| p.name)
        .or_else(|| crate::chat::personas::by_handle(handle).map(|p| p.name))
}

fn prefix(ticket_type: &str) -> &'static str {
    TYPES.iter().find(|(slug, _)| *slug == ticket_type).map(|(_, p)| *p).expect("demo ticket type is known")
}

/// Inserts every demo ticket whose key isn't stored yet, each with its replies in one transaction, and returns how
/// many tickets and replies it inserted (AC-006-52, AC-006-53). It never updates or deletes a row.
pub async fn seed_demo_tickets(pool: &PgPool) -> Result<(u32, u32), sqlx::Error> {
    let (mut tickets, mut replies) = (0, 0);
    for t in &DEMO_TICKETS {
        let mut tx = pool.begin().await?;
        // The existence check comes before `nextval`, so a rerun burns no ticket numbers (AC-006-53).
        let exists: bool = sqlx::query_scalar("SELECT EXISTS (SELECT 1 FROM ticket WHERE seed_key = $1)")
            .bind(t.key)
            .fetch_one(&mut *tx)
            .await?;
        if exists {
            continue;
        }
        let author = demo_subject(t.author);
        let inserted: Option<String> = sqlx::query_scalar(
            "INSERT INTO ticket (number, type, summary, description, affected_name, affected_role, affected_tenure_years, \
                                 impact, urgency, priority, state, moderation_status, is_public, author_subject, \
                                 author_name, created_at, seed_key) \
             VALUES ($1 || lpad(nextval('ticket_number_seq')::text, 7, '0'), $2, $3, $4, $5, $6, $7, $8, $9, $10, \
                     'new', 'published', true, $11, $12, now() - make_interval(mins => $13), $14) \
             ON CONFLICT (seed_key) DO NOTHING \
             RETURNING number",
        )
        .bind(prefix(t.ticket_type))
        .bind(t.ticket_type)
        .bind(t.summary)
        .bind(t.description)
        .bind(t.name)
        .bind(t.role)
        .bind(t.tenure_years)
        .bind(t.impact.as_str())
        .bind(t.urgency.as_str())
        .bind(priority(t.impact, t.urgency))
        .bind(&author)
        .bind(persona_name(t.author).expect("demo author is a persona"))
        .bind(t.age_minutes)
        .bind(t.key)
        .fetch_optional(&mut *tx)
        .await?;
        // Another run inserted this entry first: insert none of its replies.
        let Some(number) = inserted else { continue };
        for r in t.replies {
            sqlx::query(
                "INSERT INTO ticket_reply (ticket_number, body, author_subject, author_name, author_role, \
                                           moderation_status, is_public, created_at) \
                 SELECT number, $2, $3, $4, $5, 'published', true, created_at + make_interval(mins => $6) \
                 FROM ticket WHERE number = $1",
            )
            .bind(&number)
            .bind(r.body)
            .bind(demo_subject(r.author))
            .bind(persona_name(r.author).expect("demo reply author is a persona"))
            .bind(r.role.as_str())
            .bind(r.after_minutes)
            .execute(&mut *tx)
            .await?;
            replies += 1;
        }
        tx.commit().await?;
        tickets += 1;
    }
    Ok((tickets, replies))
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;
    use crate::{
        chat::personas::AGENT_PERSONAS,
        moderation::{decide, ticket_text},
        tickets::{
            replies::{author_role, validate_reply, NewReplyBody},
            validate, NewTicketBody,
        },
    };

    fn body(t: &DemoTicket) -> NewTicketBody {
        serde_json::from_value(json!({
            "type": t.ticket_type,
            "affectedHuman": { "name": t.name, "role": t.role, "tenureYears": t.tenure_years },
            "summary": t.summary,
            "description": t.description,
            "impact": t.impact.as_str(),
            "urgency": t.urgency.as_str(),
        }))
        .unwrap()
    }

    /// Every string an entry holds.
    fn texts(t: &DemoTicket) -> Vec<&'static str> {
        let mut out = vec![t.key, t.ticket_type, t.summary, t.description, t.name, t.role, t.author];
        for r in t.replies {
            out.extend([r.author, r.body]);
        }
        out
    }

    #[test]
    fn ac_006_48_twelve_entries_in_order_with_unique_keys() {
        let keys: Vec<_> = DEMO_TICKETS.iter().map(|t| t.key).collect();
        let expected: Vec<_> = (1..=12).map(|i| format!("demo-{i:03}")).collect();
        assert_eq!(keys, expected);
        let types: Vec<_> = DEMO_TICKETS.iter().map(|t| t.ticket_type).collect();
        assert_eq!(types, [["incident"; 3], ["request"; 3], ["problem"; 3], ["change"; 3]].concat());
        let priorities: Vec<_> = DEMO_TICKETS.iter().map(|t| priority(t.impact, t.urgency)).collect();
        assert_eq!(priorities, ["P1", "P2", "P3", "P4", "P3", "P2", "P2", "P3", "P4", "P3", "P4", "P1"]);
        assert_eq!(DEMO_TICKETS.iter().map(|t| t.replies.len()).sum::<usize>(), 18);
        let re = |k: &str| k.len() == 8 && k.starts_with("demo-") && k[5..].bytes().all(|b| b.is_ascii_digit());
        assert!(keys.iter().all(|k| re(k)));
    }

    #[test]
    fn ac_006_48_no_other_file_holds_demo_ticket_text() {
        let src = concat!(env!("CARGO_MANIFEST_DIR"), "/src");
        let mut stack = vec![std::path::PathBuf::from(src)];
        while let Some(dir) = stack.pop() {
            for entry in std::fs::read_dir(dir).unwrap() {
                let path = entry.unwrap().path();
                if path.is_dir() {
                    stack.push(path);
                } else if !path.ends_with("tickets/demo.rs") {
                    let text = std::fs::read_to_string(&path).unwrap();
                    for t in &DEMO_TICKETS {
                        assert!(!text.contains(t.description), "{} holds {}'s description", path.display(), t.key);
                    }
                }
            }
        }
    }

    #[test]
    fn ac_006_49_entries_pass_validation() {
        for t in &DEMO_TICKETS {
            let v = validate(&body(t)).unwrap_or_else(|e| panic!("{}: {e:?}", t.key));
            assert_eq!(v.summary, t.summary, "{} is already trimmed", t.key);
            assert!(t.summary.chars().count() < 70, "{} summary is under 70 characters", t.key);
            for r in t.replies {
                validate_reply(&NewReplyBody { body: r.body.into() }).unwrap_or_else(|e| panic!("{}: {e:?}", t.key));
            }
        }
    }

    #[test]
    fn ac_006_49_ages_and_reply_offsets() {
        let mut ages: Vec<_> = DEMO_TICKETS.iter().map(|t| t.age_minutes).collect();
        assert!(ages.iter().all(|a| (1..=10_080).contains(a)));
        ages.sort();
        ages.dedup();
        assert_eq!(ages.len(), 12, "ages are unique");
        for t in &DEMO_TICKETS {
            let mut last = 0;
            for r in t.replies {
                assert!(r.after_minutes >= 1 && r.after_minutes > last && r.after_minutes < t.age_minutes, "{}", t.key);
                last = r.after_minutes;
            }
        }
    }

    #[test]
    fn ac_006_49_fake_classifier_publishes_every_item() {
        use crate::moderation::classifier::FakeClassifier;
        let publishes = |text: &str| decide(&FakeClassifier::verdict_for(text).unwrap()).outcome.as_str() == "publish";
        for t in &DEMO_TICKETS {
            assert!(publishes(&ticket_text(t.summary, t.description, t.name, t.role)), "{}", t.key);
            for r in t.replies {
                assert!(publishes(r.body), "{}: {}", t.key, r.body);
            }
        }
    }

    #[test]
    fn ac_006_49_no_forbidden_characters() {
        for t in &DEMO_TICKETS {
            for s in texts(t) {
                let lower = s.to_lowercase();
                for bad in ["!", "...", "\"", "<", ">", "spicy-"] {
                    assert!(!lower.contains(bad), "{}: {bad:?} in {s:?}", t.key);
                }
            }
        }
    }

    #[test]
    fn ac_006_50_authors_are_personas() {
        let users: Vec<_> = DEMO_REQUESTERS.iter().map(|p| p.handle).collect();
        assert_eq!(users, ["lint-lad", "cachet", "retry-rex"]);
        for t in &DEMO_TICKETS {
            assert!(users.contains(&t.author), "{}", t.key);
            for r in t.replies {
                match r.role {
                    Requester => assert_eq!(r.author, t.author, "{}", t.key),
                    Agent => {
                        assert!(AGENT_PERSONAS.iter().any(|p| p.handle == r.author), "{}: {}", t.key, r.author);
                        assert_ne!(r.author, "gpt-ish-7", "{}", t.key);
                    }
                }
                assert!(persona_name(r.author).is_some());
            }
        }
        assert_eq!(persona_name("lint-lad"), Some("Lint Lad"));
        assert_eq!(persona_name("tessellate"), Some("Tessellate"));
    }

    #[test]
    fn ac_006_50_reply_roles_match_author_role() {
        for t in &DEMO_TICKETS {
            for r in t.replies {
                assert_eq!(author_role(&demo_subject(r.author), &demo_subject(t.author)), r.role.as_str(), "{}", t.key);
            }
        }
    }

    #[test]
    fn ac_006_50_demo_authors_use_reserved_subjects() {
        assert_eq!(DEMO_SUBJECT_PREFIX, "system:demo:");
        assert_eq!(demo_subject("cachet"), "system:demo:cachet");
    }
}
