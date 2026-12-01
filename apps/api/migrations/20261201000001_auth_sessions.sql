-- SPEC-003 (CHG-006): browser sign-in through the API (ADR 0002). Safe to replay (AC-001-18).

-- One row per sign-in that's under way: GET /api/auth/login writes it, the callback consumes it once.
-- Keyed by the SHA-256 of the random ID in the short-lived hhd_login cookie (AC-003-3).
CREATE TABLE IF NOT EXISTS auth_login (
    id_hash       BYTEA       PRIMARY KEY,
    state         TEXT        NOT NULL,
    nonce         TEXT        NOT NULL,
    pkce_verifier TEXT        NOT NULL,
    return_to     TEXT,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Signed-in sessions, keyed by the SHA-256 of the 256-bit random ID in the hhd_session cookie (AC-003-6).
-- The raw ID is never stored. id_token is only ever sent back to Keycloak as id_token_hint (AC-003-8).
CREATE TABLE IF NOT EXISTS auth_session (
    id_hash      BYTEA       PRIMARY KEY,
    subject      TEXT        NOT NULL,
    name         TEXT        NOT NULL,
    email        TEXT        NOT NULL,
    roles        TEXT[]      NOT NULL,
    id_token     TEXT        NOT NULL,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
