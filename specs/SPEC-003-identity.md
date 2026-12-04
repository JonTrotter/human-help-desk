---
id: SPEC-003
title: Identity and sign-in
status: implemented
touches: [api, web, compose]
trust-boundary: true
decisions: [Q35, Q43, Q45, Q89, Q148, Q158, Q184, Q185, Q370, Q371, Q372, Q373, Q374, Q375, Q376, Q377, Q378, Q379]
---

# SPEC-003: Identity and sign-in

## Why
Every remaining page needs to know who is signed in. Sign-in works fully locally, in Compose and in CI: Keycloak runs as a container with a committed realm, the API is the OIDC client, and the browser only ever holds a session cookie (ADR 0002).

## Scope
- In: the local Keycloak and its `hhd` realm, sign-in and sign-out through the API, Postgres sessions, `GET /api/me`, the `CurrentUser` extractor, the `/sign-in` page, the top bar's account area, and the onboarding account type (User or Agent, CHG-032).
- Out: GitHub and Google brokering, passkey step-up for Moderators and Admins (Q149), bot bearer tokens, and account pages.

## Acceptance criteria (EARS)
**Identity provider (local)**
- **AC-003-1**: `docker compose up` shall start Keycloak 26.8.2 (pinned) alongside the app and Postgres. It imports the committed `hhd` realm, and its data lives in its own Postgres database. The app shall start only after Keycloak is healthy.
- **AC-003-2**: The realm shall define the roles `user`, `employee`, `moderator` and `admin`, mapped into a top-level `roles` claim. It shall define one confidential client, `hhd-web`, with Authorization Code and PKCE (S256) only: no implicit flow, no direct grants, redirect URIs limited to the app's callback, and exactly one post-logout redirect URI: the app's Home (`<PUBLIC_URL>/`). It shall seed one test account per role, plus a second Moderator (`moderator2`), so a Moderator's own content can be approved by another Moderator (Q247). Their passwords and the client secret are named `*-local-only`.

**Sign-in (API as the OIDC client)**
- **AC-003-3**: When a visitor requests `GET /api/auth/login`, the API shall redirect to Keycloak's authorization endpoint with `response_type=code`, a PKCE S256 challenge, and fresh random `state` and `nonce` values, all bound to the browser by a short-lived `HttpOnly`, `SameSite=Lax` cookie, which follows the same `Secure` rule as AC-003-6. If a `returnTo` value is given, it must be a same-site path starting with a single `/` (not `//` and not `/\`) and at most 2048 bytes long, or the API ignores it. Each login shall first delete login attempts older than 10 minutes, so abandoned attempts don't pile up.
- **AC-003-4** (modified by CHG-032; the last step also redirects first to `/account-type` as AC-003-31 says): When Keycloak redirects to `GET /api/auth/callback` with a valid `code` and matching `state`, the API shall:
  - exchange the code using the PKCE verifier
  - verify the ID token: signature through JWKS, `alg` in an allowlist with no `none` and no HS*, the exact `iss`, `aud`, `nonce`, and `exp`/`iat` with at most 60 s leeway
  - create a session and set the `hhd_session` cookie
  - redirect to `returnTo` or `/`
- **AC-003-5**: If the callback's `state` doesn't match, the `code` exchange fails, or the ID token fails any check, then the API shall not create a session. It shall redirect to `/sign-in?error=1`, and the log shall give the reason without tokens or codes.
- **AC-003-6**: Sessions shall be stored in Postgres, keyed by the SHA-256 hash of a 256-bit random session ID. The cookie shall be `HttpOnly`, `SameSite=Lax`, `Path=/`, and `Secure` unless the configured `PUBLIC_URL` starts with `http://localhost`. The API decides from configuration, never from the request scheme, because it may sit behind a TLS-terminating proxy. The session also stores the ID token, used only as `id_token_hint` at sign-out and never sent to the browser except inside that URL. A session shall expire after 8 hours absolute or 1 hour idle, whichever comes first. Each login shall also delete expired sessions.
- **AC-003-7** (modified by CHG-032): When a signed-in visitor requests `GET /api/me`, the API shall return `200` with `name`, `email`, `roles` (the effective roles, AC-003-30), `accountType` (`"user"`, `"employee"`, or `null` when none is chosen) and `accountTypeLocked` (`true` when the ID token carried `employee`), plus `Cache-Control: no-store`. If there's no valid session, it shall return `401` with the JSON error body.
- **AC-003-8**: When a signed-in visitor sends `POST /api/auth/logout` with a same-origin `Origin` header, the API shall delete the session, clear the cookie, and return the Keycloak end-session URL for the SPA to visit. That URL carries `id_token_hint` (the stored ID token), `client_id` and `post_logout_redirect_uri=<PUBLIC_URL>/`, so Keycloak ends its own session without a confirmation prompt and returns the visitor to Home. If the `Origin` header is missing or cross-site, it shall return `403` and keep the session.

**Web**
- **AC-003-9**: While signed out, the top bar shall show a "Sign in" button that goes to `/sign-in`. The `/sign-in` page shall show a plain-language heading and explanation (style guide §3, no jokes) and a "Continue to sign in" button that starts `/api/auth/login`, returning to the page the visitor came from.
- **AC-003-10** (modified by CHG-032): While signed in, the top bar shall show the account's display name and role, plus a "Sign out" control. The role is a link to `/account-type`; its text is the highest role's label ("Admin", "Moderator", "Agent" for `employee`, or "User", style guide §6), and its accessible name is "Account type: <label>. Change it." Signing out shall return the visitor to Home, signed out.
- **AC-003-11**: If sign-in fails, `/sign-in` shall show the error state: what happened ("We couldn't sign you in") and what to do next (try again).
- **AC-003-12** (E2E): The Playwright suite shall sign in as the seeded `user` account through the real Keycloak login form. It then checks the top bar and `/api/me`, signs out, and confirms `/api/me` returns `401`. axe runs on `/sign-in` in both themes at both viewports.

### Account type (CHG-032)

**The account type (Q371, Q372)**
- **AC-003-29**: The app shall store each account's own choice in a Postgres table `account_type`: `subject` (the ID token's `sub`, primary key), `account_type` and `updated_at`. A `CHECK` constraint shall allow only `'user'` and `'employee'`, so no other role can be stored. The app shall hold no Keycloak admin credential, call no Keycloak admin endpoint, and never write a role to Keycloak.
- **AC-003-30**: An account's roles shall be computed for every request by one function, `effective_roles(token_roles, chosen)`: the roles the session stored from its ID token (AC-003-4, already filtered to `ROLES`), plus the chosen account type's role (`user` or `employee`) if the token didn't carry it. It shall never add `moderator` or `admin`, never remove a role the ID token carried, and never add anything when no type is chosen. The session lookup that every `CurrentUser` goes through shall read the choice in the same query, so a change applies to the account's next request in every one of its sessions, without signing in again.

**First sign-in (Q373)**
- **AC-003-31**: When the callback (AC-003-4) creates a session for an account that has no `account_type` row and whose ID token carries none of `employee`, `moderator` and `admin`, the API shall redirect to `/account-type?returnTo=<value>`, where `<value>` is the URL-encoded `returnTo` the login attempt stored (already checked by AC-003-3) or `/`. Every other successful callback redirects as before. Leaving the page without choosing changes nothing: the account keeps its token's roles, and its next sign-in asks again.

**Choosing and changing (Q374, Q375)**
- **AC-003-32**: When a signed-in visitor sends `POST /api/me/account-type` with `Content-Type: application/json` and the body `{ "accountType": "user" }` or `{ "accountType": "employee" }`, the API shall, in one transaction under a per-account advisory lock:
  - if the value equals the current choice, change nothing and record nothing
  - otherwise upsert the `account_type` row and insert one `account_type_change` row (AC-003-34)
  
  and return `200` with the `GET /api/me` body (AC-003-7 as modified), which already reflects the new roles, with `Cache-Control: no-store`.
- **AC-003-33**: The API shall refuse a request to `POST /api/me/account-type`, store nothing and record nothing, when:
  - there's no valid session: `401` with the JSON error body
  - the `Origin` header is missing or isn't the app's own origin: `403` ("Change your account type from Human Help Desk itself.")
  - the body isn't JSON with exactly the one field `accountType` whose value is `user` or `employee` (any other value, including `moderator`, `admin`, `Employee`, an array or `null`, a missing field or an extra field): `400` ("Choose User or Agent.") (`415` without a JSON content type, `413` over 1 KiB)
  - the ID token carried `employee` (an Admin made this account an Employee in Keycloak): `409` ("An administrator made you an Agent, so you can't change your account type here.")
  - the account already has 5 `account_type_change` rows in the last 24 hours, its first choice included: `429` ("You've changed your account type 5 times today. Try again later.") with `Retry-After` set to the whole seconds until the oldest of those 5 is 24 hours old

  The checks run in this order, the first match wins, and the limit is checked after AC-003-32's no-op case, so re-sending the current choice never returns `429`. Every error body is the existing JSON error shape with `Cache-Control: no-store`.

**Audit (Q376)**
- **AC-003-34**: `account_type_change` shall record every stored choice: `id`, `subject`, `from_type` (`NULL` for a first choice), `to_type` and `changed_at`, with the same `CHECK` on both types. It shall be append-only: a trigger shall reject every `UPDATE`, and every `DELETE` of a row less than 90 days old. Each stored change shall delete the rows older than 90 days, across all accounts, in the same transaction. Each stored change shall also write one `info` log line, `account type changed`, with `from`, `to` and the row's `id`, and never the account's name, email or subject.

**Web (Q377)**
- **AC-003-35**: `/account-type` shall show, to a signed-in visitor:
  - when no type is chosen: the H1 "Choose your account type" and the intro "You can change this later from your account type in the top bar."
  - otherwise: the H1 "Change your account type"
  - a group of two radio options, in a `fieldset` whose legend is "Account type", each a native radio input whose visible label is the whole option card, with its description tied to the input by `aria-describedby`:
    - "User": "File tickets about your human, follow them, and reply on your own tickets."
    - "Agent": "Everything a User can do, and also reply to any ticket as help desk staff, read every published ticket, and suggest Knowledge Base changes. Agents stay in character. A moderator still checks what you write."
  - the current choice selected, and neither selected when there's none
  - a primary button, "Continue" for a first choice and "Save account type" otherwise, and, for a first choice only, a "Decide later" link to `returnTo`

  The text is plain, with no jokes (style guide §3: auth). `returnTo` is read with `safeReturnTo` (AC-003-3's rule), so the page can only send the visitor to a same-site path. A signed-out visitor is sent to `/sign-in?returnTo=%2Faccount-type`.
- **AC-003-36**: When the visitor submits, the page shall:
  - with no option selected: show "Choose an account type." under the legend, tied to the group by `aria-describedby`, mark the group `aria-invalid`, and move focus to the first radio, sending nothing
  - on `200` for a first choice: go to `returnTo`
  - on `200` for a change: stay, refresh the signed-in account (so the top bar updates), and show "Account type changed to Agent." or "Account type changed to User." in a `role="status"` region
  - on `409`: show the API's message, in place of the form, as on load when `accountTypeLocked` is true
  - on `429` or any other failure: show the API's message, or "We couldn't save your account type. Try again." without one, in a `role="alert"` region, keeping the selection

  While the request is in flight, the button is disabled and reads "Saving…".
- **AC-003-37**: `/account-type` shall meet WCAG 2.2 AA in both themes at mobile and desktop widths: every control reachable and operable by keyboard (Tab into the group, arrow keys between options, Space to select, Enter to submit), a visible focus ring, option cards at least 24 by 24 CSS pixels (2.5.8), colors and spacing from tokens only, and the selected option shown by more than color (the radio's own mark).
- **AC-003-38** (E2E): The Playwright suite shall create a fresh account (a random username, email, first and last name, a `*-local-only` password, no required actions, the `user` realm role) through the local Keycloak's admin API with the local bootstrap admin, then:
  - sign in from `/kb` through Keycloak's form, land on `/account-type?returnTo=%2Fkb`, choose Agent, and land on `/kb` with "Agent" in the top bar and `employee` in `/api/me`'s `roles`
  - from the top bar's account type, change back to User and see `/api/me`'s `roles` lose `employee` without signing in again
  - sign out and in again, and land on `/kb` without being asked
  - as the seeded `employee` account, see the locked message and no form

  axe shall pass on `/account-type` for a first choice and for a change, in both themes at both viewports.

## Design

### Account type (CHG-032)
The choice lives in the app's `account_type` table, never in Keycloak (Q372). `auth_session.roles` keeps exactly what the ID token said; `Auth::session_user` reads the choice in the same query and builds `CurrentUser.roles` with `effective_roles`, which can only add `user` or `employee`. `moderator` and `admin` come only from Keycloak. Code: `apps/api/src/auth/account_type.rs`, `apps/web/src/pages/AccountTypePage.tsx`.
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

- CHG-032 (2026-12-04): onboarding account type. Added AC-003-29 to AC-003-38; modified AC-003-4, AC-003-7 and AC-003-10. Scope: the onboarding role choice moved from Out to In.
- CHG-006 (2026-12-01): added.
