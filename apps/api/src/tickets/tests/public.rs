//! CHG-022: the public queue and signed-out Ticket Detail (AC-006-39 to AC-006-42).

use super::*;

impl H {
    /// What a Moderator's approval does (AC-009-27), without the decision row.
    async fn make_public(&self, number: &str) {
        sqlx::query("UPDATE ticket SET moderation_status = 'published', is_public = true WHERE number = $1")
            .bind(number)
            .execute(&self.pool)
            .await
            .unwrap();
    }

    /// Posts a reply and returns its id.
    async fn add_reply(&self, cookie: &str, number: &str, text: &str) -> i64 {
        let req = Request::post(format!("/api/tickets/{number}/replies"))
            .header(header::CONTENT_TYPE, "application/json")
            .header(header::ORIGIN, ORIGIN)
            .header(header::COOKIE, cookie)
            .body(Body::from(serde_json::to_vec(&json!({ "body": text })).unwrap()))
            .unwrap();
        let (status, _, body) = self.send(req).await;
        assert_eq!(status, StatusCode::CREATED, "{body}");
        body["id"].as_i64().unwrap()
    }

    async fn reply_set(&self, id: i64, status: &str, public: bool) {
        sqlx::query("UPDATE ticket_reply SET moderation_status = $2, is_public = $3 WHERE id = $1")
            .bind(id)
            .bind(status)
            .bind(public)
            .execute(&self.pool)
            .await
            .unwrap();
    }
}

/// Every string anywhere in a JSON value.
fn strings(v: &Value, out: &mut Vec<String>) {
    match v {
        Value::String(s) => out.push(s.clone()),
        Value::Array(a) => a.iter().for_each(|x| strings(x, out)),
        Value::Object(o) => o.iter().for_each(|(k, x)| {
            out.push(k.clone());
            strings(x, out)
        }),
        _ => {}
    }
}

// ---- AC-006-39 ----

#[tokio::test]
async fn ac_006_39_signed_out_rows_and_counts_are_public_only() {
    with_h(|h| async move {
        let ada = h.session("u1", "Ada Bot", &["user"]).await;
        let staff_only = h.file(&ada, "Staff only ticket", "new", 30).await;
        let public_open = h.file(&ada, "Public open ticket", "new", 20).await;
        let public_resolved = h.file(&ada, "Public resolved ticket", "resolved", 10).await;
        h.make_public(&public_open).await;
        h.make_public(&public_resolved).await;
        let pending = h.file(&ada, "Pending ticket", "new", 5).await;
        sqlx::query("UPDATE ticket SET moderation_status = 'pending' WHERE number = $1").bind(&pending).execute(&h.pool).await.unwrap();
        let (status, headers, body) = h.list(None, "?tab=all").await;
        assert_eq!(status, StatusCode::OK);
        assert_private(&headers);
        assert_eq!(numbers(&body), [public_resolved.clone(), public_open.clone()]);
        assert_eq!(body["total"], 2);
        assert_eq!(body["counts"], json!({ "open": 1, "resolved": 1, "all": 2 }));
        assert_eq!(numbers(&h.list(None, "").await.2), [public_open]);
        assert_eq!(numbers(&h.list(None, "?tab=resolved").await.2), [public_resolved]);
        assert!(!numbers(&body).contains(&staff_only));
        assert_eq!(h.list(None, "?tab=all&page=2").await.2["tickets"], json!([]));
    })
    .await
}

#[tokio::test]
async fn ac_006_39_q_never_matches_non_public_tickets_signed_out() {
    with_h(|h| async move {
        let ada = h.session("u1", "Ada Bot", &["user"]).await;
        let hidden = h.file(&ada, "Secret printer saga", "new", 10).await;
        let shown = h.file(&ada, "Public printer saga", "new", 5).await;
        h.make_public(&shown).await;
        for q in ["printer", "Secret", hidden.as_str()] {
            let (_, _, body) = h.list(None, &format!("?tab=all&q={q}")).await;
            assert!(!numbers(&body).contains(&hidden), "{q}");
        }
        let (_, _, body) = h.list(None, &format!("?tab=all&q={hidden}")).await;
        assert_eq!((body["total"].as_i64(), body["counts"]["all"].as_i64()), (Some(0), Some(0)));
        assert_eq!(numbers(&h.list(None, "?tab=all&q=printer").await.2), [shown]);
    })
    .await
}

#[tokio::test]
async fn ac_006_39_signed_out_mine_is_401_first() {
    with_h(|h| async move {
        for query in ["?mine=true", "?mine=true&page=0", "?tab=nope&mine=true"] {
            let (status, headers, body) = h.list(None, query).await;
            assert_eq!(status, StatusCode::UNAUTHORIZED, "{query}");
            assert_private(&headers);
            assert_error(&body);
        }
    })
    .await
}

#[tokio::test]
async fn ac_006_39_signed_out_validation_matches_signed_in() {
    with_h(|h| async move {
        let ada = h.session("u1", "Ada Bot", &["user"]).await;
        for query in ["?page=0", "?tab=nope", "?q=", "?page=1&page=2", &format!("?q={}", "x".repeat(101))] {
            let (out, _, out_body) = h.list(None, query).await;
            let (signed_in, _, in_body) = h.list(Some(&ada), query).await;
            assert_eq!((out, &out_body), (signed_in, &in_body), "{query}");
            assert_eq!(out, StatusCode::BAD_REQUEST, "{query}");
        }
    })
    .await
}

// ---- AC-006-40 ----

#[test]
fn ac_006_40_scope_for_every_role_signed_out_and_mine() {
    assert_eq!(scope_for(None, false), Scope::Public);
    assert_eq!(scope_for(Some(&user_with(&[])), false), Scope::OwnOrPublic("s1"));
    assert_eq!(scope_for(Some(&user_with(&["user"])), false), Scope::OwnOrPublic("s1"));
    assert_eq!(scope_for(Some(&user_with(&["employee"])), false), Scope::OwnOrPublished("s1"));
    assert_eq!(scope_for(Some(&user_with(&["moderator"])), false), Scope::All);
    assert_eq!(scope_for(Some(&user_with(&["admin"])), false), Scope::All);
    for roles in [&[][..], &["user"], &["employee"], &["moderator"], &["admin"]] {
        assert_eq!(scope_for(Some(&user_with(roles)), true), Scope::Own("s1"), "{roles:?}");
    }
}

#[tokio::test]
async fn ac_006_40_user_sees_own_and_public_but_not_others_published() {
    with_h(|h| async move {
        let ada = h.session("u1", "Ada Bot", &["user"]).await;
        let bob = h.session("u2", "Bob Bot", &["user"]).await;
        let mine = h.file(&ada, "Ada's own ticket", "new", 30).await;
        let others_published = h.file(&bob, "Bob's staff-only ticket", "new", 20).await;
        let others_public = h.file(&bob, "Bob's public ticket", "new", 10).await;
        h.make_public(&others_public).await;
        let (_, _, body) = h.list(Some(&ada), "?tab=all").await;
        assert_eq!(numbers(&body), [others_public.clone(), mine.clone()]);
        assert_eq!(body["counts"]["all"], 2);
        assert!(!numbers(&body).contains(&others_published));
        assert_eq!(numbers(&h.list(Some(&ada), "?tab=all&mine=true").await.2), [mine]);
    })
    .await
}

// ---- AC-006-41 ----

#[tokio::test]
async fn ac_006_41_public_ticket_is_readable_signed_out() {
    with_h(|h| async move {
        let ada = h.session("u1", "Ada Bot", &["user"]).await;
        let n = h.file(&ada, "Public ticket", "new", 5).await;
        h.make_public(&n).await;
        let (status, headers, body) = h.get(None, &n).await;
        assert_eq!(status, StatusCode::OK, "{body}");
        assert_private(&headers);
        assert_eq!((body["number"].as_str(), body["isPublic"].as_bool()), (Some(n.as_str()), Some(true)));
        assert_eq!(body["summary"], "Public ticket");
    })
    .await
}

#[tokio::test]
async fn ac_006_41_non_public_tickets_are_404_signed_out() {
    with_h(|h| async move {
        let ada = h.session("u1", "Ada Bot", &["user"]).await;
        let bob = h.session("u2", "Bob Bot", &["user"]).await;
        let n = h.file(&ada, "Staff only", "new", 5).await;
        let (_, _, missing) = h.get(None, "INC9999999").await;
        for status in ["pending", "held", "rejected", "published"] {
            sqlx::query("UPDATE ticket SET moderation_status = $2 WHERE number = $1").bind(&n).bind(status).execute(&h.pool).await.unwrap();
            for cookie in [None, Some(bob.as_str())] {
                let (code, _, body) = h.get(cookie, &n).await;
                assert_eq!((code, &body), (StatusCode::NOT_FOUND, &missing), "{status} {cookie:?}");
            }
        }
    })
    .await
}

#[tokio::test]
async fn ac_006_41_public_ticket_shows_only_public_replies() {
    with_h(|h| async move {
        let ada = h.session("u1", "Ada Bot", &["user"]).await;
        let agent = h.session("e1", "Agent Smith", &["employee"]).await;
        let bob = h.session("u2", "Bob Bot", &["user"]).await;
        let n = h.file(&ada, "Public ticket", "new", 5).await;
        h.make_public(&n).await;
        let public = h.add_reply(&ada, &n, "public reply").await;
        let staff_only = h.add_reply(&agent, &n, "staff only reply").await;
        let pending = h.add_reply(&ada, &n, "pending reply").await;
        h.reply_set(public, "published", true).await;
        h.reply_set(staff_only, "published", false).await;
        let bodies = |v: &Value| -> Vec<String> {
            v["replies"].as_array().unwrap().iter().map(|r| r["body"].as_str().unwrap().to_owned()).collect()
        };
        for cookie in [None, Some(bob.as_str())] {
            let (_, _, body) = h.get(cookie, &n).await;
            assert_eq!(bodies(&body), ["public reply"], "{cookie:?}");
            assert_eq!(body["replies"][0]["isPublic"], true);
        }
        let (_, _, author_view) = h.get(Some(&ada), &n).await;
        assert_eq!(bodies(&author_view), ["public reply", "staff only reply", "pending reply"]);
        let _ = pending; // an unpublished reply: only its author and moderators see it
    })
    .await
}

#[tokio::test]
async fn ac_006_41_author_names_are_null_for_public_readers() {
    with_h(|h| async move {
        let ada = h.session("u1", "Ada Bot", &["user"]).await;
        let agent = h.session("e1", "Agent Smith", &["employee"]).await;
        let bob = h.session("u2", "Bob Bot", &["user"]).await;
        let n = h.file(&ada, "Public ticket", "new", 5).await;
        h.make_public(&n).await;
        let r1 = h.add_reply(&ada, &n, "requester reply").await;
        let r2 = h.add_reply(&agent, &n, "agent reply").await;
        h.reply_set(r1, "published", true).await;
        h.reply_set(r2, "published", true).await;
        for cookie in [None, Some(bob.as_str())] {
            let (_, _, body) = h.get(cookie, &n).await;
            assert_eq!(body["authorName"], Value::Null, "{cookie:?}");
            let replies = body["replies"].as_array().unwrap();
            assert_eq!(replies.len(), 2);
            for r in replies {
                assert_eq!(r["authorName"], Value::Null, "{cookie:?}");
            }
            assert_eq!((replies[0]["authorRole"].as_str(), replies[1]["authorRole"].as_str()), (Some("requester"), Some("agent")));
        }
        // CHG-032: each name goes only to its own author, Moderators and Admins.
        let (_, _, body) = h.get(Some(&ada), &n).await;
        assert_eq!(body["authorName"], "Ada Bot");
        assert_eq!((body["replies"][0]["authorName"].as_str(), body["replies"][1]["authorName"].as_str()), (Some("Ada Bot"), None));
        let (_, _, body) = h.get(Some(&agent), &n).await;
        assert_eq!(body["authorName"], Value::Null);
        assert_eq!((body["replies"][0]["authorName"].as_str(), body["replies"][1]["authorName"].as_str()), (None, Some("Agent Smith")));
        let modr = h.session("m1", "Mo Moderator", &["moderator"]).await;
        let (_, _, body) = h.get(Some(&modr), &n).await;
        assert_eq!(body["authorName"], "Ada Bot");
        assert_eq!(body["replies"][1]["authorName"], "Agent Smith");
    })
    .await
}

#[tokio::test]
async fn ac_006_41_an_agent_reads_a_private_published_ticket_without_names() {
    with_h(|h| async move {
        let ada = h.session("u1", "Ada Bot", &["user"]).await;
        let agent = h.session("e1", "Agent Smith", &["employee"]).await;
        let other = h.session("e2", "Other Agent", &["employee"]).await;
        let n = h.file(&ada, "Private ticket", "new", 5).await;
        sqlx::query("UPDATE ticket SET moderation_status = 'published' WHERE number = $1").bind(&n).execute(&h.pool).await.unwrap();
        let r1 = h.add_reply(&ada, &n, "requester reply").await;
        let r2 = h.add_reply(&other, &n, "other agent reply").await;
        let r3 = h.add_reply(&agent, &n, "my reply").await;
        for id in [r1, r2, r3] {
            h.reply_set(id, "published", false).await;
        }
        let (status, _, body) = h.get(Some(&agent), &n).await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(body["isPublic"], false);
        assert_eq!(body["authorName"], Value::Null);
        let names: Vec<_> = body["replies"].as_array().unwrap().iter().map(|r| r["authorName"].as_str()).collect();
        assert_eq!(names, [None, None, Some("Agent Smith")]);
    })
    .await
}

#[tokio::test]
async fn ac_006_41_an_agent_still_gets_published_replies() {
    with_h(|h| async move {
        let ada = h.session("u1", "Ada Bot", &["user"]).await;
        let agent = h.session("e1", "Agent Smith", &["employee"]).await;
        let n = h.file(&ada, "Public ticket", "new", 5).await;
        h.make_public(&n).await;
        let public = h.add_reply(&ada, &n, "public reply").await;
        let staff_only = h.add_reply(&ada, &n, "published not public").await;
        h.reply_set(public, "published", true).await;
        h.reply_set(staff_only, "published", false).await;
        let (_, _, body) = h.get(Some(&agent), &n).await;
        let bodies: Vec<_> = body["replies"].as_array().unwrap().iter().map(|r| r["body"].as_str().unwrap().to_owned()).collect();
        assert_eq!(bodies, ["public reply", "published not public"]);
    })
    .await
}

#[tokio::test]
async fn ac_006_41_subjects_are_never_serialized() {
    with_h(|h| async move {
        let ada = h.session("subject-ada-123", "Ada Bot", &["user"]).await;
        let n = h.file(&ada, "Public ticket", "new", 5).await;
        h.make_public(&n).await;
        let r = h.add_reply(&ada, &n, "requester reply").await;
        h.reply_set(r, "published", true).await;
        for cookie in [None, Some(ada.as_str())] {
            let mut all = Vec::new();
            strings(&h.get(cookie, &n).await.2, &mut all);
            strings(&h.list(cookie, "?tab=all").await.2, &mut all);
            assert!(all.iter().all(|s| !s.contains("subject-ada-123")), "{cookie:?}");
        }
    })
    .await
}

#[tokio::test]
async fn ac_006_41_can_reply_is_false_signed_out() {
    with_h(|h| async move {
        let ada = h.session("u1", "Ada Bot", &["user"]).await;
        let bob = h.session("u2", "Bob Bot", &["user"]).await;
        let agent = h.session("e1", "Agent", &["employee"]).await;
        let n = h.file(&ada, "Public ticket", "new", 5).await;
        h.make_public(&n).await;
        for (cookie, can) in [(None, false), (Some(bob.as_str()), false), (Some(ada.as_str()), true), (Some(agent.as_str()), true)] {
            assert_eq!(h.get(cookie, &n).await.2["canReply"], can, "{cookie:?}");
        }
    })
    .await
}

// ---- AC-006-42 ----

#[tokio::test]
async fn ac_006_42_every_ticket_response_is_private_signed_out_too() {
    with_h(|h| async move {
        let ada = h.session("u1", "Ada Bot", &["user"]).await;
        let n = h.file(&ada, "Public ticket", "new", 5).await;
        h.make_public(&n).await;
        for cookie in [None, Some(ada.as_str())] {
            for (status, headers) in [
                (h.get(cookie, &n).await.0, h.get(cookie, &n).await.1),
                (StatusCode::NOT_FOUND, h.get(cookie, "INC9999999").await.1),
                (StatusCode::OK, h.list(cookie, "").await.1),
                (StatusCode::BAD_REQUEST, h.list(cookie, "?page=0").await.1),
            ] {
                let _ = status;
                assert_private(&headers);
            }
        }
    })
    .await
}
