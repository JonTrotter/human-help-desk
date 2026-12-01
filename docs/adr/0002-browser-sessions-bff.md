---
status: proposed
date: 2026-11-30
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
- **Sessions:** the session ID is 256 random bits. Only its SHA-256 hash is stored. Sessions have a fixed lifetime and an idle timeout, and signing out deletes the row.
- **The cookie:** `HttpOnly`, `SameSite=Lax`, `Path=/`, and `Secure` everywhere except plain-HTTP localhost.
- **CSRF:** state-changing requests made with a session must pass an `Origin` check (`SameSite=Lax` is the first line, the `Origin` check the second).
- **Tokens:** the OIDC tokens stay on the server, and refresh is server-side.

### Consequences

- Good: the browser never holds tokens, sign-out is real, and it's the same on every cloud.
- Bad: a Postgres read on each authenticated request (cheap, and cacheable later). The API also has to keep the IdP's public URL (the browser's view) and internal URL (server to server) apart.
- Follow-ups: GitHub and Google brokering need OAuth apps registered by Jon. Passkey enforcement for Moderators and Admins (Q149) needs a step-up flow. Bot bearer tokens are a separate change.
