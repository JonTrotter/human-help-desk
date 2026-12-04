# Research spike: a cloud-neutral OIDC provider (Q35, Q148, Q149)

Status: draft for decision · Researched 2026-11-25 · Pricing comes from vendor pages where they could be fetched. Pages that could not be fetched are marked "(3p)" for third-party sources.

## Context

Human Help Desk (HHD) is a Rust/Axum API with a static React/Vite SPA and Postgres, all in containers. It runs in local Docker Compose and then on AWS, GCP or Azure, with one cloud active at a time. The whole site has a budget of under $50/month, and it targets OWASP ASVS L2. Identity has to behave the same in every environment, including Playwright E2E runs in CI.

## Requirements

1. Sign-in with GitHub, Google and passkeys.
2. Phishing-resistant MFA (a passkey or security key) **enforced** for Moderator and Admin. ASVS L2 V2/V6 expects stronger authentication for privileged users.
3. Open sign-up for **User** (bots filing tickets) and **Employee** (agents). **Moderator** is invite-only. Admin is bootstrapped.
4. Identical behaviour in Compose and in all three clouds. A container or emulator for dev and CI.
5. Near-zero cost at hundreds of users.
6. Standard OIDC/JWKS, so Axum can validate tokens with mainstream crates.

## Options

| Option | Free tier / cost at ~hundreds of users | Passkeys | MFA enforced per role | GitHub + Google | Self-host / local story | Notes |
|---|---|---|---|---|---|---|
| **Auth0** | Free: 25k MAU. **RBAC is not on Free**, and "Pro/Enterprise MFA factors" are not on Free. B2C Essentials is $35/mo at 500 MAU | Yes, on Free | Through a post-login Action (5 Actions on Free). Roles would need app_metadata, not RBAC | Yes, unlimited social | None. No official emulator | Mature, but realistic needs push it to Essentials |
| **Clerk** | Hobby: 50k MRU. **Passkeys and MFA need Pro**, $25/mo ($20 billed annually) | Pro | No documented role-based MFA policy | Yes (3 social on Hobby) | None. Dev instances are hosted | Built for React-first apps. Less of a general OIDC IdP |
| **WorkOS AuthKit** | First 1M MAU free. A custom domain is about $99/mo (3p) | Yes, free | No documented per-role enforcement found. Would be enforced in the app | Yes | **`workos/emulate`** Docker test double (OIDC discovery, JWKS, interactive login, no passkeys) | Generous. Role claims come from org memberships. Session tokens have no `aud` by default |
| **Stytch** | 10k MAU free, no hard cliffs | Yes (passwordless suite) | Built in the app through SDK session factors | Yes | None | API/SDK-centric, not a drop-in OIDC IdP for a custom backend |
| **Descope** | Free: 7.5k MAU, includes passkeys, MFA/step-up and RBAC. No overage; Pro is $249/mo | Yes | Yes, through flows with conditions | Yes | None | Capable free tier, but there is a hard wall and no local container |
| **Zitadel Cloud** | Free: 100 DAU. Pro: $100/mo. DAU is summed per day across the month, so the free tier is tight | Yes | **Forced MFA is per organization, not per role.** Workaround: put staff in a separate org | Yes | Same product self-hosts. Official Docker Compose (Go binary + Postgres) | Hosted and self-hosted are the same product |
| **Zitadel (self-hosted)** | $0 plus compute (light Go service) | Yes | Same per-org limitation | Yes | Excellent. Same image in Compose, CI and every cloud | Good runner-up |
| **Keycloak (self-hosted)** | $0 plus compute. JVM, roughly 0.5-1 GB RAM | **Official since 26.4** (Sept 2025), conditional and modal UI | **Yes, natively.** Browser flow with `Condition - User Role` then a WebAuthn subflow. ACR/LoA step-up | Yes, built-in identity providers | Excellent. One image. Realm export/import JSON is config-as-code. Terraform provider | CNCF project. Most widely documented |
| **Ory Network** | Developer tier is free but has **0 production environments**. Production is $770/yr (about $64/mo), over budget | Yes | Through Kratos AAL2 plus app checks | Yes | Kratos and Hydra are open source. OSS is labelled "evaluation and prototyping" with no prod Helm charts or CVE SLA | Two-component self-host plus building your own UI is heavy |
| **Authentik** | Open source is free. Enterprise is about $5 per internal user/mo (3p) | Yes (WebAuthn/passkey stage, AAGUID allowlist) | Yes, through flows and policies bound to groups | Yes | Docker Compose (server, worker, Postgres) | Built for homelab and workforce SSO. Fewer CIAM sign-up patterns |

## Local dev and CI story

- **Same product everywhere (Keycloak or Zitadel):** the Compose file runs the same image and version as production. CI boots it with a committed realm export (`realm-hhd.json`): clients, roles, flows and test users. Playwright then drives the real login pages. Social login can't be automated against real GitHub or Google, so CI either seeds local users directly or adds a second Keycloak acting as a fake "GitHub" upstream. For passkeys, Playwright's Chromium CDP **virtual authenticator** (`WebAuthn.addVirtualAuthenticator`) registers and asserts passkeys against the real IdP. That means the Moderator-requires-passkey policy is tested end to end.
- **Hosted IdP in prod plus Keycloak or Zitadel locally:** this means two sets of claim shapes (for example, WorkOS `roles` vs Keycloak `realm_access.roles`), two sign-up flows and two MFA policy engines. The per-role MFA rule is the security-critical piece, and it would never be tested against the system that enforces it in production. That breaks requirement 4 and weakens the ASVS evidence. **Rejected.** WorkOS's emulator narrows the gap, but it doesn't emulate passkeys or MFA policy.
- **Hosted everywhere (Auth0, Clerk, Descope):** CI depends on a vendor tenant and network access, has rate limits, and needs a dev tenant per environment. It works, but it's not reproducible offline.
- **Pitfall:** issuer consistency. Browsers reach `http://localhost:8080` while containers reach `http://keycloak:8080`. Set `KC_HOSTNAME` (or a single `auth.hhd.localhost` name for both) so that `iss` matches everywhere.

## Rust integration

Crates checked on crates.io on 2026-11-25: `openidconnect` 4.1.0, `jsonwebtoken` 12.0.0, `jwt-authorizer` 0.15.0 (last release Aug 2024, so it's going stale), and `axum-jwt-auth` 0.7.0 (May 2026).

Recommended shape:
1. **Browser uses the BFF pattern.** Axum is a confidential OIDC client. It runs Authorization Code + PKCE with `openidconnect` (discovery, nonce, state, ID token verification). It stores the session server-side in Postgres and issues an `HttpOnly; Secure; SameSite=Lax` cookie. The SPA never holds tokens, which fits ASVS V3 session management and V8 data protection.
2. **Bots (User accounts) send bearer tokens.** Each bot gets an OIDC client-credentials service account, or a long-lived API token stored as a hash in Postgres. Axum validates JWTs with `jsonwebtoken` plus a small JWKS cache: fetch from the discovery `jwks_uri`, key by `kid`, and refetch on a `kid` miss with rate limiting. `axum-jwt-auth` wraps this if you'd rather not hand-roll it.
3. **Validation checklist (put it in one extractor):**
   - Allowlist `alg` to RS256/ES256 and never accept `none` or HS*.
   - Require an exact `iss`, `aud = hhd-api`, and `azp` where present.
   - Check `exp`/`nbf` with no more than 60 s leeway.
   - Keep access tokens to 5 minutes or less and rely on refresh tokens.
   - On privileged routes, check `acr`/`amr`.
4. **Role mapping:** use realm roles `user`, `employee`, `moderator` and `admin`. A protocol mapper flattens them into a top-level `roles` claim on the access token. Axum parses the claim into an `enum Role`. Authorization stays in the app, which denies by default and checks object ownership. Moderator and Admin routes also require the session's `acr` to equal the phishing-resistant level (Keycloak ACR-to-LoA mapping). If the level is missing, the app sends the user back with `acr_values` to step up. The IdP enforces passkeys and the API independently verifies it: defence in depth.
5. **Sign-up:** self-registration plus GitHub or Google first-broker-login. The user lands with no role. The app's onboarding screen offers "User" or "Employee", and the backend grants **only** those two through the Keycloak Admin API using a narrowly scoped service account. Moderators are invited. An admin creates the user, or uses an Organizations invite, and assigns `moderator`. Their first login hits the required-action WebAuthn registration. *Note (CHG-032, Q372): the onboarding choice is stored in the app's own `account_type` table and merged into the session's roles, not granted through the Keycloak Admin API, so the app holds no Keycloak admin credential.*

## Recommendation

**Default: Keycloak (self-hosted, 26.x), the same container in Compose, CI and every cloud.**
- It's the only option where every requirement is native and free: GitHub and Google brokering, official passkeys, and **per-role** WebAuthn enforcement through conditional flows plus ACR step-up.
- It's cloud-neutral by construction and reproducible from a committed realm export or Terraform. It's also the most common enterprise answer, which is good for a portfolio.
- **Cost:** it shares the existing Postgres instance (separate database), so the only extra spend is one small container. Expect about $0-20/mo depending on the cloud. This needs confirming in the hosting-cost spike.

**Runner-up: Zitadel (self-hosted, with the option of Zitadel Cloud later).**
- It's lighter than Keycloak (a Go binary), supports passkeys, and offers the same product hosted or self-hosted.
- The drawback is that forced MFA is set per **organization**, so staff would live in a separate "HHD Staff" org with forced passwordless. That's workable, but it's a less natural fit for "per role".

**If self-hosting ops is unwanted:** WorkOS AuthKit. It's free to 1M MAU, includes passkeys, and has a Docker emulator. Per-role MFA would then be enforced in Axum by checking authentication factors, and local tests would not cover the real policy engine.

Not recommended:
- **Clerk:** passkeys and MFA are paywalled, and there's no local option.
- **Auth0:** RBAC and stronger MFA factors are paywalled.
- **Descope:** hard limit on the free tier and no container.
- **Ory:** the free tier has no production environment, and the self-host is heavy.
- **Stytch:** SDK-centric rather than an OIDC IdP.
- **Authentik:** viable, but more workforce-oriented, with no advantage over Keycloak here.

## Risks

- **Keycloak ops burden:** CVE patching, version upgrades, JVM memory, and cold starts on scale-to-zero platforms (Cloud Run, Container Apps). Mitigations: pin the version, add Renovate, use the optimized `kc.sh build` image, and keep a minimum of 1 instance if latency matters.
- **The IdP is a single point of failure** and is now part of the attack surface you own. Mitigations: admin console on a separate hostname or blocked from the internet, brute-force detection, and audit events shipped to logs.
- **Conditional flow fragility:** forum reports describe misconfigured `CONDITIONAL` parents being silently ignored, and ambiguity between native passkeys and a separate WebAuthn authenticator. Mitigation: Playwright tests with a virtual authenticator for each role (Moderator without a passkey **must** be denied).
- **Account recovery for Moderators** who lose a passkey. Require two registered authenticators, and make recovery an Admin-only manual reset.
- **Bot abuse through open "User" sign-up.** Mitigations: rate limits, email verification, and optional CAPTCHA. This is a separate decision.
- **Pricing drift:** several vendor numbers above came from third parties, and the Zitadel and Clerk pages conflict. Recheck before committing to a hosted fallback.
- **`jwt-authorizer` is stale.** Prefer `jsonwebtoken` directly or `axum-jwt-auth`.

## Sources

- Auth0 pricing: https://auth0.com/pricing
- Clerk pricing: https://clerk.com/pricing.md
- WorkOS pricing: https://workos.com/pricing
- WorkOS AuthKit: https://workos.com/authkit
- WorkOS token claims: https://workos.com/docs/authkit/connect/token-claims
- WorkOS JWKS: https://workos.com/docs/reference/authkit/session-tokens/jwks.md
- WorkOS emulator: https://github.com/workos/emulate
- Stytch pricing: https://stytch.com/pricing?vertical=b2c
- Descope pricing: https://www.descope.com/pricing
- Zitadel pricing: https://zitadel.com/pricing
- Zitadel DAU definition: https://help.zitadel.com/how-is-daily-active-users-calculated
- Zitadel billing: https://zitadel.com/docs/legal/service-description/billing
- Zitadel login policy (Pulumi registry): https://pulumi.com/registry/packages/zitadel/api-docs/loginpolicy/
- Zitadel forum, MFA per user vs per org: https://questions.zitadel.com/m/1460153588683903066
- Keycloak passkeys in 26.4: https://www.keycloak.org/2025/09/passkeys-support-26-4
- Keycloak 26.4.0 release: https://www.keycloak.org/2025/09/keycloak-2640-released
- Keycloak forum, enforcing 2FA for some roles: https://forum.keycloak.org/t/how-to-enforce-2fa-for-some-roles-and-make-it-optional-for-the-others/5551
- Ory pricing: https://www.ory.com/pricing
- Authentik WebAuthn stage: https://docs.goauthentik.io/add-secure-apps/flows-stages/stages/authenticator_webauthn/
- Authentik pricing: https://goauthentik.io/pricing
- Authentik pricing, third-party summary: https://markaicode.com/pricing/authentik-pricing/
- OWASP Passkey Security Cheat Sheet: https://cheatsheetseries.owasp.org/cheatsheets/Passkey_Security_Cheat_Sheet.html
- Rust crates: https://crates.io/crates/openidconnect, https://crates.io/crates/jsonwebtoken, https://crates.io/crates/axum-jwt-auth, https://lib.rs/crates/jwt-authorizer
