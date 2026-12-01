//! The status checker (SPEC-005, CHG-008). It plays the external monitor: every 60 seconds it probes each
//! service in `config/status-services.json` over HTTP, from outside the app container, and inserts one
//! `status_check` row per probe as `hhd_checker`, a role that can only insert there (AC-005-1).

use std::{
    process::ExitCode,
    time::{Duration, Instant},
};

use serde::Deserialize;
use sqlx::postgres::{PgPool, PgPoolOptions};

/// The services to probe, shared with the API (AC-005-2).
const CONFIG_JSON: &str = include_str!("../../../config/status-services.json");
/// Time between probe rounds (AC-005-1).
pub const INTERVAL: Duration = Duration::from_secs(60);
/// A probe that hasn't succeeded within this long has failed (AC-005-3).
pub const PROBE_TIMEOUT: Duration = Duration::from_secs(5);

#[derive(Debug, Clone, Deserialize)]
pub struct Service {
    pub key: String,
    pub url: String,
    pub success: Vec<u16>,
}

#[derive(Deserialize)]
struct ConfigFile {
    services: Vec<Service>,
}

pub fn services() -> Vec<Service> {
    serde_json::from_str::<ConfigFile>(CONFIG_JSON).expect("config/status-services.json is valid").services
}

/// One probe's result (AC-005-1).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Probe {
    pub ok: bool,
    pub latency_ms: i32,
}

/// A client that doesn't follow redirects, so a probe sees the status code the service actually answered.
pub fn client() -> reqwest::Client {
    reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .user_agent("hhd-checker")
        .build()
        .expect("HTTP client")
}

/// GETs `base` + the service's URL. It succeeds only if the status code is one of the service's success codes
/// and the response, body included, arrives within `timeout` (AC-005-3).
pub async fn probe(client: &reqwest::Client, base: &str, service: &Service, timeout: Duration) -> Probe {
    let url = format!("{}{}", base.trim_end_matches('/'), service.url);
    let started = Instant::now();
    let attempt = async {
        let res = client.get(&url).send().await?;
        let status = res.status().as_u16();
        res.bytes().await?;
        Ok::<_, reqwest::Error>(service.success.contains(&status))
    };
    let ok = matches!(tokio::time::timeout(timeout, attempt).await, Ok(Ok(true)));
    let latency_ms = i32::try_from(started.elapsed().as_millis()).unwrap_or(i32::MAX);
    Probe { ok, latency_ms }
}

/// The longest the checker waits for the app to start before its first round: one interval.
pub const STARTUP_WAIT: Duration = INTERVAL;

/// Waits until `base` answers HTTP at all (any status code), polling every `every`, for up to `limit`. Returns
/// whether it answered. Compose starts the checker as soon as the app's container starts, before the app has
/// migrated and is listening; probing then would record a failure for every service on each fresh start.
/// After `limit` the checker probes anyway, so an app that never starts is still recorded as down.
pub async fn wait_for_app(client: &reqwest::Client, base: &str, limit: Duration, every: Duration) -> bool {
    let deadline = Instant::now() + limit;
    loop {
        let left = deadline.saturating_duration_since(Instant::now());
        if let Ok(Ok(_)) = tokio::time::timeout(left.min(PROBE_TIMEOUT), client.get(base).send()).await {
            return true;
        }
        let left = deadline.saturating_duration_since(Instant::now());
        if left.is_zero() {
            return false;
        }
        tokio::time::sleep(every.min(left)).await;
    }
}

/// Inserts one result. The database sets the time.
pub async fn record(pool: &PgPool, key: &str, probe: Probe) -> Result<(), sqlx::Error> {
    sqlx::query("INSERT INTO status_check (service_key, ok, latency_ms) VALUES ($1, $2, $3)")
        .bind(key)
        .bind(probe.ok)
        .bind(probe.latency_ms)
        .execute(pool)
        .await
        .map(|_| ())
}

/// Probes every service at once, then records each result. A failed insert is logged and skipped; the next
/// round tries again.
pub async fn round(client: &reqwest::Client, pool: &PgPool, base: &str, services: &[Service]) {
    let probes: Vec<_> = services
        .iter()
        .cloned()
        .map(|service| {
            let (client, base) = (client.clone(), base.to_owned());
            tokio::spawn(async move { probe(&client, &base, &service, PROBE_TIMEOUT).await })
        })
        .collect();
    for (service, handle) in services.iter().zip(probes) {
        let result = handle.await.unwrap_or(Probe { ok: false, latency_ms: 0 });
        match record(pool, &service.key, result).await {
            Ok(()) => log("info", &format!("{} ok={} latency_ms={}", service.key, result.ok, result.latency_ms)),
            Err(e) => log("error", &format!("couldn't record {}: {e}", service.key)),
        }
    }
}

fn log(level: &str, message: &str) {
    println!("{}", serde_json::json!({ "level": level, "target": "hhd_checker", "message": message }));
}

/// A required, non-blank environment variable.
fn required(name: &str) -> Result<String, String> {
    std::env::var(name).ok().filter(|v| !v.trim().is_empty()).ok_or_else(|| format!("{name} is not set"))
}

/// Ctrl+C, or SIGTERM from `docker stop`.
async fn shutdown() {
    let mut term = tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate()).expect("SIGTERM handler");
    tokio::select! {
        _ = tokio::signal::ctrl_c() => {}
        _ = term.recv() => {}
    }
}

#[tokio::main]
async fn main() -> ExitCode {
    let (base, url) = match (required("CHECK_BASE_URL"), required("DATABASE_URL")) {
        (Ok(base), Ok(url)) => (base, url),
        (Err(e), _) | (_, Err(e)) => {
            log("error", &format!("startup failed: {e}"));
            return ExitCode::FAILURE;
        }
    };
    // Lazy, so the checker keeps running while the database or the app's migrations aren't ready yet.
    let pool = match PgPoolOptions::new().max_connections(2).acquire_timeout(PROBE_TIMEOUT).connect_lazy(&url) {
        Ok(pool) => pool,
        Err(e) => {
            log("error", &format!("startup failed: DATABASE_URL is invalid: {e}"));
            return ExitCode::FAILURE;
        }
    };
    let services = services();
    let client = client();
    log("info", &format!("probing {} services at {base} every {}s", services.len(), INTERVAL.as_secs()));
    let work = async {
        if !wait_for_app(&client, &base, STARTUP_WAIT, Duration::from_secs(1)).await {
            log("warn", &format!("{base} didn't answer within {}s; probing anyway", STARTUP_WAIT.as_secs()));
        }
        let mut ticks = tokio::time::interval(INTERVAL);
        ticks.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
        loop {
            ticks.tick().await;
            round(&client, &pool, &base, &services).await;
        }
    };
    tokio::select! {
        () = work => ExitCode::SUCCESS,
        () = shutdown() => ExitCode::SUCCESS,
    }
}

#[cfg(test)]
mod tests;
