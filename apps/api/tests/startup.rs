//! Runs the real `hhd-api` binary to check startup behavior (SPEC-001, CHG-002).
//! The Postgres test needs `DATABASE_URL` and fails, never skips, without it.

use std::{
    io::{Read, Write},
    net::{TcpListener, TcpStream},
    process::{Child, Command, Stdio},
    time::{Duration, Instant},
};

use sqlx::{Executor, PgPool};

const BIN: &str = env!("CARGO_BIN_EXE_hhd-api");

fn api() -> Command {
    let mut cmd = Command::new(BIN);
    cmd.env_remove("DATABASE_URL").env("PORT", "0").env("STATIC_DIR", "./no-static").env("RUST_LOG", "info");
    cmd
}

#[test]
fn ac_001_17_exits_non_zero_and_logs_why_without_database_url() {
    let out = api().output().unwrap();
    assert!(!out.status.success(), "exit status {:?}", out.status);
    let log = String::from_utf8_lossy(&out.stdout);
    assert!(log.contains("DATABASE_URL is not set"), "{log}");
    assert!(!log.contains("listening"), "{log}");
}

#[test]
fn ac_009_4_unknown_backend_stops_startup() {
    let out = api()
        .env("MODERATION_BACKEND", "jev-typo")
        .env("DATABASE_URL", "postgres://hhd:secret-pw@127.0.0.1:1/hhd")
        .output()
        .unwrap();
    assert!(!out.status.success(), "exit status {:?}", out.status);
    let log = String::from_utf8_lossy(&out.stdout);
    assert!(log.contains("MODERATION_BACKEND"), "{log}");
    assert!(!log.contains("Couldn't connect") && !log.contains("listening"), "checked before the database: {log}");
}

#[test]
fn ac_010_3_unknown_backend_stops_startup() {
    let out = api()
        .env("LLM_BACKEND", "openrouter-typo")
        .env("DATABASE_URL", "postgres://hhd:secret-pw@127.0.0.1:1/hhd")
        .output()
        .unwrap();
    assert!(!out.status.success(), "exit status {:?}", out.status);
    let log = String::from_utf8_lossy(&out.stdout);
    assert!(log.contains("LLM_BACKEND"), "{log}");
    assert!(!log.contains("Couldn't connect") && !log.contains("listening"), "checked before the database: {log}");
}

#[test]
fn ac_001_17_exits_non_zero_and_logs_why_when_database_unreachable() {
    let out = api().env("DATABASE_URL", "postgres://hhd:secret-pw@127.0.0.1:1/hhd").output().unwrap();
    assert!(!out.status.success(), "exit status {:?}", out.status);
    let log = String::from_utf8_lossy(&out.stdout);
    assert!(log.contains("Couldn't connect to the database"), "{log}");
    assert!(!log.contains("secret-pw") && !log.contains("listening"), "{log}");
}

struct Running(Child);

impl Drop for Running {
    fn drop(&mut self) {
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}

fn http_get(port: u16, path: &str) -> Option<(u16, String)> {
    let mut stream = TcpStream::connect(("127.0.0.1", port)).ok()?;
    stream.set_read_timeout(Some(Duration::from_secs(5))).ok()?;
    write!(stream, "GET {path} HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n").ok()?;
    let mut raw = String::new();
    stream.read_to_string(&mut raw).ok()?;
    let (head, body) = raw.split_once("\r\n\r\n")?;
    let status = head.split(' ').nth(1)?.parse().ok()?;
    Some((status, body.to_owned()))
}

#[tokio::test(flavor = "multi_thread")]
async fn ac_001_16_binary_migrates_then_serves_articles_from_postgres() {
    let base = std::env::var("DATABASE_URL")
        .ok()
        .filter(|v| !v.is_empty())
        .expect("DATABASE_URL must be set. The Postgres tests never skip.");
    let schema = format!("hhd_test_bin_{}", std::process::id());
    let admin = PgPool::connect(&base).await.unwrap();
    admin.execute(format!("DROP SCHEMA IF EXISTS {schema} CASCADE; CREATE SCHEMA {schema}").as_str()).await.unwrap();
    let sep = if base.contains('?') { '&' } else { '?' };
    let url = format!("{base}{sep}options=-c%20search_path%3D{schema}");

    let port = TcpListener::bind("127.0.0.1:0").unwrap().local_addr().unwrap().port();
    let child = api()
        .env("DATABASE_URL", &url)
        .env("PORT", port.to_string())
        .stdout(Stdio::null())
        .spawn()
        .unwrap();
    let server = Running(child);

    let deadline = Instant::now() + Duration::from_secs(30);
    let articles = loop {
        if let Some(res) = http_get(port, "/api/kb/articles") {
            break res;
        }
        assert!(Instant::now() < deadline, "the API never started listening");
        tokio::time::sleep(Duration::from_millis(100)).await;
    };
    drop(server);

    // The first response already sees the migrated schema and the seed.
    let tables: i64 = sqlx::query_scalar(
        "SELECT count(*) FROM information_schema.tables WHERE table_schema = $1 AND table_name IN ('_sqlx_migrations', 'kb_category', 'kb_article')",
    )
    .bind(&schema)
    .fetch_one(&admin)
    .await
    .unwrap();
    admin.execute(format!("DROP SCHEMA {schema} CASCADE").as_str()).await.unwrap();

    assert_eq!(tables, 3);
    assert_eq!(articles.0, 200);
    let body: serde_json::Value = serde_json::from_str(&articles.1).unwrap();
    assert_eq!(body.as_array().unwrap().len(), 14);
    assert_eq!(body[0]["number"], "KB0000001");
}
