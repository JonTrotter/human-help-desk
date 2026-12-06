# CHG-057: The account menu and a Settings page

- Spec: SPEC-003 (Identity and sign-in), `touches: [api, web, compose, db]` (unchanged; this change touches `web` only), `trust-boundary: true` (unchanged, set since CHG-006: the spec owns sign-in and sessions. This change adds no route, no request, no stored server data and no auth code. It moves the existing "Sign out" control, whose flow (AC-003-8) is unchanged, into a menu, and adds a page that reads only the session the shell already reads). Adds AC-003-65 to AC-003-68. Modifies AC-003-10, AC-003-12, AC-003-35, AC-003-38 and AC-003-63, and SPEC-002's AC-002-28. Modifies no other SPEC-002 criterion, and no SPEC-011 or SPEC-014 criterion.
- Status: implemented. Touches no gated path (no `infra/`, no `.github/`, no IAM or secrets config, no Keycloak realm, no `compose.yaml` change), so the proposal and the build PR merge themselves once their checks pass. One new route in the SPA (`/settings`), none in the API; no migration; no new dependency (the icons are Lucide's `User`, `Settings` and `LogOut`, already installed).
- Depends on: CHG-006 and CHG-032 (the top bar's account area, sign-out, the account type and `/account-type`), CHG-033 (`/account`, "Your account"), CHG-047 (AC-003-63's E2E), CHG-049 (the top bar's current layout), CHG-051 (the bell before the account area, AC-014-7) and CHG-055 (`lib/theme.ts` and the "Dark theme" toggle), all merged. **Independent of CHG-056** (issue #179, the build on `factory/CHG-056`: it edits `tickets.rs`, a new `tickets/assign.rs`, `TicketPage.tsx`, `TicketActivity.tsx`, `TicketQueuePage.tsx`, `tickets-api.ts`, `account/export.rs`, `account/erase.rs`, `legal-content.ts`, a new `e2e/ticket-assignment.spec.ts`, SPEC-006, SPEC-003 and SPEC-011, and lists `AppShell.tsx` and `App.tsx` as unchanged; this build edits none of those code files). **Independent of PR #175** (issue #167's fix: `notifications.rs`, `notifications/tests.rs`, `moderation/retention.rs`, `notifications-api.ts` and its test, `NotificationBell.test.tsx` and SPEC-014; this build edits none of them). **Independent of CHG-030** (PR #72), **CHG-031** (waits on #72), **CHG-034** (PR #78), PR #63, PR #116 and the infra issues: it needs no cloud, no Keycloak change and no LLM call. The build can start from `main` now.
- Decisions: Q119 and Q220 (avatars are initials), Q124 and Q182 (the theme, per device), Q208 and Q209 (the shell and its routes), Q268 (the footer), Q371 (Agent is self-serve), Q451 (axe in a change's own E2E file), Q492 to Q496 (the top bar after CHG-049), Q510 (the bell's place), Q531 to Q535 (the theme toggle), and Q544 to Q548 (this change).

## Why
Design-spec §4 lists the top bar's last item as "The avatar menu: Profile, Settings, Sign out". Everything else in §4 is built: search (CHG-049), "Ask an Agent" (CHG-020), Notifications (CHG-051) and the theme toggle (CHG-055). The account area is still CHG-006's stopgap, the display name, the role and a "Sign out" button side by side. At 390 px that's three controls in a bar that already holds ☰, the logo, search and the bell, and §4's mobile bar shows only "the avatar".

- **It finishes an approved design.** It's the last unbuilt item in §4's top bar, and §11 already lists the Avatar component.
- **The pages exist, or nearly.** Earlier choices passed this over because Profile and Settings had "no pages to point to" (Q535, Q537). Since CHG-033, `/account` ("Your account": name, email, account type, download your data, delete your account) is the profile page in all but name. Settings needs one small page, and CHG-055 gave it its first real setting: Q535 left a "System / Light / Dark" choice out of the one-button toggle, and a Settings page is where that third option belongs.
- **It's contained and on no open PR's code.** One component, one page, a route, two functions in `lib/theme.ts`, and test locators. No server code, so nothing new crosses the trust boundary.
- **Its build can start now.** It shares no code file with the CHG-056 build or PR #175.

**It's chosen over the other candidates (Q544).** The second assignment slice, notifying the assignee (Q543), needs CHG-056's `ticket_assignment_change` table, which isn't merged, and edits `notifications.rs` and `notifications-api.ts`, which PR #175 edits: its build would wait on both. The CHG-044 leftovers (Q469: a notes-only Activity filter, a cosmetic mark on the appeal card, note editing against SPEC-006's no-edit rule) and the CHG-045 leftovers (Q474: vote-count refinements) finish nothing approved. The other unspecced design-spec items are blocked or excluded: attachments on Submit a Ticket (storage, PR #72), streamed Agent replies on tickets (Q68: an LLM writing ticket replies, in `tickets.rs` with CHG-056), the Moderation "edit" action (it would edit `TicketActivity.tsx` and the moderation routes CHG-056's Activity work sits beside), and the "Generated" badge. Excluded as before: the app-side `acr`/`amr` check (CHG-031), anything needing PR #72, and the infra issues.

## What changes and what doesn't
- **Changed:** a new `apps/web/src/components/app/AccountMenu.tsx` (the avatar, the menu and `initials`) and its test; `apps/web/src/components/app/AppShell.tsx` (`Account` renders `AccountMenu` when signed in) and its test (the AC-003-10 and AC-014-7 locators, and AC-002-31's "before the account area"); a new `apps/web/src/pages/SettingsPage.tsx` and its test; `apps/web/src/App.tsx` (one `ROUTES` entry, `/settings`, no nav item); `apps/web/src/pages/AccountPages.tsx` (exports `SignedIn`, unchanged otherwise); `apps/web/src/lib/theme.ts` (`ThemeChoice`, `themeChoice`, `setThemeChoice`, `useThemeChoice`) and its test; `apps/web/src/pages/AccountTypePage.tsx` and its test (the first-choice intro line); `apps/web/src/pages/LegalPage.test.tsx` (waits for the avatar instead of "Sign out"); a new `apps/web/e2e/account-menu.ts` (`openAccountMenu`) and `apps/web/e2e/account-menu.spec.ts`; `e2e/sign-in.spec.ts`, `e2e/account-type.spec.ts`, `e2e/admin-agents.spec.ts`, `e2e/tickets.spec.ts` and `e2e/ticket-replies.spec.ts` (they reach the role link and "Sign out" through `openAccountMenu`); SPEC-003, SPEC-002 and design-spec §4's avatar-menu line.
- **Unchanged:** `POST /api/auth/logout`, `signOut` and where sign-out lands (AC-003-8); `GET /api/me` and `useMe`; "Sign in" while signed out (AC-003-9); `/account`, `/account/delete`, `/account/deleted` and their copy (AC-003-50 to AC-003-53); `/account-type` apart from one intro line; the "Dark theme" toggle, `setTheme`, `theme-init.js` and the Privacy Policy (`legal-content.ts`); the nav, the drawer, the search palette (`site-search.ts`), the bell and the chat panel; the API, the database, the export, erasure and `main.rs`; `e2e/a11y.spec.ts`.

## Delta (ADDED: SPEC-003 Identity and sign-in)

**The avatar (Q545)**
- **AC-003-65**: While signed in, the top bar's account area shall be a single button, the avatar, in the place the name, role and "Sign out" held (after the theme toggle from 1280 px, after Notifications below it):
  - round (`radius-full`), `secondary` background and foreground from tokens, 40 by 40 px from 1280 px and 44 by 44 px below
  - it shows `initials(name)`, `aria-hidden`: the first letter (`\p{L}`) of the display name's first word and of its last word when there's more than one, upper-cased, so "Ada Lovelace" is "AL" and "Ada" is "A". A word with no letter is skipped; a name with no letter at all shows Lucide's `User` icon (`aria-hidden`) instead. The name is rendered as text, never as HTML.
  - its accessible name is "Account menu: <display name>"; it has `aria-expanded` and `aria-controls` naming the menu
  - while signed out it isn't there, and "Sign in" is (AC-003-9, unchanged); while `GET /api/me` is pending, neither is (unchanged)

**The menu (Q545)**
- **AC-003-66**: Pressing the avatar (click, Enter or Space) shall open the menu, a disclosure panel below it, aligned to its right edge, at most `min(18rem, 100vw - 1rem)` wide, with `popover` colors, `shadow-popover` and `radius-lg`. It holds, in this order:
  1. the display name (`text-label`; a long name wraps, it isn't cut) and, under it, the role as today's link: the highest role's label (style guide §6), to `/account-type`, with the accessible name "Account type: <label>. Change it."
  2. a "Your account" link to `/account` (design-spec §4's "Profile"; Lucide `User`)
  3. a "Settings" link to `/settings` (Lucide `Settings`)
  4. a "Sign out" button (Lucide `LogOut`) that runs AC-003-8's sign-out as the top bar does today, disabled while it runs

  Each item is at least 44 px tall at every width, with a visible focus ring; the link to the page being shown has `aria-current="page"`. Icons are `aria-hidden`. It's not an ARIA `menu`: it's a list of links and one button, reached with Tab from the avatar, so there are no arrow-key or typeahead rules to learn. Focus stays on the avatar when it opens. It closes, and `aria-expanded` turns `false`, when:
  - the avatar is pressed again
  - Escape is pressed while focus is on the avatar or in the panel, and focus returns to the avatar
  - a pointer goes down outside the avatar and the panel
  - focus moves to something outside both
  - any link in it is followed (the route changes)

  While closed it's `hidden`, so nothing in it is in the tab order or the accessibility tree. No animation, no focus trap, no scrim, and it sends no request when it opens.

**The Settings page (Q546)**
- **AC-003-67**: `/settings` shall be a route with no nav item. Signed out, it shall redirect to `/sign-in?returnTo=%2Fsettings` (replacing the history entry), and while `GET /api/me` is pending show "Checking your sign-in…", as `/account` does (the same `SignedIn` wrapper). Signed in, it shall show the H1 "Settings" and two sections:
  - **Theme** (H2): "Choose how Human Help Desk looks on this device. Your choice stays in this browser and isn't sent to us." Then a `fieldset` (legend "Theme", visually hidden, since the H2 says it) of three native radio buttons, each label a 44 px target: "Match my device", "Light" and "Dark". The checked one is `themeChoice()` (AC-002-28 as modified). Choosing one applies it at once through `setThemeChoice` (there's no Save button: nothing is submitted) and says, in a polite live region, "Theme set to match your device.", "Theme set to Light." or "Theme set to Dark." Arrow keys move between the options as in any radio group, and each one applies as it's checked. It follows a change made with the "Dark theme" toggle or in another tab at once.
  - **Account type** (H2): "Your account type is <label>." (the highest role's label) and a link "Change your account type" to `/account-type`, which says what applies when the type is locked or Agent is turned off (AC-003-35, AC-003-61).

  Tokens only, axe-clean in both themes at both widths. The page sends no request of its own; `GET /api/me` is the shell's.

**The suite (Q547)**
- **AC-003-68** (E2E): The Playwright suite (`e2e/account-menu.spec.ts`), at both viewports, shall:
  - sign in as the seeded `user` through Keycloak's form (as `e2e/sign-in.spec.ts` does), press "Account menu: Test User", and see, in order, "Test User", the link "Account type: User. Change it.", "Your account", "Settings" and "Sign out"; press Escape and see the panel hidden and focus on the avatar
  - open it, follow "Settings", land on `/settings` with the panel closed, and see "Match my device" checked with the system light (`emulateMedia`)
  - choose "Dark": `<html data-theme="dark">`, `localStorage["hhd.theme"]` `"dark"` and the dark `background` token on the body; reload and see "Dark" still checked; at desktop, see the top bar's "Dark theme" toggle pressed
  - choose "Light" and see `"light"` stored and `data-theme="light"`, though the system is light too; choose "Match my device" and see the key gone and no `data-theme`
  - open the menu, follow "Your account", and land on `/account`
  - open the menu, press "Sign out", and see `/api/me` return `401`; then visit `/settings` and land on `/sign-in?returnTo=%2Fsettings`
  - run axe (the AC-002-2 tags) on `/` with the menu open and on `/settings`, in both themes

  A new `e2e/account-menu.ts` exports `openAccountMenu(page)` (press the banner's "Account menu" button and wait for the panel), which every other spec that reads the role or signs out from the top bar uses. Axe runs in this file, not `e2e/a11y.spec.ts` (Q451).

## Delta (MODIFIED)
- **AC-003-10** (modified): While signed in, the top bar shall show the avatar (AC-003-65), and the account's display name, role and "Sign out" control are in its menu (AC-003-66). The role keeps its link to `/account-type`, its text and its accessible name "Account type: <label>. Change it."; the "Your account: <name>" link is replaced by the menu's "Your account" item and the avatar's name "Account menu: <name>". Signing out returns the visitor where it does today (AC-003-8).
- **AC-003-12** (modified): the E2E checks the top bar after sign-in by opening the account menu (`openAccountMenu`) and seeing the name and the role link there, and signs out with the menu's "Sign out". Everything else is unchanged.
- **AC-003-35** (modified): with no type chosen, the intro reads "You can change this later from the account menu in the top bar." Every other line of `/account-type` is unchanged.
- **AC-003-38** (modified): the E2E reaches the top bar's account type through `openAccountMenu` ("from the account menu's account type, change back to User"). Its steps are otherwise unchanged.
- **AC-003-63** (modified): the E2E sees the top bar say "User" by opening the account menu in the fresh account's context. Its steps are otherwise unchanged.
- **AC-002-28** (modified): `lib/theme.ts` shall also offer the three-way choice the Settings page shows:
  - `themeChoice()`: `"light"` or `"dark"` when `<html>` carries that `data-theme` (the stored choice, or this page view's when storage can't be written), otherwise `"system"`; `useThemeChoice()` keeps it current through `subscribeTheme`
  - `setThemeChoice(choice)`: `"system"` removes the key and `data-theme`; `"light"` or `"dark"` writes the key and sets `data-theme` **even when it's the theme the system gives**, so a visitor who picks "Light" in Settings stays light if the system later turns dark. It notifies every subscriber, so the toggle and the Settings page agree at once.

  `setTheme`, the toggle's switch, is unchanged: choosing the system's own theme there still clears the choice, so pressing the toggle on a pinned "Light" that matches the system makes it follow the system again, which the Settings page then shows as "Match my device". The stored values, the key, the literal-only `data-theme`, the storage-failure handling, the `storage` event and the pre-paint script are unchanged. The Privacy Policy's bullet ("…until you switch back to your device's setting") stays true, so AC-011-5 is unchanged.

## Design

```mermaid
flowchart LR
  A[Avatar button<br/>Account menu: name] -- press --> M[Menu panel]
  M --> R[Account type: label. Change it.<br/>/account-type]
  M --> Y[Your account<br/>/account]
  M --> S[Settings<br/>/settings]
  M --> O[Sign out<br/>POST /api/auth/logout]
  S --> T[Theme: Match my device / Light / Dark<br/>lib/theme.ts, localStorage hhd.theme]
  S --> K[Account type<br/>link to /account-type]
```

- **"Your account", not "Profile".** `/account` exists, its H1 is "Your account", and the Privacy Policy and Terms link to it by that name (CHG-033). A menu item called "Profile" that opens a page called "Your account" would make a reader wonder whether they landed in the right place, and renaming the page would reach into `legal-content.ts`, which CHG-056 is editing. Design-spec §4's line becomes "The avatar menu: Your account, Settings, Sign out".
- **A disclosure, not an ARIA menu.** The design spec's component table suggests shadcn's `DropdownMenu`, which is Radix's `role="menu"`: arrow keys, typeahead and focus moved into the menu. The panel holds three links and one button, which the ARIA Authoring Practices treat as navigation, better served by a disclosure button and a plain list in the tab order. It also needs no new dependency. Its look follows the design spec's menu: popover colors, a shadow, `radius-lg`.
- **Initials, not pictures.** Avatars are initials until there's art (Q220), and an account has no picture anyway: Keycloak holds only a name and an email. Initials use the display name the session already has; nothing new is read or stored.
- **The role stays one tap from the top bar.** CHG-032 promised the account type can be changed "from the top bar", and AC-003-38's E2E does it. Keeping the same link, with the same accessible name, inside the menu keeps that promise and lets the existing tests find it with one extra step.
- **A Settings page with real settings.** The theme is the one preference the site has. On the page, "Match my device" makes the system-following state visible and choosable, which a single toggle can't (Q532), and "Light" or "Dark" there is a deliberate choice that holds even when the system changes. The account type is a setting too; its section points to `/account-type` instead of repeating that page's form.
- **Applied at once.** A theme radio that waits for a Save button would show one theme while selected and another until saved. Nothing goes to the server, so there's nothing to submit; the live region says what changed.
- **No email in the menu.** The top bar is seen over a shoulder and in screen shares; the email stays on `/account`.

## Security
`trust-boundary: true` is the spec's. This change adds no route, request, stored server data or auth code: the API sees exactly the requests it sees today.

| STRIDE | Threat | Mitigation | Test |
|---|---|---|---|
| Spoofing | A display name crafted to look like a role or another account ("Admin", markup) misleads in the menu | The name is React text, never HTML; the role comes from `roles`, not the name, and keeps its own link and accessible name; initials take letters only | `AccountMenu.test.tsx`: `AC-003-65 initials use letters only and fall back to an icon`, `AC-003-66 a name with markup renders as text` |
| Tampering | A crafted `hhd.theme` value reaches the DOM through the new functions | `themeChoice` reads only the literal `data-theme` values; `setThemeChoice` writes only `"light"` or `"dark"` and sets `data-theme` from a literal | `lib/theme.test.ts`: `AC-002-28 setThemeChoice writes only the two literals`, `AC-002-28 themeChoice ignores any other stored value` |
| Repudiation | n/a: nothing new is recorded | none needed | none |
| Information disclosure | The menu shows account details to a shoulder-surfer or screen share; the theme choice leaves the browser | The menu shows the name and role the top bar shows today, and no email; the panel is `hidden` while closed; the theme stays in `localStorage` and no request is made | `AccountMenu.test.tsx`: `AC-003-66 shows the name and role, never the email`, `AC-003-66 the closed panel is hidden`; `SettingsPage.test.tsx`: `AC-003-67 makes no request` |
| Denial of service | A failed sign-out leaves the visitor stuck in a disabled menu; storage that throws breaks Settings | "Sign out" falls back to `/` as today (`signOut().catch`); every storage call is in `try` and the choice applies for the visit | `AccountMenu.test.tsx`: `AC-003-66 Sign out still leaves when the request fails`; `lib/theme.test.ts`: `AC-002-28 setThemeChoice with storage that throws still applies for the visit` |
| Elevation of privilege | `/settings` shows another account's data, or the menu offers a page the reader can't use | The page renders only `useMe`'s own session and redirects signed out; it offers no new capability, and `/account-type` keeps its own rules (AC-003-35, AC-003-61) | `SettingsPage.test.tsx`: `AC-003-67 signed out redirects to sign-in with returnTo`; `e2e/account-menu.spec.ts`: `AC-003-68 signed out /settings goes to sign-in` |

**Accepted:** the theme choice is visible to anything that can read the origin's `localStorage`, as it is today.

## Test plan
- **Web, unit** (`components/app/AccountMenu.test.tsx`, `components/app/AppShell.test.tsx`, `pages/SettingsPage.test.tsx`, `lib/theme.test.ts`, `pages/AccountTypePage.test.tsx`, `pages/LegalPage.test.tsx`): initials; the avatar's name, state and sizes; the menu's items, order, current item and every way it closes; sign-out success and failure; the Settings page signed out, loading and signed in, its radios, live region, and sync with the toggle and other tabs; the new theme functions with `matchMedia` and `localStorage` stubbed; axe on the open menu and the page in both themes at both widths.
- **E2E** (`e2e/account-menu.spec.ts`): AC-003-68. The five existing specs that touch the account area go through `openAccountMenu` and keep their assertions.

| AC | Tests |
|---|---|
| AC-003-65 | `AccountMenu.test.tsx`: `AC-003-65 initials from the first and last word`, `AC-003-65 initials use letters only and fall back to an icon`, `AC-003-65 the avatar is named Account menu with aria-expanded and aria-controls`, `AC-003-65 the avatar is 40 px from 1280px and 44 px below`; `AppShell.test.tsx`: `AC-003-65 the avatar replaces the name, role and Sign out signed in`, `AC-003-9 shows Sign in while signed out` (existing) |
| AC-003-66 | `AccountMenu.test.tsx`: `AC-003-66 opens with the name, role link, Your account, Settings and Sign out in order`, `AC-003-66 shows the name and role, never the email`, `AC-003-66 a name with markup renders as text`, `AC-003-66 the closed panel is hidden`, `AC-003-66 Escape closes it and returns focus to the avatar`, `AC-003-66 a pointer outside closes it`, `AC-003-66 focus leaving closes it`, `AC-003-66 following a link closes it`, `AC-003-66 marks the current page`, `AC-003-66 Sign out signs out and is disabled while it runs`, `AC-003-66 Sign out still leaves when the request fails`, `AC-003-66 items are 44 px targets`, `AC-003-66 opening makes no request`, `AC-003-66 has no axe violations` (open, both themes, both widths) |
| AC-003-67 | `SettingsPage.test.tsx`: `AC-003-67 signed out redirects to sign-in with returnTo`, `AC-003-67 shows Checking your sign-in while pending`, `AC-003-67 shows the Theme and Account type sections`, `AC-003-67 the checked option follows the stored choice`, `AC-003-67 choosing applies at once and announces it`, `AC-003-67 follows the toggle and another tab`, `AC-003-67 links to /account-type with the role label`, `AC-003-67 makes no request`, `AC-003-67 has no axe violations` (both themes, both widths); `AppShell.test.tsx`: `AC-003-67 /settings is routed with no nav item` (rendering `AppRoutes`) |
| AC-003-68 | `e2e/account-menu.spec.ts`: `AC-003-68 the menu lists the account's items and Escape closes it`, `AC-003-68 Settings changes the theme and it sticks`, `AC-003-68 Your account and Sign out from the menu`, `AC-003-68 signed out /settings goes to sign-in`, `AC-003-68 axe on the open menu and Settings in both themes`, at both viewports |
| AC-003-10 | `AppShell.test.tsx`: the AC-003-10 tests, reworked: `AC-003-10 the menu holds the display name, role and Sign out`, `AC-003-10 the role links to /account-type with its accessible name`, `AC-003-10 employee is labelled Agent` |
| AC-003-12 | `e2e/sign-in.spec.ts`: `AC-003-12` (through `openAccountMenu`) |
| AC-003-35 | `AccountTypePage.test.tsx`: the AC-003-35 first-choice test, with the new intro |
| AC-003-38 | `e2e/account-type.spec.ts`: the AC-003-38 tests (through `openAccountMenu`) |
| AC-003-63 | `e2e/admin-agents.spec.ts`: `AC-003-63` (through `openAccountMenu`) |
| AC-002-28 | `lib/theme.test.ts`: the existing AC-002-28 tests, unchanged, plus `AC-002-28 themeChoice is system with no choice and the choice otherwise`, `AC-002-28 themeChoice ignores any other stored value`, `AC-002-28 setThemeChoice system clears the key and data-theme`, `AC-002-28 setThemeChoice pins a theme that matches the system`, `AC-002-28 setThemeChoice writes only the two literals`, `AC-002-28 setThemeChoice with storage that throws still applies for the visit`, `AC-002-28 setThemeChoice notifies subscribers` |
| AC-014-7, AC-002-31 | `AppShell.test.tsx`: the existing tests, with "the account area" found by the avatar instead of the "Your account: Ada" link |
| AC-011-12 | `LegalPage.test.tsx`: the existing test, waiting for the avatar instead of "Sign out" |

## Delta notes
- **SPEC-003:** a new section "The account menu and Settings (CHG-057)" at the end, with AC-003-65 to AC-003-68, the design notes, the security table, the test map and an "Implementation (CHG-057)" line, and a "Modified by CHG-057" list for AC-003-10, -12, -35, -38 and -63, each original criterion marked "(modified by CHG-057)" where it stands. The Scope's "In" adds "the account menu and the Settings page" and its "Out" drops "account pages" (CHG-033 built them). `decisions` adds Q544 to Q548. A History line. If the CHG-056 build has merged first, its "Modified by CHG-056" section is already at the end: add this one after it.
- **SPEC-002:** a "Modified by CHG-057" section with AC-002-28 as above; `decisions` adds Q546.
- **Design spec:** §4's avatar-menu line becomes "The avatar menu: Your account (the profile page, `/account`), Settings, Sign out". §5's table gets a "Settings" row (`/settings`; Theme and Account type; "Not prototyped. Follows the Account type page: H1, sections with H2s, one radio group").
- **New:** `apps/web/src/components/app/AccountMenu.tsx` and its test, `apps/web/src/pages/SettingsPage.tsx` and its test, `apps/web/e2e/account-menu.ts`, `apps/web/e2e/account-menu.spec.ts`. **Changed:** `App.tsx`, `AppShell.tsx` and its test, `AccountPages.tsx` (export only), `lib/theme.ts` and its test, `AccountTypePage.tsx` and its test, `LegalPage.test.tsx`, and the five E2E specs above. Before finishing, grep `apps/web/src` and `apps/web/e2e` for `'Sign out'`, `Account type:` and `Your account:` and route every top-bar use through the menu, including any spec that merged after this proposal.
- **Copy:** "Account menu: <name>", "Your account", "Settings", "Sign out", "Theme", "Choose how Human Help Desk looks on this device. Your choice stays in this browser and isn't sent to us.", "Match my device", "Light", "Dark", "Theme set to …", "Account type", "Your account type is <label>.", "Change your account type", and AC-003-35's intro. Account pages are plain language with no jokes (style guide §3).
- **`docs/features.md`:** CHG-057 moves to Shipped with the paths checked against the code. **`docs/architecture.md`:** the account area is `AccountMenu`, and `/settings` beside `/account`. **`docs/build-journal.md`:** the milestone.
- **Expected conflicts:** none in code with the CHG-056 build or PR #175. Shared docs: `docs/features.md` and the decision log (each adds its own rows), and SPEC-003's end (CHG-056 adds a "Modified by CHG-056" section there; keep both, in merge order). One ordering note: if CHG-056's new `e2e/ticket-assignment.spec.ts` signs out or reads the role from the top bar and merges first, this build's grep above catches it; if this build merges first, the CHG-056 build should use `openAccountMenu` for the same.

## What this leaves out (Q548)
A public profile page for real accounts (Q525 left out real accounts' profiles), profile pictures, uploads or Gravatar; editing the display name or email (Keycloak holds them); notification preferences or muting (Q515); settings kept on the account or across devices; language, time zone, density or reduced-motion settings; moving "Download your data" or "Delete your account" off `/account`, or renaming `/account`; "Settings" in the search palette's Pages group or the nav; an ARIA `menu` or the Radix `DropdownMenu` dependency; a keyboard shortcut for the menu; letting the wordmark back into the 390 px top bar now that the account area is smaller (CHG-049); the role shown on the avatar itself. Each is its own change.

## Needs Jon
Nothing to build, test or merge: this proposal and its build PR touch no gated path, so they merge themselves once their checks pass. No keys, cloud or Keycloak change. The build waits on no other PR.

Q544 to Q548 are logged 🟡 for you to override, in particular Q544 (the account menu and Settings over the second assignment slice, which waits on CHG-056 and PR #175) and Q545 (the menu item reads "Your account", not design-spec §4's "Profile", because that's the existing page's name).
