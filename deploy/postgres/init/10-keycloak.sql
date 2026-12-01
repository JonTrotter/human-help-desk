-- SPEC-003 (CHG-006, AC-003-1): Keycloak keeps its data in its own database on the app's Postgres.
-- Postgres runs this only when it creates a fresh data volume. See docs/running-locally-with-sign-in.md.
CREATE USER keycloak WITH PASSWORD 'keycloak-local-only';
CREATE DATABASE keycloak OWNER keycloak;
