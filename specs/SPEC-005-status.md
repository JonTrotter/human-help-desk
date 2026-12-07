---
id: SPEC-005
title: Status page with synthetic checks
status: implemented
owner-role: spec-writer
touches: [web, api, db]
trust-boundary: true
decisions: [Q104, Q187, Q704, Q705, Q706, Q707, Q708]
---

# SPEC-005: Status

## Why
`/status` is in the nav. Q104 says status comes from external synthetic checks: something outside the app probes it, so the page tells the truth even when the app is sick. Locally, a small checker container plays that external role (Q187). In the cloud, a provider's uptime monitor can take over later, writing the same records.

## Scope
- In: the `checker` service and its insert-only DB role, the shared service config, `GET /api/status`, derived incidents, seed incident history, the `/status` page, and the page refreshing itself while it's open (CHG-083).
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
- **AC-005-7**: The page shall show a banner with the overall state, then one Status Row per service. Each row shows the name, a state label (text, never color alone; design-spec §8), and a 90-day uptime bar with an accessible text alternative ("99.9% uptime over 90 days"). Then come the active incident timeline, if any, and past incidents. It has loading, empty and error states (§7), and once loaded it refreshes itself (AC-005-9). *Modified by CHG-083.*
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

## The page refreshes itself (CHG-083)

**The page refreshes itself (Q705, Q706)**
- **AC-005-9**: While `/status` shows a loaded status (not the loading or error state), the page shall keep it current:
  - **When it refreshes:** it sends `GET /api/status` (through `fetchStatus`) every 60 seconds (`REFRESH_MS = 60_000`) while `document.visibilityState` is `visible`, and none while it's `hidden`. When the page becomes visible again, or `useOnline` turns from offline to online, it sends one at once and restarts the 60 seconds. None is sent while `useOnline` says offline. At most one is in flight: a new one aborts the old, and an aborted request changes nothing. Leaving the page aborts the one in flight and stops the timer.
  - **A successful refresh** (`200` with a body) replaces the status shown in place: the banner, the rows, the empty state and the incidents follow the new data, with no skeleton, loading line, `aria-busy`, focus move or scroll. If its `overall` differs from the one shown, a polite live region (`role="status"`, visually hidden, rendered with the loaded status so it exists before any change) says "Status changed: <the new banner text>." (for example "Status changed: Major outage in progress."); otherwise it says nothing.
  - **A failed refresh** (any non-`200`, `503` included, or a network error) keeps the status shown and replaces the caption under the H1 ("Updates every minute while this page is open.", `text-small text-muted-foreground`, shown only with a loaded status) with "Couldn’t refresh. Showing the status from <time>. Trying again every minute." in the same style, where <time> is when the last successful response arrived, in the page's time format (`Dec 1, 2026, 11:59 UTC`) inside `<time dateTime="…">`. The first failure after a success also puts "Couldn’t refresh the status." in the live region; later failures in the same run say nothing. The next successful refresh brings the caption back, and the live region says nothing unless `overall` changed. A failed refresh never shows the error state; that's only for the first load (AC-005-6), and its Retry is unchanged.

  The caption and note are text, not color alone; the page stays keyboard operable with nothing new to focus, has no horizontal scroll at 390 px, and is axe-clean in both themes at both widths with the caption and with the note.

**The suite (Q707)**
- **AC-005-10** (E2E): The Playwright suite (`e2e/status-refresh.spec.ts`), in the `mobile` and `desktop` projects, signed out, with Playwright's clock installed before the page opens and `GET /api/status` routed (each answer is the running stack's, fetched through the route, with `overall` set by the test, so the change doesn't depend on the stack's real state), shall:
  - open `/status` (`overall` `operational`), see the banner "All systems operational" and the caption "Updates every minute while this page is open."; run the clock 60 seconds and see a second `GET /api/status` sent, with the banner now "Major outage in progress" (the test's answer, `overall` `outage`) and the live region "Status changed: Major outage in progress."
  - answer the next refresh with `503`, run the clock 60 seconds, and see the banner unchanged, no alert, and the caption starting "Couldn’t refresh. Showing the status from"; at 390 px, see no horizontal scroll; run axe (WCAG 2.2 AA tags) in light and dark
  - answer the next refresh with `overall` `operational`, run the clock 60 seconds, and see "All systems operational", the caption back and the live region "Status changed: All systems operational."

**Modified:** AC-005-7: "It has loading, empty and error states (§7)." became "It has loading, empty and error states (§7), and once loaded it refreshes itself (AC-005-9)."

**Design**
- **Visible tabs only (Q705).** A background tab has no reader; one request on return brings it up to date. Unlike the bell (AC-002-58), nothing of the Status page is in the title, so it doesn't poll while hidden.
- **One a minute, aborting the old (Q705).** The checker writes once a minute and the API caches for 30 seconds, so faster shows nothing new. A new request aborts the old (the bell's rule, AC-014-7), so a late answer never overwrites a newer one.
- **In place, announced only on change (Q706).** No skeleton on refresh; the live region speaks when `overall` changes and once when refreshes start failing, not every minute (design-spec §8).
- **The stale note (Q706).** The last known state stays with how old it is, in the page's `formatTime` UTC format. It's not an alert, which would interrupt every minute while the API is down.
- **Where the code is.** All in `apps/web/src/pages/StatusPage.tsx`: `REFRESH_MS`, a `refresh` ref with its own `AbortController`, one effect for the timer, `visibilitychange` and `useOnline`, and state for the last success time (`lastOk`), whether the last refresh failed (`stale`) and the announcement. The live region is `data-testid="status-live"`. The first load's effect and Retry are unchanged.

**Security (`trust-boundary: true`, unchanged).** No route, request kind, field or stored value is added.

| STRIDE | Threat | Mitigation | Test |
|---|---|---|---|
| Denial of service | Many open tabs, or one left open for days, load the API and database | One request a minute per visible tab, none hidden or offline, one in flight; the API's 30-second single-flight cache bounds the database to one load per 30 s | `AC-005-9 refreshes every 60 s while visible`, `AC-005-9 sends nothing while hidden and refreshes at once when visible`, `AC-005-9 sends nothing offline and refreshes at once online`, `AC-005-9 one request at a time` |
| Tampering | A late answer overwrites a newer status | A new request aborts the old; an aborted answer changes nothing | `AC-005-9 one request at a time` |
| Information disclosure | The refresh sends or keeps something about the reader | The same credential-free `GET`; nothing in `localStorage`, `sessionStorage`, cookies or the URL | `AC-005-9 stores nothing in the browser` |
| Spoofing, Repudiation, Elevation of privilege | None: public, read-only route | No change | None needed |

**Tests**

| AC | Tests |
|---|---|
| AC-005-9 | `StatusPage.test.tsx`: `AC-005-9 refreshes every 60 s while visible`, `AC-005-9 a refresh updates the page in place`, `AC-005-9 announces a change of the overall state only`, `AC-005-9 a failed refresh keeps the status and shows when it’s from`, `AC-005-9 announces the first failure in a run only`, `AC-005-9 a success after a failure brings the caption back`, `AC-005-9 sends nothing while hidden and refreshes at once when visible`, `AC-005-9 sends nothing offline and refreshes at once online`, `AC-005-9 one request at a time`, `AC-005-9 no refresh while loading or in the error state`, `AC-005-9 leaving the page stops refreshing`, `AC-005-9 stores nothing in the browser`, `AC-005-9 has no axe violations in the %s theme with the caption and the note`; `e2e/status-refresh.spec.ts` |
| AC-005-10 | `e2e/status-refresh.spec.ts`: `AC-005-10 the page follows a change and says when a refresh fails` |
| AC-005-7 | the AC-005-9 tests; the existing `AC-005-7` tests, unchanged |

**Left out (Q708):** refreshing Home's "Human status" section; refreshing while hidden or faster than once a minute; a "Refresh now" button, countdown or pause; relative times; server-sent events, websockets or a shared count across tabs; automatic retries from the first load's error state; announcing a row or a new incident separately; the state in the tab title or favicon; notifications or subscriptions; any API, cache, checker or data change.

**Implementation (CHG-083):** `apps/web/src/pages/StatusPage.tsx`, `apps/web/src/pages/StatusPage.test.tsx`, `apps/web/e2e/status-refresh.spec.ts`.

## Delta
- CHG-008 (archived in `changes/archive/CHG-008-status-page/`): added AC-005-1 to AC-005-8.
- CHG-083 (archived in `changes/archive/CHG-083-status-auto-refresh/`): added AC-005-9 and AC-005-10; modified AC-005-7.
