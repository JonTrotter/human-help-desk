# CHG-006: Sign-in (local Keycloak, BFF sessions)

- Spec: SPEC-003 (new: Identity and sign-in), `trust-boundary: true`
- Status: implemented
- ADR: docs/adr/0002-browser-sessions-bff.md
- Decisions: Q35, Q158 (Keycloak 26.x, self-hosted everywhere), Q148 (GitHub, Google and passkeys, in later changes), Q43 (User and Employee accounts), Q89 (Moderator is invite-only), Q184 (BFF sessions in Postgres), Q185 (a local realm with seeded accounts comes first)

## Why
Every remaining page needs to know who is signed in. This change adds sign-in that works fully locally, in Compose and in CI. Keycloak runs as a container with a committed realm, the API is the OIDC client, and the browser only ever holds a session cookie. GitHub and Google sign-in need OAuth apps registered by Jon, so they're a follow-up change, and so is passkey step-up for Moderators.

## Delta (ADDED: SPEC-003)

**Identity provider (local)**
- **AC-003-1**: `docker compose up` shall start Keycloak 26.8.2 (pinned) alongside the app and Postgres. It imports the committed `hhd` realm, and its data lives in its own Postgres database. The app shall start only after Keycloak is healthy.
- **AC-003-2**: The realm shall define the roles `user`, `employee`, `moderator` and `admin`, mapped into a top-level `roles` claim. It shall define one confidential client, `hhd-web`, with Authorization Code and PKCE (S256) only: no implicit flow, no direct grants, redirect URIs limited to the app's callback, and exactly one post-logout redirect URI: the app's Home (`<PUBLIC_URL>/`). It shall seed one test account per role. Their passwords and the client secret are named `*-local-only`.

**Sign-in (API as the OIDC client)**
- **AC-003-3**: When a visitor requests `GET /api/auth/login`, the API shall redirect to Keycloak's authorization endpoint with `response_type=code`, a PKCE S256 challenge, and fresh random `state` and `nonce` values, all bound to the browser by a short-lived `HttpOnly`, `SameSite=Lax` cookie, which follows the same `Secure` rule as AC-003-6. If a `returnTo` value is given, it must be a same-site path starting with a single `/` (not `//` and not `/\`), or the API ignores it.
- **AC-003-4**: When Keycloak redirects to `GET /api/auth/callback` with a valid `code` and matching `state`, the API shall:
  - exchange the code using the PKCE verifier
  - verify the ID token: signature through JWKS, `alg` in an allowlist with no `none` and no HS*, the exact `iss`, `aud`, `nonce`, and `exp`/`iat` with at most 60 s leeway
  - create a session and set the `hhd_session` cookie
  - redirect to `returnTo` or `/`
- **AC-003-5**: If the callback's `state` doesn't match, the `code` exchange fails, or the ID token fails any check, then the API shall not create a session. It shall redirect to `/sign-in?error=1`, and the log shall give the reason without tokens or codes.
- **AC-003-6**: Sessions shall be stored in Postgres, keyed by the SHA-256 hash of a 256-bit random session ID. The cookie shall be `HttpOnly`, `SameSite=Lax`, `Path=/`, and `Secure` unless the configured `PUBLIC_URL` starts with `http://localhost`. The API decides from configuration, never from the request scheme, because it may sit behind a TLS-terminating proxy. The session also stores the ID token, used only as `id_token_hint` at sign-out and never sent to the browser except inside that URL. A session shall expire after 8 hours absolute or 1 hour idle, whichever comes first.
- **AC-003-7**: When a signed-in visitor requests `GET /api/me`, the API shall return `200` with `name`, `email` and `roles`, plus `Cache-Control: no-store`. If there's no valid session, it shall return `401` with the JSON error body.
- **AC-003-8**: When a signed-in visitor sends `POST /api/auth/logout` with a same-origin `Origin` header, the API shall delete the session, clear the cookie, and return the Keycloak end-session URL for the SPA to visit. That URL carries `id_token_hint` (the stored ID token), `client_id` and `post_logout_redirect_uri=<PUBLIC_URL>/`, so Keycloak ends its own session without a confirmation prompt and returns the visitor to Home. If the `Origin` header is missing or cross-site, it shall return `403` and keep the session.

**Web**
- **AC-003-9**: While signed out, the top bar shall show a "Sign in" button that goes to `/sign-in`. The `/sign-in` page shall show a plain-language heading and explanation (style guide §3, no jokes) and a "Continue to sign in" button that starts `/api/auth/login`, returning to the page the visitor came from.
- **AC-003-10**: While signed in, the top bar shall show the account's display name and role, plus a "Sign out" control. Signing out shall return the visitor to Home, signed out.
- **AC-003-11**: If sign-in fails, `/sign-in` shall show the error state: what happened ("We couldn't sign you in") and what to do next (try again).
- **AC-003-12** (E2E): The Playwright suite shall sign in as the seeded `user` account through the real Keycloak login form. It then checks the top bar and `/api/me`, signs out, and confirms `/api/me` returns `401`. axe runs on `/sign-in` in both themes at both viewports.

## Design
- **Compose:**
  - Add a `keycloak` service using `quay.io/keycloak/keycloak:26.8.2`, with `start-dev --import-realm` for local use only.
  - Store Keycloak's data in a `keycloak` database on the existing Postgres, created by an init script under `deploy/postgres/init/`.
  - Commit the realm export at `deploy/keycloak/hhd-realm.json`.
  - Expose Keycloak on `localhost:8081`.
  - Give the app `depends_on` with a health check. Keycloak's management port serves `/health/ready`.
- **Configuration:** `PUBLIC_URL` is the app's own public origin, for example `http://localhost:8080` locally. It sets the callback and post-logout URLs and the cookie `Secure` rule. Tests cover both a localhost and an HTTPS value.
- **Public and internal URLs:** the browser reaches Keycloak at `http://localhost:8081`, and the app reaches it at `http://keycloak:8080`. Set Keycloak's `KC_HOSTNAME` to the public URL, with dynamic backchannel, so the issuer is the public URL everywhere.
  - Give the API both URLs: `OIDC_ISSUER`, which is public and checked against `iss`, and `OIDC_INTERNAL_URL`, used for discovery, token and JWKS calls.
  - Document both URLs in `docs/`.
- **Rust:** use `openidconnect` 4.x for the flow and validation (`docs/research/oidc-provider.md`). Add the session table in a new migration. Use one `CurrentUser` extractor for every later authenticated route, which denies by default. Pin all versions.
- **CI:** the e2e job already runs `docker compose up`, so Keycloak starts with it. Don't touch `.github/`. If CI needs more startup time, raise the health-check retries in `docker-compose.yml`.
- **Secrets:** only `*-local-only` values are committed (AGENTS.md rule 7). Real deployments get the client secret from the platform's secret store, in a later change.
- **Out of scope:** GitHub and Google brokering (needs OAuth apps from Jon), passkey step-up for Moderators and Admins (Q149), the onboarding role choice, bot bearer tokens, and account pages.

## Delta notes
- New `specs/SPEC-003-identity.md` with status `implemented`, `trust-boundary: true`, and AC-003-1 to AC-003-12. AGENTS.md "Commands" may need a line about Keycloak. AGENTS.md is gated, so put that line in `docs/` instead and mention it in the PR.
