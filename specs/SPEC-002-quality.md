---
id: SPEC-002
title: Accessibility and end-to-end quality
status: implemented
touches: [web]
trust-boundary: false
decisions: [Q82, Q108, Q124]
---

# SPEC-002: Accessibility and end-to-end quality

## Why
The web unit tests run in jsdom, which can't check color contrast. The design spec requires axe on every page, in both themes, at mobile and desktop widths (design-spec §8), and Q82 makes Playwright E2E a merge gate. This spec defines a Playwright suite that runs against the real production container, so every later page gets these checks for free.

## Scope
- In: the Playwright and axe suite in `apps/web/e2e/`, the `npm run e2e` script, the mobile nav drawer's focus behavior (design-spec §4), and fixes for real violations axe finds.
- Out: other browsers, visual regression snapshots, DAST, and the CI job itself (it already exists, human-help-desk#10).

## Acceptance criteria (EARS)
- **AC-002-1**: The E2E suite shall run against the app at `BASE_URL` (default `http://localhost:8080`). `npm run e2e` in `apps/web` runs it once in Chromium and exits, with a non-zero status if anything fails.
- **AC-002-2**: For every implemented route (`/` and `/kb`), axe shall report no violations tagged `wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa` or `wcag22aa`, color contrast included. This holds in the light and dark themes, at mobile (390×844) and desktop (1440×900) viewports. That's 8 combinations, each its own named test.
- **AC-002-3**: When a visitor opens `/kb` and searches for "coffee", the page shall list `KB0000001`. When they select a category card, it shall show as pressed. When they clear the search, the page shall return to Popular articles. This runs at both viewports.
- **AC-002-4**: When a visitor loads `/kb` directly (a deep link or a reload), the server shall respond `200` and the page shall render the Knowledge Base.
- **AC-002-5**: At the mobile viewport, when the visitor opens the ☰ menu, the nav drawer shall open, move focus into itself, and close on Escape, returning focus to the menu button.
- **AC-002-6**: If a test fails, then the suite shall keep a trace and a screenshot in `apps/web/playwright-report/`.
- **AC-002-7**: The E2E suite shall run axe on `/kb/KB0000001` in both themes at both viewports, with no violations, and cover feedback through to the thank-you state.

## Design
- **Tools:** `@playwright/test` and `@axe-core/playwright`, dev dependencies with exact versions. `apps/web/playwright.config.ts` runs Chromium only, with `baseURL` from `BASE_URL`, a `mobile` (390×844) and a `desktop` (1440×900) project, `trace: "retain-on-failure"`, `screenshot: "only-on-failure"`, and the HTML reporter writing to `playwright-report/` without opening it.
- **Themes:** set with `page.emulateMedia({ colorScheme })`, like a visitor's system setting (Q124; there's no toggle yet). Before axe runs, each test checks that the body background matches the theme's `background` token from `design/tokens/tokens.json`.
- **Separate suites:** Vitest includes only `src/**/*.test.{ts,tsx}` and excludes `e2e/`. Playwright's `testDir` is `e2e/`.
- **Nav drawer (design-spec §4):** `AppShell` moves focus to the drawer's ✕ button when it opens, traps Tab and Shift+Tab inside it, closes it on Escape, the ✕ button, the scrim or a nav link, and returns focus to the "Open menu" button. The ☰ button exposes `aria-expanded`.
- **Running locally:** `docs/running-e2e-tests.md`.

**Implementation (CHG-003):** `apps/web/playwright.config.ts`, `apps/web/e2e/` (`a11y`, `kb`, `nav-drawer` and `suite` specs, plus a token lookup helper), `apps/web/tsconfig.e2e.json`, the `NavDrawer` in `apps/web/src/components/app/AppShell.tsx` with unit tests in `AppShell.test.tsx`. axe found one real contrast failure: the top bar's "Ctrl K" hint used the placeholder color (4.18:1) for real text. It now uses `text-muted-foreground`.

**Implementation (CHG-004):** 4 more axe tests in `apps/web/e2e/a11y.spec.ts` for `/kb/KB0000001` (2 themes, times the 2 viewport projects), and `apps/web/e2e/kb-article.spec.ts`: feedback through to the thank-you line and a reload, list-to-article navigation, deep link and Related, the rail layout either side of 1280px, and the not-found state.

## Delta
- CHG-003 (archived in `changes/archive/CHG-003-e2e-a11y/`): added AC-002-1 to AC-002-6.
- CHG-004 (archived in `changes/archive/CHG-004-kb-article/`): added AC-002-7.
