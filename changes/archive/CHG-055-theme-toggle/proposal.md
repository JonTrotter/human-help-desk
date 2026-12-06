# CHG-055: A theme toggle in the top bar

- Spec: SPEC-002 (Accessibility and end-to-end quality), `touches: [web]` (unchanged), `trust-boundary: false` (unchanged: the choice is a device preference that never leaves the browser, and this change adds no route, no request, no stored server data and no auth code). Adds AC-002-28 to AC-002-32. Modifies SPEC-011's AC-011-5 (the Privacy Policy's `cookies` section) and AC-011-12 (what "reads storage" means on a legal page). Modifies no other SPEC-002 criterion: AC-002-2 and every other axe test keep setting the theme through the system setting, which still works exactly as before when no choice is stored.
- Status: implemented. Touches no gated path (no `infra/`, no `.github/`, no IAM or secrets config, no Keycloak realm, no `compose.yaml` change), so the proposal and the build PR merge themselves once their checks pass. No route, no migration, no API change, no new dependency (the icons are Lucide's `Sun` and `Moon`, already installed).
- Depends on: CHG-003 (the E2E and axe suite, the nav drawer and its focus trap), CHG-023 (the Privacy Policy and AC-011-12), CHG-049 (the top bar's current layout), CHG-051 (PR #163, the bell this toggle sits after, and the notification statements in `legal-content.ts`) and the tokens' existing `:root[data-theme="dark"]` and `:root:not([data-theme="light"])` rules in `styles/tokens.css`, all merged. The build edits `components/app/AppShell.tsx`, `AppShell.test.tsx`, `lib/legal-content.ts` and its test, which #163 also edited; it merged while this proposal was open, so the build can start from `main` with nothing to wait for. **Independent of CHG-054** (PR #171: it edits `tickets.rs`, `tickets/tests/mod.rs`, `tickets/tests/public.rs`, `tickets-api.ts` and its test, `TicketQueuePage.tsx` and its test, `e2e/ticket-queue.spec.ts` and SPEC-006; the build edits none of them). **Independent of issue #167** (CHG-051's follow-ups in `notifications.rs` and `notifications-api.ts`), **CHG-030** (PR #72), **CHG-031** (waits on #72), **CHG-034** (PR #78), PR #63, PR #116 and the infra issues: it needs no cloud, no Keycloak change and no LLM call.
- Decisions: Q108 (WCAG 2.2 AA in both themes), Q124 (light and dark, following the system, with a toggle), Q154 (no telemetry), Q182 (device-level memory in `localStorage`, as "Was this helpful?" does), Q208 and Q209 (the shell and drawer), Q268 (the footer), Q451 (axe in a change's own E2E file), Q492 to Q496 (the top bar after CHG-049), Q507 and Q510 (the bell's place in the top bar), and Q531 to Q535 (this change).

## Why
Q124 is one of the few design decisions Jon marked ✅ outright: "Light and dark, following the system setting, with a toggle." Design-spec §2 says the toggle "can override it, stored per device", and §4 lists "The theme toggle" in the top bar between Notifications and the avatar menu. Half of it shipped in CHG-001: the tokens carry both themes, `tokens.css` already honors `data-theme="light"` and `data-theme="dark"` on `<html>`, and every page is axe-checked in both. Nothing sets the attribute, so a visitor whose system is light can't read the site in dark, and SPEC-002's Design still says "there's no toggle yet".

- **It finishes an approved design.** It's the last top-bar control in §4 that has a defined behavior. (The avatar menu's Profile and Settings have no pages to point to; Q535.)
- **It's contained.** One small library, one component, a pre-paint script of a few lines, two placements in the shell and one Privacy Policy bullet. No server code, so nothing can go wrong on the trust boundary.
- **It's honest about storage.** The choice lives in the browser's own storage, like the "Was this helpful?" vote, and the Privacy Policy says so in the same list.
- **Its build can start now.** PR #163, which edited the same shell and policy files, has merged, and the build shares no file with PR #171.

It's chosen over the candidates Q526 passed over, re-weighed as #163 (CHG-051) merged (Q531). Staff assignment stores an assignee's subject, so besides `account/export.rs`, `account/erase.rs` and `legal-content.ts` (free now that #163 has merged) it edits `tickets.rs` and `tickets-api.ts`, which PR #171 still edits, and it extends notifications: it's bigger and still waits on #171. The avatar menu's Profile and Settings need pages that don't exist and a design for them. The CHG-044 leftovers (Q469: a notes-only Activity filter, a cosmetic appeal-card mark, note editing against SPEC-006's no-edit rule) and the CHG-045 leftovers (Q474: vote-count refinements) finish no approved design. Excluded as before: the app-side `acr`/`amr` check (CHG-031), attachments and cookieless analytics (PR #72), the "Generated" badge, issue #109, and the infra issues.

## What changes and what doesn't
- **Changed:** a new `apps/web/src/lib/theme.ts` and its test; a new `apps/web/public/theme-init.js` (the pre-paint script) and `apps/web/src/lib/theme-init.test.ts`; `apps/web/index.html` (one classic `<script src="/theme-init.js">` in `<head>`); a new `apps/web/src/components/app/ThemeToggle.tsx` and its test; `apps/web/src/components/app/AppShell.tsx` (the toggle in the top bar and the drawer) and its test; `apps/web/src/lib/legal-content.ts` (one bullet and the `updated` date) and its test; a new `apps/web/e2e/theme.spec.ts`; SPEC-002 and SPEC-011.
- **Unchanged:** `styles/tokens.css`, `design/tokens/tokens.json` and the tokens check; every color, page and component other than the shell; the nav items, the search palette, the bell, the account area and the chat panel; `e2e/a11y.spec.ts` and every existing axe test (they set no stored choice, so they still exercise the system path); the API, the database, the export, erasure and `main.rs`; `App.tsx`.

## Delta (ADDED: SPEC-002 Accessibility and end-to-end quality)

**The choice (Q532)**
- **AC-002-28**: `lib/theme.ts` shall decide the theme in effect, on every page, signed in or out:
  1. the stored choice, when `localStorage` holds exactly `"light"` or `"dark"` under the key `hhd.theme`
  2. otherwise the system setting (`matchMedia('(prefers-color-scheme: dark)')`), and `"light"` where `matchMedia` doesn't exist

  With a stored choice, `<html>` carries `data-theme` set to that choice; with none, `<html>` has no `data-theme`, and `tokens.css`'s `prefers-color-scheme` rule applies. When the visitor chooses a theme (`setTheme`):
  - if it's the theme the system setting gives, the key is removed and so is `data-theme`, so the site follows the system again
  - otherwise the key is written and `data-theme` set

  Any other stored value is ignored (treated as no choice) and never written into the DOM: `data-theme` is only ever set to one of the two literals. If storage can't be read or written (private mode, quota, a blocked origin), the switch still applies for this page view and nothing is shown; the next load follows the system. While no choice is stored, the theme in effect follows a system change at once. A choice made or cleared in another tab applies at once (the `storage` event). Nothing is sent to the server, logged or kept anywhere else.

**Before the first paint (Q532)**
- **AC-002-29**: `apps/web/public/theme-init.js` shall run before the first paint: `index.html` loads it with a classic, blocking `<script src="/theme-init.js"></script>` in `<head>`, before the module script. It reads `hhd.theme` and sets `data-theme` to `"light"` or `"dark"` only when the stored value is exactly that; any other value, or any error (storage unavailable), leaves `<html>` alone. It writes nothing, defines no global, and is a file rather than an inline script, so a later `script-src 'self'` policy allows it. A visitor who chose dark on a light system never sees a light flash on load or reload.

**The control (Q533)**
- **AC-002-30**: `components/app/ThemeToggle.tsx` shall render a `button` named "Dark theme" with `aria-pressed` `true` when the theme in effect is dark (by choice or by the system) and `false` when it's light. It shows Lucide's `Moon` when dark is in effect and `Sun` when light is (`aria-hidden`), so the state isn't shown by color alone. Pressing it (click, Enter or Space) switches to the other theme through `setTheme` and keeps focus on the button. Tokens only, no animation, a visible focus ring, a 44 px target wherever it shows below 1280 px (the drawer, including 1024 to 1279 px), axe-clean in both themes at both widths. It sends no request.
- **AC-002-31**: The toggle shall appear in two places, signed in and signed out:
  - **from 1280 px**: in the top bar's right-hand group, after Notifications (CHG-051's bell, shown signed in) and before the account area ("Sign in", or the name, role and "Sign out"), as a ghost icon button (design-spec §4's order)
  - **below 1280 px**: not in the top bar (design-spec §4's mobile top bar is ☰, the logo, search and the account), but in the nav drawer, after the `Main` nav at the bottom of the panel, as a ghost button with the visible text "Dark theme" beside the icon (the name stays "Dark theme", so it passes axe's label-in-name rule). It's inside the drawer's focus trap (AC-002-5), and pressing it doesn't close the drawer.

  The two never show at once: the top-bar one is `hidden xl:inline-flex` and the drawer is `xl:hidden`.

**The suite (Q534)**
- **AC-002-32** (E2E): The Playwright suite (`e2e/theme.spec.ts`), at both viewports, shall:
  - with the system light (`emulateMedia`), open `/`, press "Dark theme" (in the top bar at desktop, in the drawer after "Open menu" on mobile), see it pressed, `<html data-theme="dark">` and the body background equal to the dark `background` token (`tokens.ts`), then reload and see the same
  - with the system dark, press it to switch to light, see `localStorage["hhd.theme"]` be `"light"`, press it again, and see the key gone and `<html>` without `data-theme`
  - store `"dark"`, reload with every script request except `/theme-init.js` aborted (`route.request().resourceType() === 'script'`), and see `<html data-theme="dark">` and the dark body background: the pre-paint script alone applied it
  - run axe (the AC-002-2 tags) on `/` with the toggle visible (the drawer open on mobile), with the theme set by the toggle, in both themes

  Axe runs in this file, not `e2e/a11y.spec.ts` (Q451), the shared matrix other changes keep editing.

## Delta (MODIFIED)
- **AC-011-5** (modified): the Privacy Policy's `cookies` section gains a last bullet: "If you switch between the light and dark themes, your browser remembers your choice in its own storage, until you switch back to your device’s setting. It isn’t sent to us." Its `updated` date becomes the build's date. The closing line ("These are needed for the site to work, so there’s no cookie banner…") stays true: a remembered display preference is part of the service the visitor asked for.
- **AC-011-12** (modified): "No legal page, footer or entry-point line shall set or read … `localStorage`" stays true of those parts. The app shell's theme (AC-002-28, AC-002-29) reads `hhd.theme` on every page, legal pages included, before any page renders, and writes it only when the visitor presses the toggle. `LegalPage.test.tsx`'s storage check is unchanged (the page itself touches no storage), and AC-011-13's E2E check that cookies and storage are unchanged still holds, because nothing is written without a press.

## Design

```mermaid
sequenceDiagram
  participant H as index.html head
  participant S as localStorage (hhd.theme)
  participant R as React (ThemeToggle)
  H->>S: theme-init.js reads the key
  H->>H: data-theme = "light" | "dark" only if exactly that
  Note over H: first paint in the right theme
  R->>S: useTheme reads the key, matchMedia for the system
  R->>R: aria-pressed, icon
  R->>S: press: write the key, or remove it if it equals the system
  R->>H: set or remove data-theme
```

- **Two states, not three.** A single "Dark theme" toggle is what §4 draws and what every visitor understands. A "System / Light / Dark" menu would be a third control to learn for one rare need, returning to the system setting, and that's covered by clearing the choice whenever it matches the system: press it twice and you're following the system again.
- **The tokens already do the work.** `tokens.css` has the dark values twice, once for `data-theme="dark"` and once for `prefers-color-scheme: dark` unless `data-theme="light"`. So the toggle only sets one attribute and changes no color, and the tokens check is untouched.
- **A file, not an inline script.** An inline `<script>` would be the usual no-flash trick, but it would block a future `script-src 'self'` policy. A tiny classic script from `public/` is served by the existing `ServeDir` like any asset and runs before the bundle.
- **`hhd.theme` beside `hhd.kb.feedback.*`.** The site's one other `localStorage` use (Q182) is per device and so is this, under the same prefix. Storage failures are swallowed the same way.
- **The drawer below 1280 px.** The mobile top bar is already full at 390 px (the wordmark gives way when search and an account are there, CHG-049), and §4's mobile bar has no toggle. The drawer holds the nav and nothing else, so the toggle at its foot is easy to find and inside the existing focus trap.
- **Named "Dark theme" with `aria-pressed`.** A toggle button with a fixed name and a pressed state is the pattern screen readers announce best ("Dark theme, toggle button, pressed"); a name that changes with the state ("Switch to light") would contradict `aria-pressed`. The KB category cards already use `aria-pressed` the same way.

## Security
`trust-boundary: false`: no request, route, server data or auth code. The table is for completeness.

| STRIDE | Threat | Mitigation | Test |
|---|---|---|---|
| Spoofing | n/a: the toggle acts for no one and reads no session | none needed | none |
| Tampering | A crafted `hhd.theme` value (another script on the origin, a browser extension) is written into the DOM or a class name | Only the exact strings `"light"` and `"dark"` are used; `data-theme` is set from a literal, never from the stored string; anything else counts as no choice | `lib/theme.test.ts`: `AC-002-28 any other stored value is ignored`; `lib/theme-init.test.ts`: `AC-002-29 ignores a missing or unknown value` |
| Repudiation | n/a: nothing is recorded | none needed | none |
| Information disclosure | The choice is sent to the server or a third party, or becomes a tracking signal | No request is made; the value stays in the browser; the Privacy Policy says so | `ThemeToggle.test.tsx`: `AC-002-30 makes no request`; `lib/legal-content.test.ts`: `AC-011-5 the Privacy Policy says the theme choice stays in the browser` |
| Denial of service | Storage that throws (private mode, quota) breaks the page | Every storage call is in `try`; the switch applies for the visit | `lib/theme.test.ts`: `AC-002-28 storage that throws still switches for the visit`; `lib/theme-init.test.ts`: `AC-002-29 survives storage that throws` |
| Elevation of privilege | n/a: no capability depends on the theme | none needed | none |

**Accepted:** a visitor's theme choice is visible to anything that can already read the origin's `localStorage`, as the "Was this helpful?" votes are. It's a display preference with no personal data.

## Test plan
- **Web, unit** (`lib/theme.test.ts`, `lib/theme-init.test.ts`, `components/app/ThemeToggle.test.tsx`, `components/app/AppShell.test.tsx`, `lib/legal-content.test.ts`): the choice rules with `matchMedia` and `localStorage` stubbed; the pre-paint script run against a fresh `document` (imported with `?raw`); `index.html` loading it before the module; the button's name, pressed state, icon, focus and no request; the two placements and the drawer's focus trap; the policy bullet; axe on the toggle in both themes at both widths.
- **E2E** (`e2e/theme.spec.ts`): AC-002-32.

| AC | Tests |
|---|---|
| AC-002-28 | `lib/theme.test.ts`: `AC-002-28 follows the system setting with no stored choice`, `AC-002-28 a stored choice overrides the system`, `AC-002-28 choosing the system's theme clears the stored choice`, `AC-002-28 choosing the other theme stores it`, `AC-002-28 any other stored value is ignored`, `AC-002-28 storage that throws still switches for the visit`, `AC-002-28 follows a system change while no choice is stored`, `AC-002-28 applies a choice made in another tab`, `AC-002-28 no matchMedia means light` |
| AC-002-29 | `lib/theme-init.test.ts`: `AC-002-29 applies a stored dark or light choice`, `AC-002-29 ignores a missing or unknown value`, `AC-002-29 survives storage that throws`, `AC-002-29 writes nothing`, `AC-002-29 index.html loads it as a classic script before the module` |
| AC-002-30 | `ThemeToggle.test.tsx`: `AC-002-30 is a toggle button named Dark theme`, `AC-002-30 aria-pressed and the icon follow the theme in effect`, `AC-002-30 pressing switches the theme and keeps focus`, `AC-002-30 makes no request`, `AC-002-30 the drawer button is a 44 px target at 390 and 1100 px`, `AC-002-30 has no axe violations` (both themes, both widths) |
| AC-002-31 | `AppShell.test.tsx`: `AC-002-31 the toggle sits after Notifications and before the account area from 1280px`, `AC-002-31 it shows signed out too`, `AC-002-31 below 1280px it's in the drawer after the nav, inside the focus trap`, `AC-002-31 pressing it in the drawer keeps the drawer open` |
| AC-002-32 | `e2e/theme.spec.ts`: `AC-002-32 switching to dark sticks after a reload`, `AC-002-32 switching back to the system theme clears the choice`, `AC-002-32 the pre-paint script applies the choice before the app runs`, `AC-002-32 axe with the toggle in both themes`, at both viewports |
| AC-011-5 | `lib/legal-content.test.ts`: `AC-011-5 the Privacy Policy says the theme choice stays in the browser` |
| AC-011-12 | `LegalPage.test.tsx` and `e2e/legal.spec.ts`: the existing AC-011-12 and AC-011-13 tests, unchanged |
| AC-002-2, -5 | the existing tests, unchanged (no stored choice, so the system path) |

## Delta notes
- **SPEC-002:** a new section "Theme toggle (CHG-055)" at the end, with AC-002-28 to AC-002-32, the design notes, the test map and an "Implementation (CHG-055)" line. The front matter's `decisions` adds Q531 to Q535. The Design's **Themes** line drops "there's no toggle yet" and says the existing axe tests set the system setting with no stored choice, while `e2e/theme.spec.ts` covers the toggle.
- **SPEC-011:** a "Modified by CHG-055" section with AC-011-5 and AC-011-12 as above; `decisions` adds Q532. Its "Privacy Policy text" gains the bullet. Its Security table's Information disclosure row, which cites `AppShell.test.tsx` for "storage untouched", says that test covers `SiteFooter` only, and that the shell reads `hhd.theme` (AC-002-28) apart from the legal pages.
- **New:** `apps/web/src/lib/theme.ts` and its test, `apps/web/public/theme-init.js`, `apps/web/src/lib/theme-init.test.ts`, `apps/web/src/components/app/ThemeToggle.tsx` and its test, `apps/web/e2e/theme.spec.ts`. **Changed:** `apps/web/index.html`, `apps/web/src/components/app/AppShell.tsx` and its test, `apps/web/src/lib/legal-content.ts` and its test. Files in `public/` are copied as is, so the build should stay warning-free; confirm it does.
- **Copy:** "Dark theme" and the Privacy Policy bullet. No joke: buttons say exactly what happens and legal text is plain (style guide §3).
- **`docs/features.md`:** CHG-055 moves to Shipped with the paths checked against the code. **`docs/architecture.md`:** the pre-paint script and the `hhd.theme` key beside the other device storage. **`docs/build-journal.md`:** the milestone.
- **Expected conflicts:** none in code. PR #163 (CHG-051), which edited `AppShell.tsx`, `AppShell.test.tsx`, `legal-content.ts` and its test, has merged, so the build starts from `main` with no wait. With PR #171 it shares only `docs/features.md` and `docs/build-journal.md`, where each adds its own lines.

## What this leaves out (Q535)
A three-way "System / Light / Dark" menu; remembering the choice on the account or across devices; more themes (high contrast, sepia) or a per-page theme; the avatar menu, Profile and Settings (no such pages yet); a `theme-color` meta tag or a different favicon per theme; animating the switch; a keyboard shortcut; changing `tokens.json`, any color or the tokens check; moving the existing axe tests from `emulateMedia` to the toggle. Each is its own change.

## Needs Jon
Nothing to build, test or merge: this proposal and its build PR touch no gated path, so they merge themselves once their checks pass. No keys, cloud or Keycloak change. The build waits on no other PR: PR #163 (CHG-051), which edited the same shell and policy files, has merged.

Q531 to Q535 are logged 🟡 for you to override, in particular Q531 (the theme toggle over staff assignment, the avatar menu and the CHG-044/045 leftovers) and Q532 (a two-state toggle whose choice is cleared when it matches the system, so there's no separate "System" option).
