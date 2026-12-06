# CHG-066: Security headers on every response

- Spec: SPEC-002 (Accessibility and end-to-end quality), `touches: [web, api]` (unchanged; this change touches `api`, and adds one web E2E file), `trust-boundary: false` (as SPEC-002 has always been; this change stays off the boundary because it adds no route, no input, no response field, no stored data and no session read: it adds fixed headers, the same for every request, to responses the server already sends, Q598). Adds AC-002-50 to AC-002-52, after CHG-065's AC-002-47 to AC-002-49. Modifies AC-002-45. Adds "security headers on every response" to SPEC-002's Scope "In".
- Status: implemented. Touches no gated path (no `infra/`, no `.github/`, no IAM or secrets config, no Keycloak realm, no `compose.yaml` change), so the proposal and the build PR merge themselves once their checks pass. No new route, no migration, no new dependency and no `Cargo.toml` change (the build uses `axum::middleware::map_response`, beside the `from_fn` layers `main.rs` already has, not `tower-http`'s `set-header` feature).
- Depends on: CHG-003 (the E2E suite), CHG-005 (the request timeout), CHG-025 (the panic layer, AC-002-19), CHG-055 (`theme-init.js`, a file rather than an inline script so that "a future `script-src 'self'` policy" allows it) and CHG-064 (`spa.rs`, the `404` answer), all merged. **Independent of CHG-061** (PR #203): that build edits `moderation*`, `tickets.rs`, `tickets/replies.rs`, `account/erase.rs`, `account/export.rs`, `account/registry.rs`, `notifications/tests/mod.rs`, `tickets/tests/mod.rs`, a migration, `moderation-api.ts`, `notifications-api.ts`, `tickets-api.ts`, `legal-content.ts`, the Moderation, Notifications, Ticket Detail and Submit a Ticket pages and tests, `pages/moderation/*`, `pages/ticket/*` components and `e2e/moderation-edit.spec.ts`; this build edits none of them. **Independent of CHG-065** (PR #213, merged): it edited `SearchPalette.tsx`, its test and `e2e/search-palette-badges.spec.ts`; this build edits none of them. **Independent of CHG-063** (`changes/CHG-063-loading-line/`): that build edits the pages' waiting states, `components/app/LoadingLine.tsx`, `pages/loading-line.test.tsx` and `e2e/loading-line.spec.ts`; this build edits none of them. **Independent of CHG-030** (PR #72), **CHG-031** (waits on #72), **CHG-034** (PR #78), PR #63, PR #116, issue #109 and the infra issues: it needs no cloud, no Keycloak change and no LLM call. The build can start from `main` now.
- Decisions: Q66 and Q67 (one container serves the API and the SPA), ADR 0002 (the `Origin` check on state-changing requests), Q532 (CHG-055's theme storage, whose `theme-init.js` is a file, not an inline script), Q585 to Q588 (the SPA's `404` answer), and Q596 to Q600 (this change).

## Why
The server sends no security headers at all. No response carries a `Content-Security-Policy`, `X-Frame-Options`, `X-Content-Type-Options` (apart from the data export's), `Referrer-Policy`, `Permissions-Policy` or cross-origin isolation header. Anyone can check this with `curl -I`, and every header scanner gives the site its lowest grade.

- **Any site can frame the app.** Nothing in the response stops another page from loading `/account/delete`, a ticket's "Make public" or a Moderator's decision buttons in an invisible frame and tricking a visitor into clicking them (clickjacking). Today the only thing in the way is the session cookie's `SameSite=Lax` (AC-003-6), which modern browsers don't send to a cross-site frame, so the framed page loads signed out. That's a side effect of a cookie setting, not a control: it doesn't cover signed-out actions (KB feedback, "This fixed it"), and it's gone the day a cookie changes. `frame-ancestors 'none'` and `X-Frame-Options: DENY` make it explicit.
- **There's no second line against script injection.** The site shows a lot of text that strangers wrote (tickets, replies, KB revisions, bot-written content). React escapes it, and the KB renderer builds elements rather than HTML, so there's no known hole. A strict policy (`script-src 'self'`, no `unsafe-inline`, no `eval`) means a future slip in a renderer can't run script. The app was built to allow this: CHG-055 made the theme script a file "so a future `script-src 'self'` policy allows it", and the built `index.html` has no inline script or style (checked for this proposal: the production bundle loads no `data:` or `blob:` subresource, and has no `eval` and no inline handler; its one `blob:` URL is the data export's download link, which the policy doesn't restrict).
- **Where you were leaves the site in `Referer`.** A KB article or a reply can link to another site. Modern browsers' default sends that site the app's origin; older ones and some settings send the full URL, ticket number included. `Referrer-Policy: same-origin` sends nothing to other sites, whatever the browser's default.
- **It's what an enterprise build would do.** The portfolio's point is enterprise practice, and response headers are the first thing a security reviewer checks. It's the other half of what CHG-064 did for status codes.
- **It's independent of everything in flight.** The work is a new `apps/api/src/security_headers.rs`, one layer in `apps/api/src/main.rs`'s `with_layers`, its tests, and a new `e2e/security-headers.spec.ts`. None of those is in PR #203 or CHG-063's build. The pipeline is otherwise waiting on Jon, and this build can run now.

**It's chosen over the other candidates (Q596).** The palette's "/" shortcut no longer collides with `AppShell.tsx`, but it can't ship alone: a one-key shortcut must be possible to turn off (WCAG 2.2 SC 2.1.4, level A), the only place for that is a stored preference, and the Privacy Policy lists every value the browser stores, so the build would edit `legal-content.ts` with PR #203. It waits for #203 to merge. Route-level code splitting is real (the one bundle is 597 kB, 172 kB gzipped, and Vite warns about it), but every lazy page needs a loading fallback, which is CHG-063's loading line, so it waits for CHG-063's build. The Admin area's next pieces (Q485) still need a product call and touch `account/erase.rs` with PR #203. KB improvements land in the KB pages CHG-063 edits, and KB vote counts and "This didn't help" (Q474) finish nothing approved. Account and profile gaps land in `AccountPages.tsx` (CHG-063) or `account/*` (#203). Issue #109's two small items are Low follow-ups, better done as a fix than a change, and its third waits on scale. Request IDs and other observability belong with PR #78's collector. Excluded as before: the app-side `acr`/`amr` check, anything needing PR #72, the infra issues, the "Generated" badge, assigning tickets to others, and streamed Agent replies.

## What changes and what doesn't
- **Changed:** a new `apps/api/src/security_headers.rs` (the header names and fixed values, and `add`, the `map_response` function that sets each header a response doesn't already carry) with its unit tests; `apps/api/src/main.rs` (`mod security_headers;`, and `with_layers` adds `middleware::map_response(security_headers::add)` as the outermost layer) and new `ac_002_50_*` HTTP tests; a new `apps/web/e2e/security-headers.spec.ts`; SPEC-002; `docs/architecture.md`.
- **Unchanged:** every route, status code, body and existing header, including `Cache-Control`, `ETag`, `Last-Modified`, `Set-Cookie`, `Location` and `Content-Disposition`; the order of the timeout, panic and trace layers; `spa.rs` and the `404` answer's own headers (AC-002-45); streamed responses (the chat's server-sent events), which still stream; `index.html`, `theme-init.js` and every web source file; the Vite dev server, which sends none of these headers and keeps its inline React Refresh preamble; Keycloak and its pages; `Dockerfile`, `compose.yaml`, `Cargo.toml` and the checker; every existing test, unit and E2E, which now all run under the headers.

## Delta (ADDED: SPEC-002 Accessibility and end-to-end quality)

**The headers (Q597)**
- **AC-002-50**: The server shall send these headers, with exactly these values, on every response it answers, whatever the path, method or status: API JSON (`2xx`, the `401`, `403`, `404`, `405`, `409`, `413`, `415` and `429` errors, AC-001-34's `408` and AC-002-19's panic `500`), the chat's event stream, the data export, redirects (`/api/auth/login`, `/api/auth/callback`), `index.html` with `200` or `404` (AC-002-45), static files (with `200` or `304`), a missing asset's `404`, and `ServeDir`'s `405`:

  | Header | Value |
  |---|---|
  | `Content-Security-Policy` | AC-002-51's policy |
  | `X-Frame-Options` | `DENY` |
  | `X-Content-Type-Options` | `nosniff` |
  | `Referrer-Policy` | `same-origin` |
  | `Permissions-Policy` | `camera=(), microphone=(), geolocation=(), payment=(), usb=(), display-capture=()` |
  | `Cross-Origin-Opener-Policy` | `same-origin` |
  | `Cross-Origin-Resource-Policy` | `same-origin` |

  Each value is a fixed string in the API's code, the same for every request; nothing from the request goes into a header. If a route already set one of these headers, its value is kept and the header isn't repeated (the export's own `X-Content-Type-Options: nosniff`, AC-003-40, stays one header). No other part of any response changes: status, body and every other header stay as they are, and a streamed body isn't buffered. The server sends no `Strict-Transport-Security`: it can't tell whether it's behind TLS, and the TLS edge (PR #72) owns it.

**The policy (Q598)**
- **AC-002-51**: The `Content-Security-Policy` value shall be exactly:

  `default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; font-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'`

  It has no `'unsafe-inline'`, no `'unsafe-eval'`, no `data:`, `blob:` or `*` source, no host and no nonce or hash, and no reporting directive. The built SPA shall run under it with no violation: `index.html` keeps no inline script, style or event handler (AC-002-29 already checks the scripts); no code uses `eval` or `new Function`, or loads a script, style, image, font or `fetch` from a `data:` or `blob:` URL or from another origin; inline styles are set only through React's `style` prop, which sets them through the CSSOM and so isn't blocked by `style-src`. Following a link, the sign-in redirect to Keycloak and the sign-out redirect are navigations, and the data export's download (`AccountPages.tsx` makes a `blob:` URL with `URL.createObjectURL` and clicks an `<a download>` to it) is a download; the policy restricts neither (no browser implements `navigate-to`), so it needs no `blob:` source. A later change that needs another source (a third-party script, an image host) widens this value in `security_headers.rs` and says why in its own proposal.

**The suite (Q599)**
- **AC-002-52** (E2E): The Playwright suite (`e2e/security-headers.spec.ts`), at both viewports, shall:
  - with `request`, `GET` `/`, `/kb`, `/no-such-page`, the page's own JS bundle (read from `/`'s `<script type="module" src>`), `/theme-init.js`, `/api/health` and `/api/no-such-route`, and see each AC-002-50 header with its exact value on every one, and exactly one `X-Content-Type-Options`
  - record every `securitypolicyviolation` event on every page (a `page.addInitScript` listener that keeps them in an array the test reads), and see none after:
    - signed out: loading `/`, `/kb`, `/kb/KB0000001`, `/status`, `/tickets`, the demo ticket found from `/tickets`, `/bots`, a bot's profile from `/bots`, `/legal/privacy`, `/sign-in` and `/no-such-page`; on `/`, opening the search palette and typing "coffee"; switching the theme with the top bar's toggle
    - signed in as `user`: `/tickets/new`, `/account`, `/settings`, `/notifications`, `/account-type`, and opening "Ask an Agent" and sending one message, waiting for the streamed reply to finish
    - signed in as `moderator`: `/moderation`, `/kb/new`, `/kb/KB0000001/edit` and `/kb/KB0000001/compare`
    - signed in as `admin`: `/admin/agents`
  - serve a page from another origin (`page.route` on `http://framer.test/`) that holds `<iframe src="<BASE_URL>/kb">`, load it, and see that the frame never shows the app: no element of the app's (the Knowledge Base H1, `#root`) is ever found in it

  It adds no axe run: no page changes. The rest of the suite, unchanged, runs under the headers too, so every flow it covers (filing a ticket, replies, the export download, deleting an account, signing in and out) is checked under them. The build runs `e2e/account.spec.ts`'s export-download test under the headers and keeps it passing: it's the check that the `blob:` download still works.

## Delta (MODIFIED: SPEC-002 Accessibility and end-to-end quality)
- **AC-002-45** (modified): in the first bullet, "`200`, with the same headers as today (AC-002-4)" becomes "`200`, with the same headers as before CHG-064 (AC-002-4) and AC-002-50's"; in the second, "`404`, `Content-Type: text/html; charset=utf-8` and `Cache-Control: no-store`" becomes "`404`, `Content-Type: text/html; charset=utf-8`, `Cache-Control: no-store` and AC-002-50's headers". The rest is unchanged.

## Design

```mermaid
flowchart LR
  R[request] --> H[map_response<br/>security_headers::add<br/>outermost]
  H --> T[TraceLayer]
  T --> P[catch_panic]
  P --> O[timeout]
  O --> X{route}
  X -- /api --> J[API handler or JSON 404]
  X -- other --> S[spa::service<br/>file, or index.html 200/404]
  J -.response.-> H
  S -.response.-> H
  H --> C[client: + 7 headers<br/>if not already set]
```

- **One layer, outermost (Q597).** `with_layers` adds `middleware::map_response(security_headers::add)` after `TraceLayer`, so it sees every response: the routes', `ServeDir`'s, the timeout's `408` and the panic layer's `500`. `map_response` changes only the response's head, so a streamed body (the chat) goes through untouched. Setting a header only when it's missing keeps a route's own value (the export's `nosniff`) and lets a later route set a stricter policy for itself without fighting the layer.
- **One fixed set for every response.** JSON never renders as a page (`nosniff` and `application/json`), so the HTML policy on it is harmless, and one set is simpler to test and to reason about than a split by path. The values are `const` strings, so no request input reaches a header.
- **The policy is `'self'` and nothing else (Q598).** The bundle loads only from its own origin, fonts included (`@fontsource` files under `/assets`). `default-src 'none'` closes the directives the app doesn't use (frames, workers, objects, media). `base-uri 'none'` stops an injected `<base>` from moving relative URLs. `form-action 'self'` is safe because every form is handled in JavaScript (`onSubmit` with `preventDefault`) and sign-in starts from a link, not a form. React's `style` prop (the SLA meter's and the bot profile's bars) sets `element.style`, which CSP doesn't restrict. No report endpoint: that would be a new public `POST` route storing browser input, and the E2E sweep is the check instead.
- **`Referrer-Policy: same-origin`, never `no-referrer`.** State-changing requests must carry `Origin` equal to the app's public URL (ADR 0002, `is_same_origin`). Under `no-referrer`, browsers send `Origin: null` on a `POST`, and every state change would fail with `403`. `same-origin` keeps the full `Referer` and the real `Origin` on the app's own requests and sends nothing to other sites.
- **`COOP` and `CORP` `same-origin`.** Sign-in is a full-page redirect, not a popup, and no other origin loads the app's files, so isolation costs nothing. They keep another site's window from holding a reference to the app's, and its responses from being read cross-origin.
- **No HSTS.** The server listens on plain HTTP behind whatever terminates TLS; locally there is no TLS. HSTS belongs at that edge, with PR #72.

## Security
`trust-boundary: false`. No route, field, input, query, session read or stored data is added, and the headers are the same for every request. The change is a set of browser-side controls, so the table covers what each one stops and the risk the change itself adds:

| STRIDE | Threat | Mitigation | Test |
|---|---|---|---|
| Spoofing, Elevation of privilege | Another site frames a signed-in page and tricks a click on "Delete my account", "Make public" or a moderation decision (clickjacking) | `frame-ancestors 'none'` and `X-Frame-Options: DENY` on every response (AC-002-50, AC-002-51) | `main.rs`: `ac_002_50_every_kind_of_response_carries_the_headers`; `security-headers.spec.ts`: `AC-002-52 another site can't frame the app` |
| Tampering | Text someone wrote, slipping through a renderer, runs as script; an injected `<base>` or form sends data elsewhere | `script-src 'self'` with no `unsafe-inline` or `unsafe-eval`, `base-uri 'none'`, `form-action 'self'`, `object-src` closed by `default-src 'none'` (AC-002-51) | `security_headers.rs`: `ac_002_51_the_policy_is_exactly_the_spec`, `ac_002_51_the_policy_allows_nothing_inline_eval_data_or_foreign` |
| Information disclosure | A ticket or account URL leaks in `Referer` to a linked site; a browser sniffs a JSON or text response as HTML; another origin reads the app's responses or window | `Referrer-Policy: same-origin`, `X-Content-Type-Options: nosniff`, `Cross-Origin-Resource-Policy` and `Cross-Origin-Opener-Policy` `same-origin` (AC-002-50) | `main.rs`: `ac_002_50_every_kind_of_response_carries_the_headers`; `security-headers.spec.ts`: `AC-002-52 every response carries the headers` |
| Denial of service | The policy blocks the app's own code, or `Referrer-Policy` strips `Origin` and every state change fails `403` | The policy allows exactly what the bundle loads, checked by a violation sweep across every page and role and by the whole E2E suite running under it; `same-origin`, not `no-referrer` (Design) | `security-headers.spec.ts`: `AC-002-52 no page or flow trips the policy, signed out`, `… as user`, `… as moderator`, `… as admin`; every existing E2E test, unchanged and passing |
| Repudiation | None: nothing is written or logged differently | No change | None needed |

## Test plan
- **API, unit** (`apps/api/src/security_headers.rs`): the policy string equals AC-002-51's; it holds no `unsafe-`, `data:`, `blob:`, `*` or `http`; `add` sets all seven on an empty response, keeps a value already set without repeating it, and changes nothing else.
- **API, HTTP** (`#[cfg(test)] mod tests` in `main.rs`, with the temporary static directory CHG-064's tests use, and `extra` routes for a panic, a slow handler under a short timeout, and a route that sets its own `nosniff`): every kind of response in AC-002-50 carries the seven headers with exact values; the `408` and panic `500` do; a route's own value is kept, once; a `304` does; the status, body, `Content-Type` and `Cache-Control` of a sample of each kind are what they were.
- **Web, unit:** none new. `theme-init.test.ts`'s check that `index.html` has no inline script stays and covers the script side of AC-002-51.
- **E2E** (`e2e/security-headers.spec.ts`): AC-002-52.

| AC | Tests |
|---|---|
| AC-002-50 | `security_headers.rs`: `ac_002_50_add_sets_every_header_on_a_bare_response`, `ac_002_50_add_keeps_a_value_already_set_and_does_not_repeat_it`, `ac_002_50_add_changes_nothing_else`; `main.rs`: `ac_002_50_every_kind_of_response_carries_the_headers`, `ac_002_50_timeouts_and_panics_carry_the_headers`, `ac_002_50_a_route_that_sets_nosniff_keeps_one`, `ac_002_50_status_body_and_cache_headers_are_unchanged` |
| AC-002-51 | `security_headers.rs`: `ac_002_51_the_policy_is_exactly_the_spec`, `ac_002_51_the_policy_allows_nothing_inline_eval_data_or_foreign`; `theme-init.test.ts`: `AC-002-29 index.html loads it as a classic script before the module`, unchanged and passing; `e2e/account.spec.ts`: `AC-003-53 AC-003-54: /account downloads the account’s data and nobody else’s` (the `blob:` download), unchanged and passing under the headers |
| AC-002-52 | `e2e/security-headers.spec.ts`: `AC-002-52 every response carries the headers`, `AC-002-52 no page or flow trips the policy, signed out`, `AC-002-52 no page or flow trips the policy, as user`, `AC-002-52 no page or flow trips the policy, as moderator`, `AC-002-52 no page or flow trips the policy, as admin`, `AC-002-52 another site can't frame the app`, at both viewports |
| AC-002-45 | `main.rs`: `ac_002_45_every_route_gets_index_with_200` and `ac_002_45_unknown_paths_get_index_with_404_and_no_store`, unchanged and passing, and `ac_002_50_every_kind_of_response_carries_the_headers` (both answers) |

## Delta notes
- **SPEC-002:** a new section "Security headers on every response (CHG-066)" with AC-002-50 to AC-002-52, a "Delta (MODIFIED)" list for AC-002-45, the design notes, the security table, the test map and an "Implementation (CHG-066)" line. Scope "In" gains "security headers on every response (CHG-066)"; Scope "Out" gains "`Strict-Transport-Security` (the TLS edge's), CSP violation reports and Trusted Types". `decisions` adds Q596 to Q600. The "Delta" list gains a CHG-066 line.
- **New:** `apps/api/src/security_headers.rs`, `apps/web/e2e/security-headers.spec.ts`. **Changed:** `apps/api/src/main.rs` and its tests.
- **Copy:** none. No text a person sees changes.
- **`docs/features.md`:** CHG-066 moves to Shipped with the paths checked against the code. **`docs/architecture.md`:** the middleware list names the new outermost layer, and a line under the `app` container says every response carries the seven headers and where to widen the policy. **`docs/build-journal.md`:** the milestone.
- **Expected conflicts:** none in code with PR #203 or CHG-063's build. Shared docs only: `docs/features.md`, the decision log, `docs/build-journal.md`, `docs/architecture.md` (PR #203 also edits it) and SPEC-002 (CHG-063 adds its own section, after CHG-065's; each keeps its own; keep every change's status). If a later build adds a third-party resource, the E2E sweep fails until it widens the policy in `security_headers.rs`.

## What this leaves out (Q600)
`Strict-Transport-Security` (the TLS edge's, PR #72); a CSP report endpoint (`report-to`, `report-uri`) or `Content-Security-Policy-Report-Only`; Trusted Types (`require-trusted-types-for`), which React DOM's own `innerHTML` use would need a policy for; `Cross-Origin-Embedder-Policy`; nonces or hashes; `upgrade-insecure-requests`; headers on Keycloak's pages (CHG-031's, with PR #72) or on the Vite dev server; a per-route policy; `Cache-Control` or cookie changes; a "security headers" scan in CI. Each is its own change.

## Needs Jon
Nothing to build, test or merge: this proposal and its build PR touch no gated path, so they merge themselves once their checks pass. No keys, cloud or Keycloak change. The build waits on no other PR.

Q596 to Q600 are logged 🟡 for you to override, in particular Q596 (this change over the "/" shortcut, which now waits on PR #203 for its Privacy Policy line, and over code splitting, which waits on CHG-063) and Q598 (a strict `'self'` policy with no report endpoint).
