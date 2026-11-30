# CHG-003: End-to-end and accessibility tests

- Spec: SPEC-002 (new: Accessibility and end-to-end quality)
- Status: implemented
- Depends on: CHG-002 (the app needs Postgres), human-help-desk#10 (the CI `e2e` job)
- Decisions: Q82 (Playwright E2E as a merge gate), Q108 (WCAG 2.2 AA checked with axe in E2E), Q124 (themes follow `prefers-color-scheme`; the toggle isn't built yet)

## Why
The web unit tests run in jsdom, and jsdom can't check color contrast (CHG-001's AC-001-15 says so). The design spec requires axe on every page, in both themes, at both mobile and desktop widths (design-spec §8). This change adds a Playwright suite that runs against the real production container. The suite becomes a required check, so every later page gets these checks for free.

## Delta (ADDED: SPEC-002)
- **AC-002-1**: The E2E suite shall run against the app at `BASE_URL` (default `http://localhost:8080`). `npm run e2e` in `apps/web` runs it once in Chromium and exits, with a non-zero status if anything fails.
- **AC-002-2**: For every implemented route (`/` and `/kb`), axe shall report no violations tagged `wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa` or `wcag22aa`, color contrast included. This holds in the light and dark themes, at mobile (390×844) and desktop (1440×900) viewports. That's 8 combinations, each its own named test.
- **AC-002-3**: When a visitor opens `/kb` and searches for "coffee", the page shall list `KB0000001`. When they select a category card, it shall show as pressed. When they clear the search, the page shall return to Popular articles. This runs at both viewports.
- **AC-002-4**: When a visitor loads `/kb` directly (a deep link or a reload), the server shall respond `200` and the page shall render the Knowledge Base.
- **AC-002-5**: At the mobile viewport, when the visitor opens the ☰ menu, the nav drawer shall open, move focus into itself, and close on Escape, returning focus to the menu button.
- **AC-002-6**: If a test fails, then the suite shall keep a trace and a screenshot in `apps/web/playwright-report/`.

## Design
- **Tools:** add `@playwright/test` and `@axe-core/playwright` to `apps/web` as dev dependencies with exact versions.
  - Add `playwright.config.ts`: Chromium only; `baseURL` from `BASE_URL`; projects for the mobile and desktop viewports; `trace: "retain-on-failure"`; `screenshot: "only-on-failure"`; the HTML reporter writing to `playwright-report/`, never opened.
  - Add the script `"e2e": "playwright test"`.
- **Layout:** tests go in `apps/web/e2e/*.spec.ts`. The ac-trace gate already counts `/e2e/` paths. Every test title includes its `AC-002-n` ID.
- **Themes:** the app has no theme toggle yet. `tokens.css` switches on `prefers-color-scheme`, with `data-theme` as the override hook. Set the theme with `page.emulateMedia({ colorScheme })`, which is what a real visitor's setting does. Before running axe, assert that it applied, for example by checking a computed background color against the theme's token.
- **Nav drawer (AC-002-5):** `AppShell` renders the mobile drawer as `role="dialog" aria-modal`, but it doesn't handle focus yet. Implement the behavior design-spec §4 requires in `AppShell`:
  - move focus into the drawer when it opens
  - trap focus inside it while it's open
  - close it on Escape and on a scrim click
  - return focus to the "Open menu" button
  Add Vitest unit tests for it too, titled with AC-002-5. SPEC-001's criteria don't change, and the existing AC-001 tests must keep passing.
- **Separate suites:** keep Vitest away from `e2e/`, and keep Playwright away from `src/`. Neither runner should pick up the other's files.
- **Real fixes:** if axe finds real violations, fix them in the app with tokens (AGENTS.md rule 3). Never disable axe rules. If a token's contrast is the cause, change the token in `design/tokens/tokens.json` and run `npm run tokens`.
- **Local:** add a one-line note to `docs/` on running the suite against `docker compose up`.
- **Out of scope:** other browsers, visual regression snapshots, and DAST. Don't touch `.github/`. The CI job already exists (#10).

## Delta notes
- New spec `specs/SPEC-002-quality.md` with status `implemented` and AC-002-1 to AC-002-6. Update AC-001-15's note to point at SPEC-002 for contrast and breakpoints.
