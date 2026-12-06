//! CHG-022: the public flag, Make Public and Take Down, and the read rule (AC-009-25 to AC-009-30).

use super::*;

const MIGRATION: &str = include_str!("../../../migrations/20261208000001_public_tickets.sql");

/// A classifier that isn't the fake: every item is clean (AC-009-26).
struct RealBackend;

impl Classifier for RealBackend {
    fn classify<'a>(&'a self, _input: &'a ClassifyInput) -> BoxFuture<'a, Result<Verdict, ClassifyError>> {
        Box::pin(async move {
            Ok(Verdict { backend: "test-real".into(), model: "m".into(), rubric_version: "r".into(), scores: clean(), usage: None })
        })
    }
}

impl H {
    async fn ticket_public(&self, number: &str) -> bool {
        sqlx::query_scalar("SELECT is_public FROM ticket WHERE number = $1").bind(number).fetch_one(&self.pool).await.unwrap()
    }

    async fn reply_public(&self, id: i64) -> bool {
        sqlx::query_scalar("SELECT is_public FROM ticket_reply WHERE id = $1").bind(id).fetch_one(&self.pool).await.unwrap()
    }

    /// Files a plain ticket and lets the fake publish it to the staff audience.
    async fn staff_only(&self, author: &str) -> String {
        let n = self.file(author, "").await;
        self.run().await;
        assert_eq!((self.ticket_status(&n).await, self.ticket_public(&n).await), ("published".into(), false));
        n
    }

    async fn decisions(&self, decision: &str) -> i64 {
        sqlx::query_scalar("SELECT count(*) FROM moderation_decision WHERE decision = $1")
            .bind(decision)
            .fetch_one(&self.pool)
            .await
            .unwrap()
    }
}

fn who(subject: &str, roles: &[&str]) -> CurrentUser {
    CurrentUser { subject: subject.into(), name: "N".into(), email: "n@x".into(), roles: roles.iter().map(|r| r.to_string()).collect(), ..Default::default() }
}

// ---- AC-009-25 ----

#[tokio::test]
async fn ac_009_25_backfill_makes_only_approved_items_public() {
    with_h(|h| async move {
        let u = h.session("u1", "Ada", &["user"]).await;
        let m = h.session("m1", "Mod", &["moderator"]).await;
        let approved = held(&h, &u).await;
        h.decide(&m, "ticket", &approved, &json!({ "decision": "approve" })).await;
        let faked = h.staff_only(&u).await;
        let reply = h.reply(&u, &approved, "spicy-hold").await;
        h.run().await;
        h.decide(&m, "reply", &reply.to_string(), &json!({ "decision": "approve" })).await;
        // Pretend these were approved before the column existed.
        sqlx::query("UPDATE ticket SET is_public = false").execute(&h.pool).await.unwrap();
        sqlx::query("UPDATE ticket_reply SET is_public = false").execute(&h.pool).await.unwrap();
        sqlx::raw_sql(MIGRATION).execute(&h.pool).await.unwrap();
        assert!(h.ticket_public(&approved).await);
        assert!(h.reply_public(reply).await);
        assert!(!h.ticket_public(&faked).await, "fake-published stays staff only");
    })
    .await
}

#[tokio::test]
async fn ac_009_25_is_public_requires_published() {
    with_h(|h| async move {
        let u = h.session("u1", "Ada", &["user"]).await;
        let n = h.file(&u, "").await;
        for status in ["pending", "held", "rejected"] {
            h.set_ticket(&n, status).await;
            let r = sqlx::query("UPDATE ticket SET is_public = true WHERE number = $1").bind(&n).execute(&h.pool).await;
            assert!(r.is_err(), "{status}");
        }
        let r = h.reply(&u, &n, "hello").await;
        let res = sqlx::query("UPDATE ticket_reply SET is_public = true WHERE id = $1").bind(r).execute(&h.pool).await;
        assert!(res.is_err(), "pending reply");
    })
    .await
}

#[tokio::test]
async fn ac_009_25_migration_replay_changes_nothing() {
    with_h(|h| async move {
        let u = h.session("u1", "Ada", &["user"]).await;
        let n = h.staff_only(&u).await;
        for _ in 0..2 {
            sqlx::raw_sql(MIGRATION).execute(&h.pool).await.unwrap();
        }
        assert!(!h.ticket_public(&n).await);
        let checks: i64 = sqlx::query_scalar(
            "SELECT count(*) FROM pg_constraint WHERE conname IN ('ticket_is_public_published_check', \
             'ticket_reply_is_public_published_check', 'moderation_decision_decision_check') \
             AND connamespace = current_schema()::regnamespace",
        )
        .fetch_one(&h.pool)
        .await
        .unwrap();
        assert_eq!(checks, 3);
    })
    .await
}

#[tokio::test]
async fn ac_009_25_new_items_are_never_public_whatever_the_body_says() {
    with_h(|h| async move {
        let u = h.session("u1", "Ada", &["user"]).await;
        let body = json!({
            "type": "incident",
            "affectedHuman": { "name": "Dave", "role": "Engineer", "tenureYears": 1 },
            "summary": "Human unresponsive",
            "description": "Stares at the monitor.",
            "impact": "high",
            "urgency": "medium",
            "isPublic": true,
        });
        assert_eq!(h.post(&u, "/api/tickets", &body).await.0, StatusCode::BAD_REQUEST);
        let n = h.file(&u, "").await;
        assert!(!h.ticket_public(&n).await);
        let (s, _, _) = h.post(&u, &format!("/api/tickets/{n}/replies"), &json!({ "body": "hi", "isPublic": true })).await;
        assert_eq!(s, StatusCode::BAD_REQUEST);
        assert_eq!(h.count("ticket_reply").await, 0);
    })
    .await
}

// ---- AC-009-26 ----

#[test]
fn ac_009_26_public_on_publish_is_false_only_for_fake() {
    let mut v = verdict(clean());
    v.backend = "fake".into();
    assert!(!super::super::policy::public_on_publish(&v));
    v.backend = "test-real".into();
    assert!(super::super::policy::public_on_publish(&v));
}

#[tokio::test]
async fn ac_009_26_fake_publish_is_not_public() {
    with_h(|h| async move {
        let u = h.session("u1", "Ada", &["user"]).await;
        let n = h.staff_only(&u).await;
        let r = h.reply(&u, &n, "plain reply").await;
        h.run().await;
        assert_eq!((h.reply_status(r).await, h.reply_public(r).await), ("published".into(), false));
    })
    .await
}

#[tokio::test]
async fn ac_009_26_real_backend_publish_is_public() {
    with_h(|h| async move {
        let u = h.session("u1", "Ada", &["user"]).await;
        let n = h.file(&u, "").await;
        run_once(&h.pool, Some(&RealBackend), T).await;
        assert_eq!((h.ticket_status(&n).await, h.ticket_public(&n).await), ("published".into(), true));
        let r = h.reply(&u, &n, "plain reply").await;
        run_once(&h.pool, Some(&RealBackend), T).await;
        assert!(h.reply_public(r).await);
    })
    .await
}

#[tokio::test]
async fn ac_009_26_hold_and_reject_never_set_public() {
    with_h(|h| async move {
        let u = h.session("u1", "Ada", &["user"]).await;
        let hold = h.file(&u, "spicy-hold").await;
        let reject = h.file(&u, "spicy-reject").await;
        h.run().await;
        assert_eq!((h.ticket_status(&hold).await, h.ticket_public(&hold).await), ("held".into(), false));
        assert_eq!((h.ticket_status(&reject).await, h.ticket_public(&reject).await), ("rejected".into(), false));
    })
    .await
}

// ---- AC-009-27 ----

#[tokio::test]
async fn ac_009_27_approving_a_ticket_or_reply_makes_it_public() {
    with_h(|h| async move {
        let u = h.session("u1", "Ada", &["user"]).await;
        let m = h.session("m1", "Mod", &["moderator"]).await;
        let n = held(&h, &u).await;
        let (s, _, b) = h.decide(&m, "ticket", &n, &json!({ "decision": "approve" })).await;
        assert_eq!((s, b["isPublic"].as_bool()), (StatusCode::OK, Some(true)));
        assert!(h.ticket_public(&n).await);
        let r = h.reply(&u, &n, "spicy-hold").await;
        h.run().await;
        h.decide(&m, "reply", &r.to_string(), &json!({ "decision": "approve" })).await;
        assert!(h.reply_public(r).await);
    })
    .await
}

// ---- AC-009-28 ----

#[tokio::test]
async fn ac_009_28_make_public_sets_the_flag() {
    with_h(|h| async move {
        let u = h.session("u1", "Ada", &["user"]).await;
        let m = h.session("m1", "Mod", &["moderator"]).await;
        let n = h.staff_only(&u).await;
        assert_eq!(h.get(None, &format!("/api/tickets/{n}")).await.0, StatusCode::NOT_FOUND);
        let (s, headers, b) = h.decide(&m, "ticket", &n, &json!({ "decision": "make_public" })).await;
        assert_eq!(s, StatusCode::OK, "{b}");
        assert_private(&headers);
        assert_eq!(b, json!({ "kind": "ticket", "id": n, "moderation": "published", "isPublic": true }));
        assert_eq!(h.get(None, &format!("/api/tickets/{n}")).await.0, StatusCode::OK);
        let r = h.reply(&u, &n, "plain reply").await;
        h.run().await;
        let (s, _, b) = h.decide(&m, "reply", &r.to_string(), &json!({ "decision": "make_public" })).await;
        assert_eq!((s, b["isPublic"].as_bool()), (StatusCode::OK, Some(true)));
        assert!(h.reply_public(r).await);
    })
    .await
}

#[tokio::test]
async fn ac_009_28_take_down_hides_a_public_ticket() {
    with_h(|h| async move {
        let u = h.session("u1", "Ada", &["user"]).await;
        let m = h.session("m1", "Mod", &["moderator"]).await;
        let e = h.session("e1", "E", &["employee"]).await;
        let n = held(&h, &u).await;
        h.decide(&m, "ticket", &n, &json!({ "decision": "approve" })).await;
        let (s, _, b) = h.decide(&m, "ticket", &n, &json!({ "decision": "take_down", "note": "Real name." })).await;
        assert_eq!(s, StatusCode::OK, "{b}");
        assert_eq!(b, json!({ "kind": "ticket", "id": n, "moderation": "rejected", "isPublic": false }));
        assert_eq!((h.ticket_status(&n).await, h.ticket_public(&n).await), ("rejected".into(), false));
        let path = format!("/api/tickets/{n}");
        assert_eq!(h.get(None, &path).await.0, StatusCode::NOT_FOUND);
        assert_eq!(h.get(Some(&e), &path).await.0, StatusCode::NOT_FOUND);
        assert_eq!(h.get(Some(&u), &path).await.2["moderation"], "rejected");
        assert_eq!(h.get(Some(&m), &path).await.0, StatusCode::OK);
    })
    .await
}

#[tokio::test]
async fn ac_009_28_take_down_works_on_staff_only_items() {
    with_h(|h| async move {
        let u = h.session("u1", "Ada", &["user"]).await;
        let m = h.session("m1", "Mod", &["moderator"]).await;
        let n = h.staff_only(&u).await;
        let r = h.reply(&u, &n, "plain").await;
        h.run().await;
        assert_eq!(h.decide(&m, "reply", &r.to_string(), &json!({ "decision": "take_down" })).await.0, StatusCode::OK);
        assert_eq!(h.reply_status(r).await, "rejected");
        assert_eq!(h.decide(&m, "ticket", &n, &json!({ "decision": "take_down" })).await.0, StatusCode::OK);
        assert_eq!(h.ticket_status(&n).await, "rejected");
    })
    .await
}

#[tokio::test]
async fn ac_009_28_wrong_state_is_409_and_writes_nothing() {
    with_h(|h| async move {
        let u = h.session("u1", "Ada", &["user"]).await;
        let m = h.session("m1", "Mod", &["moderator"]).await;
        let held_n = held(&h, &u).await;
        let public = held(&h, &u).await;
        h.decide(&m, "ticket", &public, &json!({ "decision": "approve" })).await;
        let before = h.count("moderation_decision").await;
        for (n, decision) in [(&held_n, "make_public"), (&held_n, "take_down"), (&public, "make_public")] {
            let (s, headers, b) = h.decide(&m, "ticket", n, &json!({ "decision": decision })).await;
            assert_eq!(s, StatusCode::CONFLICT, "{n} {decision}");
            assert_private(&headers);
            assert_eq!(b["error"], CHANGED);
        }
        let (s, _, b) = h.decide(&m, "ticket", &public, &json!({ "decision": "approve" })).await;
        assert_eq!((s, b["error"].as_str()), (StatusCode::CONFLICT, Some(ALREADY_REVIEWED)));
        assert_eq!(h.count("moderation_decision").await, before);
        assert_eq!(h.ticket_status(&held_n).await, "held");
        assert!(h.ticket_public(&public).await);
    })
    .await
}

#[tokio::test]
async fn ac_009_28_make_public_and_take_down_need_a_moderator() {
    with_h(|h| async move {
        let u = h.session("u1", "Ada", &["user"]).await;
        let e = h.session("e1", "E", &["employee"]).await;
        let a = h.session("a1", "Admin", &["admin"]).await;
        let n = h.staff_only(&u).await;
        for decision in ["make_public", "take_down"] {
            let body = json!({ "decision": decision });
            for cookie in [&u, &e, &a] {
                assert_eq!(h.decide(cookie, "ticket", &n, &body).await.0, StatusCode::FORBIDDEN, "{decision}");
            }
            let path = format!("/api/moderation/items/ticket/{n}/decision");
            let s = h.post_raw(Some(ORIGIN), None, &path, serde_json::to_vec(&body).unwrap()).await.0;
            assert_eq!(s, StatusCode::UNAUTHORIZED);
        }
        assert!(!h.ticket_public(&n).await);
        assert_eq!(h.count("moderation_decision").await, 0);
    })
    .await
}

#[tokio::test]
async fn ac_009_28_cross_origin_make_public_or_take_down_is_403() {
    with_h(|h| async move {
        let u = h.session("u1", "Ada", &["user"]).await;
        let m = h.session("m1", "Mod", &["moderator"]).await;
        let n = h.staff_only(&u).await;
        let path = format!("/api/moderation/items/ticket/{n}/decision");
        for decision in ["make_public", "take_down"] {
            let body = serde_json::to_vec(&json!({ "decision": decision })).unwrap();
            for origin in [Some("https://evil.example"), None] {
                assert_eq!(h.post_raw(origin, Some(&m), &path, body.clone()).await.0, StatusCode::FORBIDDEN);
            }
        }
        assert_eq!(h.count("moderation_decision").await, 0);
    })
    .await
}

#[tokio::test]
async fn ac_009_28_moderators_cant_act_on_their_own_content() {
    with_h(|h| async move {
        let m = h.session("m1", "Mod", &["moderator", "user"]).await;
        let n = h.staff_only(&m).await;
        for decision in ["make_public", "take_down"] {
            let (s, _, b) = h.decide(&m, "ticket", &n, &json!({ "decision": decision })).await;
            assert_eq!((s, b["error"].as_str()), (StatusCode::FORBIDDEN, Some(OWN_CONTENT)));
        }
    })
    .await
}

#[test]
fn ac_009_28_decisions_by_kind() {
    let body = |d: &str| DecisionBody { decision: d.into(), note: None };
    for d in ["approve", "reject", "make_public", "take_down"] {
        assert_eq!(validate_decision(&body(d), Kind::Ticket).unwrap().0, d);
        assert_eq!(validate_decision(&body(d), Kind::Reply).unwrap().0, d);
    }
    for d in ["make_public", "take_down", "publish"] {
        assert_eq!(validate_decision(&body(d), Kind::KbRevision).unwrap_err().0, "decision");
    }
    assert_eq!(validate_decision(&body("publish"), Kind::Ticket).unwrap_err().0, "decision");
}

// ---- AC-009-29 ----

#[tokio::test]
async fn ac_009_29_actions_record_a_decision_row_from_the_session() {
    with_h(|h| async move {
        let u = h.session("u1", "Ada", &["user"]).await;
        let m = h.session("m1", "Mod Name", &["moderator"]).await;
        let n = h.staff_only(&u).await;
        h.decide(&m, "ticket", &n, &json!({ "decision": "make_public", "note": "  Fine.  " })).await;
        h.decide(&m, "ticket", &n, &json!({ "decision": "take_down" })).await;
        let rows: Vec<(String, String, String, Option<String>, bool, String)> = sqlx::query_as(
            "SELECT moderator_subject, moderator_name, decision, note, verdict_id IS NOT NULL, content_sha256 \
             FROM moderation_decision WHERE ticket_number = $1 ORDER BY id",
        )
        .bind(&n)
        .fetch_all(&h.pool)
        .await
        .unwrap();
        assert_eq!(rows.len(), 2);
        assert_eq!((rows[0].0.as_str(), rows[0].1.as_str(), rows[0].2.as_str()), ("m1", "Mod Name", "make_public"));
        assert_eq!(rows[0].3.as_deref(), Some("Fine."));
        assert!(rows[0].4, "the latest verdict is linked");
        assert_eq!(rows[0].5.len(), 64);
        assert_eq!((rows[1].2.as_str(), rows[1].3.as_deref()), ("take_down", None));
    })
    .await
}

#[tokio::test]
async fn ac_009_29_concurrent_actions_give_one_200_and_one_409() {
    with_h(|h| async move {
        let u = h.session("u1", "Ada", &["user"]).await;
        let m1 = h.session("m1", "Mod", &["moderator"]).await;
        let m2 = h.session("m2", "Mod 2", &["moderator"]).await;
        for decision in ["make_public", "take_down"] {
            let n = h.staff_only(&u).await;
            let body = json!({ "decision": decision });
            let (a, b) = tokio::join!(h.decide(&m1, "ticket", &n, &body), h.decide(&m2, "ticket", &n, &body));
            let mut codes = [a.0, b.0];
            codes.sort();
            assert_eq!(codes, [StatusCode::OK, StatusCode::CONFLICT], "{decision}");
            assert_eq!(h.decisions(decision).await, 1);
            sqlx::query("DELETE FROM moderation_decision").execute(&h.pool).await.unwrap();
        }
    })
    .await
}

// ---- AC-009-30 ----

#[test]
fn ac_009_30_can_read_covers_every_role_status_and_flag() {
    let statuses = ["pending", "held", "rejected", "published"];
    for status in statuses {
        let public = status == "published";
        assert!(can_read(None, "a", status, public) == public, "signed out sees only public: {status}");
        assert!(!can_read(None, "a", status, false), "signed out {status}");
        for (roles, sees_all, sees_published) in [
            (&[][..], false, false),
            (&["user"][..], false, false),
            (&["employee"][..], false, true),
            (&["moderator"][..], true, true),
            (&["admin"][..], true, true),
        ] {
            let u = who("v", roles);
            assert!(can_read(Some(&u), "v", status, false), "the author always reads: {roles:?} {status}");
            let expected = sees_all || (status == "published" && sees_published);
            assert_eq!(can_read(Some(&u), "a", status, false), expected, "{roles:?} {status}");
            if public {
                assert!(can_read(Some(&u), "a", status, true), "anyone reads public: {roles:?}");
            }
        }
    }
}

#[test]
fn ac_009_30_shows_author_name_only_to_author_moderators_and_admins() {
    assert!(!shows_author_name(None, "a"));
    for (roles, staff) in [
        (&[][..], false),
        (&["user"][..], false),
        // CHG-032: Agents are open sign-up, so they no longer see names (Q378).
        (&["employee"][..], false),
        (&["user", "employee"][..], false),
        (&["moderator"][..], true),
        (&["admin"][..], true),
    ] {
        assert!(shows_author_name(Some(&who("a", roles)), "a"), "the author: {roles:?}");
        assert_eq!(shows_author_name(Some(&who("v", roles)), "a"), staff, "{roles:?}");
    }
}

// ---- CHG-044: internal notes are never public (AC-006-101, AC-009-11) ----

impl H {
    /// Adds an internal note as `cookie` and returns its id.
    async fn note(&self, cookie: &str, number: &str, text: &str) -> i64 {
        let (status, _, r) = self.post(cookie, &format!("/api/tickets/{number}/notes"), &json!({ "body": text })).await;
        assert_eq!(status, StatusCode::CREATED, "{r}");
        r["id"].as_i64().unwrap()
    }
}

#[tokio::test]
async fn ac_006_101_real_backend_publish_leaves_a_note_private() {
    with_h(|h| async move {
        let u = h.session("u1", "Ada", &["user"]).await;
        let e = h.session("e1", "Agent", &["employee"]).await;
        let n = h.file(&u, "").await;
        run_once(&h.pool, Some(&RealBackend), T).await;
        assert!(h.ticket_public(&n).await);
        let note = h.note(&e, &n, "plain note").await;
        let reply = h.reply(&e, &n, "plain reply").await;
        run_once(&h.pool, Some(&RealBackend), T).await;
        let status: String =
            sqlx::query_scalar("SELECT moderation_status FROM ticket_reply WHERE id = $1").bind(note).fetch_one(&h.pool).await.unwrap();
        assert_eq!(status, "published");
        assert!(!h.reply_public(note).await, "a note is never public");
        assert!(h.reply_public(reply).await, "the reply beside it still is");
    })
    .await
}

#[tokio::test]
async fn ac_006_101_approve_leaves_a_note_private() {
    with_h(|h| async move {
        let u = h.session("u1", "Ada", &["user"]).await;
        let e = h.session("e1", "Agent", &["employee"]).await;
        let m = h.session("m1", "Mod", &["moderator"]).await;
        let n = h.staff_only(&u).await;
        let note = h.note(&e, &n, "spicy-hold").await;
        h.run().await;
        let (s, _, b) = h.decide(&m, "reply", &note.to_string(), &json!({ "decision": "approve" })).await;
        assert_eq!(s, StatusCode::OK, "{b}");
        assert_eq!(b, json!({ "kind": "reply", "id": note.to_string(), "moderation": "published", "isPublic": false }));
        assert!(!h.reply_public(note).await);
    })
    .await
}

#[tokio::test]
async fn ac_006_101_make_public_on_a_note_is_409_with_no_decision() {
    with_h(|h| async move {
        let u = h.session("u1", "Ada", &["user"]).await;
        let e = h.session("e1", "Agent", &["employee"]).await;
        let m = h.session("m1", "Mod", &["moderator"]).await;
        let n = h.staff_only(&u).await;
        let note = h.note(&e, &n, "plain note").await;
        h.run().await;
        let before = h.decisions("make_public").await;
        let (s, headers, b) = h.decide(&m, "reply", &note.to_string(), &json!({ "decision": "make_public" })).await;
        assert_eq!(s, StatusCode::CONFLICT, "{b}");
        assert_private(&headers);
        assert_eq!(b, json!({ "error": "Internal notes can't be made public." }));
        assert_eq!(b["error"], crate::moderation::NOTE_NOT_PUBLIC);
        assert_eq!(h.decisions("make_public").await, before, "no decision row");
        assert!(!h.reply_public(note).await);
    })
    .await
}

#[tokio::test]
async fn ac_009_11_queue_marks_a_held_note() {
    with_h(|h| async move {
        let u = h.session("u1", "Ada", &["user"]).await;
        let e = h.session("e1", "Agent", &["employee"]).await;
        let m = h.session("m1", "Mod", &["moderator"]).await;
        let n = h.staff_only(&u).await;
        let note = h.note(&e, &n, "spicy-hold").await;
        let reply = h.reply(&e, &n, "spicy-hold").await;
        let held_ticket = h.file(&u, "spicy-hold").await;
        h.run().await;
        let (s, _, b) = h.get(Some(&m), "/api/moderation/queue").await;
        assert_eq!(s, StatusCode::OK, "{b}");
        let items = b["items"].as_array().unwrap();
        let find = |id: &str| items.iter().find(|i| i["id"] == id).unwrap_or_else(|| panic!("{id} in {b}"));
        assert_eq!(find(&note.to_string())["internal"], true);
        assert_eq!(find(&reply.to_string())["internal"], false);
        assert_eq!(find(&held_ticket)["internal"], false);
    })
    .await
}
