# CHG-008: Status page with synthetic checks

- Spec: SPEC-005 (new: Status)
- Status: implemented
- Decisions: Q104 (status data comes from external synthetic checks), Q187 (a separate checker container now, a cloud monitor later)
- Independent of CHG-006 (sign-in) and CHG-007 (Home). It can build in parallel.

## Why
`/status` is in the nav, but the page doesn't exist yet. Q104 says status comes from external synthetic checks: something outside the app probes it, so the page tells the truth even when the app is sick. Locally, a small checker container plays that external role. In the cloud, a provider's uptime monitor can take over later, writing the same records.

## Delta (ADDED: SPEC-005)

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
- **Checker:** a small binary in the Rust workspace, `apps/checker`, built into its own image stage. Keep it dependency-light: `reqwest` with rustls, `sqlx` and `tokio`. Use one compose service. It reaches the app through the compose network, the way an outside monitor would.
- **Database:** add a new migration for `status_check` (service key, time, ok, latency_ms) and `status_incident` (service key, started, resolved, title).
  - Create a `hhd_checker` role with `INSERT` on `status_check` only. Its password comes from compose env, named `*-local-only` (AGENTS.md rule 7).
  - The API computes active and recent incidents from the checks (AC-005-5). `status_incident` holds only seed history and is never written at runtime. The API's DB role only needs `SELECT` on both tables.
  - Retention: keep 90 days of checks. The API's daily rollup query can ignore anything older. Pruning comes later.
- **Copy:** service names and incident titles are in-character but formatted like a real status page (style guide). Seed 3 resolved past incidents in the migration, for example "Elevated latency in Caffeine Supply", so the page shows its full design on a fresh database.
- **Security:** the checker has no inbound port, and its DB role is insert-only. `docker-compose.yml` is in `securityPaths`, so the security reviewer runs.
- **Out of scope:** cloud monitors, alerting, the Home "Human Status" panel (a later Home slice, per Q186 in CHG-007, #32), and manual incident editing.

## Delta notes
- New `specs/SPEC-005-status.md` with status `implemented`, `trust-boundary: true` (a new container and DB role), and AC-005-1 to AC-005-8.
