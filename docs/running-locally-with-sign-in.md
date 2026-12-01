# Running locally with sign-in (SPEC-003)

`docker compose up` now starts three services: `db` (Postgres), `keycloak` and `app`. The app waits until Keycloak is healthy.

| What | URL |
|---|---|
| The app | http://localhost:8080 |
| Keycloak (the browser's view, and the token issuer) | http://localhost:8081, realm `hhd` |
| Keycloak admin console | http://localhost:8081/admin, `admin` / `admin-local-only` |

## Seeded accounts (local only)

| Username | Password | Role |
|---|---|---|
| `user` | `user-password-local-only` | user |
| `employee` | `employee-password-local-only` | employee |
| `moderator` | `moderator-password-local-only` | moderator |
| `admin` | `admin-password-local-only` | admin |

They're in the committed realm, `deploy/keycloak/hhd-realm.json`. Keycloak imports it on start. Every committed secret ends in `-local-only` (AGENTS.md rule 7).

## Two URLs for one Keycloak

The browser reaches Keycloak at `http://localhost:8081`, but inside Compose the app reaches it at `http://keycloak:8080`. Keycloak's `KC_HOSTNAME` is the public URL with dynamic backchannel, so the issuer is `http://localhost:8081/realms/hhd` everywhere. The API gets both:

| Variable | Compose value | Used for |
|---|---|---|
| `PUBLIC_URL` | `http://localhost:8080` | The callback and post-logout URLs, and the cookie `Secure` rule |
| `OIDC_ISSUER` | `http://localhost:8081/realms/hhd` | Checked against the ID token's `iss`. The browser is sent here to sign in and out. |
| `OIDC_INTERNAL_URL` | `http://keycloak:8080/realms/hhd` | Discovery, the token call and JWKS |
| `OIDC_CLIENT_ID` | `hhd-web` | |
| `OIDC_CLIENT_SECRET` | `hhd-web-secret-local-only` | Real deployments get it from the platform's secret store (a later change) |

Without `OIDC_ISSUER` the API still starts, with sign-in off. With it, every other variable is required.

## An existing database volume

Postgres creates Keycloak's database from `deploy/postgres/init/` only when it creates a fresh data volume. If you ran Compose before CHG-006, Keycloak can't find its database. Reset the volume once (this deletes local data):

```bash
docker compose down -v
docker compose up -d
```

## Running the API outside Compose

Start `db` and `keycloak` with `docker compose up -d db keycloak`, then run the API on the host with `OIDC_INTERNAL_URL` equal to `OIDC_ISSUER` (`http://localhost:8081/realms/hhd`), because the host reaches Keycloak on the public URL too.
