# Running the E2E and accessibility tests

Start the app with `docker compose up --build`, then run `npx playwright install chromium` once and `BASE_URL=http://localhost:8080 npm run e2e` in `apps/web` (SPEC-002). Failed tests leave a trace and a screenshot in `apps/web/playwright-report/`.

Compose also starts Keycloak, and `e2e/sign-in.spec.ts` signs in through its real login form (SPEC-003). If your database volume predates CHG-006, reset it first. See `docs/running-locally-with-sign-in.md`.
