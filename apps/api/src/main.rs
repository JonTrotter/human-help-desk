//! Human Help Desk API: serves the JSON API under `/api` and the built SPA for everything else.

mod account;
mod api_key;
mod auth;
mod chat;
mod db;
mod kb;
mod llm;
mod moderation;
mod notifications;
mod security_headers;
mod spa;
mod status;
#[cfg(test)]
mod test_tracing;
mod text;
mod tickets;

use std::{net::SocketAddr, process::ExitCode, sync::Arc, time::Duration};

use axum::{
    extract::{Request, State},
    http::{header, HeaderValue, StatusCode},
    middleware::{self, Next},
    response::{IntoResponse, Response},
    routing::{any, get},
    Json, Router,
};
use serde::Serialize;
use tower_http::trace::TraceLayer;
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

/// Every request gets this long, including reading its body (AC-001-34).
pub const REQUEST_TIMEOUT: Duration = Duration::from_secs(10);

/// The request timeout from `REQUEST_TIMEOUT_MS`, if that's a positive whole number, or else the 10-second default.
fn request_timeout(ms: Option<String>) -> Duration {
    ms.and_then(|ms| ms.trim().parse::<u64>().ok())
        .filter(|ms| *ms > 0)
        .map_or(REQUEST_TIMEOUT, Duration::from_millis)
}

/// Whether to seed the demo tickets, from `DEMO_CONTENT` (AC-006-51): `seed` seeds, unset or empty doesn't, and
/// anything else is a startup error.
fn demo_content(value: Option<&str>) -> Result<bool, String> {
    match value {
        None | Some("") => Ok(false),
        Some("seed") => Ok(true),
        Some(other) => Err(format!("DEMO_CONTENT {other:?} isn't a known value. Use seed, or leave it unset.")),
    }
}

#[derive(Serialize)]
struct ApiError {
    error: &'static str,
}

/// Answers `408` with the JSON error body if the request isn't done within `limit` (AC-001-34). Handlers read
/// their bodies inside this future, so a slow-body client is cut off too.
async fn timeout(State(limit): State<Duration>, req: Request, next: Next) -> Response {
    match tokio::time::timeout(limit, next.run(req)).await {
        Ok(res) => res,
        Err(_) => {
            let error = "The request took too long. Send it again, all at once.";
            (StatusCode::REQUEST_TIMEOUT, Json(ApiError { error })).into_response()
        }
    }
}

/// The `500` body for a panicking handler (AC-002-19). Fixed text: never the panic's message or a backtrace.
const PANIC_ERROR: &str = "Something went wrong on our side. Try again in a minute.";

/// Turns a panic in a handler into a JSON `500` with `Cache-Control: no-store`, and logs it as an error with the
/// request's method and path (AC-002-19). Without it, a panic drops the connection and the browser can't tell a
/// server bug from being offline. It sits inside `TraceLayer`, so the trace logs the `500`. A panic after a streamed
/// body has started can't change the status and isn't caught here.
async fn catch_panic(req: Request, next: Next) -> Response {
    use futures_util::FutureExt;
    let method = req.method().clone();
    let path = req.uri().path().to_owned();
    match std::panic::AssertUnwindSafe(next.run(req)).catch_unwind().await {
        Ok(res) => res,
        Err(panic) => {
            let message = panic
                .downcast_ref::<&str>()
                .copied()
                .or_else(|| panic.downcast_ref::<String>().map(String::as_str))
                .unwrap_or("non-string panic payload");
            tracing::error!(%method, %path, panic = message, "a handler panicked");
            let mut res = (StatusCode::INTERNAL_SERVER_ERROR, Json(ApiError { error: PANIC_ERROR })).into_response();
            res.headers_mut().insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
            res
        }
    }
}

/// The router's middleware, innermost first: the request timeout, the panic handler, the trace (AC-002-19), then the
/// security headers, outermost so every response gets them, the timeout's `408` and the panic's `500` included
/// (AC-002-50).
fn with_layers(router: Router, limit: Duration) -> Router {
    router
        .layer(middleware::from_fn_with_state(limit, timeout))
        .layer(middleware::from_fn(catch_panic))
        .layer(TraceLayer::new_for_http())
        .layer(middleware::map_response(security_headers::add))
}

/// Any `/api` path that matches no API route: a JSON `404`, never the SPA's `index.html` (AC-002-10). Known paths
/// with the wrong method don't get here, so they keep axum's `405`.
async fn api_not_found() -> Response {
    let error = "No API route matches this path. Check the path.";
    let mut res = (StatusCode::NOT_FOUND, Json(ApiError { error })).into_response();
    res.headers_mut().insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    res
}

/// Test support: the router over a Knowledge Base repository, an empty status repository and the default timeout.
#[cfg(test)]
pub fn app<R: kb::KbRepository>(static_dir: &str, kb_repo: Arc<R>, auth: Arc<auth::Auth>) -> Router {
    app_with_timeout(static_dir, kb_repo, Arc::new(status::InMemoryStatusRepository::default()), auth, None, REQUEST_TIMEOUT)
}

/// Builds the router over the Knowledge Base and status repositories (Postgres in production) and sign-in, with a
/// request timeout of `limit`. `static_dir` is the built SPA. Unknown `/api` paths get a JSON `404`, and every
/// other path that isn't a file gets `index.html`, with `404` unless it matches a page route (AC-002-45).
pub fn app_with_timeout<R: kb::KbRepository, S: status::StatusRepository>(
    static_dir: &str,
    kb_repo: Arc<R>,
    status_repo: Arc<S>,
    auth: Arc<auth::Auth>,
    chat_backend: chat::Backend,
    limit: Duration,
) -> Router {
    app_with_extra_routes(static_dir, kb_repo, status_repo, auth, chat_backend, limit, Router::new())
}

/// The production router with `extra` routes merged in before the middleware. Production passes none; tests add a
/// panicking route to check the real middleware stack (AC-002-19).
fn app_with_extra_routes<R: kb::KbRepository, S: status::StatusRepository>(
    static_dir: &str,
    kb_repo: Arc<R>,
    status_repo: Arc<S>,
    auth: Arc<auth::Auth>,
    chat_backend: chat::Backend,
    limit: Duration,
    extra: Router,
) -> Router {
    // Suggested fixes use chat's provider and screen with the suggest entry (AC-006-73, AC-010-4); main checks
    // at startup that the entry loads.
    let suggest_backend = chat_backend.as_ref().and_then(|(provider, _, screen)| {
        llm::SuggestConfig::load(llm::CONFIG_JSON, provider.backend()).ok().map(|cfg| (provider.clone(), cfg, screen.clone()))
    });
    // Real files, or `index.html` with `200` for a page route and `404` otherwise (AC-002-45). `main` checks at
    // startup that the route list loads (AC-002-43).
    let spa = spa::service(static_dir).expect("config/spa-routes.json loads");
    let routes = Router::new()
        .route("/api/health", get(health))
        .route("/api/version", get(version))
        .merge(kb::router(kb_repo))
        .merge(status::router(status_repo))
        .merge(tickets::router(auth.clone()))
        .merge(tickets::suggest::router(auth.clone(), suggest_backend))
        .merge(moderation::router(auth.clone()))
        .merge(notifications::router(auth.clone()))
        .merge(kb::editor::router(auth.clone()))
        .merge(chat::router(auth.clone(), chat_backend))
        .merge(auth::router(auth))
        .route("/api", any(api_not_found))
        .route("/api/", any(api_not_found))
        .route("/api/{*rest}", any(api_not_found))
        .merge(extra)
        .fallback_service(spa);
    with_layers(routes, limit)
}

#[tokio::main]
async fn main() -> ExitCode {
    tracing_subscriber::fmt()
        .json()
        .with_env_filter(EnvFilter::try_from_default_env().unwrap_or_else(|_| "info".into()))
        .init();

    // `account-deletions list|complete <id>` (AC-003-48): Admin-only, inside the container, never over HTTP.
    // Drop argv[0] (the program name) by slicing, so the test-skip gate doesn't misread it as a skipped test.
    let args: Vec<String> = std::env::args().collect();
    let args = args.get(1..).unwrap_or_default();
    match account::cli::parse(&args) {
        Ok(account::cli::Command::Serve) => {}
        Ok(command) => return run_account_command(command).await,
        Err(usage) => {
            eprintln!("{usage}");
            return ExitCode::FAILURE;
        }
    }

    // Sign-in settings come first: a half-configured identity provider is a startup error (SPEC-003).
    let oidc = match auth::OidcSettings::from_env(|name| std::env::var(name).ok()) {
        Ok(oidc) => oidc,
        Err(e) => {
            tracing::error!(error = %e, "startup failed, not serving requests");
            return ExitCode::FAILURE;
        }
    };
    if oidc.is_none() {
        tracing::warn!("OIDC_ISSUER is not set, so sign-in is off and every visitor is signed out");
    }

    // The Spicy classifier backend (AC-009-4). An unknown value is a startup error, like half-configured OIDC.
    let classifier = match moderation::classifier_from_env(|name| std::env::var(name).ok()) {
        Ok(c) => c,
        Err(e) => {
            tracing::error!(error = %e, "startup failed, not serving requests");
            return ExitCode::FAILURE;
        }
    };
    // Demo content (AC-006-51). An unknown value is a startup error, like an unknown classifier backend.
    let seed_demo = match demo_content(std::env::var("DEMO_CONTENT").ok().as_deref()) {
        Ok(seed) => seed,
        Err(e) => {
            tracing::error!(error = %e, "startup failed, not serving requests");
            return ExitCode::FAILURE;
        }
    };

    if classifier.is_none() {
        tracing::warn!("MODERATION_BACKEND is not set, so every ticket and reply is held for a moderator");
    }

    // The chat backend and its budgets (AC-010-3, AC-010-4). An unknown backend or a bad config entry stops startup.
    let chat_backend = match llm::provider_from_env(|name| std::env::var(name).ok()) {
        Ok(Some((provider, screen))) => match llm::ChatConfig::load(llm::CONFIG_JSON, provider.backend()) {
            Ok(cfg) => Some((provider, cfg, screen)),
            Err(e) => {
                tracing::error!(error = %e, "startup failed, not serving requests");
                return ExitCode::FAILURE;
            }
        },
        Ok(None) => {
            tracing::warn!("LLM_BACKEND is not set, so chat is unavailable");
            None
        }
        Err(e) => {
            tracing::error!(error = %e, "startup failed, not serving requests");
            return ExitCode::FAILURE;
        }
    };

    // Suggested fixes need the suggest entry for the chat backend (AC-010-4, AC-006-73).
    if let Some((provider, _, _)) = &chat_backend {
        if let Err(e) = llm::SuggestConfig::load(llm::CONFIG_JSON, provider.backend()) {
            tracing::error!(error = %e, "startup failed, not serving requests");
            return ExitCode::FAILURE;
        }
    }

    // The scheduled seed generator (AC-006-57): `on` needs a backend and the seed entry in config/llm.json.
    let seed_generator = match tickets::generator::seed_generator(
        std::env::var("SEED_GENERATOR").ok().as_deref(),
        std::env::var("LLM_BACKEND").ok().as_deref(),
    )
    .and_then(|on| match (on, &chat_backend) {
        (false, _) => Ok(None),
        (true, Some((provider, _, _))) => llm::SeedConfig::load(llm::CONFIG_JSON, provider.backend()).map(|cfg| Some((provider.clone(), cfg))),
        (true, None) => Err("SEED_GENERATOR is on, but there's no chat backend. Set LLM_BACKEND.".into()),
    }) {
        Ok(g) => g,
        Err(e) => {
            tracing::error!(error = %e, "startup failed, not serving requests");
            return ExitCode::FAILURE;
        }
    };
    if seed_generator.is_none() {
        tracing::info!("SEED_GENERATOR is not set, so the seed generator is off");
    }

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
    // Demo tickets go in after migrating and before binding (AC-006-51). A seeding error stops startup.
    if seed_demo {
        match tickets::demo::seed_demo_tickets(&pool).await {
            Ok((tickets, replies)) => tracing::info!(tickets, replies, "demo content seeded"),
            Err(e) => {
                tracing::error!(error = %e, "startup failed: couldn't seed demo content, not serving requests");
                return ExitCode::FAILURE;
            }
        }
    } else {
        tracing::info!("DEMO_CONTENT is not set, so demo content is off");
    }
    // The moderation worker classifies pending tickets and replies off the request path (AC-009-6).
    moderation::spawn_worker(pool.clone(), classifier);
    // Chat retention runs once now and then hourly (AC-010-15).
    chat::spawn_pruner(pool.clone());
    // Rejected text is deleted 30 days after the decision; the purge runs once now and then hourly (AC-009-35).
    moderation::retention::spawn_purger(pool.clone());
    // New public tickets from the model, at most once per 6-hour slot (AC-006-57, AC-006-58).
    if let Some((provider, cfg)) = seed_generator {
        tickets::generator::spawn_generator(pool.clone(), provider, cfg);
    }

    // The SPA's route list (AC-002-43). A bad pattern is a startup error naming it.
    if let Err(e) = spa::Routes::load(spa::ROUTES_JSON) {
        tracing::error!(error = %e, "startup failed, not serving requests");
        return ExitCode::FAILURE;
    }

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
    let limit = request_timeout(std::env::var("REQUEST_TIMEOUT_MS").ok());
    let auth = Arc::new(auth::Auth::new(oidc, pool.clone()));
    let kb_repo = Arc::new(kb::PgKbRepository::new(pool.clone()));
    let status_repo = Arc::new(status::PgStatusRepository::new(pool));
    let app = app_with_timeout(&static_dir, kb_repo, status_repo, auth, chat_backend, limit);
    let served = axum::serve(listener, app)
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

/// Runs an `account-deletions` subcommand against `DATABASE_URL` and exits (AC-003-48).
async fn run_account_command(command: account::cli::Command) -> ExitCode {
    let pool = match db::database_url(std::env::var("DATABASE_URL").ok()) {
        Ok(url) => db::connect_and_migrate(&url).await,
        Err(e) => Err(e),
    };
    let pool = match pool {
        Ok(pool) => pool,
        Err(e) => {
            eprintln!("{e}");
            return ExitCode::FAILURE;
        }
    };
    let result = match command {
        account::cli::Command::List => account::cli::list(&pool).await.map_err(|e| e.to_string()),
        account::cli::Command::Complete(id) => account::cli::complete(&pool, id).await,
        account::cli::Command::Serve => Ok(String::new()),
    };
    match result {
        Ok(out) => {
            print!("{out}");
            ExitCode::SUCCESS
        }
        Err(e) => {
            eprintln!("{e}");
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
        app(static_dir, Arc::new(kb::InMemoryKbRepository::seeded()), Arc::new(auth::Auth::disabled()))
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

    async fn panics() -> &'static str {
        panic!("secret detail: /srv/app/db.rs password=hunter2")
    }

    async fn assert_panic_500(res: Response) {
        assert_eq!(res.status(), 500);
        assert_eq!(res.headers()["content-type"], "application/json");
        assert_eq!(res.headers()["cache-control"], "no-store");
        let body = res.into_body().collect().await.unwrap().to_bytes();
        assert_eq!(&body[..], br#"{"error":"Something went wrong on our side. Try again in a minute."}"#);
        let text = std::str::from_utf8(&body).unwrap();
        assert!(!text.contains("hunter2") && !text.contains("db.rs") && !text.contains("panicked"));
    }

    /// A router with one panicking route and the same panic layer, as the change's design asks.
    fn panicking_router() -> Router {
        with_layers(
            Router::new().route("/boom", axum::routing::get(panics)).route("/ok", axum::routing::get(|| async { "fine" })),
            REQUEST_TIMEOUT,
        )
    }

    #[tokio::test]
    async fn ac_002_19_panic_answers_json_500_without_details() {
        assert_panic_500(get(panicking_router(), "/boom").await).await;
    }

    #[tokio::test]
    async fn ac_002_19_server_keeps_serving_after_a_panic() {
        let app = panicking_router();
        assert_panic_500(get(app.clone(), "/boom").await).await;
        let res = get(app, "/ok").await;
        assert_eq!(res.status(), 200);
        let body = res.into_body().collect().await.unwrap().to_bytes();
        assert_eq!(&body[..], b"fine");
    }

    /// Collects log output in memory, for the log test below.
    #[derive(Clone, Default)]
    struct LogBuffer(Arc<std::sync::Mutex<Vec<u8>>>);

    impl std::io::Write for LogBuffer {
        fn write(&mut self, buf: &[u8]) -> std::io::Result<usize> {
            self.0.lock().unwrap().extend_from_slice(buf);
            Ok(buf.len())
        }
        fn flush(&mut self) -> std::io::Result<()> {
            Ok(())
        }
    }

    #[tokio::test]
    async fn ac_002_19_panic_is_logged_as_an_error_with_method_and_path() {
        let logs = LogBuffer::default();
        let writer = logs.clone();
        let subscriber = tracing_subscriber::fmt()
            .with_writer(move || writer.clone())
            .with_ansi(false)
            .with_max_level(tracing::Level::ERROR)
            .finish();
        let _guard = crate::test_tracing::set_default(subscriber);
        assert_panic_500(get(panicking_router(), "/boom?q=1").await).await;
        let text = String::from_utf8(logs.0.lock().unwrap().clone()).unwrap();
        assert!(text.contains("ERROR"), "{text}");
        assert!(text.contains("method=GET") && text.contains("path=/boom"), "{text}");
        assert!(!text.contains("q=1"), "the query isn't logged: {text}");
    }

    #[tokio::test]
    async fn ac_002_19_router_installs_the_panic_layer() {
        let app = app_with_extra_routes(
            "./static",
            Arc::new(kb::InMemoryKbRepository::seeded()),
            Arc::new(status::InMemoryStatusRepository::default()),
            Arc::new(auth::Auth::disabled()),
            None,
            REQUEST_TIMEOUT,
            Router::new().route("/api/test-panic", axum::routing::get(panics)),
        );
        assert_panic_500(get(app.clone(), "/api/test-panic").await).await;
        assert_eq!(get(app, "/api/health").await.status(), 200);
    }

    async fn get(app: Router, path: &str) -> Response {
        app.oneshot(Request::get(path).body(Body::empty()).unwrap()).await.unwrap()
    }

    #[tokio::test]
    async fn ac_002_10_unknown_api_paths_are_json_404_with_no_store() {
        for path in ["/api/no-such-route", "/api", "/api/", "/api/kb/articles/KB0000001/extra", "/api/tickets/new/extra"] {
            let res = get(test_app("./static"), path).await;
            assert_eq!(res.status(), 404, "{path}");
            assert_eq!(res.headers()["content-type"], "application/json", "{path}");
            assert_eq!(res.headers()["cache-control"], "no-store", "{path}");
            let body = res.into_body().collect().await.unwrap().to_bytes();
            assert_eq!(&body[..], br#"{"error":"No API route matches this path. Check the path."}"#, "{path}");
        }
    }

    #[tokio::test]
    async fn ac_002_10_unknown_api_paths_are_404_for_any_method() {
        let res = test_app("./static")
            .oneshot(Request::post("/api/no-such-route").body(Body::empty()).unwrap())
            .await
            .unwrap();
        assert_eq!(res.status(), 404);
    }

    #[tokio::test]
    async fn ac_002_10_method_mismatch_on_a_known_route_keeps_405() {
        let res = test_app("./static")
            .oneshot(Request::post("/api/health").body(Body::empty()).unwrap())
            .await
            .unwrap();
        assert_eq!(res.status(), 405);
    }

    #[tokio::test]
    async fn ac_002_10_known_api_routes_are_unchanged() {
        let res = get(test_app("./static"), "/api/health").await;
        assert_eq!(res.status(), 200);
        let body = res.into_body().collect().await.unwrap().to_bytes();
        assert_eq!(&body[..], br#"{"status":"ok"}"#);
        assert_eq!(get(test_app("./static"), "/api/kb/articles/KB0000001").await.status(), 200);
    }

    const INDEX: &str = "<!doctype html><title>HHD</title><div id=\"root\"></div>";

    /// A static directory holding `index.html`, one asset and one subdirectory, unique to `name`.
    fn static_dir(name: &str) -> String {
        let dir = std::env::temp_dir().join(format!("hhd-spa-{name}"));
        std::fs::create_dir_all(dir.join("assets")).unwrap();
        std::fs::write(dir.join("index.html"), INDEX).unwrap();
        std::fs::write(dir.join("assets/app.js"), "console.log(1)").unwrap();
        dir.to_str().unwrap().to_owned()
    }

    async fn send(app: Router, req: Request<Body>) -> (Response, String) {
        let res = app.oneshot(req).await.unwrap();
        let (parts, body) = res.into_parts();
        let bytes = body.collect().await.unwrap().to_bytes();
        (Response::from_parts(parts, Body::empty()), String::from_utf8(bytes.to_vec()).unwrap())
    }

    async fn assert_index_404(app: Router, req: Request<Body>, label: &str) {
        let (res, body) = send(app, req).await;
        assert_eq!(res.status(), 404, "{label}");
        assert_eq!(res.headers()["content-type"], "text/html; charset=utf-8", "{label}");
        assert_eq!(res.headers()["cache-control"], "no-store", "{label}");
        assert!(res.headers().get("etag").is_none() && res.headers().get("last-modified").is_none(), "{label}");
        assert_eq!(body, INDEX, "{label}");
    }

    #[tokio::test]
    async fn ac_002_10_other_unknown_paths_get_index_not_json() {
        let dir = static_dir("ac-002-10");
        for path in ["/no-such-page", "/apix", "/api-docs"] {
            assert_index_404(test_app(&dir), Request::get(path).body(Body::empty()).unwrap(), path).await;
        }
        let (res, body) = send(test_app(&dir), Request::get("/bots").body(Body::empty()).unwrap()).await;
        assert_eq!(res.status(), 200);
        assert_eq!(body, INDEX);
    }

    #[tokio::test]
    async fn ac_002_45_every_route_gets_index_with_200() {
        let dir = static_dir("ac-002-45-routes");
        let table: serde_json::Value = serde_json::from_str(include_str!("spa_cases.json")).unwrap();
        let mut paths: Vec<&str> = table["every_pattern"].as_array().unwrap().iter().map(|r| r[0].as_str().unwrap()).collect();
        paths.extend(["/KB", "/kb/", "/kb/not-a-number", "/tickets/INC123", "/bots/no-such-bot", "/kb?q=1"]);
        for path in paths {
            let (res, body) = send(test_app(&dir), Request::get(path).body(Body::empty()).unwrap()).await;
            assert_eq!(res.status(), 200, "{path}");
            assert_eq!(body, INDEX, "{path}");
            assert_ne!(res.headers().get("cache-control").map(|v| v.as_bytes()), Some(&b"no-store"[..]), "{path}");
            if path != "/" {
                // ServeFile's validators, as before this change (AC-002-4).
                assert!(res.headers().get("last-modified").is_some(), "{path}");
            }
        }
    }

    #[tokio::test]
    async fn ac_002_45_unknown_paths_get_index_with_404_and_no_store() {
        let dir = static_dir("ac-002-45-unknown");
        for path in [
            "/no-such-page/at-all",
            "/kb/KB0000001/history",
            "/ticket",
            "/built-by-bots",
            "/kb//edit",
            "/assets/index-old.js",
            "/%3Cscript%3Ealert(1)%3C%2Fscript%3E",
            "/%0d%0aSet-Cookie:x=1?q=%0d%0a",
        ] {
            let (res, body) = send(test_app(&dir), Request::get(path).body(Body::empty()).unwrap()).await;
            assert_eq!(res.status(), 404, "{path}");
            assert_eq!(res.headers()["cache-control"], "no-store", "{path}");
            assert_eq!(body, INDEX, "{path}");
            for (name, value) in res.headers() {
                // AC-002-50's headers are fixed strings (the policy names `script-src`); check they're exactly that.
                if let Some((_, fixed)) = security_headers::HEADERS.iter().find(|(n, _)| n == name) {
                    assert_eq!(value, fixed, "{path}: {name}");
                    continue;
                }
                let value = value.to_str().unwrap_or("").to_ascii_lowercase();
                assert!(!value.contains("script") && !value.contains("set-cookie"), "{path}: {name}");
            }
            assert!(res.headers().get("set-cookie").is_none(), "{path}");
        }
        assert_index_404(test_app(&dir), Request::get("/no-such-page").body(Body::empty()).unwrap(), "plain").await;
    }

    #[tokio::test]
    async fn ac_002_45_a_conditional_get_on_an_unknown_path_is_still_404() {
        let dir = static_dir("ac-002-45-conditional");
        let (first, _) = send(test_app(&dir), Request::get("/kb").body(Body::empty()).unwrap()).await;
        let last_modified = first.headers()["last-modified"].clone();
        // The same validator turns a page route into a 304, as before.
        let req = Request::get("/kb").header("if-modified-since", last_modified.clone()).body(Body::empty()).unwrap();
        assert_eq!(send(test_app(&dir), req).await.0.status(), 304);
        let req = Request::get("/no-such-page")
            .header("if-modified-since", last_modified)
            .header("if-none-match", "*")
            .header("range", "bytes=0-3")
            .body(Body::empty())
            .unwrap();
        assert_index_404(test_app(&dir), req, "conditional").await;
    }

    #[tokio::test]
    async fn ac_002_45_head_answers_like_get() {
        let dir = static_dir("ac-002-45-head");
        let (res, body) = send(test_app(&dir), Request::head("/no-such-page").body(Body::empty()).unwrap()).await;
        assert_eq!(res.status(), 404);
        assert_eq!(res.headers()["cache-control"], "no-store");
        assert_eq!(res.headers()["content-type"], "text/html; charset=utf-8");
        assert!(body.is_empty());
        let (res, body) = send(test_app(&dir), Request::head("/kb").body(Body::empty()).unwrap()).await;
        assert_eq!(res.status(), 200);
        assert!(body.is_empty());
    }

    #[tokio::test]
    async fn ac_002_45_static_files_are_unchanged_and_missing_ones_are_404() {
        let dir = static_dir("ac-002-45-files");
        let (res, body) = send(test_app(&dir), Request::get("/assets/app.js").body(Body::empty()).unwrap()).await;
        assert_eq!(res.status(), 200);
        assert_eq!(body, "console.log(1)");
        assert!(res.headers()["content-type"].to_str().unwrap().contains("javascript"));
        // A directory without its trailing slash keeps ServeDir's redirect.
        let (res, _) = send(test_app(&dir), Request::get("/assets").body(Body::empty()).unwrap()).await;
        assert!(res.status().is_redirection(), "{}", res.status());
        assert_index_404(test_app(&dir), Request::get("/assets/no-such-file.js").body(Body::empty()).unwrap(), "asset").await;
        let (res, body) = send(test_app(&dir), Request::get("/").body(Body::empty()).unwrap()).await;
        assert_eq!(res.status(), 200);
        assert_eq!(body, INDEX);
        // With no index.html, the answer is ServeFile's 404, as before, for both cases.
        let empty = std::env::temp_dir().join("hhd-spa-ac-002-45-no-index");
        std::fs::create_dir_all(&empty).unwrap();
        for path in ["/kb", "/no-such-page"] {
            let (res, body) = send(test_app(empty.to_str().unwrap()), Request::get(path).body(Body::empty()).unwrap()).await;
            assert_eq!(res.status(), 404, "{path}");
            assert!(body.is_empty(), "{path}");
        }
    }

    #[tokio::test]
    async fn ac_002_45_other_methods_are_unchanged() {
        let dir = static_dir("ac-002-45-methods");
        for path in ["/kb", "/no-such-page"] {
            let (res, _) = send(test_app(&dir), Request::post(path).body(Body::empty()).unwrap()).await;
            assert_eq!(res.status(), 405, "{path}");
        }
        let (res, _) = send(test_app(&dir), Request::get("/api/no-such-route").body(Body::empty()).unwrap()).await;
        assert_eq!(res.status(), 404);
        assert_eq!(res.headers()["content-type"], "application/json");
    }

    /// Asserts `res` carries each AC-002-50 header once, with its exact value.
    fn assert_security_headers(res: &Response, label: &str) {
        let expected = [
            ("content-security-policy", security_headers::CONTENT_SECURITY_POLICY),
            ("x-frame-options", "DENY"),
            ("x-content-type-options", "nosniff"),
            ("referrer-policy", "same-origin"),
            ("permissions-policy", "camera=(), microphone=(), geolocation=(), payment=(), usb=(), display-capture=()"),
            ("cross-origin-opener-policy", "same-origin"),
            ("cross-origin-resource-policy", "same-origin"),
        ];
        for (name, value) in expected {
            let all: Vec<_> = res.headers().get_all(name).iter().collect();
            assert_eq!(all, [value], "{label}: {name}");
        }
        assert!(res.headers().get("strict-transport-security").is_none(), "{label}");
    }

    async fn slow() -> &'static str {
        tokio::time::sleep(std::time::Duration::from_secs(5)).await;
        "late"
    }

    async fn own_nosniff() -> Response {
        let mut res = "mine".into_response();
        res.headers_mut().insert(header::X_CONTENT_TYPE_OPTIONS, HeaderValue::from_static("nosniff"));
        res
    }

    /// The production router with routes that panic, set their own `nosniff`, and stream.
    fn headers_app(dir: &str) -> Router {
        app_with_extra_routes(
            dir,
            Arc::new(kb::InMemoryKbRepository::seeded()),
            Arc::new(status::InMemoryStatusRepository::default()),
            Arc::new(auth::Auth::disabled()),
            None,
            REQUEST_TIMEOUT,
            Router::new()
                .route("/api/test-panic", axum::routing::get(panics))
                .route("/api/test-nosniff", axum::routing::get(own_nosniff)),
        )
    }

    #[tokio::test]
    async fn ac_002_50_every_kind_of_response_carries_the_headers() {
        let dir = static_dir("ac-002-50-kinds");
        let cases: Vec<(Request<Body>, u16)> = vec![
            (Request::get("/api/health").body(Body::empty()).unwrap(), 200),
            (Request::get("/api/kb/articles").body(Body::empty()).unwrap(), 200),
            (Request::get("/api/no-such-route").body(Body::empty()).unwrap(), 404),
            (Request::post("/api/health").body(Body::empty()).unwrap(), 405),
            (Request::get("/api/tickets/mine").body(Body::empty()).unwrap(), 0),
            (Request::get("/api/auth/login").body(Body::empty()).unwrap(), 0),
            (Request::get("/").body(Body::empty()).unwrap(), 200),
            (Request::get("/kb").body(Body::empty()).unwrap(), 200),
            (Request::get("/no-such-page").body(Body::empty()).unwrap(), 404),
            (Request::get("/assets/app.js").body(Body::empty()).unwrap(), 200),
            (Request::get("/assets/no-such-file.js").body(Body::empty()).unwrap(), 404),
            (Request::get("/assets").body(Body::empty()).unwrap(), 0),
            (Request::post("/kb").body(Body::empty()).unwrap(), 405),
            (Request::head("/kb").body(Body::empty()).unwrap(), 200),
        ];
        for (req, status) in cases {
            let label = format!("{} {}", req.method(), req.uri());
            let (res, _) = send(headers_app(&dir), req).await;
            if status != 0 {
                assert_eq!(res.status().as_u16(), status, "{label}");
            }
            assert_security_headers(&res, &label);
        }
        // A static file's 304 carries them too.
        let (first, _) = send(headers_app(&dir), Request::get("/assets/app.js").body(Body::empty()).unwrap()).await;
        let req = Request::get("/assets/app.js")
            .header("if-modified-since", first.headers()["last-modified"].clone())
            .body(Body::empty())
            .unwrap();
        let (res, _) = send(headers_app(&dir), req).await;
        assert_eq!(res.status(), 304);
        assert_security_headers(&res, "304");
    }

    #[tokio::test]
    async fn ac_002_50_timeouts_and_panics_carry_the_headers() {
        let (res, _) = send(headers_app("./static"), Request::get("/api/test-panic").body(Body::empty()).unwrap()).await;
        assert_eq!(res.status(), 500);
        assert_security_headers(&res, "panic");
        let app = with_layers(Router::new().route("/slow", axum::routing::get(slow)), std::time::Duration::from_millis(20));
        let (res, _) = send(app, Request::get("/slow").body(Body::empty()).unwrap()).await;
        assert_eq!(res.status(), 408);
        assert_security_headers(&res, "timeout");
    }

    #[tokio::test]
    async fn ac_002_50_a_route_that_sets_nosniff_keeps_one() {
        let (res, body) = send(headers_app("./static"), Request::get("/api/test-nosniff").body(Body::empty()).unwrap()).await;
        assert_eq!(res.status(), 200);
        assert_eq!(body, "mine");
        assert_eq!(res.headers().get_all(header::X_CONTENT_TYPE_OPTIONS).iter().count(), 1);
        assert_security_headers(&res, "own nosniff");
    }

    #[tokio::test]
    async fn ac_002_50_status_body_and_cache_headers_are_unchanged() {
        let dir = static_dir("ac-002-50-unchanged");
        let (res, body) = send(headers_app(&dir), Request::get("/api/health").body(Body::empty()).unwrap()).await;
        assert_eq!((res.status().as_u16(), body.as_str()), (200, r#"{"status":"ok"}"#));
        assert_eq!(res.headers()["content-type"], "application/json");
        let (res, body) = send(headers_app(&dir), Request::get("/api/no-such-route").body(Body::empty()).unwrap()).await;
        assert_eq!(res.status(), 404);
        assert_eq!(res.headers()["cache-control"], "no-store");
        assert_eq!(body, r#"{"error":"No API route matches this path. Check the path."}"#);
        let (res, body) = send(headers_app(&dir), Request::get("/kb").body(Body::empty()).unwrap()).await;
        assert_eq!((res.status().as_u16(), body.as_str()), (200, INDEX));
        assert!(res.headers().get("last-modified").is_some());
        assert_ne!(res.headers().get("cache-control").map(|v| v.as_bytes()), Some(&b"no-store"[..]));
        let (res, body) = send(headers_app(&dir), Request::get("/no-such-page").body(Body::empty()).unwrap()).await;
        assert_eq!((res.status().as_u16(), body.as_str()), (404, INDEX));
        assert_eq!(res.headers()["content-type"], "text/html; charset=utf-8");
        assert_eq!(res.headers()["cache-control"], "no-store");
        let (res, body) = send(headers_app(&dir), Request::get("/assets/app.js").body(Body::empty()).unwrap()).await;
        assert_eq!((res.status().as_u16(), body.as_str()), (200, "console.log(1)"));
        assert!(res.headers()["content-type"].to_str().unwrap().contains("javascript"));
        let (res, _) = send(headers_app(&dir), Request::get("/api/test-panic").body(Body::empty()).unwrap()).await;
        assert_eq!(res.headers()["cache-control"], "no-store");
        assert_eq!(res.headers()["content-type"], "application/json");
    }

    const IMMUTABLE: &str = "public, max-age=31536000, immutable";

    /// `static_dir` plus a root `theme-init.js`, like `apps/web/public/`'s.
    fn cache_dir(name: &str) -> String {
        let dir = static_dir(name);
        std::fs::write(format!("{dir}/theme-init.js"), "document.documentElement.dataset.theme='light'").unwrap();
        dir
    }

    /// Asserts `res` has exactly one `Cache-Control`, equal to `value`.
    fn assert_cache(res: &Response, value: &str, label: &str) {
        let all: Vec<_> = res.headers().get_all("cache-control").iter().collect();
        assert_eq!(all, [value], "{label}");
    }

    #[tokio::test]
    async fn ac_002_69_assets_are_immutable() {
        let dir = cache_dir("ac-002-69-assets");
        let (res, body) = send(headers_app(&dir), Request::get("/assets/app.js").body(Body::empty()).unwrap()).await;
        assert_eq!((res.status().as_u16(), body.as_str()), (200, "console.log(1)"));
        assert_cache(&res, IMMUTABLE, "GET");
        assert!(res.headers().get("last-modified").is_some());
        let (res, body) = send(headers_app(&dir), Request::head("/assets/app.js").body(Body::empty()).unwrap()).await;
        assert_eq!(res.status(), 200);
        assert!(body.is_empty());
        assert_cache(&res, IMMUTABLE, "HEAD");
    }

    #[tokio::test]
    async fn ac_002_69_index_html_revalidates_at_every_path() {
        let dir = cache_dir("ac-002-69-index");
        for path in ["/", "/index.html", "/kb", "/kb/KB0000001", "/status", "/KB", "/kb/"] {
            for req in [Request::get(path), Request::head(path)] {
                let (res, _) = send(headers_app(&dir), req.body(Body::empty()).unwrap()).await;
                assert_eq!(res.status(), 200, "{path}");
                assert_cache(&res, "no-cache", path);
                assert!(res.headers().get("last-modified").is_some(), "{path}");
            }
        }
    }

    #[tokio::test]
    async fn ac_002_69_other_files_revalidate() {
        let dir = cache_dir("ac-002-69-other");
        let (res, body) = send(headers_app(&dir), Request::get("/theme-init.js").body(Body::empty()).unwrap()).await;
        assert_eq!(res.status(), 200);
        assert!(body.contains("dataset.theme"));
        assert_cache(&res, "no-cache", "theme-init.js");
        assert!(res.headers().get("last-modified").is_some());
        // A percent-encoded path to an asset takes the safe answer.
        let (res, _) = send(headers_app(&dir), Request::get("/%61ssets/app.js").body(Body::empty()).unwrap()).await;
        if res.status() == 200 {
            assert_cache(&res, "no-cache", "%61ssets");
        }
    }

    #[tokio::test]
    async fn ac_002_69_304_and_206_keep_the_header() {
        let dir = cache_dir("ac-002-69-304");
        for (path, value) in [("/kb", "no-cache"), ("/", "no-cache"), ("/theme-init.js", "no-cache"), ("/assets/app.js", IMMUTABLE)] {
            let (first, _) = send(headers_app(&dir), Request::get(path).body(Body::empty()).unwrap()).await;
            let req = Request::get(path)
                .header("if-modified-since", first.headers()["last-modified"].clone())
                .body(Body::empty())
                .unwrap();
            let (res, _) = send(headers_app(&dir), req).await;
            assert_eq!(res.status(), 304, "{path}");
            assert_cache(&res, value, path);
        }
        for (path, value) in [("/assets/app.js", IMMUTABLE), ("/kb", "no-cache")] {
            let req = Request::get(path).header("range", "bytes=0-6").body(Body::empty()).unwrap();
            let (res, _) = send(headers_app(&dir), req).await;
            assert_eq!(res.status(), 206, "{path}");
            assert_cache(&res, value, path);
        }
    }

    #[tokio::test]
    async fn ac_002_69_api_answers_and_404s_are_unchanged() {
        let dir = cache_dir("ac-002-69-unchanged");
        let (res, _) = send(headers_app(&dir), Request::get("/api/health").body(Body::empty()).unwrap()).await;
        assert_eq!(res.status(), 200);
        assert!(res.headers().get("cache-control").is_none());
        let (res, _) = send(headers_app(&dir), Request::get("/api/no-such-route").body(Body::empty()).unwrap()).await;
        assert_eq!(res.status(), 404);
        assert_cache(&res, "no-store", "/api/no-such-route");
        let (res, _) = send(headers_app(&dir), Request::get("/api/assets/x.js").body(Body::empty()).unwrap()).await;
        assert_cache(&res, "no-store", "/api/assets/x.js");
        for path in ["/no-such-page", "/assets/no-such-file.js"] {
            let (res, _) = send(headers_app(&dir), Request::get(path).body(Body::empty()).unwrap()).await;
            assert_eq!(res.status(), 404, "{path}");
            assert_cache(&res, "no-store", path);
        }
        let (res, _) = send(headers_app(&dir), Request::get("/assets").body(Body::empty()).unwrap()).await;
        assert!(res.status().is_redirection(), "{}", res.status());
        assert!(res.headers().get("cache-control").is_none());
        let (res, _) = send(headers_app(&dir), Request::post("/kb").body(Body::empty()).unwrap()).await;
        assert_eq!(res.status(), 405);
        assert!(res.headers().get("cache-control").is_none());
    }

    #[tokio::test]
    async fn ac_002_69_security_headers_are_unchanged() {
        let dir = cache_dir("ac-002-69-security");
        for path in ["/", "/kb", "/theme-init.js", "/assets/app.js"] {
            let (res, _) = send(headers_app(&dir), Request::get(path).body(Body::empty()).unwrap()).await;
            assert_eq!(res.status(), 200, "{path}");
            assert_security_headers(&res, path);
        }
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
    async fn ac_005_4_status_route_is_mounted() {
        let res = test_app("./static")
            .oneshot(Request::get("/api/status").body(Body::empty()).unwrap())
            .await
            .unwrap();
        assert_eq!(res.status(), 200);
        assert_eq!(res.headers()["content-type"], "application/json");
        assert_eq!(res.headers()["cache-control"], "no-store");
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
    fn ac_001_34_default_request_timeout_is_10_seconds() {
        assert_eq!(REQUEST_TIMEOUT, std::time::Duration::from_secs(10));
        assert_eq!(request_timeout(None), REQUEST_TIMEOUT);
        assert_eq!(request_timeout(Some("250".into())), std::time::Duration::from_millis(250));
        for bad in ["", "0", "-1", "ten", "1.5"] {
            assert_eq!(request_timeout(Some(bad.into())), REQUEST_TIMEOUT, "{bad:?}");
        }
    }

    /// Serves the app on a real socket with a short timeout, sends `request`, then leaves the connection open.
    async fn raw_exchange(request: &'static [u8], timeout: std::time::Duration) -> (String, std::time::Duration) {
        use tokio::io::{AsyncReadExt, AsyncWriteExt};
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let kb_repo = Arc::new(kb::InMemoryKbRepository::seeded());
        let status_repo = Arc::new(status::InMemoryStatusRepository::default());
        let app = app_with_timeout("./static", kb_repo, status_repo, Arc::new(auth::Auth::disabled()), None, timeout);
        tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
        let mut conn = tokio::net::TcpStream::connect(addr).await.unwrap();
        let started = std::time::Instant::now();
        conn.write_all(request).await.unwrap();
        // Read only the response head and body we expect; the client never sends the rest.
        let mut buf = vec![0u8; 4096];
        let mut read = 0;
        let res = tokio::time::timeout(std::time::Duration::from_secs(5), async {
            loop {
                let n = conn.read(&mut buf[read..]).await.unwrap();
                read += n;
                let text = String::from_utf8_lossy(&buf[..read]);
                if n == 0 || text.ends_with('}') {
                    break;
                }
            }
        })
        .await;
        assert!(res.is_ok(), "no response within 5 seconds: {}", String::from_utf8_lossy(&buf[..read]));
        (String::from_utf8_lossy(&buf[..read]).into_owned(), started.elapsed())
    }

    fn assert_408_json(response: &str) {
        assert!(response.starts_with("HTTP/1.1 408"), "{response}");
        assert!(response.to_ascii_lowercase().contains("content-type: application/json"), "{response}");
        let body = response.split("\r\n\r\n").nth(1).unwrap();
        let v: serde_json::Value = serde_json::from_str(body).unwrap();
        let obj = v.as_object().unwrap();
        assert_eq!(obj.len(), 1, "{v}");
        assert!(!obj["error"].as_str().unwrap().is_empty());
    }

    #[tokio::test]
    async fn ac_001_34_slow_request_body_times_out_with_408_json() {
        // Promises 16 bytes of feedback, sends 2, then stalls.
        let request = b"POST /api/kb/articles/KB0000001/feedback HTTP/1.1\r\nHost: x\r\n\
Content-Type: application/json\r\nContent-Length: 16\r\n\r\n{\"";
        let (response, took) = raw_exchange(request, std::time::Duration::from_millis(300)).await;
        assert_408_json(&response);
        assert!(took >= std::time::Duration::from_millis(300), "{took:?}");
    }

    #[tokio::test]
    async fn ac_001_34_fast_requests_are_not_timed_out() {
        let request = b"GET /api/health HTTP/1.1\r\nHost: x\r\n\r\n";
        let (response, _) = raw_exchange(request, std::time::Duration::from_millis(300)).await;
        assert!(response.starts_with("HTTP/1.1 200"), "{response}");
    }

    #[test]
    fn ac_006_51_demo_content_values() {
        assert_eq!(demo_content(Some("seed")), Ok(true));
        assert_eq!(demo_content(None), Ok(false), "unset");
        assert_eq!(demo_content(Some("")), Ok(false), "empty");
        for bad in ["SEED", "seeded", " seed", "on", "true"] {
            let err = demo_content(Some(bad)).unwrap_err();
            assert!(err.contains("DEMO_CONTENT"), "{err}");
        }
    }

    #[test]
    fn ac_009_35_main_spawns_the_purger() {
        let main = include_str!("main.rs");
        let body = &main[main.find("async fn main()").unwrap()..];
        let pruner = body.find("chat::spawn_pruner(pool.clone());").unwrap();
        let purger = body.find("moderation::retention::spawn_purger(pool.clone());").expect("main spawns the purger");
        let migrated = body.find("\"database migrated\"").unwrap();
        assert!(migrated < purger && pruner < purger, "the purger starts after migrations, next to the chat pruner");
    }

    #[test]
    fn ac_006_57_seed_generator_values() {
        use tickets::generator::seed_generator;
        assert_eq!(seed_generator(Some("on"), Some("fake")), Ok(true));
        assert_eq!(seed_generator(Some("on"), Some("openrouter")), Ok(true));
        assert_eq!(seed_generator(None, None), Ok(false), "unset");
        assert_eq!(seed_generator(Some(""), Some("fake")), Ok(false), "empty");
        for bad in ["ON", "true", "1", " on", "off", "yes"] {
            let err = seed_generator(Some(bad), Some("fake")).unwrap_err();
            assert!(err.contains("SEED_GENERATOR"), "{err}");
        }
        for backend in [None, Some(""), Some("  ")] {
            let err = seed_generator(Some("on"), backend).unwrap_err();
            assert!(err.contains("LLM_BACKEND"), "{err}");
        }
    }

    #[test]
    fn ac_006_57_main_spawns_the_generator_after_the_purger() {
        let main = include_str!("main.rs");
        let body = &main[main.find("async fn main()").unwrap()..];
        let check = body.find("tickets::generator::seed_generator(").unwrap();
        let bind = body.find("TcpListener::bind").unwrap();
        let purger = body.find("moderation::retention::spawn_purger(pool.clone());").unwrap();
        let spawn = body.find("tickets::generator::spawn_generator(").expect("main spawns the generator");
        assert!(check < bind && purger < spawn && spawn < bind, "checked before binding, spawned after the purger");
        assert!(body.contains("\"SEED_GENERATOR is not set, so the seed generator is off\""));
    }

    #[test]
    fn ac_006_57_compose_passes_it_through_off() {
        let compose = std::fs::read_to_string(concat!(env!("CARGO_MANIFEST_DIR"), "/../../compose.yaml")).unwrap();
        assert!(compose.contains("SEED_GENERATOR: ${SEED_GENERATOR:-}"), "compose.yaml passes SEED_GENERATOR through, off by default");
    }

    #[test]
    fn ac_006_51_compose_seeds_demo_content() {
        let compose = std::fs::read_to_string(concat!(env!("CARGO_MANIFEST_DIR"), "/../../compose.yaml")).unwrap();
        assert!(compose.contains("DEMO_CONTENT: seed"), "compose.yaml seeds the demo tickets");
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
                let res = app("./static", Arc::new(kb::PgKbRepository::new(pool)), Arc::new(auth::Auth::disabled()))
                    .oneshot(Request::get("/api/kb/articles").body(Body::empty()).unwrap())
                    .await
                    .unwrap();
                assert_eq!(res.status(), 200);
            })
            .await
    }
}
