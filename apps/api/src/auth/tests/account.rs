//! CHG-033 tests: export, re-authentication, deletion and erasure (AC-003-39 to AC-003-48), with the same fake
//! identity provider and throwaway Postgres as the rest of SPEC-003.

use super::*;
use crate::account::{self, cli, registry::SUBJECT_COLUMNS, DELETED_SUBJECT};

const ORIGIN: &str = "http://localhost:8080";

impl Harness {
    async fn post(&self, path: &str, cookie: Option<&str>, origin: Option<&str>, ct: Option<&str>, body: &str) -> (StatusCode, HeaderMap, Value) {
        let mut req = Request::post(path);
        if let Some(c) = cookie {
            req = req.header(header::COOKIE, c);
        }
        if let Some(o) = origin {
            req = req.header(header::ORIGIN, o);
        }
        if let Some(ct) = ct {
            req = req.header(header::CONTENT_TYPE, ct);
        }
        let res = self.send(req.body(Body::from(body.to_owned())).unwrap()).await;
        let (status, headers) = (res.status(), res.headers().clone());
        let bytes = res.into_body().collect().await.unwrap().to_bytes();
        (status, headers, serde_json::from_slice(&bytes).unwrap_or(Value::Null))
    }

    async fn export(&self, cookie: &str) -> (StatusCode, HeaderMap, Value) {
        self.post("/api/me/export", Some(cookie), Some(ORIGIN), None, "").await
    }

    async fn delete(&self, cookie: &str) -> (StatusCode, HeaderMap, Value) {
        let body = json!({ "confirm": "delete my account" }).to_string();
        self.post("/api/me/deletion", Some(cookie), Some(ORIGIN), Some("application/json"), &body).await
    }

    /// Signs in with a fresh `auth_time`, so the sign-in is recent.
    async fn sign_in_recent(&self) -> String {
        self.set(Sig::Rs256, |c| c["auth_time"] = json!(now()));
        self.sign_in().await
    }

    async fn exec(&self, sql: &str) {
        sqlx::query(sql).execute(&self.pool).await.unwrap();
    }
}

fn ticket_sql(number: &str, subject: &str, name: &str, status: &str, summary: &str) -> String {
    format!(
        "INSERT INTO ticket (number, type, summary, description, affected_name, affected_role, affected_tenure_years, \
         impact, urgency, priority, author_subject, author_name, moderation_status, moderation_decided_at) VALUES \
         ('{number}', 'incident', '{summary}', 'desc', 'Pat', 'Dev', 3, 'low', 'low', 'P4', '{subject}', '{name}', '{status}', now())"
    )
}

fn reply_sql(ticket: &str, subject: &str, name: &str, status: &str, body: &str) -> String {
    format!(
        "INSERT INTO ticket_reply (ticket_number, body, author_subject, author_name, author_role, moderation_status) \
         VALUES ('{ticket}', '{body}', '{subject}', '{name}', 'agent', '{status}')"
    )
}

#[tokio::test]
async fn ac_003_39_registry_matches_every_subject_column() {
    with_harness(ORIGIN, |h| async move {
        let cols: Vec<(String, String)> = sqlx::query_as(
            "SELECT table_name::text, column_name::text FROM information_schema.columns \
             WHERE table_schema = current_schema() \
               AND (column_name IN ('subject', 'owner_sub') OR column_name LIKE '%\\_subject')",
        )
        .fetch_all(&h.pool)
        .await
        .unwrap();
        for (t, c) in &cols {
            assert!(SUBJECT_COLUMNS.iter().any(|r| r.table == t && r.column == c), "{t}.{c} is missing from the registry");
        }
        for r in SUBJECT_COLUMNS {
            assert!(cols.iter().any(|(t, c)| r.table == t && r.column == c), "{}.{} doesn't exist", r.table, r.column);
        }
    })
    .await
}

#[tokio::test]
async fn ac_003_40_export_returns_an_attachment_and_records_a_row() {
    with_harness(ORIGIN, |h| async move {
        let cookie = h.sign_in().await;
        let (status, headers, body) = h.export(&cookie).await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(headers[header::CONTENT_TYPE], "application/json; charset=utf-8");
        assert_eq!(headers[header::CACHE_CONTROL], "no-store");
        assert_eq!(headers[header::X_CONTENT_TYPE_OPTIONS], "nosniff");
        let date = &body["exportedAt"].as_str().unwrap()[..10];
        assert_eq!(
            headers[header::CONTENT_DISPOSITION].to_str().unwrap(),
            format!("attachment; filename=\"human-help-desk-data-{date}.json\"")
        );
        assert_eq!(h.count("SELECT count(*) FROM account_export WHERE subject = 'user-1'").await, 1);
        // Old rows are pruned with the insert.
        h.exec("INSERT INTO account_export (subject, created_at) VALUES ('other', now() - interval '2 hours')").await;
        h.export(&cookie).await;
        assert_eq!(h.count("SELECT count(*) FROM account_export WHERE subject = 'other'").await, 0);
    })
    .await
}

#[tokio::test]
async fn ac_003_40_export_refusals_run_in_order() {
    with_harness(ORIGIN, |h| async move {
        let (s, _, _) = h.post("/api/me/export", None, Some(ORIGIN), None, "").await;
        assert_eq!(s, StatusCode::UNAUTHORIZED);
        let cookie = h.sign_in().await;
        let (s, hd, b) = h.post("/api/me/export", Some(&cookie), None, None, "").await;
        assert_eq!((s, b["error"].as_str()), (StatusCode::FORBIDDEN, Some("Download your data from Human Help Desk itself.")));
        assert_eq!(hd[header::CACHE_CONTROL], "no-store");
        let (s, _, _) = h.post("/api/me/export", Some(&cookie), Some("http://evil.test"), None, "").await;
        assert_eq!(s, StatusCode::FORBIDDEN);
        let (s, _, _) = h.post("/api/me/export", Some(&cookie), Some(ORIGIN), None, &"x".repeat(1025)).await;
        assert_eq!(s, StatusCode::PAYLOAD_TOO_LARGE);
        assert_eq!(h.count("SELECT count(*) FROM account_export").await, 0);
        for _ in 0..3 {
            assert_eq!(h.export(&cookie).await.0, StatusCode::OK);
        }
        let (s, hd, b) = h.export(&cookie).await;
        assert_eq!(s, StatusCode::TOO_MANY_REQUESTS);
        assert_eq!(b["error"], "You can download your data 3 times an hour. Try again later.");
        let retry: i64 = hd[header::RETRY_AFTER].to_str().unwrap().parse().unwrap();
        assert!((3500..=3600).contains(&retry), "{retry}");
        assert_eq!(h.count("SELECT count(*) FROM account_export").await, 3);
    })
    .await
}

#[tokio::test]
async fn ac_003_41_ac_003_42_export_holds_the_account_rows_and_nothing_else() {
    with_harness(ORIGIN, |h| async move {
        let cookie = h.sign_in_recent().await;
        h.exec(&ticket_sql("INC0000001", "user-1", "Ada User", "published", "My printer")).await;
        h.exec(&ticket_sql("INC0000002", "user-1", "Ada User", "rejected", "Rude words")).await;
        h.exec("UPDATE ticket SET content_purged_at = now(), summary = '', description = '', affected_name = '', affected_role = '' WHERE number = 'INC0000002'").await;
        h.exec(&ticket_sql("INC0000003", "other-1", "Bob Other", "published", "Not mine")).await;
        h.exec(&reply_sql("INC0000001", "user-1", "Ada User", "published", "my own reply")).await;
        h.exec(&reply_sql("INC0000001", "other-1", "Bob Other", "published", "their reply")).await;
        h.exec("INSERT INTO moderation_decision (item_kind, ticket_number, moderator_subject, moderator_name, decision, note, content_sha256) \
                VALUES ('ticket', 'INC0000001', 'mod-1', 'Mo Derator', 'approve', 'secret note', repeat('a', 64))").await;
        h.exec("INSERT INTO chat_conversation (owner_sub, persona) VALUES ('user-1', 'tessellate')").await;
        h.exec("INSERT INTO chat_message (conversation_id, owner_sub, role, body, status) \
                SELECT id, 'user-1', 'user', 'hello bot', 'complete' FROM chat_conversation").await;
        let (status, _, doc) = h.export(&cookie).await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(doc["format"], "hhd-export/1");
        assert_eq!(doc["account"]["email"], "user@hhd.local");
        assert!(doc["account"]["authenticatedAt"].is_string());
        assert_eq!(doc["sessions"][0]["current"], true);
        let tickets = doc["tickets"].as_array().unwrap();
        assert_eq!(tickets.len(), 2);
        assert_eq!(tickets[0]["summary"], "My printer");
        assert_eq!(tickets[0]["moderation"]["decisions"][0], json!({ "decision": "approve", "createdAt": tickets[0]["moderation"]["decisions"][0]["createdAt"] }));
        assert_eq!((tickets[1]["summary"].as_str(), tickets[1]["contentDeleted"].as_bool()), (Some(""), Some(true)));
        assert_eq!(doc["replies"].as_array().unwrap().len(), 1);
        assert_eq!(doc["chat"]["messages"][0]["body"], "hello bot");
        assert_eq!(doc["notIncluded"].as_array().unwrap().len(), 5);
        let text = doc.to_string();
        for leak in ["other-1", "Bob Other", "Not mine", "their reply", "mod-1", "Mo Derator", "secret note", "id_hash", "idToken", "scores"] {
            assert!(!text.contains(leak), "the export leaks {leak}");
        }
    })
    .await
}

#[tokio::test]
async fn ac_003_41_export_marks_internal_notes() {
    with_harness(ORIGIN, |h| async move {
        let cookie = h.sign_in_recent().await;
        h.exec(&ticket_sql("INC0000001", "other-1", "Bob Other", "published", "Their printer")).await;
        h.exec(&reply_sql("INC0000001", "user-1", "Ada User", "published", "my reply")).await;
        h.exec(&reply_sql("INC0000001", "user-1", "Ada User", "published", "my note")).await;
        h.exec("UPDATE ticket_reply SET internal = true WHERE body = 'my note'").await;
        // A note about the account by someone else isn't exported, as other people's replies aren't (AC-003-42).
        h.exec(&reply_sql("INC0000001", "other-1", "Bob Other", "published", "their note")).await;
        h.exec("UPDATE ticket_reply SET internal = true WHERE body = 'their note'").await;
        let (status, _, doc) = h.export(&cookie).await;
        assert_eq!(status, StatusCode::OK);
        let replies = doc["replies"].as_array().unwrap();
        let flags: Vec<(&str, bool)> =
            replies.iter().map(|r| (r["body"].as_str().unwrap(), r["internal"].as_bool().unwrap())).collect();
        assert_eq!(flags, [("my reply", false), ("my note", true)]);
        assert!(!doc.to_string().contains("their note"));
    })
    .await
}

#[tokio::test]
async fn ac_003_43_reauth_login_asks_for_credentials_again() {
    with_harness(ORIGIN, |h| async move {
        let res = h.send(Request::get("/api/auth/login?reauth=1").body(Body::empty()).unwrap()).await;
        let location = res.headers()[header::LOCATION].to_str().unwrap().to_owned();
        let params: std::collections::HashMap<String, String> = reqwest::Url::parse(&location).unwrap().query_pairs().into_owned().collect();
        assert_eq!((params["prompt"].as_str(), params["max_age"].as_str()), ("login", "0"));
        assert_eq!(h.count("SELECT count(*) FROM auth_login WHERE reauth").await, 1);
        // Any other value is ignored (AC-003-3).
        let (params, _, _) = h.login(None).await;
        assert!(!params.contains_key("prompt"));
    })
    .await
}

/// A full re-auth round trip with the given `auth_time` offset from now (`None`: no claim).
async fn reauth(h: &Harness, offset: Option<i64>) -> axum::response::Response {
    h.set(Sig::Rs256, move |c| {
        if let Some(o) = offset {
            c["auth_time"] = json!(now() + o);
        }
    });
    let res = h.send(Request::get("/api/auth/login?reauth=1&returnTo=%2Faccount%2Fdelete").body(Body::empty()).unwrap()).await;
    let location = res.headers()[header::LOCATION].to_str().unwrap().to_owned();
    let params: std::collections::HashMap<String, String> = reqwest::Url::parse(&location).unwrap().query_pairs().into_owned().collect();
    let cookie = res.headers()[header::SET_COOKIE].to_str().unwrap().split(';').next().unwrap().to_owned();
    {
        let mut st = h.fake.0.lock().unwrap();
        st.challenge = Some(params["code_challenge"].clone());
        st.nonce = Some(params["nonce"].clone());
    }
    let uri = format!("/api/auth/callback?code={GOOD_CODE}&state={}", urlencode(&params["state"]));
    h.send(Request::get(uri).header(header::COOKIE, cookie).body(Body::empty()).unwrap()).await
}

#[tokio::test]
async fn ac_003_43_reauth_needs_a_fresh_auth_time() {
    with_harness(ORIGIN, |h| async move {
        h.store_choice("user-1", "user").await;
        for stale in [None, Some(-120)] {
            let res = reauth(&h, stale).await;
            assert_eq!(res.headers()[header::LOCATION], "/sign-in?error=1", "{stale:?}");
            assert!(session_cookie(&res).is_none());
        }
        let res = reauth(&h, Some(0)).await;
        assert_eq!(res.headers()[header::LOCATION], "/account/delete");
        let cookie = session_cookie(&res).unwrap();
        assert_eq!(h.count("SELECT count(*) FROM auth_session WHERE authenticated_at IS NOT NULL").await, 1);
        assert_eq!(h.me(Some(&cookie)).await.2["signedInRecently"], true);
    })
    .await
}

#[tokio::test]
async fn ac_003_7_signed_in_recently_is_false_without_or_after_ten_minutes() {
    with_harness(ORIGIN, |h| async move {
        let cookie = h.sign_in().await;
        assert_eq!(h.me(Some(&cookie)).await.2["signedInRecently"], false);
        let cookie = h.sign_in_recent().await;
        assert_eq!(h.me(Some(&cookie)).await.2["signedInRecently"], true);
        h.exec("UPDATE auth_session SET authenticated_at = now() - interval '11 minutes'").await;
        let me = h.me(Some(&cookie)).await.2;
        assert_eq!(me["signedInRecently"], false);
        assert!(me.get("authenticatedAt").is_none(), "never sent to the browser (AC-003-6)");
    })
    .await
}

#[tokio::test]
async fn ac_003_44_deletion_refusals_run_in_order() {
    with_harness(ORIGIN, |h| async move {
        let ok = json!({ "confirm": "delete my account" }).to_string();
        let (s, _, _) = h.post("/api/me/deletion", None, Some(ORIGIN), Some("application/json"), &ok).await;
        assert_eq!(s, StatusCode::UNAUTHORIZED);
        let cookie = h.sign_in().await;
        let c = Some(cookie.as_str());
        let (s, _, b) = h.post("/api/me/deletion", c, None, Some("application/json"), &ok).await;
        assert_eq!((s, b["error"].as_str()), (StatusCode::FORBIDDEN, Some("Delete your account from Human Help Desk itself.")));
        let (s, _, _) = h.post("/api/me/deletion", c, Some(ORIGIN), Some("text/plain"), &ok).await;
        assert_eq!(s, StatusCode::UNSUPPORTED_MEDIA_TYPE);
        let (s, _, _) = h.post("/api/me/deletion", c, Some(ORIGIN), Some("application/json"), &"x".repeat(1025)).await;
        assert_eq!(s, StatusCode::PAYLOAD_TOO_LARGE);
        for bad in [r#"{"confirm":"Delete my account"}"#, r#"{"confirm":"delete my account","x":1}"#, "{}", "nope"] {
            let (s, _, b) = h.post("/api/me/deletion", c, Some(ORIGIN), Some("application/json"), bad).await;
            assert_eq!((s, b["error"].as_str()), (StatusCode::BAD_REQUEST, Some("Type delete my account to confirm.")), "{bad}");
        }
        let (s, hd, b) = h.delete(&cookie).await;
        assert_eq!((s, b["code"].as_str()), (StatusCode::FORBIDDEN, Some("reauth_required")));
        assert_eq!(hd[header::CACHE_CONTROL], "no-store");
        // Staff are refused before the recent-sign-in check.
        h.set(Sig::Rs256, |c| c["roles"] = json!(["moderator"]));
        let staff = h.sign_in().await;
        let (s, _, b) = h.delete(&staff).await;
        assert_eq!((s, b["error"].as_str()), (StatusCode::CONFLICT, Some("Moderator and Admin accounts are removed by an administrator.")));
        assert_eq!(h.count("SELECT count(*) FROM account_deletion").await, 0);
    })
    .await
}

#[tokio::test]
async fn ac_003_44_deletion_ends_every_session_and_returns_the_end_session_url() {
    with_harness(ORIGIN, |h| async move {
        let other = h.sign_in().await;
        let cookie = h.sign_in_recent().await;
        let (s, hd, b) = h.delete(&cookie).await;
        assert_eq!(s, StatusCode::OK);
        assert_eq!(hd[header::CACHE_CONTROL], "no-store");
        assert!(set_cookies_of(&hd).iter().any(|c| c.starts_with("hhd_session=;")));
        assert!(b["endSessionUrl"].as_str().unwrap().contains("id_token_hint="));
        assert!(b["requestId"].is_string());
        assert_eq!(h.sessions().await, 0);
        assert_eq!(h.me(Some(&other)).await.0, StatusCode::UNAUTHORIZED);
        assert_eq!(h.count("SELECT count(*) FROM account_deletion WHERE subject = 'user-1' AND completed_at IS NULL").await, 1);
    })
    .await
}

fn set_cookies_of(h: &HeaderMap) -> Vec<String> {
    h.get_all(header::SET_COOKIE).iter().map(|v| v.to_str().unwrap().to_owned()).collect()
}

#[tokio::test]
async fn ac_003_45_erase_deletes_purges_and_anonymizes() {
    with_harness(ORIGIN, |h| async move {
        let cookie = h.sign_in_recent().await;
        h.exec(&ticket_sql("INC0000001", "user-1", "Ada User", "published", "kept")).await;
        h.exec(&ticket_sql("INC0000002", "user-1", "Ada User", "held", "held one")).await;
        h.exec(&ticket_sql("INC0000003", "user-1", "Ada User", "rejected", "rejected one")).await;
        h.exec(&reply_sql("INC0000001", "other-1", "Bob", "published", "their reply")).await;
        h.exec(&reply_sql("INC0000002", "other-1", "Bob", "published", "goes with the ticket")).await;
        h.exec("INSERT INTO moderation_appeal (item_kind, ticket_number, author_subject, author_name, reason, status) \
                VALUES ('ticket', 'INC0000003', 'user-1', 'Ada User', 'please', 'open')").await;
        h.exec("UPDATE ticket SET appeal_open = true WHERE number = 'INC0000003'").await;
        h.exec("INSERT INTO moderation_decision (item_kind, ticket_number, moderator_subject, moderator_name, decision, content_sha256) \
                VALUES ('ticket', 'INC0000001', 'user-1', 'Ada User', 'approve', repeat('a', 64))").await;
        h.exec("INSERT INTO chat_conversation (owner_sub, persona) VALUES ('user-1', 'tessellate')").await;
        h.exec("INSERT INTO chat_cleared_send (owner_sub, created_at) VALUES ('user-1', now())").await;
        h.exec("INSERT INTO llm_usage (owner_sub, use_case, backend, model, status, reserved_micros) VALUES ('user-1', 'chat', 'fake', 'm', 'reserved', 1)").await;
        h.exec("INSERT INTO account_type (subject, account_type) VALUES ('user-1', 'user')").await;
        h.exec("INSERT INTO account_type_change (subject, from_type, to_type) VALUES ('user-1', NULL, 'user')").await;
        assert_eq!(h.delete(&cookie).await.0, StatusCode::OK);
        for (sql, want) in [
            ("SELECT count(*) FROM ticket WHERE number = 'INC0000002'", 0),
            ("SELECT count(*) FROM ticket_reply WHERE body = 'goes with the ticket'", 0),
            ("SELECT count(*) FROM ticket WHERE number = 'INC0000003' AND summary = '' AND content_purged_at IS NOT NULL AND NOT appeal_open", 1),
            ("SELECT count(*) FROM ticket WHERE number = 'INC0000001' AND summary = 'kept' AND author_subject = 'system:deleted' AND author_name = ''", 1),
            ("SELECT count(*) FROM moderation_appeal", 0),
            ("SELECT count(*) FROM moderation_decision WHERE moderator_subject = 'system:deleted' AND moderator_name = ''", 1),
            ("SELECT count(*) FROM chat_conversation", 0),
            ("SELECT count(*) FROM chat_cleared_send", 0),
            ("SELECT count(*) FROM llm_usage WHERE owner_sub IS NULL", 1),
            ("SELECT count(*) FROM account_type", 0),
            ("SELECT count(*) FROM account_type_change", 1),
            ("SELECT count(*) FROM ticket_reply WHERE body = 'their reply' AND author_subject = 'other-1'", 1),
        ] {
            assert_eq!(h.count(sql).await, want, "{sql}");
        }
        for r in SUBJECT_COLUMNS.iter().filter(|r| r.table != "account_deletion" && r.table != "account_type_change") {
            let n = h.count(&format!("SELECT count(*) FROM {} WHERE {} = 'user-1'", r.table, r.column)).await;
            assert_eq!(n, 0, "{}.{} still holds the subject", r.table, r.column);
        }
    })
    .await
}

#[tokio::test]
async fn ac_003_44_a_second_request_returns_the_open_one() {
    with_harness(ORIGIN, |h| async move {
        h.exec("INSERT INTO account_deletion (subject) VALUES ('user-1')").await;
        // The callback refuses this account, so put a recent session in directly.
        let id = "racing-session-id-0123456789abcdef0123456789";
        sqlx::query("INSERT INTO auth_session (id_hash, subject, name, email, roles, id_token, authenticated_at) VALUES ($1, 'user-1', 'Ada', 'a@x', '{user}', 'tok', now())")
            .bind(hash(id))
            .execute(&h.pool)
            .await
            .unwrap();
        let (s, _, b) = h.delete(&format!("hhd_session={id}")).await;
        assert_eq!(s, StatusCode::OK);
        let open: i64 = sqlx::query_scalar("SELECT id FROM account_deletion").fetch_one(&h.pool).await.unwrap();
        assert_eq!(b["requestId"], open.to_string());
        assert_eq!(h.count("SELECT count(*) FROM account_deletion").await, 1);
        assert_eq!(h.sessions().await, 1, "the racing request changes nothing else");
    })
    .await
}

#[tokio::test]
async fn ac_003_46_no_reader_sees_or_is_a_deleted_author() {
    let staff = CurrentUser { subject: "mod-1".into(), roles: vec!["moderator".into()], ..Default::default() };
    let deleted = CurrentUser { subject: DELETED_SUBJECT.into(), roles: vec!["user".into()], ..Default::default() };
    assert!(!shows_author_name(Some(&staff), DELETED_SUBJECT));
    assert!(!shows_author_name(Some(&deleted), DELETED_SUBJECT));
    assert!(!deleted.can_reply_to(DELETED_SUBJECT));
    assert!(!deleted.is_author(DELETED_SUBJECT));
    assert!(shows_author_name(Some(&staff), "user-1"));
}

/// `can_read` goes through `is_author` (issue #77): a viewer carrying a `system:` subject never reads a held,
/// private item as its author, while a real author still does.
#[test]
fn ac_003_46_can_read_never_treats_a_system_subject_as_author() {
    for sub in [DELETED_SUBJECT, "system:seed"] {
        let viewer = CurrentUser { subject: sub.into(), roles: vec!["user".into()], ..Default::default() };
        assert!(!can_read(Some(&viewer), sub, "held", false), "{sub}");
    }
    let author = CurrentUser { subject: "user-1".into(), roles: vec!["user".into()], ..Default::default() };
    assert!(can_read(Some(&author), "user-1", "held", false));
}

#[tokio::test]
async fn ac_003_47_pending_deletion_and_reserved_subjects_get_no_session() {
    with_harness(ORIGIN, |h| async move {
        h.exec("INSERT INTO account_deletion (subject) VALUES ('user-1')").await;
        let res = h.sign_in_with(None, None, GOOD_CODE).await;
        assert_eq!(res.headers()[header::LOCATION], "/sign-in?error=deleted");
        assert!(session_cookie(&res).is_none());
        for sub in ["system:deleted", "system:seed"] {
            h.set(Sig::Rs256, move |c| c["sub"] = json!(sub));
            let res = h.sign_in_with(None, None, GOOD_CODE).await;
            assert_eq!(res.headers()[header::LOCATION], "/sign-in?error=1", "{sub}");
        }
        assert_eq!(h.sessions().await, 0);
        let dup = sqlx::query("INSERT INTO account_deletion (subject) VALUES ('user-1')").execute(&h.pool).await;
        assert!(dup.is_err(), "at most one open request per subject");
    })
    .await
}

/// A callback racing a deletion: the pending check and the session insert run under the account's lock, so the
/// callback waits for the deletion to commit, then sees the open row and makes no session (AC-003-47, AC-003-44).
#[tokio::test]
async fn ac_003_47_callback_racing_a_deletion_gets_no_session() {
    with_harness(ORIGIN, |h| async move {
        let mut tx = h.pool.begin().await.unwrap();
        account::lock(&mut tx, "user-1").await.unwrap();
        let sign_in = h.sign_in_with(None, None, GOOD_CODE);
        tokio::pin!(sign_in);
        let early = tokio::time::timeout(Duration::from_secs(2), &mut sign_in).await;
        assert!(early.is_err(), "the callback must wait for the account's lock");
        sqlx::query("INSERT INTO account_deletion (subject) VALUES ('user-1')").execute(&mut *tx).await.unwrap();
        sqlx::query("DELETE FROM auth_session WHERE subject = 'user-1'").execute(&mut *tx).await.unwrap();
        tx.commit().await.unwrap();
        let res = sign_in.await;
        assert_eq!(res.headers()[header::LOCATION], "/sign-in?error=deleted");
        assert!(session_cookie(&res).is_none());
        assert_eq!(h.sessions().await, 0);
    })
    .await
}

/// Two `complete` runs of one ID (issue #77): the second waits for the account's lock, then finds the request
/// already completed and fails instead of printing `completed` a second time.
#[tokio::test]
async fn ac_003_48_concurrent_complete_reports_once() {
    with_harness(ORIGIN, |h| async move {
        h.exec("INSERT INTO account_deletion (subject) VALUES ('user-1')").await;
        let id: i64 = sqlx::query_scalar("SELECT id FROM account_deletion WHERE subject = 'user-1'").fetch_one(&h.pool).await.unwrap();
        let mut tx = h.pool.begin().await.unwrap();
        account::lock(&mut tx, "user-1").await.unwrap();
        let second = cli::complete(&h.pool, id);
        tokio::pin!(second);
        let early = tokio::time::timeout(Duration::from_secs(2), &mut second).await;
        assert!(early.is_err(), "complete must wait for the account's lock");
        // The first run completes the request while the second waits.
        sqlx::query("UPDATE account_deletion SET completed_at = now(), subject = NULL WHERE id = $1")
            .bind(id)
            .execute(&mut *tx)
            .await
            .unwrap();
        tx.commit().await.unwrap();
        let err = second.await.expect_err("the second run must fail");
        assert!(err.contains(&format!("no open deletion request with id {id}")), "{err}");
        assert_eq!(h.count("SELECT count(*) FROM account_deletion WHERE completed_at IS NOT NULL").await, 1);
    })
    .await
}

#[test]
fn ac_003_48_cli_parses_only_its_two_subcommands() {
    let a = |v: &[&str]| v.iter().map(|s| s.to_string()).collect::<Vec<_>>();
    assert_eq!(cli::parse(&a(&[])), Ok(cli::Command::Serve));
    assert_eq!(cli::parse(&a(&["account-deletions", "list"])), Ok(cli::Command::List));
    assert_eq!(cli::parse(&a(&["account-deletions", "complete", "7"])), Ok(cli::Command::Complete(7)));
    for bad in [&["serve"][..], &["account-deletions"], &["account-deletions", "complete", "x"], &["account-deletions", "list", "x"]] {
        assert_eq!(cli::parse(&a(bad)), Err(cli::USAGE.to_owned()), "{bad:?}");
    }
}

#[tokio::test]
async fn ac_003_48_list_and_complete() {
    with_harness(ORIGIN, |h| async move {
        h.exec("INSERT INTO account_deletion (subject, requested_at) VALUES ('user-1', now() - interval '3 days')").await;
        h.exec("INSERT INTO account_deletion (subject, completed_at) VALUES (NULL, now() - interval '91 days')").await;
        h.exec(&ticket_sql("INC0000009", "user-1", "Ada", "published", "late write")).await;
        let list = cli::list(&h.pool).await.unwrap();
        assert_eq!(list.lines().count(), 1);
        assert!(list.contains("\t3 days\tuser-1"), "{list}");
        let id: i64 = sqlx::query_scalar("SELECT id FROM account_deletion WHERE subject = 'user-1'").fetch_one(&h.pool).await.unwrap();
        let out = cli::complete(&h.pool, id).await.unwrap();
        assert!(out.contains("ticket.anonymized\t1"), "{out}");
        assert_eq!(h.count("SELECT count(*) FROM account_deletion").await, 1, "the 91-day-old row is pruned");
        assert_eq!(h.count("SELECT count(*) FROM account_deletion WHERE subject IS NULL AND completed_at IS NOT NULL").await, 1);
        assert!(cli::list(&h.pool).await.unwrap().is_empty());
        assert!(cli::complete(&h.pool, id).await.is_err());
        assert!(cli::complete(&h.pool, 999_999).await.is_err());
        // Completing lifts the sign-in block.
        assert!(session_cookie(&h.sign_in_with(None, None, GOOD_CODE).await).is_some());
        account::warn_waiting(&h.pool).await.unwrap();
    })
    .await
}

// ---- CHG-047: Agent access (AC-003-39, AC-003-41, AC-003-45, AC-003-46 as modified) ----

const REVOKE_SQL: &str = "INSERT INTO agent_revocation (subject, reason, revoked_by_subject, revoked_by_name) VALUES ('user-1', 'private reason', 'admin-1', 'Ann Admin')";

#[tokio::test]
async fn ac_003_41_export_has_agent_access_without_reason_or_admin() {
    with_harness(ORIGIN, |h| async move {
        let cookie = h.sign_in_recent().await;
        let (_, _, doc) = h.export(&cookie).await;
        assert_eq!((doc["agentAccess"].clone(), doc["agentAccessChanges"].clone()), (Value::Null, json!([])));
        assert!(doc.get("agentAccessChangesMade").is_none(), "only for an Admin");
        h.exec(REVOKE_SQL).await;
        h.exec("INSERT INTO agent_access_change (subject, action, admin_subject, reason) VALUES ('user-1', 'revoke', 'admin-1', 'private reason')").await;
        h.exec("INSERT INTO agent_access_change (subject, action, admin_subject, reason) VALUES ('other-1', 'revoke', 'admin-1', 'other reason')").await;
        let (status, _, doc) = h.export(&cookie).await;
        assert_eq!(status, StatusCode::OK);
        assert!(doc["agentAccess"]["revokedAt"].as_str().unwrap().ends_with('Z'));
        assert_eq!(doc["agentAccess"].as_object().unwrap().len(), 1);
        assert_eq!(doc["agentAccessChanges"].as_array().unwrap().len(), 1);
        assert_eq!(doc["agentAccessChanges"][0]["action"], "revoke");
        assert_eq!(doc["agentAccessChanges"][0].as_object().unwrap().len(), 2);
        assert_eq!(doc["account"]["agentRevoked"], true);
        assert!(doc["notIncluded"].as_array().unwrap().contains(&json!("The reason an administrator gave for turning off Agent, and who did it.")));
        let text = doc.to_string();
        for leak in ["private reason", "other reason", "admin-1", "Ann Admin", "other-1"] {
            assert!(!text.contains(leak), "the export leaks {leak}");
        }
        // An Admin's export lists the changes it made, with no other account in them.
        h.set(Sig::Rs256, |c| {
            c["sub"] = json!("admin-1");
            c["roles"] = json!(["admin"]);
            c["auth_time"] = json!(now());
        });
        let admin = h.sign_in().await;
        let (_, _, doc) = h.export(&admin).await;
        let made = doc["agentAccessChangesMade"].as_array().unwrap();
        assert_eq!(made.len(), 2);
        assert!(made.iter().all(|m| m.as_object().unwrap().keys().cloned().collect::<Vec<_>>() == ["action", "changedAt"]));
        let text = doc.to_string();
        for leak in ["private reason", "other reason", "user-1", "other-1"] {
            assert!(!text.contains(leak), "the Admin's export leaks {leak}");
        }
    })
    .await
}

#[tokio::test]
async fn ac_003_45_erase_removes_agent_revocation_and_anonymizes_revoked_by() {
    with_harness(ORIGIN, |h| async move {
        let cookie = h.sign_in_recent().await;
        h.exec(REVOKE_SQL).await;
        h.exec("INSERT INTO agent_revocation (subject, reason, revoked_by_subject, revoked_by_name) VALUES ('other-1', 'r', 'user-1', 'Ada User')").await;
        h.exec("INSERT INTO agent_access_change (subject, action, admin_subject, reason) VALUES ('user-1', 'revoke', 'admin-1', 'r')").await;
        h.exec("INSERT INTO agent_access_change (subject, action, admin_subject, reason) VALUES ('other-1', 'revoke', 'user-1', 'r')").await;
        let (status, _, _) = h.delete(&cookie).await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(h.count("SELECT count(*) FROM agent_revocation WHERE subject = 'user-1'").await, 0);
        assert_eq!(h.count("SELECT count(*) FROM agent_revocation WHERE subject = 'other-1' AND revoked_by_subject = 'system:deleted' AND revoked_by_name = ''").await, 1);
        assert_eq!(h.count("SELECT count(*) FROM agent_access_change").await, 2, "kept by the 90-day trigger");
    })
    .await
}

#[tokio::test]
async fn ac_003_46_deleted_admin_has_no_revoked_by_name() {
    with_harness(ORIGIN, |h| async move {
        h.exec("INSERT INTO account_type (subject, account_type) VALUES ('other-1', 'user')").await;
        h.exec("INSERT INTO agent_revocation (subject, reason, revoked_by_subject, revoked_by_name) VALUES ('other-1', 'r', 'system:deleted', 'Leftover')").await;
        h.set(Sig::Rs256, |c| {
            c["sub"] = json!("admin-2");
            c["roles"] = json!(["admin"]);
        });
        let admin = h.sign_in().await;
        let res = h.send(Request::get("/api/admin/agents?status=revoked").header(header::COOKIE, admin).body(Body::empty()).unwrap()).await;
        let bytes = res.into_body().collect().await.unwrap().to_bytes();
        let body: Value = serde_json::from_slice(&bytes).unwrap();
        assert_eq!(body["items"][0]["revokedBy"], Value::Null);
    })
    .await
}

// ---- CHG-050: state changes (AC-003-41, AC-003-45, AC-003-46 as modified) ----

fn change_sql(ticket: &str, subject: &str, name: &str, role: &str) -> String {
    format!(
        "INSERT INTO ticket_state_change (ticket_number, from_state, to_state, actor_subject, actor_name, actor_role, created_at) \
         VALUES ('{ticket}', 'new', 'resolved', '{subject}', '{name}', '{role}', now())"
    )
}

#[tokio::test]
async fn ac_003_41_export_lists_state_changes_made() {
    with_harness(ORIGIN, |h| async move {
        let cookie = h.sign_in_recent().await;
        h.exec(&ticket_sql("INC0000001", "user-1", "Ada User", "published", "Mine")).await;
        h.exec(&ticket_sql("INC0000002", "other-1", "Olly Other", "published", "Theirs")).await;
        h.exec(&change_sql("INC0000002", "user-1", "Ada User", "agent")).await;
        h.exec(&change_sql("INC0000001", "other-1", "Olly Other", "agent")).await;
        let (status, _, doc) = h.export(&cookie).await;
        assert_eq!(status, StatusCode::OK);
        let made = doc["ticketStateChanges"].as_array().unwrap();
        assert_eq!(made.len(), 1, "only the changes the account made");
        assert_eq!(made[0]["ticketNumber"], "INC0000002");
        assert_eq!((made[0]["from"].as_str(), made[0]["to"].as_str(), made[0]["role"].as_str()), (Some("new"), Some("resolved"), Some("agent")));
        assert!(made[0]["at"].as_str().unwrap().ends_with('Z'));
        assert_eq!(made[0].as_object().unwrap().len(), 5);
        assert!(!doc.to_string().contains("Olly Other"), "others' changes aren't exported");
        assert!(doc["notIncluded"].as_array().unwrap().contains(&json!(
            "Other people's replies, edits, state changes and assignee changes, even on your own tickets and articles. Read them on the site."
        )));
    })
    .await
}

#[tokio::test]
async fn ac_003_45_erasure_anonymizes_state_change_actors() {
    with_harness(ORIGIN, |h| async move {
        let cookie = h.sign_in_recent().await;
        h.exec(&ticket_sql("INC0000002", "other-1", "Olly Other", "published", "Theirs")).await;
        h.exec(&change_sql("INC0000002", "user-1", "Ada User", "agent")).await;
        h.exec(&change_sql("INC0000002", "other-1", "Olly Other", "requester")).await;
        let (status, _, _) = h.delete(&cookie).await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(h.count("SELECT count(*) FROM ticket_state_change").await, 2, "the rows stay");
        assert_eq!(h.count("SELECT count(*) FROM ticket_state_change WHERE actor_subject = 'user-1' OR actor_name = 'Ada User'").await, 0);
        assert_eq!(h.count("SELECT count(*) FROM ticket_state_change WHERE actor_subject = 'system:deleted' AND actor_name = ''").await, 1);
    })
    .await
}

#[tokio::test]
async fn ac_003_46_deleted_actor_has_no_name() {
    with_harness(ORIGIN, |h| async move {
        h.exec(&ticket_sql("INC0000002", "other-1", "Olly Other", "published", "Theirs")).await;
        h.exec(&change_sql("INC0000002", DELETED_SUBJECT, "Leftover", "agent")).await;
        let admin = CurrentUser { subject: "admin-1".into(), roles: vec!["admin".into()], ..Default::default() };
        let deleted = CurrentUser { subject: DELETED_SUBJECT.into(), roles: vec!["employee".into()], ..Default::default() };
        for viewer in [None, Some(&admin), Some(&deleted)] {
            let changes = crate::tickets::state::fetch_changes(&h.pool, "INC0000002", viewer).await.unwrap();
            assert_eq!(changes.len(), 1);
            assert_eq!(changes[0].actor_name, None, "no reader sees a deleted actor's name");
        }
    })
    .await
}

// ---- CHG-051: notification read marks (AC-003-41, AC-003-45 as modified) ----

fn read_sql(subject: &str, kind: &str, id: i64) -> String {
    format!("INSERT INTO notification_read (subject, item_kind, item_id) VALUES ('{subject}', '{kind}', {id})")
}

#[tokio::test]
async fn ac_003_41_export_lists_notification_reads() {
    with_harness(ORIGIN, |h| async move {
        let cookie = h.sign_in_recent().await;
        h.exec(&read_sql("user-1", "state", 12)).await;
        h.exec(&read_sql("other-1", "reply", 34)).await;
        let (status, _, doc) = h.export(&cookie).await;
        assert_eq!(status, StatusCode::OK);
        let reads = doc["notificationReads"].as_array().unwrap();
        assert_eq!(reads.len(), 1, "only the account's own marks");
        assert_eq!(reads[0]["id"], "state:12");
        assert!(reads[0]["readAt"].as_str().unwrap().ends_with('Z'));
        assert_eq!(reads[0].as_object().unwrap().len(), 2);
        assert!(doc["notIncluded"].as_array().unwrap().contains(&json!(
            "Your notifications, which are worked out from your tickets, the tickets assigned to you, and other people's replies and changes. Read them on the site."
        )));
    })
    .await
}

#[tokio::test]
async fn ac_003_45_erasure_deletes_notification_reads() {
    with_harness(ORIGIN, |h| async move {
        let cookie = h.sign_in_recent().await;
        h.exec(&read_sql("user-1", "state", 12)).await;
        h.exec(&read_sql("user-1", "decision", 5)).await;
        h.exec(&read_sql("other-1", "reply", 34)).await;
        let (status, _, _) = h.delete(&cookie).await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(h.count("SELECT count(*) FROM notification_read WHERE subject = 'user-1'").await, 0);
        assert_eq!(h.count("SELECT count(*) FROM notification_read").await, 1, "other accounts keep theirs");
    })
    .await
}

// ---- CHG-056: assignment (AC-003-41, AC-003-45, AC-003-46 as modified) ----

fn assignment_sql(ticket: &str, subject: &str, name: &str, action: &str) -> String {
    format!(
        "INSERT INTO ticket_assignment_change (ticket_number, action, actor_subject, actor_name, created_at) \
         VALUES ('{ticket}', '{action}', '{subject}', '{name}', now() - interval '1 minute')"
    )
}

fn assign_sql(ticket: &str, subject: &str, name: &str) -> String {
    format!("UPDATE ticket SET assignee_subject = '{subject}', assignee_name = '{name}' WHERE number = '{ticket}'")
}

#[tokio::test]
async fn ac_003_41_export_lists_assignments() {
    with_harness(ORIGIN, |h| async move {
        let cookie = h.sign_in_recent().await;
        h.exec(&ticket_sql("INC0000002", "other-1", "Olly Other", "published", "Theirs")).await;
        h.exec(&ticket_sql("INC0000003", "other-1", "Olly Other", "published", "Also theirs")).await;
        h.exec(&assignment_sql("INC0000002", "user-1", "Ada User", "take")).await;
        h.exec(&assignment_sql("INC0000003", "other-2", "Olga", "take")).await;
        h.exec(&assign_sql("INC0000002", "user-1", "Ada User")).await;
        h.exec(&assign_sql("INC0000003", "other-2", "Olga")).await;
        let (status, _, doc) = h.export(&cookie).await;
        assert_eq!(status, StatusCode::OK);
        let made = doc["ticketAssignmentChanges"].as_array().unwrap();
        assert_eq!(made.len(), 1, "only the changes the account made");
        assert_eq!((made[0]["ticketNumber"].as_str(), made[0]["action"].as_str()), (Some("INC0000002"), Some("take")));
        assert!(made[0]["at"].as_str().unwrap().ends_with('Z'));
        assert_eq!(made[0].as_object().unwrap().len(), 3);
        assert_eq!(doc["assignedTickets"], json!(["INC0000002"]));
        assert!(!doc.to_string().contains("Olga"), "others' changes aren't exported");
        assert!(doc["notIncluded"].as_array().unwrap().contains(&json!(
            "Other people's replies, edits, state changes and assignee changes, even on your own tickets and articles. Read them on the site."
        )));
    })
    .await
}

#[tokio::test]
async fn ac_003_45_erasure_releases_and_anonymizes_assignments() {
    with_harness(ORIGIN, |h| async move {
        let cookie = h.sign_in_recent().await;
        h.exec(&ticket_sql("INC0000002", "other-1", "Olly Other", "published", "Theirs")).await;
        h.exec(&ticket_sql("INC0000003", "other-1", "Olly Other", "published", "Also theirs")).await;
        h.exec(&assignment_sql("INC0000002", "user-1", "Ada User", "take")).await;
        h.exec(&assign_sql("INC0000002", "user-1", "Ada User")).await;
        h.exec(&assignment_sql("INC0000003", "other-2", "Olga", "take")).await;
        h.exec(&assign_sql("INC0000003", "other-2", "Olga")).await;
        let (status, _, _) = h.delete(&cookie).await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(h.count("SELECT count(*) FROM ticket WHERE assignee_subject IS NULL AND number = 'INC0000002'").await, 1);
        assert_eq!(h.count("SELECT count(*) FROM ticket WHERE assignee_subject = 'other-2'").await, 1, "others keep theirs");
        assert_eq!(h.count("SELECT count(*) FROM ticket_assignment_change WHERE actor_subject = 'user-1' OR actor_name = 'Ada User'").await, 0);
        let history: Vec<(String, String, String)> = sqlx::query_as(
            "SELECT action, actor_subject, actor_name FROM ticket_assignment_change WHERE ticket_number = 'INC0000002' ORDER BY created_at, id",
        )
        .fetch_all(&h.pool)
        .await
        .unwrap();
        let deleted = || (DELETED_SUBJECT.to_owned(), String::new());
        assert_eq!(
            history,
            [("take".into(), deleted().0, deleted().1), ("release".into(), deleted().0, deleted().1)],
            "the history keeps its shape and ends unassigned"
        );
    })
    .await
}

#[tokio::test]
async fn ac_003_46_deleted_assignment_actor_has_no_name() {
    with_harness(ORIGIN, |h| async move {
        h.exec(&ticket_sql("INC0000002", "other-1", "Olly Other", "published", "Theirs")).await;
        h.exec(&assignment_sql("INC0000002", DELETED_SUBJECT, "Leftover", "release")).await;
        let admin = CurrentUser { subject: "admin-1".into(), roles: vec!["admin".into()], ..Default::default() };
        let deleted = CurrentUser { subject: DELETED_SUBJECT.into(), roles: vec!["employee".into()], ..Default::default() };
        for viewer in [None, Some(&admin), Some(&deleted)] {
            let changes = crate::tickets::assign::fetch_changes(&h.pool, "INC0000002", viewer).await.unwrap();
            assert_eq!(changes.len(), 1);
            assert_eq!(changes[0].actor_name, None, "no reader sees a deleted actor's name");
        }
    })
    .await
}

// ---- CHG-058 (AC-003-41, AC-003-45 as modified) ----

#[tokio::test]
async fn ac_003_41_export_has_no_from_subject() {
    with_harness(ORIGIN, |h| async move {
        let cookie = h.sign_in_recent().await;
        h.exec(&ticket_sql("INC0000002", "other-1", "Olly Other", "published", "Theirs")).await;
        h.exec(&assignment_sql("INC0000002", "other-2", "Olga", "take")).await;
        h.exec(
            "INSERT INTO ticket_assignment_change (ticket_number, action, actor_subject, actor_name, created_at, from_subject) \
             VALUES ('INC0000002', 'take', 'user-1', 'Ada User', now(), 'other-2')",
        )
        .await;
        let (status, _, doc) = h.export(&cookie).await;
        assert_eq!(status, StatusCode::OK);
        let made = doc["ticketAssignmentChanges"].as_array().unwrap();
        assert_eq!(made.len(), 1);
        assert_eq!(made[0].as_object().unwrap().len(), 3);
        assert!(!doc.to_string().contains("other-2"), "who held it before isn't exported");
    })
    .await
}

#[tokio::test]
async fn ac_003_41_not_included_mentions_assigned_tickets() {
    with_harness(ORIGIN, |h| async move {
        let cookie = h.sign_in_recent().await;
        let (_, _, doc) = h.export(&cookie).await;
        assert!(doc["notIncluded"].as_array().unwrap().contains(&json!(
            "Your notifications, which are worked out from your tickets, the tickets assigned to you, and other people's replies and changes. Read them on the site."
        )));
    })
    .await
}

#[tokio::test]
async fn ac_003_45_erasure_anonymizes_from_subject() {
    with_harness(ORIGIN, |h| async move {
        let cookie = h.sign_in_recent().await;
        h.exec(&ticket_sql("INC0000002", "other-1", "Olly Other", "published", "Theirs")).await;
        h.exec(&assignment_sql("INC0000002", "user-1", "Ada User", "take")).await;
        h.exec(
            "INSERT INTO ticket_assignment_change (ticket_number, action, actor_subject, actor_name, created_at, from_subject) \
             VALUES ('INC0000002', 'take', 'other-2', 'Olga', now(), 'user-1')",
        )
        .await;
        h.exec(&assign_sql("INC0000002", "other-2", "Olga")).await;
        let (status, _, _) = h.delete(&cookie).await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(h.count("SELECT count(*) FROM ticket_assignment_change WHERE from_subject = 'user-1'").await, 0);
        let rows: Vec<(String, String, Option<String>)> = sqlx::query_as(
            "SELECT action, actor_subject, from_subject FROM ticket_assignment_change WHERE ticket_number = 'INC0000002' ORDER BY created_at, id",
        )
        .fetch_all(&h.pool)
        .await
        .unwrap();
        assert_eq!(
            rows,
            [("take".into(), DELETED_SUBJECT.into(), None), ("take".into(), "other-2".into(), Some(DELETED_SUBJECT.into()))]
        );
        assert_eq!(h.count("SELECT count(*) FROM ticket WHERE assignee_subject = 'other-2'").await, 1);
    })
    .await
}
