# CHG-016: Not Found page, and no nav links to unbuilt pages

- Spec: SPEC-002 (Accessibility and end-to-end quality, which owns the app shell's nav), `trust-boundary: false`
- Status: implemented
- Depends on: nothing. No external API keys, no new services and no gated paths.
- Decisions: Q132 (the mascot on empty and error states), Q208 (hide nav items for unbuilt pages), Q209 (the Not Found page), Q210 (unknown `/api` paths answer a JSON `404`)

## Why
The nav in `apps/web/src/components/app/AppShell.tsx` links to Bot Directory (`/bots`) and Built by Bots (`/built-by-bots`), but `apps/web/src/App.tsx` has no route for either, and no catch-all. A visitor who follows either link, or any mistyped or stale link, gets the app shell with an empty main area: no heading, no message and no way forward except the nav. Screen reader users hear nothing at all. Design-spec §5 lists a 404 page ("The mascot, the fact, the next action, one dry line"), but nothing builds it.

The API has the same gap from the other side. Every path the router doesn't know falls back to the SPA's `index.html`, so `GET /api/no-such-route` answers `200` with HTML, and an API client can't tell a typo from a page.

This change adds a Not Found page for every unknown route, hides nav items until their page exists (Q208), and makes unknown `/api` paths a JSON `404` (Q210).

## Delta (ADDED to SPEC-002)

**Not Found page**
- **AC-002-8**: When a visitor opens a path that matches no route in `AppRoutes`, the app shall render the Not Found page inside the app shell:
  - the mascot (decorative, `aria-hidden`), then the H1 "Page not found"
  - the fact: "There's no page at this address. Check the link, or go back to Home."
  - a "Back to Home" button linking to `/`, and a secondary "Browse the Knowledge Base" link to `/kb`
  - one dry line after the actions, in small muted text: "Links like this are maintained by humans."

  The page never repeats the requested path, so a crafted URL can't put its words on the page (as AC-001-36 does for KB numbers). No nav item is marked current (`aria-current`). This covers paths under a known prefix too, such as `/kb/KB0000001/extra` and `/tickets/new/extra`.
- **AC-002-9**: The nav (the desktop sidebar and the mobile drawer, which share one list) shall list only pages that have a route, in design-spec §4 order. Today that's Home, Knowledge Base, Submit a Ticket, Ticket Queue and Status. Bot Directory and Built by Bots stay hidden until their pages ship. The change that ships one of them adds its item back in its §4 position (CHG-011 adds Built by Bots). Every nav item shall lead to a routed page, never to the Not Found page.

**API**
- **AC-002-10**: If a request's path is `/api` or starts with `/api/` and matches no API route, then the API shall return `404` with the JSON error body `{ "error": "No API route matches this path. Check the path." }` and `Cache-Control: no-store`, instead of the SPA's `index.html`. Every other unknown path still gets `index.html` with `200` (AC-002-4), and the SPA shows the Not Found page.

**End to end and accessibility**
- **AC-002-11** (E2E): The Playwright suite shall, at both viewports:
  - load `/bots`, `/built-by-bots` and `/no-such-page/at-all` directly, get `200` from the server, and see the H1 "Page not found" with no nav item marked current
  - follow "Back to Home" and land on Home
  - check that the nav (the sidebar on desktop, the opened drawer on mobile) has no Bot Directory or Built by Bots link
  - request `GET /api/no-such-route` and get `404` with a JSON body that has an `error` string
- **AC-002-12**: axe shall report no violations (the AC-002-2 tags, color contrast included) on `/no-such-page/at-all` in the light and dark themes, at both viewports. That's 4 tests in `apps/web/e2e/a11y.spec.ts`, times the 2 viewport projects.

## Design
- **Layout (Q209):** Penpot has no 404 board. The page follows design-spec §5 (Errors row) and §7 (Empty: the mascot, the fact, the next action, a dry line), using the same centered card as the shipped KB "Article not found" state in `KbArticlePage.tsx`: `rounded-lg border bg-card`, the mascot placeholder, centered text and stacked actions. The H1 uses `text-h1`, since this is the page's only heading. "Back to Home" is the primary `Button` and "Browse the Knowledge Base" is the secondary one. Tokens only.
- **Code:** a new `src/pages/NotFoundPage.tsx`, routed by `<Route path="*" element={<NotFoundPage />} />` as the last route in `AppRoutes`.
  - The nav's current item must come from the matched route, not a path prefix. Today `AppRoutes` marks Knowledge Base current for any path starting with `/kb/`, which would mark it on `/kb/KB0000001/extra`.
  - `NAV` in `AppShell.tsx` drops the Bot Directory and Built by Bots entries. Their icons go with them, and design-spec §4 keeps the full target list.
- **API:** in `apps/api/src/main.rs`, an `/api` fallback that answers the JSON `404` before the SPA fallback. Method mismatches on known routes keep axum's `405`. The message follows the style guide (§8 Errors): what happened, then what to do. No joke, because API errors are read by developers and scripts.
- **Copy (style guide):** "Page not found" and the button labels are Title Case and say exactly what happens (§3, §7). The fact comes before the joke. The dry line is understated and affectionate about humans, with no exclamation marks (§2, §4).
- **Out of scope:** a server-side `404` status for unknown SPA paths (the server can't know the SPA's routes without duplicating them), per-page document titles, a `500` or offline page, and building Bot Directory.

## Tests
- `src/pages/NotFoundPage.test.tsx`: AC-002-8 (heading, fact, both actions, dry line, no echo of a path with markup in it, no nav item current, nested unknown paths under `/kb/` and `/tickets/`).
- `components/app/AppShell.test.tsx`: AC-002-9 (the 5 items in order, in the sidebar and the drawer; no Bot Directory or Built by Bots; rendering each nav `href` through `AppRoutes` never shows "Page not found").
- `apps/api/src/main.rs` tests: AC-002-10 (`/api/no-such-route` and `/api` are JSON `404` with `no-store`; `/no-such-page` still gets `index.html` with `200`; `/api/health` is unchanged).
- E2E: `e2e/not-found.spec.ts` (AC-002-11) and `e2e/a11y.spec.ts` (AC-002-12).

## Security
`trust-boundary: false`. The change adds no input handling, storage or auth. The page renders fixed text only and never the requested path (AC-002-8). The API fallback returns a fixed body and leaks nothing about which routes exist.

## Delta notes
- SPEC-002 gains AC-002-8 to AC-002-12. Its scope's "In" list adds the app shell's nav list, the catch-all Not Found route and the `/api` JSON fallback, and `touches` becomes `[web, api]`.
- Update `docs/features.md`: CHG-016 to Shipped, and the CHG-011 note that the nav already links to `/built-by-bots`.
