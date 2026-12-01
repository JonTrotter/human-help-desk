//! SPEC-005 checker tests: probes against local HTTP servers, config, compose wiring and recording.

use super::*;
use std::sync::atomic::{AtomicU32, Ordering};
use tokio::{
    io::{AsyncReadExt, AsyncWriteExt},
    net::TcpListener,
};

/// A one-route HTTP server that answers every request with `status` after `delay`. Returns its base URL.
async fn server(status: u16, delay: Duration) -> String {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    tokio::spawn(async move {
        loop {
            let (mut conn, _) = listener.accept().await.unwrap();
            tokio::spawn(async move {
                let mut buf = [0u8; 1024];
                let _ = conn.read(&mut buf).await;
                tokio::time::sleep(delay).await;
                let res = format!("HTTP/1.1 {status} X\r\ncontent-length: 2\r\nconnection: close\r\n\r\nok");
                let _ = conn.write_all(res.as_bytes()).await;
            });
        }
    });
    format!("http://{addr}")
}

fn service(success: &[u16]) -> Service {
    Service { key: "test".into(), url: "/probe".into(), success: success.to_vec() }
}

#[test]
fn ac_005_1_probes_every_60_seconds() {
    assert_eq!(INTERVAL, Duration::from_secs(60));
}

#[test]
fn ac_005_2_checker_reads_the_shared_config() {
    let keys: Vec<_> = services().into_iter().map(|s| (s.key, s.url, s.success)).collect();
    assert_eq!(
        keys,
        vec![
            ("api-health".into(), "/api/health".into(), vec![200]),
            ("kb-list".into(), "/api/kb/articles".into(), vec![200]),
            ("kb-article".into(), "/api/kb/articles/KB0000001".into(), vec![200, 404]),
            ("web".into(), "/".into(), vec![200]),
        ]
    );
}

#[tokio::test]
async fn ac_005_2_success_means_one_of_the_configured_status_codes() {
    let client = client();
    let ok = server(200, Duration::ZERO).await;
    let not_found = server(404, Duration::ZERO).await;
    let broken = server(500, Duration::ZERO).await;
    let redirect = server(302, Duration::ZERO).await;
    assert!(probe(&client, &ok, &service(&[200]), PROBE_TIMEOUT).await.ok);
    assert!(probe(&client, &not_found, &service(&[200, 404]), PROBE_TIMEOUT).await.ok);
    assert!(!probe(&client, &not_found, &service(&[200]), PROBE_TIMEOUT).await.ok);
    assert!(!probe(&client, &broken, &service(&[200]), PROBE_TIMEOUT).await.ok);
    assert!(!probe(&client, &redirect, &service(&[200]), PROBE_TIMEOUT).await.ok, "redirects aren't followed");
    // Nothing listening is a failure, not a crash.
    let closed = TcpListener::bind("127.0.0.1:0").await.unwrap().local_addr().unwrap();
    assert!(!probe(&client, &format!("http://{closed}"), &service(&[200]), PROBE_TIMEOUT).await.ok);
}

#[test]
fn ac_005_3_probe_timeout_is_5_seconds() {
    assert_eq!(PROBE_TIMEOUT, Duration::from_secs(5));
}

#[tokio::test]
async fn ac_005_3_a_slow_probe_fails_at_the_timeout() {
    let slow = server(200, Duration::from_secs(3)).await;
    let started = Instant::now();
    let p = probe(&client(), &slow, &service(&[200]), Duration::from_millis(300)).await;
    assert!(!p.ok);
    assert!(started.elapsed() < Duration::from_secs(2), "{:?}", started.elapsed());
    assert!((300..2000).contains(&p.latency_ms), "{p:?}");
}

#[test]
fn ac_005_1_compose_runs_the_checker_as_a_separate_service() {
    let compose = include_str!("../../../compose.yaml");
    let block: String = compose
        .split("\n  checker:\n")
        .nth(1)
        .expect("a checker service")
        .lines()
        .take_while(|l| l.is_empty() || l.starts_with("    "))
        .collect::<Vec<_>>()
        .join("\n");
    assert!(block.contains("target: checker"), "its own image stage:\n{block}");
    assert!(block.contains("CHECK_BASE_URL: http://app:8080"), "probes the app over the compose network:\n{block}");
    assert!(block.contains("postgres://hhd_checker:"), "connects as hhd_checker:\n{block}");
    assert!(block.contains("-local-only@"), "local-only password (AGENTS.md rule 7):\n{block}");
    assert!(!block.contains("ports:"), "no inbound port:\n{block}");
}

static NEXT: AtomicU32 = AtomicU32::new(0);

#[tokio::test]
async fn ac_005_1_record_inserts_one_row_as_the_checker_role() {
    use sqlx::Executor;
    let base = std::env::var("DATABASE_URL").ok().filter(|v| !v.is_empty()).expect(
        "DATABASE_URL must be set. The Postgres tests never skip. See docs/running-api-tests.md.",
    );
    let schema = format!("hhd_checker_test_{}_{}", std::process::id(), NEXT.fetch_add(1, Ordering::Relaxed));
    let admin = PgPool::connect(&base).await.unwrap();
    admin.execute(format!("CREATE SCHEMA {schema}").as_str()).await.unwrap();
    let sep = if base.contains('?') { '&' } else { '?' };
    let url = format!("{base}{sep}options=-c%20search_path%3D{schema}");
    let result = tokio::spawn(async move {
        let pool = PgPool::connect(&url).await.unwrap();
        sqlx::migrate!("../api/migrations").run(&pool).await.unwrap();
        // Every connection runs as hhd_checker, the way the compose service connects.
        let checker = PgPoolOptions::new()
            .max_connections(1)
            .after_connect(|conn, _| Box::pin(async move { conn.execute("SET ROLE hhd_checker").await.map(|_| ()) }))
            .connect(&url)
            .await
            .unwrap();
        record(&checker, "web", Probe { ok: true, latency_ms: 42 }).await.unwrap();
        record(&checker, "web", Probe { ok: false, latency_ms: 5000 }).await.unwrap();
        let rows: Vec<(String, bool, i32, bool)> = sqlx::query_as(
            "SELECT service_key, ok, latency_ms, checked_at > now() - interval '1 minute' FROM status_check ORDER BY checked_at",
        )
        .fetch_all(&pool)
        .await
        .unwrap();
        assert_eq!(rows, vec![("web".into(), true, 42, true), ("web".into(), false, 5000, true)]);
    })
    .await;
    admin.execute(format!("DROP SCHEMA {schema} CASCADE").as_str()).await.unwrap();
    if let Err(e) = result {
        std::panic::resume_unwind(e.into_panic());
    }
}

#[tokio::test]
async fn ac_005_1_waits_for_the_app_to_listen_before_the_first_round() {
    // Reserve a port, free it, and start a server on it only after a delay: the app still starting up.
    let addr = TcpListener::bind("127.0.0.1:0").await.unwrap().local_addr().unwrap();
    let base = format!("http://{addr}");
    tokio::spawn(async move {
        tokio::time::sleep(Duration::from_millis(400)).await;
        let listener = TcpListener::bind(addr).await.unwrap();
        loop {
            let (mut conn, _) = listener.accept().await.unwrap();
            tokio::spawn(async move {
                let mut buf = [0u8; 1024];
                let _ = conn.read(&mut buf).await;
                let _ = conn.write_all(b"HTTP/1.1 503 X\r\ncontent-length: 0\r\nconnection: close\r\n\r\n").await;
            });
        }
    });
    let started = Instant::now();
    assert!(wait_for_app(&client(), &base, Duration::from_secs(5), Duration::from_millis(50)).await);
    assert!(started.elapsed() >= Duration::from_millis(400), "{:?}", started.elapsed());
}

#[tokio::test]
async fn ac_005_1_any_answer_counts_as_listening() {
    let base = server(500, Duration::ZERO).await;
    assert!(wait_for_app(&client(), &base, Duration::from_secs(5), Duration::from_millis(50)).await);
}

#[tokio::test]
async fn ac_005_1_gives_up_waiting_after_the_limit_so_an_app_that_never_starts_is_still_probed() {
    let addr = TcpListener::bind("127.0.0.1:0").await.unwrap().local_addr().unwrap();
    let started = Instant::now();
    let up = wait_for_app(&client(), &format!("http://{addr}"), Duration::from_millis(300), Duration::from_millis(50)).await;
    assert!(!up);
    assert!(started.elapsed() < Duration::from_secs(3), "{:?}", started.elapsed());
}

#[test]
fn ac_005_1_waits_at_most_one_interval_for_the_app() {
    assert_eq!(STARTUP_WAIT, INTERVAL);
}
