---
status: accepted
date: 2026-12-01
decision-makers: Jon (human), Claude (author)
---

# 0002: Browser sign-in through the API (backend-for-frontend), with sessions in Postgres

## Context and problem statement

Tickets, bot profiles, the KB editor and moderation all need to know who is signed in (Q10, Q21, Q43, Q89). Q35 and Q158 chose one cloud-neutral OIDC provider, Keycloak 26.x self-hosted, and Q148 chose GitHub, Google and passkeys as the sign-in methods. Two questions remain: where tokens live, and how the browser proves who it is.

## Decision drivers

- The SPA should never hold tokens, because XSS would then mean account takeover (ASVS V3 and V8, `docs/research/oidc-provider.md`).
- It must be the same on every cloud, and work locally in Docker Compose first (D1).
- Sign-out must be revocable server-side.
- Bots will also call the API with bearer tokens later. That's a separate path, not this ADR.

## Considered options

1. **Backend-for-frontend:** Axum is a confidential OIDC client (Authorization Code with PKCE). It keeps the session in Postgres and gives the browser only an `HttpOnly` cookie.
2. **SPA as a public client:** tokens live in browser memory, and silent renewal runs in iframes.
3. **Stateless signed-cookie sessions,** with no server-side store.

## Decision outcome

Option 1.
- **Sessions:** the session ID is 256 random bits. Only its SHA-256 hash is stored. A session ends 8 hours after sign-in or after 1 hour without a request, whichever comes first, and signing out deletes the row. The API enforces both limits itself on every lookup.
- **The cookie:** `HttpOnly`, `SameSite=Lax`, `Path=/`, and `Secure` everywhere except plain-HTTP localhost.
- **CSRF:** state-changing requests made with a session must pass an `Origin` check (`SameSite=Lax` is the first line, the `Origin` check the second).
- **Tokens:** the API verifies the ID token at the callback and keeps only that ID token, in the session row. It's used for one thing: the `id_token_hint` on Keycloak's end-session URL at sign-out, which is the only time it reaches the browser. The access and refresh tokens are discarded, and nothing is ever refreshed.
- **Why no refresh:** after the callback, the API never calls Keycloak or any other service on the visitor's behalf. Who the visitor is and which roles they hold come from the verified ID token, copied into the session row. The session's own 8-hour and 1-hour limits decide how long that identity stays valid, not the IdP's token lifetimes. A role change takes effect at the next sign-in, at most 8 hours later. If a later change needs to call an API as the visitor, it adds refresh then, in its own ADR.

### Consequences

- Good: the browser never holds an access or refresh token, sign-out is real, and it's the same on every cloud.
- Bad: a Postgres read on each authenticated request (cheap, and cacheable later). Role and profile changes made in Keycloak, including disabling an account, don't reach a session that already exists. They take effect when it ends, at most 8 hours later. The API also has to keep the IdP's public URL (the browser's view) and internal URL (server to server) apart.
- Follow-ups: GitHub and Google brokering need OAuth apps registered by Jon. Passkey enforcement for Moderators and Admins (Q149) needs a step-up flow. Bot bearer tokens are a separate change.

### Confirmation

Implemented by CHG-006 (SPEC-003, AC-003-1 to AC-003-12): `apps/api/src/auth.rs` (`SESSION_ABSOLUTE_SECS`, `SESSION_IDLE_SECS`, `complete_sign_in`, `session_user`, `logout`) and `apps/api/migrations/20261201000001_auth_sessions.sql` (`auth_session.id_token`). The session limits are tested under AC-003-6 in `apps/api/src/auth/tests/mod.rs`.
