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

    async fn post_raw(&self, origin: Option<&str>, cookie: Option<&str>, body: Vec<u8>) -> (StatusCode, HeaderMap, Value) {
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
        (High, High, "P1"), (High, Medium, "P2"), (High, Low, "P3"),
        (Medium, High, "P2"), (Medium, Medium, "P3"), (Medium, Low, "P4"),
        (Low, High, "P3"), (Low, Medium, "P4"), (Low, Low, "P4"),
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
    for bad in ["", "INC", "INC000001", "INC00000001", "inc0000001", "KB00000001", "INC00000a1", "INC٠٠٠٠٠٠١", "XYZ0000001"] {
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
    let t = parse(with(with(valid(), "/summary", json!("  Human is AFK  ")), "/affectedHuman/name", json!("\tDave\n"))).unwrap();
    assert_eq!(t.summary, "Human is AFK");
    assert_eq!(t.name, "Dave");
    for (pointer, max) in [("/summary", 120), ("/description", 4000), ("/affectedHuman/name", 60), ("/affectedHuman/role", 60)] {
        // 4-byte characters: exactly the maximum passes, one more fails.
        assert!(parse(with(valid(), pointer, json!("😀".repeat(max)))).is_ok(), "{pointer} at {max}");
        assert!(parse(with(valid(), pointer, json!("😀".repeat(max + 1)))).is_err(), "{pointer} at {max} + 1");
    }
    for years in [0, 80] {
        assert_eq!(parse(with(valid(), "/affectedHuman/tenureYears", json!(years))).unwrap().tenure_years, years as i16);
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
    let req = Request::post("/api/tickets").header(header::ORIGIN, ORIGIN).body(Body::from(valid().to_string())).unwrap();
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
        for (impact, urgency, p) in [("high", "high", "P1"), ("medium", "high", "P2"), ("low", "high", "P3"), ("low", "low", "P4")] {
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
        assert_eq!((state.as_str(), visibility.as_str(), author.as_str(), name.as_str(), recent), ("new", "held", "u1", "Ada Bot", true));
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
            assert!(created_at.len() == 20 && created_at.ends_with('Z') && created_at.as_bytes()[10] == b'T', "{created_at}");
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
