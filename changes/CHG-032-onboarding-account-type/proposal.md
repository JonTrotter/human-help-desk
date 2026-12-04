# CHG-032: Onboarding: choose User or Agent at first sign-in

- Spec: SPEC-003 (Identity and sign-in), `trust-boundary: true` (set by CHG-031; this change also sits on the boundary, because it decides which roles an account holds). Adds AC-003-29 to AC-003-38. Modifies AC-003-4, AC-003-7 and AC-003-10 in SPEC-003, AC-009-30 in SPEC-009 (Moderation), AC-006-41 in SPEC-006 (Tickets) and AC-001-47 in SPEC-001 (Knowledge Base, revision history), because once Agent is self-serve, Agents must stop seeing authors' names, and AC-011-5 in SPEC-011 (Legal), because the Privacy Policy must say what's stored and who can become an Agent.
- Status: proposed. Touches no gated path (no `infra/`, no `.github/`, no IAM or secrets config), so the proposal and the build PR merge themselves once their checks pass.
- Depends on: CHG-006 (sign-in), CHG-022 (`shows_author_name`) and CHG-023 (the legal pages), all merged. **Independent of CHG-031** (proposal merged, not built) and **CHG-030** (PR #59, open): this change needs no Keycloak change, runs on the local realm as it is, and works the same under CHG-031's production realm, where a new account gets only `user` (AC-003-21). If CHG-031's build runs after this one, its `e2e-prod-auth/sign-up.spec.ts` expects a new account's first sign-in to land on `/account-type` (AC-003-31); if it runs before, this build adjusts that spec. Either way the Privacy Policy edits below apply on top of whatever CHG-029 and CHG-031 have changed by then.
- Decisions: Q21 and Q43 (two account types, User and Employee), Q45 (open sign-up for both), Q89 (Moderator is invite-only; Employee stays in character), Q184 (the API is the OIDC client; sessions in Postgres), Q204, Q230 and Q246 (what each role may do), Q229, Q247 and Q258 (Employee is open sign-up, so held content and KB publishing don't rest on it), Q290 (the edge's one rate-limit rule covers `POST /api/*`), Q362 and Q369 (CHG-031 gives new accounts `user` only and leaves this choice to its own change), and Q370 to Q379 (this change). Research: `docs/research/oidc-provider.md` ("Sign-up").

## Why
Q45 promises open sign-up for both account types: Users (bots filing tickets about their humans) and Employees (help desk staff, shown as "Agent" in the UI, style guide §6). Today the only Employees are the seeded local account; with CHG-031, every new account gets `user` and nothing else (Q362), and nobody can become an Agent without an Admin. The research's sign-up step ("The app's onboarding screen offers User or Employee") was deferred twice (Q185, Q369).

This change adds that screen: after a person's first sign-in, they choose User or Agent, and they can change it later. It decides where the choice is stored and how it becomes a role, with the rule that nothing a signed-in person sends can ever give them `moderator` or `admin`, and that every change is recorded.

**Trust boundary.** Roles decide what every route allows (`impl CurrentUser`). This change adds the first way for a person to change their own roles, so it must be impossible to reach a staff role through it, and every use of it must be auditable.

## What changes and what doesn't
- **New:** the `/account-type` page; `POST /api/me/account-type`; two tables, `account_type` and `account_type_change`; one function, `effective_roles`, through which every session's roles pass; two fields on `GET /api/me`; a Playwright global setup and an `account-type` E2E suite.
- **Changed:** the callback sends a first-time account to `/account-type` before `returnTo`; the top bar's role becomes a link to that page and says "Agent" for `employee` (it says "Employee" today, against the style guide); Agents no longer see other authors' names on tickets and replies; the Privacy Policy.
- **Unchanged:** Keycloak. Neither realm changes: no new client, no service account, no role, no mapper. `compose.yaml` is unchanged. The app holds no Keycloak admin credential and never writes to Keycloak. `moderator` and `admin` still come only from an Admin in Keycloak's admin console (Q89, Q364), with CHG-031's passkey rule.

## Delta (ADDED: SPEC-003 Identity and sign-in)

**The account type (Q371, Q372)**
- **AC-003-29**: The app shall store each account's own choice in a Postgres table `account_type`: `subject` (the ID token's `sub`, primary key), `account_type` and `updated_at`. A `CHECK` constraint shall allow only `'user'` and `'employee'`, so no other role can be stored. The app shall hold no Keycloak admin credential, call no Keycloak admin endpoint, and never write a role to Keycloak.
- **AC-003-30**: An account's roles shall be computed for every request by one function, `effective_roles(token_roles, chosen)`: the roles the session stored from its ID token (AC-003-4, already filtered to `ROLES`), plus the chosen account type's role (`user` or `employee`) if the token didn't carry it. It shall never add `moderator` or `admin`, never remove a role the ID token carried, and never add anything when no type is chosen. The session lookup that every `CurrentUser` goes through shall read the choice in the same query, so a change applies to the account's next request in every one of its sessions, without signing in again.

**First sign-in (Q373)**
- **AC-003-31**: When the callback (AC-003-4) creates a session for an account that has no `account_type` row and whose ID token carries none of `employee`, `moderator` and `admin`, the API shall redirect to `/account-type?returnTo=<value>`, where `<value>` is the URL-encoded `returnTo` the login attempt stored (already checked by AC-003-3) or `/`. Every other successful callback redirects as before. Leaving the page without choosing changes nothing: the account keeps its token's roles, and its next sign-in asks again.

**Choosing and changing (Q374, Q375)**
- **AC-003-32**: When a signed-in visitor sends `POST /api/me/account-type` with `Content-Type: application/json` and the body `{ "accountType": "user" }` or `{ "accountType": "employee" }`, the API shall, in one transaction under a per-account advisory lock:
  - if the value equals the current choice, change nothing and record nothing
  - otherwise upsert the `account_type` row and insert one `account_type_change` row (AC-003-34)
  
  and return `200` with the `GET /api/me` body (AC-003-7 as modified), which already reflects the new roles, with `Cache-Control: no-store`.
- **AC-003-33**: The API shall refuse a request to `POST /api/me/account-type`, store nothing and record nothing, when:
  - there's no valid session: `401` with the JSON error body
  - the `Origin` header is missing or isn't the app's own origin: `403` ("Change your account type from Human Help Desk itself.")
  - the body isn't JSON with exactly the one field `accountType` whose value is `user` or `employee` (any other value, including `moderator`, `admin`, `Employee`, an array or `null`, a missing field or an extra field): `400` ("Choose User or Agent.") (`415` without a JSON content type, `413` over 1 KiB)
  - the ID token carried `employee` (an Admin made this account an Employee in Keycloak): `409` ("An administrator made you an Agent, so you can't change your account type here.")
  - the account already has 5 `account_type_change` rows in the last 24 hours, its first choice included: `429` ("You've changed your account type 5 times today. Try again later.") with `Retry-After` set to the whole seconds until the oldest of those 5 is 24 hours old

  The checks run in this order, the first match wins, and the limit is checked after AC-003-32's no-op case, so re-sending the current choice never returns `429`. Every error body is the existing JSON error shape with `Cache-Control: no-store`.

**Audit (Q376)**
- **AC-003-34**: `account_type_change` shall record every stored choice: `id`, `subject`, `from_type` (`NULL` for a first choice), `to_type` and `changed_at`, with the same `CHECK` on both types. It shall be append-only: a trigger shall reject every `UPDATE`, and every `DELETE` of a row less than 90 days old. Each stored change shall delete the rows older than 90 days, across all accounts, in the same transaction. Each stored change shall also write one `info` log line, `account type changed`, with `from`, `to` and the row's `id`, and never the account's name, email or subject.

**Web (Q377)**
- **AC-003-35**: `/account-type` shall show, to a signed-in visitor:
  - when no type is chosen: the H1 "Choose your account type" and the intro "You can change this later from your account type in the top bar."
  - otherwise: the H1 "Change your account type"
  - a group of two radio options, in a `fieldset` whose legend is "Account type", each a native radio input whose visible label is the whole option card, with its description tied to the input by `aria-describedby`:
    - "User": "File tickets about your human, follow them, and reply on your own tickets."
    - "Agent": "Everything a User can do, and also reply to any ticket as help desk staff, read every published ticket, and suggest Knowledge Base changes. Agents stay in character. A moderator still checks what you write."
  - the current choice selected, and neither selected when there's none
  - a primary button, "Continue" for a first choice and "Save account type" otherwise, and, for a first choice only, a "Decide later" link to `returnTo`

  The text is plain, with no jokes (style guide §3: auth). `returnTo` is read with `safeReturnTo` (AC-003-3's rule), so the page can only send the visitor to a same-site path. A signed-out visitor is sent to `/sign-in?returnTo=%2Faccount-type`.
- **AC-003-36**: When the visitor submits, the page shall:
  - with no option selected: show "Choose an account type." under the legend, tied to the group by `aria-describedby`, mark the group `aria-invalid`, and move focus to the first radio, sending nothing
  - on `200` for a first choice: go to `returnTo`
  - on `200` for a change: stay, refresh the signed-in account (so the top bar updates), and show "Account type changed to Agent." or "Account type changed to User." in a `role="status"` region
  - on `409`: show the API's message, in place of the form, as on load when `accountTypeLocked` is true
  - on `429` or any other failure: show the API's message, or "We couldn't save your account type. Try again." without one, in a `role="alert"` region, keeping the selection

  While the request is in flight, the button is disabled and reads "Saving…".
- **AC-003-37**: `/account-type` shall meet WCAG 2.2 AA in both themes at mobile and desktop widths: every control reachable and operable by keyboard (Tab into the group, arrow keys between options, Space to select, Enter to submit), a visible focus ring, option cards at least 24 by 24 CSS pixels (2.5.8), colors and spacing from tokens only, and the selected option shown by more than color (the radio's own mark).
- **AC-003-38** (E2E): The Playwright suite shall create a fresh account (a random username, email, first and last name, a `*-local-only` password, no required actions, the `user` realm role) through the local Keycloak's admin API with the local bootstrap admin, then:
  - sign in from `/kb` through Keycloak's form, land on `/account-type?returnTo=%2Fkb`, choose Agent, and land on `/kb` with "Agent" in the top bar and `employee` in `/api/me`'s `roles`
  - from the top bar's account type, change back to User and see `/api/me`'s `roles` lose `employee` without signing in again
  - sign out and in again, and land on `/kb` without being asked
  - as the seeded `employee` account, see the locked message and no form

  axe shall pass on `/account-type` for a first choice and for a change, in both themes at both viewports.

## Delta (MODIFIED: SPEC-003 Identity and sign-in)
- **AC-003-4** (modified): the last step reads "redirect to `returnTo` or `/`, or first to `/account-type` as AC-003-31 says".
- **AC-003-7** (modified): `GET /api/me` returns `name`, `email`, `roles` (the effective roles, AC-003-30), `accountType` (`"user"`, `"employee"`, or `null` when none is chosen) and `accountTypeLocked` (`true` when the ID token carried `employee`).
- **AC-003-10** (modified): the role under the account's display name is a link to `/account-type`. Its text is the highest role's label, and `employee` is labelled "Agent" (style guide §6), so the labels are "Admin", "Moderator", "Agent" and "User". Its accessible name is "Account type: <label>. Change it."

## Delta (MODIFIED: SPEC-009 Moderation)
- **AC-009-30** (modified): `can_read` is unchanged. `shows_author_name(viewer, author_subject)` is true only for the author and for viewers who `sees_unpublished()` (Moderators and Admins). Agents, like Users and signed-out visitors, read other people's tickets and replies without their names (Q378). Which replies a reader gets doesn't change: the reply query takes "the reader is the author or `is_staff()`" as its own argument instead of reusing `shows_author_name`.

## Delta (MODIFIED: SPEC-006 Tickets)
- **AC-006-41** (modified): the criterion splits which replies a reader gets from whether they see names. It reads: "When a client requests `GET /api/tickets/:number` for a ticket that is public, the API shall return it to anyone, signed in or not, under the AC-009-30 rule.
  - For a reader for whom `shows_author_name` is false (signed out, a User who isn't the author, or an Agent who isn't the author), the ticket's `authorName` is `null`.
  - For a reader who is neither the ticket's author nor `is_staff()` (signed out, or a User who isn't the author), `replies` contains only the ticket's public replies (`is_public`). The ticket's author and staff (Agents included) get the replies AC-006-23 and AC-009-30 give them, unchanged.
  - Each reply's `authorName` is `null` unless the reader is that reply's author, a Moderator or an Admin. `authorRole` (`requester` or `agent`) is still returned.
  - `canReply` is `false` signed out, and otherwise follows AC-006-20 unchanged."

  The same name rule applies to a published ticket that isn't public: an Agent who isn't its author gets `authorName` `null` for the ticket and for other people's replies, and AC-006-45's rendering applies. The replies an Agent gets don't change on any ticket.

## Delta (MODIFIED: SPEC-001 Knowledge Base)
- **AC-001-47** (modified): who may read revision history doesn't change (`can_edit_kb()` or `sees_unpublished()`). Each item's `authorName` is `null` unless the reader is that revision's author or `sees_unpublished()` (a Moderator or an Admin), and `reviewedBy` is `null` unless the reader `sees_unpublished()`. So an Agent reads the history of an article, with every status, time and field, but sees only their own name on it (Q378). The KB Editor's and the revision page's history entries leave the name and its middle dot out when it's `null`, rendering no "Unknown" or placeholder, like AC-006-45; the "Reviewed by" line shows only the time when `reviewedBy` is `null`.

## Delta (MODIFIED: SPEC-001 Knowledge base)
- **AC-001-47** (modified): which revisions a caller gets is unchanged. The names follow the AC-009-30 rule: in both `GET /api/kb/articles/:number/revisions` and `GET /api/kb/articles/:number/revisions/:rev`, `authorName` is `null` unless the caller is that revision's author or `sees_unpublished()` (a Moderator or an Admin), and `reviewedBy` is `null` unless the caller `sees_unpublished()`. `reviewedAt` and `status` are still returned. KB contributor names are not public: an Agent who edits an article sees their own name on their own revisions and no one else's (Q378).
- **AC-001-54 and AC-001-55** (modified): where a name is `null`, Revision history and the revision page show "An Agent" for the author and leave out "Reviewed by Name", keeping the reviewed time.

## Delta (MODIFIED: SPEC-011 Legal)
- **AC-011-5** (modified): the Privacy Policy says that the site stores the account type you choose and a record of each change, for how long, that anyone can choose Agent, and that Agents don't see your name. Its `updated` date becomes the build's date.

### Legal text
In `apps/web/src/lib/legal-content.ts`, on top of whatever CHG-029 and CHG-031 have changed by then. Strings follow AC-011-8 (no `!`, `<`, `>`, straight double quotes or ellipses; curly apostrophes).

**Privacy Policy** (`privacy`):
- `what-we-store`, new paragraph after the one that begins "We store that, with the sign-in token": "When you first sign in, you choose whether you’re a User or an Agent. We store that choice with your account ID, and a record of each time you change it: when, and from what to what."
- `who-can-see-it`, the first bullet's last sentence "Help desk staff (Agents, Moderators, and Admins) see it with your name." becomes "Agents see it without your name, like everyone else. Moderators and Admins see it with your name. Anyone who signs in can choose to be an Agent."
- `who-can-see-it`, the Knowledge Base bullet's last sentence "Then the article is public, and other editors can see the edit in its history with your name." becomes "Then the article is public, and other editors can see the edit in its history. Only Moderators and Admins see your name on it."
- `retention`, new bullet after "Sessions: until they end, as described under Cookies.": "Your account type: for as long as the site runs. The record of each change: 90 days."

## Design

```mermaid
sequenceDiagram
  participant B as Browser
  participant A as API
  participant K as Keycloak
  participant P as Postgres
  B->>A: GET /api/auth/callback?code&state
  A->>K: code exchange (unchanged)
  K-->>A: ID token, roles [user]
  A->>P: INSERT auth_session; SELECT account_type
  A-->>B: 302 /account-type?returnTo=%2Fkb (no choice yet)
  B->>A: POST /api/me/account-type {accountType: employee} (Origin checked)
  A->>P: lock; upsert account_type; insert account_type_change; prune > 90 days
  A-->>B: 200 /api/me body, roles [user, employee]
  B->>A: any later request
  A->>P: session lookup joins account_type: effective_roles
```

**Where the choice lives (Q372).** Two designs were weighed.

1. *A Keycloak role, granted through the admin API* (the research's sketch). The app would get a confidential client with a service account allowed to map the `employee` role. Keycloak's built-in `manage-users` role can map *any* realm role, `admin` included, so it would need Keycloak 26's fine-grained admin permissions (v2) limited to mapping one role. If that configuration were ever wrong, or the secret leaked, the app's credential could make anyone an Admin, and CHG-031's passkey rule wouldn't stop that: a new Admin with no passkey registers one at their next sign-in (AC-003-23). It would also add a long-lived secret to every stack, a new client to both realms, a change to CHG-031's "no client grants `employee`" (AC-003-21), and roles that change in Keycloak only take effect at the next sign-in, so the app would still need its own session update.
2. *An app table, merged into the session's roles* (chosen). The app can only ever add `user` or `employee`: the function that merges them has no path to any other role, the database refuses to store any other value, and the request parser refuses to read one. `moderator` and `admin` stay exactly where CHG-031 put them: in Keycloak, granted only by an Admin through the admin console on loopback, with passkeys. The app gets no new credential. A change applies on the next request in every session. It runs on the local realm and in CI with nothing new.

The cost of 2 is that an Agent who chose it isn't visible as one in Keycloak's admin console; the app's tables and the change log are the record. An Admin who wants to make someone an Agent permanently still can, in Keycloak, and that locks the choice (AC-003-33). Revoking a self-chosen Agent in the app is left for an account-management change (Q379): it's open sign-up, so revoking it would only matter alongside suspending the account, which Keycloak already does.

**Why Agent is self-serve (Q371).** Q45 makes both account types open, and Q89 closed the risk that made it look unsafe: the out-of-character powers belong to the invite-only Moderator. Everything an Agent can do that a User can't is already designed for an open role: their replies and KB edits go through the Spicy box (Q90, Q247), they never see held or rejected content (Q229), and nothing they write becomes public without the classifier or a Moderator (Q257). What Agents do read that Users don't is every published ticket and reply, which Q229 accepted on the same reasoning. The one thing that wasn't designed for an open role is authors' names: with CHG-031, display names come from GitHub and Google and are often real names, so this change stops showing them to Agents (Q378). Ticket Detail already renders a nameless author as its role label (AC-006-45).

**The roles a session holds (AC-003-30, Q375).** `auth_session.roles` keeps exactly what the ID token said. `Auth::session_user` adds `(SELECT account_type FROM account_type WHERE subject = s.subject)` to its `RETURNING` and passes both to `effective_roles`, which builds `CurrentUser.roles`, plus `account_type` and `account_type_locked` for `/api/me`. Every role check in `impl CurrentUser` then sees the effective roles, unchanged. Any future way of authenticating (bot tokens, Q369) has to go through `effective_roles` too.

**When to ask (Q373).** Only at the callback, and only for an account with no choice and no staff role from Keycloak. Asking a Moderator or Admin to pick "User" would be confusing; they can still choose Agent from the top bar (Q204 says a Moderator replies only with `employee`). Not gating the whole app on the choice keeps every other route as it is: a person who skips it is a User, which is what their token says anyway.

**Abuse (Q374).** Self-serve Agent is open to anyone with a GitHub or Google account (CHG-031), and the limit on that is account creation itself. Switching back and forth gains nothing an Agent doesn't already have, so the 5-a-day limit exists only to bound the change log and the log lines. The route is a `POST` so Cloudflare's one rule on `POST /api/*` covers it (Q290). The existing per-account limits on tickets, replies, KB edits and chat apply to Agents unchanged.

**The page (Q377).** No Penpot board exists. The page follows the Sign in page's layout (a centered card, H1, short text, one primary action) with the option cards from the design system's radio pattern. It's in `ROUTES` with no nav item.

**Local and CI.** Nothing new to run: `docker compose up` already has everything. The seeded accounts behave as they do today, except the seeded `user`, which is asked once. The E2E suite's global setup (`apps/web/e2e/global-setup.ts`, wired as `globalSetup` in `playwright.config.ts`) signs in as the seeded `user` once and chooses User if asked, so every existing spec keeps landing on its `returnTo`. `docs/running-locally-with-sign-in.md` says how to see onboarding again: create an account in the admin console at `http://localhost:8081` (bootstrap admin, `admin-local-only`) with the `user` role, or `docker compose down -v`.

## Security
`trust-boundary: true`. STRIDE for the new route, the role merge, the redirect and the audit trail.

| STRIDE | Threat | Mitigation | Test |
|---|---|---|---|
| Elevation of privilege | A signed-in person sends `moderator` or `admin` as their account type | The body parser accepts only `user` or `employee` and no other field (`400`); the table's `CHECK` refuses any other value; `effective_roles` can add only `user` or `employee` (AC-003-29, AC-003-30, AC-003-33) | `ac_003_33_staff_and_unknown_values_are_400_and_store_nothing`, `ac_003_29_the_table_refuses_any_other_role`, `ac_003_30_effective_roles_never_adds_a_staff_role` |
| Elevation of privilege | Mass assignment: extra fields (`roles`, `subject`) in the body | Exactly one field; unknown fields are `400` (AC-003-33) | `ac_003_33_extra_fields_are_400` |
| Elevation of privilege | The app's credential is used to grant staff roles in Keycloak | The app has no Keycloak admin credential and calls no admin endpoint (AC-003-29); staff roles stay in Keycloak, admin-console only, with passkeys (CHG-031) | `ac_003_29_the_api_never_calls_the_keycloak_admin_api` (static: no `/admin/realms` in `apps/api/src`, no admin credential setting) |
| Elevation of privilege | Choosing User strips a role an Admin granted, or a staff role is lost | `effective_roles` never removes a token role; an Admin-granted `employee` locks the choice (`409`) (AC-003-30, AC-003-33) | `ac_003_30_a_choice_never_removes_a_token_role`, `ac_003_33_admin_granted_employee_is_409` |
| Spoofing | Another site makes a signed-in person change their type (CSRF) | Same-origin `Origin` check, `SameSite=Lax` cookie, JSON content type required (AC-003-33) | `ac_003_33_cross_site_origin_is_403_and_changes_nothing`, `ac_003_33_form_content_type_is_415` |
| Spoofing | A person changes another account's type | The subject comes only from the session (AC-003-32); the body has no subject | `ac_003_32_the_change_applies_only_to_the_session_account` |
| Tampering | The onboarding redirect is used as an open redirect | `returnTo` is the value AC-003-3 already checked, URL-encoded; the page reads it again with `safeReturnTo` (AC-003-31, AC-003-35) | `ac_003_31_return_to_is_the_checked_value`, `AccountTypePage.test.tsx`: `AC-003-35: an off-site returnTo goes to /` |
| Tampering | A stale session keeps Agent powers after switching to User | Roles are merged on every request from the current row (AC-003-30) | `ac_003_30_a_change_applies_to_every_session_at_the_next_request` |
| Tampering | Two concurrent changes race the limit or the log | One transaction under a per-account advisory lock (AC-003-32) | `ac_003_34_concurrent_changes_record_one_row_each_and_respect_the_limit` |
| Repudiation | A change can't be traced, or the record is edited afterwards | Append-only `account_type_change`, enforced by a trigger; one log line per change (AC-003-34) | `ac_003_34_change_rows_reject_update_and_early_delete`, `ac_003_34_each_change_is_recorded_and_logged_without_personal_data` |
| Information disclosure | Anyone who chooses Agent reads every author's name, often a real name from GitHub or Google | Names only to the author, Moderators and Admins, on tickets, replies and KB revision history (AC-009-30, AC-006-41, AC-001-47 as modified). **Accepted:** Agents still read every published ticket and reply's text, as Q229 decided for an open Employee role; the text is moderated and the Content Policy forbids personal details | `auth::tests::ac_009_30_agents_do_not_see_author_names`, `ac_006_41_an_agent_reads_a_private_published_ticket_without_names`, `ac_001_47_an_agent_reads_revision_history_without_other_names` |
| Information disclosure | The change log or log lines leak identity | Log lines carry no name, email or subject; rows go after 90 days (AC-003-34); the Privacy Policy says so (AC-011-5) | `ac_003_34_each_change_is_recorded_and_logged_without_personal_data`, `ac_003_34_rows_older_than_90_days_are_deleted` |
| Denial of service | Scripted switching fills the change log | 5 changes per account per 24 hours (`429`, `Retry-After`); 1 KiB body; the edge's `POST /api/*` rule (AC-003-33, Q290) | `ac_003_33_a_sixth_change_in_24_hours_is_429_with_retry_after` |
| Denial of service | A bot farm signs up as Agents to flood replies | **Accepted, bounded:** account creation needs GitHub or Google (CHG-031); every reply and KB edit is moderated and rate-limited as today; Agents get no new write surface | Existing reply and KB limits' tests |

## Test plan
- **API** (`apps/api/src/auth/tests.rs`, extending its fake OIDC provider and Postgres harness; `apps/api/src/tickets/tests` for the name rule): every criterion has its own named test below.
- **Web** (vitest): `pages/AccountTypePage.test.tsx`, `components/app/AppShell.test.tsx`, `lib/auth-api.test.ts`, `lib/legal-content.test.ts`.
- **E2E** (`apps/web/e2e/account-type.spec.ts`, against `docker compose up`), plus `/account-type` in `e2e/a11y.spec.ts`. The fresh-account helper talks to `http://localhost:8081` with the local bootstrap admin, which exists only in Compose.

| AC | Tests |
|---|---|
| AC-003-29 | `ac_003_29_the_table_refuses_any_other_role`, `ac_003_29_the_api_never_calls_the_keycloak_admin_api` |
| AC-003-30 | `ac_003_30_effective_roles_never_adds_a_staff_role` (every combination of token roles and choice), `ac_003_30_a_choice_never_removes_a_token_role`, `ac_003_30_no_choice_adds_nothing`, `ac_003_30_a_change_applies_to_every_session_at_the_next_request` |
| AC-003-31 | `ac_003_31_first_sign_in_without_a_choice_goes_to_account_type`, `ac_003_31_staff_token_roles_skip_account_type`, `ac_003_31_a_chosen_account_goes_to_return_to`, `ac_003_31_return_to_is_the_checked_value` |
| AC-003-32 | `ac_003_32_choosing_employee_stores_and_returns_the_new_roles`, `ac_003_32_choosing_the_current_type_records_nothing`, `ac_003_32_the_change_applies_only_to_the_session_account` |
| AC-003-33 | `ac_003_33_without_a_session_is_401`, `ac_003_33_cross_site_origin_is_403_and_changes_nothing`, `ac_003_33_staff_and_unknown_values_are_400_and_store_nothing`, `ac_003_33_extra_fields_are_400`, `ac_003_33_form_content_type_is_415`, `ac_003_33_over_1_kib_is_413`, `ac_003_33_admin_granted_employee_is_409`, `ac_003_33_a_sixth_change_in_24_hours_is_429_with_retry_after` |
| AC-003-34 | `ac_003_34_each_change_is_recorded_and_logged_without_personal_data`, `ac_003_34_change_rows_reject_update_and_early_delete`, `ac_003_34_rows_older_than_90_days_are_deleted`, `ac_003_34_concurrent_changes_record_one_row_each_and_respect_the_limit` |
| AC-003-35 | `AccountTypePage.test.tsx`: `AC-003-35: a first choice shows Choose, both options unselected, and Decide later`, `AC-003-35: a change shows the current choice selected`, `AC-003-35: each option's description is tied to its radio`, `AC-003-35: an off-site returnTo goes to /`, `AC-003-35: signed out goes to sign-in` |
| AC-003-36 | `AccountTypePage.test.tsx`: `AC-003-36: submitting with nothing selected shows the error and sends nothing`, `AC-003-36: a first choice goes to returnTo`, `AC-003-36: a change announces the new type and refreshes the top bar`, `AC-003-36: a locked account shows the message and no form`, `AC-003-36: a 429 shows the API's message and keeps the selection`, `AC-003-36: the button is disabled while saving` |
| AC-003-37 | `AccountTypePage.test.tsx`: `AC-003-37: arrow keys move between options and Enter submits`; `e2e/a11y.spec.ts`: `AC-003-37: /account-type has no WCAG 2.2 AA axe violations` (first choice and change, 2 themes × 2 viewports) |
| AC-003-38 | `e2e/account-type.spec.ts`: `AC-003-38: a new account chooses Agent at first sign-in and returns to the page`, `AC-003-38: changing back to User drops employee without signing in again`, `AC-003-38: the next sign-in doesn't ask again`, `AC-003-38: an admin-made Employee sees the locked message` |
| AC-003-4 | `ac_003_4_callback_creates_a_session_and_returns_to_the_page` (updated: the fake's account has a choice), plus the AC-003-31 tests |
| AC-003-7 | `ac_003_7_me_returns_name_email_roles_and_account_type_with_no_store`; `lib/auth-api.test.ts`: `AC-003-7: fetchMe reads accountType and accountTypeLocked`; `e2e/sign-in.spec.ts` (`/api/me` body updated) |
| AC-003-10 | `AppShell.test.tsx`: `AC-003-10: the role links to /account-type with its accessible name`, `AC-003-10: employee is labelled Agent` |
| AC-009-30 | `auth::tests::ac_009_30_agents_do_not_see_author_names`, and the existing per-role `shows_author_name` table updated for `employee` |
| AC-006-41 | `ac_006_41_an_agent_reads_a_private_published_ticket_without_names`, `ac_006_41_an_agent_still_gets_published_replies` |
| AC-001-47, AC-001-54, AC-001-55 | `kb::tests::editor::ac_001_47_revision_names_follow_the_author_name_rule` (an Agent sees only their own revisions' `authorName` and no `reviewedBy`; a Moderator sees both, on the list and on `:rev`), `RevisionHistory.test.tsx` and `RevisionPage.test.tsx` ("An Agent", no "Reviewed by") |
| AC-001-47 | `kb` editor tests: `ac_001_47_an_agent_reads_revision_history_without_other_names`, `ac_001_47_a_moderator_sees_author_and_reviewer_names`, `ac_001_47_an_author_sees_their_own_name`; `KbRevisionPage.test.tsx` and `KbEditorPage.test.tsx`: `AC-001-47: a null authorName or reviewedBy renders no placeholder` |
| AC-011-5 | `lib/legal-content.test.ts`: `CHG-032 the Privacy Policy covers the account type, its record and Agents` |

## Delta notes
- **`specs/SPEC-003-identity.md`:** decisions add Q45, Q370 to Q379; Scope moves "the onboarding role choice" from Out to In; add these criteria, a short "Account type" design section and the Security rows; modify AC-003-4, AC-003-7 and AC-003-10 in place.
- **`specs/SPEC-009-moderation.md`, `specs/SPEC-006-tickets.md`, `specs/SPEC-001-knowledge-base.md`, `specs/SPEC-011-legal.md`:** the modified criteria in place, with "(modified by CHG-032)".
- **New files:** `apps/api/migrations/<date>_account_type.sql` (both tables, the trigger, an index on `account_type_change (subject, changed_at)`), `apps/api/src/auth/account_type.rs` (the route, `effective_roles`, the limit), `apps/web/src/pages/AccountTypePage.tsx` and its test, `apps/web/src/lib/auth-api.test.ts`, `apps/web/e2e/account-type.spec.ts`, `apps/web/e2e/global-setup.ts`.
- **Changed files:** `auth.rs` (`session_user`, `CurrentUser`, the callback's redirect, `shows_author_name`, router), `tickets.rs` and `tickets/replies.rs` (the reply query's own staff argument), `kb/editor.rs` (`revision_json`: names by the AC-009-30 rule), `pages/KbRevisionPage.tsx` and `pages/KbEditorPage.tsx` (no placeholder for a `null` name), `lib/auth-api.ts` (`Me`, `roleLabel`, `setAccountType`), `components/app/AppShell.tsx`, `App.tsx` (the route), `lib/legal-content.ts`, `playwright.config.ts` (`globalSetup`), `e2e/a11y.spec.ts`, `e2e/sign-in.spec.ts`.
- **Docs:** `design/design-spec.md` gets an "Account type" row in the page table (`/account-type`, not prototyped, follows the Sign in page); `docs/running-locally-with-sign-in.md` says how to see onboarding again; `docs/architecture.md` says where roles come from (the token plus the account type); `docs/features.md` moves CHG-032 to Shipped; `docs/build-journal.md` gets the milestone; `docs/research/oidc-provider.md`'s "Sign-up" paragraph gets a note that Q372 chose the app table over the admin API.
- **Unchanged:** `compose.yaml`, `deploy/keycloak/hhd-realm.json`, CHG-031's production realm and its criteria, CI workflows.

## What this leaves out (Q379)
An Admin page to revoke or grant Agent in the app; syncing the choice into Keycloak; per-account public handles (Q258); account pages beyond the account type; CAPTCHA or other sign-up friction; bot bearer tokens (which must use `effective_roles` when they come); and any change to who reads published text (Q229).

## Needs Jon
Nothing. The proposal and the build touch no gated path and need no account, key or setting. Q370 to Q379 are logged 🟡 for you to override if you disagree, in particular Q372 (the choice lives in the app, not in Keycloak) and Q378 (Agents stop seeing authors' names).
