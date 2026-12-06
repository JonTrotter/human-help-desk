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

// ---- CHG-037: the Show menu's `visibility` and `isPublic` (AC-006-85 to AC-006-88) ----

impl H {
    /// What Take Down does to visibility (AC-009-28), without the decision row.
    async fn take_down(&self, number: &str) {
        sqlx::query("UPDATE ticket SET is_public = false WHERE number = $1").bind(number).execute(&self.pool).await.unwrap();
    }

    async fn set_moderation(&self, number: &str, status: &str) {
        sqlx::query("UPDATE ticket SET moderation_status = $2 WHERE number = $1")
            .bind(number)
            .bind(status)
            .execute(&self.pool)
            .await
            .unwrap();
    }
}

fn is_public_of(body: &Value, number: &str) -> Option<bool> {
    body["tickets"].as_array().unwrap().iter().find(|t| t["number"] == number).map(|t| t["isPublic"].as_bool().unwrap())
}

#[tokio::test]
async fn ac_006_85_visibility_only_narrows_every_scope() {
    with_h(|h| async move {
        let ada = h.session("s1", "Ada Bot", &["user"]).await;
        let bob = h.session("u2", "Bob Bot", &["user"]).await;
        let mut all = Vec::new();
        for (cookie, who) in [(&ada, "Ada"), (&bob, "Bob")] {
            let published = h.file(cookie, &format!("{who} published"), "new", 40).await;
            let public = h.file(cookie, &format!("{who} public"), "resolved", 30).await;
            h.make_public(&public).await;
            let pending = h.file(cookie, &format!("{who} pending"), "new", 20).await;
            h.set_moderation(&pending, "pending").await;
            all.extend([published, public, pending]);
        }
        let numbers_for = |page: &QueuePage| page.tickets.iter().map(|t| t.number.clone()).collect::<Vec<_>>();
        for scope in [Scope::Public, Scope::OwnOrPublic("s1"), Scope::Own("s1"), Scope::OwnOrPublished("s1"), Scope::All] {
            for tab in ["open", "resolved", "all"] {
                let query = |v: Option<&str>| {
                    let mut pairs = vec![("tab", tab)];
                    pairs.extend(v.map(|v| ("visibility", v)));
                    list_query(&pairs).unwrap()
                };
                let none = fetch_queue(&h.pool, scope, None, &query(None)).await.unwrap();
                let public = fetch_queue(&h.pool, scope, None, &query(Some("public"))).await.unwrap();
                let private = fetch_queue(&h.pool, scope, None, &query(Some("private"))).await.unwrap();
                let (n, pu, pr) = (numbers_for(&none), numbers_for(&public), numbers_for(&private));
                assert!(pu.iter().all(|x| n.contains(x)), "{scope:?} {tab}: public ⊆ unfiltered");
                assert!(pr.iter().all(|x| n.contains(x)), "{scope:?} {tab}: private ⊆ unfiltered");
                assert!(public.tickets.iter().all(|t| t.is_public), "{scope:?} {tab}");
                assert!(private.tickets.iter().all(|t| !t.is_public), "{scope:?} {tab}");
                assert_eq!(pu.len() + pr.len(), n.len(), "{scope:?} {tab}: public and private split the scope");
                assert_eq!(public.total + private.total, none.total, "{scope:?} {tab}");
                assert_eq!(public.counts.all + private.counts.all, none.counts.all, "{scope:?} {tab}");
                assert_eq!(public.counts.open + private.counts.open, none.counts.open, "{scope:?} {tab}");
            }
        }
        let everything = fetch_queue(&h.pool, Scope::All, None, &list_query(&[("tab", "all")]).unwrap()).await.unwrap();
        assert_eq!(everything.total, all.len() as i64);
    })
    .await
}

#[tokio::test]
async fn ac_006_85_visibility_filters_rows_total_and_counts() {
    with_h(|h| async move {
        let ada = h.session("u1", "Ada Bot", &["user"]).await;
        let private_open = h.file(&ada, "Private open", "new", 40).await;
        let private_done = h.file(&ada, "Private resolved", "resolved", 30).await;
        let public_open = h.file(&ada, "Public open", "new", 20).await;
        let public_done = h.file(&ada, "Public resolved", "resolved", 10).await;
        h.make_public(&public_open).await;
        h.make_public(&public_done).await;
        let moderator = h.session("m1", "Mod", &["moderator"]).await;
        for cookie in [&ada, &moderator] {
            let (status, headers, body) = h.list(Some(cookie), "?tab=all&visibility=public").await;
            assert_eq!(status, StatusCode::OK, "{body}");
            assert_private(&headers);
            assert_eq!(numbers(&body), [public_done.clone(), public_open.clone()]);
            assert_eq!(body["total"], 2);
            assert_eq!(body["counts"], json!({ "open": 1, "resolved": 1, "all": 2 }));
            let (_, _, body) = h.list(Some(cookie), "?tab=all&visibility=private").await;
            assert_eq!(numbers(&body), [private_done.clone(), private_open.clone()]);
            assert_eq!(body["counts"], json!({ "open": 1, "resolved": 1, "all": 2 }));
            let (_, _, body) = h.list(Some(cookie), "?visibility=private").await;
            assert_eq!((numbers(&body), body["total"].clone()), (vec![private_open.clone()], json!(1)), "the open tab");
        }
        for bad in ["?visibility=", "?visibility=all", "?visibility=PUBLIC", "?visibility=public&visibility=private"] {
            let (status, headers, body) = h.list(Some(&ada), bad).await;
            assert_eq!(status, StatusCode::BAD_REQUEST, "{bad}");
            assert_private(&headers);
            assert_error(&body);
        }
        assert_eq!(
            h.list(Some(&ada), "?visibility=nope").await.2["error"],
            "Set visibility to public or private, or leave it out."
        );
        assert_eq!(
            h.list(Some(&ada), "?visibility=public&visibility=public").await.2["error"],
            "Send each of tab, q, page, mine, visibility, sort, type, priority and assignee at most once."
        );
    })
    .await
}

#[tokio::test]
async fn ac_006_85_visibility_combines_with_mine_tab_q_and_page() {
    with_h(|h| async move {
        let ada = h.session("u1", "Ada Bot", &["user"]).await;
        let bob = h.session("u2", "Bob Bot", &["user"]).await;
        let mut ada_private = Vec::new();
        for i in 0..22 {
            ada_private.push(h.file(&ada, &format!("Ada private printer {i:02}"), "new", 100 + i).await);
        }
        let ada_public = h.file(&ada, "Ada public printer", "new", 5).await;
        h.make_public(&ada_public).await;
        let bob_public = h.file(&bob, "Bob public printer", "new", 4).await;
        h.make_public(&bob_public).await;

        let (_, _, body) = h.list(Some(&ada), "?tab=all&visibility=public").await;
        assert_eq!(numbers(&body), [bob_public.clone(), ada_public.clone()], "public: own and others'");
        let (_, _, body) = h.list(Some(&ada), "?tab=all&visibility=public&mine=true").await;
        assert_eq!(numbers(&body), [ada_public.clone()], "both mine and visibility apply");
        assert_eq!(body["counts"], json!({ "open": 1, "resolved": 0, "all": 1 }));
        let (_, _, body) = h.list(Some(&ada), "?tab=all&visibility=private&mine=true&page=2").await;
        assert_eq!(numbers(&body), ada_private[20..].to_vec(), "page 2 of 22");
        assert_eq!(body["total"], 22);
        let (_, _, body) = h.list(Some(&ada), "?tab=resolved&visibility=private").await;
        assert_eq!((body["total"].clone(), body["counts"]["all"].clone()), (json!(0), json!(22)));
        let (_, _, body) = h.list(Some(&ada), "?tab=all&visibility=public&q=printer").await;
        assert_eq!(numbers(&body), [bob_public.clone(), ada_public.clone()]);
        let (_, _, body) = h.list(Some(&ada), "?tab=all&visibility=private&q=printer%2005").await;
        assert_eq!(numbers(&body), [ada_private[5].clone()]);
    })
    .await
}

#[tokio::test]
async fn ac_006_85_public_filter_uses_the_public_index() {
    with_h(|h| async move {
        let ada = h.session("u1", "Ada Bot", &["user"]).await;
        for i in 0..5 {
            let n = h.file(&ada, &format!("Ticket {i}"), "new", i).await;
            if i % 2 == 0 {
                h.make_public(&n).await;
            }
        }
        sqlx::query("ANALYZE ticket").execute(&h.pool).await.unwrap();
        let mut tx = h.pool.begin().await.unwrap();
        // With so few rows a sequential scan is cheaper, so take it off the table to see which index the
        // predicate can use. Custom plans fold the bound values the way the real queries' first runs do.
        sqlx::query("SET LOCAL enable_seqscan = off").execute(&mut *tx).await.unwrap();
        sqlx::query("SET LOCAL plan_cache_mode = force_custom_plan").execute(&mut *tx).await.unwrap();
        let (all, author, published_too, public_too) = Scope::Public.binds();
        let plan: Vec<String> = sqlx::query_scalar(&format!(
            "EXPLAIN SELECT number FROM ticket WHERE {} AND {TAB_WHERE} \
             ORDER BY created_at DESC, number DESC LIMIT $11 OFFSET $12",
            list_where(None)
        ))
        .bind(all)
        .bind(author)
        .bind(published_too)
        .bind(public_too)
        .bind(None::<String>)
        .bind("public")
        .bind(None::<String>)
        .bind(None::<String>)
        .bind(None::<String>)
        .bind("all")
        .bind(PAGE_SIZE)
        .bind(0_i64)
        .fetch_all(&mut *tx)
        .await
        .unwrap();
        let plan = plan.join("\n");
        assert!(plan.contains("ticket_public_created_idx"), "{plan}");
    })
    .await
}

#[tokio::test]
async fn ac_006_86_signed_out_private_is_empty() {
    with_h(|h| async move {
        let ada = h.session("u1", "Ada Bot", &["user"]).await;
        let hidden = h.file(&ada, "Private ticket", "new", 10).await;
        let shown = h.file(&ada, "Public ticket", "new", 5).await;
        h.make_public(&shown).await;
        for query in ["?visibility=private", "?tab=all&visibility=private", &format!("?tab=all&visibility=private&q={hidden}")] {
            for cookie in [None, Some("hhd_session=nope")] {
                let (status, headers, body) = h.list(cookie, query).await;
                assert_eq!(status, StatusCode::OK, "{query}");
                assert_private(&headers);
                assert_eq!(body["tickets"], json!([]), "{query}");
                assert_eq!(body["total"], 0, "{query}");
                assert_eq!(body["counts"], json!({ "open": 0, "resolved": 0, "all": 0 }), "{query}");
            }
        }
    })
    .await
}

#[tokio::test]
async fn ac_006_86_signed_out_public_equals_no_filter() {
    with_h(|h| async move {
        let ada = h.session("u1", "Ada Bot", &["user"]).await;
        h.file(&ada, "Private ticket", "new", 10).await;
        for i in 0..3 {
            let n = h.file(&ada, &format!("Public ticket {i}"), if i == 0 { "resolved" } else { "new" }, i).await;
            h.make_public(&n).await;
        }
        for (with, without) in [
            ("?visibility=public", ""),
            ("?tab=all&visibility=public", "?tab=all"),
            ("?tab=resolved&visibility=public", "?tab=resolved"),
            ("?tab=all&q=Public&visibility=public", "?tab=all&q=Public"),
        ] {
            let (status, _, a) = h.list(None, with).await;
            assert_eq!(status, StatusCode::OK);
            assert_eq!(a, h.list(None, without).await.2, "{with}");
        }
        let (status, _, body) = h.list(None, "?visibility=nope").await;
        assert_eq!(status, StatusCode::BAD_REQUEST, "validated like any parameter");
        assert_error(&body);
    })
    .await
}

#[tokio::test]
async fn ac_006_86_signed_out_mine_is_still_401_first() {
    with_h(|h| async move {
        for query in ["?mine=true&visibility=public", "?mine=true&visibility=private", "?mine=true&visibility=nope"] {
            let (status, headers, body) = h.list(None, query).await;
            assert_eq!(status, StatusCode::UNAUTHORIZED, "{query}");
            assert_private(&headers);
            assert_error(&body);
        }
    })
    .await
}

#[tokio::test]
async fn ac_006_87_items_carry_is_public_and_nothing_else() {
    with_h(|h| async move {
        let ada = h.session("u1", "Ada Bot", &["user"]).await;
        let private = h.file(&ada, "Private ticket", "new", 10).await;
        let public = h.file(&ada, "Public ticket", "new", 5).await;
        h.make_public(&public).await;
        let keys = [
            "affectedHuman", "assignee", "assigneeName", "contentDeleted", "createdAt", "isPublic", "moderation", "number",
            "priority", "state", "summary", "type",
        ];
        let moderator = h.session("m1", "Mod", &["moderator"]).await;
        for cookie in [None, Some(ada.as_str()), Some(moderator.as_str())] {
            let (_, _, body) = h.list(cookie, "?tab=all").await;
            for item in body["tickets"].as_array().unwrap() {
                let mut got: Vec<&str> = item.as_object().unwrap().keys().map(String::as_str).collect();
                got.sort_unstable();
                assert_eq!(got, keys, "{cookie:?}");
            }
            assert_eq!(is_public_of(&body, &public), Some(true), "{cookie:?}");
            if cookie.is_some() {
                assert_eq!(is_public_of(&body, &private), Some(false), "{cookie:?}");
            }
        }
    })
    .await
}

#[tokio::test]
async fn ac_006_87_is_public_follows_make_public_and_take_down() {
    with_h(|h| async move {
        let ada = h.session("u1", "Ada Bot", &["user"]).await;
        let n = h.file(&ada, "Ticket", "new", 5).await;
        assert_eq!(is_public_of(&h.list(Some(&ada), "?tab=all").await.2, &n), Some(false));
        h.make_public(&n).await;
        assert_eq!(is_public_of(&h.list(Some(&ada), "?tab=all").await.2, &n), Some(true));
        assert_eq!(is_public_of(&h.list(None, "?tab=all").await.2, &n), Some(true));
        h.take_down(&n).await;
        assert_eq!(is_public_of(&h.list(Some(&ada), "?tab=all").await.2, &n), Some(false));
        assert_eq!(is_public_of(&h.list(None, "?tab=all").await.2, &n), None);
    })
    .await
}

#[tokio::test]
async fn ac_006_88_private_never_shows_another_accounts_ticket() {
    with_h(|h| async move {
        let ada = h.session("u1", "Ada Bot", &["user"]).await;
        let bob = h.session("u2", "Bob Bot", &["user"]).await;
        let agent = h.session("e1", "Agent", &["employee"]).await;
        let mut bobs = Vec::new();
        for (i, state) in ["new", "resolved", "in_progress"].into_iter().enumerate() {
            bobs.push(h.file(&bob, &format!("Secret from Bob {i}"), state, i as i32).await);
        }
        h.set_moderation(&bobs[2], "pending").await;
        let agents = h.file(&agent, "Secret from Agent", "new", 7).await;
        let ada_private = h.file(&ada, "Ada's private ticket", "new", 50).await;
        let ada_public = h.file(&ada, "Ada's public ticket", "new", 40).await;
        h.make_public(&ada_public).await;
        let own = [ada_private.clone(), ada_public.clone()];

        let mut queries = Vec::new();
        for visibility in ["", "&visibility=public", "&visibility=private"] {
            for mine in ["", "&mine=true"] {
                for tab in ["open", "resolved", "all"] {
                    for q in ["".to_owned(), "&q=Secret".to_owned(), format!("&q={}", bobs[0]), format!("&q={agents}")] {
                        for page in ["", "&page=2"] {
                            queries.push(format!("?tab={tab}{visibility}{mine}{q}{page}"));
                        }
                    }
                }
            }
        }
        for query in &queries {
            let (status, _, body) = h.list(Some(&ada), query).await;
            assert_eq!(status, StatusCode::OK, "{query}");
            assert!(!body.to_string().contains("Secret"), "{query}: no content");
            assert!(numbers(&body).iter().all(|n| own.contains(n)), "{query}: no numbers");
            assert!(body["total"].as_i64().unwrap() <= 2, "{query}: no total");
            assert!(body["counts"]["all"].as_i64().unwrap() <= 2, "{query}: no counts");
        }
        let (_, _, body) = h.list(Some(&ada), "?tab=all&visibility=private").await;
        assert_eq!(numbers(&body), [ada_private.clone()], "only the account's own non-public tickets");
        assert_eq!(body["counts"], json!({ "open": 1, "resolved": 0, "all": 1 }));
    })
    .await
}

#[tokio::test]
async fn ac_006_88_agent_private_shows_only_own_or_published() {
    with_h(|h| async move {
        let ada = h.session("u1", "Ada Bot", &["user"]).await;
        let agent = h.session("e1", "Agent", &["employee"]).await;
        let published = h.file(&ada, "Published, not public", "new", 40).await;
        let pending = h.file(&ada, "Pending from Ada", "new", 30).await;
        h.set_moderation(&pending, "pending").await;
        let held = h.file(&ada, "Held from Ada", "new", 25).await;
        h.set_moderation(&held, "held").await;
        let public = h.file(&ada, "Public from Ada", "new", 20).await;
        h.make_public(&public).await;
        let own_pending = h.file(&agent, "Agent's own pending", "new", 10).await;
        h.set_moderation(&own_pending, "pending").await;

        let (_, _, body) = h.list(Some(&agent), "?tab=all&visibility=private").await;
        assert_eq!(numbers(&body), [own_pending.clone(), published.clone()]);
        assert_eq!(body["counts"]["all"], 2);
        for query in ["?tab=all&visibility=private&q=Ada", &format!("?tab=all&visibility=private&q={pending}")] {
            let (_, _, body) = h.list(Some(&agent), query).await;
            assert!(!numbers(&body).contains(&pending) && !numbers(&body).contains(&held), "{query}");
            assert!(!body.to_string().contains("Pending from Ada"), "{query}");
        }
        let (_, _, body) = h.list(Some(&agent), "?tab=all&visibility=public").await;
        assert_eq!(numbers(&body), [public]);
    })
    .await
}

// ---- CHG-038: the queue's `moderation` (AC-006-93, AC-006-94) ----

const STATUSES: [&str; 4] = ["pending", "published", "held", "rejected"];

fn moderation_of(body: &Value, number: &str) -> Option<String> {
    body["tickets"]
        .as_array()
        .unwrap()
        .iter()
        .find(|t| t["number"] == number)
        .map(|t| t["moderation"].as_str().unwrap().to_owned())
}

impl H {
    /// Files one ticket per moderation status, oldest first, and returns `(status, number)` pairs.
    async fn file_each_status(&self, cookie: &str, who: &str, minutes_ago: i32) -> Vec<(&'static str, String)> {
        let mut out = Vec::new();
        for (i, status) in STATUSES.into_iter().enumerate() {
            let n = self.file(cookie, &format!("{who} {status}"), "new", minutes_ago - i as i32).await;
            self.set_moderation(&n, status).await;
            out.push((status, n));
        }
        out
    }
}

#[tokio::test]
async fn ac_006_93_items_carry_moderation_from_the_same_row() {
    with_h(|h| async move {
        let ada = h.session("u1", "Ada Bot", &["user"]).await;
        let moderator = h.session("m1", "Mod", &["moderator"]).await;
        let filed = h.file_each_status(&ada, "Ada", 50).await;
        let public = h.file(&ada, "Ada public", "new", 5).await;
        h.make_public(&public).await;
        for cookie in [&ada, &moderator] {
            let (status, _, body) = h.list(Some(cookie), "?tab=all").await;
            assert_eq!(status, StatusCode::OK);
            for (s, n) in &filed {
                assert_eq!(moderation_of(&body, n).as_deref(), Some(*s), "{n}");
            }
            assert_eq!(moderation_of(&body, &public).as_deref(), Some("published"));
            for item in body["tickets"].as_array().unwrap() {
                assert!(STATUSES.contains(&item["moderation"].as_str().unwrap()), "{item}");
            }
        }
        // The value follows the row as it changes.
        let (_, n) = &filed[2];
        h.make_public(n).await;
        assert_eq!(moderation_of(&h.list(Some(&ada), "?tab=all").await.2, n).as_deref(), Some("published"));
        assert_eq!(moderation_of(&h.list(None, "?tab=all").await.2, n).as_deref(), Some("published"));
    })
    .await
}

#[tokio::test]
async fn ac_006_93_moderation_matches_ticket_detail_for_each_status() {
    with_h(|h| async move {
        let ada = h.session("u1", "Ada Bot", &["user"]).await;
        let moderator = h.session("m1", "Mod", &["moderator"]).await;
        let filed = h.file_each_status(&ada, "Ada", 50).await;
        for cookie in [&ada, &moderator] {
            let (_, _, body) = h.list(Some(cookie), "?tab=all").await;
            for (s, n) in &filed {
                let (status, _, detail) = h.get(Some(cookie), n).await;
                assert_eq!(status, StatusCode::OK, "{n}");
                assert_eq!(detail["moderation"], *s, "{n}");
                assert_eq!(moderation_of(&body, n).as_deref(), detail["moderation"].as_str(), "{n}");
            }
        }
    })
    .await
}

#[tokio::test]
async fn ac_006_93_deleted_text_is_still_rejected() {
    with_h(|h| async move {
        let ada = h.session("u1", "Ada Bot", &["user"]).await;
        let n = h.file(&ada, "Rejected long ago", "new", 5).await;
        sqlx::query(
            "UPDATE ticket SET moderation_status = 'rejected', moderation_decided_at = now() - interval '40 days' \
             WHERE number = $1",
        )
        .bind(&n)
        .execute(&h.pool)
        .await
        .unwrap();
        let (_, _, body) = h.list(Some(&ada), "?tab=all").await;
        let item = body["tickets"].as_array().unwrap().iter().find(|t| t["number"] == n.as_str()).unwrap().clone();
        assert_eq!(item["contentDeleted"], true);
        assert_eq!(item["summary"], "");
        assert_eq!(item["moderation"], "rejected");
    })
    .await
}

#[tokio::test]
async fn ac_006_94_moderation_never_shows_another_accounts_unpublished_status() {
    with_h(|h| async move {
        let ada = h.session("u1", "Ada Bot", &["user"]).await;
        let bob = h.session("u2", "Bob Bot", &["user"]).await;
        let agent = h.session("e1", "Agent", &["employee"]).await;
        let moderator = h.session("m1", "Mod", &["moderator"]).await;
        // Admin-only (no Moderator role): shares `sees_unpublished()` with Moderators (issue #99).
        let admin = h.session("a1", "Admin", &["admin"]).await;
        let mut owned: Vec<(&str, Vec<(&str, String)>)> = Vec::new();
        owned.push(("ada", h.file_each_status(&ada, "Ada", 90).await));
        owned.push(("bob", h.file_each_status(&bob, "Bob", 80).await));
        owned.push(("agent", h.file_each_status(&agent, "Agent", 70).await));
        let public = h.file(&bob, "Bob public", "new", 10).await;
        h.make_public(&public).await;
        let mine_of = |who: &str| owned.iter().find(|(w, _)| *w == who).unwrap().1.iter().map(|(_, n)| n.clone()).collect::<Vec<_>>();

        let mut qs = vec![String::new()];
        qs.extend(owned.iter().flat_map(|(_, f)| f.iter().map(|(_, n)| format!("&q={n}"))));
        let mut queries = Vec::new();
        for visibility in ["", "&visibility=public", "&visibility=private"] {
            for mine in ["", "&mine=true"] {
                for tab in ["open", "resolved", "all"] {
                    for q in &qs {
                        queries.push(format!("?tab={tab}{visibility}{mine}{q}"));
                    }
                }
            }
        }
        queries.push("?tab=all&page=2".to_owned());

        let mut moderator_saw = Vec::new();
        let mut admin_saw = Vec::new();
        for (cookie, who) in
            [(&ada, "ada"), (&bob, "bob"), (&agent, "agent"), (&moderator, "moderator"), (&admin, "admin")]
        {
            let own = if who == "moderator" || who == "admin" { Vec::new() } else { mine_of(who) };
            for query in &queries {
                let (status, _, body) = h.list(Some(cookie), query).await;
                assert_eq!(status, StatusCode::OK, "{who} {query}");
                for item in body["tickets"].as_array().unwrap() {
                    let n = item["number"].as_str().unwrap().to_owned();
                    let m = item["moderation"].as_str().unwrap();
                    if who == "moderator" {
                        moderator_saw.push(m.to_owned());
                    } else if who == "admin" {
                        admin_saw.push(m.to_owned());
                    } else if !own.contains(&n) {
                        assert_eq!(m, "published", "{who} {query}: {n}");
                    }
                }
            }
        }
        for s in STATUSES {
            assert!(moderator_saw.iter().any(|m| m == s), "a Moderator sees {s}");
            assert!(admin_saw.iter().any(|m| m == s), "an Admin sees {s}");
        }
        // Each author sees their own statuses.
        for (cookie, who) in [(&ada, "ada"), (&bob, "bob"), (&agent, "agent")] {
            let (_, _, body) = h.list(Some(cookie), "?tab=all&mine=true").await;
            for (s, n) in &owned.iter().find(|(w, _)| *w == who).unwrap().1 {
                assert_eq!(moderation_of(&body, n).as_deref(), Some(*s), "{who} {n}");
            }
        }
    })
    .await
}

#[tokio::test]
async fn ac_006_94_signed_out_items_are_all_published() {
    with_h(|h| async move {
        let ada = h.session("u1", "Ada Bot", &["user"]).await;
        let filed = h.file_each_status(&ada, "Ada", 50).await;
        let public = h.file(&ada, "Ada public", "new", 5).await;
        h.make_public(&public).await;
        let mut seen = 0;
        for visibility in ["", "&visibility=public", "&visibility=private"] {
            for tab in ["open", "resolved", "all"] {
                let mut qs = vec![String::new(), format!("&q={public}")];
                qs.extend(filed.iter().map(|(_, n)| format!("&q={n}")));
                for q in qs {
                    let (status, _, body) = h.list(None, &format!("?tab={tab}{visibility}{q}")).await;
                    assert_eq!(status, StatusCode::OK);
                    for item in body["tickets"].as_array().unwrap() {
                        assert_eq!(item["moderation"], "published", "{item}");
                        seen += 1;
                    }
                }
            }
        }
        assert!(seen > 0);
    })
    .await
}

// ---- AC-006-105, AC-006-106 (CHG-046) ----

impl H {
    async fn set_priority(&self, number: &str, priority: &str) {
        sqlx::query("UPDATE ticket SET priority = $2 WHERE number = $1")
            .bind(number)
            .bind(priority)
            .execute(&self.pool)
            .await
            .unwrap();
    }

    async fn set_created(&self, number: &str, minutes_ago: i32) {
        sqlx::query("UPDATE ticket SET created_at = date_trunc('minute', now()) - make_interval(mins => $2) WHERE number = $1")
            .bind(number)
            .bind(minutes_ago)
            .execute(&self.pool)
            .await
            .unwrap();
    }
}

#[tokio::test]
async fn ac_006_105_each_sort_orders_rows_with_number_breaking_ties() {
    with_h(|h| async move {
        let ada = h.session("u1", "Ada Bot", &["user"]).await;
        let moderator = h.session("m1", "Mod", &["moderator"]).await;
        // (priority, minutes ago). b and c share a created time, and c and d share a priority.
        let a = h.file(&ada, "Ticket a", "new", 0).await;
        let b = h.file(&ada, "Ticket b", "new", 0).await;
        let c = h.file(&ada, "Ticket c", "new", 0).await;
        let d = h.file(&ada, "Ticket d", "new", 0).await;
        for (n, p, m) in [(&a, "P4", 40), (&b, "P2", 30), (&c, "P1", 30), (&d, "P1", 10)] {
            h.set_priority(n, p).await;
            h.set_created(n, m).await;
        }
        // Numbers are increasing in filing order, so b < c breaks the created-time tie.
        assert!(b < c);
        for cookie in [&ada, &moderator] {
            for (query, expected) in [
                ("?tab=all", vec![&d, &c, &b, &a]),
                ("?tab=all&sort=newest", vec![&d, &c, &b, &a]),
                ("?tab=all&sort=oldest", vec![&a, &b, &c, &d]),
                ("?tab=all&sort=priority", vec![&d, &c, &b, &a]),
            ] {
                let (status, headers, body) = h.list(Some(cookie), query).await;
                assert_eq!(status, StatusCode::OK, "{query}: {body}");
                assert_private(&headers);
                let expected: Vec<String> = expected.into_iter().cloned().collect();
                assert_eq!(numbers(&body), expected, "{query}");
                assert_eq!(body["pageSize"], PAGE_SIZE, "{query}");
            }
        }
        // Priority puts P1 first, newest first within it, then number. c and d now tie on both.
        h.set_created(&d, 30).await;
        let (_, _, body) = h.list(Some(&moderator), "?tab=all&sort=priority").await;
        assert_eq!(numbers(&body), [d.clone(), c.clone(), b.clone(), a.clone()], "a P1 tie is broken by number, descending");
        h.set_priority(&a, "P1").await;
        h.set_created(&a, 5).await;
        let (_, _, body) = h.list(Some(&moderator), "?tab=all&sort=priority").await;
        assert_eq!(numbers(&body), [a.clone(), d.clone(), c.clone(), b.clone()]);
        let (_, _, body) = h.list(Some(&moderator), "?tab=all&sort=oldest").await;
        assert_eq!(numbers(&body), [b.clone(), c.clone(), d.clone(), a.clone()], "an oldest tie is broken by number, ascending");
    })
    .await
}

#[tokio::test]
async fn ac_006_105_sql_in_sort_is_400_before_any_query() {
    with_h(|h| async move {
        let ada = h.session("u1", "Ada Bot", &["user"]).await;
        let mine = h.file(&ada, "Still here", "new", 5).await;
        for query in [
            "?sort=created_at",
            "?sort=priority%20DESC",
            "?sort=number%3B%20DROP%20TABLE%20ticket%20--",
            "?sort=(SELECT%201)",
            "?sort=",
            "?sort=Oldest",
        ] {
            for cookie in [Some(ada.as_str()), None] {
                let (status, headers, body) = h.list(cookie, query).await;
                assert_eq!(status, StatusCode::BAD_REQUEST, "{query}");
                assert_private(&headers);
                assert_eq!(body["error"], "Sort by newest, oldest or priority, or leave it out.", "{query}");
            }
        }
        let (status, _, body) = h.list(Some(&ada), "?sort=oldest&sort=oldest").await;
        assert_eq!(status, StatusCode::BAD_REQUEST);
        assert_eq!(body["error"], "Send each of tab, q, page, mine, visibility, sort, type, priority and assignee at most once.");
        // Signed out, mine is still 401 first.
        assert_eq!(h.list(None, "?mine=true&sort=bogus").await.0, StatusCode::UNAUTHORIZED);
        assert_eq!(numbers(&h.list(Some(&ada), "?tab=all").await.2), [mine], "the table is untouched");
    })
    .await
}

#[tokio::test]
async fn ac_006_105_signed_out_sort_orders_the_public_queue() {
    with_h(|h| async move {
        let ada = h.session("u1", "Ada Bot", &["user"]).await;
        let old_p3 = h.file(&ada, "Old P3", "new", 50).await;
        let hidden_p1 = h.file(&ada, "Hidden P1", "new", 40).await;
        let mid_p1 = h.file(&ada, "Mid P1", "resolved", 30).await;
        let new_p2 = h.file(&ada, "New P2", "new", 10).await;
        for (n, p) in [(&old_p3, "P3"), (&hidden_p1, "P1"), (&mid_p1, "P1"), (&new_p2, "P2")] {
            h.set_priority(n, p).await;
        }
        for n in [&old_p3, &mid_p1, &new_p2] {
            h.make_public(n).await;
        }
        let (status, headers, body) = h.list(None, "?tab=all&sort=priority").await;
        assert_eq!(status, StatusCode::OK);
        assert_private(&headers);
        assert_eq!(numbers(&body), [mid_p1.clone(), new_p2.clone(), old_p3.clone()]);
        assert_eq!(body["counts"], json!({ "open": 2, "resolved": 1, "all": 3 }));
        assert_eq!(numbers(&h.list(None, "?tab=all&sort=oldest").await.2), [old_p3.clone(), mid_p1.clone(), new_p2.clone()]);
        assert_eq!(numbers(&h.list(None, "?tab=all").await.2), [new_p2.clone(), mid_p1.clone(), old_p3.clone()]);
        assert_eq!(numbers(&h.list(None, "?sort=priority").await.2), [new_p2, old_p3], "the open tab");
        // Same validation signed in and out.
        let (out, _, out_body) = h.list(None, "?sort=bogus").await;
        let (signed_in, _, in_body) = h.list(Some(&ada), "?sort=bogus").await;
        assert_eq!((out, out_body), (signed_in, in_body));
    })
    .await
}

/// Pages 1 to 3 of a queue: the numbers in order, each page's size, and the first page's total and counts.
async fn all_pages(
    pool: &PgPool,
    scope: Scope<'_>,
    tab: &str,
    extra: &[(&str, &str)],
    sort: Option<&str>,
) -> (Vec<String>, Vec<usize>, (i64, i64, i64, i64)) {
    let (mut seen, mut sizes, mut first) = (Vec::new(), Vec::new(), None);
    for page in ["1", "2", "3"] {
        let mut pairs = vec![("tab", tab), ("page", page)];
        pairs.extend(extra.iter().copied());
        pairs.extend(sort.map(|s| ("sort", s)));
        let p = fetch_queue(pool, scope, None, &list_query(&pairs).unwrap()).await.unwrap();
        sizes.push(p.tickets.len());
        seen.extend(p.tickets.iter().map(|t| t.number.clone()));
        first.get_or_insert((p.total, p.counts.open, p.counts.resolved, p.counts.all));
    }
    (seen, sizes, first.unwrap())
}

#[tokio::test]
async fn ac_006_106_sort_never_changes_rows_total_or_counts() {
    with_h(|h| async move {
        let ada = h.session("s1", "Ada Bot", &["user"]).await;
        let bob = h.session("u2", "Bob Bot", &["user"]).await;
        let priorities = ["P1", "P2", "P3", "P4"];
        let mut i = 0;
        for (cookie, who) in [(&ada, "Ada"), (&bob, "Bob")] {
            for state in ["new", "resolved"] {
                for kind in ["published", "public", "pending"] {
                    for _ in 0..4 {
                        let n = h.file(cookie, &format!("{who} {kind} printer {i}"), state, (i % 7) as i32).await;
                        h.set_priority(&n, priorities[i % 4]).await;
                        match kind {
                            "public" => h.make_public(&n).await,
                            "pending" => h.set_moderation(&n, "pending").await,
                            _ => {}
                        }
                        i += 1;
                    }
                }
            }
        }
        let scopes = [Scope::Public, Scope::OwnOrPublic("s1"), Scope::Own("s1"), Scope::OwnOrPublished("s1"), Scope::All];
        for scope in scopes {
            for tab in ["open", "resolved", "all"] {
                for extra in [vec![], vec![("visibility", "public")], vec![("visibility", "private")], vec![("q", "printer")], vec![("q", "Ada")]] {
                    let (base, base_sizes, base_counts) = all_pages(&h.pool, scope, tab, &extra, None).await;
                    let mut sorted_base = base.clone();
                    sorted_base.sort();
                    for sort in ["newest", "oldest", "priority"] {
                        let (rows, sizes, counts) = all_pages(&h.pool, scope, tab, &extra, Some(sort)).await;
                        let mut sorted = rows.clone();
                        sorted.sort();
                        let label = format!("{scope:?} {tab} {extra:?} {sort}");
                        assert_eq!(sorted, sorted_base, "{label}: the same tickets");
                        assert_eq!(sizes, base_sizes, "{label}: the same page sizes");
                        assert_eq!(counts, base_counts, "{label}: the same total and counts");
                        if sort == "newest" {
                            assert_eq!(rows, base, "{label}: newest is the default order");
                        }
                    }
                }
            }
        }
    })
    .await
}

#[tokio::test]
async fn ac_006_106_walking_the_pages_lists_each_ticket_once() {
    with_h(|h| async move {
        let ada = h.session("u1", "Ada Bot", &["user"]).await;
        let mut filed = Vec::new();
        // 45 tickets over 3 created times and 4 priorities, so every order has long ties for number to break.
        for i in 0..45 {
            let n = h.file(&ada, &format!("Ticket {i}"), "new", 0).await;
            h.set_created(&n, (i % 3) as i32 * 10).await;
            h.set_priority(&n, ["P1", "P2", "P3", "P4"][i % 4]).await;
            filed.push(n);
        }
        filed.sort();
        for sort in ["newest", "oldest", "priority"] {
            let mut seen = Vec::new();
            for page in 1..=3 {
                let (_, _, body) = h.list(Some(&ada), &format!("?tab=all&sort={sort}&page={page}")).await;
                assert_eq!(body["total"], 45);
                seen.extend(numbers(&body));
            }
            let mut sorted = seen.clone();
            sorted.sort();
            sorted.dedup();
            assert_eq!(seen.len(), 45, "{sort}");
            assert_eq!(sorted, filed, "{sort}: each ticket exactly once");
        }
    })
    .await
}

// ---- CHG-054: the Type and Priority filters (AC-006-127, AC-006-128) ----

impl H {
    /// Sets a ticket's stored type and priority straight in the table.
    async fn set_type_priority(&self, number: &str, ticket_type: &str, priority: &str) {
        sqlx::query("UPDATE ticket SET type = $2, priority = $3 WHERE number = $1")
            .bind(number)
            .bind(ticket_type)
            .bind(priority)
            .execute(&self.pool)
            .await
            .unwrap();
    }
}

const FILTER_TYPES: [&str; 4] = ["incident", "request", "problem", "change"];

/// Tickets for two accounts across every type, priority, visibility, moderation status and tab.
async fn seed_filter_mix(h: &H) -> (String, String, Vec<String>) {
    let ada = h.session("s1", "Ada Bot", &["user"]).await;
    let bob = h.session("u2", "Bob Bot", &["user"]).await;
    let mut all = Vec::new();
    let mut i = 0;
    for (cookie, who) in [(&ada, "Ada"), (&bob, "Bob")] {
        for (k, t) in FILTER_TYPES.into_iter().enumerate() {
            for (j, p) in PRIORITIES.into_iter().enumerate() {
                if (k + j) % 4 != 0 && who == "Bob" {
                    continue;
                }
                i += 1;
                let state = if (k + j) % 3 == 0 { "resolved" } else { "new" };
                let n = h.file(cookie, &format!("{who} printer {t} {p}"), state, 10 + i).await;
                h.set_type_priority(&n, t, p).await;
                match i % 3 {
                    0 => h.make_public(&n).await,
                    1 => h.set_moderation(&n, "pending").await,
                    _ => {}
                }
                all.push(n);
            }
        }
    }
    (ada, bob, all)
}

const SCOPES: [Scope<'static>; 5] =
    [Scope::Public, Scope::OwnOrPublic("s1"), Scope::Own("s1"), Scope::OwnOrPublished("s1"), Scope::All];

#[tokio::test]
async fn ac_006_128_type_and_priority_only_narrow_every_scope() {
    with_h(|h| async move {
        seed_filter_mix(&h).await;
        let numbers_for = |page: &QueuePage| page.tickets.iter().map(|t| t.number.clone()).collect::<Vec<_>>();
        for scope in SCOPES {
            for extra in [&[][..], &[("visibility", "public")][..], &[("visibility", "private")][..], &[("q", "printer")][..], &[("q", "Ada")][..]] {
                for tab in ["open", "resolved", "all"] {
                    let query = |t: Option<&str>, p: Option<&str>| {
                        let mut pairs = vec![("tab", tab)];
                        pairs.extend_from_slice(extra);
                        pairs.extend(t.map(|t| ("type", t)));
                        pairs.extend(p.map(|p| ("priority", p)));
                        list_query(&pairs).unwrap()
                    };
                    let none = fetch_queue(&h.pool, scope, None, &query(None, None)).await.unwrap();
                    let n = numbers_for(&none);
                    for t in FILTER_TYPES.map(Some).into_iter().chain([None]) {
                        for p in PRIORITIES.map(Some).into_iter().chain([None]) {
                            let page = fetch_queue(&h.pool, scope, None, &query(t, p)).await.unwrap();
                            let want: Vec<String> = none
                                .tickets
                                .iter()
                                .filter(|x| t.is_none_or(|t| x.ticket_type == t) && p.is_none_or(|p| x.priority == p))
                                .map(|x| x.number.clone())
                                .collect();
                            let got = numbers_for(&page);
                            assert_eq!(got, want, "{scope:?} {extra:?} {tab} {t:?} {p:?}");
                            assert!(got.iter().all(|x| n.contains(x)), "{scope:?} {tab}: narrows");
                            assert!(page.total <= none.total && page.counts.all <= none.counts.all);
                            assert!(page.counts.open <= none.counts.open && page.counts.resolved <= none.counts.resolved);
                            assert_eq!(page.total, got.len() as i64, "{scope:?} {tab} {t:?} {p:?}: one page");
                        }
                    }
                }
            }
        }
    })
    .await
}

#[tokio::test]
async fn ac_006_128_the_four_values_partition_the_list() {
    with_h(|h| async move {
        seed_filter_mix(&h).await;
        for scope in SCOPES {
            for tab in ["open", "resolved", "all"] {
                let fetch = |k: &'static str, v: Option<&'static str>| {
                    let mut pairs = vec![("tab", tab)];
                    pairs.extend(v.map(|v| (k, v)));
                    let pool = h.pool.clone();
                    async move { fetch_queue(&pool, scope, None, &list_query(&pairs).unwrap()).await.unwrap() }
                };
                let none = fetch("type", None).await;
                let mut want: Vec<String> = none.tickets.iter().map(|t| t.number.clone()).collect();
                want.sort();
                for (key, values) in [("type", FILTER_TYPES), ("priority", PRIORITIES)] {
                    let (mut union, mut total, mut open, mut resolved, mut all) = (Vec::new(), 0, 0, 0, 0);
                    for v in values {
                        let page = fetch(key, Some(v)).await;
                        union.extend(page.tickets.iter().map(|t| t.number.clone()));
                        total += page.total;
                        open += page.counts.open;
                        resolved += page.counts.resolved;
                        all += page.counts.all;
                    }
                    union.sort();
                    assert_eq!(union, want, "{scope:?} {tab} {key}: the four lists are the list");
                    assert_eq!(
                        (total, open, resolved, all),
                        (none.total, none.counts.open, none.counts.resolved, none.counts.all),
                        "{scope:?} {tab} {key}"
                    );
                }
            }
        }
    })
    .await
}

#[tokio::test]
async fn ac_006_128_filters_limit_rows_total_and_counts() {
    with_h(|h| async move {
        let ada = h.session("u1", "Ada Bot", &["user"]).await;
        let mut p1_changes = Vec::new();
        for i in 0..22 {
            let n = h.file(&ada, &format!("Change {i:02}"), if i < 3 { "resolved" } else { "new" }, 100 - i).await;
            h.set_type_priority(&n, "change", "P1").await;
            p1_changes.push(n);
        }
        let p2_change = h.file(&ada, "P2 change", "new", 5).await;
        h.set_type_priority(&p2_change, "change", "P2").await;
        let p1_incident = h.file(&ada, "P1 incident", "new", 4).await;
        h.set_type_priority(&p1_incident, "incident", "P1").await;

        let (status, headers, body) = h.list(Some(&ada), "?type=change&priority=P1").await;
        assert_eq!(status, StatusCode::OK);
        assert_private(&headers);
        assert_eq!(body["total"], 19);
        assert_eq!(body["counts"], json!({ "open": 19, "resolved": 3, "all": 22 }));
        assert_eq!(body["tickets"].as_array().unwrap().len(), 19);
        let (_, _, body) = h.list(Some(&ada), "?tab=all&type=change&priority=P1").await;
        assert_eq!(body["pageSize"], json!(PAGE_SIZE));
        assert_eq!(body["tickets"].as_array().unwrap().len(), 20, "a page is still at most 20 rows");
        let mut newest_first = p1_changes.clone();
        newest_first.reverse();
        assert_eq!(numbers(&body), newest_first[..20].to_vec());
        let (_, _, body) = h.list(Some(&ada), "?tab=all&type=change&priority=P1&page=2").await;
        assert_eq!(numbers(&body), newest_first[20..].to_vec());
        let (_, _, body) = h.list(Some(&ada), "?tab=all&type=change").await;
        assert_eq!(body["counts"]["all"], 23);
        assert!(body["tickets"].as_array().unwrap().iter().all(|t| t["type"] == "change"), "{body}");
        let (_, _, body) = h.list(Some(&ada), "?tab=all&priority=P1").await;
        assert_eq!(body["counts"]["all"], 23);
        assert!(body["tickets"].as_array().unwrap().iter().all(|t| t["priority"] == "P1"), "{body}");
        let (_, _, body) = h.list(Some(&ada), "?tab=all&type=problem").await;
        assert_eq!((body["total"].clone(), body["counts"].clone()), (json!(0), json!({ "open": 0, "resolved": 0, "all": 0 })));
        let (_, _, body) = h.list(Some(&ada), "?tab=all").await;
        assert_eq!(body["total"], 24, "no filter: every ticket");
    })
    .await
}

#[tokio::test]
async fn ac_006_128_filters_combine_with_tab_q_mine_visibility_sort_and_page() {
    with_h(|h| async move {
        let ada = h.session("u1", "Ada Bot", &["user"]).await;
        let bob = h.session("u2", "Bob Bot", &["user"]).await;
        let ada_p1_public = h.file(&ada, "Ada printer public", "new", 30).await;
        h.set_type_priority(&ada_p1_public, "change", "P1").await;
        h.make_public(&ada_p1_public).await;
        let ada_p1_private = h.file(&ada, "Ada printer private", "new", 20).await;
        h.set_type_priority(&ada_p1_private, "change", "P1").await;
        let ada_p1_resolved = h.file(&ada, "Ada stapler done", "resolved", 25).await;
        h.set_type_priority(&ada_p1_resolved, "change", "P1").await;
        let bob_p1_public = h.file(&bob, "Bob printer public", "new", 10).await;
        h.set_type_priority(&bob_p1_public, "change", "P1").await;
        h.make_public(&bob_p1_public).await;
        let bob_p4_public = h.file(&bob, "Bob printer low", "new", 5).await;
        h.set_type_priority(&bob_p4_public, "change", "P4").await;
        h.make_public(&bob_p4_public).await;

        let f = "&type=change&priority=P1";
        let (_, _, body) = h.list(Some(&ada), &format!("?tab=all{f}")).await;
        assert_eq!(numbers(&body), [bob_p1_public.clone(), ada_p1_private.clone(), ada_p1_resolved.clone(), ada_p1_public.clone()]);
        let (_, _, body) = h.list(Some(&ada), &format!("?tab=all&mine=true{f}")).await;
        assert_eq!(numbers(&body), [ada_p1_private.clone(), ada_p1_resolved.clone(), ada_p1_public.clone()]);
        let (_, _, body) = h.list(Some(&ada), &format!("?tab=all&visibility=public{f}")).await;
        assert_eq!(numbers(&body), [bob_p1_public.clone(), ada_p1_public.clone()]);
        let (_, _, body) = h.list(Some(&ada), &format!("?tab=resolved{f}")).await;
        assert_eq!(numbers(&body), [ada_p1_resolved.clone()]);
        assert_eq!(body["counts"], json!({ "open": 3, "resolved": 1, "all": 4 }));
        let (_, _, body) = h.list(Some(&ada), &format!("?tab=all&q=printer{f}")).await;
        assert_eq!(numbers(&body), [bob_p1_public.clone(), ada_p1_private.clone(), ada_p1_public.clone()]);
        let (_, _, body) = h.list(Some(&ada), &format!("?tab=all&sort=oldest{f}")).await;
        assert_eq!(numbers(&body), [ada_p1_public.clone(), ada_p1_resolved.clone(), ada_p1_private.clone(), bob_p1_public.clone()]);
        let (_, _, body) = h.list(Some(&ada), "?tab=all&type=change&sort=priority").await;
        assert_eq!(numbers(&body).last(), Some(&bob_p4_public), "sort still orders the filtered rows");
        let (_, _, body) = h.list(Some(&ada), &format!("?tab=all&page=2{f}")).await;
        assert_eq!((numbers(&body), body["total"].clone()), (Vec::<String>::new(), json!(4)));
        let (_, _, body) = h.list(Some(&ada), "?tab=all&mine=true&visibility=private&q=printer&type=change&priority=P1&sort=oldest").await;
        assert_eq!(numbers(&body), [ada_p1_private.clone()]);
    })
    .await
}

#[tokio::test]
async fn ac_006_128_a_user_never_counts_another_accounts_private_tickets() {
    with_h(|h| async move {
        let ada = h.session("u1", "Ada Bot", &["user"]).await;
        let bob = h.session("u2", "Bob Bot", &["user"]).await;
        for i in 0..3 {
            let n = h.file(&bob, &format!("Bob private P1 {i}"), "new", 10 + i).await;
            h.set_type_priority(&n, "change", "P1").await;
        }
        let pending = h.file(&bob, "Bob held P1", "new", 5).await;
        h.set_type_priority(&pending, "change", "P1").await;
        h.set_moderation(&pending, "pending").await;
        for query in ["?tab=all&type=change&priority=P1", "?tab=all&type=change", "?tab=all&priority=P1", "?tab=all&priority=P1&visibility=private"] {
            for cookie in [Some(ada.as_str()), None] {
                let (status, _, body) = h.list(cookie, query).await;
                assert_eq!(status, StatusCode::OK, "{query}");
                assert_eq!(body["counts"], json!({ "open": 0, "resolved": 0, "all": 0 }), "{query} {cookie:?}");
                assert_eq!(body["total"], 0);
            }
        }
        let (_, _, body) = h.list(Some(&bob), "?tab=all&type=change&priority=P1").await;
        assert_eq!(body["counts"]["all"], 4, "the author still sees their own");
    })
    .await
}

#[tokio::test]
async fn ac_006_127_signed_out_filters_the_public_queue() {
    with_h(|h| async move {
        let ada = h.session("u1", "Ada Bot", &["user"]).await;
        let public_change = h.file(&ada, "Public change", "new", 30).await;
        h.set_type_priority(&public_change, "change", "P1").await;
        h.make_public(&public_change).await;
        let public_incident = h.file(&ada, "Public incident", "new", 20).await;
        h.set_type_priority(&public_incident, "incident", "P3").await;
        h.make_public(&public_incident).await;
        let private_change = h.file(&ada, "Private change", "new", 10).await;
        h.set_type_priority(&private_change, "change", "P1").await;

        let (status, headers, body) = h.list(None, "?tab=all&type=change").await;
        assert_eq!(status, StatusCode::OK);
        assert_private(&headers);
        assert_eq!(numbers(&body), [public_change.clone()]);
        let (_, _, body) = h.list(None, "?tab=all&priority=P3").await;
        assert_eq!(numbers(&body), [public_incident.clone()]);
        let (_, _, body) = h.list(None, "?tab=all&type=change&priority=P1").await;
        assert_eq!((numbers(&body), body["counts"]["all"].clone()), (vec![public_change.clone()], json!(1)));
        let (_, _, body) = h.list(None, "?tab=all&type=incident&priority=P1").await;
        assert_eq!(body["total"], 0);
    })
    .await
}

#[tokio::test]
async fn ac_006_127_signed_out_mine_is_still_401_first() {
    with_h(|h| async move {
        for query in ["?mine=true&type=bogus", "?mine=true&priority=p1", "?mine=true&type=change&priority=P1"] {
            let (status, headers, _) = h.list(None, query).await;
            assert_eq!(status, StatusCode::UNAUTHORIZED, "{query}");
            assert_private(&headers);
        }
        let (status, _, body) = h.list(None, "?type=bogus").await;
        assert_eq!((status, body["error"].clone()), (StatusCode::BAD_REQUEST, json!("Set type to incident, request, problem or change, or leave it out.")));
        let (status, _, body) = h.list(None, "?priority=p1").await;
        assert_eq!((status, body["error"].clone()), (StatusCode::BAD_REQUEST, json!("Set priority to P1, P2, P3 or P4, or leave it out.")));
    })
    .await
}

#[tokio::test]
async fn ac_006_127_sql_in_type_or_priority_is_400_before_any_query() {
    with_h(|h| async move {
        let ada = h.session("u1", "Ada Bot", &["user"]).await;
        let mine = h.file(&ada, "My own ticket", "new", 10).await;
        for (query, message) in [
            ("?type=change%27%20OR%201%3D1%20--", "Set type to incident, request, problem or change, or leave it out."),
            ("?type=incident%3B%20DROP%20TABLE%20ticket%20--", "Set type to incident, request, problem or change, or leave it out."),
            ("?type=", "Set type to incident, request, problem or change, or leave it out."),
            ("?type=Change", "Set type to incident, request, problem or change, or leave it out."),
            ("?priority=P1%27%20OR%20%271%27%3D%271", "Set priority to P1, P2, P3 or P4, or leave it out."),
            ("?priority=(SELECT%201)", "Set priority to P1, P2, P3 or P4, or leave it out."),
            ("?priority=", "Set priority to P1, P2, P3 or P4, or leave it out."),
            ("?priority=p1", "Set priority to P1, P2, P3 or P4, or leave it out."),
            ("?type=change&type=change", "Send each of tab, q, page, mine, visibility, sort, type, priority and assignee at most once."),
            ("?priority=P1&priority=P2", "Send each of tab, q, page, mine, visibility, sort, type, priority and assignee at most once."),
        ] {
            for cookie in [Some(ada.as_str()), None] {
                let (status, headers, body) = h.list(cookie, query).await;
                assert_eq!(status, StatusCode::BAD_REQUEST, "{query}");
                assert_private(&headers);
                assert_eq!(body["error"], message, "{query}");
            }
        }
        assert_eq!(numbers(&h.list(Some(&ada), "?tab=all").await.2), [mine], "the table is untouched");
    })
    .await
}
