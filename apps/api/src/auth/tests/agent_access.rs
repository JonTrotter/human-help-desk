//! CHG-047 tests: Agent access for Admins (AC-003-55 to AC-003-59), with the same fake identity provider and
//! throwaway Postgres as the rest of SPEC-003.

use super::*;

const ORIGIN: &str = "http://localhost:8080";
const JSON_CT: &str = "application/json";

impl Harness {
    /// Signs in as `sub` with `name` and the ID token's `roles`.
    async fn sign_in_as(&self, sub: &'static str, name: &'static str, roles: &'static [&'static str]) -> String {
        self.set(Sig::Rs256, move |c| {
            c["sub"] = json!(sub);
            c["name"] = json!(name);
            c["roles"] = json!(roles);
        });
        self.sign_in().await
    }

    async fn admin(&self) -> String {
        self.sign_in_as("admin-1", "Ann Admin", &["admin"]).await
    }

    async fn list(&self, cookie: Option<&str>, query: &str) -> (StatusCode, HeaderMap, Value) {
        let mut req = Request::get(format!("/api/admin/agents{query}"));
        if let Some(c) = cookie {
            req = req.header(header::COOKIE, c);
        }
        let res = self.send(req.body(Body::empty()).unwrap()).await;
        let (status, headers) = (res.status(), res.headers().clone());
        let bytes = res.into_body().collect().await.unwrap().to_bytes();
        (status, headers, serde_json::from_slice(&bytes).unwrap_or(Value::Null))
    }

    async fn write(&self, path: &str, cookie: Option<&str>, origin: Option<&str>, ct: Option<&str>, body: &str) -> (StatusCode, HeaderMap, Value) {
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

    async fn revoke(&self, cookie: &str, id: i64, reason: &str) -> (StatusCode, HeaderMap, Value) {
        let body = json!({ "id": id, "reason": reason }).to_string();
        self.write("/api/admin/agents/revocations", Some(cookie), Some(ORIGIN), Some(JSON_CT), &body).await
    }

    async fn restore(&self, cookie: &str, id: i64) -> (StatusCode, HeaderMap, Value) {
        self.write("/api/admin/agents/restorations", Some(cookie), Some(ORIGIN), Some(JSON_CT), &json!({ "id": id }).to_string()).await
    }

    async fn id_of(&self, subject: &str) -> i64 {
        sqlx::query_scalar("SELECT id FROM account_type WHERE subject = $1").bind(subject).fetch_one(&self.pool).await.unwrap()
    }

    async fn run(&self, sql: &str) {
        sqlx::query(sql).execute(&self.pool).await.unwrap();
    }
}

/// Captures this thread's log output while the test runs (the test runtime is single-threaded).
fn capture_logs() -> (Arc<Mutex<Vec<u8>>>, tracing::subscriber::DefaultGuard) {
    let buf = Arc::new(Mutex::new(Vec::new()));
    let writer = buf.clone();
    let sub = tracing_subscriber::fmt()
        .with_writer(move || LogWriter(writer.clone()))
        .with_ansi(false)
        .with_max_level(tracing::Level::INFO)
        .finish();
    (buf, tracing::subscriber::set_default(sub))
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

fn logs(buf: &Arc<Mutex<Vec<u8>>>) -> String {
    String::from_utf8(buf.lock().unwrap().clone()).unwrap()
}

/// An Agent `user-1` ("Ada User") signed in, and its `account_type.id`.
async fn agent(h: &Harness) -> (String, i64) {
    let cookie = h.sign_in().await;
    assert_eq!(h.choose(&cookie, "employee").await.0, StatusCode::OK);
    (cookie, h.id_of("user-1").await)
}

/// An Agent signed in as `subject`, and its `account_type.id`. The race tests use subjects of their own: the
/// advisory lock key is the subject alone, and the tests share one database, so a lock on `user-1` or `admin-1`
/// would also hold up other tests running at the same time and make the "exactly one waiter" check unreliable.
async fn race_agent(h: &Harness, subject: &'static str) -> (String, i64) {
    let cookie = h.sign_in_as(subject, "Rae Race", &[]).await;
    assert_eq!(h.choose(&cookie, "employee").await.0, StatusCode::OK);
    (cookie, h.id_of(subject).await)
}

fn err(r: &(StatusCode, HeaderMap, Value)) -> (StatusCode, Option<&str>) {
    (r.0, r.2["error"].as_str())
}

// ---- AC-003-55 ----

#[tokio::test]
async fn ac_003_55_migration_adds_id_and_tables() {
    with_harness(ORIGIN, |h| async move {
        h.store_choice("a", "user").await;
        h.store_choice("b", "employee").await;
        let (a, b) = (h.id_of("a").await, h.id_of("b").await);
        assert!(a > 0 && b > a);
        assert!(sqlx::query("UPDATE account_type SET id = 99 WHERE subject = 'a'").execute(&h.pool).await.is_err(), "generated always");
        for bad in ["''", "repeat('x', 501)"] {
            let sql = format!("INSERT INTO agent_revocation (subject, reason, revoked_by_subject, revoked_by_name) VALUES ('a', {bad}, 'x', 'X')");
            assert!(sqlx::query(&sql).execute(&h.pool).await.is_err(), "{bad}");
        }
        h.run("INSERT INTO agent_revocation (subject, reason, revoked_by_subject, revoked_by_name) VALUES ('a', repeat('x', 500), 'x', 'X')").await;
        assert!(sqlx::query("INSERT INTO agent_access_change (subject, action, admin_subject) VALUES ('a', 'grant', 'x')").execute(&h.pool).await.is_err());
    })
    .await
}

#[tokio::test]
async fn ac_003_55_agent_access_change_is_append_only() {
    with_harness(ORIGIN, |h| async move {
        h.run("INSERT INTO agent_access_change (subject, action, admin_subject, reason) VALUES ('a', 'revoke', 'x', 'r')").await;
        assert!(sqlx::query("UPDATE agent_access_change SET reason = 'edited'").execute(&h.pool).await.is_err());
        assert!(sqlx::query("DELETE FROM agent_access_change").execute(&h.pool).await.is_err());
        assert_eq!(h.count("SELECT count(*) FROM agent_access_change WHERE reason = 'r'").await, 1);
    })
    .await
}

#[tokio::test]
async fn ac_003_55_changes_older_than_90_days_are_deleted() {
    with_harness(ORIGIN, |h| async move {
        h.run("INSERT INTO agent_access_change (subject, action, admin_subject, changed_at) VALUES ('old', 'restore', 'x', now() - interval '91 days')").await;
        h.run("INSERT INTO agent_access_change (subject, action, admin_subject, changed_at) VALUES ('kept', 'restore', 'x', now() - interval '89 days')").await;
        let (_, id) = agent(&h).await;
        let admin = h.admin().await;
        assert_eq!(h.revoke(&admin, id, "spam").await.0, StatusCode::NO_CONTENT);
        assert_eq!(h.count("SELECT count(*) FROM agent_access_change WHERE subject = 'old'").await, 0);
        assert_eq!(h.count("SELECT count(*) FROM agent_access_change WHERE subject = 'kept'").await, 1);
    })
    .await
}

// ---- AC-003-56 ----

#[tokio::test]
async fn ac_003_56_revocation_applies_to_every_session_next_request() {
    with_harness(ORIGIN, |h| async move {
        let (a, id) = agent(&h).await;
        let b = h.sign_in().await;
        assert_eq!(h.me(Some(&b)).await.2["roles"], json!(["user", "employee"]));
        let admin = h.admin().await;
        assert_eq!(h.revoke(&admin, id, "spam").await.0, StatusCode::NO_CONTENT);
        for c in [&a, &b] {
            let me = h.me(Some(c)).await.2;
            assert_eq!((me["roles"].clone(), me["accountType"].clone()), (json!(["user"]), json!("user")));
        }
    })
    .await
}

#[tokio::test]
async fn ac_003_56_a_token_employee_keeps_employee_when_revoked() {
    with_harness(ORIGIN, |h| async move {
        let kc = h.sign_in_as("kc-agent", "Kay Agent", &["employee"]).await;
        h.store_choice("kc-agent", "employee").await;
        let id = h.id_of("kc-agent").await;
        let admin = h.admin().await;
        assert_eq!(h.revoke(&admin, id, "made in Keycloak").await.0, StatusCode::NO_CONTENT);
        let me = h.me(Some(&kc)).await.2;
        assert!(me["roles"].as_array().unwrap().contains(&json!("employee")));
        assert_eq!(me["agentRevoked"], true);
        // Its own admin roles are never touched either.
        assert_eq!(h.me(Some(&admin)).await.2["roles"], json!(["admin"]));
    })
    .await
}

#[tokio::test]
async fn ac_003_56_me_reports_agent_revoked() {
    with_harness(ORIGIN, |h| async move {
        let (cookie, id) = agent(&h).await;
        assert_eq!(h.me(Some(&cookie)).await.2["agentRevoked"], false);
        h.run(&format!("INSERT INTO agent_revocation (subject, reason, revoked_by_subject, revoked_by_name) SELECT subject, 'r', 'admin-1', 'Ann' FROM account_type WHERE id = {id}")).await;
        let (_, headers, me) = h.me(Some(&cookie)).await;
        assert_eq!(me["agentRevoked"], true);
        assert_eq!(headers[header::CACHE_CONTROL], "no-store");
        let text = me.to_string();
        assert!(!text.contains("Ann") && !text.contains("\"r\""), "no reason or Admin: {text}");
    })
    .await
}

#[tokio::test]
async fn ac_003_56_choosing_agent_while_revoked_is_409() {
    with_harness(ORIGIN, |h| async move {
        let (cookie, id) = agent(&h).await;
        let admin = h.admin().await;
        h.revoke(&admin, id, "spam").await;
        let before = h.count("SELECT count(*) FROM account_type_change").await;
        let r = h.choose(&cookie, "employee").await;
        assert_eq!(err(&r), (StatusCode::CONFLICT, Some("An administrator turned off Agent for your account.")));
        assert_eq!(r.1[header::CACHE_CONTROL], "no-store");
        assert_eq!(h.choose(&cookie, "user").await.0, StatusCode::OK, "user is still accepted");
        assert_eq!(h.count("SELECT count(*) FROM account_type_change").await, before);
        // The Keycloak lock's check comes first.
        let kc = h.sign_in_as("kc-agent", "Kay", &["employee"]).await;
        h.store_choice("kc-agent", "user").await;
        h.revoke(&admin, h.id_of("kc-agent").await, "x").await;
        assert_eq!(h.choose(&kc, "employee").await.2["error"], "An administrator made you an Agent, so you can't change your account type here.");
    })
    .await
}

// ---- AC-003-57 ----

#[tokio::test]
async fn ac_003_57_only_admins_list_agents() {
    with_harness(ORIGIN, |h| async move {
        let (s, hd, _) = h.list(None, "").await;
        assert_eq!(s, StatusCode::UNAUTHORIZED);
        assert_eq!((hd[header::CACHE_CONTROL].to_str().unwrap(), hd[header::VARY].to_str().unwrap()), ("no-store", "Cookie"));
        let roles: [&'static [&'static str]; 4] = [&["user"], &["employee"], &["moderator"], &["moderator", "employee", "user"]];
        for r in roles {
            let c = h.sign_in_as("x", "X", r).await;
            let res = h.list(Some(&c), "?status=bogus").await;
            assert_eq!(err(&res), (StatusCode::FORBIDDEN, Some("Only Admins can manage Agent access.")), "{r:?}");
            assert_eq!(res.1[header::VARY], "Cookie");
        }
        let admin = h.admin().await;
        let (s, hd, body) = h.list(Some(&admin), "").await;
        assert_eq!(s, StatusCode::OK);
        assert_eq!((hd[header::CACHE_CONTROL].to_str().unwrap(), hd[header::VARY].to_str().unwrap()), ("no-store", "Cookie"));
        assert_eq!(body, json!({ "items": [], "total": 0, "page": 1, "pageSize": 50 }));
    })
    .await
}

#[tokio::test]
async fn ac_003_57_lists_agents_newest_first_without_the_admin() {
    with_harness(ORIGIN, |h| async move {
        for (sub, name, ago) in [("a1", "Old Agent", 3), ("a2", "New Agent", 1), ("u1", "Just User", 0)] {
            let t = if sub == "u1" { "user" } else { "employee" };
            h.run(&format!("INSERT INTO account_type (subject, account_type, updated_at) VALUES ('{sub}', '{t}', now() - interval '{ago} hours')")).await;
            h.run(&format!("INSERT INTO ticket (number, type, summary, description, affected_name, affected_role, affected_tenure_years, impact, urgency, priority, author_subject, author_name, moderation_status) VALUES ('INC000000{ago}', 'incident', 's', 'd', 'P', 'R', 1, 'low', 'low', 'P4', '{sub}', '{name}', 'published')")).await;
        }
        let admin = h.admin().await;
        h.store_choice("admin-1", "employee").await;
        h.store_choice("revoked-1", "user").await;
        h.run("INSERT INTO agent_revocation (subject, reason, revoked_by_subject, revoked_by_name) VALUES ('revoked-1', 'r', 'admin-1', 'Ann')").await;
        let (_, _, body) = h.list(Some(&admin), "?status=agents").await;
        let names: Vec<&str> = body["items"].as_array().unwrap().iter().map(|i| i["name"].as_str().unwrap()).collect();
        assert_eq!(names, ["New Agent", "Old Agent"]);
        assert_eq!(body["total"], 2);
        let item = &body["items"][0];
        assert_eq!(item.as_object().unwrap().keys().cloned().collect::<Vec<_>>(), ["agentSince", "id", "name"]);
        assert_eq!(item["id"], h.id_of("a2").await);
    })
    .await
}

#[tokio::test]
async fn ac_003_57_lists_revoked_with_reason_and_admin() {
    with_harness(ORIGIN, |h| async move {
        let (_, id) = agent(&h).await;
        let admin = h.admin().await;
        h.store_choice("gone-1", "user").await;
        h.run("INSERT INTO agent_revocation (subject, reason, revoked_by_subject, revoked_by_name, revoked_at) VALUES ('gone-1', 'old', 'system:deleted', '', now() - interval '1 day')").await;
        h.revoke(&admin, id, "  spam notes  ").await;
        let (s, _, body) = h.list(Some(&admin), "?status=revoked").await;
        assert_eq!(s, StatusCode::OK);
        let items = body["items"].as_array().unwrap();
        assert_eq!(items.len(), 2);
        assert_eq!((items[0]["name"].as_str(), items[0]["reason"].as_str(), items[0]["revokedBy"].as_str()), (Some("Ada User"), Some("spam notes"), Some("Ann Admin")));
        assert!(items[0]["revokedAt"].as_str().unwrap().ends_with('Z'));
        assert_eq!(items[1]["revokedBy"], Value::Null);
        assert_eq!(items[1]["name"], Value::Null);
        assert!(items[1].as_object().unwrap().contains_key("revokedBy"));
    })
    .await
}

#[tokio::test]
async fn ac_003_57_name_falls_back_from_session_to_content() {
    with_harness(ORIGIN, |h| async move {
        let admin = h.admin().await;
        h.run("INSERT INTO account_type (subject, account_type) VALUES ('c1', 'employee')").await;
        let name = || async { h.list(Some(&admin), "").await.2["items"][0]["name"].clone() };
        assert_eq!(name().await, Value::Null);
        h.run("INSERT INTO ticket (number, type, summary, description, affected_name, affected_role, affected_tenure_years, impact, urgency, priority, author_subject, author_name, moderation_status, created_at) VALUES ('INC0000001', 'incident', 's', 'd', 'P', 'R', 1, 'low', 'low', 'P4', 'c1', 'Ticket Name', 'published', now() - interval '2 days')").await;
        assert_eq!(name().await, "Ticket Name");
        h.run("INSERT INTO ticket_reply (ticket_number, body, author_subject, author_name, author_role, moderation_status) VALUES ('INC0000001', 'b', 'c1', 'Reply Name', 'agent', 'published')").await;
        h.run("INSERT INTO ticket_reply (ticket_number, body, author_subject, author_name, author_role, moderation_status) VALUES ('INC0000001', 'b', 'c1', '', 'agent', 'published')").await;
        assert_eq!(name().await, "Reply Name", "newest non-empty content name");
        h.run("INSERT INTO auth_session (id_hash, subject, name, email, roles, id_token) SELECT id_hash || 'x'::bytea, 'c1', 'Session Name', 'c@x', roles, id_token FROM auth_session LIMIT 1").await;
        assert_eq!(name().await, "Session Name");
        h.run("UPDATE auth_session SET last_seen_at = now() - interval '2 hours' WHERE subject = 'c1'").await;
        assert_eq!(name().await, "Reply Name", "an expired session doesn't count");
    })
    .await
}

#[tokio::test]
async fn ac_003_57_q_matches_names_literally() {
    with_harness(ORIGIN, |h| async move {
        let admin = h.admin().await;
        for (i, name) in ["100% Bot", "1000 Bot", "a_b", "axb", "back\\slash", "O'Brien"].iter().enumerate() {
            h.run(&format!("INSERT INTO account_type (subject, account_type) VALUES ('s{i}', 'employee')")).await;
            sqlx::query("INSERT INTO ticket (number, type, summary, description, affected_name, affected_role, affected_tenure_years, impact, urgency, priority, author_subject, author_name, moderation_status) VALUES ($1, 'incident', 's', 'd', 'P', 'R', 1, 'low', 'low', 'P4', $2, $3, 'published')")
                .bind(format!("INC000000{i}")).bind(format!("s{i}")).bind(name).execute(&h.pool).await.unwrap();
        }
        let names = |q: &'static str| {
            let h = &h;
            let admin = admin.clone();
            async move {
                let body = h.list(Some(&admin), &format!("?q={}", urlencode(q))).await.2;
                let mut v: Vec<String> = body["items"].as_array().unwrap().iter().map(|i| i["name"].as_str().unwrap().to_owned()).collect();
                v.sort();
                assert_eq!(body["total"].as_u64().unwrap() as usize, v.len());
                v
            }
        };
        assert_eq!(names("0%").await, ["100% Bot"]);
        assert_eq!(names("a_b").await, ["a_b"]);
        assert_eq!(names("\\").await, ["back\\slash"]);
        assert_eq!(names("o'b").await, ["O'Brien"]);
        assert_eq!(names("  BOT ").await, ["100% Bot", "1000 Bot"]);
        assert_eq!(names("'; DROP TABLE ticket; --").await, Vec::<String>::new());
    })
    .await
}

#[tokio::test]
async fn ac_003_57_query_validation() {
    with_harness(ORIGIN, |h| async move {
        let admin = h.admin().await;
        let cases = [
            ("?status=all", "Show agents or revoked."),
            (&*Box::leak(format!("?q={}", "x".repeat(101)).into_boxed_str()), "Filter by up to 100 characters."),
            ("?page=0", "Page must be a whole number from 1 to 1000."),
            ("?page=1001", "Page must be a whole number from 1 to 1000."),
            ("?page=1.5", "Page must be a whole number from 1 to 1000."),
            ("?page=-1", "Page must be a whole number from 1 to 1000."),
            ("?page=+2", "Page must be a whole number from 1 to 1000."),
            ("?status=agents&status=revoked", "Send each of status, q and page at most once."),
            ("?q=a&q=b", "Send each of status, q and page at most once."),
            ("?page=1&page=2", "Send each of status, q and page at most once."),
        ];
        for (q, msg) in cases {
            let r = h.list(Some(&admin), q).await;
            assert_eq!(err(&r), (StatusCode::BAD_REQUEST, Some(msg)), "{q}");
            assert_eq!(r.1[header::VARY], "Cookie");
        }
        assert_eq!(h.list(Some(&admin), &format!("?q={}&page=1000", "x".repeat(100))).await.0, StatusCode::OK);
        // Paging: 51 Agents is two pages, and past the end still reports the total.
        h.run("INSERT INTO account_type (subject, account_type) SELECT 'p' || g, 'employee' FROM generate_series(1, 51) g").await;
        assert_eq!(h.list(Some(&admin), "").await.2["items"].as_array().unwrap().len(), 50);
        let p2 = h.list(Some(&admin), "?page=2").await.2;
        assert_eq!((p2["items"].as_array().unwrap().len(), p2["total"].as_i64(), p2["page"].as_i64()), (1, Some(51), Some(2)));
        assert_eq!(h.list(Some(&admin), "?page=3").await.2["total"], 51);
    })
    .await
}

#[tokio::test]
async fn ac_003_57_items_carry_no_subject_or_email() {
    with_harness(ORIGIN, |h| async move {
        let (_, id) = agent(&h).await;
        let admin = h.admin().await;
        let agents = h.list(Some(&admin), "").await.2.to_string();
        h.revoke(&admin, id, "spam").await;
        let revoked = h.list(Some(&admin), "?status=revoked").await.2.to_string();
        for text in [agents, revoked] {
            for leak in ["user-1", "admin-1", "@hhd.local", "subject"] {
                assert!(!text.contains(leak), "{leak} in {text}");
            }
        }
    })
    .await
}

// ---- AC-003-58 ----

#[tokio::test]
async fn ac_003_58_only_admins_revoke() {
    with_harness(ORIGIN, |h| async move {
        let (_, id) = agent(&h).await;
        let body = json!({ "id": id, "reason": "spam" }).to_string();
        let r = h.write("/api/admin/agents/revocations", None, Some(ORIGIN), Some(JSON_CT), &body).await;
        assert_eq!(r.0, StatusCode::UNAUTHORIZED);
        let roles: [&'static [&'static str]; 3] = [&["employee"], &["moderator"], &["moderator", "employee"]];
        for r in roles {
            let c = h.sign_in_as("x", "X", r).await;
            let res = h.revoke(&c, id, "spam").await;
            assert_eq!(err(&res), (StatusCode::FORBIDDEN, Some("Only Admins can manage Agent access.")), "{r:?}");
            // The role check runs before the body checks.
            let res = h.write("/api/admin/agents/revocations", Some(&c), Some(ORIGIN), Some("text/plain"), "x").await;
            assert_eq!(res.0, StatusCode::FORBIDDEN);
        }
        assert_eq!(h.count("SELECT count(*) FROM agent_revocation").await, 0);
    })
    .await
}

#[tokio::test]
async fn ac_003_58_cross_site_origin_is_403() {
    with_harness(ORIGIN, |h| async move {
        let (_, id) = agent(&h).await;
        let admin = h.admin().await;
        let body = json!({ "id": id, "reason": "spam" }).to_string();
        for origin in [None, Some("http://evil.test"), Some("http://localhost:8080.evil.test")] {
            for path in ["/api/admin/agents/revocations", "/api/admin/agents/restorations"] {
                let r = h.write(path, Some(&admin), origin, Some(JSON_CT), &body).await;
                assert_eq!(err(&r), (StatusCode::FORBIDDEN, Some("Manage Agent access from Human Help Desk itself.")), "{path} {origin:?}");
            }
        }
        // Origin comes before the role check.
        let user = h.sign_in_as("x", "X", &["user"]).await;
        let r = h.write("/api/admin/agents/revocations", Some(&user), None, Some(JSON_CT), &body).await;
        assert_eq!(r.2["error"], "Manage Agent access from Human Help Desk itself.");
        assert_eq!(h.count("SELECT count(*) FROM agent_revocation").await, 0);
    })
    .await
}

#[tokio::test]
async fn ac_003_58_form_content_type_is_415() {
    with_harness(ORIGIN, |h| async move {
        let (_, id) = agent(&h).await;
        let admin = h.admin().await;
        for ct in [None, Some("application/x-www-form-urlencoded"), Some("text/plain")] {
            let r = h.write("/api/admin/agents/revocations", Some(&admin), Some(ORIGIN), ct, &format!("id={id}&reason=spam")).await;
            assert_eq!(r.0, StatusCode::UNSUPPORTED_MEDIA_TYPE, "{ct:?}");
            let r = h.write("/api/admin/agents/restorations", Some(&admin), Some(ORIGIN), ct, &format!("id={id}")).await;
            assert_eq!(r.0, StatusCode::UNSUPPORTED_MEDIA_TYPE, "{ct:?}");
        }
        assert_eq!(h.count("SELECT count(*) FROM agent_revocation").await, 0);
    })
    .await
}

#[tokio::test]
async fn ac_003_58_body_validation() {
    with_harness(ORIGIN, |h| async move {
        let (_, id) = agent(&h).await;
        let admin = h.admin().await;
        let big = json!({ "id": id, "reason": "x".repeat(4100) }).to_string();
        let r = h.write("/api/admin/agents/revocations", Some(&admin), Some(ORIGIN), Some(JSON_CT), &big).await;
        assert_eq!(r.0, StatusCode::PAYLOAD_TOO_LARGE);
        let bad = [
            json!({ "id": id }),
            json!({ "reason": "spam" }),
            json!({ "id": id, "reason": "" }),
            json!({ "id": id, "reason": "   " }),
            json!({ "id": id, "reason": "x".repeat(501) }),
            json!({ "id": 0, "reason": "spam" }),
            json!({ "id": -1, "reason": "spam" }),
            json!({ "id": 1.5, "reason": "spam" }),
            json!({ "id": id.to_string(), "reason": "spam" }),
            json!({ "id": id, "reason": 5 }),
            json!({ "id": id, "reason": "spam", "extra": 1 }),
            json!({ "subject": "user-1", "reason": "spam" }),
        ];
        for b in bad {
            let r = h.write("/api/admin/agents/revocations", Some(&admin), Some(ORIGIN), Some(JSON_CT), &b.to_string()).await;
            assert_eq!(err(&r), (StatusCode::BAD_REQUEST, Some("Give a reason of up to 500 characters.")), "{b}");
            assert_eq!(r.1[header::CACHE_CONTROL], "no-store");
        }
        for b in [json!({}), json!({ "id": 0 }), json!({ "id": id, "reason": "x" }), json!("1")] {
            let r = h.write("/api/admin/agents/restorations", Some(&admin), Some(ORIGIN), Some(JSON_CT), &b.to_string()).await;
            assert_eq!(err(&r), (StatusCode::BAD_REQUEST, Some("Choose an account.")), "{b}");
        }
        assert_eq!(h.count("SELECT count(*) FROM agent_revocation").await, 0);
        // 500 characters after trimming is accepted (multi-byte characters count once).
        assert_eq!(h.revoke(&admin, id, &format!("  {}  ", "é".repeat(500))).await.0, StatusCode::NO_CONTENT);
    })
    .await
}

#[tokio::test]
async fn ac_003_58_own_account_is_409() {
    with_harness(ORIGIN, |h| async move {
        let admin = h.admin().await;
        h.store_choice("admin-1", "employee").await;
        let own = h.id_of("admin-1").await;
        let r = h.revoke(&admin, own, "me").await;
        assert_eq!(err(&r), (StatusCode::CONFLICT, Some("You can't turn off Agent for your own account. Change your account type instead.")));
        let r = h.restore(&admin, own).await;
        assert_eq!(r.0, StatusCode::CONFLICT);
        assert_eq!(h.count("SELECT count(*) FROM agent_revocation").await, 0);
    })
    .await
}

#[tokio::test]
async fn ac_003_58_unknown_id_is_404() {
    with_harness(ORIGIN, |h| async move {
        let admin = h.admin().await;
        let r = h.revoke(&admin, 987_654, "spam").await;
        assert_eq!(err(&r), (StatusCode::NOT_FOUND, Some("No account with that ID.")));
        assert_eq!(r.1[header::CACHE_CONTROL], "no-store");
        assert_eq!(h.count("SELECT count(*) FROM agent_access_change").await, 0);
    })
    .await
}

#[tokio::test]
async fn ac_003_58_already_revoked_is_409() {
    with_harness(ORIGIN, |h| async move {
        let (_, id) = agent(&h).await;
        let admin = h.admin().await;
        assert_eq!(h.revoke(&admin, id, "first").await.0, StatusCode::NO_CONTENT);
        let r = h.revoke(&admin, id, "second").await;
        assert_eq!(err(&r), (StatusCode::CONFLICT, Some("Agent is already turned off for this account.")));
        assert_eq!(h.count("SELECT count(*) FROM agent_access_change").await, 1);
        assert_eq!(h.count("SELECT count(*) FROM agent_revocation WHERE reason = 'first'").await, 1);
    })
    .await
}

#[tokio::test]
async fn ac_003_58_revoke_sets_user_and_records_one_change_and_one_log_line() {
    with_harness(ORIGIN, |h| async move {
        let (_, id) = agent(&h).await;
        let admin = h.admin().await;
        let before = h.count("SELECT count(*) FROM account_type_change").await;
        let (buf, guard) = capture_logs();
        let (s, hd, _) = h.revoke(&admin, id, "secret reason text").await;
        assert_eq!(s, StatusCode::NO_CONTENT);
        assert_eq!(hd[header::CACHE_CONTROL], "no-store");
        let r = h.restore(&admin, id).await;
        drop(guard);
        assert_eq!(r.0, StatusCode::NO_CONTENT);
        let row: (String, String, String) = sqlx::query_as("SELECT reason, revoked_by_subject, revoked_by_name FROM agent_revocation").fetch_optional(&h.pool).await.unwrap().unwrap_or_default();
        assert_eq!(row, Default::default(), "restore deleted the revocation");
        let current: String = sqlx::query_scalar("SELECT account_type FROM account_type WHERE id = $1").bind(id).fetch_one(&h.pool).await.unwrap();
        assert_eq!(current, "user");
        assert_eq!(h.count("SELECT count(*) FROM account_type_change").await, before, "no account_type_change row");
        let changes: Vec<(i64, String, String, Option<String>)> =
            sqlx::query_as("SELECT id, action, admin_subject, reason FROM agent_access_change ORDER BY id").fetch_all(&h.pool).await.unwrap();
        assert_eq!(changes.len(), 2);
        assert_eq!((changes[0].1.as_str(), changes[0].2.as_str(), changes[0].3.as_deref()), ("revoke", "admin-1", Some("secret reason text")));
        assert_eq!((changes[1].1.as_str(), changes[1].3.as_deref()), ("restore", None));
        let out = logs(&buf);
        let revoked: Vec<&str> = out.lines().filter(|l| l.contains("agent access revoked")).collect();
        let restored: Vec<&str> = out.lines().filter(|l| l.contains("agent access restored")).collect();
        assert_eq!((revoked.len(), restored.len()), (1, 1), "{out}");
        assert!(revoked[0].contains(&format!("id={}", changes[0].0)), "{out}");
        assert!(restored[0].contains(&format!("id={}", changes[1].0)), "{out}");
        for leak in ["user-1", "admin-1", "Ada", "Ann", "@hhd.local", "secret reason"] {
            assert!(!out.contains(leak), "the log leaks {leak}: {out}");
        }
    })
    .await
}

#[tokio::test]
async fn ac_003_58_revoke_doesnt_count_toward_the_daily_limit() {
    with_harness(ORIGIN, |h| async move {
        let (cookie, id) = agent(&h).await; // 1 change
        assert_eq!(h.choose(&cookie, "user").await.0, StatusCode::OK); // 2
        assert_eq!(h.choose(&cookie, "employee").await.0, StatusCode::OK); // 3
        let admin = h.admin().await;
        h.revoke(&admin, id, "spam").await;
        h.restore(&admin, id).await;
        assert_eq!(h.choose(&cookie, "employee").await.0, StatusCode::OK, "4th change"); // 4
        assert_eq!(h.choose(&cookie, "user").await.0, StatusCode::OK, "5th change"); // 5
        assert_eq!(h.choose(&cookie, "employee").await.0, StatusCode::TOO_MANY_REQUESTS);
    })
    .await
}

#[tokio::test]
async fn ac_003_58_revoke_and_switch_race_ends_revoked() {
    with_harness(ORIGIN, |h| async move {
        let cookie = h.sign_in().await;
        assert_eq!(h.choose(&cookie, "user").await.0, StatusCode::OK);
        let id = h.id_of("user-1").await;
        let admin = h.admin().await;
        // Four rounds: with the first choice, at most five stored changes, so the daily limit never answers.
        for round in 0..4 {
            let (a, b) = tokio::join!(h.revoke(&admin, id, "race"), h.choose(&cookie, "employee"));
            assert_eq!(a.0, StatusCode::NO_CONTENT, "round {round}");
            assert!(matches!(b.0, StatusCode::OK | StatusCode::CONFLICT), "round {round}: {:?}", b.0);
            let me = h.me(Some(&cookie)).await.2;
            assert_eq!((me["roles"].clone(), me["agentRevoked"].clone()), (json!(["user"]), json!(true)), "round {round}");
            let stored: String = sqlx::query_scalar("SELECT account_type FROM account_type WHERE id = $1").bind(id).fetch_one(&h.pool).await.unwrap();
            assert_eq!(stored, "user", "round {round}");
            assert_eq!(h.restore(&admin, id).await.0, StatusCode::NO_CONTENT);
        }
    })
    .await
}

/// A revoke that races an account erasure (issue #142): the erasure holds the account's lock and has deleted the
/// account, the revoke has already read the account by `id` and waits for the lock. Once the erasure commits,
/// the revoke reads the account again under the lock, finds it gone and answers `404`, leaving no orphan
/// `agent_revocation` row and no `agent_access_change` row.
#[tokio::test]
async fn ac_003_58_revoke_racing_erasure_leaves_no_revocation() {
    with_harness(ORIGIN, |h| async move {
        let (_, id) = race_agent(&h, "race-142-target").await;
        let admin = h.admin().await;
        let mut tx = h.pool.begin().await.unwrap();
        crate::account::lock(&mut tx, "race-142-target").await.unwrap();
        let eraser: i32 = sqlx::query_scalar("SELECT pg_backend_pid()").fetch_one(&mut *tx).await.unwrap();
        crate::account::erase::erase(&mut tx, "race-142-target").await.unwrap();
        let revoke = h.revoke(&admin, id, "race");
        tokio::pin!(revoke);
        // Drive the revoke until its backend is blocked by the erasure's (up to 60 s, for a loaded test run): by
        // then it has read the account by `id` and waits on the lock.
        let mut blocked = false;
        for _ in 0..600 {
            let early = tokio::time::timeout(std::time::Duration::from_millis(100), &mut revoke).await;
            assert!(early.is_err(), "the revoke must wait for the account's lock");
            let waiting: i64 = sqlx::query_scalar("SELECT count(*) FROM pg_stat_activity WHERE $1 = ANY(pg_blocking_pids(pid))")
                .bind(eraser)
                .fetch_one(&h.pool)
                .await
                .unwrap();
            if waiting == 1 {
                blocked = true;
                break;
            }
        }
        assert!(blocked, "the revoke never waited on the erasure's lock");
        tx.commit().await.unwrap();
        let r = revoke.await;
        assert_eq!(err(&r), (StatusCode::NOT_FOUND, Some("No account with that ID.")));
        assert_eq!(h.count("SELECT count(*) FROM agent_revocation").await, 0, "no orphan revocation");
        assert_eq!(h.count("SELECT count(*) FROM agent_access_change").await, 0);
        assert_eq!(h.count("SELECT count(*) FROM account_type WHERE subject = 'race-142-target'").await, 0);
    })
    .await
}

/// A revoke racing an erasure of the Admin making it (PR #146's security review): the revoke has passed the
/// session check and waits for the Admin's own lock, which the erasure holds. Once the erasure commits, the
/// Admin's sessions are gone, so the revoke answers `401` and writes no `agent_revocation` row carrying the
/// erased Admin's subject, which the erasure would otherwise have missed (AC-003-45).
#[tokio::test]
async fn ac_003_58_revoke_racing_the_admins_erasure_leaves_no_revoked_by() {
    with_harness(ORIGIN, |h| async move {
        let (_, id) = race_agent(&h, "race-142-target2").await;
        let admin = h.sign_in_as("race-142-admin", "Rex Admin", &["admin"]).await;
        let mut tx = h.pool.begin().await.unwrap();
        crate::account::lock(&mut tx, "race-142-admin").await.unwrap();
        let eraser: i32 = sqlx::query_scalar("SELECT pg_backend_pid()").fetch_one(&mut *tx).await.unwrap();
        let revoke = h.revoke(&admin, id, "race");
        tokio::pin!(revoke);
        let mut blocked = false;
        for _ in 0..600 {
            let early = tokio::time::timeout(std::time::Duration::from_millis(100), &mut revoke).await;
            assert!(early.is_err(), "the revoke must wait for the Admin's lock");
            let waiting: i64 = sqlx::query_scalar("SELECT count(*) FROM pg_stat_activity WHERE $1 = ANY(pg_blocking_pids(pid))")
                .bind(eraser)
                .fetch_one(&h.pool)
                .await
                .unwrap();
            if waiting == 1 {
                blocked = true;
                break;
            }
        }
        assert!(blocked, "the revoke never waited on the Admin's lock");
        crate::account::erase::erase(&mut tx, "race-142-admin").await.unwrap();
        tx.commit().await.unwrap();
        let r = revoke.await;
        assert_eq!(err(&r), (StatusCode::UNAUTHORIZED, Some("You're not signed in. Sign in and try again.")));
        assert_eq!(h.count("SELECT count(*) FROM agent_revocation").await, 0, "no revocation by the erased Admin");
        assert_eq!(h.count("SELECT count(*) FROM agent_access_change").await, 0);
    })
    .await
}

// ---- AC-003-59 ----

#[tokio::test]
async fn ac_003_59_only_admins_restore() {
    with_harness(ORIGIN, |h| async move {
        let (_, id) = agent(&h).await;
        let admin = h.admin().await;
        h.revoke(&admin, id, "spam").await;
        let r = h.write("/api/admin/agents/restorations", None, Some(ORIGIN), Some(JSON_CT), &json!({ "id": id }).to_string()).await;
        assert_eq!(r.0, StatusCode::UNAUTHORIZED);
        let roles: [&'static [&'static str]; 3] = [&["employee"], &["moderator"], &["user", "moderator", "employee"]];
        for r in roles {
            let c = h.sign_in_as("x", "X", r).await;
            assert_eq!(err(&h.restore(&c, id).await), (StatusCode::FORBIDDEN, Some("Only Admins can manage Agent access.")), "{r:?}");
        }
        assert_eq!(h.count("SELECT count(*) FROM agent_revocation").await, 1);
    })
    .await
}

#[tokio::test]
async fn ac_003_59_not_revoked_is_404() {
    with_harness(ORIGIN, |h| async move {
        let (_, id) = agent(&h).await;
        let admin = h.admin().await;
        for target in [id, 987_654] {
            let r = h.restore(&admin, target).await;
            assert_eq!(err(&r), (StatusCode::NOT_FOUND, Some("Agent isn't turned off for this account.")));
        }
        assert_eq!(h.count("SELECT count(*) FROM agent_access_change").await, 0);
    })
    .await
}

#[tokio::test]
async fn ac_003_59_restore_lets_the_account_choose_agent_again() {
    with_harness(ORIGIN, |h| async move {
        let (cookie, id) = agent(&h).await;
        let admin = h.admin().await;
        h.revoke(&admin, id, "spam").await;
        assert_eq!(h.restore(&admin, id).await.0, StatusCode::NO_CONTENT);
        let me = h.me(Some(&cookie)).await.2;
        assert_eq!((me["roles"].clone(), me["agentRevoked"].clone()), (json!(["user"]), json!(false)), "stays a User");
        let (s, _, body) = h.choose(&cookie, "employee").await;
        assert_eq!(s, StatusCode::OK);
        assert_eq!(body["roles"], json!(["user", "employee"]));
        assert_eq!(h.count("SELECT count(*) FROM agent_access_change WHERE action = 'restore'").await, 1);
    })
    .await
}

// ---- AC-003-64 (Q491) ----

/// A second session for `subject` named `name`, copied from the Admin's, so it's unexpired.
async fn session_named(h: &Harness, subject: &str, name: &str) {
    sqlx::query("INSERT INTO auth_session (id_hash, subject, name, email, roles, id_token) SELECT id_hash || $1::bytea, $2, $3, 'x@x', roles, id_token FROM auth_session LIMIT 1")
        .bind(subject.as_bytes())
        .bind(subject)
        .bind(name)
        .execute(&h.pool)
        .await
        .unwrap();
}

async fn ticket_by(h: &Harness, number: &str, subject: &str, name: &str) {
    sqlx::query("INSERT INTO ticket (number, type, summary, description, affected_name, affected_role, affected_tenure_years, impact, urgency, priority, author_subject, author_name, moderation_status) VALUES ($1, 'incident', 's', 'd', 'P', 'R', 1, 'low', 'low', 'P4', $2, $3, 'published')")
        .bind(number)
        .bind(subject)
        .bind(name)
        .execute(&h.pool)
        .await
        .unwrap();
}

#[tokio::test]
async fn ac_003_64_same_named_accounts_have_different_ids() {
    with_harness(ORIGIN, |h| async move {
        let admin = h.admin().await;
        for sub in ["twin-1", "twin-2"] {
            h.store_choice(sub, "employee").await;
            session_named(&h, sub, "Alice Chen").await;
        }
        let body = h.list(Some(&admin), "?q=alice").await.2;
        let items = body["items"].as_array().unwrap();
        assert_eq!(items.len(), 2);
        assert_eq!((items[0]["name"].as_str(), items[1]["name"].as_str()), (Some("Alice Chen"), Some("Alice Chen")));
        let mut ids: Vec<i64> = items.iter().map(|i| i["id"].as_i64().unwrap()).collect();
        ids.sort();
        let mut want = vec![h.id_of("twin-1").await, h.id_of("twin-2").await];
        want.sort();
        assert_eq!(ids, want);
        assert_ne!(ids[0], ids[1]);
    })
    .await
}

#[tokio::test]
async fn ac_003_64_posts_as_shows_the_content_name_when_it_differs() {
    with_harness(ORIGIN, |h| async move {
        let admin = h.admin().await;
        // The abuser wrote as "Mallory", then renamed itself to the name of a real Agent.
        h.store_choice("mallory", "employee").await;
        ticket_by(&h, "INC0000001", "mallory", "Mallory").await;
        session_named(&h, "mallory", "Alice Chen").await;
        // Same session and content name: nothing extra. Content only: nothing extra.
        h.store_choice("same", "employee").await;
        ticket_by(&h, "INC0000002", "same", "Sam Same").await;
        session_named(&h, "same", "Sam Same").await;
        h.store_choice("quiet", "employee").await;
        ticket_by(&h, "INC0000003", "quiet", "Quinn").await;
        let item = |body: &Value, id: i64| body["items"].as_array().unwrap().iter().find(|i| i["id"] == id).cloned().unwrap();
        let body = h.list(Some(&admin), "").await.2;
        let m = item(&body, h.id_of("mallory").await);
        assert_eq!((m["name"].as_str(), m["postsAs"].as_str()), (Some("Alice Chen"), Some("Mallory")));
        for (sub, name) in [("same", "Sam Same"), ("quiet", "Quinn")] {
            let i = item(&body, h.id_of(sub).await);
            assert_eq!(i["name"], name);
            assert!(!i.as_object().unwrap().contains_key("postsAs"), "{sub}");
        }
        // Filtering by the name the Admin was told finds the account under its new name.
        let found = h.list(Some(&admin), "?q=mallory").await.2;
        assert_eq!((found["total"].as_i64(), found["items"][0]["name"].as_str()), (Some(1), Some("Alice Chen")));
        // The turned-off list shows both names too.
        let id = h.id_of("mallory").await;
        assert_eq!(h.revoke(&admin, id, "abuse").await.0, StatusCode::NO_CONTENT);
        let revoked = h.list(Some(&admin), "?status=revoked&q=mallory").await.2;
        assert_eq!((revoked["items"][0]["id"].as_i64(), revoked["items"][0]["postsAs"].as_str()), (Some(id), Some("Mallory")));
    })
    .await
}
