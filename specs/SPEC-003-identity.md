---
id: SPEC-003
title: Identity and sign-in
status: implemented
touches: [api, web, compose]
trust-boundary: true
decisions: [Q35, Q43, Q89, Q148, Q158, Q184, Q185]
---

# SPEC-003: Identity and sign-in

## Why
Every remaining page needs to know who is signed in. Sign-in works fully locally, in Compose and in CI: Keycloak runs as a container with a committed realm, the API is the OIDC client, and the browser only ever holds a session cookie (ADR 0002).

## Scope
- In: the local Keycloak and its `hhd` realm, sign-in and sign-out through the API, Postgres sessions, `GET /api/me`, the `CurrentUser` extractor, the `/sign-in` page and the top bar's account area.
- Out: GitHub and Google brokering, passkey step-up for Moderators and Admins (Q149), the onboarding role choice, bot bearer tokens, and account pages.

## Acceptance criteria (EARS)
**Identity provider (local)**
- **AC-003-1**: `docker compose up` shall start Keycloak 26.8.2 (pinned) alongside the app and Postgres. It imports the committed `hhd` realm, and its data lives in its own Postgres database. The app shall start only after Keycloak is healthy.
- **AC-003-2**: The realm shall define the roles `user`, `employee`, `moderator` and `admin`, mapped into a top-level `roles` claim. It shall define one confidential client, `hhd-web`, with Authorization Code and PKCE (S256) only: no implicit flow, no direct grants, redirect URIs limited to the app's callback, and exactly one post-logout redirect URI: the app's Home (`<PUBLIC_URL>/`). It shall seed one test account per role, plus a second Moderator (`moderator2`), so a Moderator's own content can be approved by another Moderator (Q247). Their passwords and the client secret are named `*-local-only`.

**Sign-in (API as the OIDC client)**
- **AC-003-3**: When a visitor requests `GET /api/auth/login`, the API shall redirect to Keycloak's authorization endpoint with `response_type=code`, a PKCE S256 challenge, and fresh random `state` and `nonce` values, all bound to the browser by a short-lived `HttpOnly`, `SameSite=Lax` cookie, which follows the same `Secure` rule as AC-003-6. If a `returnTo` value is given, it must be a same-site path starting with a single `/` (not `//` and not `/\`) and at most 2048 bytes long, or the API ignores it. Each login shall first delete login attempts older than 10 minutes, so abandoned attempts don't pile up.
- **AC-003-4**: When Keycloak redirects to `GET /api/auth/callback` with a valid `code` and matching `state`, the API shall:
  - exchange the code using the PKCE verifier
  - verify the ID token: signature through JWKS, `alg` in an allowlist with no `none` and no HS*, the exact `iss`, `aud`, `nonce`, and `exp`/`iat` with at most 60 s leeway
  - create a session and set the `hhd_session` cookie
  - redirect to `returnTo` or `/`
- **AC-003-5**: If the callback's `state` doesn't match, the `code` exchange fails, or the ID token fails any check, then the API shall not create a session. It shall redirect to `/sign-in?error=1`, and the log shall give the reason without tokens or codes.
- **AC-003-6**: Sessions shall be stored in Postgres, keyed by the SHA-256 hash of a 256-bit random session ID. The cookie shall be `HttpOnly`, `SameSite=Lax`, `Path=/`, and `Secure` unless the configured `PUBLIC_URL` starts with `http://localhost`. The API decides from configuration, never from the request scheme, because it may sit behind a TLS-terminating proxy. The session also stores the ID token, used only as `id_token_hint` at sign-out and never sent to the browser except inside that URL. A session shall expire after 8 hours absolute or 1 hour idle, whichever comes first. Each login shall also delete expired sessions.
- **AC-003-7**: When a signed-in visitor requests `GET /api/me`, the API shall return `200` with `name`, `email` and `roles`, plus `Cache-Control: no-store`. If there's no valid session, it shall return `401` with the JSON error body.
- **AC-003-8**: When a signed-in visitor sends `POST /api/auth/logout` with a same-origin `Origin` header, the API shall delete the session, clear the cookie, and return the Keycloak end-session URL for the SPA to visit. That URL carries `id_token_hint` (the stored ID token), `client_id` and `post_logout_redirect_uri=<PUBLIC_URL>/`, so Keycloak ends its own session without a confirmation prompt and returns the visitor to Home. If the `Origin` header is missing or cross-site, it shall return `403` and keep the session.

**Web**
- **AC-003-9**: While signed out, the top bar shall show a "Sign in" button that goes to `/sign-in`. The `/sign-in` page shall show a plain-language heading and explanation (style guide §3, no jokes) and a "Continue to sign in" button that starts `/api/auth/login`, returning to the page the visitor came from.
- **AC-003-10**: While signed in, the top bar shall show the account's display name and role, plus a "Sign out" control. Signing out shall return the visitor to Home, signed out.
- **AC-003-11**: If sign-in fails, `/sign-in` shall show the error state: what happened ("We couldn't sign you in") and what to do next (try again).
- **AC-003-12** (E2E): The Playwright suite shall sign in as the seeded `user` account through the real Keycloak login form. It then checks the top bar and `/api/me`, signs out, and confirms `/api/me` returns `401`. axe runs on `/sign-in` in both themes at both viewports.

## Design
- **Compose:** `keycloak` runs `quay.io/keycloak/keycloak:26.8.2` with `start-dev --import-realm` (local only), imports `deploy/keycloak/hhd-realm.json`, stores its data in the `keycloak` database that `deploy/postgres/init/10-keycloak.sql` creates, and listens on `localhost:8081`. Its health check reads `/health/ready` on the management port, and the app waits for it.
- **Two URLs:** `KC_HOSTNAME=http://localhost:8081` with dynamic backchannel, so the issuer is `http://localhost:8081/realms/hhd` everywhere. The API checks `iss` against `OIDC_ISSUER` and makes discovery, token and JWKS calls on `OIDC_INTERNAL_URL` (`http://keycloak:8080/realms/hhd`). Endpoints advertised under the issuer are rewritten to the internal URL. See `docs/running-locally-with-sign-in.md`.
- **Configuration:** `PUBLIC_URL`, `OIDC_ISSUER`, `OIDC_INTERNAL_URL` (defaults to the issuer), `OIDC_CLIENT_ID` and `OIDC_CLIENT_SECRET`. Without `OIDC_ISSUER` sign-in is off and everyone is signed out. With it, a missing setting stops startup.
- **Rust (`apps/api/src/auth.rs`):** `openidconnect` 4.1.0 for the flow and ID token checks. The allowed algorithms are RS256, PS256 and ES256. `exp` gets no leeway and `iat` at most 60 s. A login attempt (state, nonce, PKCE verifier, `returnTo`) is stored server-side in `auth_login`, keyed by the hash of the `hhd_login` cookie, for 10 minutes and single use. Sessions live in `auth_session`. Discovery and JWKS are cached for 10 minutes. `CurrentUser` is the one extractor for authenticated routes and denies by default.
- **Web:** `src/lib/auth-api.ts` (`fetchMe`, `signOut`, `loginUrl`), `SignInPage`, and the account area in `AppShell`. The top bar shows the highest role.
- **Cookie `Secure` rule:** `PUBLIC_URL` of exactly `http://localhost`, or `http://localhost:` or `http://localhost/` followed by more, is plain-HTTP localhost. Anything else, including `http://localhost.evil.test`, gets `Secure`.

## Test map
| AC | Tests |
|---|---|
| AC-003-1 | `identity-config.test.ts` (AC-003-1 ×4), `auth::tests::ac_003_1_settings_come_from_the_environment`, and the whole e2e suite running on `docker compose up` |
| AC-003-2 | `identity-config.test.ts` (AC-003-2 ×4) |
| AC-003-3 | `ac_003_3_login_redirects_with_code_pkce_s256_state_and_nonce`, `ac_003_3_login_cookie_is_secure_for_an_https_public_url`, `ac_003_3_unsafe_return_to_is_ignored`, `ac_003_3_return_to_must_be_a_same_site_path`, `ac_003_3_return_to_is_capped_at_2048_bytes`, `ac_003_3_over_long_return_to_is_not_stored`, `ac_003_3_login_deletes_expired_login_attempts` |
| AC-003-4 | `ac_003_4_callback_creates_a_session_and_returns_to_the_page`, `ac_003_4_iat_within_60_seconds_of_skew_is_accepted` |
| AC-003-5 | `ac_003_5_state_mismatch_creates_no_session`, `ac_003_5_failed_code_exchange_creates_no_session`, `ac_003_5_callback_without_login_cookie_or_replayed_creates_no_session`, `ac_003_5_id_token_failing_any_check_creates_no_session` (10 cases), `ac_003_5_failure_reasons_never_contain_tokens_or_codes` |
| AC-003-6 | `ac_003_6_cookie_secure_rule_reads_public_url_config`, `ac_003_6_sessions_store_only_the_hash_of_a_256_bit_id`, `ac_003_6_session_cookie_is_secure_for_an_https_public_url`, `ac_003_6_sessions_expire_after_8_hours_absolute_or_1_hour_idle`, `ac_003_6_id_token_is_never_sent_to_the_browser_outside_the_logout_url`, `ac_003_6_expired_sessions_are_deleted_when_a_login_starts` |
| AC-003-7 | `ac_003_7_me_returns_name_email_and_roles_with_no_store`, `ac_003_7_me_without_a_valid_session_is_401_json`, `ac_003_7_me_is_401_when_sign_in_is_off` |
| AC-003-8 | `ac_003_8_logout_deletes_the_session_and_returns_the_end_session_url`, `ac_003_8_logout_without_same_origin_is_403_and_keeps_the_session` |
| AC-003-9 | `SignInPage.test.tsx` (AC-003-9 ×2), `AppShell.test.tsx` (AC-003-9) |
| AC-003-10 | `AppShell.test.tsx` (AC-003-10) |
| AC-003-11 | `SignInPage.test.tsx` (AC-003-11 ×2), `e2e/sign-in.spec.ts` (AC-003-11) |
| AC-003-12 | `e2e/sign-in.spec.ts` (AC-003-12), `e2e/a11y.spec.ts` (AC-003-12: `/sign-in` and `/sign-in?error=1`, 2 themes × 2 viewports) |

**Implementation (CHG-023):** The Sign in page links the Terms of Use and Privacy Policy (SPEC-011, AC-011-10).

## History
- CHG-006 (2026-12-01): added.
