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
        Self { app: router(auth), pool }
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
async fn ac_006_5_new_tickets_are_new_and_held_with_author_and_time() {
    with_h(|h| async move {
        let cookie = h.session("u1", "Ada Bot", &["user"]).await;
        let (_, _, created) = h.post(&cookie, &valid()).await;
        let (state, visibility, author, name, recent): (String, String, String, String, bool) = sqlx::query_as(
            "SELECT state, visibility, author_subject, author_name, created_at > now() - interval '1 minute' \
             FROM ticket WHERE number = $1",
        )
        .bind(created["number"].as_str().unwrap())
        .fetch_one(&h.pool)
        .await
        .unwrap();
        assert_eq!(
            (state.as_str(), visibility.as_str(), author.as_str(), name.as_str(), recent),
            ("new", "held", "u1", "Ada Bot", true)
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
            assert_eq!(body["visibility"], "held");
            assert_eq!(body["authorName"], "Ada Bot");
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
    }
}

#[test]
fn ac_006_12_scope_is_decided_in_one_place_for_each_role() {
    assert_eq!(scope_for(&user_with(&["user"]), false), Some("s1"), "a User sees their own");
    assert_eq!(scope_for(&user_with(&[]), false), Some("s1"), "no role: deny by default, own only");
    assert_eq!(scope_for(&user_with(&["user", "something"]), false), Some("s1"));
    for staff in ["employee", "moderator", "admin"] {
        assert_eq!(scope_for(&user_with(&[staff]), false), None, "{staff} sees every ticket");
        assert_eq!(scope_for(&user_with(&["user", staff]), false), None, "user + {staff}");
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
        sqlx::query("UPDATE ticket SET state = $2, created_at = now() - make_interval(mins => $3) WHERE number = $1")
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
        let a_new = h.file(&ada, "Ada's newer ticket", "new", 10).await;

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
async fn ac_006_12_signed_out_is_401_and_every_response_is_private() {
    with_h(|h| async move {
        for cookie in [None, Some("hhd_session=nope")] {
            let (status, headers, body) = h.list(cookie, "").await;
            assert_eq!(status, StatusCode::UNAUTHORIZED, "{cookie:?}");
            assert_private(&headers);
            assert_error(&body);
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
async fn ac_006_12_sign_in_off_is_401() {
    TestDb::create()
        .await
        .run(|url| async move {
            let pool = db::connect_and_migrate(&url).await.unwrap();
            let app = router(Arc::new(Auth::new(None, pool)));
            let res = app.oneshot(Request::get("/api/tickets").body(Body::empty()).unwrap()).await.unwrap();
            assert_eq!(res.status(), StatusCode::UNAUTHORIZED);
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
fn ac_006_19_mine_never_widens_a_users_scope() {
    let role_sets: [&[&str]; 7] =
        [&["user"], &[], &["user", "something"], &["employee"], &["moderator"], &["admin"], &["user", "admin"]];
    for roles in role_sets {
        assert_eq!(scope_for(&user_with(roles), true), Some("s1"), "{roles:?}: mine is always the session's own");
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
