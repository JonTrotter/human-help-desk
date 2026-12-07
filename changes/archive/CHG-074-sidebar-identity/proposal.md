# CHG-074: Who's signed in, at the foot of the desktop sidebar

- Spec: SPEC-003 (Identity and sign-in), `touches: [api, web, compose, db]` (unchanged; this change touches `web` only), `trust-boundary: true` (SPEC-003's since CHG-006; this change sits on it only because it renders the session's own display name and role in one more place, Q651: it adds no request, route, field or stored value). Adds AC-003-70 to AC-003-72, after CHG-072's AC-003-69. Modifies no criterion; SPEC-003's Scope "In" names the sidebar's identity.
- Status: implemented. Touches no gated path (no `infra/`, no `.github/`, no IAM or secrets config, no Keycloak realm, no `compose.yaml` change), so the proposal and the build PR merge themselves once their checks pass. No new route, no API change, no migration, no new dependency, no new stored value and no Privacy Policy change.
- Depends on: CHG-006 (sign-in and `GET /api/me`, AC-003-7), CHG-016 (the sidebar nav, AC-002-9), CHG-032 (the account type and its change event, AC-003-36), CHG-033 (`/account`) and CHG-057 (the avatar's initials and the account menu, AC-003-65, AC-003-66), all merged. **Independent of the CHG-063 build** (issue #245, PR #247): that build edits the pages' waiting states, a new `LoadingLine.tsx`, SPEC-002 and design-spec §7, and leaves `AppShell.tsx` alone. **Independent of the CHG-073 build** (issue #252): that build edits `ChatPanel.tsx`, `lib/kb-feedback.ts`, `lib/chat-api.ts`, `lib/legal-content.ts`, their tests, SPEC-010, SPEC-001 and SPEC-011; this build edits none of them. So it shares no code or spec file with either and builds from `main` as is. The factory's build queue is one deep and CHG-063 (building) and CHG-073 (pending) hold it, so its build issue is opened once the CHG-073 build has started; nothing else waits. **Independent of CHG-030** (PR #72), **CHG-031** (waits on #72), **CHG-034** (PR #78), issue #218, issue #244 and the infra issues: it needs no cloud, no Keycloak change and no LLM call.
- Decisions: Q108 (WCAG 2.2 AA with axe), Q143 (the left-sidebar layout), Q451 (axe in a change's own E2E file), Q545 (the avatar, its initials, and no email in the top bar), Q548 (the role on the avatar left out), and Q649 to Q653 (this change).

## Why
Design-spec §4 draws the desktop sidebar as "the logo and product name, then 7 nav items … The signed-in bot's identity sits at the bottom." Every other part of §4 is built: the nav (CHG-016), search (CHG-049, CHG-072), "Ask an Agent" (CHG-020), Notifications (CHG-051), the theme toggle (CHG-055) and the avatar menu (CHG-057). The identity at the sidebar's foot never was, and no decision weighed it.

- **Since CHG-057, nothing on screen says who's signed in.** The top bar used to show the name and the role. CHG-057 folded both into the avatar's menu to fit 390 px (Q545), so at every width the only sign is two initials, and the role, which decides what the pages offer (Moderation, Agent access, the Agent's state actions, internal notes), takes a click to see. Q548 left "the role on the avatar" out. At 1280 px and wider there's room for both in the sidebar, which is where §4 puts them.
- **It matters most to the people who switch accounts.** The site is a portfolio piece, and a reviewer tries it as User, Agent, Moderator and Admin, the test accounts seeded in the local realm (AC-003-1). Pages differ by role, and "Test Moderator" and "Test Admin" both show "T" plus a letter.
- **It's small and reuses what exists.** One link at the sidebar's foot, drawn with CHG-057's `initials` and `roleLabel`, fed by the account the sidebar already reads. Web-only, no request, nothing stored, nothing new shown: the name and role are what the account menu shows today.

It's chosen over the other candidates (Q649): status-check pruning and issue #225 (no measured need, rejected in Q622 and Q628); "Load more" on Bot Profile's activity (Q525; no persona has more than 10 public items); a dropdown panel on the bell (Q515; `NotificationsPage.tsx`, CHG-063's build); route-level code splitting (CHG-063's loading line); the Admin area (Q485, a product call and a staff route); palette highlighting (rejected in Q628); a keyboard-shortcuts list or another one-key shortcut (Q638: "?" is a character-key shortcut that needs its own WCAG 2.1.4 off switch, and the site has two shortcuts to list); a favicon badge for the unread count (Q632; the CSP's `img-src 'self'`, CHG-066, rules out a drawn `data:` icon, so it needs a CSP decision first); issue #244 (a behavior-preserving refactor for a fix branch, like issues #239, #241 and #242, with no criteria to add); "sign out everywhere" (little gain with 8-hour sessions); request IDs and logs (PR #78). Excluded as before: the app-side `acr`/`amr` check, anything needing PR #72, the infra issues, the "Generated" badge, assigning tickets to others, streamed Agent replies. It finishes an approved design rather than starting one, it's visible on every page at desktop width, and it shares no file with either build in flight.

## What changes and what doesn't
- **Changed:** `apps/web/src/components/app/AppShell.tsx` (a `Sidebar` component holding the `aside`: it reads the account once and passes it to `NavList` and the identity; `NavList` takes the account as a prop, and the drawer passes the one it reads; the `aside` scrolls when it's taller than the window) and `AppShell.test.tsx`; a new `apps/web/src/components/app/SidebarIdentity.tsx` and `SidebarIdentity.test.tsx`; a new `apps/web/e2e/sidebar-identity.spec.ts`; SPEC-003.
- **Existing tests that change:** none. Every `AppShell.test.tsx` test that reads the sidebar queries the `Main` navigation landmark (AC-002-9, AC-008-13, AC-009-14, AC-009-51, AC-003-60), and the identity sits after the `nav`, not in it; the account-area tests query the `banner`. The builder checks every test that renders the shell (`AppShell.test.tsx`, `SearchPalette.test.tsx`) and every E2E that reads a display name or a role label without a landmark scope (`e2e/sign-in.spec.ts`, `e2e/account-menu.spec.ts`, `e2e/account.spec.ts`, `e2e/title-unread-count.spec.ts` scope theirs to the banner, the menu panel or `main` today). If one now finds two matches, its query is scoped to where it meant to look, and the PR lists it.
- **Unchanged:** the nav's items, order, icons and current-page rule (AC-002-9, AC-009-14, AC-003-60); the Brand; the top bar, the avatar and its menu (AC-003-65, AC-003-66); the drawer (its nav and its theme toggle at the foot, AC-002-31); `/account`, `/account-type` and `/settings`; `GET /api/me` and every route; the Privacy Policy; the number and order of the shell's requests.

## Delta (ADDED: SPEC-003 Identity and sign-in)

**The identity (Q650)**
- **AC-003-70**: While signed in, from 1280 px, the desktop sidebar shall end with the account's identity, after the `Main` nav and outside it, at the sidebar's foot (pushed down by `mt-auto`, with a `sidebar-border` top border and the sidebar's own padding):
  - it's one link to `/account`, as wide as the nav items and at least 44 px tall, with the nav items' `rounded-md`, `hover:bg-muted` and focus ring; while `/account` is shown it has `aria-current="page"` and the current nav item's `sidebar-accent` colors
  - inside it, in a row: a 32 by 32 px round avatar showing `initials(name)` (AC-003-65's rule, `secondary` colors, Lucide `User` when the name has no letter), `aria-hidden`; then, stacked, the display name (`text-label`; a long name wraps, it isn't cut) and the highest role's label (`roleLabel`, style guide §6: "User", "Agent", "Moderator" or "Admin"; `text-caption`, `muted-foreground`)
  - its accessible name is "Your account: <display name>, <role label>": visually hidden "Your account: " before the name and ", " between name and label, so a screen reader hears where it goes and the visible words are in the name in order (WCAG 2.2 SC 2.5.3)
  - the name and the label are React text, never HTML; the email is never shown
  - while signed out, and while `GET /api/me` is pending, nothing is there: no placeholder and no second "Sign in" (the top bar has it, AC-003-9)
  - below 1280 px there's no sidebar, so there's no identity: the drawer is unchanged and the avatar is the account's place (AC-003-65)
  - when the sidebar's content is taller than the window, the sidebar scrolls (`overflow-y-auto`), so the identity never covers a nav item

  Tokens only, no animation; axe reports no violations in either theme.

**What it reads and when it changes (Q651)**
- **AC-003-71**: The identity shall:
  - read the account the sidebar already reads: the sidebar calls `useMe()` once and gives the account to its nav and its identity, so a page sends no more `GET /api/me` requests than before, in the same order
  - follow a change at once: after an account type change on `/account-type` (AC-003-36's submit, which sends the account-changed event) the label reads the new type without a reload; after "Sign out" the page leaves for Keycloak and Home (AC-003-8) and the identity isn't there
  - change nothing else: the nav (AC-002-9), the top bar's avatar and menu (AC-003-65, AC-003-66) and the drawer are as before

**The suite (Q652)**
- **AC-003-72** (E2E): The Playwright suite (`e2e/sidebar-identity.spec.ts`) shall:
  - at desktop, signed out on `/`, see no link named `/^Your account:/` in the page
  - at desktop, sign in as the seeded `moderator` through Keycloak's form, and see in the sidebar (`complementary` landmark), after the `Main` nav, the link "Your account: Test Moderator, Moderator" showing "TM", "Test Moderator" and "Moderator"; follow it, land on `/account` (H1 "Your account"), and see `aria-current="page"` on it; run axe (the AC-002-2 tags) on `/account` in both themes
  - at desktop, with a fresh account created for the test (`createFreshAccount`, choosing User at first sign-in, as `chat-kb-matches.spec.ts` does), see "Your account: <name>, User"; change the type to Agent on `/account-type` (from the account menu, as AC-003-38 does) and see the link become "Your account: <name>, Agent" without a reload
  - at mobile, signed in as the seeded `moderator`, see no link named `/^Your account:/` in the page, with the drawer closed and open

  The desktop steps are skipped in the mobile project and the mobile step in the desktop one. Axe runs in this file, not `e2e/a11y.spec.ts` (Q451). Nothing is sent in the chat, and the seeded accounts' types aren't changed.

## Design

```mermaid
flowchart TB
  M["useMe() (one call, in Sidebar)"] --> N["NavList (me)<br/>items by role, AC-002-9"]
  M --> I["SidebarIdentity (me)<br/>link to /account"]
  D["NavDrawer: its own useMe()"] --> N2["NavList (me)"]
  E["hhd:me-changed<br/>(account type saved)"] --> M
  subgraph aside["aside, from 1280 px (overflow-y-auto)"]
    B["Brand"] --- N --- I
  end
```

- **A link to the account, not a second menu (Q650).** The top bar's avatar already opens the account menu (Settings, Sign out). The sidebar's identity says who's signed in and takes you to `/account`, the profile page in all but name (Q544), in one tab stop. A second disclosure with the same items would mean two menus for one account. The role isn't its own link to `/account-type`, as it is in the menu: one target is easier to hit and to read, and the account type is one link away on `/account` and Settings.
- **Desktop only (Q650).** §4 puts it in the desktop sidebar. Below 1280 px the top bar holds the avatar and the drawer's foot holds the theme toggle (AC-002-31); adding the identity to the drawer would put the account in two places in one 390 px view.
- **The menu's words, the menu's rule (Q650).** The initials are CHG-057's `initials`, the label is `roleLabel`, so the sidebar and the menu can't disagree. "Your account: " is visually hidden, as the old top-bar link "Your account: <name>" was before CHG-057 (AC-003-10), so the visible text stays the name and the role.
- **No new request (Q651).** Every component that reads the account calls `useMe()`, and each call is a `GET /api/me`. The sidebar reads it once and passes it down, so the identity adds no request; `NavList` takes the account as a prop, and the drawer, which mounts only when opened, passes its own as today.
- **A sidebar that scrolls (Q650).** Today the `aside` is fixed and its content is short. With an item pinned to its foot, a short window (a laptop at 1280 by 600, or browser zoom that keeps the width at 1280 px) could push the identity over the last nav items. `overflow-y-auto` keeps everything reachable.

## Security
`trust-boundary: true` (SPEC-003's). No route, request, field, stored value or outside call is added: the identity renders the session's own name and role, which `GET /api/me` already returns and the account menu already shows. The table covers what it shows and to whom:

| STRIDE | Threat | Mitigation | Test |
|---|---|---|---|
| Information disclosure | The sidebar shows account details to a shoulder-surfer or screen share, or another account's | Only the display name and the role label, as the top bar showed before CHG-057 and the menu shows now; never the email (Q545); only the session's own account, from `useMe()`, and nothing signed out or while pending (AC-003-70) | `SidebarIdentity.test.tsx`: `AC-003-70 shows the name and role, never the email`; `AppShell.test.tsx`: `AC-003-70 nothing signed out or while pending`; `e2e/sidebar-identity.spec.ts`: `AC-003-72 signed out there's no identity` |
| Spoofing | A display name crafted to look like a role, another account or markup ("Admin", `<b>`) misleads | The name is React text, never HTML; the role comes from `roles` through `roleLabel`, never from the name, and sits on its own line in its own style (AC-003-70) | `SidebarIdentity.test.tsx`: `AC-003-70 renders a name with markup as text`, `AC-003-70 the role comes from roles, not the name` |
| Elevation of privilege | The label shows a role the account doesn't have, so the reader expects pages they can't use | The label is `roleLabel(me.roles)`, the effective roles `GET /api/me` returns (AC-003-30), and follows a change at once (AC-003-71); every page still checks roles on the server | `SidebarIdentity.test.tsx`: `AC-003-70 shows the highest role's label`; `AppShell.test.tsx`: `AC-003-71 the label follows an account type change`; `e2e/sidebar-identity.spec.ts`: `AC-003-72 the label follows an account type change` |
| Denial of service | The identity adds a request per page or covers the nav on a short window | One `useMe()` for the sidebar, so the request count is unchanged; the sidebar scrolls (AC-003-70, AC-003-71) | `AppShell.test.tsx`: `AC-003-71 the sidebar sends no more GET /api/me than before` |
| Tampering, Repudiation | None: nothing is written, sent or stored | No change | None needed |

## Test plan
- **Web, unit** (`components/app/SidebarIdentity.test.tsx`, new): the link's href, accessible name ("Your account: Test Moderator, Moderator"), visible name and label, and "TM"; the `User` icon for a name with no letters; each role's label ("User", "Agent" for `employee`, "Moderator", "Admin"), and the highest when there are several; a long name wraps (no `truncate`); a name with markup is text; no email anywhere in it; `aria-current="page"` and the accent classes on `/account` only; at least 44 px tall (`min-h-11`); axe in both themes.
- **Web, unit** (`components/app/AppShell.test.tsx`, new tests): signed in, the identity is in the `aside`, after the `Main` nav and outside it; signed out and while `GET /api/me` is pending, it isn't there; the number and order of `GET /api/me` calls with the shell rendered are the same as before this change (the test counts them for a signed-in render and a signed-out render); after the account-changed event with new roles, the label changes; the drawer has no identity; the existing nav, account-area and drawer tests pass unchanged.
- **E2E** (`e2e/sidebar-identity.spec.ts`): AC-003-72. `e2e/account-menu.spec.ts`, `e2e/account-type.spec.ts`, `e2e/nav-drawer.spec.ts`, `e2e/page-changes.spec.ts` and `e2e/sign-in.spec.ts` pass unchanged.

| AC | Tests |
|---|---|
| AC-003-70 | `SidebarIdentity.test.tsx`: `AC-003-70 links to your account with the name and role`, `AC-003-70 shows the name and role, never the email`, `AC-003-70 shows the highest role's label`, `AC-003-70 the role comes from roles, not the name`, `AC-003-70 renders a name with markup as text`, `AC-003-70 falls back to the icon with no letters`, `AC-003-70 is current on /account only`, `AC-003-70 has no axe violations in either theme`; `AppShell.test.tsx`: `AC-003-70 sits at the sidebar's foot after the nav`, `AC-003-70 nothing signed out or while pending`, `AC-003-70 not in the drawer`; `e2e/sidebar-identity.spec.ts`: `AC-003-72 the identity links to your account` |
| AC-003-71 | `AppShell.test.tsx`: `AC-003-71 the sidebar sends no more GET /api/me than before`, `AC-003-71 the label follows an account type change`; `e2e/sidebar-identity.spec.ts`: `AC-003-72 the label follows an account type change` |
| AC-003-72 | `e2e/sidebar-identity.spec.ts`: `AC-003-72 signed out there's no identity`, `AC-003-72 the identity links to your account`, `AC-003-72 the label follows an account type change` (desktop), `AC-003-72 no identity at mobile width` (mobile), with axe in both themes |

## Delta notes
- **SPEC-003:** a new section "The sidebar's identity (CHG-074)" after CHG-072's AC-003-69, with AC-003-70 to AC-003-72, the design notes, the security rows (added to the spec's table) and the test map rows; Scope "In" gains "the desktop sidebar's identity (CHG-074)" after "the account menu and the Settings page (CHG-057)"; a CHG-074 line in its History; `decisions` adds Q649 to Q653.
- **New:** `apps/web/src/components/app/SidebarIdentity.tsx`, `SidebarIdentity.test.tsx`, `apps/web/e2e/sidebar-identity.spec.ts`. **Changed:** `apps/web/src/components/app/AppShell.tsx`, `AppShell.test.tsx`.
- **Copy:** none new on screen: the name and the role label are the account's. The visually hidden "Your account: " is AC-003-10's old wording.
- **`docs/features.md`:** CHG-074 moves to Shipped with the paths checked against the code; CHG-057's section notes the sidebar's identity (CHG-074). **`docs/architecture.md`:** the `AppShell.tsx` row's "sidebar nav" becomes "sidebar nav and identity (`SidebarIdentity.tsx`, CHG-074)". **`design/design-spec.md`:** none: §4 already says it. **`docs/build-journal.md`:** the milestone.
- **Expected conflicts:** none in code. Shared docs only: `docs/features.md` (every change adds a row and a section; keep every change's status), the decision log (this adds Q649 to Q653; if they collide, renumber this change's), `docs/architecture.md` and `docs/build-journal.md`. SPEC-003 isn't edited by the CHG-063 or CHG-073 build.

## What this leaves out (Q653)
The identity in the drawer or the top bar below 1280 px; the role on the avatar (Q548); a menu, Sign out or Settings in the sidebar; the role as its own link to `/account-type`; the email, a picture, a status ("Available", "At lunch") or any other field; a collapsible or resizable sidebar; showing anything signed out; changing the account menu, `/account` or the nav. Each is its own change.

## Needs Jon
Nothing to build, test or merge for this proposal: it touches no gated path, so it merges itself once its checks pass. No keys, cloud or Keycloak change.

The build waits for no other build's files, only for its turn in the one-deep factory queue: once the CHG-073 build has started, the CHG-074 build issue is opened and labelled `factory:build`, and the build merges itself.

Q649 to Q653 are logged 🟡 for you to override, in particular Q649 (this change next: §4's last unbuilt item), Q650 (one link to `/account` with the name and role, desktop only, no menu) and Q651 (no new request; no Privacy Policy change, because nothing new is shown or stored).
