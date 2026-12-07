//! CHG-059: the assignee on each queue item (AC-006-141). Kept out of `assign.rs` so the CHG-058 build's edits
//! there don't meet these.

use super::*;

impl H {
    /// Takes, takes over or releases `number` as `cookie` through the real route.
    async fn assign_q(&self, cookie: &str, number: &str, action: &str, from: Option<i64>) -> Value {
        let req = Request::post(format!("/api/tickets/{number}/assignee"))
            .header(header::CONTENT_TYPE, "application/json")
            .header(header::ORIGIN, ORIGIN)
            .header(header::COOKIE, cookie)
            .body(Body::from(serde_json::to_vec(&json!({ "action": action, "from": from })).unwrap()))
            .unwrap();
        let (status, _, body) = self.send(req).await;
        assert_eq!(status, StatusCode::OK, "{body}");
        body
    }

    /// The queue item for `number` as `cookie` sees it on `?tab=all`, if listed.
    async fn item_q(&self, cookie: Option<&str>, number: &str) -> Option<Value> {
        let (status, _, body) = self.list(cookie, "?tab=all").await;
        assert_eq!(status, StatusCode::OK, "{body}");
        body["tickets"].as_array().unwrap().iter().find(|t| t["number"] == number).cloned()
    }

    async fn make_public_q(&self, number: &str) {
        sqlx::query("UPDATE ticket SET moderation_status = 'published', is_public = true WHERE number = $1")
            .bind(number)
            .execute(&self.pool)
            .await
            .unwrap();
    }

    /// Every reader: signed out, the requester, another User, the assignee, another Agent, a Moderator, an Admin.
    /// Returns (requester cookie, assignee cookie, readers with labels).
    async fn readers_q(&self) -> (String, String, Vec<(&'static str, Option<String>)>) {
        let req = self.session("req-1", "Rita Requester", &["user"]).await;
        let agent = self.session("agent-1", "Andy Agent", &["employee"]).await;
        let readers = vec![
            ("signed out", None),
            ("requester", Some(req.clone())),
            ("other user", Some(self.session("user-2", "Uma User", &["user"]).await)),
            ("assignee", Some(agent.clone())),
            ("other agent", Some(self.session("agent-2", "Olga Other", &["employee"]).await)),
            ("moderator", Some(self.session("mod-1", "Mo Mod", &["moderator"]).await)),
            ("admin", Some(self.session("admin-1", "Ad Admin", &["admin"]).await)),
        ];
        (req, agent, readers)
    }
}

fn pair(item: &Value) -> (Value, Value) {
    (item["assignee"].clone(), item["assigneeName"].clone())
}

// ---- unit ----

#[test]
fn ac_006_141_assignee_view_readings() {
    let agent = user_as("agent-1", &["employee"]);
    let other = user_as("agent-2", &["employee"]);
    let moderator = user_as("mod-1", &["moderator"]);
    let admin = user_as("admin-1", &["admin"]);
    let name = || Some("Andy Agent".to_owned());
    // No one holds it: null for every reader, whatever the stored name.
    for viewer in [None, Some(&agent), Some(&moderator)] {
        assert_eq!(assignee_view(viewer, None, name()), (None, None));
    }
    assert_eq!(assignee_view(Some(&agent), Some("agent-1"), name()), (Some("you"), name()));
    assert_eq!(assignee_view(Some(&other), Some("agent-1"), name()), (Some("agent"), None));
    assert_eq!(assignee_view(None, Some("agent-1"), name()), (Some("agent"), None));
    assert_eq!(assignee_view(Some(&moderator), Some("agent-1"), name()), (Some("agent"), name()));
    assert_eq!(assignee_view(Some(&admin), Some("agent-1"), name()), (Some("agent"), name()));
    // An erased assignee's name is never shown.
    for viewer in [None, Some(&agent), Some(&moderator), Some(&admin)] {
        assert_eq!(assignee_view(viewer, Some(crate::account::DELETED_SUBJECT), name()).1, None);
    }
}

#[test]
fn ac_006_141_queue_columns_read_the_assignee_without_a_join() {
    let cols = queue_columns().to_lowercase();
    assert!(cols.contains("assignee_subject") && cols.contains("assignee_name"), "{cols}");
    assert!(!cols.contains("join"), "{cols}");
}

// ---- API ----

#[tokio::test]
async fn ac_006_141_unassigned_is_null_for_every_reader() {
    with_h(|h| async move {
        let (req, _, readers) = h.readers_q().await;
        let number = h.file_one(&req).await;
        h.make_public_q(&number).await;
        for (label, cookie) in &readers {
            let item = h.item_q(cookie.as_deref(), &number).await.unwrap_or_else(|| panic!("{label} lists it"));
            assert_eq!(pair(&item), (Value::Null, Value::Null), "{label}");
        }
    })
    .await
}

#[tokio::test]
async fn ac_006_141_you_for_the_assignee_and_agent_for_others() {
    with_h(|h| async move {
        let (req, agent, readers) = h.readers_q().await;
        let number = h.file_one(&req).await;
        h.make_public_q(&number).await;
        h.assign_q(&agent, &number, "take", None).await;
        for (label, cookie) in &readers {
            let item = h.item_q(cookie.as_deref(), &number).await.unwrap();
            let want = if *label == "assignee" { "you" } else { "agent" };
            assert_eq!(item["assignee"], json!(want), "{label}");
        }
    })
    .await
}

#[tokio::test]
async fn ac_006_141_names_only_for_assignee_moderators_and_admins() {
    with_h(|h| async move {
        let (req, agent, readers) = h.readers_q().await;
        let number = h.file_one(&req).await;
        h.make_public_q(&number).await;
        h.assign_q(&agent, &number, "take", None).await;
        for (label, cookie) in &readers {
            let item = h.item_q(cookie.as_deref(), &number).await.unwrap();
            let want = if ["assignee", "moderator", "admin"].contains(label) { json!("Andy Agent") } else { Value::Null };
            assert_eq!(item["assigneeName"], want, "{label}");
        }
        // A `system:deleted` assignee gives every reader a null name.
        sqlx::query("UPDATE ticket SET assignee_subject = 'system:deleted', assignee_name = 'Andy Agent'")
            .execute(&h.pool)
            .await
            .unwrap();
        for (label, cookie) in &readers {
            let item = h.item_q(cookie.as_deref(), &number).await.unwrap();
            assert_eq!(pair(&item), (json!("agent"), Value::Null), "{label}");
        }
    })
    .await
}

#[tokio::test]
async fn ac_006_141_queue_matches_detail_for_every_reader() {
    with_h(|h| async move {
        let (req, agent, readers) = h.readers_q().await;
        let unassigned = h.file_one(&req).await;
        let held = h.file_one(&req).await;
        // A private one too: only those who can open it list it, and they agree with its page.
        let private = h.file_one(&req).await;
        h.make_public_q(&unassigned).await;
        h.make_public_q(&held).await;
        h.assign_q(&agent, &held, "take", None).await;
        h.assign_q(&agent, &private, "take", None).await;
        for (label, cookie) in &readers {
            for number in [&unassigned, &held, &private] {
                let (status, _, detail) = h.get(cookie.as_deref(), number).await;
                match h.item_q(cookie.as_deref(), number).await {
                    Some(item) => {
                        assert_eq!(status, StatusCode::OK, "{label} {number}");
                        assert_eq!(pair(&item), pair(&detail), "{label} {number}");
                    }
                    None => assert_eq!(status, StatusCode::NOT_FOUND, "{label} {number}"),
                }
            }
        }
    })
    .await
}

#[tokio::test]
async fn ac_006_141_no_subject_in_any_item() {
    with_h(|h| async move {
        let (req, agent, readers) = h.readers_q().await;
        let number = h.file_one(&req).await;
        h.make_public_q(&number).await;
        h.assign_q(&agent, &number, "take", None).await;
        for (label, cookie) in &readers {
            let (_, _, body) = h.list(cookie.as_deref(), "?tab=all").await;
            let text = body.to_string();
            assert!(!text.contains("agent-1"), "{label}: {text}");
            assert!(!text.contains("assigneeSubject"), "{label}: {text}");
        }
    })
    .await
}

#[tokio::test]
async fn ac_006_141_scope_unchanged_with_assignee_fields() {
    with_h(|h| async move {
        let (req, agent, readers) = h.readers_q().await;
        let other_user = readers[2].1.clone().unwrap();
        let private = h.file_one(&req).await;
        let public = h.file_one(&req).await;
        h.make_public_q(&public).await;
        let before_user = h.list(Some(&other_user), "?tab=all").await.2;
        let before_out = h.list(None, "?tab=all").await.2;
        h.assign_q(&agent, &private, "take", None).await;
        h.assign_q(&agent, &public, "take", None).await;
        for (cookie, before) in [(Some(other_user.as_str()), before_user), (None, before_out)] {
            let after = h.list(cookie, "?tab=all").await.2;
            assert_eq!(numbers(&after), [public.clone()]);
            assert_eq!(numbers(&after), numbers(&before));
            assert_eq!((&after["total"], &after["counts"]), (&before["total"], &before["counts"]));
        }
        let staff = h.list(Some(&agent), "?tab=all").await.2;
        assert_eq!(staff["total"].as_i64(), Some(2));
    })
    .await
}

#[tokio::test]
async fn ac_006_141_release_and_take_over_show_at_once() {
    with_h(|h| async move {
        let (req, agent, readers) = h.readers_q().await;
        let other = readers[4].1.clone().unwrap();
        let moderator = readers[5].1.clone().unwrap();
        let number = h.file_one(&req).await;
        let taken = h.assign_q(&agent, &number, "take", None).await;
        assert_eq!(h.item_q(Some(&agent), &number).await.unwrap()["assignee"], json!("you"));
        let from = h.get(Some(&other), &number).await.2["assignmentId"].as_i64();
        assert!(from.is_some(), "{taken}");
        h.assign_q(&other, &number, "take", from).await;
        assert_eq!(pair(&h.item_q(Some(&agent), &number).await.unwrap()), (json!("agent"), Value::Null));
        assert_eq!(pair(&h.item_q(Some(&other), &number).await.unwrap()), (json!("you"), json!("Olga Other")));
        assert_eq!(h.item_q(Some(&moderator), &number).await.unwrap()["assigneeName"], json!("Olga Other"));
        let from = h.get(Some(&other), &number).await.2["assignmentId"].as_i64();
        h.assign_q(&other, &number, "release", from).await;
        for cookie in [&agent, &other, &moderator] {
            assert_eq!(pair(&h.item_q(Some(cookie), &number).await.unwrap()), (Value::Null, Value::Null));
        }
    })
    .await
}

#[tokio::test]
async fn ac_006_141_list_stays_no_store_and_varies_on_cookie() {
    with_h(|h| async move {
        let (req, agent, readers) = h.readers_q().await;
        let number = h.file_one(&req).await;
        h.make_public_q(&number).await;
        h.assign_q(&agent, &number, "take", None).await;
        for (label, cookie) in &readers {
            for query in ["?tab=all", "?assignee=none", ""] {
                let (status, headers, _) = h.list(cookie.as_deref(), query).await;
                assert_eq!(status, StatusCode::OK, "{label} {query}");
                assert_private(&headers);
            }
        }
    })
    .await
}
