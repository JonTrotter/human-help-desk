//! Status page API (SPEC-005, CHG-008): `GET /api/status`, computed from the checker's `status_check` rows.
//! Nothing here writes. States, uptime and incidents are all derived on read (AC-005-4, AC-005-5).

use std::{
    collections::HashMap,
    fmt,
    future::Future,
    sync::{Arc, LazyLock},
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};

use axum::{
    extract::State,
    http::{header, HeaderValue, StatusCode},
    response::{IntoResponse, Response},
    routing::get,
    Json, Router,
};
use serde::{Deserialize, Serialize};
use sqlx::postgres::PgPool;
use tokio::sync::Mutex;

/// The monitored services, shared with the checker (AC-005-2).
pub const CONFIG_JSON: &str = include_str!("../../../config/status-services.json");

/// Days in the uptime bar (AC-005-4).
pub const UPTIME_DAYS: i64 = 90;
/// How far back derived incidents go (AC-005-5).
pub const INCIDENT_DAYS: i64 = 30;
/// Consecutive failures that make an outage, and consecutive successes that resolve it.
pub const RUN: usize = 3;

const DAY_MS: i64 = 86_400_000;

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ServiceConfig {
    pub key: String,
    pub name: String,
    /// Read by the checker; the API only checks it in tests.
    #[cfg_attr(not(test), allow(dead_code))]
    pub url: String,
    #[cfg_attr(not(test), allow(dead_code))]
    pub success: Vec<u16>,
    pub incident_title: String,
}

#[derive(Deserialize)]
struct ConfigFile {
    services: Vec<ServiceConfig>,
}

/// The parsed config. The file is embedded at build time and covered by tests, so a bad file never ships.
pub fn services() -> &'static [ServiceConfig] {
    static SERVICES: LazyLock<Vec<ServiceConfig>> = LazyLock::new(|| {
        serde_json::from_str::<ConfigFile>(CONFIG_JSON).expect("config/status-services.json is valid").services
    });
    &SERVICES
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum ServiceState {
    Operational,
    Degraded,
    Outage,
}

/// The state from a service's most recent checks, newest first (AC-005-4). Only the first 3 count.
pub fn state_of(recent_ok: &[bool]) -> ServiceState {
    let last = &recent_ok[..recent_ok.len().min(RUN)];
    if last.len() == RUN && last.iter().all(|ok| !ok) {
        ServiceState::Outage
    } else if last.iter().any(|ok| !ok) {
        ServiceState::Degraded
    } else {
        ServiceState::Operational
    }
}

/// A run of consecutive checks with the same result, oldest first. Times are Unix milliseconds.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Run {
    pub ok: bool,
    pub started_ms: i64,
    /// The time of the run's third check, if it has one.
    pub third_ms: Option<i64>,
    pub len: i64,
}

/// An outage: it starts at the first failure of a run of 3 or more failures and is resolved by the third of
/// 3 consecutive successes (AC-005-5). `None` means it's still active.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Window {
    pub started_ms: i64,
    pub resolved_ms: Option<i64>,
}

/// Outage windows from one service's runs, oldest first.
pub fn outage_windows(runs: &[Run]) -> Vec<Window> {
    let mut windows = Vec::new();
    let mut open: Option<i64> = None;
    for run in runs {
        match (open, run.ok) {
            (None, false) if run.len >= RUN as i64 => open = Some(run.started_ms),
            (Some(started_ms), true) if run.len >= RUN as i64 => {
                windows.push(Window { started_ms, resolved_ms: run.third_ms });
                open = None;
            }
            _ => {}
        }
    }
    if let Some(started_ms) = open {
        windows.push(Window { started_ms, resolved_ms: None });
    }
    windows
}

/// What the repository loads for one service.
#[derive(Debug, Clone, Default)]
pub struct ServiceData {
    /// The latest checks, newest first, at most 3: (time, ok).
    pub recent: Vec<(i64, bool)>,
    /// Checks per UTC day (days since the Unix epoch): (day, ok count, total count).
    pub days: Vec<(i64, i64, i64)>,
    /// Runs over the last 30 days, oldest first.
    pub runs: Vec<Run>,
}

#[derive(Debug, Clone)]
pub struct SeededIncident {
    pub service_key: String,
    pub title: String,
    pub started_ms: i64,
    pub resolved_ms: i64,
}

#[derive(Debug, Clone, Default)]
pub struct StatusData {
    pub services: HashMap<String, ServiceData>,
    pub seeded: Vec<SeededIncident>,
}

#[derive(Debug)]
pub struct RepoError(String);

impl fmt::Display for RepoError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.0)
    }
}

impl From<sqlx::Error> for RepoError {
    fn from(e: sqlx::Error) -> Self {
        Self(e.to_string())
    }
}

/// Read-only storage seam for the status page.
pub trait StatusRepository: Send + Sync + 'static {
    /// Everything `build` needs for `keys`, as of `now_ms`.
    fn load(&self, keys: &[String], now_ms: i64) -> impl Future<Output = Result<StatusData, RepoError>> + Send;
}

pub struct PgStatusRepository {
    pool: PgPool,
}

impl PgStatusRepository {
    pub fn new(pool: PgPool) -> Self {
        Self { pool }
    }
}

const MS: &str = "(extract(epoch FROM {}) * 1000)::int8";

fn ms(column: &str) -> String {
    MS.replace("{}", column)
}

impl StatusRepository for PgStatusRepository {
    async fn load(&self, keys: &[String], now_ms: i64) -> Result<StatusData, RepoError> {
        let mut data = StatusData::default();
        let since_days = (now_ms.div_euclid(DAY_MS) - (UPTIME_DAYS - 1)) * DAY_MS;
        let since_runs = now_ms - INCIDENT_DAYS * DAY_MS;

        let recent: Vec<(String, i64, bool)> = sqlx::query_as(&format!(
            "SELECT k, {}, c.ok FROM unnest($1::text[]) AS k CROSS JOIN LATERAL (
                 SELECT checked_at, ok FROM status_check WHERE service_key = k ORDER BY checked_at DESC LIMIT 3
             ) c ORDER BY k, c.checked_at DESC",
            ms("c.checked_at")
        ))
        .bind(keys)
        .fetch_all(&self.pool)
        .await?;
        for (key, at, ok) in recent {
            data.services.entry(key).or_default().recent.push((at, ok));
        }

        let days: Vec<(String, i64, i64, i64)> = sqlx::query_as(
            "SELECT service_key, floor(extract(epoch FROM checked_at) / 86400)::int8 AS day,
                    count(*) FILTER (WHERE ok), count(*)
             FROM status_check
             WHERE service_key = ANY($1) AND checked_at >= to_timestamp($2::float8 / 1000)
             GROUP BY 1, 2 ORDER BY 1, 2",
        )
        .bind(keys)
        .bind(since_days)
        .fetch_all(&self.pool)
        .await?;
        for (key, day, ok, total) in days {
            data.services.entry(key).or_default().days.push((day, ok, total));
        }

        // Gaps and islands: consecutive checks with the same result share (row number - row number per result).
        let runs: Vec<(String, bool, i64, Option<i64>, i64)> = sqlx::query_as(&format!(
            "WITH c AS (
                 SELECT service_key, checked_at, ok,
                        row_number() OVER (PARTITION BY service_key ORDER BY checked_at)
                      - row_number() OVER (PARTITION BY service_key, ok ORDER BY checked_at) AS grp
                 FROM status_check
                 WHERE service_key = ANY($1) AND checked_at >= to_timestamp($2::float8 / 1000)
             )
             SELECT service_key, ok, {}, {}, count(*)
             FROM c GROUP BY service_key, ok, grp ORDER BY service_key, min(checked_at)",
            ms("min(checked_at)"),
            ms("(array_agg(checked_at ORDER BY checked_at))[3]")
        ))
        .bind(keys)
        .bind(since_runs)
        .fetch_all(&self.pool)
        .await?;
        for (key, ok, started_ms, third_ms, len) in runs {
            data.services.entry(key).or_default().runs.push(Run { ok, started_ms, third_ms, len });
        }

        let seeded: Vec<(String, String, i64, i64)> = sqlx::query_as(&format!(
            "SELECT service_key, title, {}, {} FROM status_incident ORDER BY started DESC",
            ms("started"),
            ms("resolved")
        ))
        .fetch_all(&self.pool)
        .await?;
        data.seeded = seeded
            .into_iter()
            .map(|(service_key, title, started_ms, resolved_ms)| SeededIncident { service_key, title, started_ms, resolved_ms })
            .collect();
        Ok(data)
    }
}

/// A fixed set of data, for handler tests.
#[cfg(test)]
#[derive(Default)]
pub struct InMemoryStatusRepository {
    pub data: StatusData,
    pub fail: bool,
    /// How long each load takes, so tests can overlap requests.
    pub delay_ms: u64,
    /// How many times `load` ran.
    pub loads: std::sync::atomic::AtomicUsize,
}

#[cfg(test)]
impl StatusRepository for InMemoryStatusRepository {
    async fn load(&self, _keys: &[String], _now_ms: i64) -> Result<StatusData, RepoError> {
        self.loads.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
        if self.delay_ms > 0 {
            tokio::time::sleep(std::time::Duration::from_millis(self.delay_ms)).await;
        }
        if self.fail {
            return Err(RepoError("database unreachable".into()));
        }
        Ok(self.data.clone())
    }
}

#[derive(Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct UptimeDay {
    /// `YYYY-MM-DD`, UTC.
    pub date: String,
    /// `null` when the day has no checks.
    pub percent: Option<f64>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ServiceDto {
    pub key: String,
    pub name: String,
    pub state: ServiceState,
    pub last_checked_at: Option<String>,
    /// Over all checks in the 90 days, `null` without any.
    pub uptime_percent: Option<f64>,
    /// 90 days, oldest first, ending today (UTC).
    pub uptime: Vec<UptimeDay>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ActiveIncidentDto {
    pub service_key: String,
    pub service_name: String,
    pub title: String,
    pub started_at: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PastIncidentDto {
    pub service_key: String,
    pub title: String,
    pub started_at: String,
    pub resolved_at: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StatusDto {
    pub overall: ServiceState,
    pub services: Vec<ServiceDto>,
    pub active_incidents: Vec<ActiveIncidentDto>,
    pub past_incidents: Vec<PastIncidentDto>,
}

/// Rounds down to 2 decimals, so 99.999% shows as 99.99%, never 100%.
fn percent(ok: i64, total: i64) -> Option<f64> {
    (total > 0).then(|| ((ok as f64) * 10_000.0 / (total as f64)).floor() / 100.0)
}

/// Unix milliseconds as RFC 3339 UTC, to the second.
pub fn iso(ms: i64) -> String {
    let secs = ms.div_euclid(1000);
    let (y, m, d) = civil(secs.div_euclid(86_400));
    let t = secs.rem_euclid(86_400);
    format!("{y:04}-{m:02}-{d:02}T{:02}:{:02}:{:02}Z", t / 3600, t % 3600 / 60, t % 60)
}

/// Days since the epoch as `YYYY-MM-DD`.
pub fn date(day: i64) -> String {
    let (y, m, d) = civil(day);
    format!("{y:04}-{m:02}-{d:02}")
}

/// Howard Hinnant's `civil_from_days`.
fn civil(days: i64) -> (i64, i64, i64) {
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    (yoe + era * 400 + i64::from(m <= 2), m, d)
}

/// The response, from config and loaded data (AC-005-4, AC-005-5, AC-005-6).
pub fn build(config: &[ServiceConfig], data: &StatusData, now_ms: i64) -> StatusDto {
    let today = now_ms.div_euclid(DAY_MS);
    let empty = ServiceData::default();
    let mut services = Vec::with_capacity(config.len());
    let mut active_incidents = Vec::new();
    let mut past: Vec<(i64, PastIncidentDto)> = Vec::new();

    for svc in config {
        let d = data.services.get(&svc.key).unwrap_or(&empty);
        let recent_ok: Vec<bool> = d.recent.iter().map(|(_, ok)| *ok).collect();
        let per_day: HashMap<i64, (i64, i64)> = d.days.iter().map(|&(day, ok, total)| (day, (ok, total))).collect();
        let uptime = (today - (UPTIME_DAYS - 1)..=today)
            .map(|day| UptimeDay {
                date: date(day),
                percent: per_day.get(&day).and_then(|&(ok, total)| percent(ok, total)),
            })
            .collect();
        let (ok, total) = (today - (UPTIME_DAYS - 1)..=today)
            .filter_map(|day| per_day.get(&day))
            .fold((0, 0), |(a, b), &(ok, total)| (a + ok, b + total));
        services.push(ServiceDto {
            key: svc.key.clone(),
            name: svc.name.clone(),
            state: state_of(&recent_ok),
            last_checked_at: d.recent.first().map(|(at, _)| iso(*at)),
            uptime_percent: percent(ok, total),
            uptime,
        });

        for w in outage_windows(&d.runs) {
            match w.resolved_ms {
                None => active_incidents.push(ActiveIncidentDto {
                    service_key: svc.key.clone(),
                    service_name: svc.name.clone(),
                    title: svc.incident_title.clone(),
                    started_at: iso(w.started_ms),
                }),
                Some(resolved_ms) => past.push((
                    w.started_ms,
                    PastIncidentDto {
                        service_key: svc.key.clone(),
                        title: svc.incident_title.clone(),
                        started_at: iso(w.started_ms),
                        resolved_at: iso(resolved_ms),
                    },
                )),
            }
        }
    }

    past.extend(data.seeded.iter().map(|s| {
        (
            s.started_ms,
            PastIncidentDto {
                service_key: s.service_key.clone(),
                title: s.title.clone(),
                started_at: iso(s.started_ms),
                resolved_at: iso(s.resolved_ms),
            },
        )
    }));
    past.sort_by_key(|p| std::cmp::Reverse(p.0));

    StatusDto {
        overall: services.iter().map(|s| s.state).max().unwrap_or(ServiceState::Operational),
        services,
        active_incidents,
        past_incidents: past.into_iter().map(|(_, p)| p).collect(),
    }
}

#[derive(Serialize)]
struct ApiError {
    error: &'static str,
}

fn now_ms() -> i64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_millis() as i64)
}

/// How long a built response is reused. Checks land once a minute, so 30 s keeps the page fresh while
/// any number of anonymous requests cost at most one load per window (security review on PR #43).
pub const CACHE_TTL: Duration = Duration::from_secs(30);

/// The repository plus a single-flight, short-TTL cache of the last good response.
/// Failures aren't cached, so Retry reaches the database again.
struct StatusState<S> {
    repo: Arc<S>,
    cache: Mutex<Option<(Instant, Arc<StatusDto>)>>,
}

impl<S: StatusRepository> StatusState<S> {
    async fn dto(&self) -> Result<Arc<StatusDto>, RepoError> {
        // Holding the lock across the load makes concurrent callers wait for one query, not start their own.
        let mut cache = self.cache.lock().await;
        if let Some((at, dto)) = cache.as_ref() {
            if at.elapsed() < CACHE_TTL {
                return Ok(dto.clone());
            }
        }
        let config = services();
        let keys: Vec<String> = config.iter().map(|s| s.key.clone()).collect();
        let now = now_ms();
        let dto = Arc::new(build(config, &self.repo.load(&keys, now).await?, now));
        *cache = Some((Instant::now(), dto.clone()));
        Ok(dto)
    }
}

async fn get_status<S: StatusRepository>(State(state): State<Arc<StatusState<S>>>) -> Response {
    let mut res = match state.dto().await {
        Ok(dto) => Json(&*dto).into_response(),
        Err(e) => {
            tracing::error!(error = %e, "status query failed");
            let error = "The status page can't reach its records right now. Try again in a minute.";
            (StatusCode::SERVICE_UNAVAILABLE, Json(ApiError { error })).into_response()
        }
    };
    res.headers_mut().insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    res
}

/// The `/api/status` route, already bound to a repository.
pub fn router<S: StatusRepository>(repo: Arc<S>) -> Router {
    let state = Arc::new(StatusState { repo, cache: Mutex::new(None) });
    Router::new().route("/api/status", get(get_status::<S>)).with_state(state)
}

#[cfg(test)]
mod tests;
