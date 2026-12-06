//! CHG-056: self-assignment (AC-006-132 to AC-006-136).

use std::time::Duration;

use super::*;
use crate::tickets::assign::{DEMO, FORBIDDEN, HOURLY_LIMIT, NOT_ALLOWED, STALE, TICKET_LIMIT, UNPUBLISHED};

const MIGRATION: &str = include_str!("../../../migrations/20261224000001_ticket_assignment.sql");

fn assign_req(origin: Option<&str>, cookie: Option<&str>, number: &str, body: Vec<u8>) -> Request<Body> {
    let mut req =
        Request::post(format!("/api/tickets/{number}/assignee")).header(header::CONTENT_TYPE, "application/json");
    if let Some(o) = origin {
        req = req.header(header::ORIGIN, o);
    }
    if let Some(c) = cookie {
        req = req.header(header::COOKIE, c);
    }
    req.body(Body::from(body)).unwrap()
}

fn assign_body(action: &str, from: Option<i64>) -> Vec<u8> {
    serde_json::to_vec(&json!({ "action": action, "from": from })).unwrap()
}

fn spawn_assign(h: &H, cookie: &str, number: &str, action: &str, from: Option<i64>) -> tokio::task::JoinHandle<(StatusCode, Value)> {
    let app = h.app.clone();
    let req = assign_req(Some(ORIGIN), Some(cookie), number, assign_body(action, from));
    tokio::spawn(async move {
        let res = app.oneshot(req).await.unwrap();
        let status = res.status();
        let bytes = res.into_body().collect().await.unwrap().to_bytes();
        (status, serde_json::from_slice(&bytes).unwrap_or(Value::Null))
    })
}

impl H {
    async fn assign(&self, cookie: &str, number: &str, action: &str, from: Option<i64>) -> (StatusCode, HeaderMap, Value) {
        self.send(assign_req(Some(ORIGIN), Some(cookie), number, assign_body(action, from))).await
    }

    async fn sql_a(&self, sql: &str) {
        sqlx::query(sql).execute(&self.pool).await.unwrap();
    }

    async fn n_a(&self, sql: &str) -> i64 {
        sqlx::query_scalar(sql).fetch_one(&self.pool).await.unwrap()
    }

    /// A requester (`user`) with a published ticket, and an Agent. Returns (requester, agent, number).
    async fn setup_a(&self) -> (String, String, String) {
        let req = self.session("req-1", "Rita Requester", &["user"]).await;
        let agent = self.session("agent-1", "Andy Agent", &["employee"]).await;
        let number = self.file_one(&req).await;
        (req, agent, number)
    }

    /// The `assignmentId` a reader sees now.
    async fn latest_a(&self, cookie: &str, number: &str) -> Option<i64> {
        self.get(Some(cookie), number).await.2["assignmentId"].as_i64()
    }

    /// Inserts `n` assignment changes by `actor` on `number`, `minutes_ago` back.
    async fn insert_assignments(&self, number: &str, actor: &str, n: i64, minutes_ago: i64) {
        self.sql_a(&format!(
            "INSERT INTO ticket_assignment_change (ticket_number, action, actor_subject, actor_name, created_at) \
             SELECT '{number}', 'release', '{actor}', 'X', now() - make_interval(mins => {minutes_ago}) \
             FROM generate_series(1, {n})"
        ))
        .await;
    }
}

fn numbers(body: &Value) -> Vec<String> {
    body["tickets"].as_array().unwrap().iter().map(|t| t["number"].as_str().unwrap().to_owned()).collect()
}

// ---- AC-006-132 ----

#[tokio::test]
async fn ac_006_132_take_over_from_another_agent() {
    with_h(|h| async move {
        let (_, agent, number) = h.setup_a().await;
        let other = h.session("agent-2", "Olga Other", &["employee"]).await;
        let (status, _, b) = h.assign(&agent, &number, "take", None).await;
        assert_eq!(status, StatusCode::OK, "{b}");
        let (_, _, seen) = h.get(Some(&other), &number).await;
        assert_eq!((seen["assignee"].as_str(), seen["assignTargets"].clone()), (Some("agent"), json!(["take"])));
        let from = seen["assignmentId"].as_i64();
        let (status, _, b) = h.assign(&other, &number, "take", from).await;
        assert_eq!((status, b["assignee"].as_str()), (StatusCode::OK, Some("you")), "{b}");
        assert_eq!(h.n_a("SELECT count(*) FROM ticket WHERE assignee_subject = 'agent-2' AND assignee_name = 'Olga Other'").await, 1);
        let (_, _, first) = h.get(Some(&agent), &number).await;
        assert_eq!((first["assignee"].as_str(), first["assignTargets"].clone()), (Some("agent"), json!(["take"])));
    })
    .await
}

// ---- AC-006-133 ----

#[tokio::test]
async fn ac_006_133_fields_for_each_reader() {
    with_h(|h| async move {
        let (req, agent, number) = h.setup_a().await;
        let (_, _, b) = h.get(Some(&agent), &number).await;
        assert_eq!(b["assignee"], Value::Null);
        assert_eq!(b["assigneeName"], Value::Null);
        assert_eq!(b["assignmentId"], Value::Null);
        assert_eq!(b["assignTargets"], json!(["take"]));
        assert_eq!(b["assignmentChanges"], json!([]));
        let (_, _, taken) = h.assign(&agent, &number, "take", None).await;
        let id = taken["assignmentChange"]["id"].as_i64().unwrap();
        let (status, headers, b) = h.get(Some(&agent), &number).await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(headers[header::CACHE_CONTROL], "no-store");
        assert_eq!(headers[header::VARY], "Cookie");
        assert_eq!((b["assignee"].as_str(), b["assigneeName"].as_str()), (Some("you"), Some("Andy Agent")));
        assert_eq!((b["assignmentId"].as_i64(), b["assignTargets"].clone()), (Some(id), json!(["release"])));
        let change = &b["assignmentChanges"][0];
        assert_eq!((change["id"].as_i64(), change["action"].as_str(), change["actorName"].as_str()), (Some(id), Some("take"), Some("Andy Agent")));
        assert!(change["at"].as_str().unwrap().ends_with('Z'));
        assert_eq!(change.as_object().unwrap().len(), 4);
        let (_, _, r) = h.get(Some(&req), &number).await;
        assert_eq!((r["assignee"].as_str(), r["assignTargets"].clone()), (Some("agent"), json!([])));
    })
    .await
}

#[tokio::test]
async fn ac_006_133_agents_requesters_and_public_get_no_name() {
    with_h(|h| async move {
        let (req, agent, number) = h.setup_a().await;
        h.sql_a(&format!("UPDATE ticket SET is_public = true WHERE number = '{number}'")).await;
        let other = h.session("agent-2", "Olga", &["employee"]).await;
        h.assign(&agent, &number, "take", None).await;
        for cookie in [None, Some(req.as_str()), Some(other.as_str())] {
            let (_, _, b) = h.get(cookie, &number).await;
            assert_eq!(b["assignee"], "agent");
            assert_eq!(b["assigneeName"], Value::Null);
            assert_eq!(b["assignmentChanges"][0]["actorName"], Value::Null);
            assert!(!b.to_string().contains("Andy"), "{b}");
        }
    })
    .await
}

#[tokio::test]
async fn ac_006_133_moderators_and_admins_see_names() {
    with_h(|h| async move {
        let (_, agent, number) = h.setup_a().await;
        h.assign(&agent, &number, "take", None).await;
        for (subject, role) in [("mod-1", "moderator"), ("admin-1", "admin")] {
            let cookie = h.session(subject, "Staff", &[role]).await;
            let (_, _, b) = h.get(Some(&cookie), &number).await;
            assert_eq!((b["assignee"].as_str(), b["assigneeName"].as_str()), (Some("agent"), Some("Andy Agent")), "{role}");
            assert_eq!(b["assignmentChanges"][0]["actorName"], "Andy Agent");
            assert_eq!(b["assignTargets"], json!([]), "{role} without employee takes nothing");
        }
    })
    .await
}

#[tokio::test]
async fn ac_006_133_no_subject_in_any_response() {
    with_h(|h| async move {
        let (req, agent, number) = h.setup_a().await;
        let (_, _, taken) = h.assign(&agent, &number, "take", None).await;
        assert!(!taken.to_string().contains("agent-1"));
        let admin = h.session("admin-1", "Ann", &["admin"]).await;
        for cookie in [&req, &agent, &admin] {
            let (_, _, b) = h.get(Some(cookie), &number).await;
            assert!(!b.to_string().contains("agent-1"), "{b}");
        }
    })
    .await
}

#[tokio::test]
async fn ac_006_133_held_demo_and_generated_tickets_offer_no_targets() {
    with_h(|h| async move {
        let agent = h.session("agent-1", "Andy", &["employee"]).await;
        let req = h.session("req-1", "Rita", &["user"]).await;
        for (i, author) in ["system:demo:bot", "system:gen:bot"].iter().enumerate() {
            let number = h.file_one(&req).await;
            h.sql_a(&format!("UPDATE ticket SET author_subject = '{author}' WHERE number = '{number}'")).await;
            let (_, _, b) = h.get(Some(&agent), &number).await;
            assert_eq!(b["assignTargets"], json!([]), "{i}");
        }
        let held = h.file_one(&req).await;
        h.sql_a(&format!("UPDATE ticket SET moderation_status = 'held', assignee_subject = 'agent-1', assignee_name = 'Andy' WHERE number = '{held}'")).await;
        let admin = h.session("admin-1", "Ann", &["admin", "employee"]).await;
        let (_, _, b) = h.get(Some(&admin), &held).await;
        assert_eq!(b["assignTargets"], json!([]));
    })
    .await
}

// ---- AC-006-134 ----

#[tokio::test]
async fn ac_006_134_cross_origin_is_403_before_anything_else() {
    with_h(|h| async move {
        for origin in [None, Some("https://evil.example")] {
            let (status, _, body) = h.send(assign_req(origin, None, "bad", b"[".to_vec())).await;
            assert_eq!(status, StatusCode::FORBIDDEN, "{origin:?}");
            assert_error(&body);
        }
    })
    .await
}

#[tokio::test]
async fn ac_006_134_signed_out_is_401() {
    with_h(|h| async move {
        for cookie in [None, Some("hhd_session=nope")] {
            let (status, headers, _) = h.send(assign_req(Some(ORIGIN), cookie, "bad", b"[".to_vec())).await;
            assert_eq!(status, StatusCode::UNAUTHORIZED);
            assert_eq!(headers[header::CACHE_CONTROL], "no-store");
        }
    })
    .await
}

#[tokio::test]
async fn ac_006_134_unreadable_ticket_is_404_like_get() {
    with_h(|h| async move {
        let agent = h.session("agent-1", "Andy", &["employee"]).await;
        let req = h.session("req-1", "Rita", &["user"]).await;
        let (_, _, created) = h.post(&req, &valid()).await;
        let pending = created["number"].as_str().unwrap().to_owned();
        let (_, _, get_body) = h.get(Some(&agent), &pending).await;
        for number in ["bad", "INC9999999", pending.as_str()] {
            let (status, _, body) = h.send(assign_req(Some(ORIGIN), Some(&agent), number, b"[".to_vec())).await;
            assert_eq!((status, &body), (StatusCode::NOT_FOUND, &get_body), "{number}");
        }
    })
    .await
}

#[tokio::test]
async fn ac_006_134_user_requester_moderator_and_admin_are_403() {
    with_h(|h| async move {
        let (req, _, number) = h.setup_a().await;
        h.sql_a(&format!("UPDATE ticket SET is_public = true WHERE number = '{number}'")).await;
        let (status, _, body) = h.assign(&req, &number, "take", None).await;
        assert_eq!((status, body["error"].as_str()), (StatusCode::FORBIDDEN, Some(FORBIDDEN)), "requester");
        for (subject, roles) in [("u-2", &["user"][..]), ("mod-1", &["moderator"][..]), ("admin-1", &["admin"][..])] {
            let cookie = h.session(subject, "X", roles).await;
            let (status, _, body) = h.send(assign_req(Some(ORIGIN), Some(&cookie), &number, b"[".to_vec())).await;
            assert_eq!((status, body["error"].as_str()), (StatusCode::FORBIDDEN, Some(FORBIDDEN)), "{roles:?}");
        }
        assert_eq!(h.n_a("SELECT count(*) FROM ticket_assignment_change").await, 0);
    })
    .await
}

#[tokio::test]
async fn ac_006_134_body_over_1_kib_is_413() {
    with_h(|h| async move {
        let (_, agent, number) = h.setup_a().await;
        let big = format!("{{\"action\":\"take\",\"from\":null,\"x\":\"{}\"}}", "a".repeat(1100));
        let (status, _, _) = h.send(assign_req(Some(ORIGIN), Some(&agent), &number, big.into_bytes())).await;
        assert_eq!(status, StatusCode::PAYLOAD_TOO_LARGE);
    })
    .await
}

#[tokio::test]
async fn ac_006_134_extra_fields_are_400() {
    with_h(|h| async move {
        let (_, agent, number) = h.setup_a().await;
        for body in [
            &br#"{"action":"take","from":null,"subject":"agent-2"}"#[..],
            br#"{"action":"take"}"#,
            br#"["take"]"#,
            b"not json",
        ] {
            let (status, _, b) = h.send(assign_req(Some(ORIGIN), Some(&agent), &number, body.to_vec())).await;
            assert_eq!(status, StatusCode::BAD_REQUEST, "{b}");
            assert!(b.get("field").is_none(), "{b}");
        }
        assert_eq!(h.n_a("SELECT count(*) FROM ticket_assignment_change").await, 0);
    })
    .await
}

#[tokio::test]
async fn ac_006_134_bad_action_or_from_is_400() {
    with_h(|h| async move {
        let (_, agent, number) = h.setup_a().await;
        for (body, field) in [
            (json!({ "action": "assign", "from": null }), "action"),
            (json!({ "action": null, "from": null }), "action"),
            (json!({ "action": "take", "from": 0 }), "from"),
            (json!({ "action": "take", "from": "1" }), "from"),
        ] {
            let (status, _, b) = h.send(assign_req(Some(ORIGIN), Some(&agent), &number, body.to_string().into_bytes())).await;
            assert_eq!((status, b["field"].as_str()), (StatusCode::BAD_REQUEST, Some(field)), "{body}");
        }
    })
    .await
}

#[tokio::test]
async fn ac_006_134_demo_and_generated_tickets_are_409() {
    with_h(|h| async move {
        let (req, agent, _) = h.setup_a().await;
        for author in ["system:demo:bot", "system:gen:bot"] {
            let number = h.file_one(&req).await;
            h.sql_a(&format!("UPDATE ticket SET author_subject = '{author}' WHERE number = '{number}'")).await;
            let (status, _, b) = h.assign(&agent, &number, "take", None).await;
            assert_eq!((status, b["error"].as_str()), (StatusCode::CONFLICT, Some(DEMO)), "{author}");
        }
        assert_eq!(h.n_a("SELECT count(*) FROM ticket_assignment_change").await, 0);
    })
    .await
}

#[tokio::test]
async fn ac_006_134_unpublished_is_409() {
    with_h(|h| async move {
        let (_, agent, number) = h.setup_a().await;
        let admin = h.session("admin-1", "Ann", &["admin", "employee"]).await;
        h.sql_a(&format!("UPDATE ticket SET moderation_status = 'held' WHERE number = '{number}'")).await;
        let (status, _, b) = h.assign(&admin, &number, "take", None).await;
        assert_eq!((status, b["error"].as_str()), (StatusCode::CONFLICT, Some(UNPUBLISHED)));
        let _ = agent;
    })
    .await
}

#[tokio::test]
async fn ac_006_134_stale_from_is_409() {
    with_h(|h| async move {
        let (_, agent, number) = h.setup_a().await;
        let (_, _, b) = h.assign(&agent, &number, "take", None).await;
        let id = b["assignmentChange"]["id"].as_i64().unwrap();
        let (status, _, b) = h.assign(&agent, &number, "release", None).await;
        assert_eq!((status, b["error"].as_str()), (StatusCode::CONFLICT, Some(STALE)));
        let (status, _, b) = h.assign(&agent, &number, "release", Some(id + 1000)).await;
        assert_eq!((status, b["error"].as_str()), (StatusCode::CONFLICT, Some(STALE)));
        assert_eq!(h.n_a("SELECT count(*) FROM ticket_assignment_change").await, 1);
    })
    .await
}

#[tokio::test]
async fn ac_006_134_agent_cant_release_anothers() {
    with_h(|h| async move {
        let (_, agent, number) = h.setup_a().await;
        let other = h.session("agent-2", "Olga", &["employee"]).await;
        h.assign(&agent, &number, "take", None).await;
        let from = h.latest_a(&other, &number).await;
        let (status, _, b) = h.assign(&other, &number, "release", from).await;
        assert_eq!((status, b["error"].as_str()), (StatusCode::CONFLICT, Some(NOT_ALLOWED)));
        let (status, _, b) = h.assign(&agent, &number, "take", from).await;
        assert_eq!((status, b["error"].as_str()), (StatusCode::CONFLICT, Some(NOT_ALLOWED)), "the holder can't take again");
        assert_eq!(h.n_a("SELECT count(*) FROM ticket WHERE assignee_subject = 'agent-1'").await, 1);
    })
    .await
}

#[tokio::test]
async fn ac_006_134_concurrent_takes_one_wins() {
    with_h(|h| async move {
        let (_, agent, number) = h.setup_a().await;
        let other = h.session("agent-2", "Olga", &["employee"]).await;
        let a = spawn_assign(&h, &agent, &number, "take", None);
        let b = spawn_assign(&h, &other, &number, "take", None);
        let mut statuses = vec![a.await.unwrap().0, b.await.unwrap().0];
        statuses.sort();
        assert_eq!(statuses, [StatusCode::OK, StatusCode::CONFLICT]);
        assert_eq!(h.n_a("SELECT count(*) FROM ticket_assignment_change").await, 1);
    })
    .await
}

#[tokio::test]
async fn ac_006_134_hundred_per_ticket_then_409() {
    with_h(|h| async move {
        let (_, agent, number) = h.setup_a().await;
        h.insert_assignments(&number, "someone", 100, 120).await;
        let from = h.latest_a(&agent, &number).await;
        let (status, _, b) = h.assign(&agent, &number, "take", from).await;
        assert_eq!((status, b["error"].as_str()), (StatusCode::CONFLICT, Some(TICKET_LIMIT)));
    })
    .await
}

#[tokio::test]
async fn ac_006_134_release_allowed_at_100_changes() {
    with_h(|h| async move {
        let (_, agent, number) = h.setup_a().await;
        h.insert_assignments(&number, "someone", 99, 120).await;
        let from = h.latest_a(&agent, &number).await;
        let (status, _, b) = h.assign(&agent, &number, "take", from).await;
        assert_eq!(status, StatusCode::OK, "{b}");
        let from = b["assignmentChange"]["id"].as_i64();
        let (status, _, b) = h.assign(&agent, &number, "release", from).await;
        assert_eq!((status, b["assignee"].clone()), (StatusCode::OK, Value::Null), "{b}");
        assert_eq!(h.n_a("SELECT count(*) FROM ticket_assignment_change").await, 101);
    })
    .await
}

#[tokio::test]
async fn ac_006_134_thirty_per_hour_then_429() {
    with_h(|h| async move {
        let (_, agent, number) = h.setup_a().await;
        h.insert_assignments(&number, "agent-1", 29, 10).await;
        h.insert_assignments(&number, "agent-1", 5, 61).await;
        let from = h.latest_a(&agent, &number).await;
        let (status, _, b) = h.assign(&agent, &number, "take", from).await;
        assert_eq!(status, StatusCode::OK, "{b}");
        let from = b["assignmentChange"]["id"].as_i64();
        let (status, _, b) = h.assign(&agent, &number, "release", from).await;
        assert_eq!((status, b["error"].as_str()), (StatusCode::TOO_MANY_REQUESTS, Some(HOURLY_LIMIT)));
    })
    .await
}

#[tokio::test]
async fn ac_006_134_parallel_requests_cant_pass_the_hourly_limit() {
    with_h(|h| async move {
        let agent = h.session("agent-1", "Andy", &["employee"]).await;
        let req = h.session("req-1", "Rita", &["user"]).await;
        let mut tickets = Vec::new();
        for _ in 0..5 {
            tickets.push(h.file_one(&req).await);
        }
        let spare = h.file_one(&req).await;
        h.insert_assignments(&spare, "agent-1", 29, 10).await;
        let tasks: Vec<_> = tickets.iter().map(|n| spawn_assign(&h, &agent, n, "take", None)).collect();
        let mut ok = 0;
        for t in tasks {
            let (status, _) = t.await.unwrap();
            assert!(matches!(status, StatusCode::OK | StatusCode::TOO_MANY_REQUESTS), "{status}");
            ok += i32::from(status == StatusCode::OK);
        }
        assert_eq!(ok, 1);
        assert_eq!(h.n_a("SELECT count(*) FROM ticket_assignment_change WHERE actor_subject = 'agent-1'").await, 30);
    })
    .await
}

#[tokio::test]
async fn ac_006_134_agent_turned_off_meanwhile_is_403() {
    with_h(|h| async move {
        let (_, _, number) = h.setup_a().await;
        let agent = h.session("chosen-1", "Chloe", &[]).await;
        h.sql_a("INSERT INTO account_type (subject, account_type) VALUES ('chosen-1', 'employee')").await;
        let mut tx = h.pool.begin().await.unwrap();
        crate::account::lock(&mut tx, "chosen-1").await.unwrap();
        let task = spawn_assign(&h, &agent, &number, "take", None);
        tokio::time::sleep(Duration::from_millis(300)).await;
        sqlx::query("INSERT INTO agent_revocation (subject, reason, revoked_by_subject, revoked_by_name) VALUES ('chosen-1', 'r', 'admin-1', 'Ann')")
            .execute(&mut *tx)
            .await
            .unwrap();
        tx.commit().await.unwrap();
        let (status, body) = task.await.unwrap();
        assert_eq!((status, body["error"].as_str()), (StatusCode::FORBIDDEN, Some(FORBIDDEN)));
        assert_eq!(h.n_a("SELECT count(*) FROM ticket_assignment_change").await, 0);
    })
    .await
}

#[tokio::test]
async fn ac_006_134_turned_off_assignee_can_still_release() {
    with_h(|h| async move {
        let (_, _, number) = h.setup_a().await;
        let agent = h.session("chosen-1", "Chloe", &[]).await;
        h.sql_a("INSERT INTO account_type (subject, account_type) VALUES ('chosen-1', 'employee')").await;
        let (status, _, b) = h.assign(&agent, &number, "take", None).await;
        assert_eq!(status, StatusCode::OK, "{b}");
        let from = b["assignmentChange"]["id"].as_i64();
        h.sql_a("INSERT INTO agent_revocation (subject, reason, revoked_by_subject, revoked_by_name) VALUES ('chosen-1', 'r', 'admin-1', 'Ann')").await;
        h.sql_a("UPDATE ticket SET is_public = true").await;
        let (status, _, b) = h.assign(&agent, &number, "release", from).await;
        assert_eq!(status, StatusCode::OK, "{b}");
        assert_eq!(h.n_a("SELECT count(*) FROM ticket WHERE assignee_subject IS NOT NULL").await, 0);
    })
    .await
}

#[tokio::test]
async fn ac_006_134_erased_meanwhile_writes_nothing() {
    with_h(|h| async move {
        let (_, agent, number) = h.setup_a().await;
        let mut tx = h.pool.begin().await.unwrap();
        crate::account::lock(&mut tx, "agent-1").await.unwrap();
        let task = spawn_assign(&h, &agent, &number, "take", None);
        tokio::time::sleep(Duration::from_millis(300)).await;
        crate::account::erase::erase(&mut tx, "agent-1").await.unwrap();
        tx.commit().await.unwrap();
        assert_eq!(task.await.unwrap().0, StatusCode::UNAUTHORIZED);
        assert_eq!(h.n_a("SELECT count(*) FROM ticket_assignment_change").await, 0);
        assert_eq!(h.n_a("SELECT count(*) FROM ticket WHERE assignee_subject IS NOT NULL").await, 0);
    })
    .await
}

#[tokio::test]
async fn ac_006_134_take_and_release_return_200() {
    with_h(|h| async move {
        let (_, agent, number) = h.setup_a().await;
        let (status, headers, b) = h.assign(&agent, &number, "take", None).await;
        assert_eq!((status, b["assignee"].as_str()), (StatusCode::OK, Some("you")), "{b}");
        assert_eq!(headers[header::CACHE_CONTROL], "no-store");
        assert_eq!(headers[header::VARY], "Cookie");
        assert_eq!(b["assignmentChange"]["action"], "take");
        assert_eq!(b["assignmentChange"]["actorName"], "Andy Agent");
        let from = b["assignmentChange"]["id"].as_i64();
        let (status, _, b) = h.assign(&agent, &number, "release", from).await;
        assert_eq!((status, b["assignee"].clone()), (StatusCode::OK, Value::Null), "{b}");
        assert_eq!(b["assignmentChange"]["action"], "release");
        assert_eq!(h.n_a("SELECT count(*) FROM ticket WHERE assignee_subject IS NULL AND assignee_name IS NULL").await, 1);
    })
    .await
}

// ---- AC-006-135 ----

#[tokio::test]
async fn ac_006_135_change_records_actor_and_time() {
    with_h(|h| async move {
        let (_, agent, number) = h.setup_a().await;
        h.assign(&agent, &number, "take", None).await;
        let n = h
            .n_a(&format!(
                "SELECT count(*) FROM ticket_assignment_change WHERE ticket_number = '{number}' AND action = 'take' \
                 AND actor_subject = 'agent-1' AND actor_name = 'Andy Agent' AND created_at > now() - interval '1 minute'"
            ))
            .await;
        assert_eq!(n, 1);
    })
    .await
}

#[tokio::test]
async fn ac_006_135_change_times_follow_commit_order() {
    with_h(|h| async move {
        let (_, agent, number) = h.setup_a().await;
        let mut tx = h.pool.begin().await.unwrap();
        sqlx::query("SELECT 1 FROM ticket WHERE number = $1 FOR UPDATE").bind(&number).execute(&mut *tx).await.unwrap();
        // The request sends `from` = the change about to be committed, so it passes the stale check.
        let next: i64 = sqlx::query_scalar("SELECT nextval('ticket_assignment_change_id_seq')").fetch_one(&mut *tx).await.unwrap();
        let task = spawn_assign(&h, &agent, &number, "take", Some(next));
        tokio::time::sleep(Duration::from_millis(300)).await;
        sqlx::query(
            "INSERT INTO ticket_assignment_change (id, ticket_number, action, actor_subject, actor_name, created_at) \
             VALUES ($2, $1, 'release', 'agent-2', 'O', clock_timestamp() + interval '1 minute')",
        )
        .bind(&number)
        .bind(next)
        .execute(&mut *tx)
        .await
        .unwrap();
        tx.commit().await.unwrap();
        let (status, body) = task.await.unwrap();
        assert_eq!(status, StatusCode::OK, "{body}");
        let rows: Vec<bool> = sqlx::query_scalar(
            "SELECT created_at >= lag(created_at, 1, '-infinity') OVER (ORDER BY id) FROM ticket_assignment_change ORDER BY id",
        )
        .fetch_all(&h.pool)
        .await
        .unwrap();
        assert_eq!(rows, [true, true], "times rise with id");
    })
    .await
}

#[tokio::test]
async fn ac_006_135_constraints_reject_half_an_assignee_and_unknown_actions() {
    with_h(|h| async move {
        let (_, _, number) = h.setup_a().await;
        for bad in [
            format!("UPDATE ticket SET assignee_subject = 'a' WHERE number = '{number}'"),
            format!("UPDATE ticket SET assignee_name = 'A' WHERE number = '{number}'"),
            format!("INSERT INTO ticket_assignment_change (ticket_number, action, actor_subject, actor_name, created_at) VALUES ('{number}', 'give', 'a', 'A', now())"),
            format!("INSERT INTO ticket_assignment_change (ticket_number, action, actor_subject, actor_name) VALUES ('{number}', 'take', 'a', 'A')"),
        ] {
            assert!(sqlx::query(&bad).execute(&h.pool).await.is_err(), "{bad}");
        }
    })
    .await
}

#[tokio::test]
async fn ac_006_135_changes_go_with_their_ticket() {
    with_h(|h| async move {
        let (_, agent, number) = h.setup_a().await;
        h.assign(&agent, &number, "take", None).await;
        sqlx::raw_sql(MIGRATION).execute(&h.pool).await.unwrap();
        sqlx::raw_sql(MIGRATION).execute(&h.pool).await.unwrap();
        h.sql_a(&format!("DELETE FROM ticket WHERE number = '{number}'")).await;
        assert_eq!(h.n_a("SELECT count(*) FROM ticket_assignment_change").await, 0);
    })
    .await
}

// ---- AC-006-136 (against Postgres) ----

#[tokio::test]
async fn ac_006_136_sql_in_assignee_is_400_before_any_query() {
    with_h(|h| async move {
        let agent = h.session("agent-1", "Andy", &["employee"]).await;
        for q in ["?assignee=me'%20OR%201=1%20--", "?assignee=agent-2", "?assignee=", "?assignee=ME"] {
            let (status, _, b) = h.list(Some(&agent), q).await;
            assert_eq!((status, b["error"].as_str()), (StatusCode::BAD_REQUEST, Some("Set assignee to me or none, or leave it out.")), "{q}");
        }
        let (status, _, b) = h.list(Some(&agent), "?assignee=me&assignee=me").await;
        assert_eq!((status, b["error"].as_str()), (StatusCode::BAD_REQUEST, Some(crate::tickets::REPEATED)));
    })
    .await
}

#[tokio::test]
async fn ac_006_136_signed_out_me_is_401_after_mine() {
    with_h(|h| async move {
        let (status, _, mine) = h.list(None, "?mine=true").await;
        assert_eq!(status, StatusCode::UNAUTHORIZED);
        for q in ["?assignee=me", "?assignee=me&tab=bogus", "?assignee=me&assignee=none"] {
            let (status, _, b) = h.list(None, q).await;
            assert_eq!((status, &b), (StatusCode::UNAUTHORIZED, &mine), "{q}");
        }
        let (status, _, _) = h.list(None, "?assignee=none").await;
        assert_eq!(status, StatusCode::OK);
    })
    .await
}

#[tokio::test]
async fn ac_006_136_assignee_only_narrows_every_scope() {
    with_h(|h| async move {
        let (req, agent, a) = h.setup_a().await;
        let b = h.file_one(&req).await;
        let c = h.file_one(&req).await;
        h.sql_a(&format!("UPDATE ticket SET is_public = true WHERE number IN ('{a}', '{b}')")).await;
        h.assign(&agent, &a, "take", None).await;
        let other = h.session("agent-2", "Olga", &["employee"]).await;
        h.assign(&other, &b, "take", None).await;
        let admin = h.session("admin-1", "Ann", &["admin"]).await;
        for (cookie, mine) in [(None, vec![]), (Some(&req), vec![]), (Some(&agent), vec![a.clone()]), (Some(&other), vec![b.clone()]), (Some(&admin), vec![])] {
            let base = if cookie.is_some() { vec!["", "&mine=true", "&visibility=public", "&type=incident", "&q=a"] } else { vec!["", "&visibility=public"] };
            for extra in base {
                let (_, _, all) = h.list(cookie.map(String::as_str), &format!("?tab=all{extra}")).await;
                let all = numbers(&all);
                let (_, _, none) = h.list(cookie.map(String::as_str), &format!("?tab=all&assignee=none{extra}")).await;
                let want: Vec<String> = all.iter().filter(|n| **n == c).cloned().collect();
                assert_eq!(numbers(&none), want, "{cookie:?} none {extra}");
                if cookie.is_some() {
                    let (_, _, me) = h.list(cookie.map(String::as_str), &format!("?tab=all&assignee=me{extra}")).await;
                    let want: Vec<String> = all.iter().filter(|n| mine.contains(n)).cloned().collect();
                    assert_eq!(numbers(&me), want, "{cookie:?} me {extra}");
                }
            }
        }
    })
    .await
}

#[tokio::test]
async fn ac_006_136_me_never_lists_another_accounts_assignments() {
    with_h(|h| async move {
        let (_, agent, number) = h.setup_a().await;
        h.assign(&agent, &number, "take", None).await;
        let other = h.session("agent-2", "Olga", &["employee"]).await;
        let (status, _, b) = h.list(Some(&other), "?tab=all&assignee=me").await;
        assert_eq!((status, b["total"].as_i64()), (StatusCode::OK, Some(0)));
        // A `system:` subject on a row is never matched by a session.
        h.sql_a("UPDATE ticket SET assignee_subject = 'system:deleted', assignee_name = ''").await;
        let (_, _, b) = h.list(Some(&agent), "?tab=all&assignee=me").await;
        assert_eq!(b["total"].as_i64(), Some(0));
    })
    .await
}

#[tokio::test]
async fn ac_006_136_filters_limit_rows_total_and_counts() {
    with_h(|h| async move {
        let (req, agent, a) = h.setup_a().await;
        let b = h.file_one(&req).await;
        h.sql_a(&format!("UPDATE ticket SET state = 'resolved' WHERE number = '{b}'")).await;
        h.assign(&agent, &a, "take", None).await;
        let (_, _, me) = h.list(Some(&agent), "?assignee=me").await;
        assert_eq!((me["total"].as_i64(), me["counts"].clone()), (Some(1), json!({ "open": 1, "resolved": 0, "all": 1 })));
        assert_eq!(numbers(&me), [a.clone()]);
        let (_, _, none) = h.list(Some(&agent), "?assignee=none&tab=resolved").await;
        assert_eq!((none["total"].as_i64(), none["counts"].clone()), (Some(1), json!({ "open": 0, "resolved": 1, "all": 1 })));
        // The filter adds no field; AC-006-141 adds the assignee to every row, with or without it (CHG-059).
        let (_, _, all) = h.list(Some(&agent), "?tab=all").await;
        let keys = |t: &Value| t.as_object().unwrap().keys().cloned().collect::<Vec<_>>();
        assert_eq!(keys(&me["tickets"][0]), keys(&all["tickets"][0]), "the filter adds no field to a row");
    })
    .await
}

// ---- AC-006-134 as modified by CHG-058: the previous holder ----

impl H {
    async fn froms_a(&self, number: &str) -> Vec<(String, Option<String>)> {
        sqlx::query_as("SELECT action, from_subject FROM ticket_assignment_change WHERE ticket_number = $1 ORDER BY created_at, id")
            .bind(number)
            .fetch_all(&self.pool)
            .await
            .unwrap()
    }
}

#[tokio::test]
async fn ac_006_134_take_over_stores_the_previous_holder() {
    with_h(|h| async move {
        let (_, agent, number) = h.setup_a().await;
        let other = h.session("agent-2", "Olga Other", &["employee"]).await;
        h.assign(&agent, &number, "take", None).await;
        let from = h.latest_a(&other, &number).await;
        let (status, _, b) = h.assign(&other, &number, "take", from).await;
        assert_eq!(status, StatusCode::OK, "{b}");
        assert!(!b.to_string().contains("agent-1"), "{b}");
        assert_eq!(h.froms_a(&number).await, [("take".into(), None), ("take".into(), Some("agent-1".into()))]);
    })
    .await
}

#[tokio::test]
async fn ac_006_134_take_of_unassigned_and_release_store_no_previous_holder() {
    with_h(|h| async move {
        let (_, agent, number) = h.setup_a().await;
        h.assign(&agent, &number, "take", None).await;
        let from = h.latest_a(&agent, &number).await;
        let (status, _, _) = h.assign(&agent, &number, "release", from).await;
        assert_eq!(status, StatusCode::OK);
        let from = h.latest_a(&agent, &number).await;
        h.assign(&agent, &number, "take", from).await;
        assert_eq!(h.froms_a(&number).await, [("take".into(), None), ("release".into(), None), ("take".into(), None)]);
    })
    .await
}

#[tokio::test]
async fn ac_006_134_concurrent_takes_store_the_holder_each_one_replaced() {
    with_h(|h| async move {
        let (_, agent, number) = h.setup_a().await;
        let b2 = h.session("agent-2", "Olga Other", &["employee"]).await;
        let c3 = h.session("agent-3", "Carl Third", &["employee"]).await;
        h.assign(&agent, &number, "take", None).await;
        let from = h.latest_a(&b2, &number).await;
        let (x, y) = (spawn_assign(&h, &b2, &number, "take", from), spawn_assign(&h, &c3, &number, "take", from));
        let (x, y) = (x.await.unwrap(), y.await.unwrap());
        let wins = [x.0, y.0].iter().filter(|s| **s == StatusCode::OK).count();
        assert_eq!(wins, 1, "{x:?} {y:?}");
        let (winner, loser) = if x.0 == StatusCode::OK { ("agent-2", &c3) } else { ("agent-3", &b2) };
        let from = h.latest_a(loser, &number).await;
        let (status, _, _) = h.assign(loser, &number, "take", from).await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(
            h.froms_a(&number).await,
            [("take".into(), None), ("take".into(), Some("agent-1".into())), ("take".into(), Some(winner.into()))]
        );
    })
    .await
}
