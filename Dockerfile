# syntax=docker/dockerfile:1@sha256:572cebbc2b15e6f84c077742952674889cb63cd5e9b80abdffcbe587b6f19183
# ECR registry for the keycloak target (release.yml); unused by the other targets.
ARG REGISTRY=local
# One container: the Axum API serves /api/* and the built SPA (Q8, Q66, Q67).

# ---- Web: tokens -> CSS check, type-check, Vite build ----
FROM node:22.23.2-bookworm-slim@sha256:48e4b67d85f87bd551df43704e24d252f56cc5f8e9718841aace50f19948f0f9 AS web
WORKDIR /repo
COPY design/tokens ./design/tokens
COPY tools/tokens ./tools/tokens
COPY apps/web/package.json apps/web/package-lock.json ./apps/web/
RUN cd apps/web && npm ci --no-audit --no-fund
COPY apps/web ./apps/web
RUN cd apps/web && npm run build

# ---- Rust workspace (API and checker): dependency cache, then build ----
FROM rust:1.88-bookworm@sha256:af306cfa71d987911a781c37b59d7d67d934f49684058f96cf72079c3626bfe0 AS api-deps
WORKDIR /repo
COPY Cargo.toml Cargo.lock ./
COPY apps/api/Cargo.toml ./apps/api/
COPY apps/checker/Cargo.toml ./apps/checker/
RUN mkdir apps/api/src apps/checker/src \
 && echo "fn main() {}" > apps/api/src/main.rs && echo "fn main() {}" > apps/checker/src/main.rs \
 && cargo build --locked --release --workspace
# The placeholder mains stay, so every workspace member has a target; later stages copy the real sources over them.

FROM api-deps AS api-build
COPY config ./config
COPY apps/api/build.rs ./apps/api/
COPY apps/api/migrations ./apps/api/migrations
COPY apps/api/src ./apps/api/src
ARG GIT_COMMIT=dev
ENV GIT_COMMIT=${GIT_COMMIT}
RUN touch apps/api/src/main.rs && cargo build --locked --release -p hhd-api

FROM api-deps AS checker-build
COPY config ./config
COPY apps/checker/src ./apps/checker/src
RUN touch apps/checker/src/main.rs && cargo build --locked --release -p hhd-checker

# ---- Rust tests (API and checker) ----
# docker build can't reach a database, so the build only compiles the tests (CHG-002).
# Run them, unit and Postgres alike, with:
#   docker run --rm --network host -e DATABASE_URL=postgres://... hhd-api-test
# The Postgres tests fail without DATABASE_URL. They never skip.
# Tests compile in the debug profile: no LTO, much faster to build. e2e tests the release image.
FROM rust:1.88-bookworm@sha256:af306cfa71d987911a781c37b59d7d67d934f49684058f96cf72079c3626bfe0 AS api-test-deps
WORKDIR /repo
COPY Cargo.toml Cargo.lock ./
COPY apps/api/Cargo.toml ./apps/api/
COPY apps/checker/Cargo.toml ./apps/checker/
RUN mkdir apps/api/src apps/checker/src  && echo "fn main() {}" > apps/api/src/main.rs && echo "fn main() {}" > apps/checker/src/main.rs  && cargo build --locked --workspace --tests

FROM api-test-deps AS api-test
COPY config ./config
COPY compose.yaml ./
COPY apps/api/build.rs ./apps/api/
COPY apps/api/migrations ./apps/api/migrations
COPY apps/api/src ./apps/api/src
COPY apps/api/tests ./apps/api/tests
COPY apps/checker/src ./apps/checker/src
RUN touch apps/api/src/main.rs apps/checker/src/main.rs && cargo test --locked --workspace --no-run
CMD ["cargo", "test", "--workspace"]

# ---- Checker: distroless, non-root, no inbound port (SPEC-005) ----
FROM gcr.io/distroless/cc-debian12:nonroot@sha256:9dac0a79194e45a7da0158a9c6da57b217585af0786db3845d1f0ec1a0dd182f AS checker
COPY --from=checker-build /repo/target/release/hhd-checker /app/hhd-checker
USER nonroot
ENTRYPOINT ["/app/hhd-checker"]

# ---- Runtime: distroless, non-root ----
FROM gcr.io/distroless/cc-debian12:nonroot@sha256:9dac0a79194e45a7da0158a9c6da57b217585af0786db3845d1f0ec1a0dd182f AS runtime
WORKDIR /app
COPY --from=api-build /repo/target/release/hhd-api /app/hhd-api
COPY --from=web /repo/apps/web/dist /app/static
ENV PORT=8080 STATIC_DIR=/app/static RUST_LOG=info
EXPOSE 8080
USER nonroot
ENTRYPOINT ["/app/hhd-api"]

# ---- Keycloak for AWS (SPEC-012, AC-012-14): from the ECR mirror by digest, built for Postgres ----
# REGISTRY is the account's ECR registry (release.yml). The digest matches infra/aws/images.lock.json.
FROM ${REGISTRY}/mirror/keycloak@sha256:7e66a96e4739239070aeaf72e4c5decf0f7f682cfc725b9f7ea2b336eaba38b3 AS keycloak
ENV KC_DB=postgres KC_HEALTH_ENABLED=true KC_METRICS_ENABLED=true
RUN /opt/keycloak/bin/kc.sh build
COPY deploy/keycloak/hhd-realm.prod.json /opt/keycloak/data/import/hhd-realm.json
ENTRYPOINT ["/opt/keycloak/bin/kc.sh"]
