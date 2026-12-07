# CHG-078: "Clear filter" on Agent access

- Spec: SPEC-003 (Identity and sign-in), `touches: [api, web, compose, db]` (unchanged; this change touches `web` only), `trust-boundary: true` (unchanged, Q680: no route, parameter, field, request kind or stored value is added; the button only removes the `q` and `page` the page already reads and sends). Adds AC-003-73 and AC-003-74, after CHG-074's AC-003-72. Modifies AC-003-60 (one clause). SPEC-003's Scope "In" gains "the Agent access page's "Clear filter" button (CHG-078)".
- Status: implemented. Touches no gated path (no `infra/`, no `.github/`, no `Dockerfile`, no IAM or secrets config, no Keycloak realm, no `compose.yaml` change), so the proposal and the build PR merge themselves once their checks pass. No route, no API change, no migration, no new dependency, no new stored value and no Privacy Policy change.
- Depends on: CHG-047 (the Agent access page, its filter and its empty states, AC-003-60 to AC-003-63) and CHG-047's PR #138 follow-up (account IDs, AC-003-64), both merged. **The build can start now, from `main`, beside every open build.** It edits `apps/web/src/pages/AdminAgentsPage.tsx`, its test, a new `apps/web/e2e/admin-agents-clear-filter.spec.ts`, and SPEC-003. **Independent of the CHG-077 build** (PR #264: `TicketQueuePage.tsx`, its test, `e2e/queue-clear-filters.spec.ts`, `e2e/ticket-queue.spec.ts`, SPEC-006) and **of the CHG-076 build** (issue #265: `apps/api/src/spa.rs`, `main.rs`'s tests, `test/static-files.test.ts`, `e2e/static-caching.spec.ts`, SPEC-002): neither edits SPEC-003 or any file this one edits, and this one edits none of theirs. **Independent of CHG-030** (PR #72), **CHG-031**, **CHG-034**, the infra issues, issue #218 and issue #244: it needs no cloud, no Keycloak change, no domain and no LLM call.
- Decisions: Q108 (WCAG 2.2 AA with axe), Q451 (axe in a change's own E2E file), Q483 and Q484 (the Agent access page and its name filter), Q491 (account IDs), Q673 and Q676 (CHG-077's "Clear filters", and Agent access left out of it as its own change), and Q678 to Q682 (this change).

## Why
Agent access (`/admin/agents`) has one way to narrow its two lists: "Filter by name", which puts `q` in the URL (AC-003-60). Once a name is applied there's no way back to the whole list except selecting the field's text, deleting it and pressing "Filter" again.

- **Every revocation from a filtered view ends in a dead end.** The page's own flow is "filter by the reported name, turn Agent off" (AC-003-63 does exactly that). On `204` the row leaves the list (AC-003-60), so when the filter matched one account the list is now empty and the page says "No names match “<q>”." with nothing to press. The same happens after "Turn Agent back on" on the "Agent turned off" list. The design spec's empty state is "the fact, the next action" (§7).
- **It's the last filtered list on the site without a way back.** The Knowledge Base list has "Clear search" (AC-001-11), the Bot Directory "Show All Bots" (AC-008-7), and the Ticket Queue gets "Clear filters" from CHG-077 (PR #264). CHG-077 left "Clear filters" on Agent access out as its own change (Q676), not as rejected.
- **It's small and it builds now.** One page file, its test and one new E2E file. No API, no request kind, nothing stored. It shares no file and no spec with the CHG-077 build (PR #264) or the CHG-076 build (issue #265).

It's chosen over the other candidates (Q678): the identity in the drawer below 1280 px (Q653; CHG-074 weighed it and kept the account in one place per 390 px view, Q650, and nothing has changed since); a dropdown panel on the bell (Q515; a larger design call in the shared shell); "Load more" on Bot Profile's activity (Q525; no persona has more than 10 public items); status-check pruning and issue #225 (no measured need, Q622, Q628); the Admin area (Q485, a product call and new staff routes; this change adds no route and no Admin power); palette highlighting (rejected in Q628); a keyboard-shortcuts list or another one-key shortcut (Q638); a favicon badge (Q632; the CSP's `img-src 'self'`); Settings or "Your account" in the search palette (Q548; SPEC-002, which the CHG-076 build is changing); "sign out everywhere" (little gain with 8-hour sessions); issues #244 and #218 (fix-branch items); request IDs and logs (CHG-034, SPEC-013); "This didn't help" in the chat (Q648; a weaker signal and a design call); a `theme-color` meta tag (Q535; `index.html` and SPEC-002); CHG-075's and CHG-076's leftovers (Q666, Q671: SPEC-002, `spa.rs` or the stack); robots.txt or a sitemap (Q590; `spa.rs`, and a sitemap names the domain, which isn't bought yet); CHG-077's other leftovers (Q676: chips, a "Filters" disclosure and a saved view are design calls on a page whose build is in flight). Excluded as before: the app-side `acr`/`amr` check, anything needing PR #72, the infra issues, the "Generated" badge, assigning tickets to others, streamed Agent replies.

## What changes and what doesn't
- **Changed:** `apps/web/src/pages/AdminAgentsPage.tsx` (in `AgentAccess`: a ref on the "Filter by name" field, a `clearFilter` handler that navigates to `href({ status, q: '', page: 1 })` and focuses the field, and the button after "Filter" while `q` is applied); `apps/web/src/pages/AdminAgentsPage.test.tsx` (new tests); a new `apps/web/e2e/admin-agents-clear-filter.spec.ts`; SPEC-003.
- **Existing tests that change:** none. The unit tests find "Filter" with Testing Library, which matches names exactly. `e2e/admin-agents.spec.ts` presses `getByRole('button', { name: 'Filter' })` twice; Playwright matches a string name as a case-insensitive substring, so "Clear filter" would also match, but both presses happen with no `q` applied (on `/admin/agents` from the nav link, and on `?status=revoked` from the tab link, which drops `q`), when the button isn't rendered, so strict mode still finds one button. The new E2E file uses `exact: true` throughout. The only other spec that visits `/admin/agents`, `e2e/security-headers.spec.ts`, opens it without `q` and presses nothing.
- **Unchanged:** `GET /api/admin/agents`, `POST /api/admin/agents/revocations` and `/restorations`, every parameter, response and header; `lib/admin-api.ts` (`agentsQuery`, `listAgents`); the H1, the intro, the two list links and their URLs; the field, its label, its 100-character cap and "Filter"; the empty lines' text ("No Agents yet.", "No accounts have Agent turned off.", "No names match “<q>”."); the rows, cards, reason form and their buttons; the `role="status"` and `role="alert"` regions; Previous and Next; the non-Admin and signed-out states; the nav, every other page and `App.tsx`.

## Delta (ADDED: SPEC-003 Identity and sign-in)

**The button (Q679, Q680)**
- **AC-003-73**: While a name filter is applied, `/admin/agents` (both lists) shall show a "Clear filter" button in the search form, right after "Filter". A filter is applied when the page's `q`, as it reads it from the URL (trimmed, at most 100 characters, AC-003-60), isn't empty: `?q=%20%20` doesn't count, and text typed in the field but not yet applied with "Filter" doesn't count. With no filter applied the button isn't rendered (not disabled). It shows whatever the list is doing: loading, an error, rows, or the empty line. It's a native `button` with `type="button"` (it sits in the `role="search"` form and must not submit it), the `ghost` variant, its visible text "Clear filter" as its name, and at least 24×24 px (WCAG 2.5.8). Pressing it shall:
  - make the URL the current list only: `q` and `page` go, `status` stays (`/admin/agents`, or `/admin/agents?status=revoked`). It's a new history entry, as "Filter" is, so Back brings the filter back
  - empty the field, text typed but not yet applied included
  - load the list once through the existing request, with no `q` and no `page`; a reason form that was open closes, as it does for any list load (AC-003-60)
  - move focus to the "Filter by name" field, since the button itself goes away

  The empty lines and the status region are unchanged; nothing extra is announced. At 390 px the form wraps (field, "Filter", "Clear filter") with no horizontal scroll. Tokens only; axe-clean in both themes at both widths.

**The suite (Q681)**
- **AC-003-74** (E2E): The Playwright suite (`e2e/admin-agents-clear-filter.spec.ts`), at both viewports, signed in as the seeded `admin`, shall:
  - open `/admin/agents?q=no-account-has-this-name`, see "No names match “no-account-has-this-name”." and the "Clear filter" button (`exact: true`); run axe (the AC-002-2 tags) in both themes; press it; see the URL become `/admin/agents`, the field empty and focused, the last `GET /api/admin/agents` request without `q`, no "No names match" line (the unfiltered list shows rows or "No Agents yet.", depending on the accounts other specs have made, so the spec checks neither), and no "Clear filter"; go Back and see the URL, the field's text and the empty line again
  - open `/admin/agents?status=revoked&q=no-account-has-this-name&page=2`, press "Clear filter", and see the URL become `/admin/agents?status=revoked` with "Agent turned off" still marked current (`aria-current="page"`)
  - at 390 px (the mobile project), with the button shown, see no horizontal scroll

  Axe runs in this file, not `e2e/a11y.spec.ts` (Q451). The spec filters by a name no account has and changes nothing, so specs running in parallel as the seeded `admin` (AC-003-63) don't change what it sees, and it doesn't change what they see.

## Delta (MODIFIED: SPEC-003 Identity and sign-in)
- **AC-003-60** (modified): the search form also has AC-003-73's "Clear filter" after "Filter" while a filter is applied. The field, "Filter", the lists and the empty lines are unchanged.

## Design

```mermaid
flowchart LR
  url["/admin/agents?status&q&page"] --> read["readParams (q trimmed, capped at 100)"]
  read --> applied{"q applied?"}
  applied -- no --> none["no Clear filter"]
  applied -- yes --> btn["Clear filter, after Filter in the search form"]
  btn --> clear["clearFilter: navigate(href({ status, q: '', page: 1 })), focus the field"]
  clear --> url2["/admin/agents (or ?status=revoked), new history entry"]
  url2 --> api["GET /api/admin/agents (one request, no q)"]
```

- **What it clears (Q679).** The name filter and the page. Not the list (`status`): the two links are navigation, and an Admin on "Agent turned off" who clears the filter wants every turned-off account, not the Agents. `page` goes back to 1, as "Filter" already does.
- **When it shows (Q679).** Only while the page applies a filter, read from the same `readParams` value it sends, so the button can't appear for a value the page ignored (whitespace) or miss one it applied. Text typed but not applied doesn't show it: there's nothing to clear in the list, and the field's own content is the reader's to edit. A disabled button on the unfiltered page would be noise for screen-reader and keyboard users.
- **Where: in the form, not also in the empty line (Q680).** The form sits directly above the list, so the button is one tab stop from the empty line in every state, including the dead end after a revocation. CHG-077 put a second button in the Ticket Queue's empty panel because its menu row can be far from the panel; here a second "Clear filter" two lines below the first would give screen-reader users two identical buttons in a row. `ghost` keeps it quieter than "Filter" (`secondary`).
- **Focus (Q680).** The button goes away once nothing is applied, so focus must move or it's lost to `<body>`. The field is the nearest control that stays, and the next step on this page is usually typing the next reported name. CHG-077 avoided the field on the queue because it opens a phone's keyboard; here that keyboard is what the reader needs next, and the page is an Admin tool used mostly on desktop.
- **One request, one history entry (Q680).** One `navigate` to the new URL; the list effect runs once for the new key, as it does for "Filter" and the Previous and Next links.
- **Not remembered.** Nothing is stored on the device or the account; the URL is still the only state. No Privacy Policy change.

## Security
`trust-boundary: true` (SPEC-003's). This change adds no parameter, field, route or request kind: the button removes parameters the page already reads, and the page then sends the same `GET /api/admin/agents` it sends for the unfiltered list. The page is still shown only to accounts with `admin`, and the API still decides (AC-003-57).

| STRIDE | Threat | Mitigation | Test |
|---|---|---|---|
| Elevation of privilege | The button, or the list it loads, reaches a reader without `admin` | It's rendered only inside `AgentAccess`, which renders only for `admin` (AC-003-60); the request is the existing one, and the API still answers `403` without `can_manage_agents()` (AC-003-57) | `AdminAgentsPage.test.tsx`: the existing `AC-003-60 a non-Admin sees the message and nothing is sent`, which now also checks there's no "Clear filter" |
| Tampering | A crafted URL makes the button appear with nothing to clear, keeps a value after a press, or renders markup | The button reads the parsed `q` (trimmed and capped); the new URL is built by `href` and `agentsQuery` from fixed values, not from the old query string; `q` still renders as React text (AC-003-60) | `AdminAgentsPage.test.tsx`: `AC-003-73 whitespace and typed text don't show the button`, `AC-003-73 clearing keeps the list and drops q and page`; the existing `AC-003-60 renders names, reasons and q as text` |
| Denial of service | A press sends more than one list request | One `navigate`, one URL change, one effect run for the new key | `AdminAgentsPage.test.tsx`: `AC-003-73 one press loads the list once` |
| Spoofing, Repudiation, Information disclosure | None: nothing is written, and the cleared list is the one the Admin gets from the nav link | No change | None needed |

## Test plan
- **Web, unit** (`AdminAgentsPage.test.tsx`): no button on `/admin/agents`, `?status=revoked`, `?page=2` or `?q=%20%20`, nor after typing in the field without pressing "Filter"; the button with `q` on both lists, and while the list is loading and after an error; it follows "Filter" inside the `search` form, a `button` with `type="button"`; pressing it gives `/admin/agents` (and `/admin/agents?status=revoked` from that list, with `page` dropped), empties the field (typed text included), sends exactly one new list request with no `q` and no `page`, closes an open reason form, and moves focus to the field; Back (a `MemoryRouter` history step) restores `q` and the field; no button for a non-Admin; axe with the button shown, both themes, desktop true and false.
- **E2E** (`e2e/admin-agents-clear-filter.spec.ts`, new): AC-003-74. `e2e/admin-agents.spec.ts` and every other spec pass unchanged.

| AC | Tests |
|---|---|
| AC-003-73 | `AdminAgentsPage.test.tsx`: `AC-003-73 no button without a filter`, `AC-003-73 whitespace and typed text don't show the button`, `AC-003-73 a filter shows the button on both lists`, `AC-003-73 the button follows Filter and doesn't submit`, `AC-003-73 clearing keeps the list and drops q and page`, `AC-003-73 clearing empties typed text`, `AC-003-73 one press loads the list once`, `AC-003-73 clearing closes an open reason form`, `AC-003-73 focus moves to the field`, `AC-003-73 Back restores the filter`, `AC-003-73 has no axe violations with the button shown` (both themes, desktop true and false); `e2e/admin-agents-clear-filter.spec.ts`: `AC-003-74 clear a filtered empty list`, `AC-003-74 clearing keeps the turned-off list`, `AC-003-74 no horizontal scroll at 390 px with the button` |
| AC-003-74 | `e2e/admin-agents-clear-filter.spec.ts`: `AC-003-74 clear a filtered empty list` (with axe in both themes), `AC-003-74 clearing keeps the turned-off list`, `AC-003-74 no horizontal scroll at 390 px with the button` |
| AC-003-60 | the AC-003-73 tests; the existing `AC-003-60` tests, unchanged and passing (`a non-Admin sees the message and nothing is sent` gains one assertion: no "Clear filter") |

## Delta notes
- **SPEC-003:** a new section "Clear filter on Agent access (CHG-078)" after CHG-074's section, with AC-003-73 and AC-003-74, a "Modified" line for AC-003-60 (and a "Modified by CHG-078" note beside it in CHG-047's section), the design notes, the security table, the test map and a "Left out (Q682)" line; Scope "In" gains "the Agent access page's "Clear filter" button (CHG-078)"; a CHG-078 line in its History; `decisions` adds Q678 to Q682.
- **New:** `apps/web/e2e/admin-agents-clear-filter.spec.ts`. **Changed:** `apps/web/src/pages/AdminAgentsPage.tsx`, `apps/web/src/pages/AdminAgentsPage.test.tsx`.
- **Copy:** "Clear filter" (verb first, style guide; singular, since the page has one filter). Plain, no jokes (style guide §3: auth and account pages). No other text changes.
- **`docs/features.md`:** CHG-078 moves to Shipped with the paths checked against the code; CHG-047's section notes "Clear filter". **`docs/architecture.md`:** no change (no new component, module or convention). **`docs/build-journal.md`:** the milestone.
- **Expected conflicts:** none in code. Shared docs only: `docs/features.md` (every change adds a row and a section; keep every change's status), the decision log (this adds Q678 to Q682; Q677 is taken on `chore/factory-0.6.8`, PR #263, and Q654 to Q657 on `factory/CHG-030`, PR #72; if they collide, renumber this change's) and `docs/build-journal.md`.

## What this leaves out (Q682)
A second "Clear filter" in the empty line; clearing the list (`status`) or moving between the two lists; filtering by account ID, email or subject (Q483); more filters, sorting, chips or a saved view; a keyboard shortcut; announcing "Filter cleared"; "Clear filter" on the moderation queue or any other page; any change to the field, "Filter", the empty lines' text, the API or the Admin's powers. Each is its own change.

## Needs Jon
Nothing to build, test or merge for this proposal: it touches no gated path, so it merges itself once its checks pass. No keys, cloud, domain or Keycloak change.

The build can start as soon as this merges, beside the CHG-077 and CHG-076 builds: it shares no file or spec with them. The factory's build queue is one deep, so its build issue gets `factory:build` when the queue has room; the build merges itself.

Q678 to Q682 are logged 🟡 for you to override, in particular Q678 (this change next: a way back from the dead end every filtered revocation ends in) and Q680 (one button, in the form, with focus moving to the field).
