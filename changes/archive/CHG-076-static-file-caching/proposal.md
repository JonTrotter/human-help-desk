# CHG-076: How long browsers keep the app's files

- Spec: SPEC-002 (Accessibility and end-to-end quality), `touches: [web, api]` (unchanged; this change touches `api` and adds one `web` test), `trust-boundary: false` (unchanged, Q669: no route, request, field, input or stored value is added; the server adds one fixed header to answers it already gives for the static directory's files). Adds AC-002-69 to AC-002-71, after CHG-075's AC-002-64 to AC-002-68. Modifies AC-002-45 (one sentence). SPEC-002's Scope "In" gains "cache headers for the static directory's files (CHG-076)".
- Status: implemented. Touches no gated path (no `infra/`, no `.github/`, no `Dockerfile`, no IAM or secrets config, no Keycloak realm, no `compose.yaml` change), so the proposal and the build PR merge themselves once their checks pass. No route, no API response change, no migration, no new dependency, no new stored value and no Privacy Policy change.
- Depends on: CHG-064 (`spa.rs`, the `index.html` fallback and its `404`, AC-002-43 to AC-002-45), CHG-066 (the security headers layer, AC-002-50) and CHG-075 (each page's own file in `/assets/`, AC-002-64 to AC-002-68). **The build waits for the CHG-075 build** (issue #258, building now): this change's criteria follow CHG-075's in SPEC-002, its `static-files.test.ts` reads `vite.config.ts`, which that build edits, and its reason is strongest once pages load from their own files. It edits none of CHG-075's other files (`App.tsx`, `lazy-page.ts`, `PageLoading.tsx`, `chunk-budget.ts`, `test/setup.ts`). CHG-073's build (PR #255) has merged and touched none of these files. **Independent of the CHG-074 build** (PR #256: `AppShell.tsx`, `SidebarIdentity.tsx`, SPEC-003): it shares no file with it. **Independent of CHG-030** (PR #72), **CHG-031**, **CHG-034** (its builds touch the API's logging and `infra/`, not `spa.rs`), the infra issues, issue #218 and issue #244: it needs no cloud, no Keycloak change and no LLM call.
- Decisions: Q287 (the origins sit behind Cloudflare), Q587 and Q588 (the `index.html` fallback), Q596 and Q598 (the security headers), Q662 and Q663 (one file per page, and a missing one shows "Something went wrong"), Q666 (long-lived `Cache-Control` left out of CHG-075), and Q667 to Q671 (this change).

## Why
The server sends no `Cache-Control` on any file from the static directory: not on `index.html`, not on `/assets/index-<hash>.js` and its stylesheet, not on `/theme-init.js`. `ServeDir` and `ServeFile` send `Last-Modified` and nothing else about caching (the AC-002-45 tests check the validator and that the page isn't `no-store`; nothing sets a lifetime). With no lifetime, browsers pick their own (RFC 9111 §4.2.2's heuristic freshness; Chromium and Firefox use 10% of the time since `Last-Modified`). That's wrong in both directions.

- **`index.html` can be reused after a deploy without asking.** Its `Last-Modified` is the image's build time. A release that's been live for 10 days gives a visitor's copy about a day of freshness, so after the next deploy the browser can start the old `index.html`, which names the old release's files. The new image doesn't have them, and the server answers `404` (AC-002-45). Since CHG-075, every page a visitor hasn't opened yet is such a file, so the old `index.html` shows "Something went wrong" (AC-002-66) on the first page change to one. `Cache-Control: no-cache` makes the browser ask every time; the answer is a `304` of a few hundred bytes when nothing changed.
- **The hashed files are checked again when they never change.** Vite names every file in `dist/assets/` after a hash of its content, so a file's bytes never change under its name. Without a lifetime a browser revalidates them, or drops them, on its own schedule. `public, max-age=31536000, immutable` lets it keep each one for a year and never ask again, and with CHG-075's one file per page, that's a page's code a returning visitor already has, with no round trip.
- **CHG-075 left it out on purpose (Q666)**, as its own change, and it's the smallest piece of that list with a reason today: prefetching, vendor chunks and a bundle report have no measured need until CHG-075's files are live, and an automatic reload needs a stored flag the Privacy Policy would have to list.
- **It's small.** One middleware in `spa.rs`, its Rust tests, one web test that keeps unhashed files out of `assets/`, and one E2E file. No request, no page, nothing stored.

It's chosen over the other candidates (Q667): a dropdown panel on the bell (Q515; a popover with its own list, focus handling and "mark all as read" is a larger design call, and the full page works at every width); "Load more" on Bot Profile's activity (Q525; no persona has more than 10 public items); status-check pruning and issue #225 (no measured need, Q622, Q628); the Admin area (Q485, a product call and a staff route); palette highlighting (rejected in Q628); a keyboard-shortcuts list or another one-key shortcut (Q638); a favicon badge (Q632; the CSP's `img-src 'self'` rules out a drawn `data:` icon); "sign out everywhere" (little gain with 8-hour sessions); issue #244 (a refactor for a fix branch); issue #218 (two Lows for a fix branch, one of which needs a new server secret or a purge rule decided there); request IDs and logs (CHG-034, being restructured); CHG-075's other leftovers (Q666: prefetching, splitting the shell, a pending indicator, an automatic reload, a CSS limit, vendor chunks, a bundle report). Excluded as before: the app-side `acr`/`amr` check, anything needing PR #72, the infra issues, the "Generated" badge, assigning tickets to others, streamed Agent replies, and anything in the files the CHG-074 build edits. It fixes a stale-page failure CHG-075 makes more likely, and it's a server change with no screen.

## What changes and what doesn't
- **Changed:** `apps/api/src/spa.rs` (a pure `cache_control(path, status)` that picks the value, a middleware that applies it around the static service, and the `index` fallback setting `no-cache` on its own `200`, `206` and `304`; `service` returns the wrapped service); `apps/api/src/main.rs` (only if `service`'s return type changes how it's mounted with `fallback_service`, and new tests); a new `apps/web/src/test/static-files.test.ts`; a new `apps/web/e2e/static-caching.spec.ts`; SPEC-002.
- **Existing tests that change:** none of their assertions. `ac_002_45_every_route_gets_index_with_200` and `ac_002_50_status_body_and_cache_headers_are_unchanged` check that a page route's `200` isn't `no-store` and keeps `Last-Modified`; `no-cache` is neither, and the validator stays. Every `no-store` assertion is on a `404`, an `/api` answer or a panic, none of which this change touches. `e2e/security-headers.spec.ts` (AC-002-52) checks the seven security headers on the same files, which stay as they are. E2E runs in fresh browser contexts, so no spec sees a cached file it didn't load itself.
- **Unchanged:** every `/api` response and its own `Cache-Control` (the `no-store` answers in `docs/architecture.md`); the `404`s of AC-002-45 (`no-store`, no validators), `/assets/no-such-file.js` included; `ServeDir`'s redirect for a directory without a trailing slash and its `405`; `Last-Modified` and conditional `GET`s on real files and page routes (`304` as before); the security headers (AC-002-50); `config/spa-routes.json`; the web app's code and `vite.config.ts`; the Vite dev server (it keeps its own headers); `.github/workflows/ci.yml` and the `Dockerfile`.

## Delta (ADDED: SPEC-002 Accessibility and end-to-end quality)

**What each static answer says about caching (Q668)**
- **AC-002-69**: When the server answers a `GET` or `HEAD` from the static directory with `200`, `206` or `304`, it shall send exactly one `Cache-Control` header, with the value below:

  | Answer | `Cache-Control` |
  |---|---|
  | a file whose request path starts with `/assets/` (Vite's hashed output: the entry file, each page's file, stylesheets, fonts) | `public, max-age=31536000, immutable` |
  | `index.html`, whatever path it answers (`/`, `/index.html`, and every page route, AC-002-45) | `no-cache` |
  | any other file in the static directory (`/theme-init.js`, and anything later added to `apps/web/public/`) | `no-cache` |

  - `index.html` is never `immutable`: the fallback sets its `no-cache` itself, before the path rule, so a page route can't take the `/assets/` row even if a pattern ever started with `assets`
  - the rule reads the request's path as it arrived; a path that reaches an `/assets/` file some other way (a percent-encoded `%61ssets`) gets `no-cache`, the safe answer
  - `Last-Modified` stays, so a `no-cache` revalidation gets a `304` when the file hasn't changed, and the `304` carries the same `Cache-Control`
  - every value is a fixed string in `spa.rs`; nothing from the request goes into a header
  - any other answer keeps its own header or none: AC-002-45's `404`s stay `no-store`, `ServeDir`'s redirect and `405` are unchanged, and no `/api` answer passes through this rule

**Only hashed files in `assets/` (Q668)**
- **AC-002-70**: The web app shall keep `dist/assets/` to Vite's content-hashed files, so nothing in it changes under the same name: `apps/web/public/` has no `assets` folder (Vite copies `public/` to the root of `dist/` as is, unhashed), and `vite.config.ts` doesn't set `build.assetsDir`, `entryFileNames`, `chunkFileNames` or `assetFileNames`, so Vite's default `assets/[name]-[hash]` names stand. `src/test/static-files.test.ts` fails otherwise, naming what it found, and says to drop the `immutable` row (AC-002-69) or keep the file out of `assets/`.

**The suite (Q670)**
- **AC-002-71** (E2E): The Playwright suite (`e2e/static-caching.spec.ts`), against the production container, with `request`, shall:
  - read the module script and the stylesheet that `GET /` names, see that each path matches `/assets/<name>-<hash>.js` or `.css` (a hash of at least 8 of `A-Z a-z 0-9 _ -`), and see `public, max-age=31536000, immutable` on each
  - see `no-cache` and a `Last-Modified` on `/`, `/kb`, `/kb/KB0000001`, `/status` and `/theme-init.js`
  - send `GET /kb` again with `If-Modified-Since` set to its `Last-Modified`, and see `304` with `no-cache`
  - see `no-store` on `GET /no-such-page` and `GET /assets/no-such-file.js` (both `404`, AC-002-45), and no `immutable` and no `no-cache` on `GET /api/health`

  It runs once (the `desktop` project only): headers don't depend on the viewport. It adds no axe run: no page changes.

## Delta (MODIFIED: SPEC-002 Accessibility and end-to-end quality)
- **AC-002-45** (modified): the `200` answer has the same headers as before CHG-064 (AC-002-4), AC-002-50's, and AC-002-69's `Cache-Control: no-cache`. The rest is unchanged.

## Design

```mermaid
flowchart TB
  Q["GET /kb, /assets/StatusPage-hash.js, /theme-init.js"] --> C["cache layer (by request path, only if no Cache-Control yet)"]
  C --> D["ServeDir(static)"]
  D -- "a real file" --> F["200 / 206 / 304"]
  D -- "no file" --> I["index fallback: set_status"]
  I -- "page route: 200 / 206 / 304" --> N["Cache-Control: no-cache"]
  I -- "unknown: 404" --> S["Cache-Control: no-store (AC-002-45)"]
  F --> C2{"path starts with /assets/?"}
  C2 -- yes --> IM["public, max-age=31536000, immutable"]
  C2 -- no --> NC["no-cache"]
```

- **`no-cache` for the page, not `no-store` (Q668).** `no-cache` keeps the copy and asks before each use, so an unchanged `index.html` costs a `304`; `no-store` would download it every time for nothing. It's the same bytes for everyone, holds nothing personal, and is the one file that names the current release's files, so it must be checked every time.
- **A year and `immutable` for `/assets/` (Q668).** A year is the usual ceiling for a lifetime, and `immutable` stops a reload revalidating. Safe only because a name in `assets/` can't get new bytes: Vite's hash changes with the content. AC-002-70 keeps it that way. `public` lets a shared cache (Cloudflare, Q287) keep them too; they're the same for every visitor. Old files still go with each deploy; a visitor's cached copy of an old page file keeps an old tab working a little longer, which is all to the good.
- **Everything else in the static directory is `no-cache` (Q668).** `theme-init.js` keeps its name across releases, so it must be checked. A new file in `public/` gets the same safe rule with no change to the server.
- **Where it's set (Q669).** In `spa.rs`, around the static service only, so no `/api` answer can take it. The `index` fallback sets `no-cache` on its own `200`, `206` and `304` before the outer layer runs, and the outer layer only fills in a missing header, so `index.html` can't come out `immutable` and AC-002-45's `no-store` can't be replaced. The choice is one pure function, `cache_control(path, status) -> Option<&'static str>`, unit-tested on its own; the middleware calls it. It reads the path from the request, not the file on disk, so it needs no file system access. Any equivalent that passes the AC-002-69 tests is fine.
- **A test, not a server check, for hashed names (Q668).** The server can't tell a hashed name from `my-component.js`, and matching a hash pattern would guess. The build is where names are made, so `static-files.test.ts` guards the two ways an unhashed file could reach `assets/`.

## Security
`trust-boundary: false` (SPEC-002's). No route, request to `/api`, field, input or stored value is added. The table records what caching could change and why it doesn't:

| STRIDE | Threat | Mitigation | Test |
|---|---|---|---|
| Information disclosure | A shared cache keeps one visitor's answer and gives it to another | Only static files get the new header, and they're the same bytes for every visitor; `/api` answers never pass through the layer and keep their own `no-store`; the `404`s keep `no-store` (AC-002-69) | `spa.rs`: `ac_002_69_only_static_answers_get_a_cache_header`; `main.rs`: `ac_002_69_api_answers_and_404s_are_unchanged`; `e2e/static-caching.spec.ts`: `AC-002-71 404s and the API are unchanged` |
| Tampering | A request makes the server write its own text into `Cache-Control`, or makes `index.html` immutable | Fixed strings only; the fallback sets `index.html`'s `no-cache` before the path rule, which only fills a missing header (AC-002-69) | `spa.rs`: `ac_002_69_values_are_fixed_and_index_is_never_immutable`; `main.rs`: `ac_002_69_index_html_revalidates_at_every_path` |
| Denial of service | A visitor is stuck on an old release for a year, or on an old `index.html` after a deploy | Only `/assets/` is long-lived, and only hashed files can be there (AC-002-70); `index.html` and every unhashed file are `no-cache` (AC-002-69) | `static-files.test.ts`: `AC-002-70 public has no assets folder`, `AC-002-70 vite.config.ts keeps Vite's hashed names`; `e2e/static-caching.spec.ts`: `AC-002-71 the page and unhashed files revalidate` |
| Spoofing, Repudiation, Elevation of privilege | None: nothing is sent, stored or authorized differently | No change | None needed |

## Test plan
- **API, unit** (`spa.rs`): `cache_control` for `/assets/index-a1B2c3D4.js` with `200`, `206` and `304` (the `immutable` value); for `/`, `/index.html`, `/theme-init.js` and `/%61ssets/x.js` (`no-cache`); for any path with `404`, `405` or a `3xx` (none); the values are the exact strings.
- **API, unit** (`main.rs`, with the existing `static_dir` fixture, which already has `assets/app.js` and `index.html`; the test adds a root `theme-init.js`): `GET` and `HEAD /assets/app.js` carry the `immutable` value once; `/`, `/kb`, `/index.html` and `/theme-init.js` carry `no-cache` once, with `Last-Modified`; a conditional `GET /kb` and `GET /assets/app.js` answer `304` with their value; a `Range` request on `/assets/app.js` answers `206` with it; `/no-such-page` and `/assets/no-such-file.js` stay `404` and `no-store`; `/api/health` has no `Cache-Control`, `/api/no-such-route` keeps `no-store`; the `/assets` redirect and the `405` have no `Cache-Control`; the seven security headers are still there once each.
- **Web, unit** (`test/static-files.test.ts`, new): reads `apps/web/public/` and `vite.config.ts` from disk, as `spa-routes.test.ts` reads `App.tsx`: no `public/assets`; none of the four name settings in `vite.config.ts`.
- **E2E** (`e2e/static-caching.spec.ts`, new): AC-002-71. Every other spec passes unchanged, `e2e/security-headers.spec.ts` and `e2e/unknown-page-status.spec.ts` in particular.

| AC | Tests |
|---|---|
| AC-002-69 | `spa.rs`: `ac_002_69_only_static_answers_get_a_cache_header`, `ac_002_69_values_are_fixed_and_index_is_never_immutable`; `main.rs`: `ac_002_69_assets_are_immutable`, `ac_002_69_index_html_revalidates_at_every_path`, `ac_002_69_other_files_revalidate`, `ac_002_69_304_and_206_keep_the_header`, `ac_002_69_api_answers_and_404s_are_unchanged`, `ac_002_69_security_headers_are_unchanged`; `e2e/static-caching.spec.ts`: `AC-002-71 hashed files are immutable`, `AC-002-71 the page and unhashed files revalidate` |
| AC-002-70 | `static-files.test.ts`: `AC-002-70 public has no assets folder`, `AC-002-70 vite.config.ts keeps Vite's hashed names`; `e2e/static-caching.spec.ts`: `AC-002-71 hashed files are immutable` (the names have a hash) |
| AC-002-71 | `e2e/static-caching.spec.ts`: `AC-002-71 hashed files are immutable`, `AC-002-71 the page and unhashed files revalidate`, `AC-002-71 a conditional GET is a 304 with no-cache`, `AC-002-71 404s and the API are unchanged` |

## Delta notes
- **SPEC-002:** a new section "How long browsers keep the app's files (CHG-076)" after CHG-075's section, with AC-002-69 to AC-002-71, a "Delta (MODIFIED)" line for AC-002-45 (and a "Modified by CHG-076" note beside it), the design notes, the security table, the test map and an "Implementation (CHG-076)" line; Scope "In" gains "cache headers for the static directory's files (CHG-076)"; Scope "Out" keeps "offline caching or queued changes" (a service worker, which this isn't); a CHG-076 line in its History; `decisions` adds Q667 to Q671.
- **New:** `apps/web/src/test/static-files.test.ts`, `apps/web/e2e/static-caching.spec.ts`. **Changed:** `apps/api/src/spa.rs`, `apps/api/src/main.rs` (tests, and the mount if needed).
- **Copy:** none. No text on screen changes.
- **`docs/features.md`:** CHG-076 moves to Shipped with the paths checked against the code; CHG-064's section notes the `no-cache` on `index.html`. **`docs/architecture.md`:** "Error and cache conventions" gains the static files' rule (`immutable` for `/assets/`, `no-cache` for the rest) and `spa.rs`'s line names the layer. **`docs/build-journal.md`:** the milestone.
- **Expected conflicts:** SPEC-002 and `vite.config.ts` (read only) with the CHG-075 build, which is why this build starts after it merges. Shared docs only otherwise: `docs/features.md` (every change adds a row and a section; keep every change's status), the decision log (this adds Q667 to Q671; Q654 to Q657 are taken on `factory/CHG-030`, PR #72; if they collide, renumber this change's), `docs/architecture.md` and `docs/build-journal.md`.

## What this leaves out (Q671)
Keeping the previous release's files on the server after a deploy (the image holds one release; a cache or a bucket in front would be a stack change); a service worker or offline copy; `ETag`s or a different validator; `stale-while-revalidate`; `Cache-Control` on `/api` answers that send none today (the KB list and categories); compression (`gzip`, `br`); `preload` or `modulepreload` hints; Cloudflare cache rules or purges on deploy (a gated stack change); the Vite dev server's headers. Each is its own change.

## Needs Jon
Nothing to build, test or merge for this proposal: it touches no gated path, so it merges itself once its checks pass. No keys, cloud or Keycloak change.

The build waits for the CHG-075 build (issue #258) to merge, since both edit SPEC-002 and this one's test reads `vite.config.ts`; then its build issue is opened and labelled `factory:build`, and the build merges itself.

Q667 to Q671 are logged 🟡 for you to override, in particular Q667 (this change next: a server-only fix for a stale `index.html` after a deploy, which CHG-075 makes more likely) and Q668 (`index.html` and unhashed files `no-cache`, `/assets/` a year and `immutable`).
