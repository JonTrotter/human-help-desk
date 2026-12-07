//! SPEC-014 tests. Sessions and source rows are written straight into a throwaway Postgres schema, so each test
//! controls exactly who did what, and when.

use std::{
    sync::{Arc, Mutex},
    time::Duration,
};

use axum::{body::Body, http::Request};
use http_body_util::BodyExt;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use tower::ServiceExt;

use super::*;
use crate::{
    auth::OidcSettings,
    db::{self, test_db::TestDb},
};

const ORIGIN: &str = "http://localhost:8080";
const MIGRATION: &str = include_str!("../../../migrations/20261222000001_notification_read.sql");
const ASSIGNEE_MIGRATION: &str = include_str!("../../../migrations/20261225000001_assignee_notifications.sql");
const SHA: &str = "0000000000000000000000000000000000000000000000000000000000000000";

#[derive(Clone)]
struct H {
    app: Router,
    pool: PgPool,
}

impl H {
    async fn new(url: &str) -> Self {
        let pool = db::connect_and_migrate(url).await.unwrap();
        let settings = OidcSettings {
            public_url: ORIGIN.into(),
            issuer: "http://idp.test/realms/hhd".into(),
            internal_url: "http://127.0.0.1:1/realms/hhd".into(),
            client_id: "hhd-web".into(),
            client_secret: "secret-local-only".into(),
        };
        let auth = Arc::new(Auth::new(Some(settings), pool.clone()));
        Self { app: router(auth), pool }
    }

    /// Signs in `subject` with `roles`. Returns the `Cookie` header value.
    async fn session(&self, subject: &str, roles: &[&str]) -> String {
        let id = format!("session-{subject}");
        sqlx::query("INSERT INTO auth_session (id_hash, subject, name, email, roles, id_token) VALUES ($1, $2, $3, $4, $5, 'x')")
            .bind(Sha256::digest(id.as_bytes()).to_vec())
            .bind(subject)
            .bind(format!("Name of {subject}"))
            .bind(format!("{subject}@hhd.local"))
            .bind(roles.iter().map(|r| r.to_string()).collect::<Vec<_>>())
            .execute(&self.pool)
            .await
            .unwrap();
        format!("hhd_session={id}")
    }

    async fn run(&self, sql: &str) {
        sqlx::query(sql).execute(&self.pool).await.unwrap();
    }

    async fn n_of(&self, sql: &str) -> i64 {
        sqlx::query_scalar(sql).fetch_one(&self.pool).await.unwrap()
    }

    async fn id_of(&self, sql: &str) -> i64 {
        sqlx::query_scalar(sql).fetch_one(&self.pool).await.unwrap()
    }

    /// A published ticket by `author`.
    async fn ticket(&self, number: &str, author: &str) {
        self.run(&format!(
            "INSERT INTO ticket (number, type, summary, description, affected_name, affected_role, affected_tenure_years, \
             impact, urgency, priority, author_subject, author_name, moderation_status) VALUES \
             ('{number}', 'incident', 'Secret summary text', 'Secret description.', 'Pat', 'Dev', 3, 'low', 'low', 'P4', \
              '{author}', 'Author Name', 'published')"
        ))
        .await;
    }

    /// A state change by `actor`, `mins` minutes ago. Returns its id.
    async fn state(&self, number: &str, actor: &str, mins: i64) -> i64 {
        self.id_of(&format!(
            "INSERT INTO ticket_state_change (ticket_number, from_state, to_state, actor_subject, actor_name, actor_role, created_at) \
             VALUES ('{number}', 'new', 'in_progress', '{actor}', 'Agent Name', 'agent', now() - make_interval(mins => {mins})) RETURNING id"
        ))
        .await
    }

    /// A reply (or note) by `author`, `mins` minutes ago. Returns its id.
    async fn reply(&self, number: &str, author: &str, internal: bool, status: &str, mins: i64) -> i64 {
        self.id_of(&format!(
            "INSERT INTO ticket_reply (ticket_number, body, author_subject, author_name, author_role, moderation_status, internal, created_at) \
             VALUES ('{number}', 'Secret reply body', '{author}', 'Replier Name', 'agent', '{status}', {internal}, \
                     now() - make_interval(mins => {mins})) RETURNING id"
        ))
        .await
    }

    /// A Moderator's decision on a ticket, `mins` minutes ago.
    async fn decide_ticket(&self, number: &str, decision: &str, mins: i64) -> i64 {
        self.id_of(&format!(
            "INSERT INTO moderation_decision (item_kind, ticket_number, content_sha256, moderator_subject, moderator_name, decision, note, created_at) \
             VALUES ('ticket', '{number}', '{SHA}', 'mod-1', 'Moderator Name', '{decision}', 'Secret mod note', \
                     now() - make_interval(mins => {mins})) RETURNING id"
        ))
        .await
    }

    /// A Moderator's decision on a reply or note, `mins` minutes ago.
    async fn decide_reply(&self, reply: i64, decision: &str, mins: i64) -> i64 {
        self.id_of(&format!(
            "INSERT INTO moderation_decision (item_kind, reply_id, content_sha256, moderator_subject, moderator_name, decision, created_at) \
             VALUES ('reply', {reply}, '{SHA}', 'mod-1', 'Moderator Name', '{decision}', now() - make_interval(mins => {mins})) RETURNING id"
        ))
        .await
    }

    /// A take of `number` by `actor`, `mins` minutes ago, from `from` (CHG-058). Sets the ticket's assignee.
    async fn take(&self, number: &str, actor: &str, from: Option<&str>, mins: i64) -> i64 {
        self.run(&format!("UPDATE ticket SET assignee_subject = '{actor}', assignee_name = 'Holder Name' WHERE number = '{number}'")).await;
        let from = from.map_or("NULL".to_owned(), |f| format!("'{f}'"));
        self.id_of(&format!(
            "INSERT INTO ticket_assignment_change (ticket_number, action, actor_subject, actor_name, created_at, from_subject) \
             VALUES ('{number}', 'take', '{actor}', 'Taker Name', now() - make_interval(mins => {mins}), {from}) RETURNING id"
        ))
        .await
    }

    /// A release of `number` by `actor`, `mins` minutes ago (CHG-058). Leaves the ticket unassigned.
    async fn release(&self, number: &str, actor: &str, mins: i64) -> i64 {
        self.run(&format!("UPDATE ticket SET assignee_subject = NULL, assignee_name = NULL WHERE number = '{number}'")).await;
        self.id_of(&format!(
            "INSERT INTO ticket_assignment_change (ticket_number, action, actor_subject, actor_name, created_at) \
             VALUES ('{number}', 'release', '{actor}', 'Taker Name', now() - make_interval(mins => {mins})) RETURNING id"
        ))
        .await
    }

    async fn send(&self, req: Request<Body>) -> (StatusCode, HeaderMap, Value) {
        let res = self.app.clone().oneshot(req).await.unwrap();
        let (status, headers) = (res.status(), res.headers().clone());
        let bytes = res.into_body().collect().await.unwrap().to_bytes();
        let body = if bytes.is_empty() { Value::Null } else { serde_json::from_slice(&bytes).unwrap() };
        (status, headers, body)
    }

    async fn get(&self, path: &str, cookie: Option<&str>) -> (StatusCode, HeaderMap, Value) {
        let mut req = Request::get(path);
        if let Some(c) = cookie {
            req = req.header(header::COOKIE, c);
        }
        self.send(req.body(Body::empty()).unwrap()).await
    }

    async fn list(&self, cookie: &str) -> Value {
        let (status, _, body) = self.get("/api/notifications", Some(cookie)).await;
        assert_eq!(status, StatusCode::OK, "{body}");
        body
    }

    async fn ids(&self, cookie: &str) -> Vec<String> {
        self.list(cookie).await["items"].as_array().unwrap().iter().map(|i| i["id"].as_str().unwrap().to_owned()).collect()
    }

    async fn post(&self, path: &str, origin: Option<&str>, cookie: Option<&str>, body: Vec<u8>) -> (StatusCode, HeaderMap, Value) {
        self.send(post_req(path, origin, cookie, body)).await
    }

    async fn read(&self, cookie: &str, ids: &[&str]) -> (StatusCode, HeaderMap, Value) {
        self.post("/api/notifications/read", Some(ORIGIN), Some(cookie), json!({ "ids": ids }).to_string().into_bytes()).await
    }

    async fn read_all(&self, cookie: &str) -> (StatusCode, HeaderMap, Value) {
        self.post("/api/notifications/read-all", Some(ORIGIN), Some(cookie), Vec::new()).await
    }
}

fn post_req(path: &str, origin: Option<&str>, cookie: Option<&str>, body: Vec<u8>) -> Request<Body> {
    let mut req = Request::post(path).header(header::CONTENT_TYPE, "application/json");
    if let Some(o) = origin {
        req = req.header(header::ORIGIN, o);
    }
    if let Some(c) = cookie {
        req = req.header(header::COOKIE, c);
    }
    req.body(Body::from(body)).unwrap()
}

async fn with_h<F, Fut>(test: F)
where
    F: FnOnce(H) -> Fut + Send + 'static,
    Fut: std::future::Future<Output = ()> + Send,
{
    TestDb::create().await.run(|url| async move { test(H::new(&url).await).await }).await
}

/// A requester `req-1` with ticket INC0000001 and an Agent `agent-1`. Returns (requester, agent).
async fn setup(h: &H) -> (String, String) {
    let req = h.session("req-1", &["user"]).await;
    let agent = h.session("agent-1", &["employee"]).await;
    h.ticket("INC0000001", "req-1").await;
    (req, agent)
}

// ---- AC-014-1 ----

#[tokio::test]
async fn ac_014_1_state_changes_by_others_on_your_ticket() {
    with_h(|h| async move {
        let (req, _) = setup(&h).await;
        let id = h.state("INC0000001", "agent-1", 5).await;
        assert_eq!(h.ids(&req).await, [format!("state:{id}")]);
    })
    .await
}

#[tokio::test]
async fn ac_014_1_published_replies_by_others_on_your_ticket() {
    with_h(|h| async move {
        let (req, _) = setup(&h).await;
        let id = h.reply("INC0000001", "agent-1", false, "published", 5).await;
        assert_eq!(h.ids(&req).await, [format!("reply:{id}")]);
    })
    .await
}

#[tokio::test]
async fn ac_014_1_decisions_on_your_ticket_reply_and_note() {
    with_h(|h| async move {
        let (_, agent) = setup(&h).await;
        let req = h.session("req-2", &["user"]).await;
        h.ticket("INC0000002", "req-2").await;
        let t = h.decide_ticket("INC0000002", "make_public", 3).await;
        // The Agent's reply and note on someone else's ticket: the decisions are the Agent's items.
        let reply = h.reply("INC0000001", "agent-1", false, "published", 10).await;
        let note = h.reply("INC0000001", "agent-1", true, "published", 10).await;
        let dr = h.decide_reply(reply, "take_down", 2).await;
        let dn = h.decide_reply(note, "appeal_uphold", 1).await;
        assert_eq!(h.ids(&req).await, [format!("decision:{t}")]);
        assert_eq!(h.ids(&agent).await, [format!("decision:{dn}"), format!("decision:{dr}")]);
    })
    .await
}

#[tokio::test]
async fn ac_014_1_your_own_actions_are_not_items() {
    with_h(|h| async move {
        let (req, _) = setup(&h).await;
        h.state("INC0000001", "req-1", 5).await;
        h.reply("INC0000001", "req-1", false, "published", 5).await;
        assert_eq!(h.ids(&req).await, Vec::<String>::new());
    })
    .await
}

#[tokio::test]
async fn ac_014_1_only_your_tickets_and_content() {
    with_h(|h| async move {
        let (req, agent) = setup(&h).await;
        let other = h.session("other-1", &["user"]).await;
        h.ticket("INC0000002", "other-1").await;
        h.state("INC0000002", "agent-1", 5).await;
        h.reply("INC0000002", "agent-1", false, "published", 5).await;
        h.decide_ticket("INC0000002", "approve", 5).await;
        let mine = h.state("INC0000001", "agent-1", 5).await;
        assert_eq!(h.ids(&req).await, [format!("state:{mine}")]);
        assert_eq!(h.ids(&other).await.len(), 3);
        // The Agent who acted hears nothing about tickets it worked.
        assert_eq!(h.ids(&agent).await, Vec::<String>::new());
    })
    .await
}

#[tokio::test]
async fn ac_014_1_internal_notes_and_held_replies_are_not_items() {
    with_h(|h| async move {
        let (req, _) = setup(&h).await;
        h.reply("INC0000001", "agent-1", true, "published", 5).await;
        for status in ["pending", "held", "rejected"] {
            h.reply("INC0000001", "agent-1", false, status, 5).await;
        }
        assert_eq!(h.ids(&req).await, Vec::<String>::new());
    })
    .await
}

#[tokio::test]
async fn ac_014_1_scripted_events_verdicts_and_kb_decisions_are_not_items() {
    with_h(|h| async move {
        let (req, _) = setup(&h).await;
        // The script has had hours to run; its events aren't rows, and a verdict is the classifier's.
        h.run("UPDATE ticket SET created_at = now() - interval '5 hours'").await;
        h.run(&format!(
            "INSERT INTO moderation_verdict (item_kind, ticket_number, content_sha256, backend, model, rubric_version, scores, \
             thresholds_version, outcome, reasons, latency_ms) VALUES ('ticket', 'INC0000001', '{SHA}', 'b', 'm', 'r', '{{}}', 't', 'publish', '[]', 1)"
        ))
        .await;
        h.run("UPDATE kb_revision SET author_subject = 'req-1' WHERE id = (SELECT min(id) FROM kb_revision)").await;
        h.run(&format!(
            "INSERT INTO moderation_decision (item_kind, kb_revision_id, content_sha256, moderator_subject, moderator_name, decision) \
             VALUES ('kb_revision', (SELECT min(id) FROM kb_revision), '{SHA}', 'mod-1', 'M', 'approve')"
        ))
        .await;
        assert_eq!(h.ids(&req).await, Vec::<String>::new());
    })
    .await
}

#[tokio::test]
async fn ac_014_1_demo_generated_and_deleted_authors_get_nothing() {
    with_h(|h| async move {
        let (req, agent) = setup(&h).await;
        for (number, author) in [("INC0000002", "system:demo:ops"), ("INC0000003", "system:gen:x"), ("INC0000004", "system:deleted")] {
            h.ticket(number, author).await;
            h.state(number, "agent-1", 5).await;
            h.reply(number, "agent-1", false, "published", 5).await;
            h.decide_ticket(number, "approve", 5).await;
        }
        // A real account's reply on a persona's ticket notifies no one, and the decision on it is the reply's
        // author's only (the persona never signs in).
        assert_eq!(h.ids(&req).await, Vec::<String>::new());
        assert_eq!(h.ids(&agent).await, Vec::<String>::new());
    })
    .await
}

#[tokio::test]
async fn ac_014_1_older_than_30_days_drops_out() {
    with_h(|h| async move {
        let (req, _) = setup(&h).await;
        h.state("INC0000001", "agent-1", 30 * 24 * 60 + 1).await;
        let recent = h.state("INC0000001", "agent-1", 30 * 24 * 60 - 5).await;
        assert_eq!(h.ids(&req).await, [format!("state:{recent}")]);
    })
    .await
}

// ---- AC-014-2 ----

#[tokio::test]
async fn ac_014_2_items_newest_first_with_tie_order() {
    with_h(|h| async move {
        let (req, _) = setup(&h).await;
        let old = h.state("INC0000001", "agent-1", 60).await;
        // Three at the same instant: decision, state, reply; and two states, higher id first.
        let t: String = sqlx::query_scalar("SELECT (now() - interval '5 minutes')::text").fetch_one(&h.pool).await.unwrap();
        let at = format!("'{t}'::timestamptz");
        let r = h.id_of(&format!("INSERT INTO ticket_reply (ticket_number, body, author_subject, author_name, author_role, moderation_status, created_at) VALUES ('INC0000001', 'b', 'agent-1', 'A', 'agent', 'published', {at}) RETURNING id")).await;
        let s1 = h.id_of(&format!("INSERT INTO ticket_state_change (ticket_number, from_state, to_state, actor_subject, actor_name, actor_role, created_at) VALUES ('INC0000001', 'new', 'triaged', 'agent-1', 'A', 'agent', {at}) RETURNING id")).await;
        let s2 = h.id_of(&format!("INSERT INTO ticket_state_change (ticket_number, from_state, to_state, actor_subject, actor_name, actor_role, created_at) VALUES ('INC0000001', 'new', 'triaged', 'agent-1', 'A', 'agent', {at}) RETURNING id")).await;
        let d = h.id_of(&format!("INSERT INTO moderation_decision (item_kind, ticket_number, content_sha256, moderator_subject, moderator_name, decision, created_at) VALUES ('ticket', 'INC0000001', '{SHA}', 'm', 'M', 'approve', {at}) RETURNING id")).await;
        assert_eq!(
            h.ids(&req).await,
            [format!("decision:{d}"), format!("state:{s2}"), format!("state:{s1}"), format!("reply:{r}"), format!("state:{old}")]
        );
    })
    .await
}

#[tokio::test]
async fn ac_014_2_fields_per_kind() {
    with_h(|h| async move {
        let (req, _) = setup(&h).await;
        let s = h.state("INC0000001", "agent-1", 3).await;
        let r = h.reply("INC0000001", "agent-1", false, "published", 2).await;
        let mine = h.reply("INC0000001", "req-1", false, "published", 10).await;
        let d = h.decide_reply(mine, "appeal_overturn", 1).await;
        let items = h.list(&req).await["items"].clone();
        let at = |v: &Value| v["at"].as_str().unwrap().len() == 20 && v["at"].as_str().unwrap().ends_with('Z');
        assert_eq!(items[0]["id"], format!("decision:{d}"));
        assert_eq!((items[0]["kind"].as_str(), items[0]["decision"].as_str(), items[0]["itemKind"].as_str()), (Some("decision"), Some("appeal_overturn"), Some("reply")));
        assert_eq!(items[0].as_object().unwrap().len(), 8);
        assert_eq!(items[1]["id"], format!("reply:{r}"));
        assert_eq!(items[1].as_object().unwrap().len(), 6);
        assert_eq!(items[2]["id"], format!("state:{s}"));
        assert_eq!(items[2]["toState"], "in_progress");
        assert_eq!(items[2].as_object().unwrap().len(), 7);
        for i in items.as_array().unwrap() {
            assert_eq!(i["ticketNumber"], "INC0000001");
            assert_eq!(i["unread"], true);
            assert_eq!(i["assigned"], false);
            assert!(i.get("by").is_none());
            assert!(at(i), "{i}");
        }
    })
    .await
}

#[tokio::test]
async fn ac_014_2_unread_reflects_read_rows() {
    with_h(|h| async move {
        let (req, _) = setup(&h).await;
        let a = h.state("INC0000001", "agent-1", 3).await;
        h.state("INC0000001", "agent-1", 2).await;
        h.run(&format!("INSERT INTO notification_read (subject, item_kind, item_id) VALUES ('req-1', 'state', {a})")).await;
        // Another account's mark on the same id changes nothing.
        h.run("INSERT INTO notification_read (subject, item_kind, item_id) SELECT 'other', 'state', id FROM ticket_state_change").await;
        let body = h.list(&req).await;
        assert_eq!(body["unread"], 1);
        assert_eq!(body["items"][0]["unread"], true);
        assert_eq!(body["items"][1]["unread"], false);
    })
    .await
}

#[tokio::test]
async fn ac_002_58_count_route_never_refreshes_the_session_idle_time() {
    with_h(|h| async move {
        let (req, _) = setup(&h).await;
        // Background polling isn't activity: the count leaves last_seen_at alone, so the 1-hour idle limit
        // (AC-003-6) still ends a session whose tab only polls.
        h.run("UPDATE auth_session SET last_seen_at = now() - interval '30 minutes'").await;
        let (status, _, body) = h.get("/api/notifications/count", Some(&req)).await;
        assert_eq!(status, StatusCode::OK, "{body}");
        let idle = h.n_of("SELECT count(*) FROM auth_session WHERE last_seen_at < now() - interval '29 minutes'").await;
        assert_eq!(idle, h.n_of("SELECT count(*) FROM auth_session").await, "the count route touched last_seen_at");
        h.run("UPDATE auth_session SET last_seen_at = now() - interval '61 minutes'").await;
        assert_eq!(h.get("/api/notifications/count", Some(&req)).await.0, StatusCode::UNAUTHORIZED);
    })
    .await
}

#[tokio::test]
async fn ac_014_2_fifty_items_and_count_capped_at_100() {
    with_h(|h| async move {
        let (req, _) = setup(&h).await;
        h.run(
            "INSERT INTO ticket_state_change (ticket_number, from_state, to_state, actor_subject, actor_name, actor_role, created_at) \
             SELECT 'INC0000001', 'new', 'triaged', 'agent-1', 'A', 'agent', now() - make_interval(mins => g) FROM generate_series(1, 120) g",
        )
        .await;
        let body = h.list(&req).await;
        assert_eq!(body["items"].as_array().unwrap().len(), 50);
        assert_eq!(body["unread"], 100);
        assert_eq!(h.get("/api/notifications/count", Some(&req)).await.2["unread"], 100);
        h.run("DELETE FROM ticket_state_change WHERE id IN (SELECT id FROM ticket_state_change ORDER BY id LIMIT 60)").await;
        let body = h.list(&req).await;
        assert_eq!(body["unread"], 60, "the count is the whole feed, not only the 50");
    })
    .await
}

#[tokio::test]
async fn ac_014_2_no_name_subject_note_or_text_in_any_response() {
    with_h(|h| async move {
        let (req, agent) = setup(&h).await;
        h.state("INC0000001", "agent-1", 3).await;
        h.reply("INC0000001", "agent-1", false, "published", 2).await;
        h.decide_ticket("INC0000001", "reject", 1).await;
        let note = h.reply("INC0000001", "agent-1", true, "published", 9).await;
        h.decide_reply(note, "approve", 1).await;
        for cookie in [&req, &agent] {
            for path in ["/api/notifications", "/api/notifications/count"] {
                let text = h.get(path, Some(cookie)).await.2.to_string();
                for secret in ["Name", "agent-1", "req-1", "mod-1", "Secret", "@hhd.local"] {
                    assert!(!text.contains(secret), "{path}: {secret} in {text}");
                }
            }
        }
    })
    .await
}

#[tokio::test]
async fn ac_014_2_signed_out_is_401() {
    with_h(|h| async move {
        let (status, headers, body) = h.get("/api/notifications", None).await;
        assert_eq!(status, StatusCode::UNAUTHORIZED);
        assert!(!body["error"].as_str().unwrap().is_empty());
        assert_eq!(headers[header::CACHE_CONTROL], "no-store");
    })
    .await
}

#[tokio::test]
async fn ac_014_2_every_response_is_no_store() {
    with_h(|h| async move {
        let (req, _) = setup(&h).await;
        let s = h.state("INC0000001", "agent-1", 3).await;
        let responses = [
            h.get("/api/notifications", Some(&req)).await,
            h.get("/api/notifications", None).await,
            h.get("/api/notifications/count", Some(&req)).await,
            h.get("/api/notifications/count", None).await,
            h.read(&req, &[&format!("state:{s}")]).await,
            h.read(&req, &["bogus"]).await,
            h.read_all(&req).await,
            h.post("/api/notifications/read", Some("http://evil.test"), Some(&req), Vec::new()).await,
            h.post("/api/notifications/read-all", Some(ORIGIN), None, Vec::new()).await,
        ];
        for (status, headers, _) in responses {
            assert_eq!(headers[header::CACHE_CONTROL], "no-store", "{status}");
            assert_eq!(headers[header::VARY], "Cookie", "{status}");
        }
    })
    .await
}

// ---- AC-014-3 ----

#[tokio::test]
async fn ac_014_3_count_matches_the_list() {
    with_h(|h| async move {
        let (req, _) = setup(&h).await;
        let a = h.state("INC0000001", "agent-1", 3).await;
        h.reply("INC0000001", "agent-1", false, "published", 2).await;
        h.decide_ticket("INC0000001", "approve", 1).await;
        h.read(&req, &[&format!("state:{a}")]).await;
        let (status, _, body) = h.get("/api/notifications/count", Some(&req)).await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(body, json!({ "unread": 2 }));
        assert_eq!(h.list(&req).await["unread"], 2);
    })
    .await
}

#[tokio::test]
async fn ac_014_3_signed_out_is_401() {
    with_h(|h| async move {
        let (status, headers, _) = h.get("/api/notifications/count", None).await;
        assert_eq!(status, StatusCode::UNAUTHORIZED);
        assert_eq!(headers[header::VARY], "Cookie");
    })
    .await
}

// ---- AC-014-4 ----

#[tokio::test]
async fn ac_014_4_cross_origin_is_403_before_anything_else() {
    with_h(|h| async move {
        let big = vec![b'x'; 5000];
        for origin in [Some("http://evil.test"), None] {
            assert_eq!(h.post("/api/notifications/read", origin, None, big.clone()).await.0, StatusCode::FORBIDDEN);
        }
    })
    .await
}

#[tokio::test]
async fn ac_014_4_signed_out_is_401() {
    with_h(|h| async move {
        let big = vec![b'x'; 5000];
        assert_eq!(h.post("/api/notifications/read", Some(ORIGIN), None, big).await.0, StatusCode::UNAUTHORIZED);
        let stale = "hhd_session=nobody";
        assert_eq!(h.post("/api/notifications/read", Some(ORIGIN), Some(stale), b"{}".to_vec()).await.0, StatusCode::UNAUTHORIZED);
    })
    .await
}

#[tokio::test]
async fn ac_014_4_body_over_4_kib_is_413() {
    with_h(|h| async move {
        let (req, _) = setup(&h).await;
        let big = vec![b'x'; 4097];
        assert_eq!(h.post("/api/notifications/read", Some(ORIGIN), Some(&req), big).await.0, StatusCode::PAYLOAD_TOO_LARGE);
    })
    .await
}

#[tokio::test]
async fn ac_014_4_shape_and_id_pattern_are_400() {
    with_h(|h| async move {
        let (req, _) = setup(&h).await;
        let fifty_one: Vec<String> = (1..=51).map(|i| format!("state:{i}")).collect();
        let bad = [
            "".to_owned(),
            "[]".to_owned(),
            "{}".to_owned(),
            r#"{"ids":[]}"#.to_owned(),
            r#"{"ids":"state:1"}"#.to_owned(),
            r#"{"ids":[1]}"#.to_owned(),
            r#"{"ids":["state:1"],"x":1}"#.to_owned(),
            r#"{"ids":["state:0"]}"#.to_owned(),
            r#"{"ids":["state:01"]}"#.to_owned(),
            r#"{"ids":["ticket:1"]}"#.to_owned(),
            r#"{"ids":["state:"]}"#.to_owned(),
            r#"{"ids":["state:12345678901234567890"]}"#.to_owned(),
            r#"{"ids":["State:1"]}"#.to_owned(),
            r#"{"ids":["state:1 "]}"#.to_owned(),
            json!({ "ids": fifty_one }).to_string(),
        ];
        for body in bad {
            let (status, _, res) = h.post("/api/notifications/read", Some(ORIGIN), Some(&req), body.clone().into_bytes()).await;
            assert_eq!(status, StatusCode::BAD_REQUEST, "{body}");
            assert!(res.get("field").is_none());
        }
        // Nineteen digits match the pattern, even past BIGINT: skipped, not an error.
        let (status, _, res) = h.read(&req, &["state:9999999999999999999", "reply:1"]).await;
        assert_eq!((status, res), (StatusCode::OK, json!({ "marked": 0 })));
    })
    .await
}

#[tokio::test]
async fn ac_014_4_marks_listed_items_once() {
    with_h(|h| async move {
        let (req, _) = setup(&h).await;
        let a = format!("state:{}", h.state("INC0000001", "agent-1", 3).await);
        let b = format!("reply:{}", h.reply("INC0000001", "agent-1", false, "published", 2).await);
        let (status, _, body) = h.read(&req, &[&a, &a]).await;
        assert_eq!((status, body), (StatusCode::OK, json!({ "marked": 1 })));
        assert_eq!(h.read(&req, &[&a, &b]).await.2, json!({ "marked": 1 }));
        assert_eq!(h.n_of("SELECT count(*) FROM notification_read WHERE subject = 'req-1'").await, 2);
        assert_eq!(h.list(&req).await["unread"], 0);
    })
    .await
}

#[tokio::test]
async fn ac_014_4_ids_outside_the_feed_are_skipped() {
    with_h(|h| async move {
        let (req, _) = setup(&h).await;
        h.ticket("INC0000002", "other-1").await;
        let theirs = format!("state:{}", h.state("INC0000002", "agent-1", 3).await);
        let old = format!("state:{}", h.state("INC0000001", "agent-1", 31 * 24 * 60).await);
        let (status, _, body) = h.read(&req, &[&theirs, &old, "decision:987654"]).await;
        assert_eq!((status, body), (StatusCode::OK, json!({ "marked": 0 })));
        assert_eq!(h.n_of("SELECT count(*) FROM notification_read").await, 0);
    })
    .await
}

#[tokio::test]
async fn ac_014_4_erased_meanwhile_writes_nothing() {
    with_h(|h| async move {
        let (req, _) = setup(&h).await;
        let id = format!("state:{}", h.state("INC0000001", "agent-1", 3).await);
        let mut tx = h.pool.begin().await.unwrap();
        crate::account::lock(&mut tx, "req-1").await.unwrap();
        let h2 = h.clone();
        let task = tokio::spawn(async move { h2.read(&req, &[&id]).await.0 });
        tokio::time::sleep(Duration::from_millis(300)).await;
        sqlx::query("DELETE FROM auth_session WHERE subject = 'req-1'").execute(&mut *tx).await.unwrap();
        sqlx::query("DELETE FROM notification_read WHERE subject = 'req-1'").execute(&mut *tx).await.unwrap();
        tx.commit().await.unwrap();
        assert_eq!(task.await.unwrap(), StatusCode::UNAUTHORIZED);
        assert_eq!(h.n_of("SELECT count(*) FROM notification_read").await, 0);
    })
    .await
}

/// Captures this thread's log output while the test runs (the test runtime is single-threaded). `test_tracing` keeps
/// a parallel test that logs the same callsite with no subscriber from caching it as "never" (#167).
fn capture_logs() -> (Arc<Mutex<Vec<u8>>>, tracing::subscriber::DefaultGuard) {
    let buf = Arc::new(Mutex::new(Vec::new()));
    let writer = buf.clone();
    let sub = tracing_subscriber::fmt()
        .with_writer(move || LogWriter(writer.clone()))
        .with_ansi(false)
        .with_max_level(tracing::Level::INFO)
        .finish();
    (buf, crate::test_tracing::set_default(sub))
}

struct LogWriter(Arc<Mutex<Vec<u8>>>);
impl std::io::Write for LogWriter {
    fn write(&mut self, b: &[u8]) -> std::io::Result<usize> {
        self.0.lock().unwrap().extend_from_slice(b);
        Ok(b.len())
    }
    fn flush(&mut self) -> std::io::Result<()> {
        Ok(())
    }
}

#[tokio::test]
async fn ac_014_4_log_has_no_subject_or_ids() {
    with_h(|h| async move {
        let (req, _) = setup(&h).await;
        let s = h.state("INC0000001", "agent-1", 3).await;
        let (buf, _guard) = capture_logs();
        h.read(&req, &[&format!("state:{s}")]).await;
        h.read_all(&req).await;
        let logs = String::from_utf8(buf.lock().unwrap().clone()).unwrap();
        assert!(logs.contains("marked=1"), "{logs}");
        assert!(logs.contains("marked=0"), "{logs}");
        for secret in ["req-1", &format!("state:{s}"), "Name of"] {
            assert!(!logs.contains(secret), "{secret} in {logs}");
        }
    })
    .await
}

// ---- AC-014-5 ----

#[tokio::test]
async fn ac_014_5_cross_origin_is_403() {
    with_h(|h| async move {
        let (req, _) = setup(&h).await;
        h.state("INC0000001", "agent-1", 3).await;
        let (status, _, _) = h.post("/api/notifications/read-all", Some("http://evil.test"), Some(&req), Vec::new()).await;
        assert_eq!(status, StatusCode::FORBIDDEN);
        assert_eq!(h.n_of("SELECT count(*) FROM notification_read").await, 0);
    })
    .await
}

#[tokio::test]
async fn ac_014_5_signed_out_is_401() {
    with_h(|h| async move {
        assert_eq!(h.post("/api/notifications/read-all", Some(ORIGIN), None, Vec::new()).await.0, StatusCode::UNAUTHORIZED);
        let (req, _) = setup(&h).await;
        let big = vec![b'x'; 4097];
        assert_eq!(h.post("/api/notifications/read-all", Some(ORIGIN), Some(&req), big).await.0, StatusCode::PAYLOAD_TOO_LARGE);
    })
    .await
}

#[tokio::test]
async fn ac_014_5_marks_every_unread_item() {
    with_h(|h| async move {
        let (req, _) = setup(&h).await;
        let a = h.state("INC0000001", "agent-1", 3).await;
        h.reply("INC0000001", "agent-1", false, "published", 2).await;
        h.decide_ticket("INC0000001", "approve", 1).await;
        h.read(&req, &[&format!("state:{a}")]).await;
        // Any body up to 4 KiB is ignored.
        let (status, _, body) = h.post("/api/notifications/read-all", Some(ORIGIN), Some(&req), b"not json".to_vec()).await;
        assert_eq!((status, body), (StatusCode::OK, json!({ "marked": 2 })));
        assert_eq!(h.list(&req).await["unread"], 0);
        assert_eq!(h.read_all(&req).await.2, json!({ "marked": 0 }));
    })
    .await
}

#[tokio::test]
async fn ac_014_5_marks_at_most_500_newest() {
    with_h(|h| async move {
        let (req, _) = setup(&h).await;
        h.run(
            "INSERT INTO ticket_state_change (ticket_number, from_state, to_state, actor_subject, actor_name, actor_role, created_at) \
             SELECT 'INC0000001', 'new', 'triaged', 'agent-1', 'A', 'agent', now() - make_interval(mins => g) FROM generate_series(1, 503) g",
        )
        .await;
        assert_eq!(h.read_all(&req).await.2, json!({ "marked": 500 }));
        assert_eq!(h.list(&req).await["unread"], 3);
        // The oldest three are the ones left.
        assert_eq!(
            h.n_of("SELECT count(*) FROM ticket_state_change c WHERE NOT EXISTS (SELECT 1 FROM notification_read n WHERE n.item_id = c.id) \
                    AND c.created_at < now() - interval '500 minutes'").await,
            3
        );
        assert_eq!(h.read_all(&req).await.2, json!({ "marked": 3 }));
    })
    .await
}

#[tokio::test]
async fn ac_014_5_items_committed_after_the_snapshot_stay_unread() {
    with_h(|h| async move {
        let (req, _) = setup(&h).await;
        h.state("INC0000001", "agent-1", 3).await;
        // Hold the account lock so read-all waits, then commit a new item while it waits.
        let mut tx = h.pool.begin().await.unwrap();
        crate::account::lock(&mut tx, "req-1").await.unwrap();
        let h2 = h.clone();
        let task = tokio::spawn(async move { h2.read_all(&req).await });
        tokio::time::sleep(Duration::from_millis(300)).await;
        tx.commit().await.unwrap();
        let (status, _, body) = task.await.unwrap();
        assert_eq!((status, body), (StatusCode::OK, json!({ "marked": 1 })));
        // A change that commits after the insert's snapshot isn't marked.
        h.state("INC0000001", "agent-1", 0).await;
        let cookie = "hhd_session=session-req-1";
        assert_eq!(h.list(cookie).await["unread"], 1);
    })
    .await
}

// ---- AC-014-6 ----

#[tokio::test]
async fn ac_014_6_migration_replays() {
    with_h(|h| async move {
        sqlx::raw_sql(MIGRATION).execute(&h.pool).await.unwrap();
        sqlx::raw_sql(MIGRATION).execute(&h.pool).await.unwrap();
        assert_eq!(h.n_of("SELECT count(*) FROM pg_indexes WHERE schemaname = current_schema() \
                    AND indexname IN ('notification_read_read_at_idx', 'ticket_reply_author_created_idx')").await, 2);
    })
    .await
}

#[tokio::test]
async fn ac_014_6_constraints_reject_unknown_kinds() {
    with_h(|h| async move {
        let bad = [
            "INSERT INTO notification_read (subject, item_kind, item_id) VALUES ('a', 'ticket', 1)",
            "INSERT INTO notification_read (subject, item_kind, item_id) VALUES (NULL, 'state', 1)",
            "INSERT INTO notification_read (subject, item_kind, item_id) VALUES ('a', 'state', NULL)",
        ];
        for sql in bad {
            assert!(sqlx::query(sql).execute(&h.pool).await.is_err(), "{sql}");
        }
        h.run("INSERT INTO notification_read (subject, item_kind, item_id) VALUES ('a', 'state', 1)").await;
        assert!(sqlx::query("INSERT INTO notification_read (subject, item_kind, item_id) VALUES ('a', 'state', 1)").execute(&h.pool).await.is_err());
    })
    .await
}

#[tokio::test]
async fn ac_014_6_prune_deletes_marks_older_than_30_days() {
    with_h(|h| async move {
        let (req, _) = setup(&h).await;
        h.run("INSERT INTO notification_read (subject, item_kind, item_id, read_at) VALUES \
               ('other', 'state', 1, now() - interval '31 days'), ('other', 'state', 2, now() - interval '29 days')").await;
        // A mark writes only the caller's rows: the old one waits for the hourly run.
        assert_eq!(h.read(&req, &["state:3"]).await.0, StatusCode::OK);
        assert_eq!(h.read_all(&req).await.0, StatusCode::OK);
        assert_eq!(h.n_of("SELECT count(*) FROM notification_read").await, 2);
        assert_eq!(prune_read(&h.pool).await.unwrap(), 1);
        assert_eq!(h.n_of("SELECT count(*) FROM notification_read WHERE read_at < now() - interval '30 days'").await, 0);
        assert_eq!(h.n_of("SELECT count(*) FROM notification_read").await, 1);
        // The hourly retention run (AC-009-35) is what calls it.
        h.run("INSERT INTO notification_read (subject, item_kind, item_id, read_at) VALUES ('x', 'reply', 1, now() - interval '31 days')").await;
        crate::moderation::retention::run_and_log(&h.pool).await.unwrap();
        assert_eq!(h.n_of("SELECT count(*) FROM notification_read").await, 1);
        assert_eq!(prune_read(&h.pool).await.unwrap(), 0);
    })
    .await
}

#[tokio::test]
async fn ac_014_6_prune_logs_the_count_only() {
    with_h(|h| async move {
        h.run("INSERT INTO notification_read (subject, item_kind, item_id, read_at) VALUES \
               ('secret-subject', 'state', 987654, now() - interval '31 days')").await;
        let (buf, _guard) = capture_logs();
        crate::moderation::retention::run_and_log(&h.pool).await.unwrap();
        let logs = String::from_utf8(buf.lock().unwrap().clone()).unwrap();
        assert!(logs.contains("notification read prune"), "{logs}");
        assert!(logs.contains("deleted=1"), "{logs}");
        for secret in ["secret-subject", "987654", "state:"] {
            assert!(!logs.contains(secret), "{secret} in {logs}");
        }
    })
    .await
}

#[tokio::test]
async fn ac_014_6_prune_works_in_batches_and_concurrent_prunes_delete_each_row_once() {
    with_h(|h| async move {
        let n = PRUNE_BATCH * 2 + 7;
        h.run(&format!(
            "INSERT INTO notification_read (subject, item_kind, item_id, read_at) \
              SELECT 'acct-' || (g % 9), 'state', g, now() - interval '31 days' FROM generate_series(1, {n}) g"
        ))
        .await;
        h.run("INSERT INTO notification_read (subject, item_kind, item_id) VALUES ('acct-1', 'reply', 1)").await;
        let (a, b) = tokio::join!(prune_read(&h.pool), prune_read(&h.pool));
        assert_eq!(a.unwrap() + b.unwrap(), n as u64);
        assert_eq!(h.n_of("SELECT count(*) FROM notification_read").await, 1, "only the fresh mark is left");
    })
    .await
}

#[tokio::test]
async fn ac_014_6_concurrent_marks_all_succeed_and_old_rows_are_still_pruned() {
    with_h(|h| async move {
        let (req, _) = setup(&h).await;
        let other = h.session("req-2", &["user"]).await;
        h.ticket("INC0000002", "req-2").await;
        let mut mine = Vec::new();
        let mut theirs = Vec::new();
        for m in 1..=20 {
            mine.push(format!("state:{}", h.state("INC0000001", "agent-1", m).await));
            theirs.push(format!("state:{}", h.state("INC0000002", "agent-1", m).await));
        }
        // Old marks of many accounts, the rows the old in-request prune made every mark fight over.
        h.run(
            "INSERT INTO notification_read (subject, item_kind, item_id, read_at) \
              SELECT 'old-' || (g % 50), 'reply', g, now() - interval '31 days' FROM generate_series(1, 2000) g",
        )
        .await;
        let mut tasks = Vec::new();
        for i in 0..20 {
            let (h2, cookie, id) = if i % 2 == 0 { (h.clone(), req.clone(), mine[i].clone()) } else { (h.clone(), other.clone(), theirs[i].clone()) };
            tasks.push(tokio::spawn(async move {
                if i % 4 == 3 { h2.read_all(&cookie).await } else { h2.read(&cookie, &[&id]).await }
            }));
        }
        // A prune running at the same moment doesn't make a mark fail either.
        let pruned = prune_read(&h.pool).await.unwrap();
        for t in tasks {
            let (status, _, body) = t.await.unwrap();
            assert_eq!(status, StatusCode::OK, "{body}");
        }
        let pruned = pruned + prune_read(&h.pool).await.unwrap();
        assert_eq!(pruned, 2000);
        assert_eq!(h.n_of("SELECT count(*) FROM notification_read WHERE read_at < now() - interval '30 days'").await, 0);
        assert_eq!(h.n_of("SELECT count(*) FROM notification_read WHERE subject = 'req-1'").await, 10);
        assert_eq!(h.n_of("SELECT count(*) FROM notification_read WHERE subject = 'req-2'").await, 20, "read-all marked all of theirs");
    })
    .await
}

#[tokio::test]
async fn ac_014_6_items_go_with_their_source_rows() {
    with_h(|h| async move {
        let (req, _) = setup(&h).await;
        h.state("INC0000001", "agent-1", 3).await;
        h.reply("INC0000001", "agent-1", false, "published", 2).await;
        h.decide_ticket("INC0000001", "approve", 1).await;
        assert_eq!(h.ids(&req).await.len(), 3);
        h.run("DELETE FROM ticket WHERE number = 'INC0000001'").await;
        assert_eq!(h.ids(&req).await, Vec::<String>::new());
        assert_eq!(h.list(&req).await["unread"], 0);
    })
    .await
}

#[test]
fn ac_014_4_id_pattern() {
    for ok in ["state:1", "assignment:7", "reply:9", "decision:1234567890123456789", "state:9999999999999999999"] {
        assert!(is_item_id(ok), "{ok}");
    }
    for bad in ["state:0", "state:01", "state:", "x:1", "state:1a", "state:12345678901234567890", "state:-1", ":1", "state"] {
        assert!(!is_item_id(bad), "{bad}");
    }
}

#[test]
fn ac_014_14_is_item_id_accepts_assignment() {
    for ok in ["assignment:1", "assignment:1234567890123456789"] {
        assert!(is_item_id(ok), "{ok}");
    }
    for bad in ["assignment:0", "assignment:", "Assignment:1", "assign:1", "assignments:1", "assignment:01"] {
        assert!(!is_item_id(bad), "{bad}");
    }
    assert_eq!(parse_ids(br#"{"ids":["assignment:5"]}"#), Some(vec![("assignment".to_owned(), 5)]));
}

// ---- AC-014-11 to AC-014-14 (CHG-058) ----

/// Requester `req-1` with INC0000001, held by Agent `agent-1` since 60 minutes ago. Returns (requester, agent).
async fn held(h: &H) -> (String, String) {
    let (req, agent) = setup(h).await;
    h.take("INC0000001", "agent-1", None, 60).await;
    (req, agent)
}

fn by_id(list: &Value, id: &str) -> Value {
    list["items"].as_array().unwrap().iter().find(|i| i["id"] == id).cloned().unwrap_or(Value::Null)
}

#[tokio::test]
async fn ac_014_11_requester_reply_and_state_change_reach_the_assignee() {
    with_h(|h| async move {
        let (_, agent) = held(&h).await;
        let s = h.state("INC0000001", "req-1", 5).await;
        let r = h.reply("INC0000001", "req-1", false, "published", 4).await;
        let list = h.list(&agent).await;
        assert_eq!(h.ids(&agent).await, [format!("reply:{r}"), format!("state:{s}")]);
        assert_eq!(by_id(&list, &format!("reply:{r}"))["by"], "requester");
        assert_eq!(by_id(&list, &format!("state:{s}"))["assigned"], true);
        assert_eq!(list["unread"], 2);
    })
    .await
}

#[tokio::test]
async fn ac_014_11_another_agents_reply_and_state_change_reach_the_assignee() {
    with_h(|h| async move {
        let (_, agent) = held(&h).await;
        let s = h.state("INC0000001", "agent-2", 5).await;
        let r = h.reply("INC0000001", "agent-2", false, "published", 4).await;
        let list = h.list(&agent).await;
        assert_eq!(by_id(&list, &format!("reply:{r}"))["by"], "agent");
        assert_eq!(by_id(&list, &format!("state:{s}"))["by"], "agent");
    })
    .await
}

#[tokio::test]
async fn ac_014_11_by_is_requester_or_agent() {
    with_h(|h| async move {
        let (_, agent) = held(&h).await;
        h.state("INC0000001", "req-1", 5).await;
        h.reply("INC0000001", "agent-2", false, "published", 4).await;
        h.reply("INC0000001", "system:deleted", false, "published", 3).await;
        for i in h.list(&agent).await["items"].as_array().unwrap() {
            assert!(i["by"] == "requester" || i["by"] == "agent", "{i}");
        }
    })
    .await
}

#[tokio::test]
async fn ac_014_11_a_moderator_or_admin_with_employee_is_by_agent() {
    with_h(|h| async move {
        let (_, agent) = held(&h).await;
        h.session("mod-1", &["moderator", "employee"]).await;
        h.session("admin-1", &["admin", "employee"]).await;
        let s = h.state("INC0000001", "mod-1", 5).await;
        let r = h.reply("INC0000001", "admin-1", false, "published", 4).await;
        let list = h.list(&agent).await;
        assert_eq!(by_id(&list, &format!("state:{s}"))["by"], "agent");
        assert_eq!(by_id(&list, &format!("reply:{r}"))["by"], "agent");
    })
    .await
}

#[tokio::test]
async fn ac_014_11_take_over_reaches_the_previous_holder() {
    with_h(|h| async move {
        let (req, agent) = held(&h).await;
        let other = h.session("agent-2", &["employee"]).await;
        let a = h.take("INC0000001", "agent-2", Some("agent-1"), 5).await;
        assert_eq!(h.ids(&agent).await, [format!("assignment:{a}")]);
        // Not the taker, nor the requester (Q554).
        assert!(h.ids(&other).await.is_empty());
        assert!(h.ids(&req).await.is_empty());
    })
    .await
}

#[tokio::test]
async fn ac_014_11_only_the_current_assignee_gets_held_ticket_items() {
    with_h(|h| async move {
        let (_, _) = held(&h).await;
        let other = h.session("agent-2", &["employee"]).await;
        h.state("INC0000001", "req-1", 5).await;
        h.reply("INC0000001", "req-1", false, "published", 4).await;
        assert!(h.ids(&other).await.is_empty());
    })
    .await
}

#[tokio::test]
async fn ac_014_11_items_from_before_the_take_are_not_items() {
    with_h(|h| async move {
        let (_, agent) = setup(&h).await;
        h.state("INC0000001", "req-1", 90).await;
        h.reply("INC0000001", "req-1", false, "published", 80).await;
        h.take("INC0000001", "agent-1", None, 60).await;
        assert!(h.ids(&agent).await.is_empty());
    })
    .await
}

#[tokio::test]
async fn ac_014_11_an_event_at_the_take_time_is_not_an_item() {
    with_h(|h| async move {
        let (_, agent) = setup(&h).await;
        let t = h.take("INC0000001", "agent-1", None, 60).await;
        let r = h.reply("INC0000001", "req-1", false, "published", 10).await;
        h.run(&format!("UPDATE ticket_reply SET created_at = (SELECT created_at FROM ticket_assignment_change WHERE id = {t}) WHERE id = {r}")).await;
        assert!(h.ids(&agent).await.is_empty());
    })
    .await
}

#[tokio::test]
async fn ac_014_11_releasing_or_being_taken_over_drops_held_ticket_items() {
    with_h(|h| async move {
        let (_, agent) = held(&h).await;
        h.reply("INC0000001", "req-1", false, "published", 50).await;
        assert_eq!(h.ids(&agent).await.len(), 1);
        h.release("INC0000001", "agent-1", 40).await;
        assert!(h.ids(&agent).await.is_empty());
        // Taken again, then taken over: only the take-over is left.
        h.take("INC0000001", "agent-1", None, 30).await;
        h.reply("INC0000001", "req-1", false, "published", 20).await;
        assert_eq!(h.ids(&agent).await.len(), 1);
        let a = h.take("INC0000001", "agent-2", Some("agent-1"), 10).await;
        assert_eq!(h.ids(&agent).await, [format!("assignment:{a}")]);
    })
    .await
}

#[tokio::test]
async fn ac_014_11_internal_notes_held_replies_and_decisions_are_not_assignee_items() {
    with_h(|h| async move {
        let (_, agent) = held(&h).await;
        h.reply("INC0000001", "agent-2", true, "published", 5).await;
        for status in ["pending", "held", "rejected"] {
            h.reply("INC0000001", "req-1", false, status, 5).await;
        }
        h.decide_ticket("INC0000001", "take_down", 4).await;
        let r = h.reply("INC0000001", "agent-2", false, "published", 30).await;
        h.decide_reply(r, "take_down", 3).await;
        assert_eq!(h.ids(&agent).await, [format!("reply:{r}")]);
    })
    .await
}

#[tokio::test]
async fn ac_014_11_own_actions_releases_and_scripted_events_are_not_items() {
    with_h(|h| async move {
        let (_, agent) = held(&h).await;
        h.state("INC0000001", "agent-1", 5).await;
        h.reply("INC0000001", "agent-1", false, "published", 4).await;
        // A release (even erasure's) never notifies, and a take by yourself from yourself isn't a take-over.
        h.release("INC0000001", "system:deleted", 3).await;
        h.take("INC0000001", "agent-1", None, 2).await;
        h.run("INSERT INTO ticket_assignment_change (ticket_number, action, actor_subject, actor_name, created_at, from_subject) \
               VALUES ('INC0000001', 'take', 'agent-1', 'Taker Name', now() - interval '1 minute', 'agent-1')").await;
        // Demo tickets can't be held, so their scripted events reach no assignee.
        h.ticket("INC0000009", "system:demo:bot").await;
        h.state("INC0000009", "system:demo:bot", 1).await;
        assert!(h.ids(&agent).await.is_empty());
    })
    .await
}

#[tokio::test]
async fn ac_014_11_pulled_tickets_give_no_assignee_items() {
    with_h(|h| async move {
        let (_, agent) = held(&h).await;
        h.state("INC0000001", "req-1", 5).await;
        h.reply("INC0000001", "req-1", false, "published", 4).await;
        for status in ["held", "rejected", "pending"] {
            h.run(&format!("UPDATE ticket SET moderation_status = '{status}' WHERE number = 'INC0000001'")).await;
            assert!(h.ids(&agent).await.is_empty(), "{status}");
        }
    })
    .await
}

#[tokio::test]
async fn ac_014_11_no_item_appears_twice() {
    with_h(|h| async move {
        let (req, agent) = held(&h).await;
        let s = h.state("INC0000001", "agent-2", 5).await;
        let r = h.reply("INC0000001", "agent-2", false, "published", 4).await;
        // An assignee who is also the author gets nothing twice (AC-006-132 makes it impossible; the feed holds anyway).
        h.run("UPDATE ticket SET assignee_subject = 'req-1' WHERE number = 'INC0000001'").await;
        let ids = h.ids(&req).await;
        assert_eq!(ids, [format!("reply:{r}"), format!("state:{s}")]);
        assert!(h.list(&req).await["items"].as_array().unwrap().iter().all(|i| i["assigned"] == false));
        assert!(h.ids(&agent).await.is_empty());
    })
    .await
}

#[tokio::test]
async fn ac_014_11_older_than_30_days_drops_out() {
    with_h(|h| async move {
        let (_, agent) = setup(&h).await;
        h.take("INC0000001", "agent-1", None, 60 * 24 * 40).await;
        h.reply("INC0000001", "req-1", false, "published", 60 * 24 * 31).await;
        let keep = h.reply("INC0000001", "req-1", false, "published", 60 * 24 * 29).await;
        h.ticket("INC0000002", "req-1").await;
        h.take("INC0000002", "agent-1", None, 60 * 24 * 40).await;
        h.take("INC0000002", "agent-2", Some("agent-1"), 60 * 24 * 31).await;
        assert_eq!(h.ids(&agent).await, [format!("reply:{keep}")]);
    })
    .await
}

#[tokio::test]
async fn ac_014_11_turned_off_holder_still_hears_about_published_tickets() {
    with_h(|h| async move {
        let (_, _) = held(&h).await;
        // Agent access turned off: the session no longer carries `employee`.
        h.run("DELETE FROM auth_session WHERE subject = 'agent-1'").await;
        let agent = h.session("agent-1", &["user"]).await;
        let r = h.reply("INC0000001", "req-1", false, "published", 5).await;
        assert_eq!(h.ids(&agent).await, [format!("reply:{r}")]);
    })
    .await
}

#[tokio::test]
async fn ac_014_12_migration_replays_and_backfills() {
    with_h(|h| async move {
        h.session("req-1", &["user"]).await;
        h.ticket("INC0000001", "req-1").await;
        h.take("INC0000001", "agent-1", None, 50).await;
        h.take("INC0000001", "agent-2", None, 40).await;
        h.release("INC0000001", "agent-2", 30).await;
        h.take("INC0000001", "agent-3", None, 20).await;
        h.take("INC0000001", "agent-1", None, 10).await;
        sqlx::raw_sql(ASSIGNEE_MIGRATION).execute(&h.pool).await.unwrap();
        sqlx::raw_sql(ASSIGNEE_MIGRATION).execute(&h.pool).await.unwrap();
        let froms: Vec<Option<String>> = sqlx::query_scalar("SELECT from_subject FROM ticket_assignment_change ORDER BY created_at, id")
            .fetch_all(&h.pool)
            .await
            .unwrap();
        assert_eq!(froms, [None, Some("agent-1".into()), None, None, Some("agent-3".into())]);
        assert_eq!(h.n_of("SELECT count(*) FROM pg_indexes WHERE schemaname = current_schema() \
                    AND indexname = 'ticket_assignment_change_from' AND indexdef LIKE '%WHERE (from_subject IS NOT NULL)%'").await, 1);
    })
    .await
}

#[tokio::test]
async fn ac_014_12_read_marks_accept_assignment_and_reject_unknown_kinds() {
    with_h(|h| async move {
        h.run("INSERT INTO notification_read (subject, item_kind, item_id) VALUES ('a', 'assignment', 1)").await;
        for kind in ["ticket", "take", "Assignment"] {
            let sql = format!("INSERT INTO notification_read (subject, item_kind, item_id) VALUES ('a', '{kind}', 1)");
            assert!(sqlx::query(&sql).execute(&h.pool).await.is_err(), "{kind}");
        }
    })
    .await
}

#[tokio::test]
async fn ac_014_13_fields_for_assignee_and_assignment_items() {
    with_h(|h| async move {
        let (_, agent) = held(&h).await;
        let s = h.state("INC0000001", "req-1", 5).await;
        let r = h.reply("INC0000001", "req-1", false, "published", 4).await;
        h.ticket("INC0000002", "req-1").await;
        h.take("INC0000002", "agent-1", None, 30).await;
        let a = h.take("INC0000002", "agent-2", Some("agent-1"), 3).await;
        let list = h.list(&agent).await;
        let assignment = by_id(&list, &format!("assignment:{a}"));
        assert_eq!(assignment["kind"], "assignment");
        assert_eq!(assignment["ticketNumber"], "INC0000002");
        assert_eq!(assignment["unread"], true);
        assert_eq!(assignment["assigned"], false);
        assert_eq!(assignment.as_object().unwrap().len(), 6, "{assignment}");
        let reply = by_id(&list, &format!("reply:{r}"));
        assert_eq!((reply["assigned"].clone(), reply["by"].clone()), (json!(true), json!("requester")));
        assert_eq!(reply.as_object().unwrap().len(), 7, "{reply}");
        let state = by_id(&list, &format!("state:{s}"));
        assert_eq!(state["toState"], "in_progress");
        assert_eq!(state.as_object().unwrap().len(), 8, "{state}");
    })
    .await
}

#[tokio::test]
async fn ac_014_13_tie_order_ends_with_assignment() {
    with_h(|h| async move {
        let (_, agent) = held(&h).await;
        let mine = h.reply("INC0000001", "agent-1", false, "published", 50).await;
        h.ticket("INC0000002", "req-1").await;
        h.take("INC0000002", "agent-1", None, 30).await;
        let a = h.take("INC0000002", "agent-2", Some("agent-1"), 5).await;
        let s = h.state("INC0000001", "req-1", 5).await;
        let r = h.reply("INC0000001", "req-1", false, "published", 5).await;
        let d = h.decide_reply(mine, "take_down", 5).await;
        // One instant for all four rows: each statement reading its own `now()` can cross a
        // second boundary, which breaks the tie this test is about.
        let at: String = sqlx::query_scalar("SELECT (date_trunc('second', now()) - interval '5 minutes')::text")
            .fetch_one(&h.pool)
            .await
            .unwrap();
        h.run(&format!("UPDATE ticket_state_change SET created_at = '{at}'::timestamptz")).await;
        h.run(&format!("UPDATE ticket_reply SET created_at = '{at}'::timestamptz WHERE author_subject = 'req-1'")).await;
        h.run(&format!("UPDATE moderation_decision SET created_at = '{at}'::timestamptz")).await;
        h.run(&format!("UPDATE ticket_assignment_change SET created_at = '{at}'::timestamptz WHERE id = {a}")).await;
        assert_eq!(h.ids(&agent).await, [format!("decision:{d}"), format!("state:{s}"), format!("reply:{r}"), format!("assignment:{a}")]);
    })
    .await
}

#[tokio::test]
async fn ac_014_13_unread_counts_assignee_items() {
    with_h(|h| async move {
        let (_, agent) = held(&h).await;
        let r = h.reply("INC0000001", "req-1", false, "published", 4).await;
        h.ticket("INC0000002", "req-1").await;
        h.take("INC0000002", "agent-1", None, 30).await;
        h.take("INC0000002", "agent-2", Some("agent-1"), 3).await;
        assert_eq!(h.list(&agent).await["unread"], 2);
        let (_, _, count) = h.get("/api/notifications/count", Some(&agent)).await;
        assert_eq!(count, json!({ "unread": 2 }));
        h.read(&agent, &[&format!("reply:{r}")]).await;
        let (_, _, count) = h.get("/api/notifications/count", Some(&agent)).await;
        assert_eq!(count, json!({ "unread": 1 }));
    })
    .await
}

#[tokio::test]
async fn ac_014_13_caps_hold_with_assignee_items() {
    with_h(|h| async move {
        let (_, agent) = held(&h).await;
        h.run("INSERT INTO ticket_reply (ticket_number, body, author_subject, author_name, author_role, moderation_status, internal, created_at) \
               SELECT 'INC0000001', 'b', 'req-1', 'R', 'requester', 'published', false, now() - make_interval(secs => g) FROM generate_series(1, 120) g").await;
        let list = h.list(&agent).await;
        assert_eq!(list["items"].as_array().unwrap().len(), 50);
        assert_eq!(list["unread"], 100);
    })
    .await
}

#[tokio::test]
async fn ac_014_13_no_name_or_subject_in_assignee_or_assignment_items() {
    with_h(|h| async move {
        let (_, agent) = held(&h).await;
        h.state("INC0000001", "req-1", 5).await;
        h.reply("INC0000001", "agent-2", false, "published", 4).await;
        h.ticket("INC0000002", "req-1").await;
        h.take("INC0000002", "agent-1", None, 30).await;
        h.take("INC0000002", "agent-2", Some("agent-1"), 3).await;
        let text = h.list(&agent).await.to_string();
        for secret in ["req-1", "agent-2", "agent-1", "Name", "Secret", "@hhd.local"] {
            assert!(!text.contains(secret), "{secret} in {text}");
        }
    })
    .await
}

#[tokio::test]
async fn ac_014_14_assignment_ids_are_accepted_and_marked() {
    with_h(|h| async move {
        let (_, agent) = held(&h).await;
        let a = h.take("INC0000001", "agent-2", Some("agent-1"), 3).await;
        let id = format!("assignment:{a}");
        let (status, _, res) = h.read(&agent, &[&id]).await;
        assert_eq!((status, res), (StatusCode::OK, json!({ "marked": 1 })));
        assert_eq!(by_id(&h.list(&agent).await, &id)["unread"], false);
    })
    .await
}

#[tokio::test]
async fn ac_014_14_other_accounts_assignment_ids_are_skipped() {
    with_h(|h| async move {
        let (req, _) = held(&h).await;
        let a = h.take("INC0000001", "agent-2", Some("agent-1"), 3).await;
        let (status, _, res) = h.read(&req, &[&format!("assignment:{a}")]).await;
        assert_eq!((status, res), (StatusCode::OK, json!({ "marked": 0 })));
        assert_eq!(h.n_of("SELECT count(*) FROM notification_read").await, 0);
    })
    .await
}

#[tokio::test]
async fn ac_014_14_read_all_marks_assignee_items() {
    with_h(|h| async move {
        let (_, agent) = held(&h).await;
        h.reply("INC0000001", "req-1", false, "published", 4).await;
        h.ticket("INC0000002", "req-1").await;
        h.take("INC0000002", "agent-1", None, 30).await;
        h.take("INC0000002", "agent-2", Some("agent-1"), 3).await;
        let (status, _, res) = h.read_all(&agent).await;
        assert_eq!((status, res), (StatusCode::OK, json!({ "marked": 2 })));
        assert_eq!(h.list(&agent).await["unread"], 0);
    })
    .await
}

// ---- CHG-061: Moderation edits ----

#[tokio::test]
async fn ac_014_2_edit_and_edit_appeal_decisions_reach_the_author() {
    with_h(|h| async move {
        let (req, agent) = setup(&h).await;
        let edit = h.decide_ticket("INC0000001", "edit_approve", 3).await;
        let restore = h.decide_ticket("INC0000001", "appeal_restore", 2).await;
        let reply = h.reply("INC0000001", "agent-1", false, "published", 10).await;
        let keep = h.decide_reply(reply, "appeal_keep", 1).await;
        let items = h.list(&req).await["items"].clone();
        let decisions: Vec<(String, String)> = items
            .as_array()
            .unwrap()
            .iter()
            .filter(|i| i["kind"] == "decision")
            .map(|i| (i["id"].as_str().unwrap().to_owned(), i["decision"].as_str().unwrap().to_owned()))
            .collect();
        assert_eq!(
            decisions,
            [(format!("decision:{restore}"), "appeal_restore".to_owned()), (format!("decision:{edit}"), "edit_approve".to_owned())]
        );
        assert!(!items.to_string().contains("Moderator Name") && !items.to_string().contains("mod-1"));
        assert_eq!(h.ids(&agent).await, [format!("decision:{keep}")]);
        assert_eq!(h.list(&agent).await["items"][0]["decision"], "appeal_keep");
    })
    .await
}
