//! CHG-061: Moderation edits (AC-009-71 to AC-009-79, and the modified AC-009-5, -11, -13, -28, AC-003-41,
//! AC-003-45 and AC-014-2). Tests write verdict rows and move times straight in the test database.

use super::*;
use crate::moderation::{edits as ed, retention as rt};

const MIGRATION: &str = include_str!("../../../migrations/20261226000001_moderation_edits.sql");
const DESC: &str = "Stares at the monitor. spicy-hold Call me on 555-0100";
const REDACTED: &str = "Stares at the monitor. spicy-hold Call me on [removed]";

impl H {
    async fn edit(&self, cookie: &str, kind: &str, id: &str, body: &Value) -> (StatusCode, HeaderMap, Value) {
        self.post(cookie, &format!("/api/moderation/items/{kind}/{id}/edit"), body).await
    }

    /// A held ticket whose description holds a phone number.
    async fn held_phone(&self, author: &str) -> String {
        let n = self.file(author, "spicy-hold Call me on 555-0100").await;
        self.run().await;
        assert_eq!(self.ticket_status(&n).await, "held");
        n
    }

    async fn edit_ticket(&self, m: &str, n: &str) -> (StatusCode, HeaderMap, Value) {
        let body = json!({ "summary": "Human unresponsive after 3pm", "description": REDACTED, "reason": "personal_data" });
        self.edit(m, "ticket", n, &body).await
    }

    async fn exec(&self, sql: &str, id: &str) {
        sqlx::query(sql).bind(id).execute(&self.pool).await.unwrap();
    }

    async fn n(&self, sql: &str) -> i64 {
        sqlx::query_scalar(sql).fetch_one(&self.pool).await.unwrap()
    }

    async fn file_edit_appeal(&self, cookie: &str, n: &str) -> (StatusCode, HeaderMap, Value) {
        self.post(cookie, &format!("/api/moderation/items/ticket/{n}/appeal"), &json!({ "reason": "Restore it, please." })).await
    }

    async fn edit_appeal_id(&self, n: &str) -> String {
        let id: i64 = sqlx::query_scalar("SELECT id FROM moderation_appeal WHERE ticket_number = $1")
            .bind(n)
            .fetch_one(&self.pool)
            .await
            .unwrap();
        id.to_string()
    }
}

async fn three(h: &H) -> (String, String, String) {
    (
        h.session("u1", "Ada", &["user"]).await,
        h.session("m1", "Mod", &["moderator"]).await,
        h.session("m2", "Mod Two", &["moderator"]).await,
    )
}

// ---- AC-009-71 to AC-009-74: the route ----

#[tokio::test]
async fn ac_009_74_edit_writes_one_decision_and_one_edit_row() {
    with_h(|h| async move {
        let (u, m, _) = three(&h).await;
        let n = h.held_phone(&u).await;
        let (s, headers, b) = h.edit_ticket(&m, &n).await;
        assert_eq!(s, StatusCode::OK, "{b}");
        assert_private(&headers);
        assert_eq!(b, json!({ "kind": "ticket", "id": n, "moderation": "published", "isPublic": true, "edited": true }));
        // AC-009-5: held -> published by an edit, with the edited text in place.
        let (status, desc, public, edited): (String, String, bool, bool) = sqlx::query_as(
            "SELECT moderation_status, description, is_public, moderator_edited_at IS NOT NULL FROM ticket WHERE number = $1",
        )
        .bind(&n)
        .fetch_one(&h.pool)
        .await
        .unwrap();
        assert_eq!((status.as_str(), desc.as_str(), public, edited), ("published", REDACTED, true, true));
        // AC-009-13: one edit_approve row, hashing the original text.
        let (decision, hash, subject, name): (String, String, String, String) = sqlx::query_as(
            "SELECT decision, content_sha256, moderator_subject, moderator_name FROM moderation_decision WHERE ticket_number = $1",
        )
        .bind(&n)
        .fetch_one(&h.pool)
        .await
        .unwrap();
        let original = ticket_text("Human unresponsive after 3pm", DESC, "Dave", "Senior Engineer");
        assert_eq!((decision.as_str(), subject.as_str(), name.as_str()), ("edit_approve", "m1", "Mod"));
        assert_eq!(hash, sha256_hex(&original));
        assert_eq!(h.count("moderation_edit").await, 1);
    })
    .await
}

#[tokio::test]
async fn ac_009_75_original_and_edited_hashes_are_stored() {
    with_h(|h| async move {
        let (u, m, _) = three(&h).await;
        let n = h.held_phone(&u).await;
        assert_eq!(h.edit_ticket(&m, &n).await.0, StatusCode::OK);
        let (os, eh, oh, reason): (String, String, String, String) = sqlx::query_as(
            "SELECT original_description, edited_sha256, original_sha256, reason FROM moderation_edit WHERE ticket_number = $1",
        )
        .bind(&n)
        .fetch_one(&h.pool)
        .await
        .unwrap();
        assert_eq!(os, DESC);
        assert_eq!(reason, "personal_data");
        assert_eq!(oh, sha256_hex(&ticket_text("Human unresponsive after 3pm", DESC, "Dave", "Senior Engineer")));
        assert_eq!(eh, sha256_hex(&ticket_text("Human unresponsive after 3pm", REDACTED, "Dave", "Senior Engineer")));
    })
    .await
}

#[tokio::test]
async fn ac_009_75_migration_replays_and_checks_hold() {
    with_h(|h| async move {
        sqlx::raw_sql(MIGRATION).execute(&h.pool).await.unwrap();
        sqlx::raw_sql(MIGRATION).execute(&h.pool).await.unwrap();
        let (u, m, _) = three(&h).await;
        let n = h.held_phone(&u).await;
        assert_eq!(h.edit_ticket(&m, &n).await.0, StatusCode::OK);
        // The original is empty only once purged.
        let r = sqlx::query("UPDATE moderation_edit SET original_description = '' WHERE ticket_number = $1").bind(&n).execute(&h.pool).await;
        assert!(r.is_err());
        // An item is edited once.
        let r = sqlx::query(
            "INSERT INTO moderation_edit (item_kind, ticket_number, decision_id, moderator_subject, moderator_name, reason, \
             original_summary, original_description, original_sha256, edited_sha256, retain_from) \
             SELECT item_kind, ticket_number, decision_id, 'x', 'x', reason, 'a', 'b', original_sha256, edited_sha256, now() \
             FROM moderation_edit WHERE ticket_number = $1",
        )
        .bind(&n)
        .execute(&h.pool)
        .await;
        assert!(r.is_err());
        // AC-009-75: an appeal can be open on an edited, published item, but not an unedited one.
        h.exec("UPDATE ticket SET appeal_open = true WHERE number = $1", &n).await;
        let other = held(&h, &u).await;
        h.decide(&m, "ticket", &other, &json!({ "decision": "approve" })).await;
        let r = sqlx::query("UPDATE ticket SET appeal_open = true WHERE number = $1").bind(&other).execute(&h.pool).await;
        assert!(r.is_err());
        let r = sqlx::query("UPDATE moderation_decision SET decision = 'appeal_keep' WHERE ticket_number = $1").bind(&n).execute(&h.pool).await;
        assert!(r.is_ok());
    })
    .await
}

#[tokio::test]
async fn ac_009_73_checks_run_in_order_and_the_first_failure_wins() {
    with_h(|h| async move {
        let (u, m, _) = three(&h).await;
        let e = h.session("e1", "E", &["employee"]).await;
        let n = h.held_phone(&u).await;
        let path = format!("/api/moderation/items/ticket/{n}/edit");
        let good = serde_json::to_vec(&json!({ "summary": "Human unresponsive after 3pm", "description": REDACTED, "reason": "personal_data" })).unwrap();
        assert_eq!(h.post_raw(Some("http://evil.test"), None, &path, good.clone()).await.0, StatusCode::FORBIDDEN);
        assert_eq!(h.post_raw(None, Some(&m), &path, good.clone()).await.0, StatusCode::FORBIDDEN);
        let (s, headers, _) = h.post_raw(Some(ORIGIN), None, &path, good.clone()).await;
        assert_eq!(s, StatusCode::UNAUTHORIZED);
        assert_private(&headers);
        let (s, headers, _) = h.post_raw(Some(ORIGIN), Some(&e), &path, good.clone()).await;
        assert_eq!(s, StatusCode::FORBIDDEN);
        assert_private(&headers);
        for bad in ["/api/moderation/items/kb_revision/1/edit", "/api/moderation/items/ticket/INC1/edit", "/api/moderation/items/reply/0/edit", "/api/moderation/items/reply/999/edit"] {
            assert_eq!(h.post_raw(Some(ORIGIN), Some(&m), bad, good.clone()).await.0, StatusCode::NOT_FOUND, "{bad}");
        }
        let (s, _, b) = h.post_raw(Some(ORIGIN), Some(&u), &path, good.clone()).await;
        assert_eq!(s, StatusCode::FORBIDDEN, "{b}");
        let mod_user = h.session("u2", "Self", &["user", "moderator"]).await;
        let own = h.held_phone(&mod_user).await;
        let (s, _, b) = h.edit_ticket(&mod_user, &own).await;
        assert_eq!((s, b["error"].as_str()), (StatusCode::FORBIDDEN, Some(OWN_CONTENT)));
        let big = vec![b' '; 33 * 1024];
        assert_eq!(h.post_raw(Some(ORIGIN), Some(&m), &path, big).await.0, StatusCode::PAYLOAD_TOO_LARGE);
        let (s, _, _) = h.edit(&m, "ticket", &n, &json!({ "summary": "x", "description": "y", "reason": "personal_data", "isPublic": true })).await;
        assert_eq!(s, StatusCode::BAD_REQUEST);
        let (s, headers, b) = h.edit(&m, "ticket", &n, &json!({ "summary": "Human unresponsive after 3pm", "description": "Stares at the monitor. Call me", "reason": "personal_data" })).await;
        assert_eq!((s, b["field"].as_str(), b["error"].as_str()), (StatusCode::BAD_REQUEST, Some("description"), Some(ed::NOT_REDACTION)));
        assert_private(&headers);
        let (s, _, b) = h.edit(&m, "ticket", &n, &json!({ "summary": "Human unresponsive after 3pm", "description": DESC, "reason": "personal_data" })).await;
        assert_eq!((s, b["field"].as_str(), b["error"].as_str()), (StatusCode::BAD_REQUEST, Some("summary"), Some(ed::UNCHANGED)));
        let (s, _, b) = h.edit(&m, "ticket", &n, &json!({ "summary": "Human unresponsive after 3pm", "description": REDACTED, "reason": "x" })).await;
        assert_eq!((s, b["field"].as_str()), (StatusCode::BAD_REQUEST, Some("reason")));
        assert_eq!(h.count("moderation_decision").await, 0);
        // Step 10: not held.
        assert_eq!(h.edit_ticket(&m, &n).await.0, StatusCode::OK);
        let again = json!({ "summary": "Human unresponsive after 3pm", "description": "Stares at the monitor. [removed]", "reason": "personal_data" });
        let (s, _, b) = h.edit(&m, "ticket", &n, &again).await;
        assert_eq!((s, b["error"].as_str()), (StatusCode::CONFLICT, Some(ALREADY_REVIEWED)));
        assert_eq!(h.count("moderation_decision").await, 1);
    })
    .await
}

#[tokio::test]
async fn ac_009_73_minors_signal_is_409_not_editable() {
    with_h(|h| async move {
        let (u, m, _) = three(&h).await;
        let n = h.held_phone(&u).await;
        sqlx::query(
            "INSERT INTO moderation_verdict (item_kind, ticket_number, content_sha256, backend, model, rubric_version, scores, \
             thresholds_version, outcome, reasons, latency_ms) \
             VALUES ('ticket', $1, repeat('a', 64), 'test', 'm', 'r', jsonb_build_object('categories', \
             jsonb_build_object('sexual/minors', 0.4::float8)), 't', 'hold', '[]', 1)",
        )
        .bind(&n)
        .execute(&h.pool)
        .await
        .unwrap();
        let (s, _, b) = h.edit_ticket(&m, &n).await;
        assert_eq!((s, b["code"].as_str(), b["error"].as_str()), (StatusCode::CONFLICT, Some("not_editable"), Some(ed::NOT_EDITABLE)));
        // AC-009-11: the queue says so too.
        let (_, _, q) = h.get(Some(&m), "/api/moderation/queue").await;
        assert_eq!(q["items"][0]["editable"], json!(false));
        assert_eq!(h.ticket_status(&n).await, "held");
    })
    .await
}

#[tokio::test]
async fn ac_009_81_queue_items_carry_editable() {
    with_h(|h| async move {
        let (u, m, _) = three(&h).await;
        held(&h, &u).await;
        let (_, _, q) = h.get(Some(&m), "/api/moderation/queue").await;
        assert_eq!(q["items"][0]["editable"], json!(true));
        let other = h.session("u1x", "x", &["user", "moderator"]).await;
        let (_, _, q) = h.get(Some(&other), "/api/moderation/queue").await;
        assert_eq!(q["items"][0]["editable"], json!(true));
    })
    .await
}

#[tokio::test]
async fn ac_009_73_rate_limit_is_30_an_hour_with_retry_after() {
    with_h(|h| async move {
        let (u, m, _) = three(&h).await;
        let n = h.held_phone(&u).await;
        // 30 earlier edits by m1, the oldest 10 minutes ago.
        for _ in 0..30 {
            let other = h.held_phone(&u).await;
            assert_eq!(h.edit_ticket(&m, &other).await.0, StatusCode::OK);
        }
        // Set every time in one statement, from one clock reading, so the time spent filing doesn't count.
        sqlx::query(
            "UPDATE moderation_edit e SET created_at = now() - make_interval(mins => 10) + make_interval(secs => o.n - 1) FROM (SELECT id, row_number() OVER (ORDER BY id) AS n FROM moderation_edit) o WHERE o.id = e.id",
        )
        .execute(&h.pool)
        .await
        .unwrap();
        let (s, headers, b) = h.edit_ticket(&m, &n).await;
        assert_eq!((s, b["error"].as_str()), (StatusCode::TOO_MANY_REQUESTS, Some(ed::RATE_LIMITED)));
        let retry: i64 = headers[header::RETRY_AFTER].to_str().unwrap().parse().unwrap();
        assert!((2995..=3001).contains(&retry), "{retry}");
        assert_eq!(h.ticket_status(&n).await, "held");
    })
    .await
}

#[tokio::test]
async fn ac_009_74_concurrent_edit_and_approve_give_one_200_and_one_409() {
    with_h(|h| async move {
        let (u, m, m2) = three(&h).await;
        let n = h.held_phone(&u).await;
        let approve = json!({ "decision": "approve" });
        let (a, b) = tokio::join!(h.edit_ticket(&m, &n), h.decide(&m2, "ticket", &n, &approve));
        let mut statuses = [a.0, b.0];
        statuses.sort();
        assert_eq!(statuses, [StatusCode::OK, StatusCode::CONFLICT]);
        assert_eq!(h.count("moderation_decision").await, 1);
    })
    .await
}

#[tokio::test]
async fn ac_009_71_notes_are_editable_and_stay_private() {
    with_h(|h| async move {
        let (u, m, _) = three(&h).await;
        let agent = h.session("a1", "Agent", &["employee"]).await;
        let n = held(&h, &u).await;
        h.decide(&m, "ticket", &n, &json!({ "decision": "approve" })).await;
        let r = h.reply(&u, &n, "spicy-hold my address is 1 Main St").await;
        let (s, _, b) = h.post(&agent, &format!("/api/tickets/{n}/notes"), &json!({ "body": "spicy-hold note with 1 Main St" })).await;
        assert_eq!(s, StatusCode::CREATED, "{b}");
        let note = b["id"].as_i64().unwrap();
        h.run().await;
        assert_eq!(h.reply_status(r).await, "held");
        assert_eq!(h.reply_status(note).await, "held");
        let (s, _, b) = h.edit(&m, "reply", &r.to_string(), &json!({ "body": "spicy-hold my address is [removed]", "reason": "personal_data", "note": "Address." })).await;
        assert_eq!(s, StatusCode::OK, "{b}");
        assert_eq!(b["isPublic"], json!(true));
        let (s, _, b) = h.edit(&m, "reply", &note.to_string(), &json!({ "body": "spicy-hold note with [removed]", "reason": "content_policy" })).await;
        assert_eq!(s, StatusCode::OK, "{b}");
        // A note stays internal (AC-009-27 as modified by CHG-044): published, never public.
        assert_eq!(b["isPublic"], json!(false));
        let (internal, public): (bool, bool) = sqlx::query_as("SELECT internal, is_public FROM ticket_reply WHERE id = $1")
            .bind(note)
            .fetch_one(&h.pool)
            .await
            .unwrap();
        assert!(internal && !public);
        // The ticket's author isn't staff, so the note and its edit never reach them.
        let t = h.ticket_detail_any(Some(&u), &n).await;
        assert!(!t.to_string().contains("note with"), "{t}");
        assert!(t.to_string().contains("my address is [removed]"));
    })
    .await
}

#[tokio::test]
async fn ac_009_74_concurrent_edits_write_one_row() {
    with_h(|h| async move {
        let (u, m, m2) = three(&h).await;
        let n = h.held_phone(&u).await;
        let (a, b) = tokio::join!(h.edit_ticket(&m, &n), h.edit_ticket(&m2, &n));
        let mut statuses = [a.0, b.0];
        statuses.sort();
        // The loser is 409 if it read the held text before the winner committed. If it read the text after, its
        // edit no longer changes anything, so AC-009-73 step 9 (checked before step 10) answers 400 first.
        assert_eq!(statuses[0], StatusCode::OK, "{statuses:?}");
        assert!(matches!(statuses[1], StatusCode::CONFLICT | StatusCode::BAD_REQUEST), "{statuses:?}");
        assert_eq!(h.count("moderation_edit").await, 1);
        assert_eq!(h.count("moderation_decision").await, 1);
    })
    .await
}

#[tokio::test]
async fn ac_009_74_concurrent_edits_cant_pass_the_rate_limit() {
    with_h(|h| async move {
        let (u, m, _) = three(&h).await;
        for _ in 0..29 {
            let n = h.held_phone(&u).await;
            assert_eq!(h.edit_ticket(&m, &n).await.0, StatusCode::OK);
        }
        let (x, y) = (h.held_phone(&u).await, h.held_phone(&u).await);
        let (a, b) = tokio::join!(h.edit_ticket(&m, &x), h.edit_ticket(&m, &y));
        let mut statuses = [a.0, b.0];
        statuses.sort();
        assert_eq!(statuses, [StatusCode::OK, StatusCode::TOO_MANY_REQUESTS]);
        assert_eq!(h.n("SELECT count(*) FROM moderation_edit WHERE moderator_subject = 'm1'").await, 30);
    })
    .await
}

#[tokio::test]
async fn ac_009_73_values_are_bound_so_sql_in_the_text_is_just_text() {
    with_h(|h| async move {
        let (u, m, _) = three(&h).await;
        let sql = "spicy-hold Robert'); DROP TABLE ticket; -- call 555-0100";
        let n = h.file(&u, sql).await;
        h.run().await;
        assert_eq!(h.ticket_status(&n).await, "held");
        let edited = "Stares at the monitor. spicy-hold Robert'); DROP TABLE ticket; -- call [removed]";
        let note = "'; DELETE FROM moderation_edit; --";
        let (s, _, b) = h
            .edit(&m, "ticket", &n, &json!({ "summary": "Human unresponsive after 3pm", "description": edited, "reason": "personal_data", "note": note }))
            .await;
        assert_eq!(s, StatusCode::OK, "{b}");
        let desc: String = sqlx::query_scalar("SELECT description FROM ticket WHERE number = $1").bind(&n).fetch_one(&h.pool).await.unwrap();
        assert_eq!(desc, edited);
        let stored: String = sqlx::query_scalar("SELECT note FROM moderation_decision WHERE ticket_number = $1").bind(&n).fetch_one(&h.pool).await.unwrap();
        assert_eq!(stored, note);
        assert_eq!(h.count("moderation_edit").await, 1);
    })
    .await
}

#[tokio::test]
async fn ac_009_74_edit_logs_never_include_text() {
    let captured = Captured::default();
    let writer = captured.clone();
    let subscriber = tracing_subscriber::fmt().json().with_writer(move || writer.clone()).finish();
    let _guard = crate::test_tracing::set_default(subscriber);
    let db = TestDb::create().await;
    let h = H::new(&db.url).await;
    let (u, m, _) = three(&h).await;
    let n = h.held_phone(&u).await;
    assert_eq!(h.edit_ticket(&m, &n).await.0, StatusCode::OK);
    h.pool.close().await;
    drop(_guard);
    let log = String::from_utf8(captured.0.lock().unwrap().clone()).unwrap();
    // Callsites may be filtered by a parallel test's subscriber; whatever is captured never carries text or subjects.
    assert!(!log.contains("555-0100") && !log.contains("[removed]") && !log.contains("\"m1\""), "{log}");
}

// ---- AC-009-77: what readers get ----

#[tokio::test]
async fn ac_009_77_who_gets_the_reason_and_original() {
    with_h(|h| async move {
        let (u, m, _) = three(&h).await;
        let e = h.session("e1", "E", &["employee"]).await;
        let admin = h.session("ad1", "Admin", &["admin"]).await;
        let n = held(&h, &u).await;
        let unedited = h.ticket_detail_any(Some(&u), &n).await;
        assert_eq!(unedited["moderatorEdit"], Value::Null);
        let n = h.held_phone(&u).await;
        assert_eq!(h.edit_ticket(&m, &n).await.0, StatusCode::OK);
        for who in [&u, &m, &admin] {
            let t = h.ticket_detail_any(Some(who), &n).await;
            assert_eq!(t["moderatorEdit"]["reason"], json!("personal_data"));
            assert_eq!(t["moderatorEdit"]["original"]["description"], json!(DESC));
            assert!(t["moderatorEdit"]["editedAt"].is_string());
            assert!(!t.to_string().contains("Mod\""), "never names the moderator");
        }
        for who in [Some(e.as_str()), None] {
            let t = h.ticket_detail_any(who, &n).await;
            assert_eq!(t["moderatorEdit"]["reason"], Value::Null);
            assert_eq!(t["moderatorEdit"]["original"], Value::Null);
            assert!(!t.to_string().contains("555-0100"));
        }
    })
    .await
}

#[tokio::test]
async fn ac_009_77_a_ticket_author_gets_no_reason_or_original_for_someone_elses_reply() {
    with_h(|h| async move {
        let (u, m, _) = three(&h).await;
        let agent = h.session("a1", "Agent", &["employee"]).await;
        let n = held(&h, &u).await;
        h.decide(&m, "ticket", &n, &json!({ "decision": "approve" })).await;
        let r = h.reply(&agent, &n, "spicy-hold ring me on 555-0100").await;
        h.run().await;
        let (s, _, b) = h.edit(&m, "reply", &r.to_string(), &json!({ "body": "spicy-hold ring me on [removed]", "reason": "personal_data" })).await;
        assert_eq!(s, StatusCode::OK, "{b}");
        let edit_for = |t: &Value| t["replies"].as_array().unwrap().iter().find(|x| x["id"] == json!(r)).unwrap()["moderatorEdit"].clone();
        // The ticket's author isn't the reply's author: the edit's time only.
        let t = h.ticket_detail_any(Some(&u), &n).await;
        let e = edit_for(&t);
        assert!(e["editedAt"].is_string());
        assert_eq!((e["reason"].clone(), e["original"].clone()), (Value::Null, Value::Null));
        assert!(!t.to_string().contains("555-0100"), "{t}");
        // The reply's author gets the reason and the original.
        let e = edit_for(&h.ticket_detail_any(Some(&agent), &n).await);
        assert_eq!(e["reason"], json!("personal_data"));
        assert_eq!(e["original"]["body"], json!("spicy-hold ring me on 555-0100"));
    })
    .await
}

impl H {
    async fn ticket_detail_any(&self, cookie: Option<&str>, number: &str) -> Value {
        let (s, _, b) = self.get(cookie, &format!("/api/tickets/{number}")).await;
        assert_eq!(s, StatusCode::OK, "{b}");
        b
    }
}

// ---- AC-009-79: appeals of edits ----

#[tokio::test]
async fn ac_009_79_appeal_restore_and_the_editing_moderator() {
    with_h(|h| async move {
        let (u, m, m2) = three(&h).await;
        let n = h.held_phone(&u).await;
        assert_eq!(h.edit_ticket(&m, &n).await.0, StatusCode::OK);
        let t = h.ticket_detail_any(Some(&u), &n).await;
        assert_eq!(t["appeal"], json!({ "status": "available", "on": "edit", "decidedAt": null }));
        let (s, _, b) = h.file_edit_appeal(&u, &n).await;
        assert_eq!(s, StatusCode::CREATED, "{b}");
        assert_eq!(h.file_edit_appeal(&u, &n).await.0, StatusCode::CONFLICT);
        let on: String = sqlx::query_scalar("SELECT appeal_on FROM moderation_appeal WHERE ticket_number = $1").bind(&n).fetch_one(&h.pool).await.unwrap();
        assert_eq!(on, "edit");
        // The list carries the edit and the original.
        let (_, _, list) = h.get(Some(&m2), "/api/moderation/appeals").await;
        let item = &list["items"][0];
        assert_eq!(item["appealOn"], json!("edit"));
        assert_eq!(item["original"]["decision"], json!("edit_approve"));
        assert_eq!(item["original"]["edit"]["original"]["description"], json!(DESC));
        assert_eq!(item["content"]["description"], json!(REDACTED));
        // The editing Moderator can't decide it.
        let appeal = h.edit_appeal_id(&n).await;
        let (s, _, _) = h.post(&m, &format!("/api/moderation/appeals/{appeal}/decision"), &json!({ "decision": "overturn" })).await;
        assert_eq!(s, StatusCode::FORBIDDEN);
        let (s, _, b) = h.post(&m2, &format!("/api/moderation/appeals/{appeal}/decision"), &json!({ "decision": "overturn" })).await;
        assert_eq!(s, StatusCode::OK, "{b}");
        assert_eq!(b["moderation"], json!("published"));
        let t = h.ticket_detail_any(None, &n).await;
        assert_eq!(t["description"], json!(DESC));
        assert_eq!(t["moderatorEdit"], Value::Null);
        let (purged, restored): (bool, bool) = sqlx::query_as(
            "SELECT original_purged_at IS NOT NULL, restored_at IS NOT NULL FROM moderation_edit WHERE ticket_number = $1",
        )
        .bind(&n)
        .fetch_one(&h.pool)
        .await
        .unwrap();
        assert!(purged && restored);
        assert_eq!(h.n("SELECT count(*) FROM moderation_decision WHERE decision = 'appeal_restore'").await, 1);
    })
    .await
}

impl H {
    /// The item's appeals, oldest first: `(status, appeal_on, decided, decision_id, appealed_decision_id)`.
    async fn appeals_on(&self, id: &str) -> Vec<(String, String, bool, Option<i64>, Option<i64>)> {
        sqlx::query_as(
            "SELECT status, appeal_on, decided_at IS NOT NULL, decision_id, appealed_decision_id FROM moderation_appeal \
             WHERE (item_kind = 'ticket' AND ticket_number = $1) OR (item_kind = 'reply' AND reply_id::text = $1) \
             ORDER BY id",
        )
        .bind(id)
        .fetch_all(&self.pool)
        .await
        .unwrap()
    }

    /// The item's `take_down` decision row.
    async fn take_down_id(&self, id: &str) -> i64 {
        sqlx::query_scalar(
            "SELECT id FROM moderation_decision WHERE decision = 'take_down' \
               AND (ticket_number = $1 OR reply_id::text = $1)",
        )
        .bind(id)
        .fetch_one(&self.pool)
        .await
        .unwrap()
    }
}

#[tokio::test]
async fn ac_009_79_take_down_closes_an_open_edit_appeal() {
    with_h(|h| async move {
        let (u, m, m2) = three(&h).await;
        let n = h.held_phone(&u).await;
        assert_eq!(h.edit_ticket(&m, &n).await.0, StatusCode::OK);
        assert_eq!(h.file_edit_appeal(&u, &n).await.0, StatusCode::CREATED);
        // An appeal never blocks a safety action: even the editing Moderator, who can't decide the appeal, takes the
        // item down at once.
        let (s, _, b) = h.decide(&m, "ticket", &n, &json!({ "decision": "take_down", "note": "Harmful after all." })).await;
        assert_eq!(s, StatusCode::OK, "{b}");
        assert_eq!(b, json!({ "kind": "ticket", "id": n, "moderation": "rejected", "isPublic": false }));
        let (status, public, open): (String, bool, bool) =
            sqlx::query_as("SELECT moderation_status, is_public, appeal_open FROM ticket WHERE number = $1")
                .bind(&n)
                .fetch_one(&h.pool)
                .await
                .unwrap();
        assert_eq!((status.as_str(), public, open), ("rejected", false, false));
        assert!(h.get(None, &format!("/api/tickets/{n}")).await.0 != StatusCode::OK, "no longer public");
        // The appeal is closed in the same transaction, decided now, with the take-down as its decision.
        let take_down = h.take_down_id(&n).await;
        let appeals = h.appeals_on(&n).await;
        assert_eq!(appeals.len(), 1);
        let (a_status, on, decided, decision_id, _) = &appeals[0];
        assert_eq!((a_status.as_str(), on.as_str(), *decided, *decision_id), ("closed", "edit", true, Some(take_down)));
        // It leaves the Appeals view, and the take-down's own decision row is what reaches the author (AC-014-2).
        let (_, _, list) = h.get(Some(&m2), "/api/moderation/appeals").await;
        assert_eq!((list["total"].clone(), list["items"].clone()), (json!(0), json!([])));
        assert_eq!(h.n("SELECT count(*) FROM moderation_decision WHERE decision LIKE 'appeal_%'").await, 0);
        // A second take-down finds nothing to take down and writes no row.
        let (s, _, b) = h.decide(&m2, "ticket", &n, &json!({ "decision": "take_down" })).await;
        assert_eq!((s, b["error"].as_str()), (StatusCode::CONFLICT, Some(CHANGED)));
        assert_eq!(h.n("SELECT count(*) FROM moderation_decision WHERE decision = 'take_down'").await, 1);
        // The closed appeal doesn't use up the item's appeal: the take-down is appealable under the rejection rules.
        let t = h.ticket_detail_any(Some(&u), &n).await;
        assert_eq!(t["appeal"], json!({ "status": "available", "on": "rejection", "decidedAt": null }));
        // A later appeal decision on the closed appeal finds it already decided.
        let appeal = h.edit_appeal_id(&n).await;
        let (s, _, _) = h.post(&m2, &format!("/api/moderation/appeals/{appeal}/decision"), &json!({ "decision": "overturn" })).await;
        assert_eq!(s, StatusCode::CONFLICT);
    })
    .await
}

#[tokio::test]
async fn ac_009_79_the_take_down_can_be_appealed_after_it_closes_an_edit_appeal() {
    with_h(|h| async move {
        let (u, m, m2) = three(&h).await;
        let n = h.held_phone(&u).await;
        assert_eq!(h.edit_ticket(&m, &n).await.0, StatusCode::OK);
        assert_eq!(h.file_edit_appeal(&u, &n).await.0, StatusCode::CREATED);
        assert_eq!(h.decide(&m2, "ticket", &n, &json!({ "decision": "take_down" })).await.0, StatusCode::OK);
        let take_down = h.take_down_id(&n).await;
        // The author appeals the take-down: a rejection appeal of the take-down decision.
        let (s, _, b) = h.post(&u, &format!("/api/moderation/items/ticket/{n}/appeal"), &json!({ "reason": "It's fine." })).await;
        assert_eq!(s, StatusCode::CREATED, "{b}");
        let appeals = h.appeals_on(&n).await;
        assert_eq!(appeals.len(), 2);
        let (a_status, on, decided, _, appealed) = &appeals[1];
        assert_eq!((a_status.as_str(), on.as_str(), *decided, *appealed), ("open", "rejection", false, Some(take_down)));
        assert_eq!(h.n("SELECT count(*) FROM ticket WHERE appeal_open").await, 1);
        let t = h.ticket_detail_any(Some(&u), &n).await;
        assert_eq!(t["appeal"], json!({ "status": "open", "on": "rejection", "decidedAt": null }));
        // Still once: a second filing is refused.
        let (s, _, b) = h.post(&u, &format!("/api/moderation/items/ticket/{n}/appeal"), &json!({ "reason": "Again." })).await;
        assert_eq!((s, b["code"].clone()), (StatusCode::CONFLICT, json!("already_appealed")));
        // The take-down's Moderator can't decide it; the editing Moderator, a different one, can.
        let (_, _, list) = h.get(Some(&m), "/api/moderation/appeals").await;
        let appeal = list["items"][0]["appealId"].as_str().unwrap().to_owned();
        assert_eq!(list["items"][0]["appealOn"], json!("rejection"));
        assert_eq!(list["items"][0]["original"]["decision"], json!("take_down"));
        let path = format!("/api/moderation/appeals/{appeal}/decision");
        assert_eq!(h.post(&m2, &path, &json!({ "decision": "overturn" })).await.0, StatusCode::FORBIDDEN);
        let (s, _, b) = h.post(&m, &path, &json!({ "decision": "overturn" })).await;
        assert_eq!(s, StatusCode::OK, "{b}");
        assert_eq!(b["moderation"], json!("published"));
        // Back to the edited, published item: the edit's appeal reopens, so a second filing is still refused.
        assert_eq!(h.appeals_on(&n).await[0].0, "open");
        let (s, _, b) = h.file_edit_appeal(&u, &n).await;
        assert_eq!((s, b["code"].clone()), (StatusCode::CONFLICT, json!("already_appealed")));
    })
    .await
}

#[tokio::test]
async fn ac_009_79_editing_moderator_take_down_doesnt_consume_the_edit_appeal() {
    with_h(|h| async move {
        let (u, m, m2) = three(&h).await;
        let n = h.held_phone(&u).await;
        assert_eq!(h.edit_ticket(&m, &n).await.0, StatusCode::OK);
        // The edit is old: its original would be due at once if the take-down didn't restart its 30 days.
        h.exec("UPDATE moderation_edit SET retain_from = now() - interval '20 days' WHERE ticket_number = $1", &n).await;
        assert_eq!(h.file_edit_appeal(&u, &n).await.0, StatusCode::CREATED);
        h.exec("UPDATE moderation_edit SET retain_from = now() - interval '40 days' WHERE ticket_number = $1", &n).await;
        // The editing Moderator, who can't decide the appeal, takes the item down.
        assert_eq!(h.decide(&m, "ticket", &n, &json!({ "decision": "take_down" })).await.0, StatusCode::OK);
        let take_down = h.take_down_id(&n).await;
        let appeals = h.appeals_on(&n).await;
        assert_eq!((appeals[0].0.as_str(), appeals[0].2, appeals[0].3), ("closed", true, Some(take_down)));
        let fresh: bool = sqlx::query_scalar("SELECT retain_from > now() - interval '1 minute' FROM moderation_edit WHERE ticket_number = $1")
            .bind(&n)
            .fetch_one(&h.pool)
            .await
            .unwrap();
        assert!(fresh, "the original's 30 days restart at the take-down");
        rt::purge_rejected(&h.pool).await.unwrap();
        assert_eq!(h.n("SELECT count(*) FROM moderation_edit WHERE original_purged_at IS NULL").await, 1);
        // The author appeals the take-down, and a different Moderator overturns it.
        let path = format!("/api/moderation/items/ticket/{n}/appeal");
        assert_eq!(h.post(&u, &path, &json!({ "reason": "It's fine." })).await.0, StatusCode::CREATED);
        let (_, _, list) = h.get(Some(&m2), "/api/moderation/appeals").await;
        let appeal = list["items"][0]["appealId"].as_str().unwrap().to_owned();
        let (s, _, b) = h.post(&m2, &format!("/api/moderation/appeals/{appeal}/decision"), &json!({ "decision": "overturn" })).await;
        assert_eq!(s, StatusCode::OK, "{b}");
        // The item is published with the edited text again, and the edit's appeal is open again, with no outcome.
        let appeals = h.appeals_on(&n).await;
        assert_eq!((appeals[0].0.as_str(), appeals[0].1.as_str(), appeals[0].2, appeals[0].3), ("open", "edit", false, None));
        assert_eq!((appeals[1].0.as_str(), appeals[1].1.as_str()), ("overturned", "rejection"));
        assert_eq!(h.n("SELECT count(*) FROM ticket WHERE appeal_open AND moderation_status = 'published'").await, 1);
        let t = h.ticket_detail_any(Some(&u), &n).await;
        assert_eq!(t["appeal"], json!({ "status": "open", "on": "edit", "decidedAt": null }));
        // It's back in the Appeals view as an edit appeal. The editing Moderator still can't decide it; another can.
        let (_, _, list) = h.get(Some(&m2), "/api/moderation/appeals").await;
        assert_eq!((list["total"].clone(), list["items"][0]["appealOn"].clone()), (json!(1), json!("edit")));
        assert_eq!(list["items"][0]["original"]["decision"], json!("edit_approve"));
        let edit_appeal = list["items"][0]["appealId"].as_str().unwrap().to_owned();
        let path = format!("/api/moderation/appeals/{edit_appeal}/decision");
        assert_eq!(h.post(&m, &path, &json!({ "decision": "overturn" })).await.0, StatusCode::FORBIDDEN);
        let (s, _, b) = h.post(&m2, &path, &json!({ "decision": "overturn" })).await;
        assert_eq!(s, StatusCode::OK, "{b}");
        assert_eq!(h.ticket_detail_any(None, &n).await["description"], json!(DESC));
    })
    .await
}

#[tokio::test]
async fn ac_009_79_editing_moderator_pre_emptive_take_down_doesnt_consume_the_edit_appeal() {
    with_h(|h| async move {
        let (u, m, m2) = three(&h).await;
        let n = h.held_phone(&u).await;
        assert_eq!(h.edit_ticket(&m, &n).await.0, StatusCode::OK);
        // The editing Moderator takes the item down before the author appeals the edit.
        assert_eq!(h.decide(&m, "ticket", &n, &json!({ "decision": "take_down" })).await.0, StatusCode::OK);
        let path = format!("/api/moderation/items/ticket/{n}/appeal");
        assert_eq!(h.post(&u, &path, &json!({ "reason": "It's fine." })).await.0, StatusCode::CREATED);
        let (_, _, list) = h.get(Some(&m2), "/api/moderation/appeals").await;
        let appeal = list["items"][0]["appealId"].as_str().unwrap().to_owned();
        let (s, _, b) = h.post(&m2, &format!("/api/moderation/appeals/{appeal}/decision"), &json!({ "decision": "overturn" })).await;
        assert_eq!(s, StatusCode::OK, "{b}");
        // Published again with the edit: the rejection appeal doesn't use up the edit's, so the author can appeal it.
        let t = h.ticket_detail_any(Some(&u), &n).await;
        assert_eq!(t["appeal"], json!({ "status": "available", "on": "edit", "decidedAt": null }));
        let (s, _, b) = h.file_edit_appeal(&u, &n).await;
        assert_eq!(s, StatusCode::CREATED, "{b}");
        assert_eq!(h.file_edit_appeal(&u, &n).await.0, StatusCode::CONFLICT, "still once per kind");
        // And a Moderator other than the editing one decides it.
        let (_, _, list) = h.get(Some(&m2), "/api/moderation/appeals").await;
        assert_eq!(list["items"][0]["appealOn"], json!("edit"));
        let edit_appeal = list["items"][0]["appealId"].as_str().unwrap().to_owned();
        let path = format!("/api/moderation/appeals/{edit_appeal}/decision");
        assert_eq!(h.post(&m, &path, &json!({ "decision": "overturn" })).await.0, StatusCode::FORBIDDEN);
        assert_eq!(h.post(&m2, &path, &json!({ "decision": "overturn" })).await.0, StatusCode::OK);
        assert_eq!(h.ticket_detail_any(None, &n).await["description"], json!(DESC));
    })
    .await
}

#[tokio::test]
async fn ac_009_79_pre_emptive_take_down_of_an_old_edit_keeps_the_original() {
    with_h(|h| async move {
        let (u, m, m2) = three(&h).await;
        let n = h.held_phone(&u).await;
        assert_eq!(h.edit_ticket(&m, &n).await.0, StatusCode::OK);
        // Day 25 of the original's 30: the editing Moderator takes the item down before the author appeals the edit.
        h.exec("UPDATE moderation_edit SET retain_from = now() - interval '25 days' WHERE ticket_number = $1", &n).await;
        assert_eq!(h.decide(&m, "ticket", &n, &json!({ "decision": "take_down" })).await.0, StatusCode::OK);
        let fresh = "SELECT count(*) FROM moderation_edit WHERE original_purged_at IS NULL AND retain_from > now() - interval '1 minute'";
        assert_eq!(h.n(fresh).await, 1, "every take-down of an edited item restarts the original's 30 days");
        let path = format!("/api/moderation/items/ticket/{n}/appeal");
        assert_eq!(h.post(&u, &path, &json!({ "reason": "It's fine." })).await.0, StatusCode::CREATED);
        // The appeal waits past the original's 30 days; the open appeal keeps it.
        h.exec("UPDATE moderation_edit SET retain_from = now() - interval '40 days' WHERE ticket_number = $1", &n).await;
        rt::purge_rejected(&h.pool).await.unwrap();
        assert_eq!(h.n("SELECT count(*) FROM moderation_edit WHERE original_purged_at IS NULL").await, 1);
        let (_, _, list) = h.get(Some(&m2), "/api/moderation/appeals").await;
        let appeal = list["items"][0]["appealId"].as_str().unwrap().to_owned();
        let (s, _, b) = h.post(&m2, &format!("/api/moderation/appeals/{appeal}/decision"), &json!({ "decision": "overturn" })).await;
        assert_eq!(s, StatusCode::OK, "{b}");
        // Published again: the overturn restarts the 30 days, so the edit is appealable and the original is kept.
        assert_eq!(h.n(fresh).await, 1);
        let t = h.ticket_detail_any(Some(&u), &n).await;
        assert_eq!(t["appeal"], json!({ "status": "available", "on": "edit", "decidedAt": null }));
        assert_eq!(t["moderatorEdit"]["original"]["description"], json!(DESC));
        rt::purge_rejected(&h.pool).await.unwrap();
        assert_eq!(h.n("SELECT count(*) FROM moderation_edit WHERE original_purged_at IS NULL").await, 1);
        assert_eq!(h.file_edit_appeal(&u, &n).await.0, StatusCode::CREATED);
    })
    .await
}

#[tokio::test]
async fn ac_009_76_take_down_deletes_an_original_already_past_its_30_days() {
    with_h(|h| async move {
        let (u, m, m2) = three(&h).await;
        let n = h.held_phone(&u).await;
        assert_eq!(h.edit_ticket(&m, &n).await.0, StatusCode::OK);
        // Due, and masked from reads, but not purged yet: the take-down deletes it rather than restarting it.
        h.exec("UPDATE moderation_edit SET retain_from = now() - interval '31 days' WHERE ticket_number = $1", &n).await;
        assert_eq!(h.decide(&m2, "ticket", &n, &json!({ "decision": "take_down" })).await.0, StatusCode::OK);
        let (purged, desc): (bool, Option<String>) =
            sqlx::query_as("SELECT original_purged_at IS NOT NULL, original_description FROM moderation_edit WHERE ticket_number = $1")
                .bind(&n)
                .fetch_one(&h.pool)
                .await
                .unwrap();
        assert_eq!((purged, desc.as_deref()), (true, Some("")));
        // So an appeal of the take-down can't bring it back.
        let path = format!("/api/moderation/items/ticket/{n}/appeal");
        assert_eq!(h.post(&u, &path, &json!({ "reason": "It's fine." })).await.0, StatusCode::CREATED);
        assert_eq!(h.ticket_detail_any(Some(&u), &n).await["moderatorEdit"]["original"], Value::Null);
    })
    .await
}

#[tokio::test]
async fn ac_009_79_an_upheld_edit_appeal_doesnt_use_up_the_take_downs_appeal() {
    with_h(|h| async move {
        let (u, m, m2) = three(&h).await;
        let n = h.held_phone(&u).await;
        assert_eq!(h.edit_ticket(&m, &n).await.0, StatusCode::OK);
        assert_eq!(h.file_edit_appeal(&u, &n).await.0, StatusCode::CREATED);
        let appeal = h.edit_appeal_id(&n).await;
        let (s, _, b) = h.post(&m2, &format!("/api/moderation/appeals/{appeal}/decision"), &json!({ "decision": "uphold" })).await;
        assert_eq!(s, StatusCode::OK, "{b}");
        assert_eq!(h.ticket_detail_any(Some(&u), &n).await["appeal"]["status"], json!("upheld"));
        // A later take-down is a different decision, with its own appeal.
        assert_eq!(h.decide(&m2, "ticket", &n, &json!({ "decision": "take_down" })).await.0, StatusCode::OK);
        let t = h.ticket_detail_any(Some(&u), &n).await;
        assert_eq!(t["appeal"], json!({ "status": "available", "on": "rejection", "decidedAt": null }));
        let path = format!("/api/moderation/items/ticket/{n}/appeal");
        assert_eq!(h.post(&u, &path, &json!({ "reason": "It's fine." })).await.0, StatusCode::CREATED);
        let (s, _, b) = h.post(&u, &path, &json!({ "reason": "Again." })).await;
        assert_eq!((s, b["code"].clone()), (StatusCode::CONFLICT, json!("already_appealed")));
    })
    .await
}

#[tokio::test]
async fn ac_009_79_a_closed_edit_appeal_stays_closed_once_the_original_is_deleted() {
    with_h(|h| async move {
        let (u, m, m2) = three(&h).await;
        let n = h.held_phone(&u).await;
        assert_eq!(h.edit_ticket(&m, &n).await.0, StatusCode::OK);
        assert_eq!(h.file_edit_appeal(&u, &n).await.0, StatusCode::CREATED);
        assert_eq!(h.decide(&m, "ticket", &n, &json!({ "decision": "take_down" })).await.0, StatusCode::OK);
        let path = format!("/api/moderation/items/ticket/{n}/appeal");
        assert_eq!(h.post(&u, &path, &json!({ "reason": "It's fine." })).await.0, StatusCode::CREATED);
        // The original is deleted before the take-down's appeal is decided.
        h.exec(
            "UPDATE moderation_edit SET original_purged_at = now(), original_summary = '', original_description = '' \
             WHERE ticket_number = $1",
            &n,
        )
        .await;
        let (_, _, list) = h.get(Some(&m2), "/api/moderation/appeals").await;
        let appeal = list["items"][0]["appealId"].as_str().unwrap().to_owned();
        let (s, _, b) = h.post(&m2, &format!("/api/moderation/appeals/{appeal}/decision"), &json!({ "decision": "overturn" })).await;
        assert_eq!(s, StatusCode::OK, "{b}");
        // Nothing to restore, so nothing is left open.
        assert_eq!(h.appeals_on(&n).await[0].0, "closed");
        assert_eq!(h.n("SELECT count(*) FROM ticket WHERE appeal_open").await, 0);
    })
    .await
}

#[tokio::test]
async fn ac_009_79_take_down_closes_an_open_edit_appeal_on_a_reply() {
    with_h(|h| async move {
        let (u, m, m2) = three(&h).await;
        let agent = h.session("a1", "Agent", &["employee"]).await;
        let n = held(&h, &u).await;
        h.decide(&m, "ticket", &n, &json!({ "decision": "approve" })).await;
        let r = h.reply(&agent, &n, "spicy-hold ring me on 555-0100").await;
        h.run().await;
        let id = r.to_string();
        let body = json!({ "body": "spicy-hold ring me on [removed]", "reason": "personal_data" });
        assert_eq!(h.edit(&m, "reply", &id, &body).await.0, StatusCode::OK);
        let path = format!("/api/moderation/items/reply/{id}/appeal");
        assert_eq!(h.post(&agent, &path, &json!({ "reason": "Restore it." })).await.0, StatusCode::CREATED);
        assert_eq!(h.decide(&m2, "reply", &id, &json!({ "decision": "take_down" })).await.0, StatusCode::OK);
        assert_eq!(h.reply_status(r).await, "rejected");
        assert_eq!(h.n("SELECT count(*) FROM ticket_reply WHERE appeal_open").await, 0);
        let take_down = h.take_down_id(&id).await;
        let appeals = h.appeals_on(&id).await;
        assert_eq!(appeals.len(), 1);
        assert_eq!((appeals[0].0.as_str(), appeals[0].3), ("closed", Some(take_down)));
        assert_eq!(h.post(&agent, &path, &json!({ "reason": "Please." })).await.0, StatusCode::CREATED);
    })
    .await
}

#[tokio::test]
async fn ac_009_79_keep_leaves_the_edit_and_restarts_the_30_days() {
    with_h(|h| async move {
        let (u, m, m2) = three(&h).await;
        let n = h.held_phone(&u).await;
        assert_eq!(h.edit_ticket(&m, &n).await.0, StatusCode::OK);
        h.exec("UPDATE moderation_edit SET retain_from = now() - make_interval(days => 29) WHERE ticket_number = $1", &n).await;
        assert_eq!(h.file_edit_appeal(&u, &n).await.0, StatusCode::CREATED);
        let appeal = h.edit_appeal_id(&n).await;
        let (s, _, b) = h.post(&m2, &format!("/api/moderation/appeals/{appeal}/decision"), &json!({ "decision": "uphold" })).await;
        assert_eq!((s, b["moderation"].as_str()), (StatusCode::OK, Some("published")));
        let t = h.ticket_detail_any(Some(&u), &n).await;
        assert_eq!(t["description"], json!(REDACTED));
        assert_eq!(t["appeal"]["status"], json!("upheld"));
        assert_eq!(t["appeal"]["on"], json!("edit"));
        let fresh = h.n("SELECT count(*) FROM moderation_edit WHERE retain_from > now() - interval '1 minute'").await;
        assert_eq!(fresh, 1);
        assert_eq!(h.n("SELECT count(*) FROM moderation_decision WHERE decision = 'appeal_keep'").await, 1);
    })
    .await
}

// ---- AC-009-76: keeping the original ----

#[tokio::test]
async fn ac_009_76_reads_mask_then_the_purge_clears_due_originals() {
    with_h(|h| async move {
        let (u, m, m2) = three(&h).await;
        let n = h.held_phone(&u).await;
        assert_eq!(h.edit_ticket(&m, &n).await.0, StatusCode::OK);
        let kept = h.held_phone(&u).await;
        assert_eq!(h.edit_ticket(&m, &kept).await.0, StatusCode::OK);
        assert_eq!(h.file_edit_appeal(&u, &kept).await.0, StatusCode::CREATED);
        h.exec("UPDATE moderation_edit SET retain_from = now() - make_interval(days => 30)", "").await;
        // Masked before the purge runs; the one under appeal isn't.
        let t = h.ticket_detail_any(Some(&u), &n).await;
        assert_eq!(t["moderatorEdit"]["original"], Value::Null);
        assert_eq!(t["appeal"]["status"], json!("closed"));
        assert_eq!(h.ticket_detail_any(Some(&u), &kept).await["moderatorEdit"]["original"]["description"], json!(DESC));
        // Just due: masked, but the purge waits out the grace so an appeal filed at the deadline commits first.
        assert_eq!(rt::purge_rejected(&h.pool).await.unwrap().edits, 0);
        h.exec("UPDATE moderation_edit SET retain_from = now() - make_interval(days => 30, mins => 5)", "").await;
        let counts = rt::purge_rejected(&h.pool).await.unwrap();
        assert_eq!(counts.edits, 1);
        assert_eq!(h.n("SELECT count(*) FROM moderation_edit WHERE original_purged_at IS NOT NULL AND original_description = ''").await, 1);
        // An upheld appeal's reason goes with the original.
        let appeal = h.edit_appeal_id(&kept).await;
        h.post(&m2, &format!("/api/moderation/appeals/{appeal}/decision"), &json!({ "decision": "uphold" })).await;
        h.exec("UPDATE moderation_edit SET retain_from = now() - make_interval(days => 31)", "").await;
        let counts = rt::purge_rejected(&h.pool).await.unwrap();
        assert_eq!((counts.edits, counts.appeals), (1, 1));
        assert_eq!(h.n("SELECT count(*) FROM moderation_appeal WHERE reason = ''").await, 1);
    })
    .await
}

// ---- AC-003-41, AC-003-45: export and erasure ----

#[tokio::test]
async fn ac_003_45_erasure_clears_edit_originals_and_anonymizes_a_moderators_edits() {
    with_h(|h| async move {
        let (u, m, _) = three(&h).await;
        let n = h.held_phone(&u).await;
        assert_eq!(h.edit_ticket(&m, &n).await.0, StatusCode::OK);
        let mut tx = h.pool.begin().await.unwrap();
        crate::account::erase::erase(&mut tx, "u1").await.unwrap();
        crate::account::erase::erase(&mut tx, "m1").await.unwrap();
        tx.commit().await.unwrap();
        let (desc, purged, subject): (Option<String>, bool, String) = sqlx::query_as(
            "SELECT original_description, original_purged_at IS NOT NULL, moderator_subject FROM moderation_edit",
        )
        .fetch_one(&h.pool)
        .await
        .unwrap();
        assert_eq!((desc.as_deref(), purged, subject.as_str()), (Some(""), true, "system:deleted"));
    })
    .await
}

#[tokio::test]
async fn ac_003_45_erasure_withdraws_the_authors_open_edit_appeal() {
    with_h(|h| async move {
        let (u, m, _) = three(&h).await;
        let n = h.held_phone(&u).await;
        assert_eq!(h.edit_ticket(&m, &n).await.0, StatusCode::OK);
        assert_eq!(h.file_edit_appeal(&u, &n).await.0, StatusCode::CREATED);
        let mut tx = h.pool.begin().await.unwrap();
        crate::account::erase::erase(&mut tx, "u1").await.unwrap();
        tx.commit().await.unwrap();
        // Only the author can appeal an edit, so erasing them withdraws it: nothing is left open to restore.
        assert_eq!(h.n("SELECT count(*) FROM moderation_appeal WHERE status = 'open'").await, 0);
        assert_eq!(h.n("SELECT count(*) FROM ticket WHERE appeal_open").await, 0);
        assert_eq!(h.n("SELECT count(*) FROM moderation_edit WHERE original_purged_at IS NOT NULL").await, 1);
    })
    .await
}

#[tokio::test]
async fn ac_003_41_export_carries_moderator_edit_and_appeal_on() {
    with_h(|h| async move {
        let (u, m, _) = three(&h).await;
        let n = h.held_phone(&u).await;
        assert_eq!(h.edit_ticket(&m, &n).await.0, StatusCode::OK);
        assert_eq!(h.file_edit_appeal(&u, &n).await.0, StatusCode::CREATED);
        let user = CurrentUser { subject: "u1".into(), name: "Ada".into(), roles: vec!["user".into()], ..Default::default() };
        let doc = crate::account::export::build(&h.pool, &user, b"x").await.unwrap();
        let ticket = doc["tickets"].as_array().unwrap().iter().find(|x| x["number"] == json!(n)).unwrap().clone();
        let edit = &ticket["moderatorEdit"];
        assert_eq!(edit["reason"], json!("personal_data"));
        assert_eq!(edit["original"]["description"], json!(DESC));
        assert!(edit["editedAt"].is_string());
        assert_eq!(edit["restoredAt"], Value::Null);
        let appeal = doc["appeals"].as_array().unwrap().iter().find(|a| a["ticketNumber"] == json!(n)).unwrap();
        assert_eq!(appeal["on"], json!("edit"));
        let text = doc.to_string();
        assert!(!text.contains("\"Mod\""), "never the editing moderator");
        // An unedited ticket's moderatorEdit is null.
        let other = held(&h, &u).await;
        let doc = crate::account::export::build(&h.pool, &user, b"x").await.unwrap();
        let t = doc["tickets"].as_array().unwrap().iter().find(|x| x["number"] == json!(other)).unwrap().clone();
        assert_eq!(t["moderatorEdit"], Value::Null);
    })
    .await
}

// ---- AC-014-2: the feed ----

#[tokio::test]
async fn ac_014_2_edit_decisions_are_stored_for_the_feed() {
    with_h(|h| async move {
        let (u, m, _) = three(&h).await;
        let n = h.held_phone(&u).await;
        assert_eq!(h.edit_ticket(&m, &n).await.0, StatusCode::OK);
        assert_eq!(h.n("SELECT count(*) FROM moderation_decision WHERE decision = 'edit_approve' AND item_kind = 'ticket'").await, 1);
    })
    .await
}
