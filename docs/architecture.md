# Architecture

How Human Help Desk fits together, for builders who need to find code fast. The feature-by-feature map, with routes, files, tables and tests, is in [features.md](features.md). Decisions are in `docs/discovery/decision-log.md` and `docs/adr/`.

## Components

| Component | What it is | Where |
|---|---|---|
| `app` | One container: the Axum API serves JSON under `/api/*` and the built SPA for every other path, falling back to `index.html` for deep links (Q8, Q66, Q67). Unknown `/api` paths get a JSON `404` instead (Q210), and every other unknown path gets `index.html` with `404` and `no-store` unless it matches a page route in `config/spa-routes.json` (`spa.rs`, CHG-064); the SPA's `path="*"` route shows the Not Found page for it (Q209) | `apps/api`, `apps/web`, `Dockerfile` stage `runtime` (distroless, non-root, port 8080) |
| `db` | Postgres 17. Holds the `hhd` database (app data, sessions, status checks) and Keycloak's `keycloak` database | `compose.yaml`, `deploy/postgres/init/10-keycloak.sql` |
| `keycloak` | Local OIDC provider (Keycloak 26.8.2, `start-dev`), realm `hhd` with roles `user`, `employee`, `moderator` and `admin`, and one seeded account per role | `deploy/keycloak/hhd-realm.json` |
| `checker` | Synthetic monitor for `/status`. Every 60 s it probes each service in `config/status-services.json` from outside the app and inserts one `status_check` row per probe as `hhd_checker` | `apps/checker` (crate `hhd-checker`), `Dockerfile` stage `checker` |
| `checker-role` | One-shot job: gives the `hhd_checker` role `LOGIN` and its local-only password. The migration creates the role and its column-level `INSERT` grant | `compose.yaml` |

```mermaid
flowchart LR
  browser[Browser: React SPA] -- "/ and deep links" --> app
  browser -- "/api/* + hhd_session cookie" --> app
  browser -- "sign-in form" --> keycloak[Keycloak :8081]
  app[app: Axum API + static SPA :8080] -- "sqlx" --> db[(Postgres)]
  app -- "discovery, token, JWKS (OIDC_INTERNAL_URL)" --> keycloak
  keycloak --> db
  checker -- "HTTP probes every 60 s" --> app
  checker -- "INSERT status_check as hhd_checker" --> db
  checkerrole[checker-role, one-shot] -- "ALTER ROLE hhd_checker LOGIN" --> db
```

## How a request flows

1. The SPA calls `fetch('/api/…')` through a small client in `apps/web/src/lib/*-api.ts`. In dev, Vite on :5173 proxies `/api` to :8080.
2. `app_with_timeout` in `apps/api/src/main.rs` merges each module's `router()` (`kb`, `status`, `tickets`, `auth`) plus `/api/health` and `/api/version`. `with_layers` adds the middleware, innermost first: a timeout (10 s, `REQUEST_TIMEOUT_MS` overrides it) that answers `408` with the JSON error body, the panic handler (`catch_panic`, CHG-025), a `TraceLayer`, so the trace logs the panic's `500`, then, outermost, `map_response(security_headers::add)` (CHG-066), so every response, the `408` and panic `500` included, carries the security headers.
3. Handlers validate input by hand, in the order the spec gives, and the first failure wins.
4. Storage differs by module:
   - Knowledge Base and status sit behind repository traits: `KbRepository` (`PgKbRepository`, plus a test-only `InMemoryKbRepository`) and `StatusRepository` (`PgStatusRepository`, `InMemoryStatusRepository`).
   - Tickets and auth have no trait. Handlers run `sqlx` queries directly on the pool from `Auth::pool()`.
5. All SQL is runtime `sqlx` with bound parameters (Q180). `LIKE` input is escaped (`like_contains` in `kb.rs`, `like_pattern` in `tickets.rs`).

## Auth and roles

- **BFF sessions (ADR-0002, Q184):** the API is the confidential OIDC client (Authorization Code with PKCE S256). `GET /api/auth/login` stores the login attempt in `auth_login`. `GET /api/auth/callback` verifies the ID token and writes `auth_session`, keyed by the SHA-256 of a 256-bit random ID. The browser holds only the `HttpOnly`, `SameSite=Lax` `hhd_session` cookie. Tokens never reach it.
- **Session lifetime:** 8 hours absolute or 1 hour idle. Each login prunes expired attempts and sessions.
- **Who is signed in:** `Auth::user_from_headers` (used by tickets) or the `CurrentUser` extractor (used by `/api/me`), both in `apps/api/src/auth.rs`. The `roles` claim is filtered to the 4 known roles.
- **Where roles come from (CHG-032):** the ID token's roles, stored as-is in `auth_session.roles`, plus the account type the person chose (`account_type` table). `Auth::session_user` reads both in one query and merges them with `effective_roles` (`auth/account_type.rs`), which can only add `user` or `employee`. `moderator` and `admin` come only from Keycloak. `POST /api/me/account-type` changes the choice; every change is recorded in the append-only `account_type_change`.
- **Role checks live in one place:** `impl CurrentUser` in `auth.rs`, with `can_file_tickets` (`user` or `employee`) and `is_staff` (`employee`, `moderator` or `admin`). Queue scope is decided only by `scope_for` in `tickets.rs`.
- **Account deletion and export (CHG-033):** `apps/api/src/account/` owns them. `registry::SUBJECT_COLUMNS` lists every column that holds an account's subject, and a test checks it against `information_schema`. `export::build` reads them in one read-only snapshot, and `erase::erase` deletes, purges or anonymizes them in the caller's transaction, under the same advisory lock as the account type. Remaining rows carry `system:deleted`, which no ID token can claim. The binary also takes `account-deletions list|complete <id>` for Admins, inside the container only.
- **Suggested fixes (CHG-036):** `apps/api/src/tickets/suggest.rs` serves `POST /api/tickets/suggestions` from its own router, merged in `main.rs` next to `tickets::router`, with chat's `LlmProvider` and `ChatScreen` and `SuggestConfig` (`useCases.suggest`). Under the shared `llm-budget` lock, `chat::ledger::suggest_gate` sweeps stale `suggest` rows, applies the per-account limits (3 s, 40 a day) and the budgets, and reserves one `llm_usage` row. The summary is screened, sent with a fixed prompt, the whole output is validated (`parse`) and screened, and nothing but the ledger row is kept. The web side is `pages/ticket/SuggestedFixes.tsx`.
- **Scripted ticket events (CHG-017):** `apps/api/src/tickets/script.rs` is a pure module with no I/O. A ticket's events, scripted state and SLA are a function of its `number`, `priority` and `created_at`, with the database's `now()` read in the same query as the ticket (Q212). Nothing is stored: no table, job or migration.
- **CSRF:** state-changing authenticated routes check `Auth::is_same_origin` (`Origin` equals `PUBLIC_URL`), and `logout` does the same check inline. Anonymous KB feedback instead requires `Content-Type: application/json`, which forces a CORS preflight (AC-001-32).
- **Sign-in off:** without `OIDC_ISSUER` the API starts with sign-in off, and every visitor is signed out. Half-configured OIDC stops startup.
- **Web:** `useMe()` (`src/lib/use-me.ts`) returns `undefined` while loading, `null` when signed out, or the account.

## Migrations

`apps/api/migrations/*.sql` are embedded at build time by `sqlx::migrate!` (`db.rs`, `MIGRATOR`; `build.rs` rebuilds on change). On startup, `main` connects and applies pending migrations before it binds the port. A missing `DATABASE_URL`, an unreachable database or a failed migration logs the reason and exits non-zero (AC-001-16, AC-001-17). Then, when `DEMO_CONTENT` is `seed`, it seeds the demo tickets from `tickets/demo.rs` (`seed_demo_tickets`) before binding; unset or empty skips it, and any other value or a seeding error exits non-zero (AC-006-51). Rules: add a new timestamped file, never edit a merged one, and make it safe to replay (`IF NOT EXISTS`, `ON CONFLICT`, AC-001-18). Name files `YYYYMMDDNNNNNN_<slug>.sql`.

## Error and cache conventions

- **Errors:** JSON `{ "error": "<message>" }`. Ticket field errors add `"field"`. Messages follow the content style guide: what happened, then what to do.
- **No probing:** malformed, missing and forbidden resources share one `404` body (KB articles, tickets). Path extraction takes `Result<Path<…>, PathRejection>`, so bad encoding is the same JSON `404`.
- **Body limits:** bodies are read with `to_bytes` and a limit (1 KiB for KB feedback, 32 KiB for tickets) and parsed with `deny_unknown_fields`.
- **Panics:** `catch_panic` in `main.rs` turns a handler panic into a `500` with a fixed error body and `no-store`, and logs it at `error` with the method and path. The panic message goes only to the server log. A panic after a streamed (SSE) body has started can't change the status (AC-002-19).
- **Unknown API paths:** `api_not_found` in `main.rs` answers any `/api` path that matches no route with a `404` and a fixed error body, so a typo is never `200` HTML. Known routes keep axum's `405` for a wrong method.
- **Unknown page paths:** `spa.rs` matches every non-API path that isn't a file against `config/spa-routes.json` (React Router's rules) and answers `index.html` with `200` for a page route, or `404` with `no-store` and no validators otherwise. Adding a page means adding its pattern to `config/spa-routes.json` as well as `App.tsx`'s `ROUTES`; `apps/web/src/test/spa-routes.test.ts` fails until both agree.
- **Cache:** `Cache-Control: no-store` on KB article `GET` and `HEAD`, `/api/status`, `/api/me`, the unknown-`/api` `404`, and successful login, callback and logout responses. Every ticket response also carries `Vary: Cookie`. The KB list and categories set no cache header. Static files (CHG-076, `spa.rs`'s `set_cache_control` layer, around the static service only): `public, max-age=31536000, immutable` for `/assets/` (Vite's hashed files), `no-cache` for `index.html` at every page route and every other file, on `200`, `206` and `304`; the unknown-page `404` keeps `no-store`. `/api/status` keeps a 30 s single-flight server-side cache of the last good response (`CACHE_TTL` in `status.rs`).
- **Security headers:** every response carries a strict `'self'` Content-Security-Policy, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: same-origin`, a Permissions-Policy and `same-origin` COOP and CORP (CHG-066). They're fixed strings in `security_headers.rs`, set only when a route hasn't set the header itself. Anything the SPA loads from another origin, or inline script or style, is blocked: widen `CONTENT_SECURITY_POLICY` there, in its own change, if a feature needs it. No HSTS: that belongs at the TLS edge.
- **Logs:** JSON via `tracing`. Never log tokens, codes or the connection string.

## Tests

| Kind | Where | Runs with |
|---|---|---|
| Rust unit and HTTP tests | `#[cfg(test)] mod tests` in `main.rs` and `kb.rs`, and `auth/tests/mod.rs`, `status/tests.rs`, `tickets/tests.rs`, `apps/checker/src/tests.rs` | `docker build --target api-test`, then run the image with `DATABASE_URL` (`docs/running-api-tests.md`) |
| Rust Postgres integration | Same files, through `db::test_db::TestDb`: a throwaway schema per test, dropped afterwards. Without `DATABASE_URL` they fail, never skip | Same, CI job `api` |
| Startup (real binary) | `apps/api/tests/startup.rs` | Same |
| Web unit and component | `apps/web/src/**/*.test.tsx` (Vitest, jsdom, Testing Library, `vitest-axe`), setup in `src/test/setup.ts`. Realm and compose checks are in `src/test/identity-config.test.ts` | `npm test`, CI job `web` |
| E2E and accessibility | `apps/web/e2e/*.spec.ts` (Playwright, `@axe-core/playwright`), `mobile` (390 px) and `desktop` (1440 px) projects, both themes | `npm run e2e` against `docker compose up` (`docs/running-e2e-tests.md`), CI job `e2e` |

Test names carry the AC ID: `ac_006_12_…` in Rust, `AC-006-15: …` in TypeScript (AGENTS.md rule 2). Specs keep a test map per AC.

## Running locally

```bash
docker build --target runtime -t hhd-app:local .   # Compose 2.24 on Windows can't send the build context
docker compose up -d                                # app :8080, Keycloak :8081, Postgres :5433
cd apps/web && npm run dev                          # Vite :5173, proxies /api to :8080
```

Seeded accounts, the two Keycloak URLs, fixing a database volume from before CHG-006, and the Windows Docker Desktop builder workaround are in [running-locally-with-sign-in.md](running-locally-with-sign-in.md).

## Module layout

**`apps/api/src`**

| File | Owns |
|---|---|
| `main.rs` | Startup (OIDC settings, `MODERATION_BACKEND`, `DEMO_CONTENT`, `LLM_BACKEND`, connect and migrate, seed demo tickets, bind), the router, the timeout, panic and security-header middleware, `/api/health`, `/api/version` |
| `security_headers.rs` (tests inline) | The security headers on every response (CHG-066): the fixed values, the Content-Security-Policy, and `add`, the outermost `map_response` layer |
| `db.rs` | `DATABASE_URL`, `connect_and_migrate`, `MIGRATOR`, and test-only `test_db::TestDb` |
| `auth.rs` (+ `auth/tests/mod.rs`) | OIDC settings, login, callback, logout, sessions, `/api/me`, `CurrentUser` and its role checks, `is_same_origin` |
| `auth/account_type.rs` | The account type (CHG-032): `effective_roles`, `POST /api/me/account-type`, the 5-a-day limit and the change record |
| `kb.rs` (tests inline) | Knowledge Base: `KbRepository`, `PgKbRepository`, list, categories, article, `HEAD`, feedback |
| `spa.rs` (tests inline, cases in `spa_cases.json`) | The SPA fallback (CHG-064): the page route list from `config/spa-routes.json`, the matcher, and `service`, which answers `index.html` with `200` for a page route or `404` with `no-store` otherwise, inside the cache layer (CHG-076: `cache_control`, `set_cache_control`) |
| `status.rs` (+ `status/tests.rs`) | `/api/status`: `StatusRepository`, state and outage rules, `build`, the 30 s cache. Reads `config/status-services.json` |
| `tickets.rs` (+ `tickets/tests.rs`) | Tickets: validation, priority matrix, numbers, create, detail, queue, `scope_for` |
| `tickets/demo.rs` | The 12 demo tickets and their replies (`DEMO_TICKETS`), the one place demo ticket text lives (Q275), and `seed_demo_tickets` (CHG-024) |

**`apps/web/src`**

| Path | Owns |
|---|---|
| `main.tsx`, `App.tsx` | Entry point and React Router routes inside `AppShell`; every page but Home, Not Found and Something went wrong loads on demand through `lib/lazy-page.ts` (CHG-075). Two error boundaries (`components/app/ErrorBoundary.tsx`, CHG-025): `AppRoutes` wraps `<Routes>` in one keyed on the path, so a page that throws while rendering shows `pages/ServerErrorPage.tsx` inside the shell until the visitor moves to another path; `main.tsx` wraps `<App />` in an outer one that shows the standalone page (its own `main`, a plain link Home) if the shell itself throws. `ROUTES` also holds each page's `title` (built by `lib/page-title.ts` from the URL's checked params, never loaded text, CHG-062); `AppRoutes` passes the matched page name to the shell, which sets `document.title` and handles page changes (scroll, a polite announcement, focus to `main` when it was lost) |
| `components/app/AppShell.tsx` | Top bar (with the search trigger, the mobile search icon and the Ctrl/⌘ K and "/" listener, CHG-049 and CHG-072), sidebar nav (items and `navFor` in `nav-items.ts`) and identity (`SidebarIdentity.tsx`, CHG-074: `Sidebar` reads `useMe()` once for both), `NavDrawer` (mobile), the search palette (`SearchPalette.tsx` over `lib/site-search.ts`: pages, tickets, articles and bots from existing routes, kept in component state only), the account area (`AccountMenu.tsx`, CHG-057: "Sign in" signed out; signed in, an initials avatar that discloses the name, the role link, "Your account" (`/account`), "Settings" (`/settings`) and "Sign out"), the offline banner between the top bar and `main` (`OfflineBanner.tsx` over `lib/use-online.ts`: an always-present `status` region, CHG-025), and the site footer after `main` (`SiteFooter.tsx`: the legal links and a caption, CHG-023) |
| `components/ui/button.tsx` | shadcn-style `Button` |
| `pages/*Page.tsx` | One file per route, with sub-components defined in the same file. `pages/home/` holds Home sections split out (`HumanStatus.tsx`) |
| `lib/*-api.ts` | API clients and shared display helpers: `kb-api.ts`, `tickets-api.ts`, `status-api.ts`, `auth-api.ts`, plus `status-display.tsx`, `ticket-types.ts`, `use-me.ts` and `utils.ts` (`cn`). `bot-personas.ts` is the first static-content module: the Bot Directory's personas, with no imports, so the Playwright suite can read it too (CHG-018). `legal-content.ts` is the one place legal text lives (Q266): any change that alters what the site stores, keeps, shares or shows updates the Privacy Policy there in the same PR (CHG-023) |
| `styles/tokens.css` | Generated from `design/tokens/tokens.json` by `npm run tokens`. Never edit it by hand |
| `test/` | Vitest setup (which preloads every lazy page, CHG-075) and config tests (`spa-routes.test.ts` keeps `config/spa-routes.json` equal to `App.tsx`'s `ROUTES`, CHG-064) |


## Public tickets (CHG-022)

- **Read rule:** `auth::can_read(viewer: Option<&CurrentUser>, author_subject, moderation_status, is_public)` and `auth::shows_author_name(viewer, author_subject)` are free functions; a signed-out visitor is `None`. Public readers get `authorName: null` and only public replies.
- **Queue scope:** `tickets::Scope` is `Public` (signed out), `OwnOrPublic` (no staff role), `Own` (`mine=true`), `OwnOrPublished` (Employees) or `All` (Moderators, Admins), bound into `list_where()` as `$1` all, `$2` author, `$3` published, `$4` public.
- **Caching:** every ticket response, signed-out ones included, carries `Cache-Control: no-store` and `Vary: Cookie`.
- **Public flag:** `is_public` is set only by the worker for a non-`fake` backend (`policy::public_on_publish`), a Moderator's approve, or `make_public`; `take_down` moves a published item to `rejected`.
- **Internal notes (CHG-044):** a reply row's audience is the ticket's unless `ticket_reply.internal` is true. A note goes only to readers who pass `CurrentUser::reads_notes` (Moderators, Admins, and Agents who didn't file the ticket) or to its own author, in the same `fetch_replies` statement as the reply rule. Every path that sets `is_public` on a reply writes `… AND NOT internal`, and a `CHECK` backs it up. Notes have their own route (`POST /api/tickets/{number}/notes`) and limit (50), apart from replies (200).

## State changes (CHG-050)

- **Route:** `POST /api/tickets/{number}/state` (`tickets/state.rs`). Capacity is `CurrentUser::can_change_state` (Agent) or the ticket's author while they can file tickets (requester); the allowed targets are the pure `state_targets` table. The write runs in one transaction: `account::lock` (the same advisory lock erasure and the Agent revoke take), a re-read of the session and `agent_revocation`, then `SELECT … FOR UPDATE` on the ticket, then the change's time `greatest(clock_timestamp(), latest change)`, so a ticket's changes are in commit order by time.
- **Table:** `ticket_state_change` (append-only by convention; cascades with its ticket; erasure anonymizes `actor_subject`), plus `ticket_state_check` on `ticket.state`.
- **Assignment (CHG-056):** `POST /api/tickets/{number}/assignee` (`tickets/assign.rs`) copies the state route's pattern: same-origin, session, read check, `can_change_state` or the current assignee, then one transaction with `account::lock`, re-reads, `SELECT … FOR UPDATE`, a stale check on the latest change `id`, and 100-per-ticket and 30-per-hour limits. Stored in `ticket.assignee_subject`/`assignee_name` and the append-only `ticket_assignment_change`; erasure releases held tickets as `system:deleted`. Since CHG-058, a take also stores `from_subject` (who held the ticket before, read under the row lock; never serialized, anonymized on erasure), which feeds the notifications' `assignment` items. The queue's `assignee=me|none` adds a fixed clause to `list_where` (`$9` is the bound subject; the tab moves to `$10`).
- **Reads:** `GET /api/tickets/{number}` adds `stateActor`, `stateTargets` and `stateChanges` (names by the reply rule). The script stops at the first change (the cutoff) and the SLA skips closed spans (`script::sla_with_changes`); the queue and Home never read the table.

## Bot recent activity (CHG-053)

- **Route:** `GET /api/bots/{handle}/activity` (`tickets/activity.rs`), merged by `tickets::router` because it reads tickets. It reads no session: every caller gets what a signed-out visitor could already open. The handle rule (AC-008-2) runs before any query; a malformed handle is `404`, a well-formed one with nothing to list is `200` with `[]` (the API holds no persona list).
- **Query:** one statement over the two exact subjects `system:demo:<handle>` and `system:gen:<handle>`, each read through a `LATERAL` index scan (`ticket_author_created_idx`, `ticket_reply_author_created_idx`) and cut to 10 per side, then merged and cut to 10. Filings must be `is_public` and `published`; replies must also be non-internal and on a public, published ticket. Only `kind`, `ticketNumber`, `summary` and `at` are serialized.
- **Web:** `RecentActivity` in `pages/BotProfilePage.tsx`, keyed on the handle, fetches through `lib/bot-activity-api.ts`.

## Notifications (CHG-051)

- **Computed, not stored:** `apps/api/src/notifications.rs` holds one `FEED` query (a `UNION ALL` of state changes and published, non-internal replies by others on the caller's tickets, and Moderator decisions on the caller's tickets, replies and notes, from the last 30 days). Each part starts from the caller's own rows by plain subject equality, so `system:` subjects are never recipients. Items go when their source rows go. Since CHG-058 it also holds the assignee's parts (state changes and published replies by others on a published ticket whose `assignee_subject` is the caller, strictly after the ticket's latest assignment change, with `assigned` and a role-only `by`) and `assignment` items for takes whose `from_subject` is the caller.
- **Routes:** `GET /api/notifications` (newest 50 plus the unread count, in one repeatable-read snapshot), `GET /api/notifications/count` (capped at 100), `POST /api/notifications/read` and `/read-all`. The writes take `account::lock`, re-read the session (erasure takes the same lock), insert only ids in the caller's feed and prune marks older than 30 days. Every response is `no-store` with `Vary: Cookie`.
- **Table:** `notification_read` (per-item read marks, no foreign key; exported and deleted by erasure).
- **Client:** `NotificationBell` in the top bar polls the count on route change, every 60 s while visible, on visibility and on `hhd:notifications-changed`; `/notifications` is `NotificationsPage`.

## Theme and device storage (CHG-055)

- **Themes:** `tokens.css` applies the dark tokens for `<html data-theme="dark">`, or for `prefers-color-scheme: dark` unless `data-theme="light"`. Only `lib/theme.ts` and `apps/web/public/theme-init.js` set `data-theme`, and only to one of the two literals.
- **Before the first paint:** `index.html` loads `/theme-init.js`, a classic blocking script in `<head>` before the module bundle, so a stored choice applies with no flash. It's a file in `public/`, not inline, so a future `script-src 'self'` policy allows it.
- **Settings (CHG-057):** `/settings` (`pages/SettingsPage.tsx`) sits beside `/account` and uses the same `SignedIn` wrapper. Its theme choice goes through `setThemeChoice`, which, unlike the toggle's `setTheme`, pins Light or Dark even when it matches the system; both notify the same subscribers, so the toggle and the page agree.
- **Device storage:** `localStorage` holds only per-device preferences under the `hhd.` prefix: `hhd.theme` (CHG-055) and `hhd.kb.feedback.<number>` (`lib/kb-feedback.ts`, Q182). Every read and write is in `try`; failures count as no stored value. Nothing in storage is sent to the server.

## Loading states (CHG-063)

- **Pattern:** every page shows its skeleton (or its `role="status"` text) at once. A waiting state that stands in for the page's main content also renders `LoadingLine` (`components/app/LoadingLine.tsx`), which shows nothing for 1 s, then the mascot and "Contacting the human…", and from 5 s "Waiting for the human to finish their thought…". Sections that load beside content already on screen (Home's, a bot's activity) don't.
- **One wait per history entry:** a module-level record keyed by `location.key` carries the start across a hand-over in the same commit (sign-in check, then data load); anything rendered in between, a Retry or a new entry starts again at 0.
- **Accessibility:** the line is never a live region; the waiting state's own `role="status"` text is what's announced. No animation or transition.

## Pages load on demand (CHG-075)

- **Split:** every page but Home, Not Found and Something went wrong comes through `lazyPage` (`lib/lazy-page.ts`) with a literal `import('@/pages/…')` in `App.tsx`, so Vite writes one file per page module to `dist/assets/` (`StatusPage-<hash>.js`). The shell, search palette, chat panel, bell and footer stay in the entry file. Nothing is prefetched.
- **Waiting:** the first page of a visit shows `PageLoading` (a hidden "Loading the page…" and the loading line) until its code arrives; after that, a page change suspends inside React Router's transition, so the current page stays until the next one is ready. A file that fails to load shows the Something went wrong page; a later page change to that route tries again.
- **Tests:** `src/test/setup.ts` awaits `preloadPages()` before each test file, so tests render pages synchronously as before.
- **Size limit:** the `chunkBudget` Vite plugin (`apps/web/chunk-budget.ts`) fails `npm run build` when any JavaScript file is over 500 kB (Vite's own warning size), in CI and in the image build alike.

## Background tasks and rejected text retention (CHG-026)

- **Tasks in `main`:** after migrations (and demo seeding), `main` spawns background tasks in the API process: the moderation worker (`moderation::spawn_worker`, every 5 s), the chat pruner (`chat::spawn_pruner`, hourly), the rejected-text purger (`moderation::retention::spawn_purger`, at startup and hourly) and, when `SEED_GENERATOR=on`, the seed generator (`tickets::generator::spawn_generator`, 30 s after startup and then every 5 minutes, at most one run per 6-hour UTC slot through a unique `seed_run` row). Each is its own task, so one can't delay another.
- **Retention:** rejected text (tickets, replies, KB revisions) is redacted in place 30 days after the decision; the row, its author and times, and every verdict and decision are kept. Reads mask it from day 30 through `retention::content_deleted_sql`, whether or not the purge has run, and return `contentDeleted`.


### Real moderation classifier (CHG-028)

`MODERATION_BACKEND` picks `fake` (compose and CI) or `jev` (`moderation/jev.rs`). `jev` reads `TYPESAFE_API_KEY` and `OPENAI_MODERATION_API_KEY` at startup (in the cloud, from the stack's secret store into a `0600` env file; locally, from the shell) and refuses to start without both. Its only outbound calls are `https://api.openai.com/v1/moderations` (the backstop, free) and `https://api.typesafe.ai/v1/systemone` (Jev, skipped when the backstop already rejects): compiled-in base URLs, `https_only`, no redirects, 1 s connect and 2 s per call, bodies capped at 64 KiB, no in-call retries. Models and the versioned rubric come from `config/moderation.json`. Each Jev call is reserved and settled in `llm_usage` under use case `moderation`, behind the same `llm-budget` lock as chat, so moderation and chat share the $15 cap and the daily budget; moderation also has a $1 envelope. Over budget, no call is made and the item takes the normal failure path.

### Moderation appeals (CHG-027)

`moderation/appeals.rs` adds `POST /api/moderation/items/{kind}/{id}/appeal`, `GET /api/moderation/appeals` and `POST /api/moderation/appeals/{appealId}/decision`. `CurrentUser::can_decide_appeals()` (Moderator or Admin) gates only these; the held queue keeps `can_moderate()`. An open appeal (`appeal_open`) pauses the rejected-text purge and masking.

### Moderation edits (CHG-061)

`moderation/edits.rs`, beside `appeals.rs`, adds `POST /api/moderation/items/{kind}/{id}/edit`: a Moderator's redaction of a held ticket or reply (every removed part reads `[removed]`, checked by `is_redaction`, which `lib/moderation-api.ts` mirrors), published in one transaction with an `edit_approve` decision and a `moderation_edit` row. Data: `moderation_edit` keeps the original text, the reason, both hashes and the Moderator, one row per item; `ticket.moderator_edited_at` and `ticket_reply.moderator_edited_at` mark edited items; `moderation_appeal.appeal_on` is `rejection` or `edit`. The original is readable only by the item's author, Moderators and Admins (`edits::for_viewer`), masked from 30 days after `retain_from` by `retention::edit_original_deleted_sql`, and cleared by the hourly purge, a restore on appeal, or erasure. Appeals of edits reuse `appeals.rs`'s routes: overturn restores the original, uphold keeps the edit and restarts its 30 days.

## Chat's real backend (CHG-029)

`LLM_BACKEND=openrouter` streams `openai/gpt-oss-120b` from `https://openrouter.ai/api/v1/chat/completions` (`llm/openrouter.rs`), routed only to four US zero-data-retention hosts at or under the ledger's prices. Before the call, the reply task screens the bot's message with OpenAI's Moderation API (`chat/screen.rs`, CHG-028's request and mapper); before storing, it screens the reply. These are chat's only outbound calls. Keys: `OPENROUTER_API_KEY` and `OPENAI_MODERATION_API_KEY`, from the stack's secret store in the cloud and from the developer's shell locally; both are held in `api_key::ApiKey`. `fake` (with `FakeScreen`) stays the default in Compose and CI.

## Running in AWS (CHG-030, SPEC-012)

Same app, different infrastructure (Q14). One EC2 t4g.small runs three ECS services in bridge mode, behind a Cloudflare Tunnel. The instance has no inbound rules at all.

```mermaid
flowchart LR
  visitor[Visitor] -- HTTPS --> cf[Cloudflare: WAF, rate limit, TLS]
  cf -- "tunnel (outbound from the instance)" --> cloudflared
  subgraph ec2[EC2 t4g.small, no inbound, IMDSv2 hop 1]
    subgraph web[ECS service web]
      cloudflared --> app[app :8080]
      checker
    end
    keycloak[ECS service keycloak :8081]
    db[(ECS service db: Postgres 17 on /data/postgres)]
    app -- "172.17.0.1:5432" --> db
    app -- "172.17.0.1:8081" --> keycloak
    keycloak --> db
  end
  ssm[(Parameter Store)] -. "secrets via execution role" .-> web
  ec2 -- "daily pg_dump (instance role)" --> s3[(Backup bucket)]
  budget[Budget $34] -- "100%: stop instance" --> ec2
```

- **Layers:** `infra/aws/bootstrap` (by hand once), `base` (always on), `stack` (started and stopped by Jon). Each has its own encrypted state in S3; `stack` reads `base` only through remote state.
- **Services:** `db` (Postgres plus a `db-init` sidecar that creates the `keycloak` and `hhd_checker` logins), `keycloak` (`aws-auth.humanhelpdesk.com`, only `/realms/hhd` and `/resources` routed; admin console on loopback through SSM port forwarding), `web` (app, checker, cloudflared on `aws.humanhelpdesk.com`).
- **Secrets:** Parameter Store `SecureString`s under `/hhd/prod/`, reaching containers only through task-definition `secrets`. Internal ones are generated with ephemeral passwords and `value_wo`, so they never enter state.
- **Logs:** `/hhd/prod/<service>` in CloudWatch, 14 days.
- **Images:** `release.yml` builds arm64 images on `main`, pushes by digest, signs and attests with cosign, records digests in `/hhd/prod/images/*` and, if the stack is running, redeploys after verifying signatures. Third-party images are mirrored by the digests in `infra/aws/images.lock.json`.
- **Start:** apply `stack`, run `db`, restore the newest dump into empty databases only (`hhd-backup restore`), scale `keycloak` and `web` to one, wait for `/api/health`.
- **Stop:** drain `keycloak` and `web`, write and check `shutdown/latest/`, then destroy `stack`. Runbook: `infra/aws/README.md`.
