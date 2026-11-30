# CHG-002: Knowledge Base on Postgres

- Spec: SPEC-001
- Status: implemented
- Depends on: human-help-desk#8 (gated). It adds the CI Postgres service and runs the Rust tests against it. Don't open the build issue until #8 has merged. AC-001-19 and AC-001-20 can't be verified in CI before then.
- Decisions: Q150 (CMS in the database, behind a repository), Q178 (in-memory seed first, Postgres next), Q82 (integration tests on real Postgres), Q180 (sqlx with runtime queries and embedded migrations), Q181 (fail fast without a database)

## Why
CHG-001 put the Knowledge Base behind a `KbRepository` trait with an in-memory seed. This change adds the real store: Postgres, as Q150 decided. It's the base the article page and the editor build on. Behavior seen by clients doesn't change, so AC-001-1 to AC-001-15 must still pass.

## Delta (ADDED)
- **AC-001-16**: When the API starts, it shall apply any pending database migrations from `apps/api/migrations` before it accepts requests.
- **AC-001-17**: If `DATABASE_URL` is not set, or the database can't be reached or migrated at startup, then the API shall log the reason and exit with a non-zero status, instead of serving requests.
- **AC-001-18**: The migrations shall create the KB schema and insert the CHG-001 seed articles (at least 12, covering all 6 categories, with `KB0000001` about coffee). Running them on a database that is already migrated shall change nothing.
- **AC-001-19**: While the API runs with Postgres, the article and category endpoints shall read from Postgres. The Postgres repository shall pass the same repository contract tests as the in-memory one: published articles only, views descending, search, category filter, and category counts.
- **AC-001-20**: When an article is unpublished in the database, the API shall leave it out of `GET /api/kb/articles` and out of every category's `articleCount`.

## Design
- **Library:** `sqlx` 0.8 with the `postgres`, `runtime-tokio`, `tls-rustls` and `migrate` features (Q180).
  - Use runtime queries (`sqlx::query_as`), not the compile-time `query!` macros, so building needs no database.
  - Embed the migrations with `sqlx::migrate!("./migrations")`.
  - Pin the version in `Cargo.toml`, and commit `Cargo.lock`.
- **Schema:**
  - A `kb_category` table (slug primary key, name, sort order).
  - A `kb_article` table (an integer `id` that the `KB0000001` number is built from, title, summary, category slug as a foreign key, `views bigint`, `published boolean`, `created_at`, `updated_at`).
  - The seed rows go in a migration and match the CHG-001 seed exactly.
- **Repository:**
  - Make `KbRepository` async. Keep `InMemoryKbRepository` for the web-free unit tests.
  - Add `PgKbRepository` over a `PgPool`.
  - Search and filters may run in SQL, as long as the results match the contract tests. Use `ILIKE` with escaped wildcards; user input never goes into SQL text.
  - Articles own their strings (`String`, not `&'static str`).
- **Contract tests:** one set of tests, run against both repositories. Every `AC-001-19` test name includes the ID. The Postgres tests read `DATABASE_URL`. Each test uses its own schema or transaction, so tests can run in parallel and leave nothing behind.
  - The Postgres tests **fail** when `DATABASE_URL` is missing. They never skip silently (test integrity).
- **Startup:** `main.rs` reads `DATABASE_URL`, connects, migrates, then serves (AC-001-16, AC-001-17). Add the pool to the router state.
- **Docker:**
  - The `api-test` stage copies `apps/api/migrations` as well as `src`.
  - It builds the tests with `cargo test --release --no-run`. `docker build` can't reach a database, so the build compiles the tests without running them.
  - CI runs every test, unit and Postgres alike, with `docker run --network host -e DATABASE_URL=… hhd-api-test cargo test --release` against its Postgres service (human-help-desk#8). That step is the only place the Postgres tests run in CI. If it doesn't run them, the PR's `api` check proves nothing, so the PR description must show the test count from that step's log.
  - `api-build` also copies `migrations`.
  - `docker-compose.yml` already passes `DATABASE_URL` to the app.
- **Local:** document in AGENTS.md "Commands" how to run the API tests against the compose database: `docker compose up -d db`, then `docker run --rm --network host -e DATABASE_URL=postgres://hhd:hhd-local-only@127.0.0.1:5433/hhd hhd-api-test`. AGENTS.md is gated, so put that line in `docs/` instead and mention it in the PR.
- **Out of scope:** the article page, the editor, and the LLM ledger tables. Don't touch `.github/`. The CI side is human-help-desk#8, which merges first.

## Delta notes
- SPEC-001 gains AC-001-16 to AC-001-20 when this change merges. Update the spec's Scope ("Postgres persistence" moves from Out to In), its `decisions`, and its Implementation line.
