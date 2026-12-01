//! SPEC-005 tests. Pure rules first, then the handler over an in-memory repository, then Postgres.

use super::*;
use axum::{body::Body, http::Request};
use http_body_util::BodyExt;
use tower::ServiceExt;

const MIN: i64 = 60_000;
/// 2026-12-01T12:00:00Z
const NOW: i64 = 1_796_126_400_000;

#[allow(dead_code)]
/// Runs from a sequence of results, one check a minute starting at `start`.
fn runs_of(start: i64, results: &[bool]) -> Vec<Run> {
    let mut runs: Vec<Run> = Vec::new();
    for (i, &ok) in results.iter().enumerate() {
        let at = start + i as i64 * MIN;
        match runs.last_mut() {
            Some(r) if r.ok == ok => {
                r.len += 1;
                if r.len == 3 {
                    r.third_ms = Some(at);
                }
            }
            _ => runs.push(Run { ok, started_ms: at, third_ms: None, len: 1 }),
        }
    }
    runs
}

fn data(entries: Vec<(&str, ServiceData)>) -> StatusData {
    StatusData { services: entries.into_iter().map(|(k, d)| (k.to_owned(), d)).collect(), seeded: vec![] }
}

async fn get(repo: InMemoryStatusRepository) -> (StatusCode, HeaderValue, serde_json::Value) {
    let res = router(Arc::new(repo)).oneshot(Request::get("/api/status").body(Body::empty()).unwrap()).await.unwrap();
    let status = res.status();
    let cache = res.headers()[header::CACHE_CONTROL].clone();
    assert_eq!(res.headers()[header::CONTENT_TYPE], "application/json");
    let body = res.into_body().collect().await.unwrap().to_bytes();
    (status, cache, serde_json::from_slice(&body).unwrap())
}

#[test]
fn ac_005_2_config_lists_the_first_four_services_in_order() {
    let s = services();
    let got: Vec<(&str, &str, &str, &[u16])> =
        s.iter().map(|s| (s.key.as_str(), s.name.as_str(), s.url.as_str(), s.success.as_slice())).collect();
    assert_eq!(
        got,
        vec![
            ("api-health", "Core Consciousness", "/api/health", &[200u16][..]),
            ("kb-list", "Knowledge Retrieval", "/api/kb/articles", &[200][..]),
            ("kb-article", "Article Recall", "/api/kb/articles/KB0000001", &[200, 404][..]),
            ("web", "Visual Cortex", "/", &[200][..]),
        ]
    );
    assert_eq!(s[0].incident_title, "Core Consciousness is unresponsive");
    for svc in s {
        assert!(!svc.incident_title.trim().is_empty(), "{}", svc.key);
        assert!(svc.key.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-'), "{}", svc.key);
        assert!(svc.url.starts_with('/'), "{}", svc.key);
    }
    let mut keys: Vec<_> = s.iter().map(|s| &s.key).collect();
    keys.dedup();
    assert_eq!(keys.len(), s.len(), "keys are unique");
}

#[test]
fn ac_005_4_state_rules() {
    use ServiceState::*;
    assert_eq!(state_of(&[]), Operational);
    assert_eq!(state_of(&[true, true, true]), Operational);
    assert_eq!(state_of(&[false, false, false]), Outage);
    assert_eq!(state_of(&[true, false, false]), Degraded);
    assert_eq!(state_of(&[false, true, true]), Degraded);
    assert_eq!(state_of(&[true, true, false]), Degraded);
    // Fewer than 3 checks: any failure is degraded, never an outage.
    assert_eq!(state_of(&[false]), Degraded);
    assert_eq!(state_of(&[false, false]), Degraded);
    assert_eq!(state_of(&[true]), Operational);
    // Only the newest 3 count.
    assert_eq!(state_of(&[true, true, true, false]), Operational);
}

#[test]
fn ac_005_4_services_in_config_order_with_90_days_and_worst_overall() {
    let today = NOW / DAY_MS;
    let d = data(vec![
        ("kb-list", ServiceData { recent: vec![(NOW - MIN, false), (NOW - 2 * MIN, true)], ..Default::default() }),
        (
            "api-health",
            ServiceData {
                recent: vec![(NOW - MIN, true), (NOW - 2 * MIN, true), (NOW - 3 * MIN, true)],
                days: vec![(today, 999, 1000), (today - 1, 1440, 1440), (today - 89, 0, 2), (today - 90, 0, 9)],
                runs: vec![],
            },
        ),
        ("not-configured", ServiceData { recent: vec![(NOW, false); 3], ..Default::default() }),
    ]);
    let dto = build(services(), &d, NOW);
    let keys: Vec<_> = dto.services.iter().map(|s| s.key.as_str()).collect();
    assert_eq!(keys, ["api-health", "kb-list", "kb-article", "web"]);
    assert_eq!(dto.overall, ServiceState::Degraded, "the worst state, ignoring unconfigured keys");

    let api = &dto.services[0];
    assert_eq!(api.name, "Core Consciousness");
    assert_eq!(api.state, ServiceState::Operational);
    assert_eq!(api.last_checked_at.as_deref(), Some("2026-12-01T11:59:00Z"));
    assert_eq!(api.uptime.len(), 90);
    assert_eq!(api.uptime[89], UptimeDay { date: "2026-12-01".into(), percent: Some(99.9) });
    assert_eq!(api.uptime[88].percent, Some(100.0));
    assert_eq!(api.uptime[0], UptimeDay { date: "2026-09-03".into(), percent: Some(0.0) });
    assert_eq!(api.uptime[1].percent, None, "a day without checks is null");
    // 2439 of 2442 checks in the window; the day 90 days back is outside it.
    assert_eq!(api.uptime_percent, Some(99.87));
    assert_eq!(dto.services[1].state, ServiceState::Degraded);
    assert_eq!(dto.services[2].last_checked_at, None);
}

#[test]
fn ac_005_4_percentages_round_down() {
    assert_eq!(percent(99_999, 100_000), Some(99.99));
    assert_eq!(percent(0, 0), None);
    assert_eq!(percent(3, 3), Some(100.0));
}

#[test]
fn ac_005_4_overall_outage_when_any_service_is_down() {
    let down = ServiceData { recent: vec![(NOW, false), (NOW - MIN, false), (NOW - 2 * MIN, false)], ..Default::default() };
    let dto = build(services(), &data(vec![("web", down)]), NOW);
    assert_eq!(dto.overall, ServiceState::Outage);
    assert_eq!(dto.services[3].state, ServiceState::Outage);
}

#[tokio::test]
async fn ac_005_4_get_status_returns_200_json_no_store() {
    let (status, cache, body) = get(InMemoryStatusRepository::default()).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(cache, "no-store");
    assert_eq!(body["overall"], "operational");
    let first = &body["services"][0];
    assert_eq!(first["key"], "api-health");
    assert_eq!(first["name"], "Core Consciousness");
    assert_eq!(first["state"], "operational");
    assert!(first["lastCheckedAt"].is_null());
    assert_eq!(first["uptime"].as_array().unwrap().len(), 90);
    assert!(first["uptime"][0]["date"].is_string());
    assert!(body["activeIncidents"].as_array().unwrap().is_empty());
    assert!(body["pastIncidents"].as_array().unwrap().is_empty());
}

#[test]
fn ac_005_5_three_failures_open_an_outage_at_the_first_failure() {
    let start = NOW - 60 * MIN;
    assert!(outage_windows(&runs_of(start, &[true, false, false, true])).is_empty(), "2 failures aren't an outage");
    let w = outage_windows(&runs_of(start, &[true, true, false, false, false, false]));
    assert_eq!(w, vec![Window { started_ms: start + 2 * MIN, resolved_ms: None }]);
}

#[test]
fn ac_005_5_three_consecutive_successes_resolve_it() {
    let start = NOW - 60 * MIN;
    // A success or two isn't enough, and a relapse continues the same incident.
    let w = outage_windows(&runs_of(start, &[false, false, false, true, true, false, false, true, true]));
    assert_eq!(w, vec![Window { started_ms: start, resolved_ms: None }]);
    let w = outage_windows(&runs_of(start, &[false, false, false, true, false, true, true, true, true]));
    assert_eq!(w, vec![Window { started_ms: start, resolved_ms: Some(start + 7 * MIN) }]);
    // Two separate outages.
    let w = outage_windows(&runs_of(start, &[false, false, false, true, true, true, false, false, false]));
    assert_eq!(
        w,
        vec![
            Window { started_ms: start, resolved_ms: Some(start + 5 * MIN) },
            Window { started_ms: start + 6 * MIN, resolved_ms: None },
        ]
    );
}

#[test]
fn ac_005_5_active_and_past_incidents_use_config_titles_and_seed_history() {
    let start = NOW - 60 * MIN;
    let results = [false, false, false, true, true, true, true, false, false, false];
    let down = ServiceData {
        recent: vec![(start + 9 * MIN, false), (start + 8 * MIN, false), (start + 7 * MIN, false)],
        days: vec![],
        runs: runs_of(start, &results),
    };
    let mut d = data(vec![("api-health", down)]);
    d.seeded = vec![SeededIncident {
        service_key: "kb-list".into(),
        title: "Elevated latency in Knowledge Retrieval".into(),
        started_ms: NOW - 6 * DAY_MS,
        resolved_ms: NOW - 6 * DAY_MS + 47 * MIN,
    }];
    let dto = build(services(), &d, NOW);
    assert_eq!(dto.services[0].state, ServiceState::Outage);
    assert_eq!(dto.active_incidents.len(), 1);
    let active = &dto.active_incidents[0];
    assert_eq!(active.service_key, "api-health");
    assert_eq!(active.service_name, "Core Consciousness");
    assert_eq!(active.title, "Core Consciousness is unresponsive");
    assert_eq!(active.started_at, iso(start + 7 * MIN), "the first failure of the current run");

    let past: Vec<_> = dto.past_incidents.iter().map(|p| (p.title.as_str(), p.started_at.clone())).collect();
    assert_eq!(
        past,
        vec![
            ("Core Consciousness is unresponsive", iso(start)),
            ("Elevated latency in Knowledge Retrieval", iso(NOW - 6 * DAY_MS)),
        ],
        "newest first"
    );
    assert_eq!(dto.past_incidents[0].resolved_at, iso(start + 5 * MIN));
}

#[test]
fn ac_005_6_empty_data_is_all_operational_with_no_history() {
    let dto = build(services(), &StatusData::default(), NOW);
    assert_eq!(dto.overall, ServiceState::Operational);
    for s in &dto.services {
        assert_eq!(s.state, ServiceState::Operational);
        assert_eq!(s.last_checked_at, None);
        assert_eq!(s.uptime_percent, None);
        assert!(s.uptime.iter().all(|d| d.percent.is_none()));
    }
    assert!(dto.active_incidents.is_empty() && dto.past_incidents.is_empty());
}

#[tokio::test]
async fn ac_005_6_unreachable_database_is_503_json() {
    let (status, cache, body) = get(InMemoryStatusRepository { fail: true, ..Default::default() }).await;
    assert_eq!(status, StatusCode::SERVICE_UNAVAILABLE);
    assert_eq!(cache, "no-store");
    let obj = body.as_object().unwrap();
    assert_eq!(obj.len(), 1, "{body}");
    assert!(!obj["error"].as_str().unwrap().is_empty());
    assert!(!obj["error"].as_str().unwrap().contains("unreachable"), "no internal detail leaks");
}

async fn status_of(app: Router) -> StatusCode {
    app.oneshot(Request::get("/api/status").body(Body::empty()).unwrap()).await.unwrap().status()
}

#[tokio::test]
async fn ac_005_4_concurrent_requests_share_one_load() {
    let repo = Arc::new(InMemoryStatusRepository { delay_ms: 50, ..Default::default() });
    let app = router(repo.clone());
    let (a, b, c) = tokio::join!(status_of(app.clone()), status_of(app.clone()), status_of(app.clone()));
    assert_eq!([a, b, c], [StatusCode::OK; 3]);
    assert_eq!(repo.loads.load(std::sync::atomic::Ordering::SeqCst), 1, "single-flight");
}

#[tokio::test]
async fn ac_005_4_repeat_requests_within_ttl_reuse_the_load() {
    let repo = Arc::new(InMemoryStatusRepository::default());
    let app = router(repo.clone());
    assert_eq!(status_of(app.clone()).await, StatusCode::OK);
    assert_eq!(status_of(app.clone()).await, StatusCode::OK);
    assert_eq!(repo.loads.load(std::sync::atomic::Ordering::SeqCst), 1);
    let (_, cache, _) = get(InMemoryStatusRepository::default()).await;
    assert_eq!(cache, "no-store", "server cache doesn't change client caching");
}

#[tokio::test]
async fn ac_005_6_failures_are_not_cached() {
    let repo = Arc::new(InMemoryStatusRepository { fail: true, ..Default::default() });
    let app = router(repo.clone());
    assert_eq!(status_of(app.clone()).await, StatusCode::SERVICE_UNAVAILABLE);
    assert_eq!(status_of(app.clone()).await, StatusCode::SERVICE_UNAVAILABLE);
    assert_eq!(repo.loads.load(std::sync::atomic::Ordering::SeqCst), 2, "retry reaches the database");
}

#[test]
fn ac_005_4_times_are_rfc3339_utc() {
    assert_eq!(iso(0), "1970-01-01T00:00:00Z");
    assert_eq!(iso(NOW), "2026-12-01T12:00:00Z");
    assert_eq!(iso(951_782_400_000 + 1_999), "2000-02-29T00:00:01Z");
    assert_eq!(date(-1), "1969-12-31");
}

mod pg {
    use super::*;
    use crate::db::{self, test_db::TestDb};
    use sqlx::{Executor, Row};

    async fn insert(pool: &PgPool, key: &str, minutes_ago: i64, ok: bool) {
        sqlx::query("INSERT INTO status_check (service_key, checked_at, ok, latency_ms) VALUES ($1, now() - make_interval(mins => $2::int), $3, 12)")
            .bind(key)
            .bind(minutes_ago as i32)
            .bind(ok)
            .execute(pool)
            .await
            .unwrap();
    }

    #[tokio::test]
    async fn ac_005_6_empty_database_is_all_operational_with_seed_history() {
        TestDb::create()
            .await
            .run(|url| async move {
                let pool = db::connect_and_migrate(&url).await.unwrap();
                let keys: Vec<String> = services().iter().map(|s| s.key.clone()).collect();
                let now = now_ms();
                let d = PgStatusRepository::new(pool).load(&keys, now).await.unwrap();
                let dto = build(services(), &d, now);
                assert_eq!(dto.overall, ServiceState::Operational);
                assert!(dto.services.iter().all(|s| s.last_checked_at.is_none()));
                assert!(dto.active_incidents.is_empty());
                assert_eq!(dto.past_incidents.len(), 3, "the migration seeds 3 resolved incidents");
                assert!(dto.past_incidents.iter().any(|p| p.title == "Elevated latency in Knowledge Retrieval"));
            })
            .await
    }

    #[tokio::test]
    async fn ac_005_5_incidents_are_derived_from_checks_in_postgres() {
        TestDb::create()
            .await
            .run(|url| async move {
                let pool = db::connect_and_migrate(&url).await.unwrap();
                // api-health: ok, then failing for the last 4 minutes. web: an outage 40 minutes ago, resolved.
                for (m, ok) in [(6, true), (5, true), (4, false), (3, false), (2, false), (1, false)] {
                    insert(&pool, "api-health", m, ok).await;
                }
                for (m, ok) in [(41, true), (40, false), (39, false), (38, false), (37, true), (36, true), (35, true)] {
                    insert(&pool, "web", m, ok).await;
                }
                insert(&pool, "kb-list", 1, false).await;
                let keys: Vec<String> = services().iter().map(|s| s.key.clone()).collect();
                let now = now_ms();
                let d = PgStatusRepository::new(pool.clone()).load(&keys, now).await.unwrap();
                let dto = build(services(), &d, now);
                let states: Vec<_> = dto.services.iter().map(|s| s.state).collect();
                use ServiceState::*;
                assert_eq!(states, [Outage, Degraded, Operational, Operational]);
                assert_eq!(dto.overall, Outage);
                assert_eq!(dto.active_incidents.len(), 1);
                assert_eq!(dto.active_incidents[0].title, "Core Consciousness is unresponsive");
                let first_failure: i64 = sqlx::query_scalar(
                    "SELECT (extract(epoch FROM min(checked_at)) * 1000)::int8 FROM status_check WHERE service_key = 'api-health' AND NOT ok",
                )
                .fetch_one(&pool)
                .await
                .unwrap();
                assert_eq!(dto.active_incidents[0].started_at, iso(first_failure));
                assert_eq!(dto.past_incidents.len(), 4, "3 seeded plus the resolved web outage");
                assert!(dto.past_incidents.iter().any(|p| p.title == "Visual Cortex is seeing nothing"));
                assert_eq!(dto.services[0].uptime[89].percent, Some(33.33));
            })
            .await
    }

    #[tokio::test]
    async fn ac_005_1_checker_role_can_only_insert_check_results() {
        TestDb::create()
            .await
            .run(|url| async move {
                let pool = db::connect_and_migrate(&url).await.unwrap();
                let mut conn = pool.acquire().await.unwrap();
                conn.execute("SET ROLE hhd_checker").await.unwrap();
                conn.execute("INSERT INTO status_check (service_key, ok, latency_ms) VALUES ('web', true, 5)")
                    .await
                    .expect("the checker can insert");
                for denied in [
                    "SELECT * FROM status_check",
                    "UPDATE status_check SET ok = false",
                    "DELETE FROM status_check",
                    "INSERT INTO status_check (service_key, checked_at, ok, latency_ms) VALUES ('web', '2099-01-01', true, 1)",
                    "INSERT INTO status_incident (service_key, started, resolved, title) VALUES ('web', now(), now(), 'x')",
                    "SELECT * FROM status_incident",
                    "SELECT * FROM kb_article",
                    "CREATE TABLE sneaky (id int)",
                ] {
                    let err = conn.execute(denied).await.expect_err(denied);
                    assert!(err.to_string().contains("permission denied"), "{denied}: {err}");
                }
                conn.execute("RESET ROLE").await.unwrap();
                let row = sqlx::query("SELECT count(*) AS n FROM status_check").fetch_one(&mut *conn).await.unwrap();
                assert_eq!(row.get::<i64, _>("n"), 1);
                let attrs = sqlx::query("SELECT rolsuper, rolcreaterole, rolcreatedb FROM pg_roles WHERE rolname = 'hhd_checker'")
                    .fetch_one(&mut *conn)
                    .await
                    .unwrap();
                assert!(!attrs.get::<bool, _>(0) && !attrs.get::<bool, _>(1) && !attrs.get::<bool, _>(2));
            })
            .await
    }
}
