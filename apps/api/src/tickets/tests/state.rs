//! CHG-050: state actions (AC-006-112 to AC-006-117).

use std::time::Duration;

use super::*;
use crate::tickets::state::{DEMO, FORBIDDEN, HOURLY_LIMIT, NOT_ALLOWED, STALE, TICKET_LIMIT, UNPUBLISHED};

const MIGRATION: &str = include_str!("../../../migrations/20261221000001_ticket_state_change.sql");

fn state_req(origin: Option<&str>, cookie: Option<&str>, number: &str, body: Vec<u8>) -> Request<Body> {
    let mut req = Request::post(format!("/api/tickets/{number}/state")).header(header::CONTENT_TYPE, "application/json");
    if let Some(o) = origin {
        req = req.header(header::ORIGIN, o);
    }
    if let Some(c) = cookie {
        req = req.header(header::COOKIE, c);
    }
    req.body(Body::from(body)).unwrap()
}

fn change_body(from: &str, to: &str) -> Vec<u8> {
    serde_json::to_vec(&json!({ "from": from, "to": to })).unwrap()
}

/// A request that can run on its own task, for the lock tests.
fn spawn_change(h: &H, cookie: &str, number: &str, from: &str, to: &str) -> tokio::task::JoinHandle<(StatusCode, Value)> {
    let app = h.app.clone();
    let req = state_req(Some(ORIGIN), Some(cookie), number, change_body(from, to));
    tokio::spawn(async move {
        let res = app.oneshot(req).await.unwrap();
        let status = res.status();
        let bytes = res.into_body().collect().await.unwrap().to_bytes();
        (status, serde_json::from_slice(&bytes).unwrap_or(Value::Null))
    })
}

impl H {
    async fn change(&self, cookie: &str, number: &str, from: &str, to: &str) -> (StatusCode, HeaderMap, Value) {
        self.send(state_req(Some(ORIGIN), Some(cookie), number, change_body(from, to))).await
    }

    async fn run_sql(&self, sql: &str) {
        sqlx::query(sql).execute(&self.pool).await.unwrap();
    }

    async fn n_of(&self, sql: &str) -> i64 {
        sqlx::query_scalar(sql).fetch_one(&self.pool).await.unwrap()
    }

    /// A requester (`user`) with a published ticket, and an Agent. Returns (requester, agent, number).
    async fn setup(&self) -> (String, String, String) {
        let req = self.session("req-1", "Rita Requester", &["user"]).await;
        let agent = self.session("agent-1", "Andy Agent", &["employee"]).await;
        let number = self.file_one(&req).await;
        (req, agent, number)
    }

    /// Inserts a published ticket by `author` straight into the table.
    async fn insert_ticket(&self, number: &str, author: &str, ty: &str) {
        self.run_sql(&format!(
            "INSERT INTO ticket (number, type, summary, description, affected_name, affected_role, affected_tenure_years, \
             impact, urgency, priority, author_subject, author_name, moderation_status, is_public) VALUES \
             ('{number}', '{ty}', 'Summary here', 'A description here.', 'Pat', 'Dev', 3, 'low', 'low', 'P4', '{author}', 'Persona', 'published', true)"
        ))
        .await;
    }

    /// Inserts `n` Agent changes by `actor` on `number`, `minutes_ago` back.
    async fn insert_changes(&self, number: &str, actor: &str, n: i64, minutes_ago: i64) {
        self.insert_changes_as(number, actor, "agent", n, minutes_ago).await;
    }

    /// Inserts `n` changes by `actor` acting as `role` on `number`, `minutes_ago` back.
    async fn insert_changes_as(&self, number: &str, actor: &str, role: &str, n: i64, minutes_ago: i64) {
        self.run_sql(&format!(
            "INSERT INTO ticket_state_change (ticket_number, from_state, to_state, actor_subject, actor_name, actor_role, created_at) \
             SELECT '{number}', 'triaged', 'in_progress', '{actor}', 'X', '{role}', now() - make_interval(mins => {minutes_ago}) \
             FROM generate_series(1, {n})"
        ))
        .await;
    }
}

fn targets(body: &Value) -> Vec<&str> {
    body["stateTargets"].as_array().unwrap().iter().map(|v| v.as_str().unwrap()).collect()
}

// ---- AC-006-112 ----

#[tokio::test]
async fn ac_006_115_agent_on_own_ticket_acts_as_requester() {
    with_h(|h| async move {
        let agent = h.session("agent-1", "Andy Agent", &["employee"]).await;
        let number = h.file_one(&agent).await;
        let (_, _, body) = h.get(Some(&agent), &number).await;
        assert_eq!((body["stateActor"].as_str(), targets(&body)), (Some("requester"), vec!["resolved"]));
        let (status, _, body) = h.change(&agent, &number, "new", "in_progress").await;
        assert_eq!((status, body["error"].as_str()), (StatusCode::CONFLICT, Some(NOT_ALLOWED)));
        let (status, _, body) = h.change(&agent, &number, "new", "resolved").await;
        assert_eq!(status, StatusCode::OK, "{body}");
        assert_eq!(body["stateChange"]["actorRole"], "requester");
    })
    .await
}

// ---- AC-006-114 ----

#[tokio::test]
async fn ac_006_114_actor_and_targets_per_reader() {
    with_h(|h| async move {
        let (req, agent, number) = h.setup().await;
        let moderator = h.session("mod-1", "Mo", &["moderator"]).await;
        let mod_agent = h.session("mod-2", "Mia", &["moderator", "employee"]).await;
        let (_, _, body) = h.get(Some(&agent), &number).await;
        assert_eq!(body["stateActor"], "agent");
        assert_eq!(
            targets(&body),
            [
                "triaged",
                "in_progress",
                "waiting_on_human",
                "pending_budget",
                "root_cause_unknown",
                "resolved",
                "resolved_disputed",
                "rejected"
            ]
        );
        assert_eq!(h.get(Some(&mod_agent), &number).await.2["stateActor"], "agent");
        let (_, _, body) = h.get(Some(&req), &number).await;
        assert_eq!((body["stateActor"].as_str(), targets(&body)), (Some("requester"), vec!["resolved"]));
        let (_, _, body) = h.get(Some(&moderator), &number).await;
        assert_eq!((body["stateActor"].clone(), targets(&body)), (Value::Null, vec![]));
        h.run_sql(&format!("UPDATE ticket SET is_public = true WHERE number = '{number}'")).await;
        let (_, _, body) = h.get(None, &number).await;
        assert_eq!((body["stateActor"].clone(), targets(&body), body["stateChanges"].clone()), (Value::Null, vec![], json!([])));
        // Closed: both get "reopened".
        assert_eq!(h.change(&agent, &number, "new", "resolved").await.0, StatusCode::OK);
        assert_eq!(targets(&h.get(Some(&agent), &number).await.2), ["reopened"]);
        assert_eq!(targets(&h.get(Some(&req), &number).await.2), ["reopened"]);
    })
    .await
}

#[tokio::test]
async fn ac_006_114_unpublished_tickets_offer_no_targets() {
    with_h(|h| async move {
        let req = h.session("req-1", "Rita", &["user"]).await;
        let (_, _, created) = h.post(&req, &valid()).await;
        let number = created["number"].as_str().unwrap();
        for status in ["pending", "held"] {
            h.run_sql(&format!("UPDATE ticket SET moderation_status = '{status}' WHERE number = '{number}'")).await;
            let (_, _, body) = h.get(Some(&req), number).await;
            assert_eq!((body["stateActor"].clone(), targets(&body)), (Value::Null, vec![]), "{status}");
        }
    })
    .await
}

#[tokio::test]
async fn ac_006_114_demo_tickets_offer_no_targets() {
    with_h(|h| async move {
        let agent = h.session("agent-1", "Andy", &["employee"]).await;
        h.insert_ticket("INC9000001", "system:demo:cachet", "incident").await;
        h.insert_ticket("INC9000002", "system:gen:abc", "incident").await;
        for number in ["INC9000001", "INC9000002"] {
            let (_, _, body) = h.get(Some(&agent), number).await;
            assert_eq!((body["stateActor"].clone(), targets(&body)), (Value::Null, vec![]), "{number}");
        }
    })
    .await
}

#[tokio::test]
async fn ac_006_114_public_and_requester_get_no_actor_name() {
    with_h(|h| async move {
        let (req, agent, number) = h.setup().await;
        let other = h.session("agent-2", "Other Agent", &["employee"]).await;
        h.run_sql(&format!("UPDATE ticket SET is_public = true WHERE number = '{number}'")).await;
        assert_eq!(h.change(&agent, &number, "new", "in_progress").await.0, StatusCode::OK);
        for (who, cookie) in [("public", None), ("requester", Some(req.as_str())), ("other agent", Some(other.as_str()))] {
            let (_, _, body) = h.get(cookie, &number).await;
            let c = &body["stateChanges"][0];
            assert_eq!((c["actorName"].clone(), c["actorRole"].as_str()), (Value::Null, Some("agent")), "{who}");
            assert_eq!((c["from"].as_str(), c["to"].as_str()), (Some("new"), Some("in_progress")));
        }
        // The actor sees their own name.
        assert_eq!(h.get(Some(&agent), &number).await.2["stateChanges"][0]["actorName"], "Andy Agent");
    })
    .await
}

#[tokio::test]
async fn ac_006_114_moderators_and_admins_see_actor_names() {
    with_h(|h| async move {
        let (_, agent, number) = h.setup().await;
        let moderator = h.session("mod-1", "Mo", &["moderator"]).await;
        let admin = h.session("admin-1", "Ann", &["admin"]).await;
        assert_eq!(h.change(&agent, &number, "new", "in_progress").await.0, StatusCode::OK);
        for cookie in [&moderator, &admin] {
            assert_eq!(h.get(Some(cookie), &number).await.2["stateChanges"][0]["actorName"], "Andy Agent");
        }
    })
    .await
}

#[tokio::test]
async fn ac_006_114_no_subject_in_any_response() {
    with_h(|h| async move {
        let (req, agent, number) = h.setup().await;
        let admin = h.session("admin-1", "Ann", &["admin"]).await;
        let (_, _, posted) = h.change(&agent, &number, "new", "in_progress").await;
        assert!(!posted.to_string().contains("agent-1"));
        for cookie in [&req, &agent, &admin] {
            let text = h.get(Some(cookie), &number).await.2.to_string();
            assert!(!text.contains("agent-1") && !text.contains("req-1"), "{text}");
        }
    })
    .await
}

#[tokio::test]
async fn ac_006_114_changes_never_reach_the_queue() {
    with_h(|h| async move {
        let (_, agent, number) = h.setup().await;
        let admin = h.session("admin-1", "Ann", &["admin"]).await;
        assert_eq!(h.change(&agent, &number, "new", "resolved").await.0, StatusCode::OK);
        let (_, _, page) = h.list(Some(&admin), "?tab=resolved").await;
        assert_eq!(numbers(&page), [number.clone()], "the stored state moves it to the Resolved tab");
        let text = page.to_string();
        assert!(!text.contains("stateChanges") && !text.contains("Andy Agent"), "{text}");
    })
    .await
}

// ---- AC-006-115 ----

#[tokio::test]
async fn ac_006_115_cross_origin_is_403_before_anything_else() {
    with_h(|h| async move {
        for origin in [None, Some("https://evil.example")] {
            let (status, _, body) = h.send(state_req(origin, None, "bad", b"[".to_vec())).await;
            assert_eq!(status, StatusCode::FORBIDDEN, "{origin:?}");
            assert_error(&body);
        }
    })
    .await
}

#[tokio::test]
async fn ac_006_115_signed_out_is_401() {
    with_h(|h| async move {
        for cookie in [None, Some("hhd_session=nope")] {
            let (status, _, _) = h.send(state_req(Some(ORIGIN), cookie, "bad", b"[".to_vec())).await;
            assert_eq!(status, StatusCode::UNAUTHORIZED);
        }
    })
    .await
}

#[tokio::test]
async fn ac_006_115_unreadable_ticket_is_404_like_get() {
    with_h(|h| async move {
        let agent = h.session("agent-1", "Andy", &["employee"]).await;
        let req = h.session("req-1", "Rita", &["user"]).await;
        let (_, _, created) = h.post(&req, &valid()).await;
        let pending = created["number"].as_str().unwrap().to_owned();
        let (_, _, get_body) = h.get(Some(&agent), &pending).await;
        for number in ["bad", "INC9999999", pending.as_str()] {
            let (status, _, body) = h.change(&agent, number, "new", "in_progress").await;
            assert_eq!((status, &body), (StatusCode::NOT_FOUND, &get_body), "{number}");
        }
    })
    .await
}

#[tokio::test]
async fn ac_006_115_user_moderator_and_admin_are_403() {
    with_h(|h| async move {
        let (_, _, number) = h.setup().await;
        h.run_sql(&format!("UPDATE ticket SET is_public = true WHERE number = '{number}'")).await;
        for (subject, roles) in [("u-2", &["user"][..]), ("mod-1", &["moderator"][..]), ("admin-1", &["admin"][..])] {
            let cookie = h.session(subject, "X", roles).await;
            let (status, _, body) = h.change(&cookie, &number, "new", "in_progress").await;
            assert_eq!((status, body["error"].as_str()), (StatusCode::FORBIDDEN, Some(FORBIDDEN)), "{roles:?}");
        }
        assert_eq!(h.n_of("SELECT count(*) FROM ticket_state_change").await, 0);
    })
    .await
}

#[tokio::test]
async fn ac_006_115_body_over_1_kib_is_413() {
    with_h(|h| async move {
        let (_, agent, number) = h.setup().await;
        let big = format!("{{\"from\":\"new\",\"to\":\"in_progress\",\"x\":\"{}\"}}", "a".repeat(1100));
        let (status, _, _) = h.send(state_req(Some(ORIGIN), Some(&agent), &number, big.into_bytes())).await;
        assert_eq!(status, StatusCode::PAYLOAD_TOO_LARGE);
    })
    .await
}

#[tokio::test]
async fn ac_006_115_shape_and_unknown_states_are_400() {
    with_h(|h| async move {
        let (_, agent, number) = h.setup().await;
        for bad in [
            json!(["new", "triaged"]),
            json!({ "from": "new" }),
            json!({ "from": "new", "to": "triaged", "note": "x" }),
            json!({ "from": 1, "to": "triaged" }),
            json!("new"),
        ] {
            let (status, _, body) = h.send(state_req(Some(ORIGIN), Some(&agent), &number, serde_json::to_vec(&bad).unwrap())).await;
            assert_eq!(status, StatusCode::BAD_REQUEST, "{bad}");
            assert!(body.get("field").is_none(), "{bad}");
        }
        for (from, to, field) in [("bogus", "bogus", "from"), ("new", "bogus", "to"), ("New", "triaged", "from")] {
            let (status, _, body) = h.change(&agent, &number, from, to).await;
            assert_eq!((status, body["field"].as_str()), (StatusCode::BAD_REQUEST, Some(field)), "{from} {to}");
        }
    })
    .await
}

#[tokio::test]
async fn ac_006_115_requester_cant_set_an_agent_state() {
    with_h(|h| async move {
        let (req, _, number) = h.setup().await;
        for to in ["in_progress", "triaged", "resolved_disputed", "reopened"] {
            let (status, _, body) = h.change(&req, &number, "new", to).await;
            assert_eq!((status, body["error"].as_str()), (StatusCode::CONFLICT, Some(NOT_ALLOWED)), "{to}");
        }
        assert_eq!(h.n_of("SELECT count(*) FROM ticket_state_change").await, 0);
    })
    .await
}

#[tokio::test]
async fn ac_006_115_new_and_unknown_are_refused() {
    with_h(|h| async move {
        let (_, agent, number) = h.setup().await;
        for to in ["new", "reopened", "scheduled"] {
            let (status, _, body) = h.change(&agent, &number, "new", to).await;
            assert_eq!((status, body["error"].as_str()), (StatusCode::CONFLICT, Some(NOT_ALLOWED)), "{to}");
        }
        assert_eq!(h.change(&agent, &number, "new", "nope").await.0, StatusCode::BAD_REQUEST);
        assert_eq!(h.n_of("SELECT count(*) FROM ticket WHERE state <> 'new'").await, 0);
    })
    .await
}

#[tokio::test]
async fn ac_006_115_demo_and_generated_tickets_are_409() {
    with_h(|h| async move {
        let agent = h.session("agent-1", "Andy", &["employee"]).await;
        h.insert_ticket("INC9000001", "system:demo:cachet", "incident").await;
        h.insert_ticket("INC9000002", "system:gen:abc", "incident").await;
        for number in ["INC9000001", "INC9000002"] {
            let (status, _, body) = h.change(&agent, number, "new", "in_progress").await;
            assert_eq!((status, body["error"].as_str()), (StatusCode::CONFLICT, Some(DEMO)), "{number}");
        }
    })
    .await
}

#[tokio::test]
async fn ac_006_115_unpublished_ticket_is_409() {
    with_h(|h| async move {
        let req = h.session("req-1", "Rita", &["user"]).await;
        let (_, _, created) = h.post(&req, &valid()).await;
        let number = created["number"].as_str().unwrap();
        let (status, _, body) = h.change(&req, number, "new", "resolved").await;
        assert_eq!((status, body["error"].as_str()), (StatusCode::CONFLICT, Some(UNPUBLISHED)));
    })
    .await
}

#[tokio::test]
async fn ac_006_115_stale_from_is_409() {
    with_h(|h| async move {
        let (_, agent, number) = h.setup().await;
        assert_eq!(h.change(&agent, &number, "new", "in_progress").await.0, StatusCode::OK);
        let (status, _, body) = h.change(&agent, &number, "new", "resolved").await;
        assert_eq!((status, body["error"].as_str()), (StatusCode::CONFLICT, Some(STALE)));
    })
    .await
}

#[tokio::test]
async fn ac_006_115_scripted_state_is_the_from() {
    with_h(|h| async move {
        let (_, agent, number) = h.setup().await;
        // At minute 10 the script says Triaged (step 2 at 2 to 6, step 3 at 15 to 30).
        h.run_sql(&format!("UPDATE ticket SET created_at = now() - interval '10 minutes' WHERE number = '{number}'")).await;
        assert_eq!(h.get(Some(&agent), &number).await.2["state"], "triaged");
        assert_eq!(h.change(&agent, &number, "new", "in_progress").await.2["error"], STALE);
        let (status, _, body) = h.change(&agent, &number, "triaged", "in_progress").await;
        assert_eq!(status, StatusCode::OK, "{body}");
        assert_eq!(body["stateChange"]["from"], "triaged");
    })
    .await
}

#[tokio::test]
async fn ac_006_115_concurrent_changes_one_wins() {
    with_h(|h| async move {
        let (_, agent, number) = h.setup().await;
        let other = h.session("agent-2", "Other", &["employee"]).await;
        let a = spawn_change(&h, &agent, &number, "new", "in_progress");
        let b = spawn_change(&h, &other, &number, "new", "resolved");
        let mut statuses = vec![a.await.unwrap().0, b.await.unwrap().0];
        statuses.sort();
        assert_eq!(statuses, [StatusCode::OK, StatusCode::CONFLICT]);
        assert_eq!(h.n_of("SELECT count(*) FROM ticket_state_change").await, 1);
    })
    .await
}

#[tokio::test]
async fn ac_006_115_hundred_per_ticket_then_409() {
    with_h(|h| async move {
        let (_, agent, number) = h.setup().await;
        h.insert_changes(&number, "someone", 99, 600).await;
        assert_eq!(h.change(&agent, &number, "new", "in_progress").await.0, StatusCode::OK, "the 100th");
        let (status, _, body) = h.change(&agent, &number, "in_progress", "triaged").await;
        assert_eq!((status, body["error"].as_str()), (StatusCode::CONFLICT, Some(TICKET_LIMIT)));
    })
    .await
}

#[tokio::test]
async fn ac_006_115_requester_can_reopen_a_ticket_agents_filled() {
    with_h(|h| async move {
        let (req, agent, number) = h.setup().await;
        // Agents used up the ticket's 100 changes and left it resolved.
        h.insert_changes(&number, "someone", 100, 600).await;
        h.run_sql(&format!("UPDATE ticket SET state = 'resolved' WHERE number = '{number}'")).await;
        assert_eq!(h.change(&agent, &number, "resolved", "reopened").await.2["error"], TICKET_LIMIT);
        let (status, _, body) = h.change(&req, &number, "resolved", "reopened").await;
        assert_eq!(status, StatusCode::OK, "{body}");
        assert_eq!(body["stateChange"]["actorRole"], "requester");
    })
    .await
}

#[tokio::test]
async fn ac_006_115_requester_has_own_hundred_then_409() {
    with_h(|h| async move {
        let (req, _, number) = h.setup().await;
        // A full Agent budget doesn't count against the requester's own 100.
        h.insert_changes(&number, "someone", 100, 600).await;
        h.insert_changes_as(&number, "req-1", "requester", 99, 600).await;
        h.run_sql(&format!("UPDATE ticket SET state = 'resolved' WHERE number = '{number}'")).await;
        assert_eq!(h.change(&req, &number, "resolved", "reopened").await.0, StatusCode::OK, "the requester's 100th");
        let (status, _, body) = h.change(&req, &number, "reopened", "resolved").await;
        assert_eq!((status, body["error"].as_str()), (StatusCode::CONFLICT, Some(TICKET_LIMIT)), "the requester's 101st");
        assert_eq!(h.n_of(&format!("SELECT count(*) FROM ticket_state_change WHERE ticket_number = '{number}'")).await, 200);
    })
    .await
}

#[tokio::test]
async fn ac_006_115_thirty_per_hour_then_429() {
    with_h(|h| async move {
        let (_, agent, number) = h.setup().await;
        let other = h.file_one(&h.session("req-2", "R2", &["user"]).await).await;
        // Older than an hour doesn't count.
        h.insert_changes(&other, "agent-1", 5, 61).await;
        h.insert_changes(&other, "agent-1", 29, 30).await;
        assert_eq!(h.change(&agent, &number, "new", "in_progress").await.0, StatusCode::OK, "the 30th");
        let (status, headers, body) = h.change(&agent, &number, "in_progress", "triaged").await;
        assert_eq!((status, body["error"].as_str()), (StatusCode::TOO_MANY_REQUESTS, Some(HOURLY_LIMIT)));
        assert_private(&headers);
    })
    .await
}

#[tokio::test]
async fn ac_006_115_parallel_requests_cant_pass_the_hourly_limit() {
    with_h(|h| async move {
        let agent = h.session("agent-1", "Andy", &["employee"]).await;
        let req = h.session("req-1", "Rita", &["user"]).await;
        let mut tickets = Vec::new();
        for _ in 0..5 {
            tickets.push(h.file_one(&req).await);
        }
        h.insert_changes(&tickets[0], "agent-1", 29, 10).await;
        let tasks: Vec<_> = tickets.iter().map(|n| spawn_change(&h, &agent, n, "new", "in_progress")).collect();
        let mut ok = 0;
        for t in tasks {
            let (status, _) = t.await.unwrap();
            assert!(matches!(status, StatusCode::OK | StatusCode::TOO_MANY_REQUESTS), "{status}");
            ok += i32::from(status == StatusCode::OK);
        }
        assert_eq!(ok, 1);
        assert_eq!(h.n_of("SELECT count(*) FROM ticket_state_change WHERE actor_subject = 'agent-1'").await, 30);
    })
    .await
}

#[tokio::test]
async fn ac_006_115_agent_turned_off_meanwhile_is_403() {
    with_h(|h| async move {
        let (_, _, number) = h.setup().await;
        // An Agent through the chosen account type, not the token.
        let agent = h.session("chosen-1", "Chloe", &[]).await;
        h.run_sql("INSERT INTO account_type (subject, account_type) VALUES ('chosen-1', 'employee')").await;
        let mut tx = h.pool.begin().await.unwrap();
        crate::account::lock(&mut tx, "chosen-1").await.unwrap();
        let task = spawn_change(&h, &agent, &number, "new", "in_progress");
        tokio::time::sleep(Duration::from_millis(300)).await;
        sqlx::query("INSERT INTO agent_revocation (subject, reason, revoked_by_subject, revoked_by_name) VALUES ('chosen-1', 'r', 'admin-1', 'Ann')")
            .execute(&mut *tx)
            .await
            .unwrap();
        tx.commit().await.unwrap();
        let (status, body) = task.await.unwrap();
        assert_eq!((status, body["error"].as_str()), (StatusCode::FORBIDDEN, Some(FORBIDDEN)));
        assert_eq!(h.n_of("SELECT count(*) FROM ticket_state_change").await, 0);
    })
    .await
}

#[tokio::test]
async fn ac_006_115_erased_meanwhile_writes_nothing() {
    with_h(|h| async move {
        let (_, agent, number) = h.setup().await;
        let mut tx = h.pool.begin().await.unwrap();
        crate::account::lock(&mut tx, "agent-1").await.unwrap();
        let task = spawn_change(&h, &agent, &number, "new", "in_progress");
        tokio::time::sleep(Duration::from_millis(300)).await;
        crate::account::erase::erase(&mut tx, "agent-1").await.unwrap();
        tx.commit().await.unwrap();
        assert_eq!(task.await.unwrap().0, StatusCode::UNAUTHORIZED);
        assert_eq!(h.n_of("SELECT count(*) FROM ticket_state_change").await, 0);
        assert_eq!(h.n_of("SELECT count(*) FROM ticket WHERE state <> 'new'").await, 0);
    })
    .await
}

#[tokio::test]
async fn ac_006_115_ticket_gone_under_the_lock_is_404() {
    with_h(|h| async move {
        let (_, agent, number) = h.setup().await;
        let mut tx = h.pool.begin().await.unwrap();
        sqlx::query("SELECT 1 FROM ticket WHERE number = $1 FOR UPDATE").bind(&number).execute(&mut *tx).await.unwrap();
        let task = spawn_change(&h, &agent, &number, "new", "in_progress");
        tokio::time::sleep(Duration::from_millis(300)).await;
        sqlx::query("DELETE FROM ticket WHERE number = $1").bind(&number).execute(&mut *tx).await.unwrap();
        tx.commit().await.unwrap();
        assert_eq!(task.await.unwrap().0, StatusCode::NOT_FOUND);
        assert_eq!(h.n_of("SELECT count(*) FROM ticket_state_change").await, 0);
    })
    .await
}

#[tokio::test]
async fn ac_006_115_success_writes_state_and_change() {
    with_h(|h| async move {
        let (_, agent, number) = h.setup().await;
        let (status, _, body) = h.change(&agent, &number, "new", "in_progress").await;
        assert_eq!(status, StatusCode::OK, "{body}");
        assert_eq!(body["state"], "in_progress");
        let c = &body["stateChange"];
        assert_eq!((c["from"].as_str(), c["to"].as_str(), c["actorRole"].as_str()), (Some("new"), Some("in_progress"), Some("agent")));
        assert_eq!(c["actorName"], "Andy Agent");
        assert!(c["id"].as_i64().is_some() && c["at"].as_str().unwrap().ends_with('Z'));
        assert_eq!(c.as_object().unwrap().len(), 6);
        assert_eq!(h.n_of(&format!("SELECT count(*) FROM ticket WHERE number = '{number}' AND state = 'in_progress'")).await, 1);
        let (_, _, detail) = h.get(Some(&agent), &number).await;
        assert_eq!(detail["state"], "in_progress");
        assert_eq!(detail["stateChanges"].as_array().unwrap().len(), 1);
    })
    .await
}

#[tokio::test]
async fn ac_006_115_every_response_is_no_store() {
    with_h(|h| async move {
        let (req, agent, number) = h.setup().await;
        let responses = [
            h.send(state_req(None, None, &number, vec![])).await.1,
            h.send(state_req(Some(ORIGIN), None, &number, vec![])).await.1,
            h.change(&agent, "INC9999999", "new", "triaged").await.1,
            h.change(&agent, &number, "bogus", "triaged").await.1,
            h.change(&req, &number, "new", "triaged").await.1,
            h.change(&agent, &number, "new", "triaged").await.1,
            h.get(Some(&agent), &number).await.1,
        ];
        for headers in &responses {
            assert_private(headers);
        }
    })
    .await
}

// ---- AC-006-116 ----

#[tokio::test]
async fn ac_006_116_change_records_actor_and_time() {
    with_h(|h| async move {
        let (_, agent, number) = h.setup().await;
        assert_eq!(h.change(&agent, &number, "new", "resolved").await.0, StatusCode::OK);
        let row: (String, String, String, String, String, bool) = sqlx::query_as(
            "SELECT from_state, to_state, actor_subject, actor_name, actor_role, \
                    created_at BETWEEN now() - interval '1 minute' AND now() + interval '1 minute' FROM ticket_state_change",
        )
        .fetch_one(&h.pool)
        .await
        .unwrap();
        assert_eq!(row, ("new".into(), "resolved".into(), "agent-1".into(), "Andy Agent".into(), "agent".into(), true));
    })
    .await
}

#[tokio::test]
async fn ac_006_116_change_times_follow_commit_order() {
    with_h(|h| async move {
        let (_, agent, number) = h.setup().await;
        h.run_sql(&format!("UPDATE ticket SET state = 'in_progress' WHERE number = '{number}'")).await;
        // The request starts first and waits for the row; a later-starting change wins the lock and commits.
        let mut tx = h.pool.begin().await.unwrap();
        sqlx::query("SELECT 1 FROM ticket WHERE number = $1 FOR UPDATE").bind(&number).execute(&mut *tx).await.unwrap();
        let task = spawn_change(&h, &agent, &number, "triaged", "in_progress");
        tokio::time::sleep(Duration::from_millis(300)).await;
        sqlx::query("UPDATE ticket SET state = 'triaged' WHERE number = $1").bind(&number).execute(&mut *tx).await.unwrap();
        // Dated a minute ahead, so the request's own clock would be earlier.
        sqlx::query(
            "INSERT INTO ticket_state_change (ticket_number, from_state, to_state, actor_subject, actor_name, actor_role, created_at) \
             VALUES ($1, 'in_progress', 'triaged', 'agent-2', 'O', 'agent', clock_timestamp() + interval '1 minute')",
        )
        .bind(&number)
        .execute(&mut *tx)
        .await
        .unwrap();
        tx.commit().await.unwrap();
        let (status, body) = task.await.unwrap();
        assert_eq!(status, StatusCode::OK, "{body}");
        let rows: Vec<(i64, bool)> = sqlx::query_as(
            "SELECT id, created_at >= lag(created_at, 1, '-infinity') OVER (ORDER BY id) FROM ticket_state_change ORDER BY id",
        )
        .fetch_all(&h.pool)
        .await
        .unwrap();
        assert_eq!(rows.len(), 2);
        assert!(rows.iter().all(|(_, rising)| *rising), "times rise with id");
    })
    .await
}

#[tokio::test]
async fn ac_006_116_constraints_reject_unknown_states() {
    with_h(|h| async move {
        let (_, _, number) = h.setup().await;
        let bad = [
            format!("UPDATE ticket SET state = 'bogus' WHERE number = '{number}'"),
            format!("INSERT INTO ticket_state_change (ticket_number, from_state, to_state, actor_subject, actor_name, actor_role, created_at) VALUES ('{number}', 'new', 'bogus', 'a', 'A', 'agent', now())"),
            format!("INSERT INTO ticket_state_change (ticket_number, from_state, to_state, actor_subject, actor_name, actor_role, created_at) VALUES ('{number}', 'bogus', 'new', 'a', 'A', 'agent', now())"),
            format!("INSERT INTO ticket_state_change (ticket_number, from_state, to_state, actor_subject, actor_name, actor_role, created_at) VALUES ('{number}', 'new', 'triaged', 'a', 'A', 'moderator', now())"),
            format!("INSERT INTO ticket_state_change (ticket_number, from_state, to_state, actor_subject, actor_name, actor_role) VALUES ('{number}', 'new', 'triaged', 'a', 'A', 'agent')"),
        ];
        for sql in bad {
            assert!(sqlx::query(&sql).execute(&h.pool).await.is_err(), "{sql}");
        }
    })
    .await
}

#[tokio::test]
async fn ac_006_116_migration_replays() {
    with_h(|h| async move {
        sqlx::raw_sql(MIGRATION).execute(&h.pool).await.unwrap();
        sqlx::raw_sql(MIGRATION).execute(&h.pool).await.unwrap();
        assert_eq!(h.n_of("SELECT count(*) FROM pg_constraint WHERE conname = 'ticket_state_check' AND conrelid = 'ticket'::regclass").await, 1);
    })
    .await
}

#[tokio::test]
async fn ac_006_116_changes_go_with_their_ticket() {
    with_h(|h| async move {
        let (_, agent, number) = h.setup().await;
        assert_eq!(h.change(&agent, &number, "new", "in_progress").await.0, StatusCode::OK);
        h.run_sql(&format!("DELETE FROM ticket WHERE number = '{number}'")).await;
        assert_eq!(h.n_of("SELECT count(*) FROM ticket_state_change").await, 0);
    })
    .await
}

// ---- AC-006-117 ----

#[tokio::test]
async fn ac_006_117_detail_after_a_change() {
    with_h(|h| async move {
        let (_, agent, number) = h.setup().await;
        // Three hours in: the script has reached Awaiting Human Feelings but not the at-risk step (P2 is 8 hours).
        h.run_sql(&format!("UPDATE ticket SET created_at = now() - interval '3 hours' WHERE number = '{number}'")).await;
        let (_, _, before) = h.get(Some(&agent), &number).await;
        assert_eq!(before["state"], "waiting_on_human");
        let (status, _, _) = h.change(&agent, &number, "waiting_on_human", "resolved").await;
        assert_eq!(status, StatusCode::OK);
        let (_, _, after) = h.get(Some(&agent), &number).await;
        assert_eq!(after["state"], "resolved");
        assert_eq!(after["events"], before["events"], "the script stopped at the cutoff");
        assert_eq!(after["sla"]["stopped"], true);
        assert_eq!(after["sla"]["pausedNote"], Value::Null);
        let elapsed = after["sla"]["elapsedSeconds"].as_i64().unwrap();
        assert!((elapsed - before["sla"]["elapsedSeconds"].as_i64().unwrap()).abs() <= 2);
        // Pretend the change was an hour ago: the clock stayed frozen since, and the script still shows nothing new.
        h.run_sql("UPDATE ticket_state_change SET created_at = created_at - interval '1 hour'").await;
        h.run_sql(&format!("UPDATE ticket SET created_at = created_at - interval '1 hour' WHERE number = '{number}'")).await;
        let (_, _, later) = h.get(Some(&agent), &number).await;
        assert!((later["sla"]["elapsedSeconds"].as_i64().unwrap() - elapsed).abs() <= 2, "{later}");
        assert_eq!(later["events"].as_array().unwrap().len(), before["events"].as_array().unwrap().len());
        assert_eq!(before["sla"]["stopped"], false);
    })
    .await
}

// ---- AC-006-122 (CHG-052) ----

#[tokio::test]
async fn ac_006_122_agent_sets_rejected_and_the_row_records_it() {
    with_h(|h| async move {
        let (_, agent, number) = h.setup().await;
        let (status, _, body) = h.change(&agent, &number, "new", "rejected").await;
        assert_eq!(status, StatusCode::OK, "{body}");
        assert_eq!(body["state"], "rejected");
        assert_eq!(body["stateChange"]["to"], "rejected");
        assert_eq!(body["stateChange"]["actorRole"], "agent");
        let row: (String, String, String, String, String) = sqlx::query_as(
            "SELECT from_state, to_state, actor_subject, actor_name, actor_role FROM ticket_state_change",
        )
        .fetch_one(&h.pool)
        .await
        .unwrap();
        assert_eq!(row, ("new".into(), "rejected".into(), "agent-1".into(), "Andy Agent".into(), "agent".into()));
        let (_, _, detail) = h.get(Some(&agent), &number).await;
        assert_eq!(detail["state"], "rejected");
        assert_eq!(detail["sla"]["stopped"], true);
        assert_eq!(detail["sla"]["pausedNote"], Value::Null);
    })
    .await
}

#[tokio::test]
async fn ac_006_122_requester_cant_set_rejected() {
    with_h(|h| async move {
        let (req, _, number) = h.setup().await;
        let (status, _, body) = h.change(&req, &number, "new", "rejected").await;
        assert_eq!((status, body["error"].as_str()), (StatusCode::CONFLICT, Some(NOT_ALLOWED)));
        assert!(!targets(&h.get(Some(&req), &number).await.2).contains(&"rejected"));
        assert_eq!(h.n_of("SELECT count(*) FROM ticket_state_change").await, 0);
    })
    .await
}

#[tokio::test]
async fn ac_006_122_agent_on_own_ticket_cant_set_rejected() {
    with_h(|h| async move {
        let agent = h.session("agent-1", "Andy Agent", &["employee"]).await;
        let number = h.file_one(&agent).await;
        let (status, _, body) = h.change(&agent, &number, "new", "rejected").await;
        assert_eq!((status, body["error"].as_str()), (StatusCode::CONFLICT, Some(NOT_ALLOWED)));
        assert_eq!(h.n_of("SELECT count(*) FROM ticket WHERE state = 'rejected'").await, 0);
    })
    .await
}

#[tokio::test]
async fn ac_006_122_rejected_from_closed_is_409() {
    with_h(|h| async move {
        let (_, agent, number) = h.setup().await;
        assert_eq!(h.change(&agent, &number, "new", "resolved").await.0, StatusCode::OK);
        let (status, _, body) = h.change(&agent, &number, "resolved", "rejected").await;
        assert_eq!((status, body["error"].as_str()), (StatusCode::CONFLICT, Some(NOT_ALLOWED)));
        assert_eq!(h.change(&agent, &number, "resolved", "reopened").await.0, StatusCode::OK);
        assert_eq!(h.change(&agent, &number, "reopened", "rejected").await.0, StatusCode::OK);
        for to in ["rejected", "resolved", "in_progress"] {
            let (status, _, body) = h.change(&agent, &number, "rejected", to).await;
            assert_eq!((status, body["error"].as_str()), (StatusCode::CONFLICT, Some(NOT_ALLOWED)), "{to}");
        }
    })
    .await
}

#[tokio::test]
async fn ac_006_122_requester_reopens_a_rejected_ticket() {
    with_h(|h| async move {
        let (req, agent, number) = h.setup().await;
        assert_eq!(h.change(&agent, &number, "new", "rejected").await.0, StatusCode::OK);
        let (status, _, body) = h.change(&req, &number, "rejected", "reopened").await;
        assert_eq!(status, StatusCode::OK, "{body}");
        assert_eq!((body["state"].as_str(), body["stateChange"]["actorRole"].as_str()), (Some("reopened"), Some("requester")));
        assert_eq!(h.get(Some(&req), &number).await.2["sla"]["stopped"], false);
    })
    .await
}

#[tokio::test]
async fn ac_006_122_get_offers_reopen_on_a_rejected_ticket() {
    with_h(|h| async move {
        let (req, agent, number) = h.setup().await;
        let moderator = h.session("mod-1", "Mo", &["moderator"]).await;
        assert_eq!(h.change(&agent, &number, "new", "rejected").await.0, StatusCode::OK);
        let (_, _, body) = h.get(Some(&agent), &number).await;
        assert_eq!((body["stateActor"].as_str(), targets(&body)), (Some("agent"), vec!["reopened"]));
        let (_, _, body) = h.get(Some(&req), &number).await;
        assert_eq!((body["stateActor"].as_str(), targets(&body)), (Some("requester"), vec!["reopened"]));
        let (_, _, body) = h.get(Some(&moderator), &number).await;
        assert_eq!((body["stateActor"].clone(), targets(&body)), (Value::Null, vec![]));
    })
    .await
}

#[tokio::test]
async fn ac_006_122_rejected_is_on_the_resolved_tab() {
    with_h(|h| async move {
        let (req, agent, number) = h.setup().await;
        assert_eq!(h.change(&agent, &number, "new", "rejected").await.0, StatusCode::OK);
        let (_, _, body) = h.list(Some(&req), "?tab=resolved").await;
        let rows = body["tickets"].as_array().unwrap();
        assert!(rows.iter().any(|t| t["number"] == number.as_str() && t["state"] == "rejected"), "{body}");
        let (_, _, open) = h.list(Some(&req), "?tab=open").await;
        assert!(!open["tickets"].as_array().unwrap().iter().any(|t| t["number"] == number.as_str()), "{open}");
    })
    .await
}
