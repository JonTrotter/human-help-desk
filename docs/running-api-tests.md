# Running the API tests

The API tests include Postgres integration tests (Q82, CHG-002). They need `DATABASE_URL` and **fail** without it; they never skip. Each test creates its own schema and drops it afterwards, so they run in parallel and leave nothing behind.

`docker build --target api-test` only compiles the tests, because a Docker build can't reach a database. Run them in a container on the host network, against the compose database:

```bash
docker compose up -d db
docker build --target api-test -t hhd-api-test .
docker run --rm --network host -e DATABASE_URL=postgres://hhd:hhd-local-only@127.0.0.1:5433/hhd hhd-api-test
```

With a host Rust toolchain, the same works from `apps/api`:

```bash
DATABASE_URL=postgres://hhd:hhd-local-only@127.0.0.1:5433/hhd cargo test
```

CI does the same in the `api` job, against its Postgres service.

The API itself also needs `DATABASE_URL`. It applies pending migrations from `apps/api/migrations` at startup, and it exits with a non-zero status if it can't (AC-001-16, AC-001-17).
