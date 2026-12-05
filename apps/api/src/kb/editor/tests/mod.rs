//! CHG-021 tests: the KB Editor API (AC-001-39 to AC-001-48) and KB revisions in moderation (AC-009-21 to
//! AC-009-23). Each test runs in its own Postgres schema; sessions are written straight into `auth_session`.

use std::time::Duration;

use axum::{body::Body, http::Request};
use http_body_util::BodyExt;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use tower::ServiceExt;

use super::*;
use crate::{
    auth::OidcSettings,
    db::{self, test_db::TestDb},
    moderation::{
        classifier::{BoxFuture, Classifier, ClassifyError, ClassifyInput, FakeClassifier},
        worker::run_once,
        Kind,
    },
};

const ORIGIN: &str = "http://localhost:8080";
const T: Duration = Duration::from_secs(5);

struct H {
    app: Router,
    pool: PgPool,
}

type R = (StatusCode, HeaderMap, Value);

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
        let repo = Arc::new(crate::kb::PgKbRepository::new(pool.clone()));
        let app = router(auth.clone()).merge(crate::moderation::router(auth)).merge(crate::kb::router(repo));
        Self { app, pool }
    }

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

    async fn send(&self, req: Request<Body>) -> R {
        let res = self.app.clone().oneshot(req).await.unwrap();
        let (status, headers) = (res.status(), res.headers().clone());
        let bytes = res.into_body().collect().await.unwrap().to_bytes();
        (status, headers, serde_json::from_slice(&bytes).unwrap_or(Value::Null))
    }

    async fn get(&self, cookie: Option<&str>, path: &str) -> R {
        let mut req = Request::get(path);
        if let Some(c) = cookie {
            req = req.header(header::COOKIE, c);
        }
        self.send(req.body(Body::empty()).unwrap()).await
    }

    async fn raw(&self, method: &str, origin: Option<&str>, cookie: Option<&str>, path: &str, body: Vec<u8>) -> R {
        let mut req = Request::builder().method(method).uri(path).header(header::CONTENT_TYPE, "application/json");
        if let Some(o) = origin {
            req = req.header(header::ORIGIN, o);
        }
        if let Some(c) = cookie {
            req = req.header(header::COOKIE, c);
        }
        self.send(req.body(Body::from(body)).unwrap()).await
    }

    async fn write(&self, method: &str, cookie: &str, path: &str, body: &Value) -> R {
        self.raw(method, Some(ORIGIN), Some(cookie), path, serde_json::to_vec(body).unwrap()).await
    }

    /// Creates a new article as `cookie`. Returns its number and draft.
    async fn create(&self, cookie: &str, title: &str) -> (String, Value) {
        let (s, _, b) = self.write("POST", cookie, "/api/kb/articles", &fields(title)).await;
        assert_eq!(s, StatusCode::CREATED, "{b}");
        (b["number"].as_str().unwrap().to_owned(), b["draft"].clone())
    }

    async fn submit(&self, cookie: &str, number: &str, lock: i64, confirm: Value) -> R {
        let body = json!({ "lockVersion": lock, "confirmBase": confirm });
        self.write("POST", cookie, &format!("/api/kb/articles/{number}/draft/submit"), &body).await
    }

    async fn save(&self, cookie: &str, number: &str, mut body: Value, lock: Value) -> R {
        body["lockVersion"] = lock;
        self.write("PUT", cookie, &format!("/api/kb/articles/{number}/draft"), &body).await
    }

    /// Creates, submits, classifies (fake) and approves a new article. Returns its number.
    async fn published(&self, author: &str, moderator: &str, title: &str) -> String {
        let (number, draft) = self.create(author, title).await;
        let (s, _, b) = self.submit(author, &number, draft["lockVersion"].as_i64().unwrap(), Value::Null).await;
        assert_eq!(s, StatusCode::OK, "{b}");
        self.classify().await;
        let id = self.revision_id(&number, 1).await;
        let (s, _, b) = self.decide(moderator, id, "approve").await;
        assert_eq!(s, StatusCode::OK, "{b}");
        number
    }

    async fn classify(&self) {
        let fake = FakeClassifier;
        while run_once(&self.pool, Some(&fake), T).await > 0 {}
    }

    async fn revision_id(&self, number: &str, rev: i32) -> i64 {
        sqlx::query_scalar("SELECT id FROM kb_revision WHERE article_id = $1 AND revision = $2")
            .bind(parse_number(number).unwrap() as i32)
            .bind(rev)
            .fetch_one(&self.pool)
            .await
            .unwrap()
    }

    async fn status_of(&self, id: i64) -> String {
        sqlx::query_scalar("SELECT status FROM kb_revision WHERE id = $1").bind(id).fetch_one(&self.pool).await.unwrap()
    }

    async fn decide(&self, cookie: &str, id: i64, decision: &str) -> R {
        let path = format!("/api/moderation/items/kb_revision/{id}/decision");
        self.write("POST", cookie, &path, &json!({ "decision": decision })).await
    }

    async fn live_title(&self, number: &str) -> String {
        sqlx::query_scalar("SELECT title FROM kb_article WHERE id = $1")
            .bind(parse_number(number).unwrap() as i32)
            .fetch_one(&self.pool)
            .await
            .unwrap()
    }
}

fn fields(title: &str) -> Value {
    json!({
        "title": title,
        "category": "peripherals",
        "summary": "The mouse is fine. The human is not.",
        "appliesTo": "Humans with a mouse.",
        "symptoms": "Clicks twice.\r\n\r\nThen again.",
        "cause": "Impatience.",
        "resolution": "Wait.",
        "note": null,
    })
}

async fn with_db<F, Fut>(test: F)
where
    F: FnOnce(H) -> Fut + Send + 'static,
    Fut: std::future::Future<Output = ()> + Send + 'static,
{
    TestDb::create().await.run(|url| async move { test(H::new(&url).await).await }).await
}

struct Roles {
    emp: String,
    emp2: String,
    user: String,
    admin: String,
    modr: String,
    modr2: String,
}

async fn roles(h: &H) -> Roles {
    Roles {
        emp: h.session("emp", "Ada Employee", &["employee"]).await,
        emp2: h.session("emp2", "Bo Employee", &["employee"]).await,
        user: h.session("usr", "Cy User", &["user"]).await,
        admin: h.session("adm", "Di Admin", &["admin"]).await,
        modr: h.session("mod", "Eve Moderator", &["moderator"]).await,
        modr2: h.session("mod2", "Fay Moderator", &["moderator"]).await,
    }
}

// ---- AC-001-39 ----

#[test]
fn ac_001_39_can_edit_kb_covers_every_role() {
    let user = |roles: &[&str]| crate::auth::CurrentUser {
        subject: "s".into(),
        name: "n".into(),
        email: "e".into(),
        roles: roles.iter().map(|r| r.to_string()).collect(),
        ..Default::default()
    };
    assert!(user(&["employee"]).can_edit_kb());
    assert!(user(&["moderator"]).can_edit_kb());
    assert!(!user(&["user"]).can_edit_kb());
    assert!(!user(&["admin"]).can_edit_kb());
    assert!(user(&["admin", "employee"]).can_edit_kb());
}

#[tokio::test]
async fn ac_001_39_editor_routes_need_employee_or_moderator() {
    with_db(|h| async move {
        let r = roles(&h).await;
        let (s, _, b) = h.get(None, "/api/kb/articles/KB0000001/draft").await;
        assert_eq!((s, b["error"].as_str()), (StatusCode::UNAUTHORIZED, Some(SIGN_IN)));
        let (s, _, b) = h.get(Some(&r.user), "/api/kb/articles/KB0000001/draft").await;
        assert_eq!((s, b["error"].as_str()), (StatusCode::FORBIDDEN, Some(NO_ACCESS)));
        let (s, _, _) = h.write("POST", &r.user, "/api/kb/articles", &fields("x")).await;
        assert_eq!(s, StatusCode::FORBIDDEN);
        for c in [&r.emp, &r.modr] {
            let (s, _, _) = h.get(Some(c), "/api/kb/articles/KB0000001/draft").await;
            assert_eq!(s, StatusCode::OK);
        }
    })
    .await
}

#[tokio::test]
async fn ac_001_39_admin_needs_an_editor_role_to_write() {
    with_db(|h| async move {
        let r = roles(&h).await;
        let (s, _, _) = h.write("POST", &r.admin, "/api/kb/articles", &fields("x")).await;
        assert_eq!(s, StatusCode::FORBIDDEN);
        let (s, _, _) = h.get(Some(&r.admin), "/api/kb/articles/KB0000001/draft").await;
        assert_eq!(s, StatusCode::FORBIDDEN);
        let (s, _, b) = h.get(Some(&r.admin), "/api/kb/articles/KB0000001/revisions").await;
        assert_eq!(s, StatusCode::OK, "{b}");
    })
    .await
}

#[tokio::test]
async fn ac_001_39_checks_run_in_order() {
    with_db(|h| async move {
        let r = roles(&h).await;
        let body = serde_json::to_vec(&fields("x")).unwrap();
        // Origin first, even without a session.
        let (s, _, _) = h.raw("POST", Some("https://evil.test"), None, "/api/kb/articles", body.clone()).await;
        assert_eq!(s, StatusCode::FORBIDDEN);
        // Session before role and number.
        let (s, _, _) = h.raw("PUT", Some(ORIGIN), None, "/api/kb/articles/nope/draft", body.clone()).await;
        assert_eq!(s, StatusCode::UNAUTHORIZED);
        // Role before number.
        let (s, _, _) = h.raw("PUT", Some(ORIGIN), Some(&r.user), "/api/kb/articles/nope/draft", body.clone()).await;
        assert_eq!(s, StatusCode::FORBIDDEN);
        // Number before body.
        let (s, _, _) = h.raw("PUT", Some(ORIGIN), Some(&r.emp), "/api/kb/articles/nope/draft", b"[]".to_vec()).await;
        assert_eq!(s, StatusCode::NOT_FOUND);
    })
    .await
}

#[tokio::test]
async fn ac_001_39_unpublished_articles_are_404_to_other_editors() {
    with_db(|h| async move {
        let r = roles(&h).await;
        let (number, _) = h.create(&r.emp, "Secret new article").await;
        let (s, _, b) = h.get(Some(&r.emp2), &format!("/api/kb/articles/{number}/draft")).await;
        assert_eq!(s, StatusCode::NOT_FOUND);
        let (_, _, unknown) = h.get(Some(&r.emp2), "/api/kb/articles/KB9999999/draft").await;
        assert_eq!(b, unknown);
        let (s, _, _) = h.get(Some(&r.emp2), &format!("/api/kb/articles/{number}/revisions")).await;
        assert_eq!(s, StatusCode::NOT_FOUND);
        for c in [&r.emp, &r.modr] {
            let (s, _, _) = h.get(Some(c), &format!("/api/kb/articles/{number}/draft")).await;
            assert_eq!(s, StatusCode::OK);
        }
    })
    .await
}

// ---- AC-001-40 ----

#[tokio::test]
async fn ac_001_40_seed_articles_get_revision_1_live() {
    with_db(|h| async move {
        let missing: i64 = sqlx::query_scalar(
            "SELECT count(*) FROM kb_article a LEFT JOIN kb_revision r ON r.id = a.live_revision_id \
             WHERE r.id IS NULL OR r.revision <> 1 OR r.status <> 'published' OR r.author_name <> 'Help desk' \
                OR r.author_subject <> 'system:seed' OR r.title <> a.title",
        )
        .fetch_one(&h.pool)
        .await
        .unwrap();
        assert_eq!(missing, 0);
        let seeded: i64 = sqlx::query_scalar("SELECT count(*) FROM kb_revision").fetch_one(&h.pool).await.unwrap();
        assert!(seeded > 0);
    })
    .await
}

#[tokio::test]
async fn ac_001_40_new_articles_dont_collide_with_seed_numbers() {
    with_db(|h| async move {
        let r = roles(&h).await;
        let max: i32 = sqlx::query_scalar("SELECT max(id) FROM kb_article").fetch_one(&h.pool).await.unwrap();
        let (number, _) = h.create(&r.emp, "Brand new").await;
        assert!(parse_number(&number).unwrap() as i32 > max);
    })
    .await
}

#[tokio::test]
async fn ac_001_40_migration_replay_changes_nothing() {
    with_db(|h| async move {
        let before: (i64, i64) =
            sqlx::query_as("SELECT (SELECT count(*) FROM kb_revision), (SELECT sum(live_revision_id) FROM kb_article)::bigint")
                .fetch_one(&h.pool)
                .await
                .unwrap();
        let sql = include_str!("../../../../migrations/20261207000001_kb_revisions.sql");
        sqlx::raw_sql(sql).execute(&h.pool).await.unwrap();
        let after: (i64, i64) =
            sqlx::query_as("SELECT (SELECT count(*) FROM kb_revision), (SELECT sum(live_revision_id) FROM kb_article)::bigint")
                .fetch_one(&h.pool)
                .await
                .unwrap();
        assert_eq!(before, after);
    })
    .await
}

// ---- AC-001-41 ----

#[tokio::test]
async fn ac_001_41_editor_state_has_live_draft_and_waiting() {
    with_db(|h| async move {
        let r = roles(&h).await;
        let (s, _, b) = h.get(Some(&r.emp), "/api/kb/articles/KB0000001/draft").await;
        assert_eq!(s, StatusCode::OK);
        assert_eq!((b["number"].as_str(), b["published"].as_bool(), b["liveRevision"].as_i64()), (Some("KB0000001"), Some(true), Some(1)));
        assert_eq!(b["live"]["title"], "Human will not boot before coffee");
        assert!(b["draft"].is_null());
        assert_eq!(b["waiting"], json!([]));
        let (s, _, d) = h.save(&r.emp, "KB0000001", fields("Edited"), Value::Null).await;
        assert_eq!(s, StatusCode::OK, "{d}");
        h.submit(&r.emp, "KB0000001", d["lockVersion"].as_i64().unwrap(), Value::Null).await;
        h.save(&r.emp, "KB0000001", fields("Second edit"), Value::Null).await;
        let (_, _, b) = h.get(Some(&r.emp), "/api/kb/articles/KB0000001/draft").await;
        assert_eq!(b["draft"]["title"], "Second edit");
        assert_eq!(b["draft"]["baseRevision"], 1);
        assert!(b["draft"]["savedAt"].as_str().unwrap().ends_with('Z'));
        assert_eq!(b["waiting"], json!([{ "revision": 2, "status": "pending" }]));
    })
    .await
}

#[tokio::test]
async fn ac_001_41_other_authors_drafts_are_never_returned() {
    with_db(|h| async move {
        let r = roles(&h).await;
        h.save(&r.emp, "KB0000001", fields("Mine"), Value::Null).await;
        let (_, _, b) = h.get(Some(&r.emp2), "/api/kb/articles/KB0000001/draft").await;
        assert!(b["draft"].is_null());
        assert_eq!(b["waiting"], json!([]));
    })
    .await
}

// ---- AC-001-42 ----

#[tokio::test]
async fn ac_001_42_new_article_is_unpublished_with_a_number() {
    with_db(|h| async move {
        let r = roles(&h).await;
        let (s, headers, b) = h.write("POST", &r.emp, "/api/kb/articles", &fields("New one")).await;
        assert_eq!(s, StatusCode::CREATED);
        let number = b["number"].as_str().unwrap();
        assert_eq!(headers[header::LOCATION], format!("/api/kb/articles/{number}/draft"));
        assert_eq!(b["draft"]["lockVersion"], 1);
        let (s, _, _) = h.get(None, &format!("/api/kb/articles/{number}")).await;
        assert_eq!(s, StatusCode::NOT_FOUND);
    })
    .await
}

#[tokio::test]
async fn ac_001_42_create_needs_title_and_category() {
    with_db(|h| async move {
        let r = roles(&h).await;
        let mut f = fields("");
        let (s, _, b) = h.write("POST", &r.emp, "/api/kb/articles", &f).await;
        assert_eq!((s, b["field"].as_str()), (StatusCode::BAD_REQUEST, Some("title")));
        f["title"] = json!("Has a title");
        f["category"] = Value::Null;
        let (s, _, b) = h.write("POST", &r.emp, "/api/kb/articles", &f).await;
        assert_eq!((s, b["field"].as_str(), b["error"].as_str()), (StatusCode::BAD_REQUEST, Some("category"), Some("Choose a category.")));
        f["category"] = json!("peripherals");
        f["summary"] = json!("");
        let (s, _, _) = h.write("POST", &r.emp, "/api/kb/articles", &f).await;
        assert_eq!(s, StatusCode::CREATED);
    })
    .await
}

#[tokio::test]
async fn ac_001_42_new_article_limit() {
    with_db(|h| async move {
        let r = roles(&h).await;
        for i in 0..5 {
            h.create(&r.emp, &format!("Article {i}")).await;
        }
        let before: i64 = sqlx::query_scalar("SELECT count(*) FROM kb_article").fetch_one(&h.pool).await.unwrap();
        let (s, _, b) = h.write("POST", &r.emp, "/api/kb/articles", &fields("Sixth")).await;
        assert_eq!((s, b["code"].as_str(), b["error"].as_str()), (StatusCode::CONFLICT, Some("new_article_limit"), Some(NEW_ARTICLE_LIMIT_MSG)));
        let after: i64 = sqlx::query_scalar("SELECT count(*) FROM kb_article").fetch_one(&h.pool).await.unwrap();
        assert_eq!(before, after);
        // Another author is unaffected.
        h.create(&r.emp2, "Theirs").await;
    })
    .await
}

#[tokio::test]
async fn ac_001_42_rejected_new_articles_free_a_slot() {
    with_db(|h| async move {
        let r = roles(&h).await;
        let mut first = None;
        for i in 0..5 {
            let (n, d) = h.create(&r.emp, &format!("Article {i}")).await;
            first.get_or_insert((n, d));
        }
        let (number, draft) = first.unwrap();
        h.submit(&r.emp, &number, draft["lockVersion"].as_i64().unwrap(), Value::Null).await;
        let (s, _, _) = h.write("POST", &r.emp, "/api/kb/articles", &fields("Still capped")).await;
        assert_eq!(s, StatusCode::CONFLICT);
        h.classify().await;
        let (s, _, _) = h.decide(&r.modr, h.revision_id(&number, 1).await, "reject").await;
        assert_eq!(s, StatusCode::OK);
        let (s, _, _) = h.write("POST", &r.emp, "/api/kb/articles", &fields("Now allowed")).await;
        assert_eq!(s, StatusCode::CREATED);
    })
    .await
}

#[tokio::test]
async fn ac_001_42_auto_rejected_new_articles_keep_their_slot_for_a_day() {
    with_db(|h| async move {
        let r = roles(&h).await;
        let mut numbers = Vec::new();
        for i in 0..5 {
            let mut f = fields(&format!("Article {i}"));
            f["cause"] = json!("Because spicy-reject.");
            let (s, _, b) = h.write("POST", &r.emp, "/api/kb/articles", &f).await;
            assert_eq!(s, StatusCode::CREATED, "{b}");
            let number = b["number"].as_str().unwrap().to_owned();
            h.submit(&r.emp, &number, b["draft"]["lockVersion"].as_i64().unwrap(), Value::Null).await;
            h.classify().await;
            assert_eq!(h.status_of(h.revision_id(&number, 1).await).await, "rejected");
            numbers.push(number);
        }
        let before: i64 = sqlx::query_scalar("SELECT count(*) FROM kb_article").fetch_one(&h.pool).await.unwrap();
        let (s, _, b) = h.write("POST", &r.emp, "/api/kb/articles", &fields("Sixth")).await;
        assert_eq!((s, b["code"].as_str()), (StatusCode::CONFLICT, Some("new_article_limit")));
        let after: i64 = sqlx::query_scalar("SELECT count(*) FROM kb_article").fetch_one(&h.pool).await.unwrap();
        assert_eq!(before, after);
        // The unpublished article row holds no body; the revision does.
        let cause: String = sqlx::query_scalar("SELECT cause FROM kb_article WHERE id = $1")
            .bind(parse_number(&numbers[0]).unwrap() as i32)
            .fetch_one(&h.pool)
            .await
            .unwrap();
        assert_eq!(cause, "");
        // An automatic rejection frees its slot after 24 hours, so nobody is locked out for good.
        sqlx::query("UPDATE kb_revision SET moderation_decided_at = now() - interval '25 hours' WHERE status = 'rejected'")
            .execute(&h.pool)
            .await
            .unwrap();
        let (s, _, _) = h.write("POST", &r.emp, "/api/kb/articles", &fields("Next day")).await;
        assert_eq!(s, StatusCode::CREATED);
    })
    .await
}

// ---- AC-001-43 ----

#[tokio::test]
async fn ac_001_43_create_and_update_draft_with_lock_version() {
    with_db(|h| async move {
        let r = roles(&h).await;
        let (s, _, d) = h.save(&r.emp, "KB0000002", fields("v1 draft"), Value::Null).await;
        assert_eq!((s, d["lockVersion"].as_i64(), d["baseRevision"].as_i64()), (StatusCode::OK, Some(1), Some(1)));
        let (s, _, d) = h.save(&r.emp, "KB0000002", fields("v2 draft"), json!(1)).await;
        assert_eq!((s, d["lockVersion"].as_i64(), d["title"].as_str()), (StatusCode::OK, Some(2), Some("v2 draft")));
        let (s, _, b) = h.save(&r.emp, "KB0000002", fields("dup"), Value::Null).await;
        assert_eq!((s, b["code"].as_str()), (StatusCode::CONFLICT, Some("draft_changed")));
    })
    .await
}

#[tokio::test]
async fn ac_001_43_stale_lock_version_is_409() {
    with_db(|h| async move {
        let r = roles(&h).await;
        h.save(&r.emp, "KB0000002", fields("first"), Value::Null).await;
        h.save(&r.emp, "KB0000002", fields("tab A"), json!(1)).await;
        let (s, _, b) = h.save(&r.emp, "KB0000002", fields("tab B"), json!(1)).await;
        assert_eq!((s, b["code"].as_str(), b["error"].as_str()), (StatusCode::CONFLICT, Some("draft_changed"), Some(DRAFT_CHANGED)));
        let (_, _, state) = h.get(Some(&r.emp), "/api/kb/articles/KB0000002/draft").await;
        assert_eq!(state["draft"]["title"], "tab A");
    })
    .await
}

#[tokio::test]
async fn ac_001_43_drafts_belong_to_their_author() {
    with_db(|h| async move {
        let r = roles(&h).await;
        h.save(&r.emp, "KB0000002", fields("Ada's"), Value::Null).await;
        // Bo's lockVersion 1 can't touch Ada's draft: Bo has none.
        let (s, _, _) = h.save(&r.emp2, "KB0000002", fields("Bo's"), json!(1)).await;
        assert_eq!(s, StatusCode::CONFLICT);
        let (s, _, _) = h.save(&r.emp2, "KB0000002", fields("Bo's"), Value::Null).await;
        assert_eq!(s, StatusCode::OK);
        let (_, _, a) = h.get(Some(&r.emp), "/api/kb/articles/KB0000002/draft").await;
        assert_eq!(a["draft"]["title"], "Ada's");
    })
    .await
}

#[tokio::test]
async fn ac_001_43_author_comes_from_the_session() {
    with_db(|h| async move {
        let r = roles(&h).await;
        let mut body = fields("Named");
        body["authorName"] = json!("Mallory");
        let (s, _, _) = h.save(&r.emp, "KB0000002", body, Value::Null).await;
        assert_eq!(s, StatusCode::BAD_REQUEST);
        h.save(&r.emp, "KB0000002", fields("Named"), Value::Null).await;
        let (name, subject): (String, String) =
            sqlx::query_as("SELECT author_name, author_subject FROM kb_revision WHERE status = 'draft'").fetch_one(&h.pool).await.unwrap();
        assert_eq!((name.as_str(), subject.as_str()), ("Ada Employee", "emp"));
    })
    .await
}

// ---- AC-001-44 ----

fn f_with(key: &str, value: &str) -> Fields {
    let mut f = Fields {
        title: "T".into(),
        category: Some("peripherals".into()),
        summary: "S".into(),
        applies_to: "A".into(),
        symptoms: "Sy".into(),
        cause: "C".into(),
        resolution: "R".into(),
        note: None,
    };
    let v = value.to_owned();
    match key {
        "title" => f.title = v,
        "category" => f.category = Some(v).filter(|v| !v.is_empty()),
        "summary" => f.summary = v,
        "appliesTo" => f.applies_to = v,
        "symptoms" => f.symptoms = v,
        "cause" => f.cause = v,
        "resolution" => f.resolution = v,
        "note" => f.note = Some(v),
        _ => unreachable!(),
    }
    f
}

#[test]
fn ac_001_44_field_limits_and_messages() {
    let cases = [
        ("title", "", "Add a title."),
        ("title", &"x".repeat(121), "Keep the title to 120 characters or fewer."),
        ("category", "", "Choose a category."),
        ("category", "nope", "Choose a category."),
        ("summary", "", "Add a summary."),
        ("summary", &"x".repeat(281), "Keep the summary to 280 characters or fewer."),
        ("appliesTo", "", "Add who this applies to."),
        ("appliesTo", &"x".repeat(281), "Keep this to 280 characters or fewer."),
        ("symptoms", "", "Add the symptoms."),
        ("cause", "", "Add the cause."),
        ("resolution", "", "Add the resolution."),
        ("resolution", &"é".repeat(4001), "Keep each section to 4,000 characters or fewer."),
        ("note", &"x".repeat(1001), "Keep the note to 1,000 characters or fewer."),
    ];
    for (key, value, message) in cases {
        assert_eq!(validate_fields(&f_with(key, value), Mode::Submit), Err((key, message)), "{key}");
    }
    assert_eq!(validate_fields(&f_with("resolution", &"é".repeat(4000)), Mode::Submit), Ok(()));
    assert_eq!(validate_fields(&f_with("note", &"x".repeat(1000)), Mode::Submit), Ok(()));
}

#[test]
fn ac_001_44_drafts_may_be_incomplete() {
    let blank = Fields::default();
    assert_eq!(validate_fields(&blank, Mode::Save), Ok(()));
    assert_eq!(validate_fields(&blank, Mode::Create), Err(("title", "Add a title.")));
    assert!(validate_fields(&f_with("title", &"x".repeat(121)), Mode::Save).is_err());
}

#[test]
fn ac_001_44_line_endings_are_normalized_and_fields_trimmed() {
    assert_eq!(normalize("  a\r\n\r\nb\rc  \n"), "a\n\nb\nc");
    let f = fields_from(fields("  Padded  ").as_object().unwrap()).unwrap();
    assert_eq!(f.title, "Padded");
    assert_eq!(f.symptoms, "Clicks twice.\n\nThen again.");
    let mut v = fields("x");
    v["note"] = json!("   ");
    assert_eq!(fields_from(v.as_object().unwrap()).unwrap().note, None);
}

#[test]
fn ac_001_44_control_and_bidi_characters_are_rejected() {
    let hidden = "Remove hidden formatting characters.";
    assert_eq!(validate_fields(&f_with("title", "a\u{202E}b"), Mode::Submit), Err(("title", hidden)));
    assert_eq!(validate_fields(&f_with("summary", "a\u{2066}b"), Mode::Submit), Err(("summary", hidden)));
    assert_eq!(validate_fields(&f_with("title", "a\nb"), Mode::Submit), Err(("title", hidden)));
    assert_eq!(validate_fields(&f_with("cause", "a\u{0007}b"), Mode::Submit), Err(("cause", hidden)));
    assert_eq!(validate_fields(&f_with("cause", "a\tb"), Mode::Submit), Err(("cause", hidden)));
    assert_eq!(validate_fields(&f_with("cause", "a\n\nb"), Mode::Submit), Ok(()));
}

#[test]
fn ac_001_44_invisible_and_format_characters_are_rejected() {
    let hidden = "Remove hidden formatting characters.";
    // Zero-width, implicit bidi marks, line and paragraph separators, other format (Cf)
    // characters, tag characters and variation selectors can all hide text (ASCII smuggling).
    for c in [
        '\u{00AD}', '\u{061C}', '\u{180E}', '\u{200B}', '\u{200C}', '\u{200E}', '\u{200F}',
        '\u{2028}', '\u{2029}', '\u{2060}', '\u{2064}', '\u{FEFF}', '\u{FFF9}', '\u{E0001}',
        '\u{E0041}', '\u{E007F}', '\u{FE00}', '\u{E0100}', '\u{E01EF}',
        // The rest of Default_Ignorable_Code_Point: fillers, Mongolian selectors, reserved ranges.
        '\u{034F}', '\u{115F}', '\u{1160}', '\u{17B4}', '\u{17B5}', '\u{180B}', '\u{180F}', '\u{2065}',
        '\u{3164}', '\u{FFA0}', '\u{FFF0}', '\u{FFF8}', '\u{E0000}', '\u{E0002}', '\u{E0080}', '\u{E01F0}',
        '\u{E0FFF}',
    ] {
        let value = format!("a{c}b");
        assert_eq!(validate_fields(&f_with("resolution", &value), Mode::Submit), Err(("resolution", hidden)), "U+{:04X}", c as u32);
    }
    // U+FE0F and U+200D are kept only where an emoji needs them.
    assert_eq!(validate_fields(&f_with("title", "a\u{FE0F}b"), Mode::Submit), Err(("title", hidden)));
    assert_eq!(validate_fields(&f_with("title", "\u{FE0F}b"), Mode::Submit), Err(("title", hidden)));
    assert_eq!(validate_fields(&f_with("title", "\u{2615}\u{FE0F}\u{FE0F}"), Mode::Submit), Err(("title", hidden)));
    assert_eq!(validate_fields(&f_with("title", "a\u{200D}b"), Mode::Submit), Err(("title", hidden)));
    assert_eq!(validate_fields(&f_with("title", "\u{1F469}\u{200D}"), Mode::Submit), Err(("title", hidden)));
    assert_eq!(validate_fields(&f_with("title", "Coffee \u{2615}\u{FE0F}"), Mode::Submit), Ok(()));
    assert_eq!(validate_fields(&f_with("title", "\u{1F469}\u{200D}\u{1F4BB} on call"), Mode::Submit), Ok(()));
    assert_eq!(validate_fields(&f_with("title", "Caf\u{00E9} 😀"), Mode::Submit), Ok(()));
}

#[tokio::test]
async fn ac_001_44_values_are_bound_so_sql_in_a_field_is_just_text() {
    with_db(|h| async move {
        let r = roles(&h).await;
        let evil = "'); DROP TABLE kb_article; --";
        let (number, _) = h.create(&r.emp, evil).await;
        let (_, _, b) = h.get(Some(&r.emp), &format!("/api/kb/articles/{number}/draft")).await;
        assert_eq!(b["draft"]["title"], evil);
    })
    .await
}

// ---- AC-001-45 ----

#[tokio::test]
async fn ac_001_45_submit_moves_draft_to_pending_and_wakes_the_worker() {
    with_db(|h| async move {
        let r = roles(&h).await;
        let (_, _, d) = h.save(&r.emp, "KB0000003", fields("Edit"), Value::Null).await;
        let (s, headers, b) = h.submit(&r.emp, "KB0000003", d["lockVersion"].as_i64().unwrap(), Value::Null).await;
        assert_eq!((s, b.clone()), (StatusCode::OK, json!({ "revision": 2, "status": "pending" })));
        assert_eq!(headers[header::CACHE_CONTROL], "no-store");
        let (attempts, has_time): (i16, bool) = sqlx::query_as(
            "SELECT moderation_attempts, submitted_at IS NOT NULL AND moderation_retry_at <= now() FROM kb_revision \
             WHERE revision = 2 AND article_id = 3",
        )
        .fetch_one(&h.pool)
        .await
        .unwrap();
        assert_eq!((attempts, has_time), (0, true));
        // The wake is a Notify permit: a waiter returns at once.
        tokio::time::timeout(Duration::from_millis(200), crate::moderation::worker::WAKE.notified()).await.unwrap();
    })
    .await
}

#[tokio::test]
async fn ac_001_45_submission_sets_status_and_number_on_the_server() {
    with_db(|h| async move {
        let r = roles(&h).await;
        let (_, _, d) = h.save(&r.emp, "KB0000003", fields("Edit"), Value::Null).await;
        let path = "/api/kb/articles/KB0000003/draft/submit";
        let body = json!({ "lockVersion": d["lockVersion"], "confirmBase": null, "status": "published" });
        let (s, _, _) = h.write("POST", &r.emp, path, &body).await;
        assert_eq!(s, StatusCode::BAD_REQUEST);
        let (s, _, b) = h.submit(&r.emp, "KB0000003", d["lockVersion"].as_i64().unwrap(), Value::Null).await;
        assert_eq!((s, b["revision"].as_i64()), (StatusCode::OK, Some(2)));
    })
    .await
}

#[tokio::test]
async fn ac_001_45_required_fields_on_submit() {
    with_db(|h| async move {
        let r = roles(&h).await;
        let mut f = fields("Edit");
        f["cause"] = json!("");
        let (_, _, d) = h.save(&r.emp, "KB0000003", f, Value::Null).await;
        let (s, _, b) = h.submit(&r.emp, "KB0000003", d["lockVersion"].as_i64().unwrap(), Value::Null).await;
        assert_eq!((s, b["field"].as_str(), b["error"].as_str()), (StatusCode::BAD_REQUEST, Some("cause"), Some("Add the cause.")));
        let (s, _, b) = h.submit(&r.emp, "KB0000003", 99, Value::Null).await;
        assert_eq!((s, b["code"].as_str()), (StatusCode::CONFLICT, Some("draft_changed")));
    })
    .await
}

#[tokio::test]
async fn ac_001_45_stale_base_is_409_until_the_author_confirms() {
    with_db(|h| async move {
        let r = roles(&h).await;
        let (_, _, ada) = h.save(&r.emp, "KB0000004", fields("Ada's edit"), Value::Null).await;
        let (_, _, bo) = h.save(&r.emp2, "KB0000004", fields("Bo's edit"), Value::Null).await;
        h.submit(&r.emp2, "KB0000004", bo["lockVersion"].as_i64().unwrap(), Value::Null).await;
        h.classify().await;
        h.decide(&r.modr, h.revision_id("KB0000004", 2).await, "approve").await;
        let lock = ada["lockVersion"].as_i64().unwrap();
        let (s, _, b) = h.submit(&r.emp, "KB0000004", lock, Value::Null).await;
        assert_eq!((s, b["code"].as_str(), b["liveRevision"].as_i64(), b["error"].as_str()), (StatusCode::CONFLICT, Some("stale_base"), Some(2), Some(STALE_BASE)));
        let (s, _, _) = h.submit(&r.emp, "KB0000004", lock, json!(1)).await;
        assert_eq!(s, StatusCode::CONFLICT);
        let (s, _, b) = h.submit(&r.emp, "KB0000004", lock, json!(2)).await;
        assert_eq!((s, b["revision"].as_i64()), (StatusCode::OK, Some(3)));
    })
    .await
}

#[tokio::test]
async fn ac_001_45_review_limit() {
    with_db(|h| async move {
        let r = roles(&h).await;
        for id in 1..=10 {
            let number = format!("KB{id:07}");
            let (s, _, d) = h.save(&r.emp, &number, fields("Edit"), Value::Null).await;
            assert_eq!(s, StatusCode::OK, "{number} {d}");
            let (s, _, _) = h.submit(&r.emp, &number, d["lockVersion"].as_i64().unwrap(), Value::Null).await;
            assert_eq!(s, StatusCode::OK);
        }
        let (_, _, d) = h.save(&r.emp, "KB0000011", fields("Edit"), Value::Null).await;
        let (s, _, b) = h.submit(&r.emp, "KB0000011", d["lockVersion"].as_i64().unwrap(), Value::Null).await;
        assert_eq!((s, b["code"].as_str(), b["error"].as_str()), (StatusCode::CONFLICT, Some("review_limit"), Some(REVIEW_LIMIT_MSG)));
    })
    .await
}

#[tokio::test]
async fn ac_001_45_auto_rejected_submissions_count_toward_the_review_limit_for_a_day() {
    with_db(|h| async move {
        let r = roles(&h).await;
        let mut spicy = fields("Edit");
        spicy["cause"] = json!("Because spicy-reject.");
        // Loop on one published article: each auto-rejected revision must keep its slot, or this never stops.
        for i in 1..=10 {
            let (s, _, d) = h.save(&r.emp, "KB0000001", spicy.clone(), Value::Null).await;
            assert_eq!(s, StatusCode::OK, "save {i}: {d}");
            let (s, _, b) = h.submit(&r.emp, "KB0000001", d["lockVersion"].as_i64().unwrap(), Value::Null).await;
            assert_eq!(s, StatusCode::OK, "submit {i}: {b}");
            h.classify().await;
        }
        let rejected: i64 = sqlx::query_scalar("SELECT count(*) FROM kb_revision WHERE status = 'rejected'")
            .fetch_one(&h.pool)
            .await
            .unwrap();
        assert_eq!(rejected, 10);
        let (_, _, d) = h.save(&r.emp, "KB0000001", spicy.clone(), Value::Null).await;
        let lock = d["lockVersion"].as_i64().unwrap();
        let (s, _, b) = h.submit(&r.emp, "KB0000001", lock, Value::Null).await;
        assert_eq!((s, b["code"].as_str()), (StatusCode::CONFLICT, Some("review_limit")), "11th submit: {b}");
        // After 24 hours the automatic rejections stop counting, so nobody is locked out for good.
        sqlx::query("UPDATE kb_revision SET moderation_decided_at = now() - interval '25 hours' WHERE status = 'rejected'")
            .execute(&h.pool)
            .await
            .unwrap();
        let (s, _, b) = h.submit(&r.emp, "KB0000001", lock, Value::Null).await;
        assert_eq!(s, StatusCode::OK, "{b}");
    })
    .await
}

#[tokio::test]
async fn ac_001_45_submitted_revisions_never_change() {
    with_db(|h| async move {
        let r = roles(&h).await;
        let (_, _, d) = h.save(&r.emp, "KB0000003", fields("Submitted"), Value::Null).await;
        let lock = d["lockVersion"].as_i64().unwrap();
        h.submit(&r.emp, "KB0000003", lock, Value::Null).await;
        let (s, _, _) = h.save(&r.emp, "KB0000003", fields("Sneaky"), json!(lock)).await;
        assert_eq!(s, StatusCode::CONFLICT);
        let (s, _, _) = h.submit(&r.emp, "KB0000003", lock, Value::Null).await;
        assert_eq!(s, StatusCode::CONFLICT);
        let title: String = sqlx::query_scalar("SELECT title FROM kb_revision WHERE article_id = 3 AND revision = 2")
            .fetch_one(&h.pool)
            .await
            .unwrap();
        assert_eq!(title, "Submitted");
    })
    .await
}

// ---- AC-001-46 ----

#[tokio::test]
async fn ac_001_46_unapproved_revisions_never_change_the_live_article() {
    with_db(|h| async move {
        let r = roles(&h).await;
        let before = h.live_title("KB0000005").await;
        let (_, _, d) = h.save(&r.emp, "KB0000005", fields("Held edit"), Value::Null).await;
        h.submit(&r.emp, "KB0000005", d["lockVersion"].as_i64().unwrap(), Value::Null).await;
        h.save(&r.emp2, "KB0000005", fields("A draft"), Value::Null).await;
        h.classify().await;
        let (_, _, public) = h.get(None, "/api/kb/articles/KB0000005").await;
        assert_eq!(public["title"].as_str(), Some(before.as_str()));
        h.decide(&r.modr, h.revision_id("KB0000005", 2).await, "reject").await;
        assert_eq!(h.live_title("KB0000005").await, before);
    })
    .await
}

#[tokio::test]
async fn ac_001_46_approval_copies_fields_and_keeps_counts() {
    with_db(|h| async move {
        let r = roles(&h).await;
        let counts = "SELECT views, helpful_yes, helpful_no FROM kb_article WHERE id = 6";
        let before: (i64, i64, i64) = sqlx::query_as(counts).fetch_one(&h.pool).await.unwrap();
        let mut f = fields("Approved edit");
        f["note"] = json!("A note.");
        let (_, _, d) = h.save(&r.emp, "KB0000006", f, Value::Null).await;
        h.submit(&r.emp, "KB0000006", d["lockVersion"].as_i64().unwrap(), Value::Null).await;
        h.classify().await;
        let (s, _, _) = h.decide(&r.modr, h.revision_id("KB0000006", 2).await, "approve").await;
        assert_eq!(s, StatusCode::OK);
        let (_, _, public) = h.get(None, "/api/kb/articles/KB0000006").await;
        assert_eq!(public["title"], "Approved edit");
        assert_eq!(public["symptoms"], "Clicks twice.\n\nThen again.");
        let after: (i64, i64, i64) = sqlx::query_as(counts).fetch_one(&h.pool).await.unwrap();
        assert_eq!((before.1, before.2), (after.1, after.2));
        assert!(after.0 >= before.0);
    })
    .await
}

#[tokio::test]
async fn ac_001_46_public_reads_never_show_unpublished_articles() {
    with_db(|h| async move {
        let r = roles(&h).await;
        let (number, _) = h.create(&r.emp, "Invisible article").await;
        let (s, _, list) = h.get(None, "/api/kb/articles?q=Invisible").await;
        assert_eq!(s, StatusCode::OK);
        assert!(!list.to_string().contains("Invisible article"), "{list}");
        let (_, _, all) = h.get(None, "/api/kb/articles").await;
        assert!(!all.to_string().contains(&number), "{all}");
        let (s, _, _) = h.get(None, &format!("/api/kb/articles/{number}")).await;
        assert_eq!(s, StatusCode::NOT_FOUND);
    })
    .await
}

/// `POST /api/kb/matches` with no session (AC-001-59): the numbers of the matching articles.
async fn matched(h: &H, text: &str) -> Vec<String> {
    let (s, _, b) = h.raw("POST", None, None, "/api/kb/matches", serde_json::to_vec(&json!({ "text": text })).unwrap()).await;
    assert_eq!(s, StatusCode::OK, "{b}");
    b["articles"].as_array().unwrap().iter().map(|a| a["number"].as_str().unwrap().to_owned()).collect()
}

#[tokio::test]
async fn ac_001_60_matches_only_published_live_content() {
    with_db(|h| async move {
        let r = roles(&h).await;
        // An unpublished new article, and a pending edit to a published one, whose words match.
        let (number, draft) = h.create(&r.emp, "Quibblewidget failure").await;
        assert!(matched(&h, "quibblewidget").await.is_empty());
        let (_, _, d) = h.save(&r.emp2, "KB0000005", fields("Flumoxicated headset"), Value::Null).await;
        h.submit(&r.emp2, "KB0000005", d["lockVersion"].as_i64().unwrap(), Value::Null).await;
        h.submit(&r.emp, &number, draft["lockVersion"].as_i64().unwrap(), Value::Null).await;
        h.classify().await;
        assert!(matched(&h, "quibblewidget").await.is_empty(), "submitted but not approved");
        assert!(matched(&h, "flumoxicated").await.is_empty(), "a waiting revision never matches");
        assert_eq!(matched(&h, "lips moving no audio").await.first().map(String::as_str), Some("KB0000005"));
        // Approval makes the approved text, and only it, match.
        let (s, _, _) = h.decide(&r.modr, h.revision_id(&number, 1).await, "approve").await;
        assert_eq!(s, StatusCode::OK);
        let (s, _, _) = h.decide(&r.modr, h.revision_id("KB0000005", 2).await, "approve").await;
        assert_eq!(s, StatusCode::OK);
        assert_eq!(matched(&h, "quibblewidget").await, [number]);
        assert_eq!(matched(&h, "flumoxicated").await, ["KB0000005"]);
        assert!(!matched(&h, "lips").await.contains(&"KB0000005".to_owned()), "the old text no longer matches");
    })
    .await
}

#[tokio::test]
async fn ac_001_46_matches_keep_reading_live_content() {
    with_db(|h| async move {
        let r = roles(&h).await;
        let (_, _, d) = h.save(&r.emp, "KB0000007", fields("Snorkelwhistle meeting"), Value::Null).await;
        assert!(matched(&h, "snorkelwhistle").await.is_empty(), "a draft never matches");
        h.submit(&r.emp, "KB0000007", d["lockVersion"].as_i64().unwrap(), Value::Null).await;
        h.classify().await;
        assert!(matched(&h, "snorkelwhistle").await.is_empty(), "a waiting revision never matches");
        h.decide(&r.modr, h.revision_id("KB0000007", 2).await, "reject").await;
        assert!(matched(&h, "snorkelwhistle").await.is_empty(), "a rejected revision never matches");
        assert_eq!(matched(&h, "quick call exceeded estimated duration").await.first().map(String::as_str), Some("KB0000007"));
    })
    .await
}

// ---- AC-001-47 ----

#[tokio::test]
async fn ac_001_47_history_newest_first_with_pages() {
    with_db(|h| async move {
        let r = roles(&h).await;
        let number = h.published(&r.emp, &r.modr, "Versioned").await;
        for i in 0..20 {
            let (_, _, d) = h.save(&r.emp, &number, fields(&format!("v{}", i + 2)), Value::Null).await;
            h.submit(&r.emp, &number, d["lockVersion"].as_i64().unwrap(), json!(1)).await;
            if i == 9 {
                // The review cap: let a moderator reject the first ten.
                h.classify().await;
                for rev in 2..=11 {
                    h.decide(&r.modr, h.revision_id(&number, rev).await, "reject").await;
                }
            }
        }
        let (s, _, b) = h.get(Some(&r.emp), &format!("/api/kb/articles/{number}/revisions")).await;
        assert_eq!(s, StatusCode::OK);
        assert_eq!((b["total"].as_i64(), b["page"].as_i64(), b["items"].as_array().unwrap().len()), (Some(21), Some(1), 20));
        assert_eq!(b["items"][0]["revision"], 21);
        let (_, _, p2) = h.get(Some(&r.emp), &format!("/api/kb/articles/{number}/revisions?page=2")).await;
        assert_eq!(p2["items"][0]["revision"], 1);
        assert_eq!(p2["items"][0]["live"], true);
        let (s, _, _) = h.get(Some(&r.emp), &format!("/api/kb/articles/{number}/revisions?page=0")).await;
        assert_eq!(s, StatusCode::BAD_REQUEST);
    })
    .await
}

#[tokio::test]
async fn ac_001_47_unpublished_revisions_are_hidden_from_other_editors() {
    with_db(|h| async move {
        let r = roles(&h).await;
        let (_, _, d) = h.save(&r.emp, "KB0000007", fields("Pending"), Value::Null).await;
        h.submit(&r.emp, "KB0000007", d["lockVersion"].as_i64().unwrap(), Value::Null).await;
        h.save(&r.emp, "KB0000007", fields("Draft"), Value::Null).await;
        let (_, _, other) = h.get(Some(&r.emp2), "/api/kb/articles/KB0000007/revisions").await;
        assert_eq!(other["total"], 1);
        let (s, _, _) = h.get(Some(&r.emp2), "/api/kb/articles/KB0000007/revisions/2").await;
        assert_eq!(s, StatusCode::NOT_FOUND);
        for c in [&r.emp, &r.modr, &r.admin] {
            let (_, _, b) = h.get(Some(c), "/api/kb/articles/KB0000007/revisions").await;
            assert_eq!(b["total"], 2, "drafts never count");
            let (s, _, b) = h.get(Some(c), "/api/kb/articles/KB0000007/revisions/2").await;
            assert_eq!((s, b["status"].as_str()), (StatusCode::OK, Some("pending")));
        }
    })
    .await
}

#[tokio::test]
async fn ac_001_47_history_records_author_and_reviewer() {
    with_db(|h| async move {
        let r = roles(&h).await;
        let number = h.published(&r.emp, &r.modr, "Reviewed").await;
        let (_, _, b) = h.get(Some(&r.admin), &format!("/api/kb/articles/{number}/revisions/1")).await;
        assert_eq!((b["authorName"].as_str(), b["reviewedBy"].as_str(), b["live"].as_bool()), (Some("Ada Employee"), Some("Eve Moderator"), Some(true)));
        assert_eq!(b["number"].as_str(), Some(number.as_str()));
        assert_eq!(b["category"], json!({ "slug": "peripherals", "name": "Peripherals" }));
        assert!(b["baseRevision"].is_null());
        let (_, _, seed) = h.get(Some(&r.modr), "/api/kb/articles/KB0000001/revisions/1").await;
        assert_eq!((seed["authorName"].as_str(), seed["reviewedBy"].clone()), (Some("Help desk"), Value::Null));
    })
    .await
}

#[tokio::test]
async fn ac_001_47_an_agent_reads_revision_history_without_other_names() {
    with_db(|h| async move {
        let r = roles(&h).await;
        let number = h.published(&r.emp, &r.modr, "Nameless").await;
        let (s, _, list) = h.get(Some(&r.emp2), &format!("/api/kb/articles/{number}/revisions")).await;
        assert_eq!(s, StatusCode::OK);
        let item = &list["items"][0];
        assert_eq!((item["authorName"].clone(), item["reviewedBy"].clone()), (Value::Null, Value::Null));
        assert_eq!((item["status"].as_str(), item["live"].as_bool()), (Some("published"), Some(true)));
        assert!(item["submittedAt"].is_string() && item["reviewedAt"].is_string());
        let (_, _, one) = h.get(Some(&r.emp2), &format!("/api/kb/articles/{number}/revisions/1")).await;
        assert_eq!((one["authorName"].clone(), one["reviewedBy"].clone()), (Value::Null, Value::Null));
        assert_eq!(one["title"], "Nameless");
    })
    .await
}

#[tokio::test]
async fn ac_001_47_a_moderator_sees_author_and_reviewer_names() {
    with_db(|h| async move {
        let r = roles(&h).await;
        let number = h.published(&r.emp, &r.modr, "Named").await;
        for c in [&r.modr2, &r.admin] {
            let (_, _, list) = h.get(Some(c), &format!("/api/kb/articles/{number}/revisions")).await;
            assert_eq!((list["items"][0]["authorName"].as_str(), list["items"][0]["reviewedBy"].as_str()), (Some("Ada Employee"), Some("Eve Moderator")));
        }
    })
    .await
}

#[tokio::test]
async fn ac_001_47_an_author_sees_their_own_name() {
    with_db(|h| async move {
        let r = roles(&h).await;
        let number = h.published(&r.emp, &r.modr, "Mine").await;
        let (_, _, one) = h.get(Some(&r.emp), &format!("/api/kb/articles/{number}/revisions/1")).await;
        assert_eq!((one["authorName"].as_str(), one["reviewedBy"].clone()), (Some("Ada Employee"), Value::Null));
    })
    .await
}

#[tokio::test]
async fn ac_001_47_malformed_rev_is_404() {
    with_db(|h| async move {
        let r = roles(&h).await;
        for rev in ["0", "-1", "1x", "1234567890", "99", "1%27"] {
            let (s, _, _) = h.get(Some(&r.emp), &format!("/api/kb/articles/KB0000001/revisions/{rev}")).await;
            assert_eq!(s, StatusCode::NOT_FOUND, "{rev}");
        }
        assert_eq!(parse_rev("000000001"), Some(1));
    })
    .await
}

#[tokio::test]
async fn ac_001_47_responses_never_include_subjects() {
    with_db(|h| async move {
        let r = roles(&h).await;
        let number = h.published(&r.emp, &r.modr, "No subjects").await;
        for path in [
            format!("/api/kb/articles/{number}/revisions"),
            format!("/api/kb/articles/{number}/revisions/1"),
            format!("/api/kb/articles/{number}/draft"),
        ] {
            let (_, _, b) = h.get(Some(&r.modr), &path).await;
            let text = b.to_string();
            assert!(!text.contains("\"emp\"") && !text.contains("\"mod\"") && !text.contains("Subject"), "{text}");
        }
    })
    .await
}

// ---- AC-001-48 ----

#[tokio::test]
async fn ac_001_48_every_editor_response_is_private() {
    with_db(|h| async move {
        let r = roles(&h).await;
        let responses = [
            h.get(Some(&r.emp), "/api/kb/articles/KB0000001/draft").await,
            h.get(None, "/api/kb/articles/KB0000001/draft").await,
            h.get(Some(&r.emp), "/api/kb/articles/KB0000001/revisions").await,
            h.get(Some(&r.emp), "/api/kb/articles/KB0000001/revisions/1").await,
            h.get(Some(&r.emp), "/api/kb/articles/KB9999999/revisions/1").await,
            h.save(&r.emp, "KB0000001", fields("x"), Value::Null).await,
            h.write("POST", &r.emp, "/api/kb/articles", &fields("y")).await,
        ];
        for (s, headers, _) in responses {
            assert_eq!(headers[header::CACHE_CONTROL], "no-store", "{s}");
            assert_eq!(headers[header::VARY], "Cookie", "{s}");
        }
    })
    .await
}

#[tokio::test]
async fn ac_001_48_cross_origin_or_missing_origin_writes_are_403() {
    with_db(|h| async move {
        let r = roles(&h).await;
        let body = serde_json::to_vec(&fields("x")).unwrap();
        for origin in [None, Some("https://evil.test")] {
            let (s, _, _) = h.raw("POST", origin, Some(&r.emp), "/api/kb/articles", body.clone()).await;
            assert_eq!(s, StatusCode::FORBIDDEN);
            let (s, _, _) = h.raw("PUT", origin, Some(&r.emp), "/api/kb/articles/KB0000001/draft", body.clone()).await;
            assert_eq!(s, StatusCode::FORBIDDEN);
            let (s, _, _) = h.raw("POST", origin, Some(&r.emp), "/api/kb/articles/KB0000001/draft/submit", b"{}".to_vec()).await;
            assert_eq!(s, StatusCode::FORBIDDEN);
        }
    })
    .await
}

#[tokio::test]
async fn ac_001_48_bodies_over_128_kib_get_413() {
    with_db(|h| async move {
        let r = roles(&h).await;
        let mut f = fields("x");
        f["cause"] = json!("y".repeat(EDIT_MAX_BYTES));
        let (s, _, _) = h.write("POST", &r.emp, "/api/kb/articles", &f).await;
        assert_eq!(s, StatusCode::PAYLOAD_TOO_LARGE);
    })
    .await
}

#[tokio::test]
async fn ac_001_48_unknown_fields_are_400() {
    with_db(|h| async move {
        let r = roles(&h).await;
        let mut extra = fields("x");
        extra["status"] = json!("published");
        let mut missing = fields("x");
        missing.as_object_mut().unwrap().remove("note");
        let mut wrong_type = fields("x");
        wrong_type["title"] = json!(5);
        for body in [extra, missing, wrong_type, json!([1]), json!("x")] {
            let (s, _, _) = h.write("POST", &r.emp, "/api/kb/articles", &body).await;
            assert_eq!(s, StatusCode::BAD_REQUEST, "{body}");
        }
        let (s, _, _) = h.save(&r.emp, "KB0000001", fields("x"), json!("1")).await;
        assert_eq!(s, StatusCode::BAD_REQUEST);
    })
    .await
}

// ---- AC-009-21 ----

#[test]
fn ac_009_21_kb_revision_text() {
    use crate::moderation::kb_revision_text;
    assert_eq!(
        kb_revision_text("T", "S", "A", "Sy", "C", "R", None),
        "Title: T\n\nSummary: S\n\nApplies to: A\n\nSymptoms: Sy\n\nCause: C\n\nResolution: R"
    );
    assert!(kb_revision_text("T", "S", "A", "Sy", "C", "R", Some("N")).ends_with("Resolution: R\n\nNote: N"));
    assert_eq!(Kind::parse("kb_revision"), Some(Kind::KbRevision));
}

#[tokio::test]
async fn ac_009_21_clean_kb_revisions_are_held_for_a_moderator() {
    with_db(|h| async move {
        let r = roles(&h).await;
        let (number, d) = h.create(&r.emp, "Clean article").await;
        h.submit(&r.emp, &number, d["lockVersion"].as_i64().unwrap(), Value::Null).await;
        h.classify().await;
        let id = h.revision_id(&number, 1).await;
        assert_eq!(h.status_of(id).await, "held");
        let (outcome, reasons): (String, Value) =
            sqlx::query_as("SELECT outcome, reasons FROM moderation_verdict WHERE kb_revision_id = $1").bind(id).fetch_one(&h.pool).await.unwrap();
        assert_eq!(outcome, "publish");
        assert!(reasons.as_array().unwrap().contains(&json!("kb_review")));
        let published: bool = sqlx::query_scalar("SELECT published FROM kb_article WHERE id = $1")
            .bind(parse_number(&number).unwrap() as i32)
            .fetch_one(&h.pool)
            .await
            .unwrap();
        assert!(!published);
    })
    .await
}

#[tokio::test]
async fn ac_009_21_kb_rejects_and_holds_follow_decide() {
    with_db(|h| async move {
        let r = roles(&h).await;
        for (marker, status) in [("spicy-reject", "rejected"), ("spicy-hold", "held")] {
            let (number, _) = h.create(&r.emp, marker).await;
            let mut f = fields(marker);
            f["cause"] = json!(format!("Because {marker}."));
            let (_, _, d) = h.save(&r.emp, &number, f, json!(1)).await;
            h.submit(&r.emp, &number, d["lockVersion"].as_i64().unwrap(), Value::Null).await;
            h.classify().await;
            assert_eq!(h.status_of(h.revision_id(&number, 1).await).await, status, "{marker}");
        }
    })
    .await
}

#[tokio::test]
async fn ac_009_21_no_backend_holds_kb_revisions() {
    with_db(|h| async move {
        let r = roles(&h).await;
        let (number, d) = h.create(&r.emp, "No classifier").await;
        h.submit(&r.emp, &number, d["lockVersion"].as_i64().unwrap(), Value::Null).await;
        while run_once(&h.pool, None, T).await > 0 {}
        assert_eq!(h.status_of(h.revision_id(&number, 1).await).await, "held");
        let (_, _, q) = h.get(Some(&r.modr), "/api/moderation/queue").await;
        let codes: Vec<&str> = q["items"][0]["reasons"].as_array().unwrap().iter().map(|r| r["code"].as_str().unwrap()).collect();
        assert_eq!(codes, ["classifier_unavailable", "kb_review"]);
    })
    .await
}

#[derive(Clone, Default)]
struct Captured(Arc<std::sync::Mutex<Vec<u8>>>);

impl std::io::Write for Captured {
    fn write(&mut self, buf: &[u8]) -> std::io::Result<usize> {
        self.0.lock().unwrap().extend_from_slice(buf);
        Ok(buf.len())
    }
    fn flush(&mut self) -> std::io::Result<()> {
        Ok(())
    }
}

/// Captures what the classifier saw, to prove logs and inputs carry the expected kind.
struct Spy(std::sync::Mutex<Vec<ClassifyInput>>);
impl Classifier for Spy {
    fn classify<'a>(&'a self, input: &'a ClassifyInput) -> BoxFuture<'a, Result<crate::moderation::Verdict, ClassifyError>> {
        self.0.lock().unwrap().push(input.clone());
        Box::pin(async { Err(ClassifyError::Timeout) })
    }
}

#[tokio::test]
async fn ac_009_21_worker_logs_never_include_kb_content() {
    with_db(|h| async move {
        let r = roles(&h).await;
        let (number, d) = h.create(&r.emp, "Secret-title-xyz").await;
        h.submit(&r.emp, &number, d["lockVersion"].as_i64().unwrap(), Value::Null).await;
        let spy = Spy(Default::default());
        let captured = Captured::default();
        let writer = captured.clone();
        let subscriber = tracing_subscriber::fmt().json().with_writer(move || writer.clone()).finish();
        let guard = tracing::subscriber::set_default(subscriber);
        tracing::callsite::rebuild_interest_cache();
        run_once(&h.pool, Some(&spy), T).await;
        drop(guard);
        let logs = String::from_utf8(captured.0.lock().unwrap().clone()).unwrap();
        let seen = spy.0.lock().unwrap().clone();
        assert_eq!(seen.len(), 1);
        assert_eq!(seen[0].kind, Kind::KbRevision);
        assert!(seen[0].text.starts_with("Title: Secret-title-xyz"));
        assert!(logs.contains("kb_revision"), "{logs}");
        assert!(!logs.contains("Secret-title-xyz"), "{logs}");
    })
    .await
}

// ---- AC-009-22 ----

#[tokio::test]
async fn ac_009_22_queue_includes_kb_revisions_with_changed_and_stale() {
    with_db(|h| async move {
        let r = roles(&h).await;
        let (new_number, d) = h.create(&r.emp, "Brand new").await;
        h.submit(&r.emp, &new_number, d["lockVersion"].as_i64().unwrap(), Value::Null).await;
        let mut f = fields("Human will not boot before coffee");
        f["resolution"] = json!("Tea.");
        let live: (String, String, String, String, String) =
            sqlx::query_as("SELECT category, summary, applies_to, symptoms, cause FROM kb_article WHERE id = 1").fetch_one(&h.pool).await.unwrap();
        f["category"] = json!(live.0);
        f["summary"] = json!(live.1);
        f["appliesTo"] = json!(live.2);
        f["symptoms"] = json!(live.3);
        f["cause"] = json!(live.4);
        f["note"] = Value::Null;
        let (_, _, d) = h.save(&r.emp, "KB0000001", f, Value::Null).await;
        h.submit(&r.emp, "KB0000001", d["lockVersion"].as_i64().unwrap(), Value::Null).await;
        h.classify().await;
        let (s, _, q) = h.get(Some(&r.modr), "/api/moderation/queue").await;
        assert_eq!(s, StatusCode::OK, "{q}");
        assert_eq!(q["total"], 2);
        let new_item = &q["items"][0];
        assert_eq!(new_item["kind"], "kb_revision");
        assert!(new_item["ticketNumber"].is_null());
        assert_eq!(new_item["articleNumber"].as_str(), Some(new_number.as_str()));
        assert_eq!(new_item["revision"], 1);
        assert_eq!(new_item["content"]["isNewArticle"], true);
        assert_eq!(new_item["content"]["changed"].as_array().unwrap().len(), 8);
        assert_eq!(new_item["content"]["stale"], false);
        let edit = &q["items"][1];
        assert_eq!(edit["content"]["changed"], json!(["resolution", "note"]));
        assert_eq!(edit["content"]["category"]["slug"], "power-and-caffeine");
        assert_eq!(edit["id"], json!(h.revision_id("KB0000001", 2).await.to_string()));
    })
    .await
}

#[tokio::test]
async fn ac_009_22_is_own_is_computed_for_the_caller() {
    with_db(|h| async move {
        let r = roles(&h).await;
        let (number, d) = h.create(&r.modr, "Mod's own").await;
        h.submit(&r.modr, &number, d["lockVersion"].as_i64().unwrap(), Value::Null).await;
        h.classify().await;
        let (_, _, mine) = h.get(Some(&r.modr), "/api/moderation/queue").await;
        assert_eq!(mine["items"][0]["isOwn"], true);
        let (_, _, theirs) = h.get(Some(&r.modr2), "/api/moderation/queue").await;
        assert_eq!(theirs["items"][0]["isOwn"], false);
    })
    .await
}

// ---- AC-009-23 ----

#[tokio::test]
async fn ac_009_23_approval_publishes_the_revision_in_one_transaction() {
    with_db(|h| async move {
        let r = roles(&h).await;
        let number = h.published(&r.emp, &r.modr, "Approved new article").await;
        let id = h.revision_id(&number, 1).await;
        assert_eq!(h.status_of(id).await, "published");
        let (live, published): (Option<i64>, bool) = sqlx::query_as("SELECT live_revision_id, published FROM kb_article WHERE id = $1")
            .bind(parse_number(&number).unwrap() as i32)
            .fetch_one(&h.pool)
            .await
            .unwrap();
        assert_eq!((live, published), (Some(id), true));
        let decisions: i64 = sqlx::query_scalar("SELECT count(*) FROM moderation_decision WHERE kb_revision_id = $1 AND item_kind = 'kb_revision'")
            .bind(id)
            .fetch_one(&h.pool)
            .await
            .unwrap();
        assert_eq!(decisions, 1);
        let (_, _, public) = h.get(None, &format!("/api/kb/articles/{number}")).await;
        assert_eq!(public["title"], "Approved new article");
    })
    .await
}

#[tokio::test]
async fn ac_009_23_stale_revisions_cant_be_approved() {
    with_db(|h| async move {
        let r = roles(&h).await;
        let (_, _, a) = h.save(&r.emp, "KB0000008", fields("A"), Value::Null).await;
        let (_, _, b) = h.save(&r.emp2, "KB0000008", fields("B"), Value::Null).await;
        h.submit(&r.emp, "KB0000008", a["lockVersion"].as_i64().unwrap(), Value::Null).await;
        h.submit(&r.emp2, "KB0000008", b["lockVersion"].as_i64().unwrap(), Value::Null).await;
        h.classify().await;
        h.decide(&r.modr, h.revision_id("KB0000008", 2).await, "approve").await;
        let stale = h.revision_id("KB0000008", 3).await;
        let (_, _, q) = h.get(Some(&r.modr), "/api/moderation/queue").await;
        assert_eq!(q["items"][0]["content"]["stale"], true);
        let (s, _, body) = h.decide(&r.modr, stale, "approve").await;
        assert_eq!((s, body["error"].as_str()), (StatusCode::CONFLICT, Some(crate::moderation::STALE_KB)));
        assert_eq!(h.status_of(stale).await, "held");
        assert_eq!(h.live_title("KB0000008").await, "A");
    })
    .await
}

#[tokio::test]
async fn ac_009_23_stale_revisions_can_be_rejected() {
    with_db(|h| async move {
        let r = roles(&h).await;
        let (_, _, a) = h.save(&r.emp, "KB0000009", fields("A"), Value::Null).await;
        let (_, _, b) = h.save(&r.emp2, "KB0000009", fields("B"), Value::Null).await;
        h.submit(&r.emp, "KB0000009", a["lockVersion"].as_i64().unwrap(), Value::Null).await;
        h.submit(&r.emp2, "KB0000009", b["lockVersion"].as_i64().unwrap(), Value::Null).await;
        h.classify().await;
        h.decide(&r.modr, h.revision_id("KB0000009", 2).await, "approve").await;
        let stale = h.revision_id("KB0000009", 3).await;
        let (s, _, _) = h.decide(&r.modr, stale, "reject").await;
        assert_eq!(s, StatusCode::OK);
        assert_eq!(h.status_of(stale).await, "rejected");
    })
    .await
}

#[tokio::test]
async fn ac_009_23_moderators_cant_review_their_own_kb_revision() {
    with_db(|h| async move {
        let r = roles(&h).await;
        let (number, d) = h.create(&r.modr, "Own").await;
        h.submit(&r.modr, &number, d["lockVersion"].as_i64().unwrap(), Value::Null).await;
        h.classify().await;
        let id = h.revision_id(&number, 1).await;
        for decision in ["approve", "reject"] {
            let (s, _, _) = h.decide(&r.modr, id, decision).await;
            assert_eq!(s, StatusCode::FORBIDDEN);
        }
        let (s, _, _) = h.decide(&r.modr2, id, "approve").await;
        assert_eq!(s, StatusCode::OK);
    })
    .await
}

#[tokio::test]
async fn ac_009_23_concurrent_approvals_give_one_200_and_one_409() {
    with_db(|h| async move {
        let r = roles(&h).await;
        let (number, d) = h.create(&r.emp, "Race").await;
        h.submit(&r.emp, &number, d["lockVersion"].as_i64().unwrap(), Value::Null).await;
        h.classify().await;
        let id = h.revision_id(&number, 1).await;
        let (a, b) = tokio::join!(h.decide(&r.modr, id, "approve"), h.decide(&r.modr2, id, "approve"));
        let mut statuses = [a.0, b.0];
        statuses.sort();
        assert_eq!(statuses, [StatusCode::OK, StatusCode::CONFLICT]);
    })
    .await
}

// ---- AC-009-8, AC-009-12, AC-009-13 (modified) ----

#[tokio::test]
async fn ac_009_8_kb_revision_verdicts_reference_the_revision() {
    with_db(|h| async move {
        let r = roles(&h).await;
        let (number, d) = h.create(&r.emp, "Verdict ref").await;
        h.submit(&r.emp, &number, d["lockVersion"].as_i64().unwrap(), Value::Null).await;
        h.classify().await;
        let id = h.revision_id(&number, 1).await;
        let (kind, sha): (String, String) = sqlx::query_as("SELECT item_kind, content_sha256 FROM moderation_verdict WHERE kb_revision_id = $1")
            .bind(id)
            .fetch_one(&h.pool)
            .await
            .unwrap();
        assert_eq!(kind, "kb_revision");
        let f = fields("Verdict ref");
        let text = crate::moderation::kb_revision_text(
            "Verdict ref",
            f["summary"].as_str().unwrap(),
            f["appliesTo"].as_str().unwrap(),
            "Clicks twice.\n\nThen again.",
            "Impatience.",
            "Wait.",
            None,
        );
        assert_eq!(sha, crate::moderation::sha256_hex(&text));
        // A row with two references is refused.
        let bad = sqlx::query(
            "INSERT INTO moderation_verdict (item_kind, kb_revision_id, reply_id, content_sha256, backend, model, rubric_version, \
                                             scores, thresholds_version, outcome, reasons, latency_ms) \
             VALUES ('kb_revision', $1, 1, $2, 'fake', 'm', 'r', '{}', 't', 'hold', '[]', 0)",
        )
        .bind(id)
        .bind(&sha)
        .execute(&h.pool)
        .await;
        assert!(bad.is_err());
    })
    .await
}

#[tokio::test]
async fn ac_009_12_kb_revision_ids_must_be_positive_digits() {
    with_db(|h| async move {
        let r = roles(&h).await;
        for id in ["0", "-1", "abc", "99999999999999999999", "42"] {
            let (s, _, _) = h.write("POST", &r.modr, &format!("/api/moderation/items/kb_revision/{id}/decision"), &json!({ "decision": "approve" })).await;
            assert_eq!(s, StatusCode::NOT_FOUND, "{id}");
        }
    })
    .await
}

#[tokio::test]
async fn ac_009_27_kb_approval_is_unchanged() {
    with_db(|h| async move {
        let r = roles(&h).await;
        let (number, draft) = h.create(&r.emp, "Unchanged approval").await;
        let (s, _, b) = h.submit(&r.emp, &number, draft["lockVersion"].as_i64().unwrap(), Value::Null).await;
        assert_eq!(s, StatusCode::OK, "{b}");
        h.classify().await;
        let id = h.revision_id(&number, 1).await;
        let (s, _, b) = h.decide(&r.modr, id, "approve").await;
        assert_eq!(s, StatusCode::OK, "{b}");
        assert_eq!((b["moderation"].as_str(), b["isPublic"].as_bool()), (Some("published"), Some(false)));
        assert_eq!(h.status_of(id).await, "published");
    })
    .await
}

#[tokio::test]
async fn ac_009_28_kb_revisions_reject_the_new_decisions() {
    with_db(|h| async move {
        let r = roles(&h).await;
        let number = h.published(&r.emp, &r.modr, "Published article").await;
        let id = h.revision_id(&number, 1).await;
        for decision in ["make_public", "take_down"] {
            let (s, _, b) = h.decide(&r.modr, id, decision).await;
            assert_eq!(s, StatusCode::BAD_REQUEST, "{decision}");
            assert_eq!(b["field"], "decision");
        }
        assert_eq!(h.status_of(id).await, "published");
    })
    .await
}

// ---- `is_author` in the editor's queries (issue #91, AC-003-46) ----

/// An editor session carrying a `system:` subject (written straight in; the callback refuses one, AC-003-47) never
/// owns that subject's revisions: it can't see an unpublished article through them, read or change their draft,
/// submit it, or see their unpublished revisions. Each assertion failed before the sweep.
#[tokio::test]
async fn ac_003_46_a_system_subject_is_never_the_author_of_kb_revisions() {
    with_db(|h| async move {
        let r = roles(&h).await;
        let sys = h.session("system:gen:kb", "Gen Editor", &["employee"]).await;
        // An unpublished new article, and a published one with a pending revision and a draft.
        let (new, _) = h.create(&r.emp, "Secret new article").await;
        let (_, _, d) = h.save(&r.emp, "KB0000007", fields("Pending"), Value::Null).await;
        h.submit(&r.emp, "KB0000007", d["lockVersion"].as_i64().unwrap(), Value::Null).await;
        h.save(&r.emp, "KB0000007", fields("Draft"), Value::Null).await;
        h.exec_sql("UPDATE kb_revision SET author_subject = 'system:gen:kb' WHERE author_subject = 'emp'").await;
        h.exec_sql("UPDATE kb_article SET created_by_subject = 'system:gen:kb' WHERE created_by_subject = 'emp'").await;

        // `visible_article`: the unpublished article is 404, like any other editor's.
        let (s, _, b) = h.get(Some(&sys), &format!("/api/kb/articles/{new}/draft")).await;
        assert_eq!(s, StatusCode::NOT_FOUND, "{b}");
        // `load_draft` and the waiting list: none of it is returned.
        let (s, _, b) = h.get(Some(&sys), "/api/kb/articles/KB0000007/draft").await;
        assert_eq!(s, StatusCode::OK, "{b}");
        assert!(b["draft"].is_null(), "{b}");
        assert_eq!(b["waiting"], json!([]));
        // The submit's draft lookup: there's no draft to submit.
        let lock: i32 = sqlx::query_scalar("SELECT lock_version FROM kb_revision WHERE status = 'draft' AND article_id = 7")
            .fetch_one(&h.pool)
            .await
            .unwrap();
        let (s, _, b) = h.submit(&sys, "KB0000007", lock.into(), Value::Null).await;
        assert_eq!(s, StatusCode::CONFLICT, "{b}");
        // The save's `UPDATE`: the draft is not changed.
        let (s, _, b) = h.save(&sys, "KB0000007", fields("Overwritten"), json!(lock)).await;
        assert_eq!(s, StatusCode::CONFLICT, "{b}");
        let title: String = sqlx::query_scalar("SELECT title FROM kb_revision WHERE status = 'draft' AND article_id = 7")
            .fetch_one(&h.pool)
            .await
            .unwrap();
        assert_eq!(title, "Draft");
        // The history filter: only the published revision.
        let (_, _, b) = h.get(Some(&sys), "/api/kb/articles/KB0000007/revisions").await;
        assert_eq!(b["total"], 1, "{b}");
        let (s, _, _) = h.get(Some(&sys), "/api/kb/articles/KB0000007/revisions/2").await;
        assert_eq!(s, StatusCode::NOT_FOUND);
    })
    .await
}

impl H {
    async fn exec_sql(&self, sql: &str) {
        sqlx::query(sql).execute(&self.pool).await.unwrap();
    }
}
