# syntax=docker/dockerfile:1
# One container: the Axum API serves /api/* and the built SPA (Q8, Q66, Q67).

# ---- Web: tokens -> CSS check, type-check, Vite build ----
FROM node:22.23.2-bookworm-slim AS web
WORKDIR /repo
COPY design/tokens ./design/tokens
COPY tools/tokens ./tools/tokens
COPY apps/web/package.json apps/web/package-lock.json ./apps/web/
RUN cd apps/web && npm ci --no-audit --no-fund
COPY apps/web ./apps/web
RUN cd apps/web && npm run build

# ---- API: dependency cache, then build ----
FROM rust:1.88-bookworm AS api-deps
WORKDIR /app
COPY apps/api/Cargo.toml apps/api/Cargo.lock* ./
RUN mkdir src && echo "fn main() {}" > src/main.rs && cargo build --release && rm -rf src

FROM api-deps AS api-build
COPY apps/api/build.rs ./
COPY apps/api/migrations ./migrations
COPY apps/api/src ./src
ARG GIT_COMMIT=dev
ENV GIT_COMMIT=${GIT_COMMIT}
RUN touch src/main.rs && cargo build --release

# ---- API tests ----
# docker build can't reach a database, so the build only compiles the tests (CHG-002).
# Run them, unit and Postgres alike, with:
#   docker run --rm --network host -e DATABASE_URL=postgres://... hhd-api-test
# The Postgres tests fail without DATABASE_URL. They never skip.
# Tests compile in the debug profile: no LTO, much faster to build. e2e tests the release image.
FROM rust:1.88-bookworm AS api-test-deps
WORKDIR /app
COPY apps/api/Cargo.toml apps/api/Cargo.lock* ./
RUN mkdir src && echo "fn main() {}" > src/main.rs && cargo build --tests && rm -rf src

FROM api-test-deps AS api-test
COPY apps/api/build.rs ./
COPY apps/api/migrations ./migrations
COPY apps/api/src ./src
COPY apps/api/tests ./tests
RUN touch src/main.rs && cargo test --no-run
CMD ["cargo", "test"]

# ---- Runtime: distroless, non-root ----
FROM gcr.io/distroless/cc-debian12:nonroot AS runtime
WORKDIR /app
COPY --from=api-build /app/target/release/hhd-api /app/hhd-api
COPY --from=web /repo/apps/web/dist /app/static
ENV PORT=8080 STATIC_DIR=/app/static RUST_LOG=info
EXPOSE 8080
USER nonroot
ENTRYPOINT ["/app/hhd-api"]
