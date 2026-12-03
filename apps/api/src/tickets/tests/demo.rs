//! CHG-024: seeding the demo tickets (AC-006-51 to AC-006-55).

use super::*;
use crate::tickets::demo::{seed_demo_tickets, DEMO_TICKETS};

const MIGRATION: &str = include_str!("../../../migrations/20261209000001_demo_tickets.sql");

impl H {
    async fn seed(&self) -> (u32, u32) {
        seed_demo_tickets(&self.pool).await.unwrap()
    }

    async fn demo_number(&self, key: &str) -> String {
        sqlx::query_scalar("SELECT number FROM ticket WHERE seed_key = $1").bind(key).fetch_one(&self.pool).await.unwrap()
    }

    async fn scalar(&self, sql: &str) -> i64 {
        sqlx::query_scalar(sql).fetch_one(&self.pool).await.unwrap()
    }

    async fn post_json(&self, cookie: &str, path: &str, body: &Value) -> (StatusCode, HeaderMap, Value) {
        let req = Request::post(path)
            .header(header::CONTENT_TYPE, "application/json")
            .header(header::ORIGIN, ORIGIN)
            .header(header::COOKIE, cookie)
            .body(Body::from(serde_json::to_vec(body).unwrap()))
            .unwrap();
        self.send(req).await
    }
}

/// Every string anywhere in a JSON value, keys included.
fn all_strings(v: &Value, out: &mut Vec<String>) {
    match v {
        Value::String(s) => out.push(s.clone()),
        Value::Array(a) => a.iter().for_each(|x| all_strings(x, out)),
        Value::Object(o) => o.iter().for_each(|(k, x)| {
            out.push(k.clone());
            all_strings(x, out)
        }),
        _ => {}
    }
}

// ---- AC-006-51 ----

#[tokio::test]
async fn ac_006_51_seeder_reports_counts() {
    with_h(|h| async move {
        assert_eq!(h.seed().await, (12, 18));
        assert_eq!(h.count().await, 12);
        assert_eq!(h.scalar("SELECT count(*) FROM ticket_reply").await, 18);
    })
    .await
}

// ---- AC-006-52 ----

#[tokio::test]
async fn ac_006_52_seeds_published_public_rows() {
    with_h(|h| async move {
        h.seed().await;
        for t in &DEMO_TICKETS {
            let row: (String, String, String, String, bool, String, String, String, String) = sqlx::query_as(
                "SELECT number, priority, state, moderation_status, is_public, author_subject, author_name, summary, \
                        affected_name FROM ticket WHERE seed_key = $1",
            )
            .bind(t.key)
            .fetch_one(&h.pool)
            .await
            .unwrap();
            let prefix = TYPES.iter().find(|(slug, _)| *slug == t.ticket_type).unwrap().1;
            assert!(row.0.starts_with(prefix) && is_ticket_number(&row.0), "{}: {}", t.key, row.0);
            assert_eq!(row.1, priority(t.impact, t.urgency));
            assert_eq!((row.2.as_str(), row.3.as_str(), row.4), ("new", "published", true));
            assert_eq!(row.5, format!("system:demo:{}", t.author));
            assert_eq!(Some(row.6.as_str()), crate::tickets::demo::persona_name(t.author));
            assert_eq!((row.7.as_str(), row.8.as_str()), (t.summary, t.name));
            let replies: Vec<(String, String, String, String, bool)> = sqlx::query_as(
                "SELECT body, author_subject, author_role, moderation_status, is_public FROM ticket_reply \
                 WHERE ticket_number = $1 ORDER BY created_at, id",
            )
            .bind(&row.0)
            .fetch_all(&h.pool)
            .await
            .unwrap();
            assert_eq!(replies.len(), t.replies.len(), "{}", t.key);
            for (got, want) in replies.iter().zip(t.replies) {
                assert_eq!(got.0, want.body);
                assert_eq!(got.1, format!("system:demo:{}", want.author));
                assert_eq!(got.2, want.role.as_str());
                assert_eq!((got.3.as_str(), got.4), ("published", true));
            }
        }
    })
    .await
}

#[tokio::test]
async fn ac_006_52_created_at_from_database_now() {
    with_h(|h| async move {
        h.seed().await;
        for t in &DEMO_TICKETS {
            let age: f64 = sqlx::query_scalar(
                "SELECT EXTRACT(EPOCH FROM now() - created_at)::float8 / 60 FROM ticket WHERE seed_key = $1",
            )
            .bind(t.key)
            .fetch_one(&h.pool)
            .await
            .unwrap();
            assert!((age - t.age_minutes as f64).abs() < 1.0, "{}: {age}", t.key);
            let offsets: Vec<f64> = sqlx::query_scalar(
                "SELECT EXTRACT(EPOCH FROM r.created_at - t.created_at)::float8 / 60 FROM ticket_reply r \
                 JOIN ticket t ON t.number = r.ticket_number WHERE t.seed_key = $1 ORDER BY r.created_at",
            )
            .bind(t.key)
            .fetch_all(&h.pool)
            .await
            .unwrap();
            let want: Vec<f64> = t.replies.iter().map(|r| r.after_minutes as f64).collect();
            assert_eq!(offsets, want, "{}", t.key);
        }
    })
    .await
}

#[tokio::test]
async fn ac_006_52_taken_down_demo_ticket_stays_down() {
    with_h(|h| async move {
        h.seed().await;
        let m = h.session("m1", "Mod", &["moderator"]).await;
        let n = h.demo_number("demo-001").await;
        let path = format!("/api/moderation/items/ticket/{n}/decision");
        let (s, _, b) = h.post_json(&m, &path, &json!({ "decision": "take_down" })).await;
        assert_eq!(s, StatusCode::OK, "{b}");
        let before: (String, bool) =
            sqlx::query_as("SELECT moderation_status, is_public FROM ticket WHERE number = $1").bind(&n).fetch_one(&h.pool).await.unwrap();
        assert!(!before.1);
        assert_eq!(h.seed().await, (0, 0));
        let after: (String, bool) =
            sqlx::query_as("SELECT moderation_status, is_public FROM ticket WHERE number = $1").bind(&n).fetch_one(&h.pool).await.unwrap();
        assert_eq!(after, before, "a restart never restores a taken-down demo ticket");
        assert_eq!(h.list(None, "?tab=all&q=coffee").await.2["tickets"].as_array().unwrap().len(), 1, "only demo-012 is left");
    })
    .await
}

#[tokio::test]
async fn ac_006_52_writes_no_verdicts_or_decisions() {
    with_h(|h| async move {
        h.seed().await;
        assert_eq!(h.scalar("SELECT count(*) FROM moderation_verdict").await, 0);
        assert_eq!(h.scalar("SELECT count(*) FROM moderation_decision").await, 0);
    })
    .await
}

// ---- AC-006-53 ----

#[tokio::test]
async fn ac_006_53_second_run_inserts_nothing_and_keeps_the_sequence() {
    with_h(|h| async move {
        assert_eq!(h.seed().await, (12, 18));
        let seq = h.scalar("SELECT last_value FROM ticket_number_seq").await;
        assert_eq!(h.seed().await, (0, 0));
        assert_eq!(h.scalar("SELECT last_value FROM ticket_number_seq").await, seq);
        assert_eq!(h.count().await, 12);
        assert_eq!(h.scalar("SELECT count(*) FROM ticket_reply").await, 18);
    })
    .await
}

#[tokio::test]
async fn ac_006_53_concurrent_runs_insert_once() {
    with_h(|h| async move {
        let (a, b) = tokio::join!(seed_demo_tickets(&h.pool), seed_demo_tickets(&h.pool));
        let (a, b) = (a.unwrap(), b.unwrap());
        assert_eq!((a.0 + b.0, a.1 + b.1), (12, 18));
        assert_eq!(h.scalar("SELECT count(DISTINCT seed_key) FROM ticket").await, 12);
        assert_eq!(h.count().await, 12);
        assert_eq!(h.scalar("SELECT count(*) FROM ticket_reply").await, 18);
    })
    .await
}

#[tokio::test]
async fn ac_006_53_numbers_follow_existing_tickets() {
    with_h(|h| async move {
        let ada = h.session("u1", "Ada Bot", &["user"]).await;
        let (status, _, body) = h.post(&ada, &valid()).await;
        assert_eq!(status, StatusCode::CREATED, "{body}");
        let filed: i64 = body["number"].as_str().unwrap()[3..].parse().unwrap();
        h.seed().await;
        let numbers: Vec<String> =
            sqlx::query_scalar("SELECT number FROM ticket WHERE seed_key IS NOT NULL").fetch_all(&h.pool).await.unwrap();
        assert_eq!(numbers.len(), 12);
        assert!(numbers.iter().all(|n| n[3..].parse::<i64>().unwrap() > filed), "{numbers:?}");
    })
    .await
}

// ---- AC-006-54 ----

#[tokio::test]
async fn ac_006_54_migration_replays() {
    with_h(|h| async move {
        h.seed().await;
        for _ in 0..2 {
            sqlx::raw_sql(MIGRATION).execute(&h.pool).await.unwrap();
        }
        let uniques = h
            .scalar(
                "SELECT count(*) FROM pg_constraint WHERE conrelid = 'ticket'::regclass AND contype = 'u' \
                 AND pg_get_constraintdef(oid) = 'UNIQUE (seed_key)'",
            )
            .await;
        assert_eq!(uniques, 1);
        assert_eq!(h.scalar("SELECT count(*) FROM ticket WHERE seed_key IS NOT NULL").await, 12);
    })
    .await
}

#[tokio::test]
async fn ac_006_54_responses_omit_seed_key_and_subject() {
    with_h(|h| async move {
        h.seed().await;
        let admin = h.session("a1", "Admin", &["admin"]).await;
        let mut found = Vec::new();
        for cookie in [None, Some(admin.as_str())] {
            all_strings(&h.list(cookie, "?tab=all").await.2, &mut found);
            for t in &DEMO_TICKETS {
                all_strings(&h.get(cookie, &h.demo_number(t.key).await).await.2, &mut found);
            }
        }
        assert!(found.iter().any(|s| s == "Lint Lad"), "staff responses were read");
        for s in &found {
            let lower = s.to_lowercase();
            assert!(!lower.contains("seed") && !lower.contains("system:demo") && !lower.contains("demo-0"), "{s}");
        }
    })
    .await
}

// ---- AC-006-55 ----

#[tokio::test]
async fn ac_006_55_signed_out_list_and_detail() {
    with_h(|h| async move {
        h.seed().await;
        let (status, _, list) = h.list(None, "?tab=all").await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(list["total"], 12);
        let (status, _, body) = h.get(None, &h.demo_number("demo-006").await).await;
        assert_eq!(status, StatusCode::OK, "{body}");
        assert_eq!(body["summary"], "Access to the door of the human’s own office");
        assert_eq!(body["authorName"], Value::Null);
        let replies = body["replies"].as_array().unwrap();
        let roles: Vec<_> = replies.iter().map(|r| r["authorRole"].as_str().unwrap()).collect();
        assert_eq!(roles, ["agent", "requester", "agent"]);
        assert!(replies.iter().all(|r| r["authorName"].is_null()));
    })
    .await
}

#[tokio::test]
async fn ac_006_55_staff_see_persona_names() {
    with_h(|h| async move {
        h.seed().await;
        let m = h.session("m1", "Mod", &["moderator"]).await;
        let (status, _, body) = h.get(Some(&m), &h.demo_number("demo-001").await).await;
        assert_eq!(status, StatusCode::OK, "{body}");
        assert_eq!(body["authorName"], "Lint Lad");
        let names: Vec<_> = body["replies"].as_array().unwrap().iter().map(|r| r["authorName"].as_str().unwrap()).collect();
        assert_eq!(names, ["Tessellate", "Lint Lad"]);
    })
    .await
}

#[tokio::test]
async fn ac_006_55_moderator_can_take_down_a_demo_ticket() {
    with_h(|h| async move {
        h.seed().await;
        let m = h.session("m1", "Mod", &["moderator"]).await;
        let n = h.demo_number("demo-011").await;
        let path = format!("/api/moderation/items/ticket/{n}/decision");
        let (s, _, b) = h.post_json(&m, &path, &json!({ "decision": "take_down" })).await;
        assert_eq!(s, StatusCode::OK, "{b}");
        assert_eq!(h.scalar("SELECT count(*) FROM moderation_decision").await, 1, "a decision row as usual");
        assert_eq!(h.get(None, &n).await.0, StatusCode::NOT_FOUND);
        assert_eq!(h.list(None, "?tab=all").await.2["total"], 11);
    })
    .await
}

#[tokio::test]
async fn ac_006_55_agent_reply_is_moderated() {
    with_h(|h| async move {
        h.seed().await;
        let agent = h.session("e1", "Agent Smith", &["employee"]).await;
        let n = h.demo_number("demo-011").await;
        let (s, _, b) = h.post_json(&agent, &format!("/api/tickets/{n}/replies"), &json!({ "body": "Email drafted." })).await;
        assert_eq!(s, StatusCode::CREATED, "{b}");
        assert_eq!(b["moderation"], "pending");
        assert_eq!(b["authorRole"], "agent");
        let (_, _, public) = h.get(None, &n).await;
        assert_eq!(public["replies"], json!([]), "not public until moderated");
    })
    .await
}
