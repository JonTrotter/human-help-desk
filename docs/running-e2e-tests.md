# Running the E2E and accessibility tests

Start the app with `docker compose up --build`, then run `npx playwright install chromium` once and `BASE_URL=http://localhost:8080 npm run e2e` in `apps/web` (SPEC-002). Failed tests leave a trace and a screenshot in `apps/web/playwright-report/`.
