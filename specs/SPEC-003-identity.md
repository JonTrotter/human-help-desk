---
id: SPEC-003
title: Identity and sign-in
status: implemented
touches: [api, web, compose, db]
trust-boundary: true
decisions: [Q35, Q43, Q45, Q89, Q148, Q158, Q184, Q185, Q370, Q371, Q372, Q373, Q374, Q375, Q376, Q377, Q378, Q379, Q480, Q481, Q482, Q483, Q484, Q485, Q491, Q544, Q545, Q546, Q547, Q548, Q568, Q635, Q649, Q650, Q651, Q652, Q653, Q678, Q679, Q680, Q681, Q682]
---

# SPEC-003: Identity and sign-in

## Why
Every remaining page needs to know who is signed in. Sign-in works fully locally, in Compose and in CI: Keycloak runs as a container with a committed realm, the API is the OIDC client, and the browser only ever holds a session cookie (ADR 0002).

## Scope
- In: the local Keycloak and its `hhd` realm, sign-in and sign-out through the API, Postgres sessions, `GET /api/me`, the `CurrentUser` extractor, the `/sign-in` page, the top bar's account area, the onboarding account type (User or Agent, CHG-032), and the account menu and the Settings page (CHG-057), the desktop sidebar's identity (CHG-074), the Agent access page's "Clear filter" button (CHG-078).
- Out: GitHub and Google brokering, passkey step-up for Moderators and Admins (Q149), and bot bearer tokens.

## Acceptance criteria (EARS)
**Identity provider (local)**
- **AC-003-1**: `docker compose up` shall start Keycloak 26.8.2 (pinned) alongside the app and Postgres. It imports the committed `hhd` realm, and its data lives in its own Postgres database. The app shall start only after Keycloak is healthy.
- **AC-003-2**: The realm shall define the roles `user`, `employee`, `moderator` and `admin`, mapped into a top-level `roles` claim. It shall define one confidential client, `hhd-web`, with Authorization Code and PKCE (S256) only: no implicit flow, no direct grants, redirect URIs limited to the app's callback, and exactly one post-logout redirect URI: the app's Home (`<PUBLIC_URL>/`). It shall seed one test account per role, plus a second Moderator (`moderator2`), so a Moderator's own content can be approved by another Moderator (Q247). Their passwords and the client secret are named `*-local-only`.

**Sign-in (API as the OIDC client)**
- **AC-003-3**: When a visitor requests `GET /api/auth/login`, the API shall redirect to Keycloak's authorization endpoint with `response_type=code`, a PKCE S256 challenge, and fresh random `state` and `nonce` values, all bound to the browser by a short-lived `HttpOnly`, `SameSite=Lax` cookie, which follows the same `Secure` rule as AC-003-6. If a `returnTo` value is given, it must be a same-site path starting with a single `/` (not `//` and not `/\`) and at most 2048 bytes long, or the API ignores it. Each login shall first delete login attempts older than 10 minutes, so abandoned attempts don't pile up.
- **AC-003-4** (modified by CHG-032; the last step also redirects first to `/account-type` as AC-003-31 says): When Keycloak redirects to `GET /api/auth/callback` with a valid `code` and matching `state`, the API shall:
  - exchange the code using the PKCE verifier
  - verify the ID token: signature through JWKS, `alg` in an allowlist with no `none` and no HS*, the exact `iss`, `aud`, `nonce`, and `exp`/`iat` with at most 60 s leeway
  - create a session and set the `hhd_session` cookie
  - redirect to `returnTo` or `/`
- **AC-003-5**: If the callback's `state` doesn't match, the `code` exchange fails, or the ID token fails any check, then the API shall not create a session. It shall redirect to `/sign-in?error=1`, and the log shall give the reason without tokens or codes.
- **AC-003-6**: Sessions shall be stored in Postgres, keyed by the SHA-256 hash of a 256-bit random session ID. The cookie shall be `HttpOnly`, `SameSite=Lax`, `Path=/`, and `Secure` unless the configured `PUBLIC_URL` starts with `http://localhost`. The API decides from configuration, never from the request scheme, because it may sit behind a TLS-terminating proxy. The session also stores the ID token, used only as `id_token_hint` at sign-out and never sent to the browser except inside that URL. A session shall expire after 8 hours absolute or 1 hour idle, whichever comes first. Each login shall also delete expired sessions.
- **AC-003-7** (modified by CHG-032): When a signed-in visitor requests `GET /api/me`, the API shall return `200` with `name`, `email`, `roles` (the effective roles, AC-003-30), `accountType` (`"user"`, `"employee"`, or `null` when none is chosen) and `accountTypeLocked` (`true` when the ID token carried `employee`), plus `Cache-Control: no-store`. If there's no valid session, it shall return `401` with the JSON error body.
- **AC-003-8**: When a signed-in visitor sends `POST /api/auth/logout` with a same-origin `Origin` header, the API shall delete the session, clear the cookie, and return the Keycloak end-session URL for the SPA to visit. That URL carries `id_token_hint` (the stored ID token), `client_id` and `post_logout_redirect_uri=<PUBLIC_URL>/`, so Keycloak ends its own session without a confirmation prompt and returns the visitor to Home. If the `Origin` header is missing or cross-site, it shall return `403` and keep the session.

**Web**
- **AC-003-9**: While signed out, the top bar shall show a "Sign in" button that goes to `/sign-in`. The `/sign-in` page shall show a plain-language heading and explanation (style guide §3, no jokes) and a "Continue to sign in" button that starts `/api/auth/login`, returning to the page the visitor came from.
- **AC-003-10** (modified by CHG-032, modified by CHG-057): While signed in, the top bar shall show the account's display name and role, plus a "Sign out" control. The role is a link to `/account-type`; its text is the highest role's label ("Admin", "Moderator", "Agent" for `employee`, or "User", style guide §6), and its accessible name is "Account type: <label>. Change it." Signing out shall return the visitor to Home, signed out.
- **AC-003-11**: If sign-in fails, `/sign-in` shall show the error state: what happened ("We couldn't sign you in") and what to do next (try again).
- **AC-003-12** (E2E, modified by CHG-057): The Playwright suite shall sign in as the seeded `user` account through the real Keycloak login form. It then checks the top bar and `/api/me`, signs out, and confirms `/api/me` returns `401`. axe runs on `/sign-in` in both themes at both viewports.

### Account type (CHG-032)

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
- **AC-003-35** (modified by CHG-057): `/account-type` shall show, to a signed-in visitor:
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
- **AC-003-38** (E2E, modified by CHG-057): The Playwright suite shall create a fresh account (a random username, email, first and last name, a `*-local-only` password, no required actions, the `user` realm role) through the local Keycloak's admin API with the local bootstrap admin, then:
  - sign in from `/kb` through Keycloak's form, land on `/account-type?returnTo=%2Fkb`, choose Agent, and land on `/kb` with "Agent" in the top bar and `employee` in `/api/me`'s `roles`
  - from the top bar's account type, change back to User and see `/api/me`'s `roles` lose `employee` without signing in again
  - sign out and in again, and land on `/kb` without being asked
  - as the seeded `employee` account, see the locked message and no form

  axe shall pass on `/account-type` for a first choice and for a change, in both themes at both viewports.

**What the site stores about an account (Q382)**
- **AC-003-39**: Every database column that holds an account's subject shall be listed in one registry, `account::registry::SUBJECT_COLUMNS`, with how export (AC-003-41) and erasure (AC-003-46) treat it. Today that is: `auth_session.subject`, `account_type.subject`, `account_type_change.subject`, `account_export.subject`, `account_deletion.subject`, `ticket.author_subject`, `ticket_reply.author_subject`, `moderation_appeal.author_subject`, `moderation_decision.moderator_subject`, `kb_revision.author_subject`, `kb_article.created_by_subject`, `chat_conversation.owner_sub`, `chat_message.owner_sub`, `chat_cleared_send.owner_sub` and `llm_usage.owner_sub`. A test shall read `information_schema.columns` in the migrated test database and fail if any column named `subject`, `owner_sub` or ending in `_subject` is missing from the registry, or if the registry names a column that doesn't exist, so a future table can't hold an account ID that export and deletion don't know about.

**Export (Q388, Q389)**
- **AC-003-40**: When a signed-in visitor sends `POST /api/me/export` with a same-origin `Origin` header, the API shall return `200` with the JSON document AC-003-41 describes, built in one `REPEATABLE READ READ ONLY` transaction, with `Content-Type: application/json; charset=utf-8`, `Content-Disposition: attachment; filename="human-help-desk-data-<YYYY-MM-DD>.json"` (the UTC date), `Cache-Control: no-store` and `X-Content-Type-Options: nosniff`. Any request body is ignored. It shall record one `account_export` row (`id`, `subject`, `created_at`), delete every `account_export` row older than 1 hour in the same transaction as the insert, and write one `info` log line, `data exported`, with the row's `id` and never the account's name, email or subject. It shall refuse, store nothing and write no log line, when:
  - there's no valid session: `401` with the JSON error body
  - the `Origin` header is missing or isn't the app's own origin: `403` ("Download your data from Human Help Desk itself.")
  - the body is over 1 KiB: `413`
  - the account already has 3 `account_export` rows in the last hour: `429` ("You can download your data 3 times an hour. Try again later.") with `Retry-After` set to the whole seconds until the oldest of those 3 is an hour old

  The checks run in this order, the first match wins, and every error body is the existing JSON error shape with `Cache-Control: no-store`.
- **AC-003-41**: The export shall be one JSON object, field names in camelCase and times in RFC 3339 UTC, holding every row about the account and nothing else:
  - `format` (`"hhd-export/1"`) and `exportedAt`
  - `account`: `subject`, `name`, `email`, `roles` (effective, AC-003-30), `accountType`, `accountTypeLocked` and `authenticatedAt`, from the current session
  - `sessions`: each of the account's sessions that hasn't expired: `createdAt`, `lastSeenAt`, `current` (true for the one making the request)
  - `accountTypeChanges`: `from`, `to`, `changedAt`
  - `tickets`: each ticket the account filed: `number`, `type`, `summary`, `description`, `affectedName`, `affectedRole`, `affectedTenureYears`, `impact`, `urgency`, `priority`, `state`, `moderationStatus`, `isPublic`, `contentDeleted`, `createdAt`, `moderationDecidedAt`, and `moderation`
  - `replies`: each reply the account wrote: `id`, `ticketNumber`, `body`, `authorRole`, `moderationStatus`, `isPublic`, `contentDeleted`, `createdAt`, and `moderation`
  - `moderation` (on each ticket, reply and KB revision above): `checks` (`outcome`, `reasons`, `createdAt` of each verdict) and `decisions` (`decision`, `createdAt` of each decision)
  - `appeals`: each appeal the account filed: `itemKind`, `ticketNumber` or `replyId`, `reason` (`""` once purged), `status`, `createdAt`, `decidedAt`
  - `kbRevisions`: each KB revision the account wrote, drafts included: `article` (`KB` number), `revision`, `status`, `title`, `category`, `summary`, `appliesTo`, `symptoms`, `cause`, `resolution`, `note`, `contentDeleted`, `createdAt`, `updatedAt`, `submittedAt`, `publishedAt`, and `moderation`
  - `kbArticlesCreated`: the `KB` numbers of articles the account created
  - `chat`: `null`, or `persona`, `createdAt`, `lastMessageAt` and `messages` (`role`, `body`, `status`, `refusal`, `createdAt`, `completedAt`), in order
  - `chatUsage`: the account's `llm_usage` rows: `useCase`, `model`, `tokensIn`, `tokensOut`, `costMicros`, `createdAt`
  - `chatClearedSends`: `createdAt` of each `chat_cleared_send` row
  - `moderatorDecisions`: decisions the account made as a Moderator: `itemKind`, `ticketNumber`, `replyId` or `kbRevisionId`, `decision`, `note`, `createdAt`
  - `notIncluded`: fixed strings naming what isn't in the file and where it is: the sign-in service's own record of the account (its account console), other people's replies and edits, and Moderators' names and notes on the account's content

  Text already deleted (CHG-026) is exported as `""` with `contentDeleted: true`.
- **AC-003-42**: The export shall contain no other account's data: no other subject, name or email; no reply, KB revision or appeal written by another account, even on the account's own ticket or article; no Moderator's subject, name or note on the account's own content (`moderation.decisions` carries only the decision and time); no `reviewedBy`; and nothing the server keeps for its own use: session ID hashes, ID tokens, login attempts, content hashes, raw classifier scores, `backend` or `model` of a verdict, or ledger reservation details.

**Re-authentication (Q384)**
- **AC-003-43**: `GET /api/auth/login?reauth=1` shall add `prompt=login` and `max_age=0` to the authorization request and store `reauth = true` on the login attempt, so Keycloak asks the person to sign in again even with a live Keycloak session (for staff, with their passkey, CHG-031). The callback shall store the ID token's `auth_time` claim as the new session's `authenticated_at` (`NULL` when the token has none). For a `reauth` attempt, it shall create no session and redirect to `/sign-in?error=1` (AC-003-5) unless `auth_time` is present and no earlier than 60 seconds before the attempt was created. A session's sign-in is **recent** while `authenticated_at` is within the last 10 minutes.

**Deletion (Q383, Q385, Q386)**
- **AC-003-44**: When a signed-in visitor sends `POST /api/me/deletion` with `Content-Type: application/json` and the body `{ "confirm": "delete my account" }`, the API shall, in one transaction under the account's advisory lock (the one AC-003-32 takes):
  - if the account has an open `account_deletion` row (a second session racing the first), return that row as below and change nothing else
  - otherwise insert an `account_deletion` row (`id`, `subject`, `requested_at`, `completed_at` `NULL`) and erase the account's data (AC-003-45)

  and then return `200` with `{ "requestId": <id>, "endSessionUrl": <url> }`, where `endSessionUrl` is the Keycloak end-session URL AC-003-8 builds from the current session's ID token, a `Set-Cookie` that clears `hhd_session`, and `Cache-Control: no-store`. It shall write one `info` log line, `account deleted`, with the request's `id` and the number of rows deleted, purged and anonymized per table, and never the account's name, email or subject. It shall refuse, change nothing and write no log line, when:
  - there's no valid session: `401` with the JSON error body
  - the `Origin` header is missing or isn't the app's own origin: `403` ("Delete your account from Human Help Desk itself.")
  - the content type isn't JSON: `415`; the body is over 1 KiB: `413`; the body isn't JSON with exactly the one field `confirm` whose value is exactly `delete my account`: `400` ("Type delete my account to confirm.")
  - the ID token carried `moderator` or `admin`: `409` ("Moderator and Admin accounts are removed by an administrator.")
  - the session's sign-in isn't recent (AC-003-43): `403` with `code: "reauth_required"` ("Sign in again to delete your account.")

  The checks run in this order and the first match wins.
- **AC-003-45**: Erasing an account's data (`account::erase`, used by AC-003-44 and AC-003-48) shall, for the subject, in the calling transaction:
  - `auth_session`: delete every row, so every session ends at its next request
  - `account_type`: delete the row. `account_type_change`: keep (its trigger keeps rows 90 days, AC-003-34)
  - `chat_conversation`: delete (its `chat_message` rows go with it). `chat_cleared_send`: delete. `llm_usage`: set `owner_sub` to `NULL` and keep (400 days, Q240)
  - `account_export`: delete
  - `moderation_appeal` by the account: an open appeal is deleted and its item's `appeal_open` cleared; a decided appeal has its reason purged (`reason = ''`, `reason_purged_at = now()`) if it isn't already
  - `ticket` and `ticket_reply` by the account: `pending` or `held` rows are deleted (with what cascades from them: verdicts, decisions, appeals, and replies on a deleted ticket); `rejected` rows have their text purged now exactly as CHG-026's purge does (AC-009-36), whatever their age; `published` rows keep their text
  - `kb_revision` by the account: `draft`, `pending` and `held` rows are deleted; `rejected` rows have their text purged now (AC-009-36); `published` rows keep their text
  - `kb_article`: `created_by_subject` is set to `NULL`; an article that was never published (`live_revision_id IS NULL`) and has no revision left is deleted
  - every remaining ticket, reply, appeal and KB revision the account wrote: `author_subject` becomes `system:deleted` and `author_name` becomes `''`
  - `moderation_decision` made by the account: `moderator_subject` becomes `system:deleted` and `moderator_name` `''`; the decision and its note are kept
  - `moderation_verdict`: no subject; it goes only with an item deleted above
  - `account_deletion`: keep (AC-003-47)

  `system:deleted` (`account::DELETED_SUBJECT`) is one constant shared by every deleted account, so nothing links two of a deleted account's rows to each other beyond what the content itself says.
- **AC-003-46**: For a row whose `author_subject` or `moderator_subject` is `system:deleted`, every API shall return no name to any reader, Moderators and Admins included: `authorName` is `null` on tickets, replies, the moderation queue and appeals, and on KB revision history; `reviewedBy` and an appeal's original Moderator name are `null`. No reader is ever that row's author, nor the author of any row whose author subject starts with `system:`: every test that grants something to an item's author goes through `CurrentUser::is_author`, or `auth::is_author_sql` in SQL, so `shows_author_name`, `canReply`, `can_read`, Ticket Detail's full-reader and appeal-state tests, the reply query's name and visibility tests, the queue's own-ticket scope, filing an appeal, and the KB editor's article-visibility, draft, waiting-list and history tests are false for it. Refusals of an author's own content (deciding it in the held queue, or its appeal) keep plain subject equality, so they still refuse a `system:` subject. The web already renders a `null` name without a placeholder (AC-006-45, AC-001-53, AC-001-55).

**Finishing in Keycloak (Q381, Q387)**
- **AC-003-47**: While an account has an open `account_deletion` row, the callback (AC-003-4) shall verify the ID token as usual and then create no session and redirect to `/sign-in?error=deleted`, logging the reason `account deletion pending` without the subject. It shall likewise refuse, with `/sign-in?error=1`, any ID token whose `sub` starts with `system:`, so no identity can ever claim `system:deleted` or the seed's `system:seed`. A partial unique index shall allow at most one open `account_deletion` row per subject.
- **AC-003-48**: The API binary shall take two subcommands, run by an Admin inside the app's container and never reachable over HTTP:
  - `hhd-api account-deletions list` prints one line per open request, oldest first: `id`, `requested_at`, days waiting and `subject` (the account's Keycloak user ID, which the Admin needs to find it), and exits `0`
  - `hhd-api account-deletions complete <id>`, in one transaction under the account's advisory lock: runs AC-003-45's erase for the request's subject again (catching anything a request already in flight wrote after the first erase), sets `completed_at = now()` and `subject = NULL`, deletes completed rows whose `completed_at` is over 90 days old, prints the per-table counts, and exits `0`. An unknown or already completed `id` exits non-zero with a message and changes nothing. The request is read again and locked (`FOR UPDATE`) under the advisory lock, so of two concurrent runs for one `id`, only one reports `completed`; the other exits non-zero.

  Neither contacts Keycloak. With no arguments the binary serves as today; any other argument exits non-zero with a usage line. The existing hourly retention task shall also write one `warn` log line, `account deletions waiting`, with the count and the oldest request's age in days, whenever an open request is more than 7 days old.
- **AC-003-49**: `docs/account-deletion.md` shall give exact steps for completing a deletion: locally (the admin console at `http://localhost:8081` with the bootstrap admin, Users, search by ID, Delete; then `docker compose exec app /app/hhd-api account-deletions complete <id>`), and in production under CHG-030 and CHG-031 (Q355, Q364: the admin console through SSM port forwarding, delete the user by ID, then `account-deletions complete <id>` in the app container through an SSM session), plus: checking the list weekly, the 30-day promise, why a deleted user must be deleted in Keycloak *before* `complete` (completing lifts the sign-in block), and that deleting a Keycloak user also removes its identity-provider links, passkeys and sessions.

**Web (Q390)**
- **AC-003-50**: `/account` shall show, to a signed-in visitor, the H1 "Your account", the account's name and email, its account type linking to `/account-type`, and two sections:
  - "Download your data": "Get a copy of everything Human Help Desk stores about you, as a JSON file." and a button "Download your data". Pressing it sends AC-003-40's request; while in flight the button is disabled and reads "Preparing…"; on `200` the browser saves the file under the response's file name and a `role="status"` region says "Your data is downloading."; on any failure a `role="alert"` region shows the API's message, or "We couldn't prepare your data. Try again." without one.
  - "Delete your account": for an account whose roles include `moderator` or `admin`, "Moderator and Admin accounts are removed by an administrator." and nothing else; otherwise "Delete your account and everything that hasn't been published." and a link "Delete your account" to `/account/delete`.

  A signed-out visitor is sent to `/sign-in?returnTo=%2Faccount`.
- **AC-003-51**: `/account/delete` shall show the H1 "Delete your account" and this list:
  - "Your chat, your account type, your drafts, and anything you wrote that hasn’t been published are deleted now."
  - "Rejected content has its text deleted now. Open appeals are withdrawn."
  - "Published tickets, replies, and Knowledge Base edits stay on the site, without your name."
  - "You’re signed out everywhere, and you can’t sign in to this account again. Your sign-in details are removed within 30 days."
  - "This can’t be undone. Download your data first if you want a copy." ("Download your data" links to `/account`)

  Then:
  - when `GET /api/me`'s `signedInRecently` is false: "For your security, sign in again before you delete your account." and a primary button "Sign in again" that goes to `/api/auth/login?reauth=1&returnTo=%2Faccount%2Fdelete`
  - otherwise: a text field labelled "To confirm, type delete my account", and a button "Delete account" (the destructive style, its label says what it does). Submitting with any other value shows "Type delete my account to confirm." under the field, tied by `aria-describedby`, marks it `aria-invalid`, moves focus to it and sends nothing. While in flight the button is disabled and reads "Deleting…". On `200` the page goes to `/account/deleted`, passing `endSessionUrl` in navigation state. On `403` `reauth_required` it shows the sign-in-again state. On `409` it shows the API's message in place of the form. On any other failure a `role="alert"` region shows the API's message, or "We couldn't delete your account. Try again." without one.
  - for an account whose roles include `moderator` or `admin`: "Moderator and Admin accounts are removed by an administrator." in place of everything after the list

  A signed-out visitor is sent to `/sign-in?returnTo=%2Faccount%2Fdelete`. The text is plain, with no jokes (style guide §3: auth).
- **AC-003-52**: `/account/deleted` shall show, signed out, the H1 "Your account is deleted", "We’ve deleted your data. Published tickets, replies, and Knowledge Base edits stay on the site without your name. Your sign-in details are removed within 30 days.", and, when navigation state holds an `endSessionUrl` that is an absolute `http:` or `https:` URL or a same-site path (one leading `/`, as AC-003-3's `returnTo`), a primary button "Finish signing out" that goes there (Keycloak then returns to Home, AC-003-8); otherwise a link "Go to Home".
- **AC-003-53**: `/account`, `/account/delete` (both states), `/account/deleted` and `/sign-in?error=deleted` shall meet WCAG 2.2 AA in both themes at mobile and desktop widths: keyboard operable with a visible focus ring, every status and error announced (`role="status"` or `role="alert"`), targets at least 24 by 24 CSS pixels, the destructive button identified by its text and not only by color, and colors and spacing from tokens only.
- **AC-003-54** (E2E): The Playwright suite shall create a fresh account through the local Keycloak's admin API (CHG-032's `e2e/keycloak-admin.ts`), sign in, choose User, file a ticket and send a chat message, then:
  - from `/account`, download the data, parse it, and find the ticket's summary, the chat message and the account's email, and none of the seeded accounts' names or emails
  - open `/account/delete`, see the sign-in-again state, sign in again through Keycloak's form (which `prompt=login` shows even with a live Keycloak session), type the phrase, delete, land on `/account/deleted`, finish signing out, and see `/api/me` return `401`
  - sign in again through Keycloak's form and land on `/sign-in?error=deleted`; as the seeded `moderator`, open the ticket and see no author name
  - play the Admin: delete the Keycloak user through the admin API, run `docker compose exec -T app /app/hhd-api account-deletions list` and `complete <id>`, and see the request gone from the list
  - as the seeded `moderator`, see on `/account` the staff message and no delete link, and get `409` from `POST /api/me/deletion` (the staff check runs before the recent-sign-in check)

  axe shall pass on every page in AC-003-53, in both themes at both viewports.

## Design

### Account type (CHG-032)
The choice lives in the app's `account_type` table, never in Keycloak (Q372). `auth_session.roles` keeps exactly what the ID token said; `Auth::session_user` reads the choice in the same query and builds `CurrentUser.roles` with `effective_roles`, which can only add `user` or `employee`. `moderator` and `admin` come only from Keycloak. Code: `apps/api/src/auth/account_type.rs`, `apps/web/src/pages/AccountTypePage.tsx`.
- **Compose:** `keycloak` runs `quay.io/keycloak/keycloak:26.8.2` with `start-dev --import-realm` (local only), imports `deploy/keycloak/hhd-realm.json`, stores its data in the `keycloak` database that `deploy/postgres/init/10-keycloak.sql` creates, and listens on `localhost:8081`. Its health check reads `/health/ready` on the management port, and the app waits for it.
- **Two URLs:** `KC_HOSTNAME=http://localhost:8081` with dynamic backchannel, so the issuer is `http://localhost:8081/realms/hhd` everywhere. The API checks `iss` against `OIDC_ISSUER` and makes discovery, token and JWKS calls on `OIDC_INTERNAL_URL` (`http://keycloak:8080/realms/hhd`). Endpoints advertised under the issuer are rewritten to the internal URL. See `docs/running-locally-with-sign-in.md`.
- **Configuration:** `PUBLIC_URL`, `OIDC_ISSUER`, `OIDC_INTERNAL_URL` (defaults to the issuer), `OIDC_CLIENT_ID` and `OIDC_CLIENT_SECRET`. Without `OIDC_ISSUER` sign-in is off and everyone is signed out. With it, a missing setting stops startup.
- **Rust (`apps/api/src/auth.rs`):** `openidconnect` 4.1.0 for the flow and ID token checks. The allowed algorithms are RS256, PS256 and ES256. `exp` gets no leeway and `iat` at most 60 s. A login attempt (state, nonce, PKCE verifier, `returnTo`) is stored server-side in `auth_login`, keyed by the hash of the `hhd_login` cookie, for 10 minutes and single use. Sessions live in `auth_session`. Discovery and JWKS are cached for 10 minutes. `CurrentUser` is the one extractor for authenticated routes and denies by default.
- **Web:** `src/lib/auth-api.ts` (`fetchMe`, `signOut`, `loginUrl`), `SignInPage`, and the account area in `AppShell`. The top bar shows the highest role.
- **Cookie `Secure` rule:** `PUBLIC_URL` of exactly `http://localhost`, or `http://localhost:` or `http://localhost/` followed by more, is plain-HTTP localhost. Anything else, including `http://localhost.evil.test`, gets `Secure`.

## Test map
| AC | Tests |
|---|---|
| AC-003-1 | `identity-config.test.ts` (AC-003-1 ×4), `auth::tests::ac_003_1_settings_come_from_the_environment`, and the whole e2e suite running on `docker compose up` |
| AC-003-2 | `identity-config.test.ts` (AC-003-2 ×4) |
| AC-003-3 | `ac_003_3_login_redirects_with_code_pkce_s256_state_and_nonce`, `ac_003_3_login_cookie_is_secure_for_an_https_public_url`, `ac_003_3_unsafe_return_to_is_ignored`, `ac_003_3_return_to_must_be_a_same_site_path`, `ac_003_3_return_to_is_capped_at_2048_bytes`, `ac_003_3_over_long_return_to_is_not_stored`, `ac_003_3_login_deletes_expired_login_attempts` |
| AC-003-4 | `ac_003_4_callback_creates_a_session_and_returns_to_the_page`, `ac_003_4_iat_within_60_seconds_of_skew_is_accepted` |
| AC-003-5 | `ac_003_5_state_mismatch_creates_no_session`, `ac_003_5_failed_code_exchange_creates_no_session`, `ac_003_5_callback_without_login_cookie_or_replayed_creates_no_session`, `ac_003_5_id_token_failing_any_check_creates_no_session` (10 cases), `ac_003_5_failure_reasons_never_contain_tokens_or_codes` |
| AC-003-6 | `ac_003_6_cookie_secure_rule_reads_public_url_config`, `ac_003_6_sessions_store_only_the_hash_of_a_256_bit_id`, `ac_003_6_session_cookie_is_secure_for_an_https_public_url`, `ac_003_6_sessions_expire_after_8_hours_absolute_or_1_hour_idle`, `ac_003_6_id_token_is_never_sent_to_the_browser_outside_the_logout_url`, `ac_003_6_expired_sessions_are_deleted_when_a_login_starts` |
| AC-003-7 | `ac_003_7_me_returns_name_email_and_roles_with_no_store`, `ac_003_7_me_without_a_valid_session_is_401_json`, `ac_003_7_me_is_401_when_sign_in_is_off` |
| AC-003-8 | `ac_003_8_logout_deletes_the_session_and_returns_the_end_session_url`, `ac_003_8_logout_without_same_origin_is_403_and_keeps_the_session` |
| AC-003-9 | `SignInPage.test.tsx` (AC-003-9 ×2), `AppShell.test.tsx` (AC-003-9) |
| AC-003-10 | `AppShell.test.tsx` (AC-003-10) |
| AC-003-11 | `SignInPage.test.tsx` (AC-003-11 ×2), `e2e/sign-in.spec.ts` (AC-003-11) |
| AC-003-12 | `e2e/sign-in.spec.ts` (AC-003-12), `e2e/a11y.spec.ts` (AC-003-12: `/sign-in` and `/sign-in?error=1`, 2 themes × 2 viewports) |
| AC-003-39 | `auth::tests::account::ac_003_39_registry_matches_every_subject_column` |
| AC-003-40 | `ac_003_40_export_returns_an_attachment_and_records_a_row`, `ac_003_40_export_refusals_run_in_order` |
| AC-003-41, AC-003-42 | `ac_003_41_ac_003_42_export_holds_the_account_rows_and_nothing_else` |
| AC-003-43 | `ac_003_43_reauth_login_asks_for_credentials_again`, `ac_003_43_reauth_needs_a_fresh_auth_time`, `ac_003_7_signed_in_recently_is_false_without_or_after_ten_minutes` |
| AC-003-44 | `ac_003_44_deletion_refusals_run_in_order`, `ac_003_44_deletion_ends_every_session_and_returns_the_end_session_url`, `ac_003_44_a_second_request_returns_the_open_one` |
| AC-003-45 | `ac_003_45_erase_deletes_purges_and_anonymizes` |
| AC-003-46 | `ac_003_46_no_reader_sees_or_is_a_deleted_author`, `ac_003_46_can_read_never_treats_a_system_subject_as_author`, `ac_003_46_a_system_subject_is_never_the_author_of_tickets_replies_or_appeals`, `ac_003_46_own_content_refusals_still_hold_for_a_system_subject`, `ac_003_46_a_system_subject_is_never_the_author_of_kb_revisions` |
| AC-003-47 | `ac_003_47_pending_deletion_and_reserved_subjects_get_no_session`, `ac_003_47_callback_racing_a_deletion_gets_no_session` |
| AC-003-48 | `ac_003_48_cli_parses_only_its_two_subcommands`, `ac_003_48_list_and_complete`, `ac_003_48_concurrent_complete_reports_once` |
| AC-003-49 | `src/test/account-deletion-runbook.test.ts` pins the runbook's steps |
| AC-003-50 to AC-003-53 | `AccountPages.test.tsx` (AC-003-50 ×4, AC-003-51 ×4, AC-003-52 ×2, AC-003-11), `auth-api.test.ts` (AC-003-52: `safeEndSessionUrl`), axe in each; `e2e/account.spec.ts` (AC-003-53: axe on every account page in both themes at both viewports) |
| AC-003-54 | `e2e/account.spec.ts` |

**Implementation (CHG-023):** The Sign in page links the Terms of Use and Privacy Policy (SPEC-011, AC-011-10).

## History

- CHG-078 (2026-12-07): "Clear filter" on Agent access. Added AC-003-73 and AC-003-74; modified AC-003-60 (see "Clear filter on Agent access (CHG-078)" below). Scope: the Agent access page's "Clear filter" button In.
- CHG-074 (2026-12-07): who's signed in, at the foot of the desktop sidebar. Added AC-003-70 to AC-003-72 (see "The sidebar's identity (CHG-074)" below); modified no criterion. Scope: "the desktop sidebar's identity" In.
- CHG-057 (2026-12-06): the account menu and a Settings page. Added AC-003-65 to AC-003-68; modified AC-003-10, -12, -35, -38 and -63 (see "The account menu and Settings (CHG-057)" below). Scope: "the account menu and the Settings page" moved In; "account pages" left Out (CHG-033 built them).
- CHG-047 (2026-12-06): Agent access for Admins. Added AC-003-55 to AC-003-64 (AC-003-64 and the AC-003-57, -60 and -62 clauses that point to it came from the PR #138 security review, Q491); modified AC-003-7, -29, -30, -33, -35, -36, -39, -41, -45 and -46 (see "Agent access for Admins (CHG-047)" below).
- CHG-033 (2026-12-04): account deletion and data export. Added AC-003-39 to AC-003-54. Modified:
  - **AC-003-3** (modified): `GET /api/auth/login` also accepts `reauth=1` (AC-003-43). Any other value of `reauth` is ignored.
  - **AC-003-4** (modified): the callback also stores `auth_time` as `authenticated_at` (AC-003-43) and, after verifying the ID token, refuses as AC-003-47 says. The redirect steps are otherwise unchanged.
  - **AC-003-6** (modified): a session also stores `authenticated_at`; it is never sent to the browser except as `GET /api/me`'s `signedInRecently` and the export's `authenticatedAt`.
  - **AC-003-7** (modified): `GET /api/me` also returns `signedInRecently` (AC-003-43's rule).
  - **AC-003-10** (modified): the account's display name in the top bar is a link to `/account`, with the accessible name "Your account: <name>".
  - **AC-003-11** (modified): with `error=deleted`, `/sign-in` shows "This account is being deleted" and "You deleted this account. Its sign-in details are removed within 30 days. After that, you can sign in again to start a new account.", with a link to Home and no "Try again" button.
- CHG-032 (2026-12-04): onboarding account type. Added AC-003-29 to AC-003-38; modified AC-003-4, AC-003-7 and AC-003-10. Scope: the onboarding role choice moved from Out to In.
- CHG-006 (2026-12-01): added.

## Modified by CHG-044 (internal notes)

- **AC-003-41** (modified): each exported reply carries `internal`. Notes written about the account by others aren't exported, as other people's replies aren't (AC-003-42). Test: `auth/tests/account.rs`, `ac_003_41_export_marks_internal_notes`. Archived in `changes/archive/CHG-044-ticket-internal-notes/`.

## Agent access for Admins (CHG-047)

An Admin turns Agent off for an account that misuses it, and back on. Archived in `changes/archive/CHG-047-admin-agent-access/` with its design notes and security table.

**Storage (Q482)**
- **AC-003-55**: One migration shall add:
  - to `account_type`, `id BIGINT GENERATED ALWAYS AS IDENTITY UNIQUE` (existing rows get one). This number is the only way the Admin routes name an account; no route sends a subject (AC-003-57)
  - `agent_revocation`: `subject` (primary key), `reason` (`TEXT NOT NULL`, `CHECK` 1 to 500 characters), `revoked_by_subject`, `revoked_by_name` and `revoked_at`. A row means Agent is turned off for that account
  - `agent_access_change`: `id`, `subject`, `action` (`CHECK` in `revoke`, `restore`), `admin_subject`, `reason` (the revocation's; `NULL` for `restore`) and `changed_at`. It's append-only exactly as `account_type_change` is (AC-003-34): a trigger rejects every `UPDATE`, and every `DELETE` of a row under 90 days old; each revoke or restore deletes the rows older than 90 days in the same transaction

  The app still holds no Keycloak admin credential and writes no role to Keycloak (AC-003-29).

**What turning Agent off does (Q481)**
- **AC-003-56**: While an account has an `agent_revocation` row:
  - `effective_roles(token_roles, chosen, revoked)` (AC-003-30 as modified) shall add nothing for a chosen `employee`; a token's `employee` (made in Keycloak) is kept, as every token role is. The session lookup reads the row in the same query as the choice, so it applies to the account's next request in every session, without signing in again
  - `GET /api/me` (AC-003-7) shall return `agentRevoked: true` (`false` otherwise)
  - `POST /api/me/account-type` with `employee` shall return `409` ("An administrator turned off Agent for your account.") and store nothing; this check runs where the Keycloak lock's check runs (AC-003-33), after it. `user` is still accepted (it's always the current choice, so it's a no-op)

  Content the account already wrote is unchanged: published replies and notes stay, pending ones are still decided by a Moderator, and a KB draft stays a draft the account can no longer submit (`can_edit_kb`).

**The Admin routes (Q481, Q483)**
- **AC-003-57**: `auth.rs` shall gain `CurrentUser::can_manage_agents()`: holds `admin`. When such an account requests `GET /api/admin/agents`, the API shall return `200` with `{ items, total, page, pageSize: 50 }` for:
  - `status=agents` (the default): every account whose `account_type` is `employee` and that has no `agent_revocation` row, the requesting account excluded, newest choice first (`updated_at DESC, id DESC`); each item has `id` (`account_type.id`), `name` and `agentSince` (`updated_at`)
  - `status=revoked`: every account with an `agent_revocation` row, newest first (`revoked_at DESC, id DESC`); each item has `id`, `name`, `reason`, `revokedAt` and `revokedBy` (`revoked_by_name`, `null` when `revoked_by_subject` is `system:deleted`)

  `name` is the account's display name as the site last saw it: the `name` of its most recently seen unexpired session, else the non-empty `author_name` of its newest ticket, reply, KB revision or appeal, else `null`. Each item also carries `postsAs` when AC-003-64 says so. `q` (trimmed, at most 100 characters) keeps the items whose `name` or `postsAs` contains it, case-insensitively, as a bound `ILIKE` pattern with `%`, `_` and `\` escaped; `total` counts after `q`. Check order: no session `401`; not `can_manage_agents()` `403` ("Only Admins can manage Agent access."); then the query: `status` other than `agents` or `revoked` `400` ("Show agents or revoked."), `q` over 100 characters `400` ("Filter by up to 100 characters."), `page` not a whole number from 1 to 1000 `400` ("Page must be a whole number from 1 to 1000."), any parameter repeated `400` ("Send each of status, q and page at most once."). Every response carries `Cache-Control: no-store` and `Vary: Cookie`. No response carries a subject or an email.
- **AC-003-58**: When an account that `can_manage_agents()` sends `POST /api/admin/agents/revocations` with `Content-Type: application/json` and `{ "id": <account_type.id>, "reason": "<text>" }`, the API shall, in one transaction under the target account's advisory lock (AC-003-32's), insert the `agent_revocation` row (`reason` trimmed; the Admin's subject and name), set the target's `account_type` to `user` (with no `account_type_change` row: that record and AC-003-33's 5-a-day limit are the account's own choices, and the `agent_access_change` row records this one), insert one `agent_access_change` row (`revoke`), delete expired `agent_access_change` rows, and return `204`. It shall write one `info` log line, `agent access revoked`, with the change row's `id`, and never a subject, name, email or the reason. It shall refuse, change nothing and write no log line, when (in this order, the first match wins):
  - there's no valid session: `401`
  - the `Origin` header is missing or isn't the app's own origin: `403` ("Manage Agent access from Human Help Desk itself.")
  - not `can_manage_agents()`: `403` ("Only Admins can manage Agent access.")
  - the content type isn't JSON: `415`; the body is over 4 KiB: `413`; the body isn't JSON with exactly `id` (a positive integer) and `reason` (a string of 1 to 500 characters after trimming): `400` ("Give a reason of up to 500 characters.")
  - `id` is the requesting account's own: `409` ("You can't turn off Agent for your own account. Change your account type instead.")
  - no `account_type` row has that `id`: `404` ("No account with that ID."). The row is read again once the lock is held, so a revoke that waited for an erasure's lock (AC-003-45 runs under the same lock) gets this `404` and leaves no `agent_revocation` row for the erased account (Q497, #142)
  - the revoke also holds the requesting Admin's own advisory lock (both locks taken in subject order), and the Admin has no `auth_session` row left under it (an erasure of the Admin committed while the revoke waited): `401`, so no `revoked_by_subject` outlives the Admin's erasure (Q497)
  - the account already has an `agent_revocation` row: `409` ("Agent is already turned off for this account.")

  An account whose `account_type` is already `user` can be revoked too, so it can't choose Agent later. An account whose ID token carries `employee` (made in Keycloak) can be revoked, but stays an Agent until that role is removed in Keycloak, because a token role is never removed (AC-003-56); the page's intro says so. Every error body is the existing JSON error shape with `Cache-Control: no-store`.
- **AC-003-59**: When an account that `can_manage_agents()` sends `POST /api/admin/agents/restorations` with `Content-Type: application/json` and `{ "id": <account_type.id> }`, the API shall, in one transaction under the target's advisory lock, delete the `agent_revocation` row, insert one `agent_access_change` row (`restore`), delete expired rows, and return `204`, with one `info` log line, `agent access restored`, carrying the change row's `id` only. The account stays a User; it can choose Agent again itself (AC-003-32). It shall refuse as AC-003-58 does, in the same order, with the body rule "exactly `id`, a positive integer" (`400` "Choose an account.") and, after the own-account check, `404` ("Agent isn't turned off for this account.") when there's no `agent_revocation` row for that `id`.

**The page (Q484)**
- **AC-003-60**: `/admin/agents` shall show, to an account whose roles include `admin`:
  - the H1 "Agent access" and "Anyone who signs in can choose to be an Agent. Turn Agent off for an account that misuses it: the account stays a User and can't choose Agent until you turn it back on. Agents made in the sign-in service are managed there."
  - two links, "Agents" (`/admin/agents`) and "Agent turned off" (`/admin/agents?status=revoked`), the current one with `aria-current="page"`; a search form with the label "Filter by name" and a "Filter" button that puts `q` in the URL; `status`, `q` and `page` live in the URL
  - on desktop a table, on mobile a list of cards, with: for Agents, the name ("No name on record" for `null`) with AC-003-64's "Account #<id>" and "(also posts as <postsAs>)", "Agent since <date>" and a button "Turn off Agent"; for Agent turned off, the name as for Agents, "Turned off <date> by <name>" ("by a deleted account" for `null`), the reason, and a button "Turn Agent back on"
  - "Turn off Agent" opens, under that row, a form with AC-003-64's confirmation line, a required text area "Reason (only Admins see this)" (at most 500 characters, with a live count), a destructive button "Turn off Agent for <name> (Account #<id>)" and "Cancel"; focus moves to the text area, and back to the row's button on Cancel. While in flight the button is disabled and reads "Turning off…". On `204` the row leaves the list and a `role="status"` region says "Agent turned off for <name>."; on any failure a `role="alert"` region under the form shows the API's message, or "We couldn't turn off Agent. Try again." without one
  - "Turn Agent back on" sends AC-003-59's request (disabled, "Turning on…", while in flight); on `204` the row leaves the list and the status region says "<name> can choose Agent again."; on failure the alert shows the API's message, or "We couldn't turn Agent back on. Try again."
  - an empty list: "No Agents yet." or "No accounts have Agent turned off.", and with `q`, "No names match “<q>”." (`q` as React text); Previous and Next links when `total` is over 50

  Names, reasons and `q` render as React text. A signed-out visitor is sent to `/sign-in?returnTo=%2Fadmin%2Fagents`; a signed-in account without `admin` sees the H1 "Agent access" and "Only Admins can see this page." and no request is sent. For an account with `admin`, the nav (sidebar and drawer) shall show "Agent access" (`/admin/agents`, Lucide `UserCog`) right after Moderation, marked current on this page; for every other account, and signed out, the item isn't in the DOM. The text is plain, with no jokes (style guide §3: auth and account pages). The API still decides (AC-003-57).
  _Modified by CHG-078:_ the search form also has AC-003-73's "Clear filter" after "Filter" while a filter is applied.
- **AC-003-61**: `/account-type`, for an account whose `agentRevoked` is true, shall show the H1 "Your account type" and "An administrator turned off Agent for your account, so you're a User." in place of the form, as it does for the Keycloak lock (AC-003-35, AC-003-36). A `409` from saving (a revocation that landed while the page was open) shows the API's message the same way.
- **AC-003-62**: `/admin/agents` (both lists, an empty list, the open reason form with an error, and the non-Admin message) and `/account-type` in the turned-off state shall meet WCAG 2.2 AA in both themes at mobile and desktop widths: every control reachable and operable by keyboard with a visible focus ring, the table with a caption and column headers on desktop, each row's button naming the account in its accessible name ("Turn off Agent: <name>, Account #<id>", "Turn Agent back on: <name>, Account #<id>"), statuses and errors announced, targets at least 24 by 24 CSS pixels, the destructive button identified by its text and not only by color, and colors and spacing from tokens only.

**The suite (Q484)**
- **AC-003-63** (E2E, modified by CHG-057): The Playwright suite (`e2e/admin-agents.spec.ts`), at both viewports, shall create a fresh account through the local Keycloak's admin API (`e2e/keycloak-admin.ts`), sign it in, choose Agent and file a ticket (so its name is on record), then:
  - as the seeded `admin`, open `/admin/agents`, filter by the fresh account's name, press "Turn off Agent", submit with no reason and see the field's error, type a reason and submit, and see the status line and the row gone; under "Agent turned off", see the row with the reason and the Admin's name
  - in the fresh account's context, without signing in again, see `/api/me`'s `roles` lose `employee` and `agentRevoked` true, see the top bar say "User", see the turned-off message on `/account-type`, and get `409` from `POST /api/me/account-type` with `employee`
  - as the seeded `user`, see no "Agent access" nav item and the non-Admin message on `/admin/agents`, and get `403` from `GET /api/admin/agents`
  - as the seeded `admin`, press "Turn Agent back on"; in the fresh account's context, choose Agent on `/account-type` and see `employee` back in `roles`

  axe shall pass on every state in AC-003-62, in both themes at both viewports.

**Telling accounts apart (Q491)**
- **AC-003-64**: Because an account can set its display name to another account's, `/admin/agents` shall name each account so that an Admin can't confuse two accounts:
  - `GET /api/admin/agents` items (both lists) shall carry `postsAs`, the non-empty `author_name` of the account's newest ticket, reply, KB revision or appeal, only when the account has an unexpired session name and the two differ; otherwise the key is absent. `name` is unchanged (AC-003-57). Still no subject, email or search by ID (Q483)
  - each row (table and card) shall show, under the name, "Account #<id>" (`account_type.id`), and after the name, when `postsAs` is present, "(also posts as <postsAs>)"
  - the "Turn off Agent" form shall begin with "You're turning off Agent for Account #<id>: <name>." (with " (also posts as <postsAs>)" after the name when present), and its destructive button and each row's button name the ID (AC-003-60, AC-003-62)

  The E2E (AC-003-63) checks that the row shows "Account #<id>" and that the form's confirmation line names it.

**Security (CHG-047, amended by Q491)**

| STRIDE | Threat | Mitigation | Test |
|---|---|---|---|
| Spoofing | An account copies another's display name, so an Admin turns Agent off for the wrong account or can't find the one that was reported | Each row and the confirm form show the opaque "Account #<id>"; when the session name differs from the newest content's author name, both show (`postsAs`), and `q` matches either; the confirm button names the ID. A wrong revocation is still one click to undo (AC-003-59) and audited (AC-003-55) (AC-003-64) | `auth/tests/agent_access.rs`: `ac_003_64_same_named_accounts_have_different_ids`, `ac_003_64_posts_as_shows_the_content_name_when_it_differs`; `AdminAgentsPage.test.tsx`: `AC-003-64 same-named accounts show different IDs`, `AC-003-64 differing name sources show both names`, `AC-003-64 the confirm form shows the ID and both names`; `e2e/admin-agents.spec.ts`: `AC-003-63 an Admin turns Agent off and back on` |

The rest of CHG-047's threat model is in `changes/archive/CHG-047-admin-agent-access/proposal.md`.

### Modified by CHG-047

- **AC-003-7** (modified): `GET /api/me` also returns `agentRevoked` (AC-003-56).
- **AC-003-29** (modified): `account_type` also has `id` (AC-003-55); its `CHECK` and "no staff role can be stored" are unchanged.
- **AC-003-30** (modified): `effective_roles` takes whether the account has an `agent_revocation` row, and adds nothing for a chosen `employee` while it does (AC-003-56). It still never adds `moderator` or `admin` and never removes a token role.
- **AC-003-33** (modified): a fifth refusal, after the Keycloak lock: `employee` while Agent is turned off is `409` (AC-003-56).
- **AC-003-35, AC-003-36** (modified): the turned-off state replaces the form, as the lock does (AC-003-61).
- **AC-003-39** (modified): the registry adds `agent_revocation.subject` (exported, `Delete`), `agent_revocation.revoked_by_subject` (not exported, `Anonymize`), `agent_access_change.subject` (exported, `Keep`) and `agent_access_change.admin_subject` (exported, `Keep`).
- **AC-003-41** (modified): the export adds `agentAccess` (`null`, or `{ "revokedAt": … }`) and `agentAccessChanges` (`action`, `changedAt` of each change to the account), and, for an Admin, `agentAccessChangesMade` (`action`, `changedAt` of each change the account made, with no other account's `id`, name or subject). No reason is exported, and `notIncluded` adds "the reason an administrator gave for turning off Agent, and who did it". AC-003-42 is unchanged and still holds.
- **AC-003-45** (modified): erasing deletes the account's `agent_revocation` row; for a revocation the account made as an Admin, `revoked_by_subject` becomes `system:deleted` and `revoked_by_name` `''`; `agent_access_change` rows are kept (the 90-day trigger), as `account_type_change` rows are.
- **AC-003-46** (modified): `revokedBy` is also `null` for a `system:deleted` Admin.
- **AC-002-9** (modified): for an Admin the nav also lists "Agent access" (AC-003-60), a routed page.
- **AC-011-5** (modified): the Privacy Policy says an Admin can turn off Agent for an account; that the site then stores that, the reason the Admin gave, which Admin did it and when, and keeps a record of each time it's turned off or on for 90 days, even if the account is deleted; that the person isn't shown the reason and it isn't in their download; and "Anyone who signs in can choose to be an Agent" becomes "…unless an Admin has turned Agent off for their account". The retention list and the deletion list gain the matching lines.

### Test map (CHG-047)

| AC | Tests |
|---|---|
| AC-003-55 | `auth/tests/agent_access.rs`: `ac_003_55_migration_adds_id_and_tables`, `ac_003_55_agent_access_change_is_append_only`, `ac_003_55_changes_older_than_90_days_are_deleted` |
| AC-003-56 | `auth/tests/mod.rs`: `ac_003_56_effective_roles_skips_only_a_chosen_employee`; `auth/tests/agent_access.rs`: `ac_003_56_revocation_applies_to_every_session_next_request`, `ac_003_56_a_token_employee_keeps_employee_when_revoked`, `ac_003_56_me_reports_agent_revoked`, `ac_003_56_choosing_agent_while_revoked_is_409` |
| AC-003-57 | `auth/tests/agent_access.rs`: `ac_003_57_only_admins_list_agents`, `ac_003_57_lists_agents_newest_first_without_the_admin`, `ac_003_57_lists_revoked_with_reason_and_admin`, `ac_003_57_name_falls_back_from_session_to_content`, `ac_003_57_q_matches_names_literally`, `ac_003_57_query_validation`, `ac_003_57_items_carry_no_subject_or_email` |
| AC-003-58 | `auth/tests/agent_access.rs`: `ac_003_58_only_admins_revoke`, `ac_003_58_cross_site_origin_is_403`, `ac_003_58_form_content_type_is_415`, `ac_003_58_body_validation`, `ac_003_58_own_account_is_409`, `ac_003_58_unknown_id_is_404`, `ac_003_58_already_revoked_is_409`, `ac_003_58_revoke_sets_user_and_records_one_change_and_one_log_line`, `ac_003_58_revoke_doesnt_count_toward_the_daily_limit`, `ac_003_58_revoke_and_switch_race_ends_revoked`, `ac_003_58_revoke_racing_erasure_leaves_no_revocation`, `ac_003_58_revoke_racing_the_admins_erasure_leaves_no_revoked_by` (Q497, #142) |
| AC-003-59 | `auth/tests/agent_access.rs`: `ac_003_59_only_admins_restore`, `ac_003_59_not_revoked_is_404`, `ac_003_59_restore_lets_the_account_choose_agent_again` |
| AC-003-60 | `AdminAgentsPage.test.tsx`: `AC-003-60 lists Agents and turned-off accounts`, `AC-003-60 the reason form validates, sends and moves focus`, `AC-003-60 a failure shows the alert and keeps the form`, `AC-003-60 turn back on removes the row`, `AC-003-60 filter and paging live in the URL`, `AC-003-60 renders names, reasons and q as text`, `AC-003-60 a non-Admin sees the message and nothing is sent`, `AC-003-60 signed out goes to sign-in`; `lib/admin-api.test.ts`: `AC-003-60 requests and bodies`; `AppShell.test.tsx`: `AC-003-60 Agent access shows only for admin, after Moderation` |
| AC-003-61 | `AccountTypePage.test.tsx`: `AC-003-61 the turned-off state replaces the form`, `AC-003-61 a 409 on save shows the message`; `lib/auth-api.test.ts`: `AC-003-61 parses agentRevoked` |
| AC-003-62 | `AdminAgentsPage.test.tsx`: `AC-003-62 has no axe violations` and `AccountTypePage.test.tsx`: `AC-003-62 the turned-off state has no axe violations` (both themes, desktop true and false) |
| AC-003-63 | `e2e/admin-agents.spec.ts`: `AC-003-63 an Admin turns Agent off and back on` (with axe in both themes, and AC-003-64's ID on the row and in the form) |
| AC-003-64 | `auth/tests/agent_access.rs`: `ac_003_64_same_named_accounts_have_different_ids`, `ac_003_64_posts_as_shows_the_content_name_when_it_differs`; `AdminAgentsPage.test.tsx`: `AC-003-64 same-named accounts show different IDs`, `AC-003-64 differing name sources show both names`, `AC-003-64 the confirm form shows the ID and both names`; `e2e/admin-agents.spec.ts`: `AC-003-63 an Admin turns Agent off and back on` |
| AC-003-7, AC-003-29, AC-003-30, AC-003-33 | the existing `ac_003_7_*`, `ac_003_29_*`, `ac_003_30_*` and `ac_003_33_*` tests, unchanged; the AC-003-56 tests |
| AC-003-35, AC-003-36 | the existing `AC-003-35 *` and `AC-003-36 *` tests, unchanged; the AC-003-61 tests |
| AC-003-39, AC-003-41, AC-003-45, AC-003-46 | `auth/tests/account.rs`: `ac_003_39_registry_matches_every_subject_column` (now with the four columns), `ac_003_41_export_has_agent_access_without_reason_or_admin`, `ac_003_45_erase_removes_agent_revocation_and_anonymizes_revoked_by`, `ac_003_46_deleted_admin_has_no_revoked_by_name` |
| AC-002-9 | `AppShell.test.tsx`: the AC-003-60 nav test; the existing AC-002-9 tests, unchanged |
| AC-011-5 | `lib/legal-content.test.ts`: `AC-011-5 the Privacy Policy says an Admin can turn off Agent and what's kept` |

**Implementation (CHG-047):** migration `apps/api/migrations/20261220000001_agent_access.sql`; `apps/api/src/auth/agent_access.rs` (the three routes); `auth.rs` (`CurrentUser::can_manage_agents`, `agent_revoked`, the session query reads the revocation); `auth/account_type.rs` (`effective_roles(token, chosen, revoked)`, the `409`, re-checked under the advisory lock); `account/registry.rs`, `erase.rs`, `export.rs`. Web: `pages/AdminAgentsPage.tsx`, `lib/admin-api.ts`, `App.tsx`, `components/app/AppShell.tsx`, `lib/auth-api.ts`, `pages/AccountTypePage.tsx`, `lib/legal-content.ts`; E2E `e2e/admin-agents.spec.ts`.

## Modified by CHG-050

- **AC-003-41** (modified): the export adds `ticketStateChanges`, the changes the account made (`ticketNumber`, `from`, `to`, `role`, `at`). Changes others made on the account's tickets aren't exported; `notIncluded`'s line reads "Other people's replies, edits and state changes, even on your own tickets and articles. Read them on the site." Test: `auth/tests/account.rs`: `ac_003_41_export_lists_state_changes_made`.
- **AC-003-45** (modified): erasure sets `actor_subject` to `system:deleted` and `actor_name` to `''` on the account's state changes. The rows stay. Test: `ac_003_45_erasure_anonymizes_state_change_actors`.
- **AC-003-46** (modified): `actorName` is `null` for a `system:deleted` actor, for every reader. Test: `ac_003_46_deleted_actor_has_no_name`.

## Modified by CHG-051

- **AC-003-41** (modified): the export adds `notificationReads`, the account's `notification_read` rows (`id` as `<kind>:<item id>`, `readAt`). The notifications themselves aren't exported. `notIncluded` adds "Your notifications, which are worked out from your tickets and from other people's replies and changes. Read them on the site." Test: `ac_003_41_export_lists_notification_reads`.
- **AC-003-45** (modified): erasure deletes the account's `notification_read` rows. Test: `ac_003_45_erasure_deletes_notification_reads`.


## The account menu and Settings (CHG-057)

Archived in `changes/archive/CHG-057-account-menu-and-settings/`.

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
- **AC-003-67**: `/settings` shall be a route with no nav item. Signed out, it shall redirect to `/sign-in?returnTo=%2Fsettings` (replacing the history entry), and while `GET /api/me` is pending show "Checking your sign-in…", as `/account` does (the same `SignedIn` wrapper). Signed in, it shall show the H1 "Settings" and three sections (modified by CHG-072):
  - **Theme** (H2): "Choose how Human Help Desk looks on this device. Your choice stays in this browser and isn't sent to us." Then a `fieldset` (legend "Theme", visually hidden, since the H2 says it) of three native radio buttons, each label a 44 px target: "Match my device", "Light" and "Dark". The checked one is `themeChoice()` (AC-002-28 as modified). Choosing one applies it at once through `setThemeChoice` (there's no Save button: nothing is submitted) and says, in a polite live region, "Theme set to match your device.", "Theme set to Light." or "Theme set to Dark." Arrow keys move between the options as in any radio group, and each one applies as it's checked. It follows a change made with the "Dark theme" toggle or in another tab at once.
  - **Keyboard shortcuts** (H2): the "/" shortcut's switch (AC-003-69, CHG-072).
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

- **AC-003-69**: The Settings page (AC-003-67) shall have a **Keyboard shortcuts** (H2) section between Theme and Account type: "Press / to open search from any page, unless you're typing in a field. Ctrl K (⌘ K on Apple devices) always opens it too. Your choice stays in this browser and isn't sent to us." Then one native checkbox, its label "Open search with /" a 44 px target styled as the Theme options are, checked while the shortcut is on (`useSlashShortcut`, AC-002-61). Changing it applies at once through `setSlashShortcut` (no Save button) and follows a change made in the palette or in another tab at once. The checkbox's own checked state is what a screen reader hears, so there's no separate announcement. Tokens only, axe-clean in both themes at both widths; the page still sends no request of its own. (Added by CHG-072.)

### Modified by CHG-057

- **AC-003-10** (modified): While signed in, the top bar shall show the avatar (AC-003-65), and the account's display name, role and "Sign out" control are in its menu (AC-003-66). The role keeps its link to `/account-type`, its text and its accessible name "Account type: <label>. Change it."; the "Your account: <name>" link is replaced by the menu's "Your account" item and the avatar's name "Account menu: <name>". Signing out returns the visitor where it does today (AC-003-8).
- **AC-003-12** (modified): the E2E checks the top bar after sign-in by opening the account menu (`openAccountMenu`) and seeing the name and the role link there, and signs out with the menu's "Sign out". Everything else is unchanged.
- **AC-003-35** (modified): with no type chosen, the intro reads "You can change this later from the account menu in the top bar." Every other line of `/account-type` is unchanged.
- **AC-003-38** (modified): the E2E reaches the top bar's account type through `openAccountMenu` ("from the account menu's account type, change back to User"). Its steps are otherwise unchanged.
- **AC-003-63** (modified): the E2E sees the top bar say "User" by opening the account menu in the fresh account's context. Its steps are otherwise unchanged.

### Design (CHG-057)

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

### Security (CHG-057)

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

### Test map (CHG-057)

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

**Implementation (CHG-057):** web only. `apps/web/src/components/app/AccountMenu.tsx` (`AccountMenu`, `initials`; the initials are drawn over the avatar button, not inside it, so axe's label-in-name rule holds); `components/app/AppShell.tsx` (`Account` renders `AccountMenu` signed in); `pages/SettingsPage.tsx`; `App.tsx` (the `/settings` route); `pages/AccountPages.tsx` (exports `SignedIn`); `lib/theme.ts` (`ThemeChoice`, `themeChoice`, `setThemeChoice`, `useThemeChoice`); `pages/AccountTypePage.tsx` (the intro line). E2E: `e2e/account-menu.ts` (`openAccountMenu`), `e2e/account-menu.spec.ts`, and `sign-in`, `account-type`, `admin-agents`, `tickets` and `ticket-replies` specs through `openAccountMenu`.

## Modified by CHG-056

- **AC-003-41** (modified): the export adds `ticketAssignmentChanges`, the assignment changes the account made (`ticketNumber`, `action`, `at`), and `assignedTickets`, the numbers of the tickets assigned to it now. `notIncluded`'s line becomes "Other people's replies, edits, state changes and assignee changes, even on your own tickets and articles. Read them on the site."
- **AC-003-45** (modified): erasure, in order: locks the tickets assigned to the account (`SELECT … FOR UPDATE`, by number, so a concurrent take that wins a row lock first is seen and that ticket is skipped); inserts a `release` change with actor `system:deleted`, name `''` and time `greatest(clock_timestamp(), <that ticket's latest assignment change time>)` on every ticket assigned to the account; clears those tickets' assignee; and sets `actor_subject` to `system:deleted` and `actor_name` to `''` on the account's assignment changes. Each ticket's history keeps its shape and ends unassigned.
- **AC-003-46** (modified): an assignment change's `actorName` is `null` for a `system:deleted` actor, for every reader.

## Modified by CHG-058

- **AC-003-41** (modified): `notIncluded`'s notifications line becomes "Your notifications, which are worked out from your tickets, the tickets assigned to you, and other people's replies and changes. Read them on the site." `ticketAssignmentChanges` stays the changes the account made, without `from_subject`: who held a ticket before you took it over is someone else's data.
- **AC-003-45** (modified): erasure also sets `from_subject` to `system:deleted` wherever it's the account's subject, after the CHG-056 steps. Each row keeps its shape, and the erased account's `assignment` items go with its feed.

## Modified by CHG-061

Moderation edits (SPEC-009, `changes/archive/CHG-061-moderation-edit/`).

- **AC-003-41** (modified): each exported ticket and reply carries `moderatorEdit`, read from its `moderation_edit` row (so it's there even after a restore): `null` when there's none, otherwise `{ reason, editedAt, original, restoredAt }`, where `original` is the kept original text, or `null` once deleted or restored (`restoredAt` says which). The Moderator's name and note aren't exported (`notIncluded`'s "Moderators' names and notes on your content." stays true). Each exported appeal carries `on`. A Moderator's own edits are already in `moderatorDecisions` as `edit_approve` rows with their notes; the original text, someone else's words, isn't in the Moderator's export.
- **AC-003-45** (modified): erasure, before the anonymizing steps, clears the original text of every edit of the account's tickets and replies (`moderation_edit.purged`: `''` and `original_purged_at = now()`), and, with the other anonymizing steps, sets `moderator_subject = 'system:deleted'` and `moderator_name = ''` on the edits the account made as a Moderator (`moderation_edit.anonymized`). The existing steps already withdraw an open appeal of an edit and clear `appeal_open` (they join on the appeal, whatever its kind), and delete appeal reasons.

| AC | Tests |
|---|---|
| AC-003-41 | `moderation/tests/edits.rs`: `ac_003_41_export_carries_moderator_edit_and_appeal_on` (the edit's reason, time and original, `restoredAt` `null`, the appeal's `on`, no Moderator name, `null` for an unedited ticket) |
| AC-003-45 | `moderation/tests/edits.rs`: `ac_003_45_erasure_clears_edit_originals_and_anonymizes_a_moderators_edits` |

**Implementation (CHG-061):** `apps/api/src/account/export.rs` (`moderator_edit`, the appeal's `on`), `account/erase.rs` (`moderation_edit.purged`, `moderation_edit.anonymized`), `account/registry.rs`.

## Modified by CHG-072

Archived in `changes/archive/CHG-072-slash-search-shortcut/`. Decision Q635. Added AC-003-69 (the Settings page's "Keyboard shortcuts" section, the "/" shortcut's off switch; SPEC-002, AC-002-60 to AC-002-63) and modified AC-003-67 in place (three sections). Tests: `pages/SettingsPage.test.tsx`: `AC-003-69 shows the Keyboard shortcuts section between Theme and Account type`, `AC-003-69 the checkbox follows the stored state`, `AC-003-69 changing it applies at once`, `AC-003-69 follows the palette and another tab`, `AC-003-69 has no axe violations`; `e2e/slash-shortcut.spec.ts`: `AC-002-63 Settings turns it off and on`, `AC-002-63 axe on Settings and the palette with the shortcut action, in both themes`. CHG-057's `AC-003-67` tests and `e2e/account-menu.spec.ts` pass unchanged. **Implementation (CHG-072):** `apps/web/src/pages/SettingsPage.tsx` (a native checkbox bound to `useSlashShortcut()` and `setSlashShortcut`).

## The sidebar's identity (CHG-074)

Archived in `changes/archive/CHG-074-sidebar-identity/`. Decisions Q649 to Q653. Web only: no route, request, field, stored value or Privacy Policy change.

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

**Design notes**
- **A link to the account, not a second menu (Q650).** The avatar already opens the account menu; the identity says who's signed in and takes you to `/account` in one tab stop.
- **Desktop only (Q650).** Below 1280 px the top bar holds the avatar and the drawer's foot the theme toggle (AC-002-31).
- **The menu's words, the menu's rule (Q650).** `initials` (`AccountMenu.tsx`) and `roleLabel` (`lib/auth-api.ts`), so the sidebar and the menu can't disagree.
- **No new request (Q651).** `Sidebar` reads `useMe()` once and passes it to `NavList` and `SidebarIdentity`; the drawer, which mounts only when opened, reads its own as before.
- **How the name is built (build note).** "Your account: " is `sr-only`. The ", " is an inline, transparent (`opacity-0`, `select-none`) comma at the end of the name's line, not `sr-only`: an `sr-only` span is absolutely positioned, which the accessible-name algorithm treats as a block, so browsers read "Test Moderator , Moderator". An `aria-label` was tried and fails axe's `label-content-name-mismatch`. While `/account` is shown the role label takes `sidebar-accent-foreground`, the current nav item's text color, rather than `muted-foreground` on the accent background.

**Security** (`trust-boundary: true`, SPEC-003's)

| STRIDE | Threat | Mitigation | Test |
|---|---|---|---|
| Information disclosure | The sidebar shows account details to a shoulder-surfer or screen share, or another account's | Only the display name and the role label, as the top bar showed before CHG-057 and the menu shows now; never the email (Q545); only the session's own account, from `useMe()`, and nothing signed out or while pending (AC-003-70) | `SidebarIdentity.test.tsx`: `AC-003-70 shows the name and role, never the email`; `AppShell.test.tsx`: `AC-003-70 nothing signed out or while pending`; `e2e/sidebar-identity.spec.ts`: `AC-003-72 signed out there's no identity` |
| Spoofing | A display name crafted to look like a role, another account or markup ("Admin", `<b>`) misleads | The name is React text, never HTML; the role comes from `roles` through `roleLabel`, never from the name, and sits on its own line in its own style (AC-003-70) | `SidebarIdentity.test.tsx`: `AC-003-70 renders a name with markup as text`, `AC-003-70 the role comes from roles, not the name` |
| Elevation of privilege | The label shows a role the account doesn't have | The label is `roleLabel(me.roles)`, the effective roles `GET /api/me` returns (AC-003-30), and follows a change at once (AC-003-71); every page still checks roles on the server | `SidebarIdentity.test.tsx`: `AC-003-70 shows the highest role's label`; `AppShell.test.tsx`: `AC-003-71 the label follows an account type change`; `e2e/sidebar-identity.spec.ts`: `AC-003-72 the label follows an account type change` |
| Denial of service | The identity adds a request per page or covers the nav on a short window | One `useMe()` for the sidebar, so the request count is unchanged; the sidebar scrolls (AC-003-70, AC-003-71) | `AppShell.test.tsx`: `AC-003-71 the sidebar sends no more GET /api/me than before` |
| Tampering, Repudiation | None: nothing is written, sent or stored | No change | None needed |

**Test map**

| AC | Tests |
|---|---|
| AC-003-70 | `components/app/SidebarIdentity.test.tsx`: `AC-003-70 links to your account with the name and role`, `AC-003-70 shows the name and role, never the email`, `AC-003-70 shows the highest role's label for …` (×5), `AC-003-70 the role comes from roles, not the name`, `AC-003-70 renders a name with markup as text`, `AC-003-70 a long name wraps, it is not cut`, `AC-003-70 falls back to the icon with no letters`, `AC-003-70 is current on /account only`, `AC-003-70 has no axe violations in either theme`; `components/app/AppShell.test.tsx`: `AC-003-70 sits at the sidebar's foot after the nav`, `AC-003-70 nothing signed out or while pending`, `AC-003-70 not in the drawer`; `e2e/sidebar-identity.spec.ts`: `AC-003-72 the identity links to your account` |
| AC-003-71 | `components/app/AppShell.test.tsx`: `AC-003-71 the sidebar sends no more GET /api/me than before`, `AC-003-71 the label follows an account type change`; `e2e/sidebar-identity.spec.ts`: `AC-003-72 the label follows an account type change` |
| AC-003-72 | `e2e/sidebar-identity.spec.ts`: `AC-003-72 signed out there's no identity`, `AC-003-72 the identity links to your account`, `AC-003-72 the label follows an account type change` (desktop), `AC-003-72 no identity at mobile width` (mobile), with axe in both themes |

Existing tests scoped (they found the name twice once the sidebar showed it): `AppShell.test.tsx` `AC-003-60 Agent access shows only for admin, after Moderation` and `AC-009-14: no Moderation item for …` now wait for "Bot" in the `banner`. No E2E needed a change.

**Implementation (CHG-074):** `apps/web/src/components/app/SidebarIdentity.tsx` (the link), `components/app/AppShell.tsx` (`Sidebar`: one `useMe()` for `NavList` and `SidebarIdentity`; the `aside` has `overflow-y-auto`; `NavList` takes `me` as a prop, and `NavDrawer` reads its own); `apps/web/src/test/inline-spans.ts` (a test-only sheet that draws spans inline and flex items as blocks, so jsdom's accessible names match a browser's).

## Clear filter on Agent access (CHG-078)

Archived in `changes/archive/CHG-078-agent-access-clear-filter/`. Decisions Q678 to Q682. Web only: no route, parameter, field, request kind, stored value or Privacy Policy change. `trust-boundary: true` (SPEC-003's, unchanged).

**The button (Q679, Q680)**
- **AC-003-73**: While a name filter is applied, `/admin/agents` (both lists) shall show a "Clear filter" button in the search form, right after "Filter". A filter is applied when the page's `q`, as it reads it from the URL (trimmed, at most 100 characters, AC-003-60), isn't empty: `?q=%20%20` doesn't count, and text typed in the field but not yet applied with "Filter" doesn't count. With no filter applied the button isn't rendered (not disabled). It shows whatever the list is doing: loading, an error, rows, or the empty line. It's a native `button` with `type="button"` (it sits in the `role="search"` form and must not submit it), the `ghost` variant, its visible text "Clear filter" as its name, and at least 24×24 px (WCAG 2.5.8). Pressing it shall:
  - make the URL the current list only: `q` and `page` go, `status` stays (`/admin/agents`, or `/admin/agents?status=revoked`). It's a new history entry, as "Filter" is, so Back brings the filter back
  - empty the field, text typed but not yet applied included
  - load the list once through the existing request, with no `q` and no `page`; a reason form that was open closes, as it does for any list load (AC-003-60)
  - move focus to the "Filter by name" field, since the button itself goes away

  The empty lines and the status region are unchanged; nothing extra is announced. At 390 px the form wraps (field, "Filter", "Clear filter") with no horizontal scroll. Tokens only; axe-clean in both themes at both widths.

**The suite (Q681)**
- **AC-003-74** (E2E): The Playwright suite (`e2e/admin-agents-clear-filter.spec.ts`), at both viewports, signed in as the seeded `admin`, shall:
  - open `/admin/agents?q=no-account-has-this-name`, see "No names match “no-account-has-this-name”." and the "Clear filter" button (`exact: true`); run axe (the AC-002-2 tags) in both themes; press it; see the URL become `/admin/agents`, the field empty and focused, the last `GET /api/admin/agents` request without `q`, no "No names match" line, and no "Clear filter"; go Back and see the URL, the field's text and the empty line again
  - open `/admin/agents?status=revoked&q=no-account-has-this-name&page=2`, press "Clear filter", and see the URL become `/admin/agents?status=revoked` with "Agent turned off" still marked current (`aria-current="page"`)
  - at 390 px (the mobile project), with the button shown, see no horizontal scroll

  Axe runs in this file, not `e2e/a11y.spec.ts` (Q451). The spec filters by a name no account has and changes nothing.

### Modified by CHG-078
- **AC-003-60** (modified): the search form also has AC-003-73's "Clear filter" after "Filter" while a filter is applied. The field, "Filter", the lists and the empty lines are unchanged.

### Design (CHG-078)
- **What it clears (Q679).** The name filter and the page, not the list (`status`): the two links are navigation. `page` goes back to 1, as "Filter" already does.
- **When it shows (Q679).** Only while the page applies a filter, read from the same `readParams` value it sends, so it can't appear for a value the page ignored (whitespace) or miss one it applied. Typed, unapplied text doesn't show it.
- **Where (Q680).** In the form only, not also in the empty line: the form sits directly above the list, and two identical buttons two lines apart would repeat themselves to screen readers. `ghost`, quieter than "Filter" (`secondary`).
- **Focus (Q680).** The button goes away once nothing is applied, so focus moves to the field, the nearest control that stays, where the next reported name is typed.
- **One request, one history entry (Q680).** One `navigate`; the list effect runs once for the new key. Nothing is stored; the URL is still the only state.

### Security (CHG-078)

| STRIDE | Threat | Mitigation | Test |
|---|---|---|---|
| Elevation of privilege | The button, or the list it loads, reaches a reader without `admin` | It's rendered only inside `AgentAccess`, which renders only for `admin` (AC-003-60); the request is the existing one, and the API still answers `403` without `can_manage_agents()` (AC-003-57) | `AdminAgentsPage.test.tsx`: `AC-003-60 a non-Admin sees the message and nothing is sent` (now also: no "Clear filter") |
| Tampering | A crafted URL makes the button appear with nothing to clear, keeps a value after a press, or renders markup | The button reads the parsed `q` (trimmed and capped); the new URL is built by `href` and `agentsQuery` from fixed values; `q` still renders as React text (AC-003-60) | `AC-003-73 whitespace and typed text don't show the button`, `AC-003-73 clearing keeps the list and drops q and page`, `AC-003-60 renders names, reasons and q as text` |
| Denial of service | A press sends more than one list request | One `navigate`, one URL change, one effect run | `AC-003-73 one press loads the list once` |
| Spoofing, Repudiation, Information disclosure | None: nothing is written, and the cleared list is the one the Admin gets from the nav link | No change | None needed |

### Test map (CHG-078)

| AC | Tests |
|---|---|
| AC-003-73 | `apps/web/src/pages/AdminAgentsPage.test.tsx`: `AC-003-73 no button without a filter`, `AC-003-73 whitespace and typed text don't show the button`, `AC-003-73 a filter shows the button on both lists` (rows, empty line, loading, error), `AC-003-73 the button follows Filter and doesn't submit`, `AC-003-73 clearing keeps the list and drops q and page`, `AC-003-73 clearing empties typed text`, `AC-003-73 one press loads the list once`, `AC-003-73 clearing closes an open reason form`, `AC-003-73 focus moves to the field`, `AC-003-73 Back restores the filter`, `AC-003-73 has no axe violations with the button shown` (both themes, desktop and mobile); `e2e/admin-agents-clear-filter.spec.ts`: the AC-003-74 tests |
| AC-003-74 | `apps/web/e2e/admin-agents-clear-filter.spec.ts`: `AC-003-74 clear a filtered empty list` (axe in both themes), `AC-003-74 clearing keeps the turned-off list`, `AC-003-74 no horizontal scroll at 390 px with the button` |
| AC-003-60 | the AC-003-73 tests; the existing `AC-003-60` tests, unchanged and passing (`a non-Admin sees the message and nothing is sent` gains one assertion: no "Clear filter") |

Existing tests: none changed. `e2e/admin-agents.spec.ts` presses "Filter" only while no filter is applied, so its substring match still finds one button.

**Implementation (CHG-078):** `apps/web/src/pages/AdminAgentsPage.tsx` (`AgentAccess`: a ref on the field, `clearFilter`, and the button after "Filter" while `q` is applied).

**Left out (Q682):** a second "Clear filter" in the empty line; clearing the list (`status`); filtering by account ID, email or subject; more filters, sorting, chips or a saved view; a keyboard shortcut; announcing "Filter cleared"; "Clear filter" on other pages. Each is its own change.
