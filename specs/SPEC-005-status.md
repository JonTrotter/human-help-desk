---
id: SPEC-005
title: Status page with synthetic checks
status: implemented
owner-role: spec-writer
touches: [web, api, db]
trust-boundary: true
decisions: [Q104, Q187]
---

# SPEC-005: Status

## Why
`/status` is in the nav. Q104 says status comes from external synthetic checks: something outside the app probes it, so the page tells the truth even when the app is sick. Locally, a small checker container plays that external role (Q187). In the cloud, a provider's uptime monitor can take over later, writing the same records.

## Scope
- In: the `checker` service and its insert-only DB role, the shared service config, `GET /api/status`, derived incidents, seed incident history, and the `/status` page.
- Out: cloud monitors, alerting, the Home "Human status" section (SPEC-004, AC-004-15 to AC-004-19), manual incident editing and check pruning.

## Acceptance criteria (EARS)

**Checker**
- **AC-005-1**: `docker compose up` shall start a `checker` service, separate from the app. Every 60 seconds it probes each monitored service over HTTP from outside the app container. It records the service, the time, success or failure, and the latency, writing them directly to Postgres under its own database role, which can only insert into the check-results table.
- **AC-005-2**: The monitored services shall be defined in one committed config file. Each entry has a stable key, a human-flavored display name (content style guide: "formatted like a real status page"), the URL to probe, and the status codes that count as success. The first set:
  - `api-health`: "Core Consciousness" (`/api/health`)
  - `kb-list`: "Knowledge Retrieval" (`/api/kb/articles`)
  - `kb-article`: "Article Recall" (`/api/kb/articles/KB0000001`, success = 200 or 404)
  - `web`: "Visual Cortex" (`/`)

  Each entry also has an `incidentTitle`, for example "Core Consciousness is unresponsive".
- **AC-005-3**: A probe shall count as failed if it doesn't succeed within 5 seconds.

**API**
- **AC-005-4**: When a client requests `GET /api/status`, the API shall return `200` with, for each service in config order: `key`, `name`, `state` (`operational`, `degraded` or `outage`), the last check time, and 90 daily uptime percentages, with `null` for days with no data. It also returns an overall state.
  - **State rules:** `outage` if the last 3 checks all failed, `degraded` if any of the last 3 failed (including when there are fewer than 3 checks and any failed), otherwise `operational`. The overall state is the worst state among the services.
  - **Caching:** responses carry `Cache-Control: no-store`.
- **AC-005-5**: Incidents shall be derived from `status_check` rows, and never written at runtime.
  - **Active incident:** while a service is in `outage`, the response includes an active incident. Its start time is the first failed check of the current failure run, and its title comes from that service's `incidentTitle` in the config file (in-character).
  - **Resolution:** 3 consecutive successes resolve it.
  - **Past incidents:** outage windows derived from the last 30 days of checks, plus the rows in `status_incident`. That table is read-only seed history written only by the migration.
- **AC-005-6**: The status data shall be readable when the database is empty: every service is `operational` with no history, and no error. If the database is unreachable while the API is running, `GET /api/status` shall return `503` with the JSON error body, and the page shall show its error state (AC-005-7) with Retry.

**Page (`/status`)**
- **AC-005-7**: The page shall show a banner with the overall state, then one Status Row per service. Each row shows the name, a state label (text, never color alone; design-spec §8), and a 90-day uptime bar with an accessible text alternative ("99.9% uptime over 90 days"). Then come the active incident timeline, if any, and past incidents. It has loading, empty and error states (§7).
- **AC-005-8** (E2E): The Playwright suite shall open `/status` against the running stack and see every configured service. axe runs in both themes at both viewports.

## Design
- **Config:** `config/status-services.json`, embedded at build time by both the API and the checker. `url` is a path on the app's base URL.
- **Checker:** `apps/checker` (crate `hhd-checker`) in the root Cargo workspace, built into the `checker` Dockerfile stage (distroless, non-root, no port). Env: `CHECK_BASE_URL` (compose: `http://app:8080`) and `DATABASE_URL`. Probes run concurrently each round, don't follow redirects, and count the body within the 5 s timeout. It connects lazily and keeps going while the database or migrations aren't ready.
- **Database:** migration `20261201000003_status_checks.sql` adds `status_check` (service key, time, ok, latency_ms; keyed by service and time, so no sequence privilege is needed) and `status_incident` (seed history, 3 resolved rows). It creates the `hhd_checker` role `NOLOGIN` with `USAGE` on the schema and column-level `INSERT (service_key, ok, latency_ms)` on `status_check` only. `checked_at` always comes from the database's `now()`, so a stolen checker credential can't plant future-dated rows. The compose one-shot `checker-role` gives it `LOGIN` and the `hhd-checker-local-only` password from compose env.
- **API (`apps/api/src/status.rs`):** `StatusRepository` loads the last 3 checks per service, daily counts for 90 UTC days and gaps-and-islands runs for 30 days, plus the seed rows; `build` turns them into the response. An outage opens at the first failure of a run of 3 or more failures and stays active until 3 consecutive successes, so after 1 or 2 successes the service shows `degraded` with the incident still active. Daily percentages round down to 2 decimals. The handler keeps the last good response for 30 s behind a single-flight lock, so concurrent or repeated anonymous requests cost at most one load per window and can't drain the shared pool. Failures aren't cached, and `Cache-Control: no-store` still applies to clients.

```json
{
  "overall": "operational | degraded | outage",
  "services": [{ "key": "api-health", "name": "Core Consciousness", "state": "operational",
                 "lastCheckedAt": "2026-12-01T11:59:00Z", "uptimePercent": 99.87,
                 "uptime": [{ "date": "2026-09-03", "percent": null }] }],
  "activeIncidents": [{ "serviceKey": "", "serviceName": "", "title": "", "startedAt": "" }],
  "pastIncidents": [{ "serviceKey": "", "title": "", "startedAt": "", "resolvedAt": "" }]
}
```
- **Page (`apps/web/src/pages/StatusPage.tsx`):** H1 "System Status", the overall banner, Status Rows (name, dot plus text label, a `role="img"` uptime bar labelled "N% uptime over 90 days", last checked time in UTC), then Active incidents and Past incidents. Loading shows skeleton rows; when no service has been checked yet the empty state (mascot, fact, next step, dry line) shows above the rows; an error, including `503`, shows the alert with Retry.

**Implementation (CHG-008):** `config/status-services.json`, `Cargo.toml` (workspace), `apps/checker/`, `apps/api/src/status.rs` and `status/tests.rs`, the migration, `Dockerfile` (`checker-build`, `checker`; `api-test` now builds and runs the whole workspace), `compose.yaml` (`checker`, `checker-role`), `apps/web/src/lib/status-api.ts`, `StatusPage.tsx` with `StatusPage.test.tsx`, and `apps/web/e2e/status.spec.ts` plus 4 axe tests in `a11y.spec.ts`.

## Delta
- CHG-008 (archived in `changes/archive/CHG-008-status-page/`): added AC-005-1 to AC-005-8.
