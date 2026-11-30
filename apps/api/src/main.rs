//! Human Help Desk API: serves the JSON API under `/api` and the built SPA for everything else.

mod db;
mod kb;

use std::{net::SocketAddr, process::ExitCode, sync::Arc};

use axum::{routing::get, Json, Router};
use serde::Serialize;
use tower_http::{services::{ServeDir, ServeFile}, trace::TraceLayer};
use tracing_subscriber::EnvFilter;

#[derive(Serialize)]
struct Health {
    status: &'static str,
}

#[derive(Serialize)]
struct Version {
    name: &'static str,
    version: &'static str,
    commit: &'static str,
}

async fn health() -> Json<Health> {
    Json(Health { status: "ok" })
}

async fn version() -> Json<Version> {
    Json(Version {
        name: env!("CARGO_PKG_NAME"),
        version: env!("CARGO_PKG_VERSION"),
        commit: option_env!("GIT_COMMIT").unwrap_or("dev"),
    })
}

/// Builds the router over a Knowledge Base repository (Postgres in production).
/// `static_dir` is the built SPA; unknown paths fall back to `index.html`.
pub fn app<R: kb::KbRepository>(static_dir: &str, kb_repo: Arc<R>) -> Router {
    let spa = ServeDir::new(static_dir)
        .fallback(ServeFile::new(format!("{static_dir}/index.html")));
    Router::new()
        .route("/api/health", get(health))
        .route("/api/version", get(version))
        .merge(kb::router(kb_repo))
        .fallback_service(spa)
        .layer(TraceLayer::new_for_http())
}

#[tokio::main]
async fn main() -> ExitCode {
    tracing_subscriber::fmt()
        .json()
        .with_env_filter(EnvFilter::try_from_default_env().unwrap_or_else(|_| "info".into()))
        .init();

    // Connect and migrate before binding, so no request is accepted without a migrated database
    // (AC-001-16). Any failure logs the reason and exits non-zero (AC-001-17, Q181).
    let pool = match db::database_url(std::env::var("DATABASE_URL").ok()) {
        Ok(url) => db::connect_and_migrate(&url).await,
        Err(e) => Err(e),
    };
    let pool = match pool {
        Ok(pool) => pool,
        Err(e) => {
            tracing::error!(error = %e, "startup failed, not serving requests");
            return ExitCode::FAILURE;
        }
    };
    tracing::info!("database migrated");

    let port: u16 = std::env::var("PORT").ok().and_then(|p| p.parse().ok()).unwrap_or(8080);
    let static_dir = std::env::var("STATIC_DIR").unwrap_or_else(|_| "./static".into());
    let addr = SocketAddr::from(([0, 0, 0, 0], port));

    let listener = match tokio::net::TcpListener::bind(addr).await {
        Ok(listener) => listener,
        Err(e) => {
            tracing::error!(error = %e, %addr, "couldn't bind");
            return ExitCode::FAILURE;
        }
    };
    tracing::info!(addr = %listener.local_addr().unwrap_or(addr), "listening");
    let served = axum::serve(listener, app(&static_dir, Arc::new(kb::PgKbRepository::new(pool))))
        .with_graceful_shutdown(async { let _ = tokio::signal::ctrl_c().await; })
        .await;
    match served {
        Ok(()) => ExitCode::SUCCESS,
        Err(e) => {
            tracing::error!(error = %e, "server failed");
            ExitCode::FAILURE
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::{body::Body, http::Request};
    use http_body_util::BodyExt;
    use tower::ServiceExt;

    fn test_app(static_dir: &str) -> Router {
        app(static_dir, Arc::new(kb::InMemoryKbRepository::seeded()))
    }

    #[tokio::test]
    async fn health_returns_ok() {
        let res = test_app("./static")
            .oneshot(Request::get("/api/health").body(Body::empty()).unwrap())
            .await
            .unwrap();
        assert_eq!(res.status(), 200);
        let body = res.into_body().collect().await.unwrap().to_bytes();
        assert_eq!(&body[..], br#"{"status":"ok"}"#);
    }

    #[tokio::test]
    async fn spa_deep_links_return_index_with_200() {
        let dir = std::env::temp_dir().join("hhd-spa-test");
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("index.html"), "<!doctype html><title>HHD</title>").unwrap();
        let res = test_app(dir.to_str().unwrap())
            .oneshot(Request::get("/tickets/INC0048213").body(Body::empty()).unwrap())
            .await
            .unwrap();
        assert_eq!(res.status(), 200);
        let body = res.into_body().collect().await.unwrap().to_bytes();
        assert!(std::str::from_utf8(&body).unwrap().contains("<title>HHD</title>"));
    }

    #[tokio::test]
    async fn version_reports_package_name() {
        let res = test_app("./static")
            .oneshot(Request::get("/api/version").body(Body::empty()).unwrap())
            .await
            .unwrap();
        assert_eq!(res.status(), 200);
        let body = res.into_body().collect().await.unwrap().to_bytes();
        let v: serde_json::Value = serde_json::from_slice(&body).unwrap();
        assert_eq!(v["name"], "hhd-api");
    }

    #[tokio::test]
    async fn ac_001_1_kb_articles_route_is_mounted() {
        let res = test_app("./static")
            .oneshot(Request::get("/api/kb/articles").body(Body::empty()).unwrap())
            .await
            .unwrap();
        assert_eq!(res.status(), 200);
        assert_eq!(res.headers()["content-type"], "application/json");
    }

    #[test]
    fn ac_001_17_missing_or_blank_database_url_is_a_startup_error() {
        for value in [None, Some(String::new()), Some("  ".into())] {
            let err = db::database_url(value).unwrap_err();
            assert!(matches!(err, db::StartupError::MissingDatabaseUrl));
            assert!(err.to_string().contains("DATABASE_URL is not set"));
        }
        assert_eq!(db::database_url(Some("postgres://x".into())).unwrap(), "postgres://x");
    }

    #[tokio::test]
    async fn ac_001_17_unreachable_database_is_a_startup_error_without_the_password() {
        let err = db::connect_and_migrate("postgres://hhd:secret-pw@127.0.0.1:1/hhd").await.unwrap_err();
        assert!(matches!(err, db::StartupError::Connect(_)), "{err}");
        assert!(!err.to_string().contains("secret-pw"));
    }

    #[tokio::test]
    async fn ac_001_16_startup_applies_pending_migrations() {
        db::test_db::TestDb::create()
            .await
            .run(|url| async move {
                let pool = db::connect_and_migrate(&url).await.unwrap();
                let applied: Vec<i64> = sqlx::query_scalar("SELECT version FROM _sqlx_migrations WHERE success ORDER BY version")
                    .fetch_all(&pool)
                    .await
                    .unwrap();
                let embedded: Vec<i64> = db::MIGRATOR.iter().map(|m| m.version).collect();
                assert!(!embedded.is_empty());
                assert_eq!(applied, embedded, "every migration in apps/api/migrations is applied");
                let res = app("./static", Arc::new(kb::PgKbRepository::new(pool)))
                    .oneshot(Request::get("/api/kb/articles").body(Body::empty()).unwrap())
                    .await
                    .unwrap();
                assert_eq!(res.status(), 200);
            })
            .await
    }
}
