# Running locally with sign-in (SPEC-003)

`docker compose up` starts `db` (Postgres), `keycloak`, `app`, the status `checker`, and `checker-role`, a one-shot job that gives the checker's database role its login. The app waits until Keycloak is healthy.

The app seeds 12 public demo tickets on startup (`DEMO_CONTENT: seed` in `compose.yaml`, SPEC-006). Each is seeded once per database, so a Moderator's Take Down on one survives restarts until you remove the database volume (`docker compose down -v`).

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
| `moderator2` | `moderator2-password-local-only` | moderator (a second one, so a Moderator's own KB edit can be approved by another, Q247) |
| `admin` | `admin-password-local-only` | admin |

Keycloak imports the realm only when its database is empty, so an existing local stack won't pick up a newly added account. To re-import, run `docker compose down`, then `docker exec -i hhd-db-1 psql -U hhd -d postgres -c 'DROP DATABASE keycloak WITH (FORCE)' -c 'CREATE DATABASE keycloak OWNER keycloak'` with only `db` up, then `docker compose up -d`. App data in the `hhd` database is untouched.

They're in the committed realm, `deploy/keycloak/hhd-realm.json`. Keycloak imports it on start. Every committed secret ends in `-local-only` (AGENTS.md rule 7).

## Seeing onboarding again (CHG-032)

After its first sign-in, an account without a staff role is asked to choose User or Agent at `/account-type`. The seeded `user` is asked once (the E2E global setup answers User). To see it again, create an account in the admin console at `http://localhost:8081` (bootstrap admin `admin`, password `admin-local-only`) with the `user` realm role and no required actions, or reset everything with `docker compose down -v`. Anyone can change their type later from the role link in the top bar, up to 5 times a day; an account an Admin made an Employee in Keycloak can't.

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

To keep your local data instead, create Keycloak's database in the existing volume by running the init script once:

```bash
docker exec -i hhd-db-1 psql -U hhd -d postgres < deploy/postgres/init/10-keycloak.sql
```

## Windows: Docker Desktop builder errors

On Docker Desktop for Windows, `docker compose up --build` can fail with `changes out of order: "apps/web" "Cargo.toml"` or `no http response from session`. Build the images with a `docker-container` builder instead, then start Compose without `--build`:

```bash
docker buildx create --name hhd-builder --driver docker-container
docker buildx build --builder hhd-builder --load --target runtime -t hhd-app:local .
docker buildx build --builder hhd-builder --load --target checker -t hhd-checker:local .
docker compose up -d
```

You only need `docker buildx create` once. Rebuild both images after code changes.

## Running the API outside Compose

Start `db` and `keycloak` with `docker compose up -d db keycloak`, then run the API on the host with `OIDC_INTERNAL_URL` equal to `OIDC_ISSUER` (`http://localhost:8081/realms/hhd`), because the host reaches Keycloak on the public URL too.
