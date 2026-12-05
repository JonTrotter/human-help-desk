# CHG-033: Account deletion and data export

- Spec: SPEC-003 (Identity and sign-in), `trust-boundary: true` (this change ends accounts, re-authenticates people and hands out everything stored about them). Adds AC-003-39 to AC-003-54. Modifies AC-003-3, AC-003-4, AC-003-6, AC-003-7, AC-003-10 and AC-003-11 in SPEC-003, AC-009-30 in SPEC-009 (Moderation), because rows left by a deleted account show no name to anyone, and AC-011-5 and AC-011-6 in SPEC-011 (Legal), because the Privacy Policy says today that neither deletion nor a copy of your data exists (Q270), and the Terms promise a licence "for as long as the site runs".
- Status: implemented (AC-003-54, the E2E suite, is outstanding; see the PR). Touches no gated path (no `infra/`, no `.github/`, no IAM or secrets config, no Keycloak realm), so the proposal and the build PR merge themselves once their checks pass.
- Depends on: CHG-006 (sign-in), CHG-026 (rejected text retention, whose purge this change reuses), CHG-027 (appeals) and CHG-032 (account type), all merged. **Independent of CHG-030** (AWS stack, proposal merged, not built) and **CHG-031** (production sign-in, proposal merged, not built): it needs no Keycloak change, runs and is tested on the local realm as it is, and works the same under CHG-031's production realm. "Keycloak, locally and in production" below says how the Keycloak account goes in each place.
- Decisions: Q184 (the API is the OIDC client; sessions in Postgres), Q228 and Q281 (moderation records are kept; rejected text is deleted in place), Q240 (chat retention, the 400-day ledger), Q258 and Q378 (who sees author names), Q266 and Q270 (the Privacy Policy changes with the code and promises only what it does), Q269 (no contact route before launch), Q290 (the edge's one rule on `POST /api/*`), Q304 (backups, CHG-030), Q313 to Q319 (appeals), Q355 and Q364 (the admin console is reached only through SSM port forwarding), Q362 and Q363 (accounts come from GitHub and Google; staff use passkeys), Q369 (deletion and export left out of CHG-031), Q372 and Q376 (the app holds no Keycloak admin credential; the account type record), and Q380 to Q392 (this change).

## Why
Q369 left account deletion and data export out of CHG-031, and the Privacy Policy says "You can't yet delete your account, tickets, or replies, or get a copy of your data, and there's no way to request either yet." That's acceptable for a local demonstration and not for a public site (Q286): once anyone with a GitHub or Google account can sign in, a person must be able to get a copy of what the site stores about them and to delete their account, without writing to anyone (there's no contact route yet, Q269).

This change adds both. It decides what an export contains, what deletion does to every table that holds an account ID, how the Keycloak account goes without giving the app a Keycloak admin credential, and how the person proves it's really them before anything is deleted.

**Trust boundary.** Deletion is irreversible and export hands over everything at once, so both are worth more to an attacker than any other route. Deletion also ends an identity the rest of the app trusts (`author_subject`, `moderator_subject`), so the rows it leaves behind must never be claimable by anyone.

## What changes and what doesn't
- **New:** `POST /api/me/export` and `POST /api/me/deletion`; a `reauth` option on `GET /api/auth/login`; tables `account_deletion` and `account_export`; a column `auth_session.authenticated_at` and `auth_login.reauth`; one module `apps/api/src/account/` (registry, export, erase, deletion route, CLI); two CLI subcommands of the API binary, `hhd-api account-deletions list` and `hhd-api account-deletions complete <id>`; pages `/account`, `/account/delete` and `/account/deleted`; a runbook `docs/account-deletion.md`; an `account` E2E suite.
- **Changed:** the callback stores when the person last authenticated and refuses a session to an account whose deletion is under way; `GET /api/me` says whether the sign-in is recent; the top bar's display name links to `/account`; the Sign in page has a "being deleted" error; every reader gets no name on a deleted account's rows; the Privacy Policy and the Terms of Use.
- **Unchanged:** Keycloak. Neither realm changes (CHG-031's AC-003-19 keeps Keycloak's own `delete_account` action off). The app holds no Keycloak admin credential and calls no Keycloak admin endpoint (AC-003-29). `compose.yaml` and CI workflows are unchanged.

## Delta (ADDED: SPEC-003 Identity and sign-in)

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
- **AC-003-46**: For a row whose `author_subject` or `moderator_subject` is `system:deleted`, every API shall return no name to any reader, Moderators and Admins included: `authorName` is `null` on tickets, replies, the moderation queue and appeals, and on KB revision history; `reviewedBy` and an appeal's original Moderator name are `null`. No reader is ever that row's author: `shows_author_name`, the reply query's author test and `canReply`'s author test are false for it. The web already renders a `null` name without a placeholder (AC-006-45, AC-001-53, AC-001-55).

**Finishing in Keycloak (Q381, Q387)**
- **AC-003-47**: While an account has an open `account_deletion` row, the callback (AC-003-4) shall verify the ID token as usual and then create no session and redirect to `/sign-in?error=deleted`, logging the reason `account deletion pending` without the subject. It shall likewise refuse, with `/sign-in?error=1`, any ID token whose `sub` starts with `system:`, so no identity can ever claim `system:deleted` or the seed's `system:seed`. A partial unique index shall allow at most one open `account_deletion` row per subject.
- **AC-003-48**: The API binary shall take two subcommands, run by an Admin inside the app's container and never reachable over HTTP:
  - `hhd-api account-deletions list` prints one line per open request, oldest first: `id`, `requested_at`, days waiting and `subject` (the account's Keycloak user ID, which the Admin needs to find it), and exits `0`
  - `hhd-api account-deletions complete <id>`, in one transaction under the account's advisory lock: runs AC-003-45's erase for the request's subject again (catching anything a request already in flight wrote after the first erase), sets `completed_at = now()` and `subject = NULL`, deletes completed rows whose `completed_at` is over 90 days old, prints the per-table counts, and exits `0`. An unknown or already completed `id` exits non-zero with a message and changes nothing.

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
- **AC-003-52**: `/account/deleted` shall show, signed out, the H1 "Your account is deleted", "We’ve deleted your data. Published tickets, replies, and Knowledge Base edits stay on the site without your name. Your sign-in details are removed within 30 days.", and, when navigation state holds an `endSessionUrl`, a primary button "Finish signing out" that goes there (Keycloak then returns to Home, AC-003-8); otherwise a link "Go to Home".
- **AC-003-53**: `/account`, `/account/delete` (both states), `/account/deleted` and `/sign-in?error=deleted` shall meet WCAG 2.2 AA in both themes at mobile and desktop widths: keyboard operable with a visible focus ring, every status and error announced (`role="status"` or `role="alert"`), targets at least 24 by 24 CSS pixels, the destructive button identified by its text and not only by color, and colors and spacing from tokens only.
- **AC-003-54** (E2E): The Playwright suite shall create a fresh account through the local Keycloak's admin API (CHG-032's `e2e/keycloak-admin.ts`), sign in, choose User, file a ticket and send a chat message, then:
  - from `/account`, download the data, parse it, and find the ticket's summary, the chat message and the account's email, and none of the seeded accounts' names or emails
  - open `/account/delete`, see the sign-in-again state, sign in again through Keycloak's form (which `prompt=login` shows even with a live Keycloak session), type the phrase, delete, land on `/account/deleted`, finish signing out, and see `/api/me` return `401`
  - sign in again through Keycloak's form and land on `/sign-in?error=deleted`; as the seeded `moderator`, open the ticket and see no author name
  - play the Admin: delete the Keycloak user through the admin API, run `docker compose exec -T app /app/hhd-api account-deletions list` and `complete <id>`, and see the request gone from the list
  - as the seeded `moderator`, see on `/account` the staff message and no delete link, and get `409` from `POST /api/me/deletion` (the staff check runs before the recent-sign-in check)

  axe shall pass on every page in AC-003-53, in both themes at both viewports.

## Delta (MODIFIED: SPEC-003 Identity and sign-in)
- **AC-003-3** (modified): `GET /api/auth/login` also accepts `reauth=1` (AC-003-43). Any other value of `reauth` is ignored.
- **AC-003-4** (modified): the callback also stores `auth_time` as `authenticated_at` (AC-003-43) and, after verifying the ID token, refuses as AC-003-47 says. The redirect steps are otherwise unchanged.
- **AC-003-6** (modified): a session also stores `authenticated_at`; it is never sent to the browser except as `GET /api/me`'s `signedInRecently` and the export's `authenticatedAt`.
- **AC-003-7** (modified): `GET /api/me` also returns `signedInRecently` (AC-003-43's rule).
- **AC-003-10** (modified): the account's display name in the top bar is a link to `/account`, with the accessible name "Your account: <name>".
- **AC-003-11** (modified): with `error=deleted`, `/sign-in` shows "This account is being deleted" and "You deleted this account. Its sign-in details are removed within 30 days. After that, you can sign in again to start a new account.", with a link to Home and no "Try again" button.

## Delta (MODIFIED: SPEC-009 Moderation)
- **AC-009-30** (modified): `shows_author_name(viewer, author_subject)` is false for every viewer when `author_subject` is `system:deleted` (AC-003-46). `can_read` is unchanged: a deleted account's published items stay readable by everyone who could read them before.

## Delta (MODIFIED: SPEC-011 Legal)
- **AC-011-5** (modified): the Privacy Policy says how to download your data and what's in it, how to delete your account and exactly what deletion does and keeps, that the sign-in account is removed within 30 days, and what's recorded about exports and deletion requests (the text below). Its `updated` date becomes the build's date.
- **AC-011-6** (modified): the Terms of Use say you can delete your account, and that published content stays without your name (the text below). Its `updated` date becomes the build's date.

### Legal text
In `apps/web/src/lib/legal-content.ts`, on top of whatever CHG-031 has changed by then. Strings follow AC-011-8 (no `!`, `<`, `>`, straight double quotes or ellipses; curly apostrophes). "Your account" is a typed internal link to `/account`.

**Privacy Policy** (`privacy`):
- `summary`, new last bullet: "You can download your data or delete your account at any time, from Your account."
- `what-we-store`, new last paragraph: "When you download your data, we record when, for an hour, to limit how often it can be done. When you delete your account, we keep a record of the request with your account ID until your sign-in details are removed, and then without your account ID for 90 days."
- `retention`, the bullet "Your account type: for as long as the site runs. The record of each change: 90 days." becomes "Your account type: until you delete your account. The record of each change: 90 days, even if you delete your account."
- `retention`, new bullet after it: "Records of downloads of your data: 1 hour."
- `your-choices`, the paragraph "You can’t yet delete your account, tickets, or replies, or get a copy of your data, and there’s no way to request either yet." is replaced by:
  - p: "You can download a copy of your data from Your account, as a JSON file: your account details, sessions, account type changes, tickets, replies, appeals, Knowledge Base edits, chat, and chat usage records, with the result of each moderation check and decision on your content. It doesn’t include other people’s replies or edits, or Moderators’ names and notes."
  - p: "You can delete your account from Your account. You sign in again first. Then:"
  - ul:
    - "Your chat, your account type, your drafts, and your tickets, replies, and Knowledge Base edits that haven’t been published are deleted at once."
    - "Rejected and taken-down content has its text deleted at once. Open appeals are withdrawn, and the reasons you gave in appeals are deleted."
    - "Published tickets, replies, and Knowledge Base edits stay on the site, because other people’s replies and edits build on them, but your name and account ID are removed from them. Nobody, staff included, sees your name on them again."
    - "Moderation records about your content stay, without your name. If you were a Moderator, your decisions and notes stay, without your name."
    - "Chat usage records stay for 400 days without your account ID, and the record of your account type changes stays for up to 90 days."
    - "You’re signed out everywhere, and you can’t sign in to the account again. An administrator removes the account from our sign-in service, with its email address, display name, and passkeys, within 30 days."
  - p: "Moderator and Admin accounts are removed by an administrator. Deleting your account can’t be undone."

  If CHG-031 is built by then, its paragraph naming GitHub and Google gains: "If you signed in with GitHub or Google, you can also remove Human Help Desk from the apps connected to that account there."

**Terms of Use** (`terms`):
- `accounts`, new last paragraph: ["You can delete your account at any time, from Your account. What you posted that’s published stays on the site without your name, as the ", PRIVACY_POLICY, " explains."]
- `your-content`, "for as long as the site runs." becomes "for as long as the site runs, including after you delete your account."

## Design

```mermaid
sequenceDiagram
  participant B as Browser
  participant A as API
  participant K as Keycloak
  participant P as Postgres
  participant J as Admin (SSM)
  B->>A: GET /api/auth/login?reauth=1&returnTo=/account/delete
  A-->>B: 302 to Keycloak, prompt=login, max_age=0
  B->>K: sign in again (passkey for staff)
  K-->>B: 302 /api/auth/callback?code&state
  A->>K: code exchange, ID token with auth_time
  A->>P: INSERT auth_session (authenticated_at = auth_time)
  B->>A: POST /api/me/deletion {confirm} (Origin checked)
  A->>P: lock; INSERT account_deletion; erase (delete, purge, anonymize); DELETE sessions
  A-->>B: 200 {requestId, endSessionUrl}, clear cookie
  B->>K: end-session (Finish signing out)
  B->>A: later sign-in: callback refuses, /sign-in?error=deleted
  J->>K: admin console: delete user by ID
  J->>A: hhd-api account-deletions complete <id>: erase again, subject = NULL
```

**How the Keycloak account goes (Q381).** Three designs were weighed.

1. *A service account in the app with Keycloak's admin API* (fine-grained admin permissions v2, limited to "manage" on users). Keycloak can scope that permission to users or groups, not to "the user who is asking", so the credential can delete or edit *any* account. Edit is the problem: with it, a leaked secret can remove an Admin's passkey and link the attacker's GitHub to the Admin account, and CHG-031's rule that a staff account with no passkey registers one at its next sign-in (AC-003-23) then hands the attacker a new Admin passkey. That's the same reason CHG-032 kept the app away from Keycloak's admin API (Q372), and it would add a long-lived secret to every stack and a client to both realms.
2. *Keycloak's own `delete_account` action*, sent from the app with `kc_action=delete_account`. The person deletes only themselves, with no app credential. But the same action then appears in Keycloak's account console, which CHG-031 keeps reachable for passkeys (AC-003-18), and a deletion there leaves the app's data behind under an ID that never signs in again. The app also can't confirm that Keycloak really deleted the user without the admin API. It would reverse CHG-031's AC-003-19.
3. *A queued request an Admin completes* (chosen). The app erases its own data at once (that's nearly all of it: everything the person wrote), ends every session, and blocks sign-in for that ID. An Admin deletes the Keycloak user through the admin console, which in production is reachable only through SSM port forwarding with a passkey (Q355, Q363, Q364), and then runs `account-deletions complete`. The app gets no credential and no new network surface; Keycloak's realm is unchanged; and the only data left waiting is what Keycloak holds (email, display name, provider links, passkeys) plus 7 days of login events that expire on their own (CHG-031).

The cost is a manual step per deletion and a wait of up to 30 days for the Keycloak part. At this site's scale that's a few minutes a week; the hourly `warn` and the runbook's weekly check make sure it isn't forgotten, and automating it (for example a short-lived admin token used only from the SSM session) can come later (Q392).

**Keycloak, locally and in production.**
- *Local and CI:* the `hhd` realm from `deploy/keycloak/hhd-realm.json` and the Compose-only bootstrap admin (`admin` / `admin-local-only`) at `http://localhost:8081`. The E2E suite plays the Admin through the admin API with `e2e/keycloak-admin.ts`, as CHG-032's suite already does, and runs the CLI with `docker compose exec`. Nothing new is needed in Compose or CI.
- *Production (CHG-031's realm on CHG-030's stack, when both are built):* the Keycloak user's ID is the `sub` the app stored, so the Admin finds the user by ID. The admin console is on the loopback admin hostname, reached through SSM port forwarding (Q355); the CLI runs in the app container through an SSM session on the same instance. Deleting the user removes its GitHub and Google links, its passkeys and its Keycloak sessions; the admin events CHG-031 stores record that it happened, without a representation. Until CHG-030 and CHG-031 are built, only the local path exists, and the runbook marks the production steps as applying once they are.

**What deletion does to each table (Q382, Q383).** The rule is: delete what only the person relied on, purge the text of what was rejected, and keep but anonymize what other people's content builds on.
- *Deleted:* sessions, the account type, the chat and its messages, cleared-send times, export records, drafts, and every ticket, reply and KB revision that is `pending` or `held`. Nobody but the author, Moderators and Admins could read those, and nothing published rests on them. Their verdicts go with them by the existing cascades, which costs some classifier history and no human labels (a held item has no decision yet).
- *Purged in place:* `rejected` tickets, replies and KB revisions, using CHG-026's purge now instead of at day 30. The rows, verdicts and decisions stay, as Q281 decided, because they're the eval labels. Appeal reasons are purged too (Q314 already deletes them with the text), and an open appeal is withdrawn, since nobody is left to hear the outcome.
- *Kept, anonymized:* `published` tickets, replies and KB revisions, decided appeals, and decisions the person made as a Moderator. Other people's replies hang off published tickets, KB history is built of revisions, and decision rows are the audit trail and eval labels. The person's subject becomes `system:deleted` and the stored name `''`; AC-003-46 makes every reader see no name. The Content Policy already forbids personal details in content, and Take Down still works on these items.
- *Kept as they are:* `account_type_change` (90 days, Q376: its trigger refuses an earlier delete, and the record is for abuse investigation), `llm_usage` without its owner (400 days, Q240), and `account_deletion` itself.

Why not let the person choose to delete published content too: a ticket's replies come from other accounts, and deleting it would delete their words; a KB revision is part of an article's history. A per-item delete or "withdraw" is a separate feature (Q392).

**Re-authentication and confirmation (Q384).** Deletion needs a sign-in in the last 10 minutes, proved by `auth_time` in a signed ID token, plus typing "delete my account". `prompt=login` and `max_age=0` make Keycloak ask again even with a live session; for staff that means a passkey (CHG-031). A stolen `hhd_session` cookie alone can't delete an account, and a misclick can't either. Through GitHub or Google, Keycloak's prompt sends the person to the provider again, which may not ask for a password if the provider's own session is live; that still proves control of the provider account in that browser, which is the same proof a first sign-in takes. Export doesn't need it (Q389): a session can already read everything in the file through the UI, so re-authentication would add friction without protecting anything new.

**No grace period (Q385).** The erase runs at once. A grace period means keeping data the person asked to delete, an undo flow and a scheduler, for a site where the main protection against a mistake is already there: re-authentication, a typed phrase, an explicit list of consequences and a "Download your data first" link. The Keycloak part waits for an Admin anyway, so the sign-in block covers the gap.

**Staff (Q386).** Accounts whose token carries `moderator` or `admin` can't delete themselves in the app. Removing a staff member is an Admin's job (Q364): their decisions are the moderation audit trail, and with one Admin on a deployment, self-deletion could leave nobody to complete deletions. An Admin removes the staff role in Keycloak first; after signing in again the person is a User or Agent and can delete. No role can delete or export another account in the app: both routes act only on the session's own subject, and the only Admin action is the CLI, run from inside the container.

**The rows that race (Q387).** A request that passed its session check just before the erase (a ticket being filed, a chat reply streaming) can still write afterwards. Writes to rows the erase deleted find nothing; a new row is possible. The sign-in block stops any new session, and `complete` runs the erase again under the same lock, so such a row lives at most until the Admin completes. Adding the lock to every write path would touch every route for a window of milliseconds.

**The export (Q388, Q389).** Synchronous, because one account's data is bounded by existing per-account limits (tickets, replies, KB edits, chat at 30 days) and fits in one read-only transaction; a background job would need storage for finished files, a download link and a cleanup. `POST`, not `GET`, so another site can't trigger it with a link and the edge's one rate-limit rule covers it (Q290), and the SPA saves it from a `Blob`. The file holds what the person wrote and the facts about it; it leaves out other people's words and names, and Moderators' identities and notes, which Q319 keeps from authors (flagged for the legal review before launch, Q269). The person's own appeal reasons are included: Q314 keeps them from being *shown* back in the UI, which was about quoting rejected text in public views, not about withholding the person's own words from them.

**The pages (Q390).** No Penpot board exists. `/account` and `/account/delete` follow the Sign in page's layout (a centered card, H1, short text, one primary action), like `/account-type`. They're in `ROUTES` with no nav item, reached from the top bar's display name.

## Security
`trust-boundary: true`. STRIDE for the two routes, re-authentication, the erase, the sign-in block and the CLI.

| STRIDE | Threat | Mitigation | Test |
|---|---|---|---|
| Spoofing | Another site makes a signed-in person delete their account or download their data (CSRF) | Same-origin `Origin` check on both; deletion also needs a JSON content type, the typed phrase and a recent sign-in (AC-003-40, AC-003-44) | `ac_003_40_cross_site_origin_is_403`, `ac_003_44_cross_site_origin_is_403_and_changes_nothing`, `ac_003_44_form_content_type_is_415` |
| Spoofing | A stolen session cookie deletes the account | Deletion needs `auth_time` within 10 minutes from a signed ID token, which only a fresh Keycloak sign-in gives (AC-003-43, AC-003-44) | `ac_003_44_an_old_sign_in_is_403_reauth_required`, `ac_003_43_reauth_without_fresh_auth_time_creates_no_session` |
| Spoofing | `auth_time` is forged or replayed | It's read only from the verified ID token; a `reauth` attempt needs it no earlier than 60 s before the attempt (AC-003-43) | `ac_003_43_reauth_with_an_old_auth_time_is_refused`, `ac_003_43_auth_time_is_stored_from_the_token` |
| Spoofing | A person deletes or exports another account | Both act only on the session's subject; neither body names an account (AC-003-40, AC-003-44) | `ac_003_44_only_the_session_account_is_erased`, `ac_003_42_export_holds_no_other_accounts_data` |
| Elevation of privilege | Someone claims the anonymized rows (signs in as `system:deleted`) and becomes their author | The callback refuses any `sub` starting with `system:`; Keycloak IDs are UUIDs; `shows_author_name` and author tests are false for the placeholder (AC-003-46, AC-003-47) | `ac_003_47_a_system_subject_gets_no_session`, `ac_003_46_nobody_is_the_author_of_a_deleted_accounts_rows` |
| Elevation of privilege | The app is given a Keycloak admin credential to delete users, and a leak lets an attacker take over an Admin | No credential: an Admin completes the Keycloak step through the admin console (Q381); CHG-032's static test that the API calls no admin endpoint still holds (AC-003-29) | `ac_003_29_the_api_never_calls_the_keycloak_admin_api` (unchanged) |
| Elevation of privilege | A staff member deletes themselves to escape their decision record, or the last Admin locks everyone out | `409` for tokens with `moderator` or `admin`; staff decisions are kept, anonymized (AC-003-44, AC-003-45) | `ac_003_44_staff_tokens_are_409`, `ac_003_45_moderator_decisions_are_kept_without_the_name` |
| Tampering | Deleted data comes back through a write that raced the erase, or through a new session | Advisory lock; the sign-in block while the request is open; `complete` erases again (AC-003-47, AC-003-48) | `ac_003_47_an_account_being_deleted_gets_no_session`, `ac_003_48_complete_erases_rows_written_after_the_request` |
| Tampering | The erase deletes other people's published work | Published rows are kept and only anonymized; only pending, held and draft rows are deleted (AC-003-45) | `ac_003_45_published_items_keep_their_text_and_others_replies`, `ac_003_45_other_accounts_rows_are_untouched` |
| Repudiation | A deletion can't be shown to have happened, or was completed in the app before Keycloak | `account_deletion` rows (kept 90 days after completion); one log line per deletion with counts; Keycloak's admin events; the runbook orders Keycloak first (AC-003-44, AC-003-48, AC-003-49) | `ac_003_44_deletion_is_recorded_and_logged_without_personal_data`, `ac_003_48_completed_rows_lose_the_subject_and_go_after_90_days` |
| Information disclosure | The export carries other people's names, text or Moderators' notes | Explicit field lists; others' rows and staff identities excluded (AC-003-41, AC-003-42) | `ac_003_42_export_holds_no_other_accounts_data` (another account's name, email, subject, reply text and a Moderator's name and note planted, then searched for in the file) |
| Information disclosure | A new table holds an account ID that export and deletion miss | The subject-column registry and its schema test (AC-003-39) | `ac_003_39_every_subject_column_is_in_the_registry` |
| Information disclosure | The export is rendered as HTML (stored script in the person's own text) | `POST`, `attachment`, JSON content type, `nosniff`, `no-store` (AC-003-40) | `ac_003_40_export_is_an_attachment_with_no_store_and_nosniff` |
| Information disclosure | Log lines or the CLI leak who deleted their account | Log lines carry only ids and counts; the subject is printed only by `list`, to an Admin inside the container (AC-003-40, AC-003-44, AC-003-48) | `ac_003_44_deletion_is_recorded_and_logged_without_personal_data`, `ac_003_40_export_log_line_has_no_personal_data` |
| Information disclosure | Deleted text survives in Postgres dead tuples, content hashes, Moderators' notes, or (with CHG-030) the 7-day backups | **Accepted**, as Q284 accepted for rejected text: hashes are never serialized, notes are staff-only, dead tuples are reclaimed by autovacuum. CHG-030's build must say in the Privacy Policy that backups keep deleted data up to 7 days, and its restore runbook must re-run `complete` for requests completed after the dump | Delta notes (CHG-030) |
| Denial of service | Scripted exports load the database | 3 an hour per account (`429`, `Retry-After`), a read-only transaction, and the edge's `POST /api/*` rule (AC-003-40, Q290) | `ac_003_40_a_fourth_export_in_an_hour_is_429_with_retry_after` |
| Denial of service | Requests wait forever for the Keycloak step | Hourly `warn` after 7 days, a weekly check in the runbook, and the 30-day promise in the Privacy Policy (AC-003-48, AC-003-49) | `ac_003_48_old_open_requests_log_a_warning` |
| Denial of service | Account deletion is used to destroy evidence of abuse in held content | **Accepted:** held and pending content was never read by anyone outside staff; rejected items keep their rows, verdicts and decisions; published items stay | `ac_003_45_rejected_items_keep_verdicts_and_decisions` |

## Test plan
- **API** (`apps/api/src/account/tests/`, on the Postgres test harness and `auth/tests`' fake OIDC provider, which gains `auth_time`): every criterion has its own named test below. The erase tests build one account with a row in every registry table (each status of ticket, reply and KB revision, an open and a decided appeal, a Moderator decision, chat, ledger) and a second account with replies on the first's tickets.
- **CLI** (`account/tests/cli.rs`): runs the subcommand functions against the test database and checks output and exit codes.
- **Web** (vitest): `pages/AccountPage.test.tsx`, `pages/AccountDeletePage.test.tsx`, `pages/AccountDeletedPage.test.tsx`, `pages/SignInPage.test.tsx`, `components/app/AppShell.test.tsx`, `lib/account-api.test.ts`, `lib/legal-content.test.ts`; `src/test/account-deletion-runbook.test.ts` for the runbook.
- **E2E** (`apps/web/e2e/account.spec.ts` against `docker compose up`), plus the new pages in `e2e/a11y.spec.ts`.

| AC | Tests |
|---|---|
| AC-003-39 | `ac_003_39_every_subject_column_is_in_the_registry`, `ac_003_39_the_registry_names_only_existing_columns` |
| AC-003-40 | `ac_003_40_export_without_a_session_is_401`, `ac_003_40_cross_site_origin_is_403`, `ac_003_40_over_1_kib_is_413`, `ac_003_40_export_is_an_attachment_with_no_store_and_nosniff`, `ac_003_40_a_fourth_export_in_an_hour_is_429_with_retry_after`, `ac_003_40_export_rows_older_than_an_hour_are_deleted`, `ac_003_40_export_log_line_has_no_personal_data` |
| AC-003-41 | `ac_003_41_export_has_every_section_and_field`, `ac_003_41_export_includes_drafts_held_and_rejected_items`, `ac_003_41_purged_text_is_empty_with_content_deleted`, `ac_003_41_export_includes_own_appeal_reasons_and_moderator_decisions` |
| AC-003-42 | `ac_003_42_export_holds_no_other_accounts_data`, `ac_003_42_export_holds_no_server_secrets_or_hashes` |
| AC-003-43 | `ac_003_43_reauth_login_sends_prompt_login_and_max_age_0`, `ac_003_43_auth_time_is_stored_from_the_token`, `ac_003_43_reauth_without_fresh_auth_time_creates_no_session`, `ac_003_43_reauth_with_an_old_auth_time_is_refused`, `ac_003_43_a_token_without_auth_time_is_never_recent` |
| AC-003-44 | `ac_003_44_deletion_erases_and_returns_the_end_session_url`, `ac_003_44_without_a_session_is_401`, `ac_003_44_cross_site_origin_is_403_and_changes_nothing`, `ac_003_44_form_content_type_is_415`, `ac_003_44_over_1_kib_is_413`, `ac_003_44_a_wrong_phrase_or_extra_field_is_400`, `ac_003_44_staff_tokens_are_409`, `ac_003_44_an_old_sign_in_is_403_reauth_required`, `ac_003_44_a_second_session_gets_the_same_request`, `ac_003_44_only_the_session_account_is_erased`, `ac_003_44_deletion_is_recorded_and_logged_without_personal_data` |
| AC-003-45 | `ac_003_45_every_session_ends`, `ac_003_45_chat_and_account_type_are_deleted_and_the_ledger_loses_its_owner`, `ac_003_45_pending_held_and_draft_items_are_deleted`, `ac_003_45_rejected_items_are_purged_now`, `ac_003_45_rejected_items_keep_verdicts_and_decisions`, `ac_003_45_published_items_keep_their_text_and_others_replies`, `ac_003_45_open_appeals_are_withdrawn_and_reasons_purged`, `ac_003_45_moderator_decisions_are_kept_without_the_name`, `ac_003_45_never_published_articles_with_no_revision_left_are_deleted`, `ac_003_45_account_type_changes_are_kept`, `ac_003_45_other_accounts_rows_are_untouched` |
| AC-003-46 | `ac_003_46_nobody_is_the_author_of_a_deleted_accounts_rows`, tickets tests `ac_003_46_a_moderator_sees_no_name_on_a_deleted_accounts_ticket_and_replies`, kb tests `ac_003_46_revision_history_shows_no_deleted_author_or_reviewer`, moderation tests `ac_003_46_appeals_show_no_deleted_moderator_name` |
| AC-003-47 | `ac_003_47_an_account_being_deleted_gets_no_session`, `ac_003_47_a_system_subject_gets_no_session`, `ac_003_47_one_open_request_per_subject` |
| AC-003-48 | `ac_003_48_list_prints_open_requests_oldest_first`, `ac_003_48_complete_erases_rows_written_after_the_request`, `ac_003_48_completed_rows_lose_the_subject_and_go_after_90_days`, `ac_003_48_unknown_or_completed_id_exits_non_zero`, `ac_003_48_unknown_argument_prints_usage`, `ac_003_48_old_open_requests_log_a_warning` |
| AC-003-49 | `account-deletion-runbook.test.ts`: `AC-003-49: the runbook has the local, production, weekly check and order sections` |
| AC-003-50 | `AccountPage.test.tsx`: `AC-003-50: shows name, email and account type`, `AC-003-50: download saves the file and announces it`, `AC-003-50: a 429 shows the API's message`, `AC-003-50: staff see no delete link`, `AC-003-50: signed out goes to sign-in` |
| AC-003-51 | `AccountDeletePage.test.tsx`: `AC-003-51: an old sign-in shows Sign in again with reauth=1`, `AC-003-51: a wrong phrase shows the error and sends nothing`, `AC-003-51: success goes to /account/deleted with the end-session URL`, `AC-003-51: a 403 reauth_required shows Sign in again`, `AC-003-51: a 409 shows the staff message`, `AC-003-51: the button is disabled while deleting`, `AC-003-51: staff see the staff message` |
| AC-003-52 | `AccountDeletedPage.test.tsx`: `AC-003-52: Finish signing out goes to the end-session URL`, `AC-003-52: without state shows Go to Home` |
| AC-003-53 | `e2e/a11y.spec.ts`: `AC-003-53: /account, /account/delete, /account/deleted and /sign-in?error=deleted have no WCAG 2.2 AA axe violations` (2 themes × 2 viewports); `AccountDeletePage.test.tsx`: `AC-003-53: the form works by keyboard` |
| AC-003-54 | `e2e/account.spec.ts`: `AC-003-54: a new account downloads its data`, `AC-003-54: deleting needs a fresh sign-in and signs out`, `AC-003-54: a deleted account can't sign in and its ticket has no name`, `AC-003-54: the Admin completes the deletion`, `AC-003-54: a moderator can't delete their account` |
| AC-003-3, AC-003-4, AC-003-6 | the AC-003-43 and AC-003-47 tests; existing callback tests updated for `authenticated_at` |
| AC-003-7 | `ac_003_7_me_returns_signed_in_recently`; `lib/auth-api.test.ts`: `AC-003-7: fetchMe reads signedInRecently` |
| AC-003-10 | `AppShell.test.tsx`: `AC-003-10: the display name links to /account with its accessible name` |
| AC-003-11 | `SignInPage.test.tsx`: `AC-003-11: error=deleted shows the being-deleted message without Try again` |
| AC-009-30 | `auth::tests::ac_009_30_nobody_sees_a_deleted_authors_name` |
| AC-011-5, AC-011-6 | `lib/legal-content.test.ts`: `CHG-033 the Privacy Policy describes export and deletion`, `CHG-033 the Terms say published content stays after deletion`, and the existing test that no string outside `contact` mentions contacting us |

## Delta notes
- **`specs/SPEC-003-identity.md`:** decisions add Q380 to Q392; Scope adds "data export and account deletion" to In (account pages beyond these stay Out); add these criteria, an "Account deletion and export" design section with the per-table rules, and the Security rows; modify AC-003-3, -4, -6, -7, -10 and -11 in place.
- **`specs/SPEC-009-moderation.md`, `specs/SPEC-011-legal.md`:** the modified criteria in place, with "(modified by CHG-033)".
- **New files:** `apps/api/migrations/<date>_account_deletion.sql` (`account_deletion` with its partial unique index on `subject WHERE completed_at IS NULL`, `account_export` with an index on `(subject, created_at)`, `auth_session.authenticated_at`, `auth_login.reauth`); `apps/api/src/account.rs` and `apps/api/src/account/` (`registry.rs`, `export.rs`, `erase.rs`, `cli.rs`, `tests/`); `apps/web/src/pages/AccountPage.tsx`, `AccountDeletePage.tsx`, `AccountDeletedPage.tsx` and their tests; `apps/web/src/lib/account-api.ts`; `apps/web/e2e/account.spec.ts`; `docs/account-deletion.md`.
- **Changed files:** `main.rs` (subcommands before serving; the router), `auth.rs` (`reauth`, `authenticated_at`, the callback's refusals, `shows_author_name`, `signedInRecently`), `tickets/replies.rs` (the reply query's author test), `kb/editor.rs` and `moderation/appeals.rs` (`''` names as `null`), `moderation/retention.rs` (a purge-one-row function shared with the erase; the waiting-deletions `warn` in its hourly loop), `pages/SignInPage.tsx`, `components/app/AppShell.tsx`, `lib/auth-api.ts`, `App.tsx` (three routes), `lib/legal-content.ts`, `e2e/a11y.spec.ts`, `e2e/keycloak-admin.ts` (a `deleteUser` helper).
- **Docs:** `design/design-spec.md` gets rows for the three pages (not prototyped, follow the Sign in page); `docs/architecture.md` says where account data lives and how deletion works; `docs/features.md` moves CHG-033 to Shipped; `docs/build-journal.md` gets the milestone; `docs/running-locally-with-sign-in.md` links the runbook.
- **For CHG-030 and CHG-031 (both specced, not built):** whichever builds after this change adds to its runbook a link to `docs/account-deletion.md`. CHG-030's build adds to the Privacy Policy that daily backups keep deleted data for up to 7 days, and to its restore runbook that requests completed after a restored dump's time must be completed again. CHG-031's AC-003-19 (Keycloak's `delete_account` off) stays as it is.
- **Unchanged:** `compose.yaml`, both Keycloak realm files, CI workflows.

## What this leaves out (Q392)
Deleting or withdrawing individual published items; letting the person choose to delete published content with the account; an in-app Admin page for deletion requests, and notifications for them; automating the Keycloak step; erasing deleted data from backups before they expire; exporting the sign-in service's own records (Keycloak's account console shows them); importing an export anywhere; email confirmation (there's no email, Q362); a grace period or undo; bans or blocking re-registration with the same GitHub or Google account; and the legal review of these texts before launch (Q269), which should check in particular that Moderators' notes may be left out of the export.

## Needs Jon
Nothing to build or merge: the proposal and the build touch no gated path and need no account, key or setting. After launch, completing each deletion in Keycloak is an Admin task (a few minutes, within 30 days; the runbook has the steps). Q380 to Q392 are logged 🟡 for you to override if you disagree, in particular Q381 (an Admin completes the Keycloak step instead of the app holding a credential), Q383 (published content stays, anonymized) and Q386 (staff can't delete themselves).
