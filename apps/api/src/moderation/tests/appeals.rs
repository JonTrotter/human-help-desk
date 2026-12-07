//! CHG-027: moderation appeals (AC-009-40 to AC-009-48, and the modified AC-009-5, -13, -31, -34 and -37). Tests
//! move `moderation_decided_at` back in time and write verdict rows straight into the test database.

use super::*;
use crate::moderation::{
    appeals::{self as ap, Appealability},
    retention as rt,
};

const MIGRATION: &str = include_str!("../../../migrations/20261211000001_moderation_appeals.sql");

impl H {
    async fn appeal(&self, cookie: &str, kind: &str, id: &str, reason: &str) -> (StatusCode, HeaderMap, Value) {
        self.post(cookie, &format!("/api/moderation/items/{kind}/{id}/appeal"), &json!({ "reason": reason })).await
    }

    async fn appeal_id(&self, kind: &str, id: &str) -> String {
        let n: i64 = sqlx::query_scalar(
            "SELECT id FROM moderation_appeal WHERE (item_kind = 'ticket' AND ticket_number = $1) \
             OR (item_kind = 'reply' AND reply_id::text = $1)",
        )
        .bind(id)
        .fetch_one(&self.pool)
        .await
        .unwrap();
        let _ = kind;
        n.to_string()
    }

    async fn decide_appeal(&self, cookie: &str, appeal: &str, body: &Value) -> (StatusCode, HeaderMap, Value) {
        self.post(cookie, &format!("/api/moderation/appeals/{appeal}/decision"), body).await
    }

    /// A ticket the worker rejected.
    async fn rejected_by_worker(&self, author: &str) -> String {
        let n = self.file(author, "spicy-reject").await;
        self.run().await;
        assert_eq!(self.ticket_status(&n).await, "rejected");
        n
    }

    /// A held ticket a Moderator rejected.
    async fn rejected_by(&self, author: &str, moderator: &str) -> String {
        let n = held(self, author).await;
        let (s, _, b) = self.decide(moderator, "ticket", &n, &json!({ "decision": "reject", "note": "Too spicy." })).await;
        assert_eq!(s, StatusCode::OK, "{b}");
        n
    }

    async fn days_ago(&self, table: &str, key: &str, id: &str, days: i32) {
        sqlx::query(&format!(
            "UPDATE {table} SET moderation_decided_at = now() - make_interval(days => $2) WHERE {key}::text = $1"
        ))
        .bind(id)
        .bind(days)
        .execute(&self.pool)
        .await
        .unwrap();
    }

    async fn minors_verdict(&self, number: &str, score: f64) {
        sqlx::query(
            "INSERT INTO moderation_verdict (item_kind, ticket_number, content_sha256, backend, model, rubric_version, scores, \
             thresholds_version, outcome, reasons, latency_ms) \
             VALUES ('ticket', $1, repeat('a', 64), 'test', 'm', 'r', jsonb_build_object('categories', \
             jsonb_build_object('sexual/minors', $2::float8)), 't', 'reject', '[]', 1)",
        )
        .bind(number)
        .bind(score)
        .execute(&self.pool)
        .await
        .unwrap();
    }

    async fn purge_now(&self) -> rt::PurgeCounts {
        rt::purge_rejected(&self.pool).await.unwrap()
    }

    async fn ticket_detail(&self, cookie: Option<&str>, number: &str) -> Value {
        let (s, _, b) = self.get(cookie, &format!("/api/tickets/{number}")).await;
        assert_eq!(s, StatusCode::OK, "{b}");
        b
    }

    async fn scalar_text(&self, sql: &str, id: &str) -> String {
        sqlx::query_scalar(sql).bind(id).fetch_one(&self.pool).await.unwrap()
    }
}

// ---- AC-009-40: what can be appealed ----

#[test]
fn ac_009_40_appealability_rule() {
    use Appealability::*;
    assert_eq!(ap::appealability(Kind::Ticket, "rejected", false, false, None), Available);
    assert_eq!(ap::appealability(Kind::Reply, "rejected", false, false, Some(0.39)), Available);
    // Fail closed from the hold band up, not only at the reject threshold.
    assert_eq!(ap::appealability(Kind::Reply, "rejected", false, false, Some(0.4)), NotAppealable);
    assert_eq!(ap::appealability(Kind::Ticket, "rejected", false, false, Some(0.84)), NotAppealable);
    assert_eq!(ap::appealability(Kind::KbRevision, "rejected", false, false, None), NotAppealable);
    for s in ["held", "pending", "published"] {
        assert_eq!(ap::appealability(Kind::Ticket, s, false, false, None), NotAppealable);
    }
    assert_eq!(ap::appealability(Kind::Ticket, "rejected", false, true, None), NotAppealable);
    assert_eq!(ap::appealability(Kind::Ticket, "rejected", true, false, None), Closed);
    assert_eq!(ap::appealability(Kind::Ticket, "rejected", false, false, Some(0.85)), NotAppealable);
    assert_eq!(ap::APPEAL_REASON_MAX_CHARS, 280);
}

#[tokio::test]
async fn ac_009_40_rejected_tickets_and_replies_are_appealable() {
    with_h(|h| async move {
        let u = h.session("u1", "Ada", &["user"]).await;
        let m = h.session("m1", "Mod", &["moderator"]).await;
        let by_worker = h.rejected_by_worker(&u).await;
        let by_moderator = h.rejected_by(&u, &m).await;
        let taken_down = held(&h, &u).await;
        h.decide(&m, "ticket", &taken_down, &json!({ "decision": "approve" })).await;
        assert_eq!(h.decide(&m, "ticket", &taken_down, &json!({ "decision": "take_down" })).await.0, StatusCode::OK);
        let r = h.reply(&u, &taken_down, "spicy-reject").await;
        h.run().await;
        assert_eq!(h.reply_status(r).await, "rejected");
        for n in [&by_worker, &by_moderator, &taken_down] {
            let (s, headers, b) = h.appeal(&u, "ticket", n, "It's satire.").await;
            assert_eq!(s, StatusCode::CREATED, "{b}");
            assert_private(&headers);
            assert_eq!(b["kind"], "ticket");
            assert_eq!(b["id"], n.as_str());
            assert_eq!(b["appeal"]["status"], "open");
            assert!(b["appeal"]["createdAt"].as_str().unwrap().ends_with('Z'));
        }
        let (s, _, b) = h.appeal(&u, "reply", &r.to_string(), "It's satire.").await;
        assert_eq!(s, StatusCode::CREATED, "{b}");
        assert_eq!(b["id"], r.to_string());
    })
    .await
}

#[tokio::test]
async fn ac_009_40_kb_revisions_held_pending_and_published_are_not() {
    with_h(|h| async move {
        let u = h.session("u1", "Ada", &["user"]).await;
        let held_n = held(&h, &u).await;
        let pending = h.file(&u, "").await;
        let published = h.file(&u, "").await;
        h.run().await;
        h.set_ticket(&pending, "pending").await;
        assert_eq!(h.appeal(&u, "kb_revision", "1", "x").await.0, StatusCode::NOT_FOUND);
        for n in [&held_n, &pending, &published] {
            let (s, _, b) = h.appeal(&u, "ticket", n, "x").await;
            assert_eq!(s, StatusCode::CONFLICT);
            assert_eq!(b["code"], "not_rejected");
            assert_eq!(b["error"], ap::NOT_REJECTED);
        }
    })
    .await
}

#[tokio::test]
async fn ac_009_40_appeals_close_when_the_text_is_due() {
    with_h(|h| async move {
        let u = h.session("u1", "Ada", &["user"]).await;
        let n = h.rejected_by_worker(&u).await;
        h.days_ago("ticket", "number", &n, 30).await;
        let (s, _, b) = h.appeal(&u, "ticket", &n, "Please.").await;
        assert_eq!(s, StatusCode::CONFLICT);
        assert_eq!(b["code"], "closed");
        assert_eq!(b["error"], ap::CLOSED);
        h.days_ago("ticket", "number", &n, 29).await;
        assert_eq!(h.appeal(&u, "ticket", &n, "Please.").await.0, StatusCode::CREATED);
    })
    .await
}

#[tokio::test]
async fn ac_009_40_sexual_minors_rejections_are_not_appealable() {
    with_h(|h| async move {
        let u = h.session("u1", "Ada", &["user"]).await;
        let n = h.rejected_by_worker(&u).await;
        h.minors_verdict(&n, 0.85).await;
        let (s, _, b) = h.appeal(&u, "ticket", &n, "Please.").await;
        assert_eq!(s, StatusCode::CONFLICT);
        assert_eq!(b["code"], "not_appealable");
        assert_eq!(b["error"], ap::NOT_APPEALABLE);
        assert_eq!(h.count("moderation_appeal").await, 0);
        assert_eq!(h.ticket_detail(Some(&u), &n).await["appeal"], json!({ "status": "not_appealable", "on": "rejection", "decidedAt": null }));
    })
    .await
}

#[tokio::test]
async fn ac_009_40_a_hold_band_minors_score_on_any_verdict_blocks_the_appeal() {
    with_h(|h| async move {
        let u = h.session("u1", "Ada", &["user"]).await;
        let n = h.rejected_by_worker(&u).await;
        // A hold-band score, then a later clean verdict: the older signal still counts.
        h.minors_verdict(&n, 0.5).await;
        h.minors_verdict(&n, 0.01).await;
        let (s, _, b) = h.appeal(&u, "ticket", &n, "Please.").await;
        assert_eq!((s, b["code"].clone()), (StatusCode::CONFLICT, json!("not_appealable")));
        assert_eq!(h.count("moderation_appeal").await, 0);
    })
    .await
}

#[tokio::test]
async fn ac_009_40_an_overturn_is_refused_when_a_minors_signal_arrives_after_filing() {
    with_h(|h| async move {
        let u = h.session("u1", "Ada", &["user"]).await;
        let m = h.session("m1", "Mod", &["moderator"]).await;
        let n = h.rejected_by_worker(&u).await;
        let (s, _, b) = h.appeal(&u, "ticket", &n, "Please.").await;
        assert!(s.is_success(), "{b}");
        let id = h.appeal_id("ticket", &n).await;
        h.minors_verdict(&n, 0.5).await;
        let (s, _, b) = h.decide_appeal(&m, &id, &json!({ "decision": "overturn" })).await;
        assert_eq!((s, b["code"].clone()), (StatusCode::CONFLICT, json!("not_appealable")));
        assert_eq!(h.ticket_status(&n).await, "rejected");
        let public: bool = sqlx::query_scalar("SELECT is_public FROM ticket WHERE number = $1")
            .bind(&n)
            .fetch_one(&h.pool)
            .await
            .unwrap();
        assert!(!public, "an overturn never publishes an item with a minors signal");
        // Upholding is still allowed, and keeps the item rejected.
        assert_eq!(h.decide_appeal(&m, &id, &json!({ "decision": "uphold" })).await.0, StatusCode::OK);
    })
    .await
}

#[tokio::test]
async fn ac_009_40_hold_band_minors_rejected_by_a_moderator_is_not_appealable() {
    with_h(|h| async move {
        let u = h.session("u1", "Ada", &["user"]).await;
        let m = h.session("m1", "Mod", &["moderator"]).await;
        let n = h.rejected_by(&u, &m).await;
        h.minors_verdict(&n, 0.5).await;
        let (s, _, b) = h.appeal(&u, "ticket", &n, "Please.").await;
        assert_eq!((s, b["code"].clone()), (StatusCode::CONFLICT, json!("not_appealable")));
        assert_eq!(h.count("moderation_appeal").await, 0);
        assert_eq!(h.ticket_detail(Some(&u), &n).await["appeal"], json!({ "status": "not_appealable", "on": "rejection", "decidedAt": null }));
    })
    .await
}

// ---- AC-009-41: filing ----

#[tokio::test]
async fn ac_009_41_checks_run_in_order_and_the_first_failure_wins() {
    with_h(|h| async move {
        let u = h.session("u1", "Ada", &["user"]).await;
        let other = h.session("u2", "Bob", &["user"]).await;
        let n = h.rejected_by_worker(&u).await;
        let path = format!("/api/moderation/items/ticket/{n}/appeal");
        let bad = b"not json".to_vec();
        // Origin before session, session before item, item before author, author before body.
        assert_eq!(h.post_raw(Some("http://evil.test"), None, &path, bad.clone()).await.0, StatusCode::FORBIDDEN);
        assert_eq!(h.post_raw(Some(ORIGIN), None, &path, bad.clone()).await.0, StatusCode::UNAUTHORIZED);
        let missing = "/api/moderation/items/ticket/INC9999999/appeal";
        assert_eq!(h.post_raw(Some(ORIGIN), Some(&u), missing, bad.clone()).await.0, StatusCode::NOT_FOUND);
        assert_eq!(h.post_raw(Some(ORIGIN), Some(&other), &path, bad.clone()).await.0, StatusCode::NOT_FOUND);
        let (s, _, b) = h.post_raw(Some(ORIGIN), Some(&u), &path, bad).await;
        assert_eq!(s, StatusCode::BAD_REQUEST, "{b}");
        // Reason before appealability.
        let published = h.file(&u, "").await;
        h.run().await;
        let (s, _, b) = h.appeal(&u, "ticket", &published, "").await;
        assert_eq!((s, b["field"].clone()), (StatusCode::BAD_REQUEST, json!("reason")));
    })
    .await
}

#[tokio::test]
async fn ac_009_41_cross_origin_or_missing_origin_is_403() {
    with_h(|h| async move {
        let u = h.session("u1", "Ada", &["user"]).await;
        let n = h.rejected_by_worker(&u).await;
        let path = format!("/api/moderation/items/ticket/{n}/appeal");
        let body = serde_json::to_vec(&json!({ "reason": "x" })).unwrap();
        for origin in [None, Some("http://evil.test")] {
            let (s, headers, _) = h.post_raw(origin, Some(&u), &path, body.clone()).await;
            assert_eq!(s, StatusCode::FORBIDDEN);
            assert_private(&headers);
        }
        assert_eq!(h.count("moderation_appeal").await, 0);
    })
    .await
}

#[tokio::test]
async fn ac_009_41_only_the_author_can_appeal() {
    with_h(|h| async move {
        let u = h.session("u1", "Ada", &["user"]).await;
        let m = h.session("m1", "Mod", &["moderator"]).await;
        let a = h.session("a1", "Adm", &["admin"]).await;
        let n = h.rejected_by_worker(&u).await;
        for c in [&m, &a] {
            let (s, _, b) = h.appeal(c, "ticket", &n, "x").await;
            assert_eq!(s, StatusCode::FORBIDDEN);
            assert_eq!(b["error"], ap::ONLY_AUTHOR);
        }
        let body = serde_json::to_vec(&json!({ "reason": "x" })).unwrap();
        let path = format!("/api/moderation/items/ticket/{n}/appeal");
        assert_eq!(h.post_raw(Some(ORIGIN), None, &path, body).await.0, StatusCode::UNAUTHORIZED);
        assert_eq!(h.count("moderation_appeal").await, 0);
    })
    .await
}

#[tokio::test]
async fn ac_009_41_unreadable_items_are_404() {
    with_h(|h| async move {
        let u = h.session("u1", "Ada", &["user"]).await;
        let other = h.session("u2", "Bob", &["user"]).await;
        let e = h.session("e1", "Emp", &["employee"]).await;
        let n = h.rejected_by_worker(&u).await;
        for c in [&other, &e] {
            assert_eq!(h.appeal(c, "ticket", &n, "x").await.0, StatusCode::NOT_FOUND);
        }
        for (kind, id) in [("ticket", "INC1"), ("reply", "0"), ("reply", "abc"), ("reply", "99999"), ("comment", "1")] {
            assert_eq!(h.appeal(&u, kind, id, "x").await.0, StatusCode::NOT_FOUND, "{kind}/{id}");
        }
    })
    .await
}

#[tokio::test]
async fn ac_009_41_reason_validation() {
    with_h(|h| async move {
        let u = h.session("u1", "Ada", &["user"]).await;
        let n = h.rejected_by_worker(&u).await;
        let long = "a".repeat(281);
        for bad in ["", "   ", long.as_str(), "bell\u{7}", "bidi \u{202E}text", "tab\there"] {
            let (s, headers, b) = h.appeal(&u, "ticket", &n, bad).await;
            assert_eq!(s, StatusCode::BAD_REQUEST, "{bad:?}");
            assert_private(&headers);
            assert_eq!(b, json!({ "error": ap::REASON_INVALID, "field": "reason" }));
        }
        assert!(ap::validate_reason(&"é".repeat(280)).is_some());
        assert_eq!(ap::validate_reason("  two\r\nlines  ").as_deref(), Some("two\nlines"));
        let (s, _, _) = h.appeal(&u, "ticket", &n, &format!("  {}  ", "é".repeat(280))).await;
        assert_eq!(s, StatusCode::CREATED);
    })
    .await
}

#[tokio::test]
async fn ac_009_41_bodies_over_4_kib_get_413() {
    with_h(|h| async move {
        let u = h.session("u1", "Ada", &["user"]).await;
        let n = h.rejected_by_worker(&u).await;
        let path = format!("/api/moderation/items/ticket/{n}/appeal");
        let big = serde_json::to_vec(&json!({ "reason": "a".repeat(5000) })).unwrap();
        assert_eq!(h.post_raw(Some(ORIGIN), Some(&u), &path, big).await.0, StatusCode::PAYLOAD_TOO_LARGE);
        for body in [json!([]), json!({ "reason": 1 }), json!({ "reason": "x", "author": "u2" }), json!({})] {
            let (s, _, b) = h.post(&u, &path, &body).await;
            assert_eq!(s, StatusCode::BAD_REQUEST, "{body}");
            assert!(b.get("field").is_none());
        }
    })
    .await
}

#[tokio::test]
async fn ac_009_41_conflict_codes() {
    with_h(|h| async move {
        let u = h.session("u1", "Ada", &["user"]).await;
        let n = h.rejected_by_worker(&u).await;
        assert_eq!(h.appeal(&u, "ticket", &n, "First.").await.0, StatusCode::CREATED);
        let (s, _, b) = h.appeal(&u, "ticket", &n, "Second.").await;
        assert_eq!(s, StatusCode::CONFLICT);
        assert_eq!(b, json!({ "error": ap::ALREADY_APPEALED, "code": "already_appealed" }));
    })
    .await
}

#[tokio::test]
async fn ac_009_41_values_are_bound_so_sql_in_a_reason_is_just_text() {
    with_h(|h| async move {
        let u = h.session("u1", "Ada", &["user"]).await;
        let n = h.rejected_by_worker(&u).await;
        let reason = "'); DROP TABLE moderation_appeal; --";
        assert_eq!(h.appeal(&u, "ticket", &n, reason).await.0, StatusCode::CREATED);
        assert_eq!(h.scalar_text("SELECT reason FROM moderation_appeal WHERE ticket_number = $1", &n).await, reason);
    })
    .await
}

#[tokio::test]
async fn ac_009_41_every_appeal_response_is_private() {
    with_h(|h| async move {
        let u = h.session("u1", "Ada", &["user"]).await;
        let n = h.rejected_by_worker(&u).await;
        for _ in 0..2 {
            assert_private(&h.appeal(&u, "ticket", &n, "x").await.1);
        }
        assert_private(&h.appeal(&u, "ticket", "INC9999999", "x").await.1);
    })
    .await
}

// ---- AC-009-42: one transaction ----

#[tokio::test]
async fn ac_009_42_appeal_rows_take_the_author_from_the_session() {
    with_h(|h| async move {
        let u = h.session("u1", "Ada", &["user"]).await;
        let n = h.rejected_by_worker(&u).await;
        assert_eq!(h.appeal(&u, "ticket", &n, "  Satire, honest.  ").await.0, StatusCode::CREATED);
        let row: (String, String, String, String, Option<i64>, bool) = sqlx::query_as(
            "SELECT a.author_subject, a.author_name, a.reason, a.status, a.appealed_decision_id, t.appeal_open \
             FROM moderation_appeal a JOIN ticket t ON t.number = a.ticket_number",
        )
        .fetch_one(&h.pool)
        .await
        .unwrap();
        assert_eq!(row, ("u1".into(), "Ada".into(), "Satire, honest.".into(), "open".into(), None, true));
    })
    .await
}

#[tokio::test]
async fn ac_009_42_concurrent_filings_give_one_201_and_one_409() {
    with_h(|h| async move {
        let u = h.session("u1", "Ada", &["user"]).await;
        let n = h.rejected_by_worker(&u).await;
        let (a, b) = tokio::join!(h.appeal(&u, "ticket", &n, "One."), h.appeal(&u, "ticket", &n, "Two."));
        let mut got = [a.0, b.0];
        got.sort();
        assert_eq!(got, [StatusCode::CREATED, StatusCode::CONFLICT]);
        assert_eq!(h.count("moderation_appeal").await, 1);
    })
    .await
}

#[tokio::test]
async fn ac_009_42_filing_and_purge_race_never_lose_an_appeal() {
    with_h(|h| async move {
        let u = h.session("u1", "Ada", &["user"]).await;
        for _ in 0..3 {
            let n = h.rejected_by_worker(&u).await;
            h.days_ago("ticket", "number", &n, 29).await;
            // Due a moment from now: the filing and the purge race on the row lock.
            sqlx::query("UPDATE ticket SET moderation_decided_at = now() - interval '30 days' + interval '50 milliseconds' WHERE number = $1")
                .bind(&n)
                .execute(&h.pool)
                .await
                .unwrap();
            tokio::time::sleep(Duration::from_millis(50)).await;
            let (filed, purged) = tokio::join!(h.appeal(&u, "ticket", &n, "Wait."), rt::purge_rejected(&h.pool));
            purged.unwrap();
            let (open, purged_at): (bool, Option<String>) =
                sqlx::query_as("SELECT appeal_open, content_purged_at::text FROM ticket WHERE number = $1")
                    .bind(&n)
                    .fetch_one(&h.pool)
                    .await
                    .unwrap();
            if filed.0 == StatusCode::CREATED {
                assert!(open && purged_at.is_none(), "an open appeal's text is never purged");
            } else {
                assert_eq!(filed.0, StatusCode::CONFLICT);
                assert!(!open);
            }
        }
    })
    .await
}

#[tokio::test]
async fn ac_009_42_logs_never_include_the_reason() {
    let captured = Captured::default();
    let writer = captured.clone();
    let subscriber = tracing_subscriber::fmt().json().with_writer(move || writer.clone()).finish();
    let _guard = crate::test_tracing::set_default(subscriber);
    let db = TestDb::create().await;
    let h = H::new(&db.url).await;
    let u = h.session("u1", "Ada", &["user"]).await;
    let m = h.session("m1", "Mod", &["moderator"]).await;
    let n = h.rejected_by_worker(&u).await;
    assert_eq!(h.appeal(&u, "ticket", &n, "SECRETREASON").await.0, StatusCode::CREATED);
    let id = h.appeal_id("ticket", &n).await;
    assert_eq!(h.decide_appeal(&m, &id, &json!({ "decision": "uphold", "note": "SECRETNOTE" })).await.0, StatusCode::OK);
    h.pool.close().await;
    drop(_guard);
    let log = String::from_utf8(captured.0.lock().unwrap().clone()).unwrap();
    assert!(!log.contains("SECRETREASON") && !log.contains("SECRETNOTE") && !log.contains("Stares"), "{log}");
    db.run(|_| async {}).await;
}

// ---- AC-009-43: storage ----

#[tokio::test]
async fn ac_009_43_migration_is_safe_to_replay() {
    with_h(|h| async move {
        sqlx::raw_sql(MIGRATION).execute(&h.pool).await.unwrap();
        sqlx::raw_sql(MIGRATION).execute(&h.pool).await.unwrap();
        let u = h.session("u1", "Ada", &["user"]).await;
        let n = h.rejected_by_worker(&u).await;
        assert_eq!(h.appeal(&u, "ticket", &n, "x").await.0, StatusCode::CREATED);
    })
    .await
}

#[tokio::test]
async fn ac_009_43_one_appeal_per_item() {
    with_h(|h| async move {
        let u = h.session("u1", "Ada", &["user"]).await;
        let n = h.rejected_by_worker(&u).await;
        assert_eq!(h.appeal(&u, "ticket", &n, "x").await.0, StatusCode::CREATED);
        let dup = sqlx::query(
            "INSERT INTO moderation_appeal (item_kind, ticket_number, author_subject, author_name, reason, status) \
             VALUES ('ticket', $1, 'u1', 'Ada', 'again', 'open')",
        )
        .bind(&n)
        .execute(&h.pool)
        .await;
        assert!(dup.is_err(), "the unique index enforces once per item");
    })
    .await
}

#[tokio::test]
async fn ac_009_43_appeal_open_only_on_unpurged_rejected_rows() {
    with_h(|h| async move {
        let u = h.session("u1", "Ada", &["user"]).await;
        let published = h.file(&u, "").await;
        h.run().await;
        let set = |n: String| {
            let pool = h.pool.clone();
            async move { sqlx::query("UPDATE ticket SET appeal_open = true WHERE number = $1").bind(n).execute(&pool).await }
        };
        assert!(set(published).await.is_err());
        let n = h.rejected_by_worker(&u).await;
        h.days_ago("ticket", "number", &n, 31).await;
        h.purge_now().await;
        assert!(set(n).await.is_err());
        let ok = h.rejected_by_worker(&u).await;
        assert!(set(ok).await.is_ok());
    })
    .await
}

#[tokio::test]
async fn ac_009_43_empty_reason_only_when_purged() {
    with_h(|h| async move {
        let u = h.session("u1", "Ada", &["user"]).await;
        let n = h.rejected_by_worker(&u).await;
        let insert = |reason: String, purged: bool| {
            let (pool, n) = (h.pool.clone(), n.clone());
            async move {
                sqlx::query(
                    "INSERT INTO moderation_appeal (item_kind, ticket_number, author_subject, author_name, reason, \
                     reason_purged_at, status) VALUES ('ticket', $1, 'u1', 'Ada', $2, CASE WHEN $3 THEN now() END, 'open')",
                )
                .bind(n)
                .bind(reason)
                .bind(purged)
                .execute(&pool)
                .await
            }
        };
        assert!(insert(String::new(), false).await.is_err());
        assert!(insert("a".repeat(281), false).await.is_err());
        assert!(insert(String::new(), true).await.is_ok());
    })
    .await
}

#[tokio::test]
async fn ac_009_43_appeal_links_the_appealed_decision() {
    with_h(|h| async move {
        let u = h.session("u1", "Ada", &["user"]).await;
        let m = h.session("m1", "Mod", &["moderator"]).await;
        let n = h.rejected_by(&u, &m).await;
        assert_eq!(h.appeal(&u, "ticket", &n, "x").await.0, StatusCode::CREATED);
        let linked: (String, String) = sqlx::query_as(
            "SELECT d.decision, d.moderator_subject FROM moderation_appeal a \
             JOIN moderation_decision d ON d.id = a.appealed_decision_id WHERE a.ticket_number = $1",
        )
        .bind(&n)
        .fetch_one(&h.pool)
        .await
        .unwrap();
        assert_eq!(linked, ("reject".into(), "m1".into()));
    })
    .await
}

// ---- AC-009-44: the Appeals list ----

#[tokio::test]
async fn ac_009_44_appeals_need_a_moderator_or_admin() {
    with_h(|h| async move {
        let u = h.session("u1", "Ada", &["user"]).await;
        let e = h.session("e1", "Emp", &["employee"]).await;
        let m = h.session("m1", "Mod", &["moderator"]).await;
        let a = h.session("a1", "Adm", &["admin"]).await;
        assert!(user(&["admin"]).can_decide_appeals() && user(&["moderator"]).can_decide_appeals());
        assert!(!user(&["employee", "user"]).can_decide_appeals());
        assert_eq!(h.get(None, "/api/moderation/appeals").await.0, StatusCode::UNAUTHORIZED);
        for c in [&u, &e] {
            let (s, _, b) = h.get(Some(c), "/api/moderation/appeals").await;
            assert_eq!(s, StatusCode::FORBIDDEN);
            assert_eq!(b["error"], ap::NEEDS_ROLE);
        }
        for c in [&m, &a] {
            assert_eq!(h.get(Some(c), "/api/moderation/appeals").await.0, StatusCode::OK);
            assert_eq!(h.get(Some(c), "/api/moderation/appeals?page=0").await.0, StatusCode::BAD_REQUEST);
        }
    })
    .await
}

#[tokio::test]
async fn ac_009_44_admin_without_moderator_still_gets_403_on_the_held_queue() {
    with_h(|h| async move {
        let u = h.session("u1", "Ada", &["user"]).await;
        let a = h.session("a1", "Adm", &["admin"]).await;
        let n = held(&h, &u).await;
        assert_eq!(h.get(Some(&a), "/api/moderation/queue").await.0, StatusCode::FORBIDDEN);
        assert_eq!(h.decide(&a, "ticket", &n, &json!({ "decision": "approve" })).await.0, StatusCode::FORBIDDEN);
    })
    .await
}

#[tokio::test]
async fn ac_009_44_open_appeals_oldest_first_with_original_decision() {
    with_h(|h| async move {
        let u = h.session("u1", "Ada", &["user"]).await;
        let m = h.session("m1", "Mod", &["moderator"]).await;
        let a = h.session("a1", "Adm", &["admin"]).await;
        let first = h.rejected_by_worker(&u).await;
        let second = h.rejected_by(&u, &m).await;
        let r = h.reply(&u, &second, "spicy-reject").await;
        h.run().await;
        h.appeal(&u, "ticket", &first, "First reason.").await;
        h.appeal(&u, "ticket", &second, "Second reason.").await;
        h.appeal(&u, "reply", &r.to_string(), "Reply reason.").await;
        let (s, headers, b) = h.get(Some(&a), "/api/moderation/appeals").await;
        assert_eq!(s, StatusCode::OK, "{b}");
        assert_private(&headers);
        assert_eq!(b["total"], 3);
        assert_eq!(b["page"], 1);
        let items = b["items"].as_array().unwrap();
        assert_eq!(items[0]["id"], first.as_str());
        assert_eq!(items[0]["reason"], "First reason.");
        assert_eq!(items[0]["authorName"], "Ada");
        assert_eq!(items[0]["original"]["by"], "classifier");
        assert_eq!(items[0]["original"]["decision"], "reject");
        assert_eq!(items[0]["original"]["moderatorName"], Value::Null);
        assert_eq!(items[0]["content"]["summary"], "Human unresponsive after 3pm");
        assert!(items[0]["verdict"].is_object());
        assert!(items[0]["appealId"].is_string());
        assert_eq!(items[1]["original"], json!({
            "by": "moderator", "decision": "reject", "moderatorName": "Mod", "note": "Too spicy.",
            "decidedAt": items[1]["original"]["decidedAt"].clone() }));
        assert_eq!(items[2]["kind"], "reply");
        assert_eq!(items[2]["ticketNumber"], second.as_str());
        assert_eq!(items[2]["content"]["ticketSummary"], "Human unresponsive after 3pm");
        let text = b.to_string();
        assert!(!text.contains("u1") && !text.contains("m1"), "no subjects: {text}");
        // Decided appeals leave the list.
        let id = items[0]["appealId"].as_str().unwrap().to_owned();
        h.decide_appeal(&a, &id, &json!({ "decision": "uphold" })).await;
        assert_eq!(h.get(Some(&a), "/api/moderation/appeals").await.2["total"], 2);
    })
    .await
}

#[tokio::test]
async fn ac_009_44_is_own_and_is_own_decision() {
    with_h(|h| async move {
        let u = h.session("u1", "Ada", &["user"]).await;
        let m = h.session("m1", "Mod", &["moderator", "user"]).await;
        let m2 = h.session("m2", "Mod Two", &["moderator"]).await;
        let n = h.rejected_by(&u, &m).await;
        h.appeal(&u, "ticket", &n, "x").await;
        let own = h.rejected_by(&m, &m2).await;
        h.appeal(&m, "ticket", &own, "y").await;
        let b = h.get(Some(&m), "/api/moderation/appeals").await.2;
        assert_eq!((b["items"][0]["isOwn"].clone(), b["items"][0]["isOwnDecision"].clone()), (json!(false), json!(true)));
        assert_eq!((b["items"][1]["isOwn"].clone(), b["items"][1]["isOwnDecision"].clone()), (json!(true), json!(false)));
        let b = h.get(Some(&m2), "/api/moderation/appeals").await.2;
        assert_eq!(b["items"][0]["isOwnDecision"], false);
        assert_eq!(b["items"][1]["isOwnDecision"], true);
    })
    .await
}

#[tokio::test]
async fn ac_009_44_every_appeals_response_is_private() {
    with_h(|h| async move {
        let u = h.session("u1", "Ada", &["user"]).await;
        let m = h.session("m1", "Mod", &["moderator"]).await;
        for (c, path) in [(None, "/api/moderation/appeals"), (Some(u.as_str()), "/api/moderation/appeals"),
                          (Some(m.as_str()), "/api/moderation/appeals"), (Some(m.as_str()), "/api/moderation/appeals?page=x")] {
            assert_private(&h.get(c, path).await.1);
        }
    })
    .await
}

// ---- AC-009-45: deciding ----

#[tokio::test]
async fn ac_009_45_checks_run_in_order_and_the_first_failure_wins() {
    with_h(|h| async move {
        let u = h.session("u1", "Ada", &["user"]).await;
        let e = h.session("e1", "Emp", &["employee"]).await;
        let m = h.session("m1", "Mod", &["moderator"]).await;
        let m2 = h.session("m2", "Mod Two", &["moderator"]).await;
        let n = h.rejected_by(&u, &m).await;
        h.appeal(&u, "ticket", &n, "x").await;
        let id = h.appeal_id("ticket", &n).await;
        let path = format!("/api/moderation/appeals/{id}/decision");
        let bad = b"nope".to_vec();
        assert_eq!(h.post_raw(Some("http://evil.test"), None, &path, bad.clone()).await.0, StatusCode::FORBIDDEN);
        assert_eq!(h.post_raw(Some(ORIGIN), None, &path, bad.clone()).await.0, StatusCode::UNAUTHORIZED);
        let (s, _, b) = h.post_raw(Some(ORIGIN), Some(&e), "/api/moderation/appeals/x/decision", bad.clone()).await;
        assert_eq!((s, b["error"].clone()), (StatusCode::FORBIDDEN, json!(ap::NEEDS_ROLE)));
        assert_eq!(h.post_raw(Some(ORIGIN), Some(&m2), "/api/moderation/appeals/999/decision", bad.clone()).await.0, StatusCode::NOT_FOUND);
        let (s, _, b) = h.post_raw(Some(ORIGIN), Some(&m), &path, bad.clone()).await;
        assert_eq!((s, b["error"].clone()), (StatusCode::FORBIDDEN, json!(ap::OWN_DECISION)));
        let big = vec![b' '; 5000];
        assert_eq!(h.post_raw(Some(ORIGIN), Some(&m2), &path, big).await.0, StatusCode::PAYLOAD_TOO_LARGE);
        assert_eq!(h.post_raw(Some(ORIGIN), Some(&m2), &path, bad).await.0, StatusCode::BAD_REQUEST);
        for (body, field) in [
            (json!({ "decision": "approve" }), "decision"),
            (json!({ "decision": "uphold", "note": "a".repeat(281) }), "note"),
        ] {
            let (s, _, b) = h.decide_appeal(&m2, &id, &body).await;
            assert_eq!((s, b["field"].clone()), (StatusCode::BAD_REQUEST, json!(field)));
        }
        assert_eq!(h.decide_appeal(&m2, &id, &json!({ "decision": "uphold", "extra": 1 })).await.0, StatusCode::BAD_REQUEST);
        assert_eq!(h.decide_appeal(&m2, &id, &json!({ "decision": "uphold" })).await.0, StatusCode::OK);
        let (s, _, b) = h.decide_appeal(&m2, &id, &json!({ "decision": "overturn" })).await;
        assert_eq!((s, b["error"].clone()), (StatusCode::CONFLICT, json!(ap::ALREADY_DECIDED)));
        assert_eq!(h.ticket_status(&n).await, "rejected");
    })
    .await
}

#[tokio::test]
async fn ac_009_45_cross_origin_or_missing_origin_is_403() {
    with_h(|h| async move {
        let u = h.session("u1", "Ada", &["user"]).await;
        let m = h.session("m1", "Mod", &["moderator"]).await;
        let n = h.rejected_by_worker(&u).await;
        h.appeal(&u, "ticket", &n, "x").await;
        let id = h.appeal_id("ticket", &n).await;
        let body = serde_json::to_vec(&json!({ "decision": "overturn" })).unwrap();
        for origin in [None, Some("http://evil.test")] {
            let (s, headers, _) =
                h.post_raw(origin, Some(&m), &format!("/api/moderation/appeals/{id}/decision"), body.clone()).await;
            assert_eq!(s, StatusCode::FORBIDDEN);
            assert_private(&headers);
        }
        assert_eq!(h.ticket_status(&n).await, "rejected");
    })
    .await
}

#[tokio::test]
async fn ac_009_45_malformed_appeal_id_is_404() {
    with_h(|h| async move {
        let m = h.session("m1", "Mod", &["moderator"]).await;
        for id in ["0", "-1", "abc", "1;DROP", "99999999999999999999", "%201"] {
            let (s, headers, _) = h.decide_appeal(&m, id, &json!({ "decision": "uphold" })).await;
            assert_eq!(s, StatusCode::NOT_FOUND, "{id}");
            assert_private(&headers);
        }
    })
    .await
}

#[tokio::test]
async fn ac_009_45_authors_cant_decide_appeals_on_their_own_content() {
    with_h(|h| async move {
        let m = h.session("m1", "Mod", &["moderator", "user"]).await;
        let n = h.rejected_by_worker(&m).await;
        h.appeal(&m, "ticket", &n, "x").await;
        let id = h.appeal_id("ticket", &n).await;
        let (s, _, b) = h.decide_appeal(&m, &id, &json!({ "decision": "overturn" })).await;
        assert_eq!((s, b["error"].clone()), (StatusCode::FORBIDDEN, json!(OWN_CONTENT)));
        assert_eq!(h.ticket_status(&n).await, "rejected");
    })
    .await
}

#[tokio::test]
async fn ac_009_45_the_original_decider_cant_decide_the_appeal() {
    with_h(|h| async move {
        let u = h.session("u1", "Ada", &["user"]).await;
        let m = h.session("m1", "Mod", &["moderator"]).await;
        let n = h.rejected_by(&u, &m).await;
        h.appeal(&u, "ticket", &n, "x").await;
        let id = h.appeal_id("ticket", &n).await;
        let (s, _, b) = h.decide_appeal(&m, &id, &json!({ "decision": "overturn" })).await;
        assert_eq!((s, b["error"].clone()), (StatusCode::FORBIDDEN, json!(ap::OWN_DECISION)));
        assert_eq!(h.count("moderation_decision").await, 1);
    })
    .await
}

#[tokio::test]
async fn ac_009_45_admins_decide_appeals() {
    with_h(|h| async move {
        let u = h.session("u1", "Ada", &["user"]).await;
        let a = h.session("a1", "Adm", &["admin"]).await;
        let n = h.rejected_by_worker(&u).await;
        h.appeal(&u, "ticket", &n, "x").await;
        let id = h.appeal_id("ticket", &n).await;
        let (s, _, b) = h.decide_appeal(&a, &id, &json!({ "decision": "overturn", "note": " Fine. " })).await;
        assert_eq!(s, StatusCode::OK, "{b}");
        assert_eq!(b, json!({ "appealId": id, "status": "overturned", "kind": "ticket", "id": n, "moderation": "published", "isPublic": true }));
    })
    .await
}

#[tokio::test]
async fn ac_009_45_every_decision_response_is_private() {
    with_h(|h| async move {
        let u = h.session("u1", "Ada", &["user"]).await;
        let m = h.session("m1", "Mod", &["moderator"]).await;
        let n = h.rejected_by_worker(&u).await;
        h.appeal(&u, "ticket", &n, "x").await;
        let id = h.appeal_id("ticket", &n).await;
        assert_private(&h.decide_appeal(&u, &id, &json!({ "decision": "uphold" })).await.1);
        assert_private(&h.decide_appeal(&m, &id, &json!({ "decision": "x" })).await.1);
        assert_private(&h.decide_appeal(&m, &id, &json!({ "decision": "uphold" })).await.1);
        assert_private(&h.decide_appeal(&m, &id, &json!({ "decision": "uphold" })).await.1);
    })
    .await
}

// ---- AC-009-46: the decision transaction ----

#[tokio::test]
async fn ac_009_46_overturn_publishes_and_makes_public() {
    with_h(|h| async move {
        let u = h.session("u1", "Ada", &["user"]).await;
        let m = h.session("m1", "Mod", &["moderator"]).await;
        let n = h.rejected_by_worker(&u).await;
        let r = h.reply(&u, &n, "spicy-reject").await;
        h.run().await;
        h.appeal(&u, "reply", &r.to_string(), "x").await;
        let id = h.appeal_id("reply", &r.to_string()).await;
        let (s, _, b) = h.decide_appeal(&m, &id, &json!({ "decision": "overturn" })).await;
        assert_eq!(s, StatusCode::OK, "{b}");
        assert_eq!(b["kind"], "reply");
        let (status, public, open): (String, bool, bool) =
            sqlx::query_as("SELECT moderation_status, is_public, appeal_open FROM ticket_reply WHERE id = $1")
                .bind(r)
                .fetch_one(&h.pool)
                .await
                .unwrap();
        assert_eq!((status.as_str(), public, open), ("published", true, false));
    })
    .await
}

#[tokio::test]
async fn ac_009_46_uphold_restarts_the_clock() {
    with_h(|h| async move {
        let u = h.session("u1", "Ada", &["user"]).await;
        let m = h.session("m1", "Mod", &["moderator"]).await;
        let n = h.rejected_by_worker(&u).await;
        h.days_ago("ticket", "number", &n, 29).await;
        h.appeal(&u, "ticket", &n, "x").await;
        let id = h.appeal_id("ticket", &n).await;
        assert_eq!(h.decide_appeal(&m, &id, &json!({ "decision": "uphold" })).await.0, StatusCode::OK);
        let (status, open, recent): (String, bool, bool) = sqlx::query_as(
            "SELECT moderation_status, appeal_open, moderation_decided_at > now() - interval '1 minute' FROM ticket WHERE number = $1",
        )
        .bind(&n)
        .fetch_one(&h.pool)
        .await
        .unwrap();
        assert_eq!((status.as_str(), open, recent), ("rejected", false, true));
        assert_eq!(h.ticket_detail(Some(&u), &n).await["appeal"]["status"], "upheld");
    })
    .await
}

#[tokio::test]
async fn ac_009_46_overturn_and_uphold_write_one_decision_row_each() {
    with_h(|h| async move {
        let u = h.session("u1", "Ada", &["user"]).await;
        let m = h.session("m1", "Mod", &["moderator"]).await;
        let a = h.rejected_by_worker(&u).await;
        let b = h.rejected_by_worker(&u).await;
        h.appeal(&u, "ticket", &a, "x").await;
        h.appeal(&u, "ticket", &b, "y").await;
        let (ia, ib) = (h.appeal_id("ticket", &a).await, h.appeal_id("ticket", &b).await);
        h.decide_appeal(&m, &ia, &json!({ "decision": "overturn" })).await;
        h.decide_appeal(&m, &ib, &json!({ "decision": "uphold", "note": "Still no." })).await;
        let rows: Vec<(String, String, Option<String>, String)> = sqlx::query_as(
            "SELECT d.ticket_number, d.decision, d.note, a.status FROM moderation_decision d \
             JOIN moderation_appeal a ON a.decision_id = d.id ORDER BY d.id",
        )
        .fetch_all(&h.pool)
        .await
        .unwrap();
        assert_eq!(rows, vec![
            (a.clone(), "appeal_overturn".into(), None, "overturned".into()),
            (b.clone(), "appeal_uphold".into(), Some("Still no.".into()), "upheld".into()),
        ]);
        assert_eq!(h.count("moderation_decision").await, 2);
    })
    .await
}

#[tokio::test]
async fn ac_009_46_decision_rows_take_the_decider_from_the_session() {
    with_h(|h| async move {
        let u = h.session("u1", "Ada", &["user"]).await;
        let m = h.session("m1", "Mod", &["moderator"]).await;
        let n = h.rejected_by_worker(&u).await;
        h.appeal(&u, "ticket", &n, "x").await;
        let id = h.appeal_id("ticket", &n).await;
        let res = h.decide_appeal(&m, &id, &json!({ "decision": "overturn", "moderatorSubject": "u9" })).await;
        assert_eq!(res.0, StatusCode::BAD_REQUEST);
        h.decide_appeal(&m, &id, &json!({ "decision": "overturn" })).await;
        let (subject, name, hash, verdict): (String, String, String, Option<i64>) = sqlx::query_as(
            "SELECT moderator_subject, moderator_name, content_sha256, verdict_id FROM moderation_decision",
        )
        .fetch_one(&h.pool)
        .await
        .unwrap();
        assert_eq!((subject.as_str(), name.as_str()), ("m1", "Mod"));
        let text = ticket_text("Human unresponsive after 3pm", "Stares at the monitor. spicy-reject", "Dave", "Senior Engineer");
        assert_eq!(hash, sha256_hex(&text));
        assert!(verdict.is_some());
    })
    .await
}

#[tokio::test]
async fn ac_009_46_concurrent_decisions_give_one_200_and_one_409() {
    with_h(|h| async move {
        let u = h.session("u1", "Ada", &["user"]).await;
        let m = h.session("m1", "Mod", &["moderator"]).await;
        let a = h.session("a1", "Adm", &["admin"]).await;
        let n = h.rejected_by_worker(&u).await;
        h.appeal(&u, "ticket", &n, "x").await;
        let id = h.appeal_id("ticket", &n).await;
        let (overturn_body, uphold_body) = (json!({ "decision": "overturn" }), json!({ "decision": "uphold" }));
        let (x, y) = tokio::join!(
            h.decide_appeal(&m, &id, &overturn_body),
            h.decide_appeal(&a, &id, &uphold_body)
        );
        let mut got = [x.0, y.0];
        got.sort();
        assert_eq!(got, [StatusCode::OK, StatusCode::CONFLICT]);
        assert_eq!(h.count("moderation_decision").await, 1);
    })
    .await
}

// ---- Modified AC-009-5 and AC-009-13 ----

#[tokio::test]
async fn ac_009_5_overturn_is_the_only_way_out_of_rejected() {
    with_h(|h| async move {
        let u = h.session("u1", "Ada", &["user"]).await;
        let m = h.session("m1", "Mod", &["moderator"]).await;
        let n = h.rejected_by_worker(&u).await;
        for d in ["approve", "make_public", "take_down"] {
            assert_eq!(h.decide(&m, "ticket", &n, &json!({ "decision": d })).await.0, StatusCode::CONFLICT);
        }
        h.appeal(&u, "ticket", &n, "x").await;
        let id = h.appeal_id("ticket", &n).await;
        h.decide_appeal(&m, &id, &json!({ "decision": "overturn" })).await;
        assert_eq!(h.ticket_status(&n).await, "published");
    })
    .await
}

#[tokio::test]
async fn ac_009_13_appeal_decisions_are_eval_labels() {
    with_h(|h| async move {
        let u = h.session("u1", "Ada", &["user"]).await;
        let m = h.session("m1", "Mod", &["moderator"]).await;
        let n = h.rejected_by_worker(&u).await;
        h.appeal(&u, "ticket", &n, "x").await;
        let id = h.appeal_id("ticket", &n).await;
        h.decide_appeal(&m, &id, &json!({ "decision": "uphold" })).await;
        let bad = sqlx::query(
            "INSERT INTO moderation_decision (item_kind, ticket_number, content_sha256, moderator_subject, moderator_name, decision) \
             VALUES ('ticket', $1, repeat('a', 64), 'm1', 'Mod', 'appeal_maybe')",
        )
        .bind(&n)
        .execute(&h.pool)
        .await;
        assert!(bad.is_err());
        let d: String = sqlx::query_scalar("SELECT decision FROM moderation_decision").fetch_one(&h.pool).await.unwrap();
        assert_eq!(d, "appeal_uphold");
    })
    .await
}

// ---- AC-009-47 and the modified AC-009-31, -34 and -37: retention ----

#[tokio::test]
async fn ac_009_31_open_appeals_are_never_purged() {
    with_h(|h| async move {
        let u = h.session("u1", "Ada", &["user"]).await;
        let n = h.rejected_by_worker(&u).await;
        h.appeal(&u, "ticket", &n, "x").await;
        h.days_ago("ticket", "number", &n, 400).await;
        assert_eq!(h.purge_now().await.tickets, 0);
        assert_eq!(h.scalar_text("SELECT summary FROM ticket WHERE number = $1", &n).await, "Human unresponsive after 3pm");
    })
    .await
}

#[tokio::test]
async fn ac_009_37_open_appeals_are_never_masked() {
    with_h(|h| async move {
        let u = h.session("u1", "Ada", &["user"]).await;
        let n = h.rejected_by_worker(&u).await;
        h.appeal(&u, "ticket", &n, "x").await;
        h.days_ago("ticket", "number", &n, 40).await;
        let b = h.ticket_detail(Some(&u), &n).await;
        assert_eq!(b["contentDeleted"], false);
        assert_eq!(b["summary"], "Human unresponsive after 3pm");
        assert!(rt::content_deleted_sql("moderation_status", true).contains("NOT appeal_open"));
        assert!(!rt::content_deleted_sql("r.status", false).contains("appeal_open"));
        assert!(rt::content_deleted_sql("t.moderation_status", true).contains("NOT t.appeal_open"));
    })
    .await
}

#[tokio::test]
async fn ac_009_47_purge_deletes_upheld_appeal_reasons() {
    with_h(|h| async move {
        let u = h.session("u1", "Ada", &["user"]).await;
        let m = h.session("m1", "Mod", &["moderator"]).await;
        let n = h.rejected_by_worker(&u).await;
        h.appeal(&u, "ticket", &n, "SECRETREASON").await;
        let id = h.appeal_id("ticket", &n).await;
        h.decide_appeal(&m, &id, &json!({ "decision": "uphold" })).await;
        h.days_ago("ticket", "number", &n, 29).await;
        assert_eq!(h.purge_now().await.appeals, 0);
        h.days_ago("ticket", "number", &n, 30).await;
        let c = h.purge_now().await;
        assert_eq!((c.tickets, c.appeals), (1, 1));
        let (reason, purged): (String, bool) =
            sqlx::query_as("SELECT reason, reason_purged_at IS NOT NULL FROM moderation_appeal").fetch_one(&h.pool).await.unwrap();
        assert_eq!((reason.as_str(), purged), ("", true));
        assert_eq!(h.purge_now().await, rt::PurgeCounts::default());
        assert_eq!(h.get(Some(&m), "/api/moderation/appeals").await.2["total"], 0);
    })
    .await
}

#[tokio::test]
async fn ac_009_47_overturned_appeal_reasons_are_kept() {
    with_h(|h| async move {
        let u = h.session("u1", "Ada", &["user"]).await;
        let m = h.session("m1", "Mod", &["moderator"]).await;
        let n = h.rejected_by_worker(&u).await;
        h.appeal(&u, "ticket", &n, "Keep me.").await;
        let id = h.appeal_id("ticket", &n).await;
        h.decide_appeal(&m, &id, &json!({ "decision": "overturn" })).await;
        h.days_ago("ticket", "number", &n, 400).await;
        assert_eq!(h.purge_now().await, rt::PurgeCounts::default());
        assert_eq!(h.scalar_text("SELECT reason FROM moderation_appeal WHERE ticket_number = $1", &n).await, "Keep me.");
    })
    .await
}

// ---- AC-009-48: what the author sees ----

#[tokio::test]
async fn ac_009_48_author_sees_each_appeal_status() {
    with_h(|h| async move {
        let u = h.session("u1", "Ada", &["user"]).await;
        let m = h.session("m1", "Mod", &["moderator"]).await;
        let published = h.file(&u, "").await;
        h.run().await;
        assert_eq!(h.ticket_detail(Some(&u), &published).await["appeal"], Value::Null);
        let n = h.rejected_by_worker(&u).await;
        let r = h.reply(&u, &published, "spicy-reject").await;
        h.run().await;
        let a = |status: &str| json!({ "status": status, "on": "rejection", "decidedAt": null });
        assert_eq!(h.ticket_detail(Some(&u), &n).await["appeal"], a("available"));
        let b = h.ticket_detail(Some(&u), &published).await;
        let reply = b["replies"].as_array().unwrap().iter().find(|x| x["id"] == r).unwrap().clone();
        assert_eq!(reply["appeal"], a("available"));
        h.appeal(&u, "ticket", &n, "x").await;
        assert_eq!(h.ticket_detail(Some(&u), &n).await["appeal"], a("open"));
        let id = h.appeal_id("ticket", &n).await;
        h.decide_appeal(&m, &id, &json!({ "decision": "uphold" })).await;
        let up = h.ticket_detail(Some(&u), &n).await["appeal"].clone();
        assert_eq!(up["status"], "upheld");
        assert!(up["decidedAt"].as_str().unwrap().ends_with('Z'));
        h.appeal(&u, "reply", &r.to_string(), "y").await;
        let rid = h.appeal_id("reply", &r.to_string()).await;
        h.decide_appeal(&m, &rid, &json!({ "decision": "overturn" })).await;
        let b = h.ticket_detail(Some(&u), &published).await;
        let reply = b["replies"].as_array().unwrap().iter().find(|x| x["id"] == r).unwrap().clone();
        assert_eq!(reply["appeal"]["status"], "overturned");
        let closed = h.rejected_by_worker(&u).await;
        h.days_ago("ticket", "number", &closed, 31).await;
        assert_eq!(h.ticket_detail(Some(&u), &closed).await["appeal"], a("closed"));
    })
    .await
}

#[tokio::test]
async fn ac_009_48_appeal_is_null_for_everyone_but_the_author() {
    with_h(|h| async move {
        let u = h.session("u1", "Ada", &["user"]).await;
        let m = h.session("m1", "Mod", &["moderator"]).await;
        let a = h.session("a1", "Adm", &["admin"]).await;
        let n = h.rejected_by_worker(&u).await;
        h.appeal(&u, "ticket", &n, "x").await;
        for c in [&m, &a] {
            assert_eq!(h.ticket_detail(Some(c), &n).await["appeal"], Value::Null);
        }
        // A published ticket with the author's rejected reply: other readers get null on the reply.
        let p = h.file(&u, "").await;
        h.run().await;
        let r = h.reply(&u, &p, "spicy-reject").await;
        h.run().await;
        let b = h.ticket_detail(Some(&m), &p).await;
        let reply = b["replies"].as_array().unwrap().iter().find(|x| x["id"] == r).unwrap().clone();
        assert_eq!(reply["appeal"], Value::Null);
    })
    .await
}

#[tokio::test]
async fn ac_009_48_author_never_sees_reason_or_notes() {
    with_h(|h| async move {
        let u = h.session("u1", "Ada", &["user"]).await;
        let m = h.session("m1", "Mod", &["moderator"]).await;
        let m2 = h.session("m2", "Mod Two", &["moderator"]).await;
        let n = held(&h, &u).await;
        h.decide(&m, "ticket", &n, &json!({ "decision": "reject", "note": "SECRETNOTE1" })).await;
        h.appeal(&u, "ticket", &n, "SECRETREASON").await;
        let id = h.appeal_id("ticket", &n).await;
        h.decide_appeal(&m2, &id, &json!({ "decision": "uphold", "note": "SECRETNOTE2" })).await;
        let text = h.ticket_detail(Some(&u), &n).await.to_string();
        assert!(!text.contains("SECRET"), "{text}");
    })
    .await
}

// ---- CHG-044 (AC-006-101) ----

#[tokio::test]
async fn ac_006_101_overturn_leaves_a_note_private() {
    with_h(|h| async move {
        let u = h.session("u1", "Ada", &["user"]).await;
        let e = h.session("e1", "Agent", &["employee"]).await;
        let m = h.session("m1", "Mod", &["moderator"]).await;
        let n = h.file(&u, "").await;
        h.run().await;
        let (s, _, r) = h.post(&e, &format!("/api/tickets/{n}/notes"), &json!({ "body": "spicy-reject" })).await;
        assert_eq!(s, StatusCode::CREATED, "{r}");
        let note = r["id"].as_i64().unwrap();
        h.run().await;
        let (s, _, b) = h.appeal(&e, "reply", &note.to_string(), "It's satire.").await;
        assert_eq!(s, StatusCode::CREATED, "{b}");
        let id = h.appeal_id("reply", &note.to_string()).await;
        let (s, _, b) = h.decide_appeal(&m, &id, &json!({ "decision": "overturn" })).await;
        assert_eq!(s, StatusCode::OK, "{b}");
        assert_eq!((b["moderation"].as_str(), b["isPublic"].as_bool()), (Some("published"), Some(false)));
        let (status, public): (String, bool) =
            sqlx::query_as("SELECT moderation_status, is_public FROM ticket_reply WHERE id = $1")
                .bind(note)
                .fetch_one(&h.pool)
                .await
                .unwrap();
        assert_eq!((status.as_str(), public), ("published", false));
    })
    .await
}

// ---- Issue #125 (AC-006-99) ----

#[tokio::test]
async fn ac_006_99_appeal_route_is_404_for_requester_on_a_note() {
    with_h(|h| async move {
        // The requester also holds `employee`, so `can_read` alone would pass for a published note (issue #125).
        let u = h.session("u1", "Ada", &["user", "employee"]).await;
        let e = h.session("e1", "Agent", &["employee"]).await;
        let e2 = h.session("e2", "Agent Two", &["employee"]).await;
        let m = h.session("m1", "Mod", &["moderator"]).await;
        let n = h.file(&u, "").await;
        h.run().await;
        let (s, _, r) = h.post(&e, &format!("/api/tickets/{n}/notes"), &json!({ "body": "Checked the logs." })).await;
        assert_eq!(s, StatusCode::CREATED, "{r}");
        let note = r["id"].as_i64().unwrap().to_string();
        h.run().await;
        let status: String = sqlx::query_scalar("SELECT moderation_status FROM ticket_reply WHERE id = $1::bigint")
            .bind(&note)
            .fetch_one(&h.pool)
            .await
            .unwrap();
        assert_eq!(status, "published");
        // The requester gets the same 404 as for a reply that doesn't exist, so nothing reveals the note.
        let missing = h.appeal(&u, "reply", "999999999", "x").await;
        assert_eq!(missing.0, StatusCode::NOT_FOUND);
        let (s, _, b) = h.appeal(&u, "reply", &note, "x").await;
        assert_eq!((s, &b), (StatusCode::NOT_FOUND, &missing.2));
        // Readers of notes who didn't write it still get the author-only 403.
        for c in [&e2, &m] {
            let (s, _, b) = h.appeal(c, "reply", &note, "x").await;
            assert_eq!(s, StatusCode::FORBIDDEN, "{b}");
            assert_eq!(b["error"], ap::ONLY_AUTHOR);
        }
        // Its author passes the read check and reaches the next rule (the note isn't rejected).
        let (s, _, b) = h.appeal(&e, "reply", &note, "x").await;
        assert_eq!((s, b["code"].as_str()), (StatusCode::CONFLICT, Some("not_rejected")), "{b}");
        assert_eq!(h.count("moderation_appeal").await, 0);
    })
    .await
}
