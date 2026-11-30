//! Human Help Desk API: serves the JSON API under `/api` and the built SPA for everything else.

mod kb;

use std::{net::SocketAddr, sync::Arc};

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

/// Builds the router. `static_dir` is the built SPA; unknown paths fall back to `index.html`.
pub fn app(static_dir: &str) -> Router {
    let spa = ServeDir::new(static_dir)
        .fallback(ServeFile::new(format!("{static_dir}/index.html")));
    Router::new()
        .route("/api/health", get(health))
        .route("/api/version", get(version))
        .merge(kb::router(Arc::new(kb::InMemoryKbRepository::seeded())))
        .fallback_service(spa)
        .layer(TraceLayer::new_for_http())
}

#[tokio::main]
async fn main() {
    tracing_subscriber::fmt()
        .json()
        .with_env_filter(EnvFilter::try_from_default_env().unwrap_or_else(|_| "info".into()))
        .init();

    let port: u16 = std::env::var("PORT").ok().and_then(|p| p.parse().ok()).unwrap_or(8080);
    let static_dir = std::env::var("STATIC_DIR").unwrap_or_else(|_| "./static".into());
    let addr = SocketAddr::from(([0, 0, 0, 0], port));

    let listener = tokio::net::TcpListener::bind(addr).await.expect("bind");
    tracing::info!(%addr, "listening");
    axum::serve(listener, app(&static_dir))
        .with_graceful_shutdown(async { let _ = tokio::signal::ctrl_c().await; })
        .await
        .expect("server");
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::{body::Body, http::Request};
    use http_body_util::BodyExt;
    use tower::ServiceExt;

    #[tokio::test]
    async fn health_returns_ok() {
        let res = app("./static")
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
        let res = app(dir.to_str().unwrap())
            .oneshot(Request::get("/tickets/INC0048213").body(Body::empty()).unwrap())
            .await
            .unwrap();
        assert_eq!(res.status(), 200);
        let body = res.into_body().collect().await.unwrap().to_bytes();
        assert!(std::str::from_utf8(&body).unwrap().contains("<title>HHD</title>"));
    }

    #[tokio::test]
    async fn version_reports_package_name() {
        let res = app("./static")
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
        let res = app("./static")
            .oneshot(Request::get("/api/kb/articles").body(Body::empty()).unwrap())
            .await
            .unwrap();
        assert_eq!(res.status(), 200);
        assert_eq!(res.headers()["content-type"], "application/json");
    }
}
