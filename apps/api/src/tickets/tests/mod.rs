//! SPEC-006 tests. Sessions are written straight into `auth_session` in a throwaway Postgres schema, so each
//! test controls exactly who is signed in and with which roles.

use axum::{body::Body, http::Request};
use http_body_util::BodyExt;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use tower::ServiceExt;

use super::*;
use crate::{
    auth::OidcSettings,
    db::{self, test_db::TestDb},
};

const ORIGIN: &str = "http://localhost:8080";

struct H {
    app: Router,
    pool: PgPool,
}

impl H {
    async fn new(url: &str) -> Self {
        let pool = db::connect_and_migrate(url).await.unwrap();
        let settings = OidcSettings {
            public_url: ORIGIN.into(),
            issuer: "http://idp.test/realms/hhd".into(),
            internal_url: "http://127.0.0.1:1/realms/hhd".into(),
            client_id: "hhd-web".into(),
            client_secret: "secret-local-only".into(),
        };
        let auth = Arc::new(Auth::new(Some(settings), pool.clone()));
        // The moderation routes too, so a test can take a ticket down (AC-006-55).
        Self { app: router(auth.clone()).merge(crate::moderation::router(auth)), pool }
    }

    /// Signs in `subject` with `roles`. Returns the `Cookie` header value.
    async fn session(&self, subject: &str, name: &str, roles: &[&str]) -> String {
        let id = format!("session-{subject}");
        sqlx::query("INSERT INTO auth_session (id_hash, subject, name, email, roles, id_token) VALUES ($1, $2, $3, $4, $5, 'x')")
            .bind(Sha256::digest(id.as_bytes()).to_vec())
            .bind(subject)
            .bind(name)
            .bind(format!("{subject}@hhd.local"))
            .bind(roles.iter().map(|r| r.to_string()).collect::<Vec<_>>())
            .execute(&self.pool)
            .await
            .unwrap();
        format!("hhd_session={id}")
    }

    async fn post_raw(
        &self,
        origin: Option<&str>,
        cookie: Option<&str>,
        body: Vec<u8>,
    ) -> (StatusCode, HeaderMap, Value) {
        let mut req = Request::post("/api/tickets").header(header::CONTENT_TYPE, "application/json");
        if let Some(o) = origin {
            req = req.header(header::ORIGIN, o);
        }
        if let Some(c) = cookie {
            req = req.header(header::COOKIE, c);
        }
        self.send(req.body(Body::from(body)).unwrap()).await
    }

    async fn post(&self, cookie: &str, body: &Value) -> (StatusCode, HeaderMap, Value) {
        self.post_raw(Some(ORIGIN), Some(cookie), serde_json::to_vec(body).unwrap()).await
    }

    async fn get(&self, cookie: Option<&str>, number: &str) -> (StatusCode, HeaderMap, Value) {
        let mut req = Request::get(format!("/api/tickets/{number}"));
        if let Some(c) = cookie {
            req = req.header(header::COOKIE, c);
        }
        self.send(req.body(Body::empty()).unwrap()).await
    }

    async fn send(&self, req: Request<Body>) -> (StatusCode, HeaderMap, Value) {
        let res = self.app.clone().oneshot(req).await.unwrap();
        let (status, headers) = (res.status(), res.headers().clone());
        let bytes = res.into_body().collect().await.unwrap().to_bytes();
        let body = if bytes.is_empty() { Value::Null } else { serde_json::from_slice(&bytes).unwrap() };
        (status, headers, body)
    }

    /// What the moderation worker does to clean content (AC-009-6), without running it.
    async fn publish(&self, number: &str) {
        sqlx::query("UPDATE ticket SET moderation_status = 'published' WHERE number = $1")
            .bind(number)
            .execute(&self.pool)
            .await
            .unwrap();
    }

    async fn count(&self) -> i64 {
        sqlx::query_scalar("SELECT count(*) FROM ticket").fetch_one(&self.pool).await.unwrap()
    }
}

async fn with_h<F, Fut>(test: F)
where
    F: FnOnce(H) -> Fut + Send + 'static,
    Fut: std::future::Future<Output = ()> + Send,
{
    TestDb::create().await.run(|url| async move { test(H::new(&url).await).await }).await
}

fn valid() -> Value {
    json!({
        "type": "incident",
        "affectedHuman": { "name": "Dave", "role": "Senior Engineer", "tenureYears": 14 },
        "summary": "Human unresponsive after 3pm",
        "description": "Stares at the monitor. Does not respond to Slack. Coffee has no effect.",
        "impact": "high",
        "urgency": "medium"
    })
}

fn with(mut body: Value, pointer: &str, value: Value) -> Value {
    *body.pointer_mut(pointer).unwrap() = value;
    body
}

fn assert_error(body: &Value) {
    assert!(!body["error"].as_str().unwrap().is_empty(), "{body}");
}

// ---- Pure rules ----

#[test]
fn ac_006_4_priority_follows_the_itsm_matrix() {
    use Level::*;
    let cases = [
        (High, High, "P1"),
        (High, Medium, "P2"),
        (High, Low, "P3"),
        (Medium, High, "P2"),
        (Medium, Medium, "P3"),
        (Medium, Low, "P4"),
        (Low, High, "P3"),
        (Low, Medium, "P4"),
        (Low, Low, "P4"),
    ];
    for (impact, urgency, p) in cases {
        assert_eq!(priority(impact, urgency), p, "{impact:?} x {urgency:?}");
    }
}

#[test]
fn ac_006_3_ticket_numbers_are_a_prefix_plus_7_digits() {
    for ok in ["INC0000001", "REQ1234567", "PRB0048213", "CHG9999999"] {
        assert!(is_ticket_number(ok), "{ok}");
    }
    for bad in
        ["", "INC", "INC000001", "INC00000001", "inc0000001", "KB00000001", "INC00000a1", "INC٠٠٠٠٠٠١", "XYZ0000001"]
    {
        assert!(!is_ticket_number(bad), "{bad}");
    }
}

fn parse(v: Value) -> Result<NewTicket, FieldError> {
    validate(&serde_json::from_value(v).unwrap())
}

#[test]
fn ac_006_2_validation_names_the_first_invalid_field() {
    let cases = [
        ("/type", json!("outage"), "type"),
        ("/type", json!("Incident"), "type"),
        ("/affectedHuman/name", json!("   "), "affectedHuman.name"),
        ("/affectedHuman/name", json!("x".repeat(61)), "affectedHuman.name"),
        ("/affectedHuman/role", json!(""), "affectedHuman.role"),
        ("/affectedHuman/role", json!(7), "affectedHuman.role"),
        ("/affectedHuman/tenureYears", json!(-1), "affectedHuman.tenureYears"),
        ("/affectedHuman/tenureYears", json!(81), "affectedHuman.tenureYears"),
        ("/affectedHuman/tenureYears", json!(2.5), "affectedHuman.tenureYears"),
        ("/affectedHuman/tenureYears", json!("3"), "affectedHuman.tenureYears"),
        ("/summary", json!("  abcd  "), "summary"),
        ("/summary", json!("x".repeat(121)), "summary"),
        ("/description", json!("too short"), "description"),
        ("/description", json!("x".repeat(4001)), "description"),
        ("/impact", json!("critical"), "impact"),
        ("/urgency", json!("HIGH"), "urgency"),
    ];
    for (pointer, value, field) in cases {
        let err = parse(with(valid(), pointer, value.clone())).unwrap_err();
        assert_eq!(err.field, field, "{pointer} = {value}");
        assert!(!err.message.is_empty());
    }
    // The first invalid field in form order wins.
    let two_bad = with(with(valid(), "/summary", json!("")), "/type", json!("nope"));
    assert_eq!(parse(two_bad).unwrap_err().field, "type");
    // Missing fields are invalid too.
    let mut missing = valid();
    missing.as_object_mut().unwrap().remove("urgency");
    assert_eq!(parse(missing).unwrap_err().field, "urgency");
}

#[test]
fn ac_006_2_text_is_trimmed_and_counted_in_unicode_scalar_values() {
    let t = parse(with(with(valid(), "/summary", json!("  Human is AFK  ")), "/affectedHuman/name", json!("\tDave\n")))
        .unwrap();
    assert_eq!(t.summary, "Human is AFK");
    assert_eq!(t.name, "Dave");
    for (pointer, max) in
        [("/summary", 120), ("/description", 4000), ("/affectedHuman/name", 60), ("/affectedHuman/role", 60)]
    {
        // 4-byte characters: exactly the maximum passes, one more fails.
        assert!(parse(with(valid(), pointer, json!("😀".repeat(max)))).is_ok(), "{pointer} at {max}");
        assert!(parse(with(valid(), pointer, json!("😀".repeat(max + 1)))).is_err(), "{pointer} at {max} + 1");
    }
    for years in [0, 80] {
        assert_eq!(
            parse(with(valid(), "/affectedHuman/tenureYears", json!(years))).unwrap().tenure_years,
            years as i16
        );
    }
}

#[test]
fn ac_006_2_unknown_fields_are_rejected_by_the_shape() {
    let mut extra = valid();
    extra["priority"] = json!("P1");
    assert!(serde_json::from_value::<NewTicketBody>(extra).is_err());
    let mut nested = valid();
    nested["affectedHuman"]["email"] = json!("x");
    assert!(serde_json::from_value::<NewTicketBody>(nested).is_err());
}

// ---- POST /api/tickets ----

#[tokio::test]
async fn ac_006_1_user_or_employee_files_a_ticket_and_gets_201_with_its_number() {
    with_h(|h| async move {
        for (subject, roles) in [("u1", vec!["user"]), ("e1", vec!["employee"]), ("m1", vec!["moderator", "user"])] {
            let cookie = h.session(subject, "Bot", &roles).await;
            let (status, headers, body) = h.post(&cookie, &valid()).await;
            assert_eq!(status, StatusCode::CREATED, "{roles:?}: {body}");
            assert_eq!(headers[header::CACHE_CONTROL], "no-store");
            assert!(is_ticket_number(body["number"].as_str().unwrap()), "{body}");
            assert!(body["number"].as_str().unwrap().starts_with("INC"));
        }
        assert_eq!(h.count().await, 3);
    })
    .await
}

#[tokio::test]
async fn ac_006_1_no_session_is_401_and_no_filing_role_is_403() {
    with_h(|h| async move {
        let body = serde_json::to_vec(&valid()).unwrap();
        let (status, _, err) = h.post_raw(Some(ORIGIN), None, body.clone()).await;
        assert_eq!(status, StatusCode::UNAUTHORIZED);
        assert_error(&err);
        let (status, _, _) = h.post_raw(Some(ORIGIN), Some("hhd_session=nope"), body.clone()).await;
        assert_eq!(status, StatusCode::UNAUTHORIZED);
        for (subject, roles) in [("m", vec!["moderator"]), ("a", vec!["admin"]), ("n", vec![])] {
            let cookie = h.session(subject, "Bot", &roles).await;
            let (status, _, err) = h.post(&cookie, &valid()).await;
            assert_eq!(status, StatusCode::FORBIDDEN, "{roles:?}");
            assert_error(&err);
        }
        assert_eq!(h.count().await, 0);
    })
    .await
}

#[tokio::test]
async fn ac_006_1_cross_origin_or_missing_origin_is_403() {
    with_h(|h| async move {
        let cookie = h.session("u1", "Bot", &["user"]).await;
        let body = serde_json::to_vec(&valid()).unwrap();
        for origin in [None, Some("http://evil.test"), Some("http://localhost:8080.evil.test"), Some("null")] {
            let (status, _, err) = h.post_raw(origin, Some(&cookie), body.clone()).await;
            assert_eq!(status, StatusCode::FORBIDDEN, "{origin:?}");
            assert_error(&err);
        }
        assert_eq!(h.count().await, 0);
    })
    .await
}

#[tokio::test]
async fn ac_006_1_sign_in_off_refuses_tickets() {
    let app = router(Arc::new(Auth::disabled()));
    let req =
        Request::post("/api/tickets").header(header::ORIGIN, ORIGIN).body(Body::from(valid().to_string())).unwrap();
    assert_eq!(app.oneshot(req).await.unwrap().status(), StatusCode::FORBIDDEN);
}

#[tokio::test]
async fn ac_006_11_checks_run_in_order_and_the_first_failure_wins() {
    with_h(|h| async move {
        let user = h.session("u1", "Bot", &["user"]).await;
        let moderator = h.session("m1", "Mod", &["moderator"]).await;
        let huge = vec![b'{'; TICKET_MAX_BYTES + 1];
        let bad_shape = br#"{"nope": 1}"#.to_vec();
        // Cross-origin beats everything, even with no session and an oversized body.
        assert_eq!(h.post_raw(Some("http://evil.test"), None, huge.clone()).await.0, StatusCode::FORBIDDEN);
        // Then the session.
        assert_eq!(h.post_raw(Some(ORIGIN), None, huge.clone()).await.0, StatusCode::UNAUTHORIZED);
        // Then the role.
        assert_eq!(h.post_raw(Some(ORIGIN), Some(&moderator), huge.clone()).await.0, StatusCode::FORBIDDEN);
        // Then the size.
        assert_eq!(h.post_raw(Some(ORIGIN), Some(&user), huge).await.0, StatusCode::PAYLOAD_TOO_LARGE);
        // Then the shape: no field is named.
        let (status, _, body) = h.post_raw(Some(ORIGIN), Some(&user), bad_shape).await;
        assert_eq!(status, StatusCode::BAD_REQUEST);
        assert_error(&body);
        assert!(body.get("field").is_none(), "{body}");
        let (status, _, _) = h.post_raw(Some(ORIGIN), Some(&user), b"not json".to_vec()).await;
        assert_eq!(status, StatusCode::BAD_REQUEST);
        // Then the fields.
        let (status, _, body) = h.post(&user, &with(valid(), "/summary", json!("hi"))).await;
        assert_eq!(status, StatusCode::BAD_REQUEST);
        assert_eq!(body["field"], "summary");
        assert_eq!(h.count().await, 0);
    })
    .await
}

#[tokio::test]
async fn ac_006_2_api_returns_400_naming_the_field_and_writes_nothing() {
    with_h(|h| async move {
        let cookie = h.session("u1", "Bot", &["user"]).await;
        for (pointer, value, field) in [
            ("/type", json!("outage"), "type"),
            ("/affectedHuman/tenureYears", json!(99), "affectedHuman.tenureYears"),
            ("/description", json!("          "), "description"),
            ("/urgency", json!(null), "urgency"),
        ] {
            let (status, headers, body) = h.post(&cookie, &with(valid(), pointer, value)).await;
            assert_eq!(status, StatusCode::BAD_REQUEST, "{pointer}");
            assert_eq!(headers[header::CONTENT_TYPE], "application/json");
            assert_eq!(body["field"], field);
            assert_error(&body);
        }
        let mut extra = valid();
        extra["priority"] = json!("P1");
        assert_eq!(h.post(&cookie, &extra).await.0, StatusCode::BAD_REQUEST);
        assert_eq!(h.count().await, 0);
    })
    .await
}

#[tokio::test]
async fn ac_006_2_multi_byte_maximums_fit_and_bodies_over_32_kib_get_413() {
    with_h(|h| async move {
        let cookie = h.session("u1", "Bot", &["user"]).await;
        let max = with(
            with(with(valid(), "/description", json!("😀".repeat(4000))), "/summary", json!("😀".repeat(120))),
            "/affectedHuman/name",
            json!("😀".repeat(60)),
        );
        let max = with(max, "/affectedHuman/role", json!("😀".repeat(60)));
        assert!(serde_json::to_vec(&max).unwrap().len() <= TICKET_MAX_BYTES);
        let (status, _, body) = h.post(&cookie, &max).await;
        assert_eq!(status, StatusCode::CREATED, "{body}");
        let (status, _, body) = h.post(&cookie, &with(max.clone(), "/description", json!("😀".repeat(4001)))).await;
        assert_eq!(status, StatusCode::BAD_REQUEST);
        assert_eq!(body["field"], "description");

        let mut over = serde_json::to_vec(&valid()).unwrap();
        over.pop();
        over.extend(std::iter::repeat_n(b' ', TICKET_MAX_BYTES + 1 - over.len() - 1));
        over.push(b'}');
        assert_eq!(over.len(), TICKET_MAX_BYTES + 1);
        let (status, _, body) = h.post_raw(Some(ORIGIN), Some(&cookie), over).await;
        assert_eq!(status, StatusCode::PAYLOAD_TOO_LARGE);
        assert_error(&body);
        assert_eq!(h.count().await, 1);
    })
    .await
}

#[tokio::test]
async fn ac_006_3_numbers_use_the_type_prefix_and_are_unique_from_the_sequence() {
    with_h(|h| async move {
        let cookie = h.session("u1", "Bot", &["user"]).await;
        let mut numbers = Vec::new();
        for (ty, prefix) in TYPES.iter().chain(TYPES.iter()) {
            let (status, _, body) = h.post(&cookie, &with(valid(), "/type", json!(ty))).await;
            assert_eq!(status, StatusCode::CREATED);
            let n = body["number"].as_str().unwrap().to_owned();
            assert!(n.starts_with(prefix) && is_ticket_number(&n), "{n}");
            numbers.push(n[3..].to_owned());
        }
        let mut unique = numbers.clone();
        unique.sort();
        unique.dedup();
        assert_eq!(unique.len(), numbers.len(), "digits are unique across types: {numbers:?}");
    })
    .await
}

#[tokio::test]
async fn ac_006_4_priority_is_calculated_on_the_server() {
    with_h(|h| async move {
        let cookie = h.session("u1", "Bot", &["user"]).await;
        for (impact, urgency, p) in
            [("high", "high", "P1"), ("medium", "high", "P2"), ("low", "high", "P3"), ("low", "low", "P4")]
        {
            let body = with(with(valid(), "/impact", json!(impact)), "/urgency", json!(urgency));
            let (_, _, created) = h.post(&cookie, &body).await;
            let stored: String = sqlx::query_scalar("SELECT priority FROM ticket WHERE number = $1")
                .bind(created["number"].as_str().unwrap())
                .fetch_one(&h.pool)
                .await
                .unwrap();
            assert_eq!(stored, p, "{impact} x {urgency}");
        }
    })
    .await
}

#[tokio::test]
async fn ac_006_5_new_tickets_are_new_and_pending_with_author_and_time() {
    with_h(|h| async move {
        let cookie = h.session("u1", "Ada Bot", &["user"]).await;
        let (_, _, created) = h.post(&cookie, &valid()).await;
        let (state, moderation, author, name, recent): (String, String, String, String, bool) = sqlx::query_as(
            "SELECT state, moderation_status, author_subject, author_name, created_at > now() - interval '1 minute' \
             FROM ticket WHERE number = $1",
        )
        .bind(created["number"].as_str().unwrap())
        .fetch_one(&h.pool)
        .await
        .unwrap();
        assert_eq!(
            (state.as_str(), moderation.as_str(), author.as_str(), name.as_str(), recent),
            ("new", "pending", "u1", "Ada Bot", true)
        );
    })
    .await
}

// ---- GET /api/tickets/:number ----

#[tokio::test]
async fn ac_006_6_author_and_staff_can_read_the_ticket() {
    with_h(|h| async move {
        let author = h.session("u1", "Ada Bot", &["user"]).await;
        let (_, _, created) = h.post(&author, &valid()).await;
        let number = created["number"].as_str().unwrap().to_owned();
        let employee = h.session("e1", "Agent", &["employee"]).await;
        let moderator = h.session("m1", "Mod", &["moderator"]).await;
        let admin = h.session("a1", "Admin", &["admin"]).await;
        h.publish(&number).await;
        for cookie in [&author, &employee, &moderator, &admin] {
            let (status, headers, body) = h.get(Some(cookie), &number).await;
            assert_eq!(status, StatusCode::OK, "{cookie}");
            assert_eq!(headers[header::CACHE_CONTROL], "no-store");
            assert_eq!(body["number"], number);
            assert_eq!(body["type"], "incident");
            assert_eq!(body["summary"], "Human unresponsive after 3pm");
            assert_eq!(body["description"], valid()["description"]);
            assert_eq!(body["affectedHuman"], json!({ "name": "Dave", "role": "Senior Engineer", "tenureYears": 14 }));
            assert_eq!(body["priority"], "P2");
            assert_eq!(body["state"], "new");
            assert_eq!(body["moderation"], "published");
            assert!(body.get("visibility").is_none());
            // CHG-032: an Agent who isn't the author reads it without the name (AC-009-30, Q378).
            let name = if *cookie == employee { Value::Null } else { json!("Ada Bot") };
            assert_eq!(body["authorName"], name);
            let created_at = body["createdAt"].as_str().unwrap();
            assert!(
                created_at.len() == 20 && created_at.ends_with('Z') && created_at.as_bytes()[10] == b'T',
                "{created_at}"
            );
            assert!(body.get("authorSubject").is_none());
        }
    })
    .await
}

#[tokio::test]
async fn ac_006_6_everyone_else_gets_the_same_404() {
    with_h(|h| async move {
        let author = h.session("u1", "Ada Bot", &["user"]).await;
        let (_, _, created) = h.post(&author, &valid()).await;
        let number = created["number"].as_str().unwrap().to_owned();
        let other = h.session("u2", "Other Bot", &["user"]).await;
        let (_, _, missing) = h.get(Some(&author), "INC9999999").await;
        for (who, cookie, n) in [
            ("another user", Some(other.as_str()), number.as_str()),
            ("signed out", None, number.as_str()),
            ("bad session", Some("hhd_session=nope"), number.as_str()),
            ("malformed", Some(author.as_str()), "INC12"),
            ("lower case", Some(author.as_str()), &number.to_lowercase()),
            ("missing", Some(author.as_str()), "INC9999999"),
        ] {
            let (status, headers, body) = h.get(cookie, n).await;
            assert_eq!(status, StatusCode::NOT_FOUND, "{who}");
            assert_eq!(headers[header::CACHE_CONTROL], "no-store");
            assert_eq!(body, missing, "{who}: one indistinguishable body");
        }
    })
    .await
}

// ---- Ticket Queue (CHG-010) ----

fn list_query(pairs: &[(&str, &str)]) -> Result<ListQuery, &'static str> {
    parse_list_query(pairs.iter().map(|(k, v)| (k.to_string(), v.to_string())).collect())
}

#[test]
fn ac_006_13_list_query_defaults_and_validation() {
    let q = list_query(&[]).unwrap();
    assert_eq!((q.tab, q.q.as_deref(), q.page), (Tab::Open, None, 1), "tab defaults to open, page to 1");
    assert!(!q.mine, "mine defaults to off");
    assert_eq!(q.visibility, None, "visibility defaults to none");
    let q = list_query(&[("tab", "resolved"), ("q", "  Coffee  "), ("page", "3")]).unwrap();
    assert_eq!((q.tab, q.q.as_deref(), q.page), (Tab::Resolved, Some("Coffee"), 3), "q is trimmed");
    assert_eq!(list_query(&[("tab", "all")]).unwrap().tab, Tab::All);
    let q100 = "é".repeat(100);
    assert_eq!(list_query(&[("q", &q100)]).unwrap().q.as_deref(), Some(q100.as_str()), "100 scalars fit");
    for bad in [
        vec![("tab", "closed")],
        vec![("tab", "")],
        vec![("q", "")],
        vec![("q", "   ")],
        vec![("q", "é".repeat(101).leak() as &str)],
        vec![("page", "0")],
        vec![("page", "-1")],
        vec![("page", "+2")],
        vec![("page", "1.5")],
        vec![("page", "abc")],
        vec![("page", "99999999999999999999")],
        vec![("tab", "open"), ("tab", "all")],
    ] {
        assert!(list_query(&bad).is_err(), "{bad:?}");
    }
    for repeated in [[("tab", "open"), ("tab", "all")], [("q", "a"), ("q", "b")], [("page", "1"), ("page", "1")]] {
        assert_eq!(
            list_query(&repeated),
            Err("Send each of tab, q, page, mine, visibility, sort, type, priority and assignee at most once."),
            "the repeated-parameter message names sort, type and priority (AC-006-13)"
        );
    }
}

#[test]
fn ac_006_13_q_escapes_like_wildcards() {
    assert_eq!(like_pattern("50%_off\\now"), "%50\\%\\_off\\\\now%");
    assert_eq!(like_pattern("INC"), "%INC%");
}

fn user_with(roles: &[&str]) -> crate::auth::CurrentUser {
    crate::auth::CurrentUser {
        subject: "s1".into(),
        name: "Bot".into(),
        email: "bot@hhd.local".into(),
        roles: roles.iter().map(|r| r.to_string()).collect(),
        ..Default::default()
    }
}

#[test]
fn ac_006_12_scope_is_decided_in_one_place_for_each_role() {
    assert_eq!(scope_for(Some(&user_with(&["user"])), false), Scope::OwnOrPublic("s1"), "a User sees their own and public");
    assert_eq!(scope_for(Some(&user_with(&[])), false), Scope::OwnOrPublic("s1"), "no role: own and public only");
    assert_eq!(scope_for(Some(&user_with(&["user", "something"])), false), Scope::OwnOrPublic("s1"));
    for roles in [&["employee"][..], &["user", "employee"]] {
        assert_eq!(scope_for(Some(&user_with(roles)), false), Scope::OwnOrPublished("s1"), "{roles:?}: own and published");
    }
    for staff in ["moderator", "admin"] {
        assert_eq!(scope_for(Some(&user_with(&[staff])), false), Scope::All, "{staff} sees every ticket");
        assert_eq!(scope_for(Some(&user_with(&["user", "employee", staff])), false), Scope::All, "user + {staff}");
    }
}

impl H {
    async fn list(&self, cookie: Option<&str>, query: &str) -> (StatusCode, HeaderMap, Value) {
        let mut req = Request::get(format!("/api/tickets{query}"));
        if let Some(c) = cookie {
            req = req.header(header::COOKIE, c);
        }
        self.send(req.body(Body::empty()).unwrap()).await
    }

    /// Files a ticket with `summary`, then sets its state and age so ordering is deterministic.
    async fn file(&self, cookie: &str, summary: &str, state: &str, minutes_ago: i32) -> String {
        let (status, _, body) = self.post(cookie, &with(valid(), "/summary", json!(summary))).await;
        assert_eq!(status, StatusCode::CREATED, "{body}");
        let number = body["number"].as_str().unwrap().to_owned();
        sqlx::query(
            "UPDATE ticket SET state = $2, created_at = now() - make_interval(mins => $3), \
                               moderation_status = 'published' WHERE number = $1",
        )
            .bind(&number)
            .bind(state)
            .bind(minutes_ago)
            .execute(&self.pool)
            .await
            .unwrap();
        number
    }
}

fn numbers(body: &Value) -> Vec<String> {
    body["tickets"].as_array().unwrap().iter().map(|t| t["number"].as_str().unwrap().to_owned()).collect()
}

fn assert_private(headers: &HeaderMap) {
    assert_eq!(headers[header::CACHE_CONTROL], "no-store");
    assert_eq!(headers[header::VARY], "Cookie");
}

#[tokio::test]
async fn ac_006_12_users_see_their_own_and_staff_see_all_newest_first() {
    with_h(|h| async move {
        let ada = h.session("u1", "Ada Bot", &["user"]).await;
        let bob = h.session("u2", "Bob Bot", &["user"]).await;
        let a_old = h.file(&ada, "Ada's older ticket", "new", 30).await;
        let b = h.file(&bob, "Bob's ticket", "new", 20).await;
        let a_new = h.file(&ada, "Ada's newer ticket", "new", 1).await;

        let (status, headers, body) = h.list(Some(&ada), "").await;
        assert_eq!(status, StatusCode::OK, "{body}");
        assert_private(&headers);
        assert_eq!(numbers(&body), vec![a_new.clone(), a_old.clone()], "own tickets only, newest first");
        assert_eq!(body["total"], 2);
        let first = &body["tickets"][0];
        assert_eq!(first["type"], "incident");
        assert_eq!(first["summary"], "Ada's newer ticket");
        assert_eq!(first["priority"], "P2");
        assert_eq!(first["state"], "new");
        assert_eq!(first["affectedHuman"], "Dave (Senior Engineer, 14 yrs)");
        let created_at = first["createdAt"].as_str().unwrap();
        assert!(created_at.len() == 20 && created_at.ends_with('Z'), "{created_at}");
        assert!(first.get("authorSubject").is_none() && first.get("description").is_none());

        for role in ["employee", "moderator", "admin"] {
            let staff = h.session(&format!("{role}-1"), "Staff", &[role]).await;
            let (status, headers, body) = h.list(Some(&staff), "").await;
            assert_eq!(status, StatusCode::OK);
            assert_private(&headers);
            assert_eq!(numbers(&body), vec![a_new.clone(), b.clone(), a_old.clone()], "{role} sees every ticket");
        }
    })
    .await
}

#[tokio::test]
async fn ac_006_12_signed_out_gets_the_public_page_and_every_response_is_private() {
    with_h(|h| async move {
        for cookie in [None, Some("hhd_session=nope")] {
            let (status, headers, body) = h.list(cookie, "").await;
            assert_eq!(status, StatusCode::OK, "{cookie:?}");
            assert_private(&headers);
            assert_eq!(body["total"], 0, "no public tickets yet");
        }
        let ada = h.session("u1", "Ada Bot", &["user"]).await;
        let (status, headers, body) = h.list(Some(&ada), "?page=0").await;
        assert_eq!(status, StatusCode::BAD_REQUEST);
        assert_private(&headers);
        assert_error(&body);
    })
    .await
}

#[tokio::test]
async fn ac_006_12_sign_in_off_lists_only_public_tickets() {
    TestDb::create()
        .await
        .run(|url| async move {
            let pool = db::connect_and_migrate(&url).await.unwrap();
            let app = router(Arc::new(Auth::new(None, pool)));
            let res = app.oneshot(Request::get("/api/tickets").body(Body::empty()).unwrap()).await.unwrap();
            assert_eq!(res.status(), StatusCode::OK);
        })
        .await
}

#[tokio::test]
async fn ac_006_13_tabs_counts_q_and_pages() {
    with_h(|h| async move {
        let ada = h.session("u1", "Ada Bot", &["user"]).await;
        let open = h.file(&ada, "Printer is 50% on fire", "in_progress", 50).await;
        let resolved = h.file(&ada, "Coffee machine resolved", "resolved", 40).await;
        let disputed = h.file(&ada, "Coffee disputed fix", "resolved_disputed", 30).await;
        let rejected = h.file(&ada, "Rejected for reasons", "rejected", 20).await;
        let new = h.file(&ada, "Human_name typo", "new", 10).await;

        let (_, _, body) = h.list(Some(&ada), "").await;
        assert_eq!(numbers(&body), vec![new.clone(), open.clone()], "open is the default tab");
        assert_eq!(body["counts"], json!({ "open": 2, "resolved": 3, "all": 5 }));
        assert_eq!(
            (body["total"].clone(), body["page"].clone(), body["pageSize"].clone()),
            (json!(2), json!(1), json!(20))
        );

        let (_, _, body) = h.list(Some(&ada), "?tab=resolved").await;
        assert_eq!(numbers(&body), vec![rejected.clone(), disputed.clone(), resolved.clone()]);
        let (_, _, body) = h.list(Some(&ada), "?tab=all").await;
        assert_eq!(body["total"], 5);

        // q: case-insensitive substring of summary or number, trimmed.
        let (_, _, body) = h.list(Some(&ada), "?tab=all&q=%20%20cOFFee%20").await;
        assert_eq!(numbers(&body), vec![disputed.clone(), resolved.clone()]);
        assert_eq!(body["counts"], json!({ "open": 0, "resolved": 2, "all": 2 }));
        let (_, _, body) = h.list(Some(&ada), &format!("?tab=all&q={}", new[3..].to_lowercase())).await;
        assert_eq!(numbers(&body), vec![new.clone()], "matches the number");

        // %, _ and \ are literal.
        let (_, _, body) = h.list(Some(&ada), "?tab=all&q=50%25").await;
        assert_eq!(numbers(&body), vec![open.clone()]);
        let (_, _, body) = h.list(Some(&ada), "?tab=all&q=%25").await;
        assert_eq!(numbers(&body), vec![open.clone()], "% matches only a literal %");
        let (_, _, body) = h.list(Some(&ada), "?tab=all&q=_").await;
        assert_eq!(numbers(&body), vec![new.clone()], "_ matches only a literal _");
        let (_, _, body) = h.list(Some(&ada), "?tab=all&q=%5C").await;
        assert_eq!(body["total"], 0);

        // 20 per page; past the last page is 200, empty, with the real total.
        for i in 0..20 {
            h.file(&ada, &format!("Bulk ticket {i:02}"), "new", 100 + i).await;
        }
        let (_, _, p1) = h.list(Some(&ada), "?tab=all").await;
        let (_, _, p2) = h.list(Some(&ada), "?tab=all&page=2").await;
        assert_eq!((numbers(&p1).len(), numbers(&p2).len()), (20, 5));
        assert_eq!(p2["tickets"][4]["summary"], "Bulk ticket 19");
        let (status, _, p9) = h.list(Some(&ada), "?tab=all&page=9").await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!((numbers(&p9).len(), p9["total"].clone()), (0, json!(25)));

        for bad in ["?tab=closed", "?q=", "?q=%20", "?page=0", "?page=x", "?tab=all&tab=open"] {
            let (status, headers, body) = h.list(Some(&ada), bad).await;
            assert_eq!(status, StatusCode::BAD_REQUEST, "{bad}");
            assert_private(&headers);
            assert_error(&body);
        }
    })
    .await
}

#[tokio::test]
async fn ac_006_14_a_user_never_learns_about_other_accounts_tickets() {
    with_h(|h| async move {
        let ada = h.session("u1", "Ada Bot", &["user"]).await;
        let bob = h.session("u2", "Bob Bot", &["user"]).await;
        let mut bobs = Vec::new();
        for i in 0..25 {
            bobs.push(
                h.file(&bob, &format!("Secret from Bob {i}"), if i % 2 == 0 { "new" } else { "resolved" }, i).await,
            );
        }
        let mine = h.file(&ada, "Ada's only ticket", "new", 99).await;
        let (_, _, fresh) = h.list(Some(&h.session("u3", "New Bot", &["user"]).await), "?tab=all").await;
        assert_eq!(fresh["counts"], json!({ "open": 0, "resolved": 0, "all": 0 }));
        for query in [
            "?tab=all",
            "?tab=open",
            "?tab=resolved",
            "?tab=all&q=Secret",
            &format!("?tab=all&q={}", bobs[0]),
            "?tab=all&page=2",
        ] {
            let (status, _, body) = h.list(Some(&ada), query).await;
            assert_eq!(status, StatusCode::OK, "{query}");
            assert!(!body.to_string().contains("Secret"), "{query}: no content");
            assert!(numbers(&body).iter().all(|n| *n == mine), "{query}: no numbers");
            assert!(body["total"].as_i64().unwrap() <= 1, "{query}: no counts");
            assert!(body["counts"]["all"].as_i64().unwrap() <= 1, "{query}: no counts");
        }
    })
    .await
}

#[tokio::test]
async fn ac_006_14_values_are_bound_so_sql_in_q_is_just_text() {
    with_h(|h| async move {
        let ada = h.session("u1", "Ada Bot", &["user"]).await;
        h.file(&ada, "Normal ticket here", "new", 1).await;
        let bob = h.session("u2", "Bob Bot", &["user"]).await;
        h.file(&bob, "Bob's ticket", "new", 1).await;
        let (status, _, body) = h.list(Some(&ada), "?tab=all&q=%27%20OR%201%3D1%20--").await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(body["total"], 0);
        // AC-006-85: visibility only parses as an exact word, so SQL in it is a 400, never a query.
        let (status, _, body) = h.list(Some(&ada), "?tab=all&visibility=public%27%20OR%201%3D1%20--").await;
        assert_eq!(status, StatusCode::BAD_REQUEST);
        assert_error(&body);
        let (status, _, body) = h.list(Some(&ada), "?tab=all&visibility=private&q=%27%20OR%201%3D1%20--").await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(body["total"], 0);
    })
    .await
}

#[tokio::test]
async fn ac_006_12_created_at_index_exists_for_the_staff_view() {
    with_h(|h| async move {
        let n: i64 = sqlx::query_scalar(
            "SELECT count(*) FROM pg_indexes WHERE schemaname = current_schema() AND indexname = 'ticket_created_idx'",
        )
        .fetch_one(&h.pool)
        .await
        .unwrap();
        assert_eq!(n, 1);
    })
    .await
}

// ---- Home: My open tickets (CHG-012) ----

#[test]
fn ac_006_19_mine_accepts_only_true_once() {
    assert!(list_query(&[("mine", "true")]).unwrap().mine);
    let q = list_query(&[("tab", "open"), ("mine", "true"), ("page", "1")]).unwrap();
    assert_eq!((q.tab, q.page, q.mine), (Tab::Open, 1, true));
    for bad in ["false", "TRUE", "True", "1", "yes", "", " true", "true "] {
        assert!(list_query(&[("mine", bad)]).is_err(), "mine={bad:?}");
    }
    assert!(list_query(&[("mine", "true"), ("mine", "true")]).is_err(), "a repeated mine");
}

#[test]
fn ac_006_85_visibility_accepts_only_public_or_private_once() {
    assert_eq!(list_query(&[("visibility", "public")]).unwrap().visibility, Some(Visibility::Public));
    assert_eq!(list_query(&[("visibility", "private")]).unwrap().visibility, Some(Visibility::Private));
    let q = list_query(&[("tab", "all"), ("mine", "true"), ("visibility", "private"), ("q", "x"), ("page", "2")]).unwrap();
    assert_eq!((q.tab, q.mine, q.visibility, q.page), (Tab::All, true, Some(Visibility::Private), 2), "combines");
    for bad in ["", "PUBLIC", "Public", "all", "mine", " public", "public ", "true", "public' OR 1=1 --"] {
        assert_eq!(
            list_query(&[("visibility", bad)]),
            Err("Set visibility to public or private, or leave it out."),
            "visibility={bad:?}"
        );
    }
    assert_eq!(
        list_query(&[("visibility", "public"), ("visibility", "public")]),
        Err("Send each of tab, q, page, mine, visibility, sort, type, priority and assignee at most once."),
        "a repeated visibility"
    );
}

// ---- AC-006-105 ----

#[test]
fn ac_006_105_sort_accepts_only_newest_oldest_or_priority_once() {
    assert_eq!(list_query(&[]).unwrap().sort, Sort::Newest, "no sort is newest");
    assert_eq!(list_query(&[("sort", "newest")]).unwrap().sort, Sort::Newest);
    assert_eq!(list_query(&[("sort", "oldest")]).unwrap().sort, Sort::Oldest);
    assert_eq!(list_query(&[("sort", "priority")]).unwrap().sort, Sort::Priority);
    let q = list_query(&[("tab", "all"), ("mine", "true"), ("visibility", "public"), ("q", "x"), ("page", "3"), ("sort", "oldest")])
        .unwrap();
    assert_eq!(
        (q.tab, q.mine, q.visibility, q.q.as_deref(), q.page, q.sort),
        (Tab::All, true, Some(Visibility::Public), Some("x"), 3, Sort::Oldest),
        "combines"
    );
    for bad in [
        "", "Newest", "OLDEST", " priority", "priority ", "created_at", "priority DESC", "1", "number; DROP TABLE ticket --",
        "created_at) --",
    ] {
        assert_eq!(list_query(&[("sort", bad)]), Err("Sort by newest, oldest or priority, or leave it out."), "sort={bad:?}");
    }
    for repeated in [[("sort", "oldest"), ("sort", "oldest")], [("sort", "newest"), ("sort", "priority")]] {
        assert_eq!(list_query(&repeated), Err("Send each of tab, q, page, mine, visibility, sort, type, priority and assignee at most once."));
    }
}

#[test]
fn ac_006_105_order_by_is_a_fixed_clause_per_sort() {
    assert_eq!(Sort::Newest.order_by(), "created_at DESC, number DESC");
    assert_eq!(Sort::Oldest.order_by(), "created_at ASC, number ASC");
    assert_eq!(Sort::Priority.order_by(), "priority ASC, created_at DESC, number DESC");
    assert_eq!(Sort::default(), Sort::Newest);
}

#[test]
fn ac_006_19_mine_never_widens_a_users_scope() {
    let role_sets: [&[&str]; 7] =
        [&["user"], &[], &["user", "something"], &["employee"], &["moderator"], &["admin"], &["user", "admin"]];
    for roles in role_sets {
        assert_eq!(scope_for(Some(&user_with(roles)), true), Scope::Own("s1"), "{roles:?}: mine is always the session's own");
    }
}

#[tokio::test]
async fn ac_006_19_mine_scopes_every_role_to_their_own_tickets() {
    with_h(|h| async move {
        let ada = h.session("u1", "Ada Bot", &["user"]).await;
        let a_old = h.file(&ada, "Ada's older ticket", "new", 30).await;
        let a_done = h.file(&ada, "Ada's resolved ticket", "resolved", 25).await;
        let a_new = h.file(&ada, "Ada's newer ticket", "in_progress", 10).await;

        let (status, headers, body) = h.list(Some(&ada), "?tab=open&mine=true&page=1").await;
        assert_eq!(status, StatusCode::OK, "{body}");
        assert_private(&headers);
        assert_eq!(numbers(&body), vec![a_new.clone(), a_old.clone()], "a User's own open tickets");
        assert_eq!(body["total"], 2);
        assert_eq!(body["counts"], json!({ "open": 2, "resolved": 1, "all": 3 }));

        for role in ["employee", "moderator", "admin"] {
            // Moderators and Admins can't file on their own (AC-006-1), so they carry `user` too. Still staff.
            let roles: &[&str] = if role == "employee" { &[role] } else { &["user", role] };
            let staff = h.session(&format!("{role}-1"), "Staff", roles).await;
            let own = h.file(&staff, &format!("{role}'s ticket"), "new", 5).await;
            let (status, headers, body) = h.list(Some(&staff), "?tab=open&mine=true&page=1").await;
            assert_eq!(status, StatusCode::OK, "{body}");
            assert_private(&headers);
            assert_eq!(numbers(&body), vec![own.clone()], "{role}: only what they filed");
            assert_eq!(body["total"], 1, "{role}");
            assert_eq!(body["counts"], json!({ "open": 1, "resolved": 0, "all": 1 }), "{role}");
            let (_, _, all) = h.list(Some(&staff), "?tab=all").await;
            assert!(numbers(&all).contains(&a_done), "{role}: without mine, the queue is unchanged");
        }
    })
    .await
}

#[tokio::test]
async fn ac_006_19_mine_never_widens_a_users_scope_over_http() {
    with_h(|h| async move {
        let ada = h.session("u1", "Ada Bot", &["user"]).await;
        let bob = h.session("u2", "Bob Bot", &["user"]).await;
        h.file(&bob, "Secret from Bob", "new", 5).await;
        let mine = h.file(&ada, "Ada's ticket", "new", 10).await;
        for query in ["?mine=true", "?mine=true&tab=all", "?mine=true&author=u2", "?mine=true&q=Secret"] {
            let (status, _, body) = h.list(Some(&ada), query).await;
            assert_eq!(status, StatusCode::OK, "{query}");
            assert!(!body.to_string().contains("Secret"), "{query}");
            assert!(numbers(&body).iter().all(|n| *n == mine), "{query}");
            assert!(body["counts"]["all"].as_i64().unwrap() <= 1, "{query}");
        }
    })
    .await
}

#[tokio::test]
async fn ac_006_19_signed_out_is_401_before_parsing() {
    with_h(|h| async move {
        for query in ["?mine=true", "?mine=nope", "?mine=true&mine=true"] {
            for cookie in [None, Some("hhd_session=nope")] {
                let (status, headers, body) = h.list(cookie, query).await;
                assert_eq!(status, StatusCode::UNAUTHORIZED, "{query} {cookie:?}");
                assert_private(&headers);
                assert_error(&body);
            }
        }
    })
    .await
}

#[tokio::test]
async fn ac_006_19_mine_responses_are_private() {
    with_h(|h| async move {
        let ada = h.session("u1", "Ada Bot", &["user"]).await;
        h.file(&ada, "Ada's ticket", "new", 1).await;
        for query in ["?mine=true", "?tab=open&mine=true&page=1"] {
            let (status, headers, _) = h.list(Some(&ada), query).await;
            assert_eq!(status, StatusCode::OK, "{query}");
            assert_private(&headers);
        }
        for bad in ["?mine=false", "?mine=1", "?mine=", "?mine=true&mine=true"] {
            let (status, headers, body) = h.list(Some(&ada), bad).await;
            assert_eq!(status, StatusCode::BAD_REQUEST, "{bad}");
            assert_private(&headers);
            assert_error(&body);
        }
    })
    .await
}

// ---- Ticket replies (CHG-015) ----

use super::replies::{
    author_role, parse_reply_body, validate_reply, NewReplyBody, LIMIT_REACHED, MAX_REPLIES,
    REPLY_MAX_BYTES,
};

impl H {
    async fn reply_raw(
        &self,
        origin: Option<&str>,
        cookie: Option<&str>,
        number: &str,
        body: Vec<u8>,
    ) -> (StatusCode, HeaderMap, Value) {
        let mut req = Request::post(format!("/api/tickets/{number}/replies"))
            .header(header::CONTENT_TYPE, "application/json");
        if let Some(o) = origin {
            req = req.header(header::ORIGIN, o);
        }
        if let Some(c) = cookie {
            req = req.header(header::COOKIE, c);
        }
        self.send(req.body(Body::from(body)).unwrap()).await
    }

    async fn reply(
        &self,
        cookie: &str,
        number: &str,
        body: &Value,
    ) -> (StatusCode, HeaderMap, Value) {
        self.reply_raw(
            Some(ORIGIN),
            Some(cookie),
            number,
            serde_json::to_vec(body).unwrap(),
        )
        .await
    }

    async fn reply_count(&self) -> i64 {
        sqlx::query_scalar("SELECT count(*) FROM ticket_reply")
            .fetch_one(&self.pool)
            .await
            .unwrap()
    }

    /// Files a valid ticket as `cookie` and returns its number.
    async fn file_one(&self, cookie: &str) -> String {
        let (status, _, created) = self.post(cookie, &valid()).await;
        assert_eq!(status, StatusCode::CREATED, "{created}");
        let number = created["number"].as_str().unwrap().to_owned();
        // Published, as the worker would publish clean content, so Employees can read it (AC-009-9).
        self.publish(&number).await;
        number
    }
}

fn user_as(subject: &str, roles: &[&str]) -> crate::auth::CurrentUser {
    crate::auth::CurrentUser {
        subject: subject.into(),
        ..user_with(roles)
    }
}

fn reply_body(v: Value) -> Result<String, FieldError> {
    validate_reply(&serde_json::from_value::<NewReplyBody>(json!({ "body": v })).unwrap())
}

#[test]
fn ac_006_20_can_reply_to_covers_every_role() {
    // (roles, is the ticket's author, can reply)
    let cases: [(&[&str], bool, bool); 14] = [
        (&["user"], true, true),
        (&["user"], false, false),
        (&["employee"], true, true),
        (&["employee"], false, true),
        (&["moderator"], true, false),
        (&["moderator"], false, false),
        (&["admin"], true, false),
        (&["admin"], false, false),
        (&["moderator", "user"], true, true),
        (&["moderator", "user"], false, false),
        (&["admin", "employee"], false, true),
        (&[], true, false),
        (&[], false, false),
        (&["user", "employee"], false, true),
    ];
    for (roles, own, can) in cases {
        let author = if own { "s1" } else { "someone-else" };
        assert_eq!(
            user_as("s1", roles).can_reply_to(author),
            can,
            "{roles:?}, author: {own}"
        );
    }
}

#[tokio::test]
async fn ac_006_20_reply_returns_201_with_the_stored_reply() {
    with_h(|h| async move {
        let author = h.session("u1", "Ada Bot", &["user"]).await;
        let number = h.file_one(&author).await;
        let (status, headers, body) = h
            .reply(
                &author,
                &number,
                &json!({ "body": "  Have you tried a smaller PR?  " }),
            )
            .await;
        assert_eq!(status, StatusCode::CREATED, "{body}");
        assert_eq!(headers[header::LOCATION], format!("/api/tickets/{number}"));
        assert!(body["id"].is_i64(), "{body}");
        assert_eq!(body["body"], "Have you tried a smaller PR?");
        assert_eq!(body["authorName"], "Ada Bot");
        assert_eq!(body["authorRole"], "requester");
        assert_eq!(body["moderation"], "pending");
        assert!(
            body.get("authorSubject").is_none() && !body.to_string().contains("u1"),
            "{body}"
        );
        let (_, _, ticket) = h.get(Some(&author), &number).await;
        assert_eq!(ticket["replies"], json!([body]));
    })
    .await
}

#[tokio::test]
async fn ac_006_20_requester_and_employee_reply_and_others_get_403() {
    with_h(|h| async move {
        let author = h.session("u1", "Ada Bot", &["user"]).await;
        let number = h.file_one(&author).await;
        let employee = h.session("e1", "Agent Bot", &["employee"]).await;
        let moderator = h.session("m1", "Mod Bot", &["moderator"]).await;
        let admin = h.session("a1", "Admin Bot", &["admin"]).await;
        assert_eq!(
            h.reply(&author, &number, &json!({ "body": "one" })).await.0,
            StatusCode::CREATED
        );
        assert_eq!(
            h.reply(&employee, &number, &json!({ "body": "two" }))
                .await
                .0,
            StatusCode::CREATED
        );
        for cookie in [&moderator, &admin] {
            let (status, headers, body) =
                h.reply(cookie, &number, &json!({ "body": "three" })).await;
            assert_eq!(status, StatusCode::FORBIDDEN);
            assert_eq!(
                body["error"],
                "Your account can't reply to this ticket. Only the requester and Agents can."
            );
            assert_private(&headers);
        }
        // The author loses the filing roles: they can still read the ticket, but can't reply.
        sqlx::query("UPDATE auth_session SET roles = '{}' WHERE subject = 'u1'")
            .execute(&h.pool)
            .await
            .unwrap();
        assert_eq!(h.get(Some(&author), &number).await.0, StatusCode::OK);
        assert_eq!(
            h.reply(&author, &number, &json!({ "body": "four" }))
                .await
                .0,
            StatusCode::FORBIDDEN
        );
        assert_eq!(h.reply_count().await, 2);
    })
    .await
}

#[test]
fn ac_006_21_reply_validation_trims_and_counts_unicode_scalar_values() {
    assert_eq!(reply_body(json!("  hi  ")).unwrap(), "hi");
    assert_eq!(reply_body(json!("a")).unwrap(), "a");
    assert_eq!(
        reply_body(json!("😀".repeat(2000))).unwrap(),
        "😀".repeat(2000)
    );
    assert_eq!(
        reply_body(json!(format!("  {}  ", "x".repeat(2000))))
            .unwrap()
            .len(),
        2000
    );
    let required = FieldError {
        field: "body",
        message: "Required. Replies cannot be left blank.",
    };
    let too_long = FieldError {
        field: "body",
        message: "Keep replies to 2,000 characters or fewer.",
    };
    assert_eq!(reply_body(json!("")), Err(required));
    assert_eq!(reply_body(json!(" \n\t ")), Err(required));
    assert_eq!(reply_body(json!("😀".repeat(2001))), Err(too_long));
}

#[test]
fn ac_006_21_extra_fields_are_rejected_by_the_shape() {
    for extra in ["authorName", "authorRole", "visibility", "moderation", "createdAt", "id"] {
        let mut v = json!({ "body": "hi" });
        v[extra] = json!("x");
        assert!(
            serde_json::from_value::<NewReplyBody>(v).is_err(),
            "{extra}"
        );
    }
    assert!(serde_json::from_value::<NewReplyBody>(json!({})).is_err());
    // Serde would accept `["hi"]` as a one-field struct, so the parser checks for an object first.
    for bad in [
        &b"[\"hi\"]"[..],
        b"\"hi\"",
        b"null",
        b"{}",
        br#"{"body":"hi","x":1}"#,
        // Step 6: `body` must be a string, so other types get the shape error, not the field error.
        br#"{"body":null}"#,
        br#"{"body":7}"#,
        br#"{"body":["hi"]}"#,
        br#"{"body":{"text":"hi"}}"#,
    ] {
        assert!(
            parse_reply_body(bad).is_none(),
            "{}",
            String::from_utf8_lossy(bad)
        );
    }
    assert!(parse_reply_body(br#"{"body":"hi"}"#).is_some());
}

#[tokio::test]
async fn ac_006_21_extra_fields_are_rejected_by_the_shape_over_http() {
    with_h(|h| async move {
        let employee = h.session("e1", "Agent Bot", &["employee"]).await;
        let number = h.file_one(&employee).await;
        for extra in [
            json!({ "authorRole": "requester" }),
            json!({ "authorName": "Jon" }),
            json!({ "visibility": "public" }),
            json!({ "moderation": "published" }),
        ] {
            let mut v = extra.clone();
            v["body"] = json!("hi");
            let (status, headers, body) = h.reply(&employee, &number, &v).await;
            assert_eq!(status, StatusCode::BAD_REQUEST, "{extra}");
            assert_eq!(
                body["error"],
                "Send the reply as a JSON object with only a body field."
            );
            assert!(body.get("field").is_none());
            assert_private(&headers);
        }
        // Step 6: a `body` that isn't a string is a shape error, with no `field`.
        for v in [json!({ "body": null }), json!({ "body": 7 }), json!({ "body": ["hi"] })] {
            let (status, headers, body) = h.reply(&employee, &number, &v).await;
            assert_eq!(status, StatusCode::BAD_REQUEST, "{v}");
            assert_eq!(
                body,
                json!({ "error": "Send the reply as a JSON object with only a body field." })
            );
            assert_private(&headers);
        }
        assert_eq!(h.reply_count().await, 0);
    })
    .await
}

#[tokio::test]
async fn ac_006_21_checks_run_in_order_and_the_first_failure_wins() {
    with_h(|h| async move {
        let author = h.session("u1", "Ada Bot", &["user"]).await;
        let other = h.session("u2", "Other Bot", &["user"]).await;
        let moderator = h.session("m1", "Mod", &["moderator"]).await;
        let number = h.file_one(&author).await;
        let huge = vec![b'{'; REPLY_MAX_BYTES + 1];
        let post = |o: Option<&'static str>, c: Option<String>, n: String, b: Vec<u8>| {
            let h = &h;
            async move { h.reply_raw(o, c.as_deref(), &n, b).await }
        };
        // 1. Origin beats everything.
        let (s, _, b) = post(Some("http://evil.test"), None, "nope".into(), huge.clone()).await;
        assert_eq!(s, StatusCode::FORBIDDEN);
        assert_eq!(b["error"], "Send replies from Human Help Desk itself.");
        // 2. Then the session, before any lookup.
        let (s, _, b) = post(Some(ORIGIN), None, "nope".into(), huge.clone()).await;
        assert_eq!(s, StatusCode::UNAUTHORIZED);
        assert_eq!(b["error"], "You're not signed in. Sign in and try again.");
        assert_eq!(
            post(
                Some(ORIGIN),
                Some("hhd_session=nope".into()),
                number.clone(),
                huge.clone()
            )
            .await
            .0,
            StatusCode::UNAUTHORIZED
        );
        // 3. Then a readable ticket.
        assert_eq!(
            post(
                Some(ORIGIN),
                Some(author.clone()),
                "INC12".into(),
                huge.clone()
            )
            .await
            .0,
            StatusCode::NOT_FOUND
        );
        assert_eq!(
            post(
                Some(ORIGIN),
                Some(other.clone()),
                number.clone(),
                huge.clone()
            )
            .await
            .0,
            StatusCode::NOT_FOUND
        );
        // 4. Then the reply permission.
        assert_eq!(
            post(
                Some(ORIGIN),
                Some(moderator.clone()),
                number.clone(),
                huge.clone()
            )
            .await
            .0,
            StatusCode::FORBIDDEN
        );
        // 5. Then the size.
        assert_eq!(
            post(Some(ORIGIN), Some(author.clone()), number.clone(), huge)
                .await
                .0,
            StatusCode::PAYLOAD_TOO_LARGE
        );
        // 6. Then the shape, with no field.
        for bad in [
            &b"not json"[..],
            br#"{"nope": 1}"#,
            br#"[]"#,
            br#"{"body": "a", "body2": "b"}"#,
        ] {
            let (s, _, b) = post(
                Some(ORIGIN),
                Some(author.clone()),
                number.clone(),
                bad.to_vec(),
            )
            .await;
            assert_eq!(
                s,
                StatusCode::BAD_REQUEST,
                "{}",
                String::from_utf8_lossy(bad)
            );
            assert!(b.get("field").is_none(), "{b}");
        }
        // 7. Then the body.
        let (s, _, b) = h.reply(&author, &number, &json!({ "body": "   " })).await;
        assert_eq!(s, StatusCode::BAD_REQUEST);
        assert_eq!(b["field"], "body");
        assert_eq!(h.reply_count().await, 0);
    })
    .await
}

#[tokio::test]
async fn ac_006_21_cross_origin_or_missing_origin_is_403() {
    with_h(|h| async move {
        let author = h.session("u1", "Ada Bot", &["user"]).await;
        let number = h.file_one(&author).await;
        let body = serde_json::to_vec(&json!({ "body": "hi" })).unwrap();
        for origin in [Some("http://evil.test"), Some("null"), None] {
            let (status, headers, _) = h
                .reply_raw(origin, Some(&author), &number, body.clone())
                .await;
            assert_eq!(status, StatusCode::FORBIDDEN, "{origin:?}");
            assert_private(&headers);
        }
        assert_eq!(h.reply_count().await, 0);
    })
    .await
}

#[tokio::test]
async fn ac_006_21_unreadable_tickets_get_the_same_404_as_get() {
    with_h(|h| async move {
        let author = h.session("u1", "Ada Bot", &["user"]).await;
        let other = h.session("u2", "Other Bot", &["user"]).await;
        let number = h.file_one(&author).await;
        let (_, _, missing) = h.get(Some(&author), "INC9999999").await;
        for (who, cookie, n) in [
            ("another user", &other, number.as_str()),
            ("malformed", &author, "INC12"),
            ("lower case", &author, &number.to_lowercase()),
            ("missing", &author, "INC9999999"),
        ] {
            let (status, headers, body) = h.reply(cookie, n, &json!({ "body": "hi" })).await;
            assert_eq!(status, StatusCode::NOT_FOUND, "{who}");
            assert_private(&headers);
            assert_eq!(body, missing, "{who}");
        }
        // The read check comes before the body is read: an oversized body from another user is still 404.
        let huge = vec![b'{'; REPLY_MAX_BYTES + 1];
        assert_eq!(
            h.reply_raw(Some(ORIGIN), Some(&other), &number, huge)
                .await
                .0,
            StatusCode::NOT_FOUND
        );
        assert_eq!(h.reply_count().await, 0);
    })
    .await
}

#[tokio::test]
async fn ac_006_21_multi_byte_maximums_fit_and_bodies_over_32_kib_get_413() {
    with_h(|h| async move {
        let author = h.session("u1", "Ada Bot", &["user"]).await;
        let number = h.file_one(&author).await;
        // 2,000 four-byte characters: 8,000 bytes of text.
        let raw = json!({ "body": "😀".repeat(2000) });
        assert_eq!("😀".repeat(2000).len(), 8000);
        let (status, _, body) = h.reply(&author, &number, &raw).await;
        assert_eq!(status, StatusCode::CREATED, "{body}");
        // The same 2,000 astral characters as \uXXXX\uXXXX escapes: 24,000 bytes of text.
        let escaped = format!(r#"{{"body":"{}"}}"#, "\\ud83d\\ude00".repeat(2000));
        assert_eq!(&escaped[9..21], r"\ud83d\ude00");
        assert!(escaped.len() > 24_000 && escaped.len() <= REPLY_MAX_BYTES);
        let (status, _, body) = h
            .reply_raw(Some(ORIGIN), Some(&author), &number, escaped.into_bytes())
            .await;
        assert_eq!(status, StatusCode::CREATED, "{body}");
        assert_eq!(body["body"], "😀".repeat(2000));
        // 2,001 is one too many.
        let (status, _, body) = h
            .reply(&author, &number, &json!({ "body": "😀".repeat(2001) }))
            .await;
        assert_eq!(status, StatusCode::BAD_REQUEST);
        assert_eq!(body["field"], "body");
        assert_eq!(body["error"], "Keep replies to 2,000 characters or fewer.");
        // Over 32 KiB.
        let mut over = br#"{"body":"hi""#.to_vec();
        over.extend(std::iter::repeat_n(
            b' ',
            REPLY_MAX_BYTES + 1 - over.len() - 1,
        ));
        over.push(b'}');
        assert_eq!(over.len(), REPLY_MAX_BYTES + 1);
        let (status, headers, body) = h
            .reply_raw(Some(ORIGIN), Some(&author), &number, over)
            .await;
        assert_eq!(status, StatusCode::PAYLOAD_TOO_LARGE);
        assert_eq!(
            body["error"],
            "The reply is too large. Shorten it and try again."
        );
        assert_private(&headers);
        assert_eq!(h.reply_count().await, 2);
    })
    .await
}

#[tokio::test]
async fn ac_006_21_invalid_bodies_get_400_and_write_nothing() {
    with_h(|h| async move {
        let author = h.session("u1", "Ada Bot", &["user"]).await;
        let number = h.file_one(&author).await;
        for (v, message) in [
            (json!(""), "Required. Replies cannot be left blank."),
            (json!("  \n\n  "), "Required. Replies cannot be left blank."),
            (
                json!("x".repeat(2001)),
                "Keep replies to 2,000 characters or fewer.",
            ),
        ] {
            let (status, headers, body) = h.reply(&author, &number, &json!({ "body": v })).await;
            assert_eq!(status, StatusCode::BAD_REQUEST, "{v}");
            assert_eq!(body, json!({ "error": message, "field": "body" }));
            assert_private(&headers);
        }
        assert_eq!(h.reply_count().await, 0);
    })
    .await
}

#[tokio::test]
async fn ac_006_21_values_are_bound_so_sql_in_a_reply_is_just_text() {
    with_h(|h| async move {
        let author = h.session("u1", "Ada Bot", &["user"]).await;
        let number = h.file_one(&author).await;
        let sql = "'); DELETE FROM ticket_reply; DROP TABLE ticket; --";
        let (status, _, body) = h.reply(&author, &number, &json!({ "body": sql })).await;
        assert_eq!(status, StatusCode::CREATED, "{body}");
        assert_eq!(body["body"], sql);
        let (_, _, ticket) = h.get(Some(&author), &number).await;
        assert_eq!(ticket["replies"][0]["body"], sql);
        assert_eq!(h.count().await, 1);
        let injected = format!("{number}%27%20OR%20%271%27%3D%271");
        assert_eq!(
            h.reply(&author, &injected, &json!({ "body": "x" })).await.0,
            StatusCode::NOT_FOUND
        );
    })
    .await
}

#[tokio::test]
async fn ac_006_21_every_reply_response_is_private() {
    with_h(|h| async move {
        let author = h.session("u1", "Ada Bot", &["user"]).await;
        let moderator = h.session("m1", "Mod", &["moderator"]).await;
        let number = h.file_one(&author).await;
        let ok = serde_json::to_vec(&json!({ "body": "hi" })).unwrap();
        for (origin, cookie, n, body) in [
            (
                Some("http://evil.test"),
                Some(author.as_str()),
                number.as_str(),
                ok.clone(),
            ),
            (Some(ORIGIN), None, number.as_str(), ok.clone()),
            (
                Some(ORIGIN),
                Some(author.as_str()),
                "INC9999999",
                ok.clone(),
            ),
            (
                Some(ORIGIN),
                Some(moderator.as_str()),
                number.as_str(),
                ok.clone(),
            ),
            (
                Some(ORIGIN),
                Some(author.as_str()),
                number.as_str(),
                vec![b' '; REPLY_MAX_BYTES + 1],
            ),
            (
                Some(ORIGIN),
                Some(author.as_str()),
                number.as_str(),
                b"nope".to_vec(),
            ),
            (
                Some(ORIGIN),
                Some(author.as_str()),
                number.as_str(),
                br#"{"body": ""}"#.to_vec(),
            ),
            (
                Some(ORIGIN),
                Some(author.as_str()),
                number.as_str(),
                ok.clone(),
            ),
        ] {
            let (status, headers, _) = h.reply_raw(origin, cookie, n, body).await;
            assert_private(&headers);
            let _ = status;
        }
    })
    .await
}

#[test]
fn ac_006_22_author_role_is_computed_from_the_subjects() {
    assert_eq!(author_role("u1", "u1"), "requester");
    assert_eq!(author_role("e1", "u1"), "agent");
}

#[tokio::test]
async fn ac_006_22_author_role_and_moderation_come_from_the_server() {
    with_h(|h| async move {
        // An Employee who files a ticket is its requester on it.
        let employee = h.session("e1", "Agent Bot", &["employee"]).await;
        let author = h.session("u1", "Ada Bot", &["user"]).await;
        let number = h.file_one(&author).await;
        let own = h.file_one(&employee).await;
        let (_, _, a) = h.reply(&author, &number, &json!({ "body": "mine" })).await;
        let (_, _, b) = h
            .reply(&employee, &number, &json!({ "body": "theirs" }))
            .await;
        let (_, _, c) = h.reply(&employee, &own, &json!({ "body": "my own" })).await;
        assert_eq!(
            (a["authorRole"].as_str(), a["authorName"].as_str()),
            (Some("requester"), Some("Ada Bot"))
        );
        assert_eq!(
            (b["authorRole"].as_str(), b["authorName"].as_str()),
            (Some("agent"), Some("Agent Bot"))
        );
        assert_eq!(c["authorRole"], "requester");
        for r in [&a, &b, &c] {
            assert_eq!(r["moderation"], "pending");
            assert!(r["createdAt"].as_str().unwrap().ends_with('Z'));
        }
        // Stored with the session's subject and the database's time, for the record.
        let rows: Vec<(String, String, bool)> = sqlx::query_as(
            "SELECT author_subject, author_role, created_at <= now() FROM ticket_reply ORDER BY id",
        )
        .fetch_all(&h.pool)
        .await
        .unwrap();
        assert_eq!(
            rows,
            vec![
                ("u1".into(), "requester".into(), true),
                ("e1".into(), "agent".into(), true),
                ("e1".into(), "requester".into(), true)
            ]
        );
    })
    .await
}

#[tokio::test]
async fn ac_006_22_a_reply_leaves_the_ticket_unchanged() {
    with_h(|h| async move {
        let author = h.session("u1", "Ada Bot", &["user"]).await;
        let employee = h.session("e1", "Agent Bot", &["employee"]).await;
        let number = h.file_one(&author).await;
        let (_, _, mut before) = h.get(Some(&author), &number).await;
        h.reply(&author, &number, &json!({ "body": "one" })).await;
        h.reply(&employee, &number, &json!({ "body": "two" })).await;
        let (_, _, mut after) = h.get(Some(&author), &number).await;
        // `sla` ticks with the clock and `events` come due with it (CHG-017), so they aren't "the ticket".
        for t in [&mut before, &mut after] {
            let o = t.as_object_mut().unwrap();
            for k in ["replies", "sla", "events"] {
                o.remove(k);
            }
        }
        assert_eq!(before, after);
    })
    .await
}

#[tokio::test]
async fn ac_006_23_replies_come_oldest_first_with_can_reply() {
    with_h(|h| async move {
        let author = h.session("u1", "Ada Bot", &["user"]).await;
        let employee = h.session("e1", "Agent Bot", &["employee"]).await;
        let moderator = h.session("m1", "Mod", &["moderator"]).await;
        let number = h.file_one(&author).await;
        let (_, _, empty) = h.get(Some(&author), &number).await;
        assert_eq!(empty["replies"], json!([]));
        for (cookie, text) in [(&author, "1"), (&employee, "2"), (&author, "3")] {
            assert_eq!(
                h.reply(cookie, &number, &json!({ "body": text })).await.0,
                StatusCode::CREATED
            );
        }
        // Same creation time: the id breaks the tie.
        sqlx::query("UPDATE ticket_reply SET created_at = '2026-12-01T09:14:00Z', moderation_status = 'published'")
            .execute(&h.pool)
            .await
            .unwrap();
        for (cookie, can) in [(&author, true), (&employee, true), (&moderator, false)] {
            let (status, _, t) = h.get(Some(cookie), &number).await;
            assert_eq!(status, StatusCode::OK);
            let bodies: Vec<&str> = t["replies"]
                .as_array()
                .unwrap()
                .iter()
                .map(|r| r["body"].as_str().unwrap())
                .collect();
            assert_eq!(bodies, ["1", "2", "3"]);
            assert_eq!(t["canReply"], can);
            let r = &t["replies"][0];
            assert_eq!(r["createdAt"], "2026-12-01T09:14:00Z");
            let mut keys: Vec<&str> = r.as_object().unwrap().keys().map(String::as_str).collect();
            keys.sort();
            assert_eq!(
                keys,
                [
                    "appeal",
                    "authorName",
                    "authorRole",
                    "body",
                    "contentDeleted",
                    "createdAt",
                    "id",
                    "internal",
                    "isPublic",
                    "moderation",
                    "moderatorEdit"
                ]
            );
        }
    })
    .await
}

#[tokio::test]
async fn ac_006_23_only_the_tickets_readers_see_its_replies() {
    with_h(|h| async move {
        let author = h.session("u1", "Ada Bot", &["user"]).await;
        let other = h.session("u2", "Other Bot", &["user"]).await;
        let number = h.file_one(&author).await;
        h.reply(&author, &number, &json!({ "body": "secret reply" }))
            .await;
        for cookie in [Some(other.as_str()), None, Some("hhd_session=nope")] {
            let (status, headers, body) = h.get(cookie, &number).await;
            assert_eq!(status, StatusCode::NOT_FOUND);
            assert_private(&headers);
            assert!(!body.to_string().contains("secret reply"));
        }
    })
    .await
}

#[tokio::test]
async fn ac_006_23_replies_never_appear_in_the_queue_or_its_search() {
    with_h(|h| async move {
        let author = h.session("u1", "Ada Bot", &["user"]).await;
        let employee = h.session("e1", "Agent Bot", &["employee"]).await;
        let number = h.file_one(&author).await;
        h.reply(&author, &number, &json!({ "body": "zebracorn" }))
            .await;
        for cookie in [&author, &employee] {
            for query in ["", "?tab=all", "?q=zebracorn", "?mine=true"] {
                let req = Request::get(format!("/api/tickets{query}"))
                    .header(header::COOKIE, cookie.as_str());
                let (status, _, body) = h.send(req.body(Body::empty()).unwrap()).await;
                assert_eq!(status, StatusCode::OK);
                assert!(!body.to_string().contains("zebracorn"), "{query}: {body}");
                assert!(body["tickets"]
                    .as_array()
                    .unwrap()
                    .iter()
                    .all(|t| t.get("replies").is_none()));
            }
            let req =
                Request::get("/api/tickets?q=zebracorn").header(header::COOKIE, cookie.as_str());
            let (_, _, body) = h.send(req.body(Body::empty()).unwrap()).await;
            assert_eq!(body["total"], 0);
            assert_eq!(body["counts"]["all"], 0);
        }
    })
    .await
}

#[tokio::test]
async fn ac_006_24_the_201st_reply_gets_409_and_writes_nothing() {
    with_h(|h| async move {
        let author = h.session("u1", "Ada Bot", &["user"]).await;
        let number = h.file_one(&author).await;
        sqlx::query(
            "INSERT INTO ticket_reply (ticket_number, body, author_subject, author_name, author_role) \
             SELECT $1, 'r' || g, 'u1', 'Ada Bot', 'requester' FROM generate_series(1, $2 - 1) g",
        )
        .bind(&number)
        .bind(MAX_REPLIES as i32)
        .execute(&h.pool)
        .await
        .unwrap();
        assert_eq!(h.reply(&author, &number, &json!({ "body": "the 200th" })).await.0, StatusCode::CREATED);
        let (status, headers, body) = h.reply(&author, &number, &json!({ "body": "the 201st" })).await;
        assert_eq!(status, StatusCode::CONFLICT);
        assert_eq!(body, json!({ "error": LIMIT_REACHED }));
        assert_eq!(LIMIT_REACHED, "This ticket has reached 200 replies. Submit a new ticket to continue.");
        assert_private(&headers);
        assert_eq!(h.reply_count().await, 200);
    })
    .await
}

#[tokio::test]
async fn ac_006_24_concurrent_replies_never_pass_the_limit() {
    with_h(|h| async move {
        let author = h.session("u1", "Ada Bot", &["user"]).await;
        let number = h.file_one(&author).await;
        sqlx::query(
            "INSERT INTO ticket_reply (ticket_number, body, author_subject, author_name, author_role) \
             SELECT $1, 'r' || g, 'u1', 'Ada Bot', 'requester' FROM generate_series(1, 195) g",
        )
        .bind(&number)
        .execute(&h.pool)
        .await
        .unwrap();
        let h = Arc::new(h);
        let tasks: Vec<_> = (0..20)
            .map(|i| {
                let (h, author, number) = (h.clone(), author.clone(), number.clone());
                tokio::spawn(async move { h.reply(&author, &number, &json!({ "body": format!("c{i}") })).await.0 })
            })
            .collect();
        let mut created = 0;
        for t in tasks {
            match t.await.unwrap() {
                StatusCode::CREATED => created += 1,
                StatusCode::CONFLICT => {}
                other => panic!("unexpected {other}"),
            }
        }
        assert_eq!(created, 5);
        assert_eq!(h.reply_count().await, 200);
    })
    .await
}

#[tokio::test]
async fn ac_006_24_replies_index_exists() {
    with_h(|h| async move {
        let def: String = sqlx::query_scalar(
            "SELECT indexdef FROM pg_indexes WHERE indexname = 'ticket_reply_ticket_created_idx' AND schemaname = current_schema()",
        )
        .fetch_one(&h.pool)
        .await
        .unwrap();
        assert!(def.contains("(ticket_number, created_at, id)"), "{def}");
    })
    .await
}

// ---- Scripted events (CHG-017) ----

impl H {
    /// Moves the ticket's creation `secs` into the past and returns its script.
    async fn backdate(&self, number: &str, secs: i64) -> script::Script {
        let (priority, created): (String, i64) = sqlx::query_as(
            "UPDATE ticket SET created_at = date_trunc('second', now()) - make_interval(secs => $2) WHERE number = $1 \
             RETURNING priority, floor(extract(epoch FROM created_at))::bigint",
        )
        .bind(number)
        .bind(secs as f64)
        .fetch_one(&self.pool)
        .await
        .unwrap();
        script::script(number, &priority, created)
    }

    async fn set_state(&self, number: &str, state: &str) {
        sqlx::query("UPDATE ticket SET state = $2 WHERE number = $1")
            .bind(number)
            .bind(state)
            .execute(&self.pool)
            .await
            .unwrap();
    }

    async fn filed(&self, cookie: &str) -> String {
        let (status, _, body) = self.post(cookie, &valid()).await;
        assert_eq!(status, StatusCode::CREATED, "{body}");
        body["number"].as_str().unwrap().to_owned()
    }
}

fn event_steps(body: &Value) -> Vec<u64> {
    body["events"]
        .as_array()
        .unwrap()
        .iter()
        .map(|e| e["step"].as_u64().unwrap())
        .collect()
}

#[tokio::test]
async fn ac_006_33_only_due_events_are_returned() {
    with_h(|h| async move {
        let alice = h.session("alice", "Alice", &["user"]).await;
        let number = h.filed(&alice).await;
        let (_, _, fresh) = h.get(Some(&alice), &number).await;
        assert_eq!(
            event_steps(&fresh),
            [1],
            "a new ticket has only the acknowledgement: {fresh}"
        );
        let e = &fresh["events"][0];
        assert_eq!(e["kind"], "acknowledged");
        assert_eq!(e["at"], fresh["createdAt"]);
        assert!(script::POOL_A.contains(&e["text"].as_str().unwrap()));
        assert_eq!(e.as_object().unwrap().len(), 4, "step, kind, at, text: {e}");

        // Halfway between steps 3 and 4.
        let probe = script::script(&number, "P2", 0);
        let mid = (probe.steps[2].at + probe.steps[3].at) / 2;
        let s = h.backdate(&number, mid).await;
        let (_, _, body) = h.get(Some(&alice), &number).await;
        assert_eq!(event_steps(&body), [1, 2, 3], "{body}");
        for (got, want) in body["events"].as_array().unwrap().iter().zip(&s.steps) {
            assert_eq!(got["kind"], want.kind);
            assert_eq!(got["text"], want.text.as_str());
            assert_eq!(got["at"], script::iso_utc(want.at).as_str());
        }

        // Long after the breach: all 8, in step order.
        h.backdate(&number, 100 * 3600).await;
        let (_, _, body) = h.get(Some(&alice), &number).await;
        assert_eq!(event_steps(&body), [1, 2, 3, 4, 5, 6, 7, 8]);
        assert_eq!(body["replies"], json!([]), "replies are unchanged");
    })
    .await;
}

#[tokio::test]
async fn ac_006_33_sla_snapshot_and_paused_note() {
    with_h(|h| async move {
        let alice = h.session("alice", "Alice", &["user"]).await;
        let number = h.filed(&alice).await; // P2: high impact, medium urgency
        let (_, _, fresh) = h.get(Some(&alice), &number).await;
        assert_eq!(fresh["sla"]["targetSeconds"], 8 * 3600);
        assert!(
            fresh["sla"]["elapsedSeconds"].as_i64().unwrap() <= 2,
            "{fresh}"
        );
        assert_eq!(fresh["sla"]["pausedNote"], Value::Null);

        let probe = script::script(&number, "P2", 0);
        let into_pause = probe.pause_start + 60;
        let s = h.backdate(&number, into_pause).await;
        let (_, _, body) = h.get(Some(&alice), &number).await;
        assert_eq!(
            body["sla"]["pausedNote"],
            s.steps[3].text.as_str(),
            "{body}"
        );
        assert_eq!(
            body["sla"]["elapsedSeconds"], probe.pause_start,
            "elapsed stops at the pause"
        );
        assert_eq!(event_steps(&body), [1, 2, 3, 4]);

        let pause_len = probe.pause_end - probe.pause_start;
        h.backdate(&number, 9 * 3600 + pause_len).await;
        let (_, _, body) = h.get(Some(&alice), &number).await;
        let elapsed = body["sla"]["elapsedSeconds"].as_i64().unwrap();
        assert!(
            (9 * 3600..9 * 3600 + 3).contains(&elapsed),
            "breached by an hour: {elapsed}"
        );
        assert_eq!(body["sla"]["pausedNote"], Value::Null);
    })
    .await;
}

#[tokio::test]
async fn ac_006_33_only_the_tickets_readers_see_events_and_sla() {
    with_h(|h| async move {
        let alice = h.session("alice", "Alice", &["user"]).await;
        let bob = h.session("bob", "Bob", &["user"]).await;
        let emp = h.session("emp", "Erin", &["employee"]).await;
        let number = h.filed(&alice).await;
        // Employees read a ticket only once it's published (AC-009-9).
        h.publish(&number).await;
        for cookie in [Some(bob.as_str()), None] {
            let (status, headers, body) = h.get(cookie, &number).await;
            assert_eq!(status, StatusCode::NOT_FOUND);
            assert!(
                body.get("events").is_none() && body.get("sla").is_none(),
                "{body}"
            );
            assert_private(&headers);
        }
        for cookie in [&alice, &emp] {
            let (status, headers, body) = h.get(Some(cookie), &number).await;
            assert_eq!(status, StatusCode::OK);
            assert_eq!(event_steps(&body), [1]);
            assert!(body["sla"].is_object());
            assert_private(&headers);
        }
    })
    .await;
}

#[tokio::test]
async fn ac_006_30_reading_a_ticket_writes_nothing() {
    with_h(|h| async move {
        let alice = h.session("alice", "Alice", &["user"]).await;
        let number = h.filed(&alice).await;
        h.backdate(&number, 100 * 3600).await;
        let snapshot = || async {
            let rows: Vec<String> = sqlx::query_scalar(
                "SELECT row_to_json(t)::text FROM ticket t UNION ALL SELECT row_to_json(r)::text FROM ticket_reply r",
            )
            .fetch_all(&h.pool)
            .await
            .unwrap();
            rows
        };
        let before = snapshot().await;
        h.get(Some(&alice), &number).await;
        h.list(Some(&alice), "").await;
        assert_eq!(snapshot().await, before);
        let tables: i64 = sqlx::query_scalar(
            "SELECT count(*) FROM information_schema.tables WHERE table_schema = current_schema() AND table_name ILIKE '%event%'",
        )
        .fetch_one(&h.pool)
        .await
        .unwrap();
        assert_eq!(tables, 0, "no events table");
    })
    .await;
}

#[tokio::test]
async fn ac_006_31_event_text_never_includes_ticket_fields() {
    with_h(|h| async move {
        let alice = h.session("alice", "Alice", &["user"]).await;
        let body = json!({
            "type": "incident",
            "affectedHuman": { "name": "Zebulon <b>", "role": "Quartermaster", "tenureYears": 3 },
            "summary": "Xylophone incident",
            "description": "Wombat <script>alert(1)</script> description",
            "impact": "low",
            "urgency": "low"
        });
        let (_, _, created) = h.post(&alice, &body).await;
        let number = created["number"].as_str().unwrap();
        h.backdate(number, 200 * 3600).await;
        let (_, _, ticket) = h.get(Some(&alice), number).await;
        let events = ticket["events"].as_array().unwrap();
        assert_eq!(events.len(), 8);
        for e in events {
            let text = e["text"].as_str().unwrap();
            for needle in [
                "Zebulon",
                "Quartermaster",
                "Xylophone",
                "Wombat",
                "<",
                "Alice",
                number,
            ] {
                assert!(!text.contains(needle), "{needle} in {text}");
            }
        }
    })
    .await;
}

#[tokio::test]
async fn ac_006_34_state_follows_the_script_while_stored_state_is_new() {
    with_h(|h| async move {
        let alice = h.session("alice", "Alice", &["user"]).await;
        let number = h.filed(&alice).await;
        let (_, _, body) = h.get(Some(&alice), &number).await;
        assert_eq!(body["state"], "new");
        let probe = script::script(&number, "P2", 0);
        for (secs, want) in [
            (probe.steps[1].at + 30, "triaged"),
            (probe.steps[2].at + 30, "in_progress"),
            (probe.steps[3].at + 30, "in_progress"),
            (probe.steps[5].at + 30, "waiting_on_human"),
            (probe.steps[7].at + 30, "waiting_on_human"),
        ] {
            h.backdate(&number, secs).await;
            let (_, _, body) = h.get(Some(&alice), &number).await;
            assert_eq!(body["state"], want, "{secs}s after creation");
        }
    })
    .await;
}

#[tokio::test]
async fn ac_006_34_a_stored_state_other_than_new_wins() {
    with_h(|h| async move {
        let alice = h.session("alice", "Alice", &["user"]).await;
        let number = h.filed(&alice).await;
        h.backdate(&number, 100 * 3600).await;
        for stored in ["triaged", "resolved", "rejected"] {
            h.set_state(&number, stored).await;
            let (_, _, body) = h.get(Some(&alice), &number).await;
            assert_eq!(body["state"], stored);
            assert_eq!(event_steps(&body).len(), 8, "events still show");
            let (_, _, list) = h.list(Some(&alice), "?tab=all").await;
            assert_eq!(list["tickets"][0]["state"], stored);
        }
    })
    .await;
}

#[tokio::test]
async fn ac_006_34_queue_and_detail_agree_and_tabs_are_unchanged() {
    with_h(|h| async move {
        let alice = h.session("alice", "Alice", &["user"]).await;
        let old = h.filed(&alice).await;
        let fresh = h.filed(&alice).await;
        h.backdate(&old, 100 * 3600).await;
        let (_, _, list) = h.list(Some(&alice), "").await;
        assert_eq!(
            list["counts"],
            json!({ "open": 2, "resolved": 0, "all": 2 })
        );
        for item in list["tickets"].as_array().unwrap() {
            let number = item["number"].as_str().unwrap();
            let (_, _, detail) = h.get(Some(&alice), number).await;
            assert_eq!(item["state"], detail["state"], "{number}");
            assert!(item.get("events").is_none() && item.get("sla").is_none());
        }
        let state_of = |n: &str| {
            list["tickets"]
                .as_array()
                .unwrap()
                .iter()
                .find(|t| t["number"] == n)
                .unwrap()["state"]
                .clone()
        };
        assert_eq!(state_of(&old), "waiting_on_human");
        assert_eq!(state_of(&fresh), "new");
        let (_, _, resolved) = h.list(Some(&alice), "?tab=resolved").await;
        assert_eq!(resolved["tickets"], json!([]));
        let (_, _, q) = h.list(Some(&alice), "?q=Triaged").await;
        assert_eq!(q["total"], 0, "q never matches event text");
    })
    .await;
}

#[tokio::test]
async fn ac_006_34_queue_states_come_from_one_query() {
    // The queue's row query reads the creation time and the database clock itself: no second query, no Rust clock.
    assert!(queue_columns().contains("now()") && queue_columns().contains("created_epoch"));
    assert!(ticket_sql().contains("now()") && ticket_sql().contains("created_epoch"));
    with_h(|h| async move {
        let alice = h.session("alice", "Alice", &["user"]).await;
        let mut want = Vec::new();
        for i in 0..PAGE_SIZE + 1 {
            let n = h.filed(&alice).await;
            let s = h.backdate(&n, 3600 * (i + 1) + 30).await;
            let now = s.created + 3600 * (i + 1) + 30;
            want.push((n, script::effective_state("new", &s, now).to_owned()));
        }
        let (_, _, list) = h.list(Some(&alice), "").await;
        let items = list["tickets"].as_array().unwrap();
        assert_eq!(items.len() as i64, PAGE_SIZE);
        for item in items {
            let (_, w) = want
                .iter()
                .find(|(n, _)| item["number"] == n.as_str())
                .unwrap();
            assert_eq!(item["state"], w.as_str());
        }
    })
    .await;
}

/// Every use of `$6` is cast to `text`, so PostgreSQL never infers its type from whichever use comes first and a
/// later reordering can't change it (issue #95).
#[test]
fn ac_006_85_every_use_of_the_visibility_bind_is_cast_to_text() {
    let sql = list_where(None);
    let uses: Vec<usize> = sql.match_indices("$6").map(|(i, _)| i).collect();
    assert_eq!(uses.len(), 3, "{sql}");
    for i in uses {
        assert!(sql[i + 2..].starts_with("::text"), "{}", &sql[i..]);
    }
}

// ---- AC-006-127 ----

#[test]
fn ac_006_127_type_and_priority_accept_only_known_values_once() {
    let q = list_query(&[]).unwrap();
    assert_eq!((q.ticket_type, q.priority), (None, None), "no filter by default");
    for slug in ["incident", "request", "problem", "change"] {
        let q = list_query(&[("type", slug)]).unwrap();
        assert_eq!(q.ticket_type, Some(slug));
    }
    for p in ["P1", "P2", "P3", "P4"] {
        let q = list_query(&[("priority", p)]).unwrap();
        assert_eq!(q.priority, Some(p));
    }
    let q = list_query(&[
        ("tab", "all"),
        ("mine", "true"),
        ("visibility", "public"),
        ("q", "x"),
        ("page", "2"),
        ("sort", "priority"),
        ("type", "change"),
        ("priority", "P1"),
    ])
    .unwrap();
    assert_eq!(
        (q.tab, q.mine, q.visibility, q.q.as_deref(), q.page, q.sort, q.ticket_type, q.priority),
        (Tab::All, true, Some(Visibility::Public), Some("x"), 2, Sort::Priority, Some("change"), Some("P1")),
        "combines"
    );
    for bad in ["", "Incident", "INCIDENT", " incident", "incident ", "inc", "INC", "service request", "all", "change' OR 1=1 --"] {
        assert_eq!(
            list_query(&[("type", bad)]),
            Err("Set type to incident, request, problem or change, or leave it out."),
            "type={bad:?}"
        );
    }
    for bad in ["", "p1", "P0", "P5", "1", " P1", "P1 ", "Critical", "P1' OR 1=1 --"] {
        assert_eq!(
            list_query(&[("priority", bad)]),
            Err("Set priority to P1, P2, P3 or P4, or leave it out."),
            "priority={bad:?}"
        );
    }
    for repeated in [
        [("type", "change"), ("type", "change")],
        [("type", "incident"), ("type", "problem")],
        [("priority", "P1"), ("priority", "P1")],
        [("priority", "P1"), ("priority", "P2")],
    ] {
        assert_eq!(
            list_query(&repeated),
            Err("Send each of tab, q, page, mine, visibility, sort, type, priority and assignee at most once."),
            "{repeated:?}"
        );
    }
}

#[test]
fn ac_006_127_every_use_of_the_type_and_priority_binds_is_cast_to_text() {
    let sql = list_where(None);
    for bind in ["$7", "$8"] {
        let uses: Vec<usize> = sql.match_indices(bind).map(|(i, _)| i).collect();
        assert_eq!(uses.len(), 2, "{bind}: {sql}");
        for i in uses {
            assert!(sql[i + 2..].starts_with("::text"), "{}", &sql[i..]);
        }
    }
    assert!(!sql.contains("$9") && !sql.contains("$10"), "the tab and paging binds come after: {sql}");
}

// ---- `is_author` everywhere (issue #91, AC-003-46) ----

impl H {
    /// Inserts a reply on `number` straight into the table.
    async fn raw_reply(&self, number: &str, subject: &str, name: &str, body: &str, status: &str, public: bool) {
        sqlx::query(
            "INSERT INTO ticket_reply (ticket_number, body, author_subject, author_name, author_role, \
                                       moderation_status, is_public) VALUES ($1, $2, $3, $4, 'agent', $5, $6)",
        )
        .bind(number)
        .bind(body)
        .bind(subject)
        .bind(name)
        .bind(status)
        .bind(public)
        .execute(&self.pool)
        .await
        .unwrap();
    }

    /// A same-origin JSON `POST` as `cookie` (the demo tests use it too).
    async fn post_json(&self, cookie: &str, path: &str, body: &Value) -> (StatusCode, HeaderMap, Value) {
        let req = Request::post(path)
            .header(header::CONTENT_TYPE, "application/json")
            .header(header::ORIGIN, ORIGIN)
            .header(header::COOKIE, cookie)
            .body(Body::from(serde_json::to_vec(body).unwrap()))
            .unwrap();
        self.send(req).await
    }

    /// Hands a ticket to `subject` and sets its moderation status and visibility.
    async fn retarget(&self, number: &str, subject: &str, status: &str, public: bool) {
        sqlx::query("UPDATE ticket SET author_subject = $2, moderation_status = $3, is_public = $4 WHERE number = $1")
            .bind(number)
            .bind(subject)
            .bind(status)
            .bind(public)
            .execute(&self.pool)
            .await
            .unwrap();
    }
}

fn reply_with<'a>(ticket: &'a Value, body: &str) -> &'a Value {
    ticket["replies"].as_array().unwrap().iter().find(|r| r["body"] == body).unwrap_or_else(|| panic!("{body}: {ticket}"))
}

/// A session carrying a `system:` subject (written straight in; the callback refuses one, AC-003-47) is never the
/// author of that subject's tickets and replies: not a full reader of its ticket, not the owner of its private
/// replies, names, queue rows or appeal states, and not allowed to appeal for it. Each assertion failed before the
/// sweep, which compared subjects directly.
#[tokio::test]
async fn ac_003_46_a_system_subject_is_never_the_author_of_tickets_replies_or_appeals() {
    with_h(|h| async move {
        let ada = h.session("u1", "Ada Bot", &["user"]).await;
        let seed = h.session("system:seed", "Seed", &["user"]).await;
        let gen = h.session("system:gen:emp", "Gen", &["employee"]).await;
        // A Moderator reads rejected items, so it reaches the appeal-state and appeal-filing tests.
        let modr = h.session("system:demo:mod", "Demo Mod", &["moderator"]).await;
        let public = h.file_one(&ada).await;
        let private = h.file_one(&ada).await;
        let rejected = h.file_one(&ada).await;
        h.retarget(&public, "system:seed", "published", true).await;
        h.retarget(&private, "system:seed", "pending", false).await;
        h.retarget(&rejected, "system:demo:mod", "rejected", false).await;
        h.raw_reply(&public, "u2", "Bob Bot", "published private reply", "published", false).await;
        h.raw_reply(&public, "system:gen:emp", "Gen Name", "pending gen reply", "pending", false).await;
        h.raw_reply(&public, "system:seed", "Seed Name", "public seed reply", "published", true).await;
        h.raw_reply(&public, "system:demo:mod", "Mod Name", "rejected mod reply", "rejected", false).await;

        // `full_reader` (tickets.rs): not the ticket's author, so only public replies.
        let (status, _, t) = h.get(Some(&seed), &public).await;
        assert_eq!(status, StatusCode::OK, "{t}");
        assert!(!t.to_string().contains("published private reply"), "{t}");
        // The reply query's name test (replies.rs): no name on its own `system:` reply.
        assert!(reply_with(&t, "public seed reply")["authorName"].is_null(), "{t}");
        // `author_appeals` (tickets.rs): no appeal state on its rejected reply or its rejected ticket.
        let (status, _, t) = h.get(Some(&modr), &public).await;
        assert_eq!(status, StatusCode::OK, "{t}");
        assert!(reply_with(&t, "rejected mod reply")["appeal"].is_null(), "{t}");
        let (status, _, t) = h.get(Some(&modr), &rejected).await;
        assert_eq!(status, StatusCode::OK, "{t}");
        assert!(t["appeal"].is_null(), "{t}");
        // The reply query's visibility test (replies.rs): a staff full reader sees published replies, not its pending one.
        let (status, _, t) = h.get(Some(&gen), &public).await;
        assert_eq!(status, StatusCode::OK, "{t}");
        assert!(t.to_string().contains("published private reply"), "{t}");
        assert!(!t.to_string().contains("pending gen reply"), "{t}");

        // `list_where` (tickets.rs): its private ticket is not in its queue, `mine` or not.
        for query in ["?tab=all", "?tab=all&mine=true", "?tab=all&visibility=private"] {
            let (status, _, body) = h.list(Some(&seed), query).await;
            assert_eq!(status, StatusCode::OK, "{body}");
            assert!(!numbers(&body).contains(&private), "{query}: {body}");
        }

        // `file_appeal` (appeals.rs): only the author appeals, and a `system:` item has none.
        let path = format!("/api/moderation/items/ticket/{rejected}/appeal");
        let (status, _, body) = h.post_json(&modr, &path, &json!({ "reason": "Please look again." })).await;
        assert_eq!(status, StatusCode::FORBIDDEN, "{body}");
        assert_eq!(body["error"], crate::moderation::appeals::ONLY_AUTHOR);
        let appeals: i64 = sqlx::query_scalar("SELECT count(*) FROM moderation_appeal").fetch_one(&h.pool).await.unwrap();
        assert_eq!(appeals, 0);
    })
    .await
}

/// The other side of issue #91: "you can't review your own content" is a refusal, so it stays plain subject
/// equality. Routing it through `is_author` would let a `system:` Moderator decide a `system:` item or its appeal.
#[tokio::test]
async fn ac_003_46_own_content_refusals_still_hold_for_a_system_subject() {
    with_h(|h| async move {
        let ada = h.session("u1", "Ada Bot", &["user"]).await;
        let seed_mod = h.session("system:seed", "Seed", &["moderator"]).await;
        let held = h.file_one(&ada).await;
        h.retarget(&held, "system:seed", "held", false).await;
        let path = format!("/api/moderation/items/ticket/{held}/decision");
        let (status, _, body) = h.post_json(&seed_mod, &path, &json!({ "decision": "approve" })).await;
        assert_eq!(status, StatusCode::FORBIDDEN, "{body}");
        assert_eq!(body["error"], crate::moderation::OWN_CONTENT);

        let rejected = h.file_one(&ada).await;
        h.retarget(&rejected, "system:seed", "rejected", false).await;
        let id: i64 = sqlx::query_scalar(
            "INSERT INTO moderation_appeal (item_kind, ticket_number, author_subject, author_name, reason, status) \
             VALUES ('ticket', $1, 'system:seed', 'Seed', 'again', 'open') RETURNING id",
        )
        .bind(&rejected)
        .fetch_one(&h.pool)
        .await
        .unwrap();
        let path = format!("/api/moderation/appeals/{id}/decision");
        let (status, _, body) = h.post_json(&seed_mod, &path, &json!({ "decision": "uphold" })).await;
        assert_eq!(status, StatusCode::FORBIDDEN, "{body}");
        assert_eq!(body["error"], crate::moderation::OWN_CONTENT);
    })
    .await
}

// ---- Internal notes (CHG-044) ----

use super::replies::{MAX_NOTES, NOTE_FORBIDDEN, NOTE_LIMIT_REACHED};

const NOTES_MIGRATION: &str = include_str!("../../../migrations/20261219000001_ticket_internal_notes.sql");

impl H {
    async fn note_raw(&self, origin: Option<&str>, cookie: Option<&str>, number: &str, body: Vec<u8>) -> (StatusCode, HeaderMap, Value) {
        let mut req = Request::post(format!("/api/tickets/{number}/notes")).header(header::CONTENT_TYPE, "application/json");
        if let Some(o) = origin {
            req = req.header(header::ORIGIN, o);
        }
        if let Some(c) = cookie {
            req = req.header(header::COOKIE, c);
        }
        self.send(req.body(Body::from(body)).unwrap()).await
    }

    async fn note(&self, cookie: &str, number: &str, body: &Value) -> (StatusCode, HeaderMap, Value) {
        self.note_raw(Some(ORIGIN), Some(cookie), number, serde_json::to_vec(body).unwrap()).await
    }

    /// Adds a note and publishes it, as the worker would publish clean text (AC-009-26), and returns its id.
    async fn published_note(&self, cookie: &str, number: &str, text: &str) -> i64 {
        let (status, _, b) = self.note(cookie, number, &json!({ "body": text })).await;
        assert_eq!(status, StatusCode::CREATED, "{b}");
        let id = b["id"].as_i64().unwrap();
        sqlx::query("UPDATE ticket_reply SET moderation_status = 'published' WHERE id = $1").bind(id).execute(&self.pool).await.unwrap();
        id
    }

    /// A published ticket that anyone can read, with one public reply.
    async fn public_with_reply(&self, author: &str, reply: &str) -> String {
        let number = self.file_one(author).await;
        sqlx::query("UPDATE ticket SET is_public = true WHERE number = $1").bind(&number).execute(&self.pool).await.unwrap();
        let (status, _, b) = self.reply(author, &number, &json!({ "body": reply })).await;
        assert_eq!(status, StatusCode::CREATED, "{b}");
        sqlx::query("UPDATE ticket_reply SET moderation_status = 'published', is_public = true WHERE id = $1")
            .bind(b["id"].as_i64().unwrap())
            .execute(&self.pool)
            .await
            .unwrap();
        number
    }

    async fn note_count(&self) -> i64 {
        sqlx::query_scalar("SELECT count(*) FROM ticket_reply WHERE internal").fetch_one(&self.pool).await.unwrap()
    }
}

fn texts(body: &Value) -> Vec<String> {
    body["replies"].as_array().unwrap().iter().map(|r| r["body"].as_str().unwrap().to_owned()).collect()
}

#[tokio::test]
async fn ac_006_97_existing_replies_are_not_internal() {
    with_h(|h| async move {
        let author = h.session("u1", "Ada Bot", &["user"]).await;
        let number = h.file_one(&author).await;
        sqlx::query("INSERT INTO ticket_reply (ticket_number, body, author_subject, author_name, author_role) VALUES ($1, 'old', 'u1', 'Ada Bot', 'requester')")
            .bind(&number)
            .execute(&h.pool)
            .await
            .unwrap();
        // Safe to replay (AC-001-18).
        sqlx::raw_sql(NOTES_MIGRATION).execute(&h.pool).await.unwrap();
        let internal: bool = sqlx::query_scalar("SELECT internal FROM ticket_reply").fetch_one(&h.pool).await.unwrap();
        assert!(!internal);
        let (_, _, b) = h.get(Some(&author), &number).await;
        assert_eq!(b["replies"][0]["internal"], false);
    })
    .await
}

#[tokio::test]
async fn ac_006_97_constraint_rejects_a_public_note() {
    with_h(|h| async move {
        let author = h.session("u1", "Ada Bot", &["user"]).await;
        let number = h.file_one(&author).await;
        let r = sqlx::query(
            "INSERT INTO ticket_reply (ticket_number, body, author_subject, author_name, author_role, moderation_status, is_public, internal) \
             VALUES ($1, 'x', 'e1', 'E', 'agent', 'published', true, true)",
        )
        .bind(&number)
        .execute(&h.pool)
        .await;
        let err = r.unwrap_err().to_string();
        assert!(err.contains("ticket_reply_internal_not_public_check"), "{err}");
    })
    .await
}

#[test]
fn ac_006_98_can_add_note_covers_every_role() {
    // (roles, is the ticket's author, can add a note)
    let cases: [(&[&str], bool, bool); 14] = [
        (&["user"], true, false),
        (&["user"], false, false),
        (&["employee"], true, false),
        (&["employee"], false, true),
        (&["moderator"], true, false),
        (&["moderator"], false, false),
        (&["admin"], true, false),
        (&["admin"], false, false),
        (&["moderator", "employee"], true, false),
        (&["moderator", "employee"], false, true),
        (&["admin", "employee"], false, true),
        (&["user", "employee"], false, true),
        (&[], true, false),
        (&[], false, false),
    ];
    for (roles, own, can) in cases {
        let author = if own { "s1" } else { "someone-else" };
        assert_eq!(user_as("s1", roles).can_add_note(author), can, "{roles:?} own={own}");
    }
    // A `system:` subject is never the author (AC-003-46).
    assert!(user_as("system:seed", &["employee"]).can_add_note("system:seed"));
}

#[test]
fn ac_006_98_reads_notes_covers_every_role() {
    // (roles, is the ticket's author, reads notes)
    let cases: [(&[&str], bool, bool); 14] = [
        (&["user"], true, false),
        (&["user"], false, false),
        (&["employee"], true, false),
        (&["employee"], false, true),
        (&["moderator"], true, true),
        (&["moderator"], false, true),
        (&["admin"], true, true),
        (&["admin"], false, true),
        (&["user", "employee"], true, false),
        (&["user", "employee"], false, true),
        (&["moderator", "user"], true, true),
        (&["admin", "employee"], true, true),
        (&[], true, false),
        (&[], false, false),
    ];
    for (roles, own, reads) in cases {
        let author = if own { "s1" } else { "someone-else" };
        assert_eq!(user_as("s1", roles).reads_notes(author), reads, "{roles:?} own={own}");
    }
}

#[tokio::test]
async fn ac_006_99_requester_user_and_signed_out_never_get_a_note() {
    with_h(|h| async move {
        let author = h.session("u1", "Ada Bot", &["user"]).await;
        let other = h.session("u2", "Bea Bot", &["user"]).await;
        let agent = h.session("e1", "Agent Bot", &["employee"]).await;
        let number = h.public_with_reply(&author, "visible reply").await;
        h.published_note(&agent, &number, "secret-note-text").await;
        for cookie in [Some(author.as_str()), Some(other.as_str()), None] {
            let (status, _, b) = h.get(cookie, &number).await;
            assert_eq!(status, StatusCode::OK, "{b}");
            assert_eq!(texts(&b), vec!["visible reply"], "{cookie:?}");
            let raw = b.to_string();
            assert!(!raw.contains("secret-note-text"), "{cookie:?}: {raw}");
            assert!(b["replies"].as_array().unwrap().iter().all(|r| r["internal"] == false));
            assert_eq!(b["canAddNote"], false);
        }
    })
    .await
}

#[tokio::test]
async fn ac_006_99_requester_who_becomes_an_agent_still_gets_no_note() {
    with_h(|h| async move {
        let author = h.session("u1", "Ada Bot", &["user", "employee"]).await;
        let agent = h.session("e1", "Agent Bot", &["employee"]).await;
        let number = h.file_one(&author).await;
        h.published_note(&agent, &number, "behind your back").await;
        let (_, _, b) = h.get(Some(&author), &number).await;
        assert!(texts(&b).is_empty(), "{b}");
        assert_eq!(b["canAddNote"], false);
        assert_eq!(b["canReply"], true);
    })
    .await
}

#[tokio::test]
async fn ac_006_99_agents_moderators_and_admins_read_notes() {
    with_h(|h| async move {
        let author = h.session("u1", "Ada Bot", &["user"]).await;
        let agent = h.session("e1", "Agent Bot", &["employee"]).await;
        let agent2 = h.session("e2", "Other Agent", &["employee"]).await;
        let moderator = h.session("m1", "Mod", &["moderator"]).await;
        let admin = h.session("a1", "Admin", &["admin"]).await;
        let number = h.public_with_reply(&author, "visible reply").await;
        h.published_note(&agent, &number, "a note").await;
        for cookie in [&agent, &agent2, &moderator, &admin] {
            let (_, _, b) = h.get(Some(cookie), &number).await;
            assert_eq!(texts(&b), vec!["visible reply", "a note"], "{cookie}");
            assert_eq!(b["replies"][1]["internal"], true);
            assert_eq!(b["replies"][1]["isPublic"], false);
        }
        // A Moderator reads notes on a ticket they filed themselves.
        let mod_author = h.session("m2", "Mod Author", &["moderator", "user"]).await;
        let own = h.file_one(&mod_author).await;
        h.published_note(&agent, &own, "about the mod").await;
        let (_, _, b) = h.get(Some(&mod_author), &own).await;
        assert_eq!(texts(&b), vec!["about the mod"]);
    })
    .await
}

#[tokio::test]
async fn ac_006_99_note_author_reads_own_pending_note() {
    with_h(|h| async move {
        let author = h.session("u1", "Ada Bot", &["user"]).await;
        let agent = h.session("e1", "Agent Bot", &["employee"]).await;
        let agent2 = h.session("e2", "Other Agent", &["employee"]).await;
        let number = h.file_one(&author).await;
        let (status, _, _) = h.note(&agent, &number, &json!({ "body": "pending note" })).await;
        assert_eq!(status, StatusCode::CREATED);
        let (_, _, b) = h.get(Some(&agent), &number).await;
        assert_eq!(texts(&b), vec!["pending note"]);
        assert_eq!(b["replies"][0]["moderation"], "pending");
        // Another Agent gets it only once it's published, as a reply (AC-006-23).
        let (_, _, b) = h.get(Some(&agent2), &number).await;
        assert!(texts(&b).is_empty(), "{b}");
    })
    .await
}

#[tokio::test]
async fn ac_006_99_note_names_follow_the_reply_rule() {
    with_h(|h| async move {
        let author = h.session("u1", "Ada Bot", &["user"]).await;
        let agent = h.session("e1", "Agent Bot", &["employee"]).await;
        let agent2 = h.session("e2", "Other Agent", &["employee"]).await;
        let moderator = h.session("m1", "Mod", &["moderator"]).await;
        let number = h.file_one(&author).await;
        h.published_note(&agent, &number, "named?").await;
        for (cookie, name) in [(&agent, json!("Agent Bot")), (&agent2, Value::Null), (&moderator, json!("Agent Bot"))] {
            let (_, _, b) = h.get(Some(cookie), &number).await;
            assert_eq!(b["replies"][0]["authorName"], name, "{cookie}");
        }
    })
    .await
}

#[tokio::test]
async fn ac_006_99_can_add_note_in_the_response() {
    with_h(|h| async move {
        let author = h.session("u1", "Ada Bot", &["user"]).await;
        let agent = h.session("e1", "Agent Bot", &["employee"]).await;
        let moderator = h.session("m1", "Mod", &["moderator"]).await;
        let mod_agent = h.session("m2", "Mod Agent", &["moderator", "employee"]).await;
        let number = h.file_one(&author).await;
        for (cookie, can) in [(&author, false), (&agent, true), (&moderator, false), (&mod_agent, true)] {
            let (_, _, b) = h.get(Some(cookie), &number).await;
            assert_eq!(b["canAddNote"], can, "{cookie}");
        }
    })
    .await
}

#[tokio::test]
async fn ac_006_100_note_returns_201_internal() {
    with_h(|h| async move {
        let author = h.session("u1", "Ada Bot", &["user"]).await;
        let agent = h.session("e1", "Agent Bot", &["employee"]).await;
        let number = h.file_one(&author).await;
        let (status, headers, b) = h.note(&agent, &number, &json!({ "body": "  The human is not fine.  " })).await;
        assert_eq!(status, StatusCode::CREATED, "{b}");
        assert_eq!(headers[header::LOCATION], format!("/api/tickets/{number}").as_str());
        assert_private(&headers);
        assert_eq!(b["body"], "The human is not fine.");
        assert_eq!(b["internal"], true);
        assert_eq!(b["authorRole"], "agent");
        assert_eq!(b["moderation"], "pending");
        assert_eq!(b["isPublic"], false);
        assert_eq!(h.note_count().await, 1);
    })
    .await
}

#[tokio::test]
async fn ac_006_100_only_agents_who_didnt_file_it_add_notes() {
    with_h(|h| async move {
        let author = h.session("u1", "Ada Bot", &["user"]).await;
        let agent_author = h.session("e9", "Agent Author", &["employee"]).await;
        let other_user = h.session("u2", "Bea Bot", &["user"]).await;
        let moderator = h.session("m1", "Mod", &["moderator"]).await;
        let admin = h.session("a1", "Admin", &["admin"]).await;
        let number = h.public_with_reply(&author, "r").await;
        let own = h.file_one(&agent_author).await;
        for (cookie, n) in [(&author, &number), (&other_user, &number), (&moderator, &number), (&admin, &number), (&agent_author, &own)] {
            let (status, headers, b) = h.note(cookie, n, &json!({ "body": "x" })).await;
            assert_eq!(status, StatusCode::FORBIDDEN, "{cookie}: {b}");
            assert_eq!(b, json!({ "error": NOTE_FORBIDDEN }));
            assert_private(&headers);
        }
        assert_eq!(NOTE_FORBIDDEN, "Your account can't add internal notes to this ticket. Only Agents who didn't file it can.");
        // AC-006-21's earlier steps first: origin, session, readable ticket.
        let agent = h.session("e1", "Agent Bot", &["employee"]).await;
        let body = serde_json::to_vec(&json!({ "body": "x" })).unwrap();
        assert_eq!(h.note_raw(Some("http://evil.test"), Some(&agent), &number, body.clone()).await.0, StatusCode::FORBIDDEN);
        assert_eq!(h.note_raw(Some(ORIGIN), None, &number, body.clone()).await.0, StatusCode::UNAUTHORIZED);
        let private = h.file_one(&author).await;
        assert_eq!(h.note(&other_user, &private, &json!({ "body": "x" })).await.0, StatusCode::NOT_FOUND);
        assert_eq!(h.note(&agent, "INC9999999", &json!({ "body": "x" })).await.0, StatusCode::NOT_FOUND);
        assert_eq!(h.note_count().await, 0);
    })
    .await
}

#[tokio::test]
async fn ac_006_100_note_takes_only_body() {
    with_h(|h| async move {
        let author = h.session("u1", "Ada Bot", &["user"]).await;
        let agent = h.session("e1", "Agent Bot", &["employee"]).await;
        let number = h.file_one(&author).await;
        for body in [json!({ "body": "x", "internal": false }), json!({ "body": "x", "authorRole": "requester" }), json!(["x"])] {
            let (status, _, b) = h.note(&agent, &number, &body).await;
            assert_eq!(status, StatusCode::BAD_REQUEST, "{body}: {b}");
        }
        let (status, _, b) = h.note(&agent, &number, &json!({ "body": "   " })).await;
        assert_eq!(status, StatusCode::BAD_REQUEST);
        assert_eq!(b["field"], "body");
        assert_eq!(h.note_count().await, 0);
    })
    .await
}

#[tokio::test]
async fn ac_006_100_replies_route_rejects_an_internal_field() {
    with_h(|h| async move {
        let author = h.session("u1", "Ada Bot", &["user"]).await;
        let agent = h.session("e1", "Agent Bot", &["employee"]).await;
        let number = h.file_one(&author).await;
        let (status, _, b) = h.reply(&agent, &number, &json!({ "body": "x", "internal": true })).await;
        assert_eq!(status, StatusCode::BAD_REQUEST, "{b}");
        assert_eq!(h.reply_count().await, 0);
    })
    .await
}

#[tokio::test]
async fn ac_006_100_the_51st_note_is_409() {
    with_h(|h| async move {
        let author = h.session("u1", "Ada Bot", &["user"]).await;
        let agent = h.session("e1", "Agent Bot", &["employee"]).await;
        let number = h.file_one(&author).await;
        sqlx::query(
            "INSERT INTO ticket_reply (ticket_number, body, author_subject, author_name, author_role, internal) \
             SELECT $1, 'n' || g, 'e1', 'Agent Bot', 'agent', true FROM generate_series(1, $2 - 1) g",
        )
        .bind(&number)
        .bind(MAX_NOTES as i32)
        .execute(&h.pool)
        .await
        .unwrap();
        assert_eq!(h.note(&agent, &number, &json!({ "body": "the 50th" })).await.0, StatusCode::CREATED);
        let (status, headers, b) = h.note(&agent, &number, &json!({ "body": "the 51st" })).await;
        assert_eq!(status, StatusCode::CONFLICT);
        assert_eq!(b, json!({ "error": NOTE_LIMIT_REACHED }));
        assert_eq!(NOTE_LIMIT_REACHED, "This ticket has reached 50 internal notes.");
        assert_private(&headers);
        assert_eq!(h.note_count().await, 50);
        // Replies still go through.
        assert_eq!(h.reply(&agent, &number, &json!({ "body": "a reply" })).await.0, StatusCode::CREATED);
    })
    .await
}

#[tokio::test]
async fn ac_006_100_notes_never_count_toward_the_requesters_200() {
    with_h(|h| async move {
        let author = h.session("u1", "Ada Bot", &["user"]).await;
        let number = h.file_one(&author).await;
        sqlx::query(
            "INSERT INTO ticket_reply (ticket_number, body, author_subject, author_name, author_role, internal) \
             SELECT $1, 'r' || g, 'u1', 'Ada Bot', 'requester', false FROM generate_series(1, 199) g \
             UNION ALL SELECT $1, 'n' || g, 'e1', 'Agent Bot', 'agent', true FROM generate_series(1, 50) g",
        )
        .bind(&number)
        .execute(&h.pool)
        .await
        .unwrap();
        assert_eq!(h.reply(&author, &number, &json!({ "body": "the 200th" })).await.0, StatusCode::CREATED);
        let (status, _, b) = h.reply(&author, &number, &json!({ "body": "the 201st" })).await;
        assert_eq!(status, StatusCode::CONFLICT);
        assert_eq!(b, json!({ "error": LIMIT_REACHED }));
    })
    .await
}

#[tokio::test]
async fn ac_006_100_note_goes_to_the_classifier() {
    with_h(|h| async move {
        let author = h.session("u1", "Ada Bot", &["user"]).await;
        let agent = h.session("e1", "Agent Bot", &["employee"]).await;
        let number = h.file_one(&author).await;
        let (_, _, b) = h.note(&agent, &number, &json!({ "body": "plain note" })).await;
        let id = b["id"].as_i64().unwrap();
        let fake = crate::moderation::classifier::FakeClassifier;
        crate::moderation::worker::run_once(&h.pool, Some(&fake), std::time::Duration::from_secs(5)).await;
        let (status, verdicts): (String, i64) = sqlx::query_as(
            "SELECT r.moderation_status, (SELECT count(*) FROM moderation_verdict v WHERE v.reply_id = r.id) FROM ticket_reply r WHERE r.id = $1",
        )
        .bind(id)
        .fetch_one(&h.pool)
        .await
        .unwrap();
        assert_eq!((status.as_str(), verdicts), ("published", 1));
    })
    .await
}

mod demo;
mod state;
mod assign;
mod generator;
mod public;
mod activity;
mod queue_assignee;

// ---- AC-006-136 (parsing) ----

#[test]
fn ac_006_136_assignee_accepts_only_me_or_none_once() {
    assert_eq!(list_query(&[]).unwrap().assignee, None);
    assert_eq!(list_query(&[("assignee", "me")]).unwrap().assignee, Some(AssigneeFilter::Me));
    assert_eq!(list_query(&[("assignee", "none")]).unwrap().assignee, Some(AssigneeFilter::Unassigned));
    for bad in ["", "ME", "None", "you", "agent-1", " me", "me' OR 1=1 --"] {
        assert_eq!(list_query(&[("assignee", bad)]), Err("Set assignee to me or none, or leave it out."), "{bad:?}");
    }
    assert_eq!(list_query(&[("assignee", "me"), ("assignee", "none")]), Err(REPEATED));
    assert_eq!(list_query(&[("assignee", "me"), ("assignee", "me")]), Err(REPEATED));
    assert_eq!(REPEATED, "Send each of tab, q, page, mine, visibility, sort, type, priority and assignee at most once.");
}

#[test]
fn ac_006_136_every_use_of_the_assignee_bind_is_cast_to_text() {
    let me = list_where(Some(AssigneeFilter::Me));
    let uses: Vec<usize> = me.match_indices("$9").map(|(i, _)| i).collect();
    assert_eq!(uses.len(), 1, "{me}");
    for i in uses {
        assert!(me[i + 2..].starts_with("::text"), "{}", &me[i..]);
    }
    assert!(me.ends_with(" AND assignee_subject = $9::text"), "ANDed after the scope: {me}");
    let none = list_where(Some(AssigneeFilter::Unassigned));
    assert!(none.ends_with(" AND assignee_subject IS NULL") && !none.contains("$9"), "{none}");
    assert!(!list_where(None).contains("assignee"));
    assert!(TAB_WHERE.contains("$10") && !TAB_WHERE.contains("$9"));
}
